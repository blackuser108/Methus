import type { SupabaseClient } from "@supabase/supabase-js";
import {
  evaluateQuizSubmissionDetailed,
  getExamScoreAllocation,
  getWrongInterviewRecords,
  getWrongQuestionsFrom,
  inferQuestionTopic,
  isSectionedExamConfig,
  parseAssignmentExamConfig,
  resolveEssaysForSubmission,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
  resolveSubmissionScore,
} from "@/lib/models/exam";
import {
  assignmentFromMap,
  classStudentFromMap,
  submissionFromMap,
} from "@/lib/models/domain";
import { SKIPPED_CORRECT_FEEDBACK } from "@/lib/services/viva-selection.mjs";
import {
  aggregateStudentEvidence,
  computeWrittenItemMax,
  type StudentEvidenceRecord,
} from "@/lib/learning/mastery-engine.mjs";
import { buildFsrsSchedule } from "@/lib/learning/fsrs-engine.mjs";
import { computeBeforeAfterComparison } from "@/lib/learning/before-after-engine.mjs";
import { computeComprehensiveReadiness } from "@/lib/learning/comprehensive-builder.mjs";
import {
  buildUnifiedHistory,
  summarizeHistoryCounts,
  type UnifiedHistoryEntry,
} from "@/lib/learning/history-builder.mjs";
import {
  isTrackedSubject,
  normalizeSubjectId,
  normalizeTopic,
} from "@/lib/learning/subjects-catalog.mjs";
import type {
  LearningStorageMode,
  StoredComprehensiveAttempt,
  StudentLearningOverviewPayload,
  StudentLearningState,
  SubjectOverviewBundle,
} from "@/lib/learning/types";
import { loadStudentLearningState } from "@/lib/services/learning-store";
import { getServiceClient } from "@/lib/supabase/server";

export type { StudentLearningOverviewPayload, SubjectOverviewBundle };

type ExamAttemptRow = {
  id: string;
  exam_id: string;
  student_id: string;
  status: string;
  objective_result: {
    points_earned?: number;
    points_possible?: number;
    items?: Record<string, { selected?: unknown; correct?: boolean }>;
  } | null;
  viva_result: Record<
    string,
    {
      verdict?: string;
      rubric_score?: number | null;
      feedback?: string;
      student_response?: string;
    }
  > | null;
  written_answers: Record<string, string | Record<string, unknown>> | null;
  written_assessment: Record<
    string,
    { status?: string; score?: number | null; feedback?: string }
  > | null;
  final_score: number | null;
  final_feedback: string | null;
  current_section?: string | null;
  raw_total_score?: number | null;
  understanding_pct?: number | null;
  created_at?: string;
  updated_at?: string;
};

type ExamSessionRow = {
  id: string;
  code: string;
  title: string;
  subject: string;
  topic?: string | null;
  scoring: { multiple_choice?: number; true_false?: number; written?: number } | null;
  scoring_scale?: number | null;
  exam_template?: string | null;
};

type ExamItemRow = {
  exam_id: string;
  id: string;
  code?: string;
  position: number;
  submission_type: string;
  title?: string;
  problem_text: string;
  points?: number | null;
};

function isBlankExamSelection(selected: unknown): boolean {
  if (selected == null) return true;
  if (typeof selected === "string") return selected.trim().length === 0;
  if (typeof selected === "object" && !Array.isArray(selected)) {
    return Object.values(selected as Record<string, unknown>).every(
      (v) => v == null || String(v).trim().length === 0
    );
  }
  return false;
}

function interviewRecordToFraction(rec: {
  rating?: string | null;
  isCorrect?: boolean | null;
}): { status: "scored" | "unverifiable"; fraction: number | null } {
  if (rec.rating === "dat") return { status: "scored", fraction: 1 };
  if (rec.rating === "kha") return { status: "scored", fraction: 0.7 };
  if (rec.rating === "can_cai_thien") return { status: "scored", fraction: 0.25 };
  if (rec.isCorrect === true) return { status: "scored", fraction: 1 };
  if (rec.isCorrect === false) return { status: "scored", fraction: 0 };
  return { status: "unverifiable", fraction: null };
}

/**
 * Extract safe, student-scoped evidence records and history entries from all real data sources:
 *  1) Kíp thi (`methus_exam_attempts` + `methus_exam_sessions` + `methus_exam_items`)
 *  2) Bài tập lớp (`class_students` + `classes`/`courses` + `assignments` + `submissions`)
 *  3) Bài kiểm tra tổng (`learning-store.ts`)
 */
export async function buildStudentLearningOverview(params: {
  client: SupabaseClient;
  userId: string;
  preloadedState?: { state: StudentLearningState; storageMode: LearningStorageMode };
}): Promise<{
  overview: StudentLearningOverviewPayload;
  state: StudentLearningState;
  storageMode: LearningStorageMode;
}> {
  const { client, userId } = params;
  const service = getServiceClient();

  const stateBundle = params.preloadedState ?? (await loadStudentLearningState(userId));
  const { state, storageMode } = stateBundle;

  const evidenceRecords: StudentEvidenceRecord[] = [];
  const rawHistoryEntries: Array<Partial<UnifiedHistoryEntry> & { id: string }> = [];

  // =========================================================================
  // SOURCE 1: Kíp thi (methus_exam_attempts scoped strictly to userId)
  // =========================================================================
  try {
    let attemptsRes = await client
      .from("methus_exam_attempts")
      .select(
        "id,exam_id,student_id,status,objective_result,viva_result,written_answers,written_assessment,final_score,final_feedback,current_section,raw_total_score,understanding_pct,created_at,updated_at"
      )
      .eq("student_id", userId)
      .order("updated_at", { ascending: false });
    if (attemptsRes.error) {
      attemptsRes = (await client
        .from("methus_exam_attempts")
        .select(
          "id,exam_id,student_id,status,objective_result,viva_result,written_answers,written_assessment,final_score,final_feedback,created_at,updated_at"
        )
        .eq("student_id", userId)
        .order("updated_at", { ascending: false })) as typeof attemptsRes;
    }

    const attempts = (attemptsRes.data ?? []) as ExamAttemptRow[];
    const examIds = Array.from(new Set(attempts.map((a) => a.exam_id)));

    if (examIds.length > 0) {
      const [sessionsRes, itemsRes] = await Promise.all([
        (async () => {
          const full = await client
            .from("methus_exam_sessions")
            .select("id,code,title,subject,topic,scoring,scoring_scale,exam_template")
            .in("id", examIds);
          if (!full.error) return full;
          return client
            .from("methus_exam_sessions")
            .select("id,code,title,subject,topic,scoring")
            .in("id", examIds);
        })(),
        (async () => {
          const full = await client
            .from("methus_exam_items")
            .select("exam_id,id,code,position,submission_type,title,problem_text,points")
            .in("exam_id", examIds)
            .order("position");
          if (!full.error) return full;
          return client
            .from("methus_exam_items")
            .select("exam_id,id,code,position,submission_type,title,problem_text")
            .in("exam_id", examIds)
            .order("position");
        })(),
      ]);

      const sessionMap = new Map<string, ExamSessionRow>(
        ((sessionsRes.data ?? []) as ExamSessionRow[]).map((s) => [s.id, s])
      );
      const itemsByExam = new Map<string, ExamItemRow[]>();
      for (const it of (itemsRes.data ?? []) as ExamItemRow[]) {
        const list = itemsByExam.get(it.exam_id) ?? [];
        list.push(it);
        itemsByExam.set(it.exam_id, list);
      }

      // Safe public metadata lookup from methus_q03_bank_items (ONLY topic — NEVER answers/rubrics!)
      const topicMetaByExamItem = new Map<string, { topic?: string; writtenScoring?: string }>();
      if (service) {
        try {
          const allItemIds = ((itemsRes.data ?? []) as ExamItemRow[]).map((i) => i.id);
          if (allItemIds.length > 0) {
            const q03Topics = await service
              .from("methus_q03_bank_items")
              .select("id,topic")
              .in("id", allItemIds);

            const q03TopicByItemId = new Map<string, string>(
              (q03Topics.data ?? []).map((row) => [String(row.id), String(row.topic ?? "")])
            );

            for (const it of (itemsRes.data ?? []) as ExamItemRow[]) {
              const sessionRow = sessionMap.get(it.exam_id);
              const q03Topic = q03TopicByItemId.get(it.id);
              const isQ03Exam =
                Boolean(q03Topic) || /-Q03-/i.test(sessionRow?.code ?? "");
              if (q03Topic || isQ03Exam) {
                topicMetaByExamItem.set(`${it.exam_id}:${it.id}`, {
                  topic: q03Topic,
                  writtenScoring: isQ03Exam ? "q03_3_3_4" : undefined,
                });
              }
            }
          }
        } catch {
          // Graceful fallback to exam.topic + problem_text inference
        }
      }

      for (const attempt of attempts) {
        const session = sessionMap.get(attempt.exam_id);
        if (!session) continue;

        const subject = normalizeSubjectId(
          session.subject,
          `${session.title} ${session.topic ?? ""}`
        );
        const examItems = itemsByExam.get(attempt.exam_id) ?? [];
        const scoring = session.scoring ?? {
          multiple_choice: 4,
          true_false: 2,
          written: 4,
        };
        const mcqCount = Math.max(
          1,
          examItems.filter((it) => it.submission_type === "multiple_choice").length
        );
        const tfCount = Math.max(
          1,
          examItems.filter((it) => it.submission_type === "true_false").length
        );
        const writtenCount = examItems.filter((it) => it.submission_type === "written").length;
        const mcPerItem = (Number(scoring.multiple_choice) || 0) / mcqCount;
        const tfPerItem = (Number(scoring.true_false) || 0) / tfCount;
        const writtenTotal = Number(scoring.written) || 0;
        const computedScale = Number(
          (
            (Number(scoring.multiple_choice) || 0) +
            (Number(scoring.true_false) || 0) +
            writtenTotal
          ).toFixed(2)
        );
        const examScale =
          typeof session.scoring_scale === "number" && session.scoring_scale > 0
            ? session.scoring_scale
            : computedScale > 0
              ? computedScale
              : 10;
        const timestamp = attempt.updated_at || attempt.created_at || null;
        const attemptEvidence: StudentEvidenceRecord[] = [];
        let wrongCount = 0;
        let hasUnverifiedItem = false;

        for (const item of examItems) {
          const meta = topicMetaByExamItem.get(`${attempt.exam_id}:${item.id}`);
          const normTopic = normalizeTopic(
            subject,
            meta?.topic || session.topic || "",
            item.problem_text
          );

          let maxPoints = 1;
          let status: StudentEvidenceRecord["status"] = "not_attempted";
          let fraction: number | null = null;

          if (item.submission_type === "written") {
            maxPoints =
              typeof item.points === "number" && item.points > 0
                ? item.points
                : writtenCount === 3
                  ? computeWrittenItemMax(item.position, writtenTotal, meta?.writtenScoring)
                  : writtenCount > 0
                    ? Number((writtenTotal / writtenCount).toFixed(2))
                    : 1;
            const assessed = attempt.written_assessment?.[item.id];
            if (assessed) {
              if (
                assessed.status === "assessed" &&
                typeof assessed.score === "number" &&
                Number.isFinite(assessed.score)
              ) {
                status = "scored";
                fraction =
                  maxPoints > 0
                    ? Math.max(0, Math.min(1, assessed.score / maxPoints))
                    : 0;
                if (fraction < 0.7) wrongCount += 1;
              } else {
                status = "unverifiable";
                fraction = null;
                hasUnverifiedItem = true;
              }
            } else if (attempt.written_answers?.[item.id]) {
              status = "unverifiable";
              fraction = null;
              hasUnverifiedItem = true;
            }
          } else {
            maxPoints =
              typeof item.points === "number" && item.points > 0
                ? item.points
                : item.submission_type === "true_false"
                  ? tfPerItem || 1
                  : mcPerItem || 1;
            const objOutcome = attempt.objective_result?.items?.[item.id];
            const vivaOutcome = attempt.viva_result?.[item.id];

            if (attempt.status === "draft" || !attempt.objective_result) {
              status = "not_attempted";
              fraction = null;
            } else if (vivaOutcome) {
              if (
                typeof vivaOutcome.rubric_score === "number" &&
                Number.isFinite(vivaOutcome.rubric_score)
              ) {
                status = "scored";
                fraction = Math.max(0, Math.min(1, vivaOutcome.rubric_score));
                if (fraction < 0.7) wrongCount += 1;
              } else if (
                vivaOutcome.feedback === SKIPPED_CORRECT_FEEDBACK &&
                objOutcome?.correct === true
              ) {
                // A05 selective viva skipped a verified-correct objective answer
                status = "scored";
                fraction = 1;
              } else {
                // Genuine unverified / AI unavailable viva -> NEVER converts to 0%
                status = "unverifiable";
                fraction = null;
                hasUnverifiedItem = true;
              }
            } else if (objOutcome) {
              if (isBlankExamSelection(objOutcome.selected)) {
                status = "not_attempted";
                fraction = null;
              } else {
                status = "scored";
                fraction = objOutcome.correct === true ? 1 : 0;
                if (fraction === 0) wrongCount += 1;
              }
            }
          }

          if (subject && isTrackedSubject(subject)) {
            const rec: StudentEvidenceRecord = {
              id: `exam:${attempt.id}:${item.id}`,
              subject,
              topicId: normTopic.topicId,
              topicLabel: normTopic.topicLabel,
              maxPoints,
              status,
              fraction,
              sourceType: "exam_session",
              sourceId: attempt.id,
              sourceTitle: session.title,
              timestamp,
              practiceHref: `/sv/kip-thi/${session.id}`,
              practiceLabel: `Xem lại ${session.code}`,
            };
            evidenceRecords.push(rec);
            attemptEvidence.push(rec);
          }
        }

        const attemptAgg =
          subject && attemptEvidence.length > 0
            ? aggregateStudentEvidence(attemptEvidence, {
                includeCanonicalEmptyTopics: false,
              }).subjects.find((s) => s.subject === subject)
            : null;

        const isAwaitingLecturer =
          attempt.status === "written_viva_completed" ||
          ((attempt.status === "tf_viva_completed" || attempt.status === "mcq_viva_completed") &&
            attempt.current_section === "done");
        const isInProgress =
          attempt.status === "draft" ||
          attempt.status === "mcq_submitted" ||
          attempt.status === "tf_submitted" ||
          attempt.status === "objective_submitted" ||
          attempt.status === "viva_completed" ||
          ((attempt.status === "mcq_viva_completed" || attempt.status === "tf_viva_completed") &&
            attempt.current_section !== "done");
        const evaluatedCount = attemptAgg?.mastery.evaluated ?? 0;

        let histStatus: UnifiedHistoryEntry["status"] = "in_progress";
        let statusDetailLabel = "Đang làm";
        if (attempt.status === "scored") {
          histStatus = "graded";
          statusDetailLabel = "Đã chốt điểm";
        } else if (isAwaitingLecturer || attempt.status === "written_submitted") {
          histStatus = evaluatedCount > 0 && !hasUnverifiedItem ? "graded" : "unverified";
          statusDetailLabel =
            evaluatedCount > 0 ? "AI chấm · Chờ GV chốt" : "Chưa xác minh";
        } else if (!isInProgress) {
          histStatus = evaluatedCount > 0 ? "graded" : "unverified";
        } else if (attempt.status === "mcq_submitted") {
          statusDetailLabel = "Đang Vấn đáp Phần 1";
        } else if (attempt.status === "mcq_viva_completed") {
          statusDetailLabel = "Đang làm Phần 2 (Đúng/Sai)";
        } else if (attempt.status === "tf_submitted") {
          statusDetailLabel = "Đang Vấn đáp Phần 2";
        } else if (attempt.status === "tf_viva_completed" || attempt.status === "viva_completed") {
          statusDetailLabel = "Đang làm Phần 3 (Tự luận)";
        } else if (attempt.status === "objective_submitted") {
          statusDetailLabel = "Đang ở bước Vấn đáp AI";
        }

        const scoreEarned =
          attempt.final_score != null
            ? attempt.final_score
            : attempt.raw_total_score != null
              ? attempt.raw_total_score
              : attempt.objective_result?.points_earned != null
                ? attempt.objective_result.points_earned
                : null;
        const scoreMax =
          attempt.final_score != null || attempt.raw_total_score != null
            ? examScale
            : attempt.objective_result?.points_possible != null
              ? attempt.objective_result.points_possible
              : examScale;

        rawHistoryEntries.push({
          id: `exam:${attempt.id}`,
          kind: "exam_session",
          subject: subject ?? "other",
          title: session.title,
          subtitle: `Mã đề ${session.code}`,
          timestamp,
          status: histStatus,
          statusLabel: statusDetailLabel,
          scoreEarned,
          scoreMax,
          understandingPercent:
            typeof attempt.understanding_pct === "number" && Number.isFinite(attempt.understanding_pct)
              ? attempt.understanding_pct
              : attemptAgg?.mastery.percent ?? null,
          evaluatedCount,
          plannedCount: examItems.length,
          wrongCount,
          detailHref: `/sv/kip-thi/${session.id}`,
          wrongReviewHref: `/sv/kip-thi/${session.id}`,
          summaryNote: attempt.final_feedback ?? null,
          topicStats: (attemptAgg?.topics ?? []).map((t) => ({
            topicId: t.topicId,
            topicLabel: t.topicLabel,
            percent: t.percent,
            status: t.status,
          })),
        });
      }
    }
  } catch {
    // Do not break dashboard if exam tables are temporarily unavailable
  }

  // =========================================================================
  // SOURCE 2: Bài tập lớp (class_students + classes + assignments + submissions)
  // =========================================================================
  try {
    const [enrollRes, subsRes] = await Promise.all([
      client
        .from("class_students")
        .select("*, classes(*, courses(*))")
        .eq("student_id", userId)
        .eq("status", "active"),
      client
        .from("submissions")
        .select("*, interview_answers(*)")
        .eq("student_id", userId)
        .order("submitted_at", { ascending: false }),
    ]);

    // Fallback if interview_answers relation is missing in an older schema
    let subRows = subsRes.data;
    if (subsRes.error) {
      const fallbackSubs = await client
        .from("submissions")
        .select("*")
        .eq("student_id", userId)
        .order("submitted_at", { ascending: false });
      subRows = fallbackSubs.data ?? [];
    }

    const enrollments = (enrollRes.data ?? []).map((r) =>
      classStudentFromMap(r as Record<string, unknown>)
    );
    const classById = new Map(
      enrollments
        .filter((e) => e.classInfo != null)
        .map((e) => [e.classInfo!.id, e.classInfo!])
    );

    const submissions = (subRows ?? []).map((r) =>
      submissionFromMap(r as Record<string, unknown>)
    );
    const submittedAssignmentIds = Array.from(
      new Set(submissions.map((s) => s.assignmentId).filter(Boolean))
    );

    if (submittedAssignmentIds.length > 0) {
      const assignRes = await client
        .from("assignments")
        .select("*")
        .in("id", submittedAssignmentIds);

      const assignmentById = new Map(
        (assignRes.data ?? []).map((r) => {
          const a = assignmentFromMap(r as Record<string, unknown>);
          return [a.id, a];
        })
      );

      for (const sub of submissions) {
        const assignment = assignmentById.get(sub.assignmentId);
        if (!assignment) continue;
        const cls = classById.get(assignment.classId);
        const courseName = cls?.course?.name?.trim() || "";
        const className = cls?.name?.trim() || "";

        const config = parseAssignmentExamConfig(assignment);
        const quiz = resolveQuizDataFromSubmission(sub);
        const questions = resolveQuestionsForSubmission(config, quiz);
        const essays = resolveEssaysForSubmission(config, quiz);
        const alloc = getExamScoreAllocation(config, assignment.maxScore, essays);

        const sampleText = [
          ...questions.slice(0, 4).map((q) => `${q.topic ?? ""} ${q.question}`),
          ...essays.slice(0, 4).map((e) => `${e.topic ?? ""} ${e.question}`),
        ].join(" ");
        const subject = normalizeSubjectId(
          courseName || className,
          `${assignment.title} ${sampleText}`
        );

        const timestamp =
          sub.submittedAt?.toISOString() ??
          sub.interviewCompletedAt?.toISOString() ??
          null;
        const subEvidence: StudentEvidenceRecord[] = [];
        let wrongCount = 0;

        if (
          quiz &&
          (questions.length > 0 ||
            essays.length > 0 ||
            quiz.interviewRecords.length > 0 ||
            (quiz.gradingDetails?.essayItems?.length ?? 0) > 0)
        ) {
          const wrongQs = questions.length > 0 ? getWrongQuestionsFrom(quiz, questions) : [];
          const wrongViva = getWrongInterviewRecords(quiz);
          wrongCount = wrongQs.length + wrongViva.length;

          if (questions.length > 0) {
            const detailed = evaluateQuizSubmissionDetailed(
              quiz,
              questions,
              alloc.objectiveMaxScore || assignment.maxScore,
              {
                examTemplate: config.examTemplate,
                mcqMaxScore: alloc.mcqMaxScore,
                trueFalseMaxScore: alloc.trueFalseMaxScore,
                allOrNothingTrueFalse: isSectionedExamConfig(config),
              }
            );
            const qByNumber = new Map(questions.map((q) => [q.number, q]));

            for (const item of detailed.items) {
              const q = qByNumber.get(item.questionNumber);
              const rawTopic = q ? inferQuestionTopic(q) : "";
              const norm = normalizeTopic(subject, rawTopic, q?.question ?? "");
              const isUnanswered = item.status === "unanswered";
              const fraction = isUnanswered
                ? null
                : item.maxPoints > 0
                  ? Math.max(0, Math.min(1, item.earnedPoints / item.maxPoints))
                  : 0;

              if (subject && isTrackedSubject(subject)) {
                const rec: StudentEvidenceRecord = {
                  id: `cls:${sub.id}:q:${item.questionNumber}`,
                  subject,
                  topicId: norm.topicId,
                  topicLabel: norm.topicLabel,
                  maxPoints: item.maxPoints > 0 ? item.maxPoints : 1,
                  status: isUnanswered ? "not_attempted" : "scored",
                  fraction,
                  sourceType: "classroom_assignment",
                  sourceId: sub.id,
                  sourceTitle: assignment.title,
                  timestamp,
                  practiceHref: `/sv/cau-sai/${assignment.classId}/${assignment.id}`,
                  practiceLabel: `Ôn câu sai · ${assignment.title}`,
                };
                evidenceRecords.push(rec);
                subEvidence.push(rec);
              }
            }
          }

          // Interview records inside classroom submission
          const vivaWeight =
            alloc.vivaMaxScore > 0 && quiz.interviewRecords.length > 0
              ? alloc.vivaMaxScore / quiz.interviewRecords.length
              : 0.5;
          for (const irec of quiz.interviewRecords) {
            const norm = normalizeTopic(subject, irec.topic || "", irec.question || "");
            const outcome = interviewRecordToFraction(irec);
            if (subject && isTrackedSubject(subject)) {
              const rec: StudentEvidenceRecord = {
                id: `cls:${sub.id}:viva:${irec.number}`,
                subject,
                topicId: norm.topicId,
                topicLabel: norm.topicLabel,
                maxPoints: vivaWeight,
                status: outcome.status,
                fraction: outcome.fraction,
                sourceType: "classroom_assignment",
                sourceId: sub.id,
                sourceTitle: assignment.title,
                timestamp,
                practiceHref: `/sv/lop/${assignment.classId}/bai-tap/${assignment.id}/xem-van-dap`,
                practiceLabel: `Xem vấn đáp · ${assignment.title}`,
              };
              evidenceRecords.push(rec);
              subEvidence.push(rec);
            }
          }

          // Graded essay items inside classroom submission
          const essayByNum = new Map(essays.map((e) => [e.number, e]));
          for (const eItem of quiz.gradingDetails?.essayItems ?? []) {
            const qMeta = essayByNum.get(eItem.questionNumber);
            const norm = normalizeTopic(subject, qMeta?.topic || eItem.label, qMeta?.question ?? "");
            const scoreVal =
              typeof eItem.lecturerScore === "number" && Number.isFinite(eItem.lecturerScore)
                ? eItem.lecturerScore
                : typeof eItem.aiSuggestedScore === "number" && Number.isFinite(eItem.aiSuggestedScore)
                  ? eItem.aiSuggestedScore
                  : null;
            const maxPts = eItem.maxPoints > 0 ? eItem.maxPoints : 1;
            if (subject && isTrackedSubject(subject)) {
              const rec: StudentEvidenceRecord = {
                id: `cls:${sub.id}:essay:${eItem.questionNumber}`,
                subject,
                topicId: norm.topicId,
                topicLabel: norm.topicLabel,
                maxPoints: maxPts,
                status: scoreVal != null ? "scored" : "unverifiable",
                fraction:
                  scoreVal != null ? Math.max(0, Math.min(1, scoreVal / maxPts)) : null,
                sourceType: "classroom_assignment",
                sourceId: sub.id,
                sourceTitle: assignment.title,
                timestamp,
                practiceHref: `/sv/lop/${assignment.classId}/bai-tap/${assignment.id}/ket-qua`,
                practiceLabel: `Xem tự luận · ${assignment.title}`,
              };
              evidenceRecords.push(rec);
              subEvidence.push(rec);
            }
          }
        } else if (sub.score != null && subject && isTrackedSubject(subject)) {
          // Plain scored classroom assignment without quiz JSON
          const norm = normalizeTopic(subject, assignment.title, "");
          const rec: StudentEvidenceRecord = {
            id: `cls:${sub.id}:total`,
            subject,
            topicId: norm.topicId,
            topicLabel: norm.topicLabel,
            maxPoints: assignment.maxScore > 0 ? assignment.maxScore : 10,
            status: "scored",
            fraction:
              assignment.maxScore > 0
                ? Math.max(0, Math.min(1, sub.score / assignment.maxScore))
                : 0,
            sourceType: "classroom_assignment",
            sourceId: sub.id,
            sourceTitle: assignment.title,
            timestamp,
            practiceHref: `/sv/lop/${assignment.classId}/bai-tap/${assignment.id}/ket-qua`,
            practiceLabel: `Xem kết quả · ${assignment.title}`,
          };
          evidenceRecords.push(rec);
          subEvidence.push(rec);
        }

        const subAgg =
          subject && subEvidence.length > 0
            ? aggregateStudentEvidence(subEvidence, {
                includeCanonicalEmptyTopics: false,
              }).subjects.find((s) => s.subject === subject)
            : null;

        const effectiveScore = resolveSubmissionScore(sub, config, assignment.maxScore);
        const pendingViva = Boolean(quiz && !quiz.interviewCompleted);
        const histStatus: UnifiedHistoryEntry["status"] = pendingViva
          ? "in_progress"
          : sub.score != null || effectiveScore != null || (subAgg?.mastery.evaluated ?? 0) > 0
            ? "graded"
            : "unverified";

        const statusLabel = pendingViva
          ? "Chờ hoàn thành vấn đáp"
          : sub.score != null
            ? "GV đã chốt điểm"
            : effectiveScore != null
              ? "AI chấm tạm"
              : "Chưa xác minh";

        const understandingPct =
          subAgg?.mastery.percent != null
            ? subAgg.mastery.percent
            : typeof quiz?.vivaUnderstandingPct === "number" &&
                Number.isFinite(quiz.vivaUnderstandingPct)
              ? quiz.vivaUnderstandingPct
              : effectiveScore != null && assignment.maxScore > 0
                ? Math.round((effectiveScore / assignment.maxScore) * 1000) / 10
                : null;

        rawHistoryEntries.push({
          id: `cls:${sub.id}`,
          kind: "classroom_assignment",
          subject: subject ?? "other",
          subjectLabel: subject ? undefined : courseName || className || "Bài tập lớp",
          title: assignment.title,
          subtitle: [courseName, className].filter(Boolean).join(" · ") || "Bài tập lớp",
          timestamp,
          status: histStatus,
          statusLabel,
          scoreEarned: effectiveScore,
          scoreMax: assignment.maxScore,
          understandingPercent: understandingPct,
          evaluatedCount: subAgg?.mastery.evaluated ?? (effectiveScore != null ? 1 : 0),
          plannedCount: subAgg?.mastery.planned ?? Math.max(1, questions.length + essays.length),
          wrongCount,
          detailHref: pendingViva
            ? `/sv/lop/${assignment.classId}/bai-tap/${assignment.id}/van-dap`
            : `/sv/lop/${assignment.classId}/bai-tap/${assignment.id}/ket-qua`,
          wrongReviewHref: pendingViva
            ? null
            : `/sv/cau-sai/${assignment.classId}/${assignment.id}`,
          summaryNote: sub.feedback ?? quiz?.gradingDetails?.aiOverallFeedback ?? null,
          topicStats: (subAgg?.topics ?? []).map((t) => ({
            topicId: t.topicId,
            topicLabel: t.topicLabel,
            percent: t.percent,
            status: t.status,
          })),
        });
      }
    }
  } catch {
    // Graceful degradation if classroom tables fail
  }

  // =========================================================================
  // SOURCE 3: Bài kiểm tra tổng theo môn (B05 Comprehensive Tests)
  // =========================================================================
  for (const comp of state.comprehensiveAttempts) {
    if (comp.status === "submitted" && comp.gradingResult) {
      const ts = comp.submittedAt || comp.createdAt;
      for (const item of comp.gradingResult.itemResults) {
        evidenceRecords.push({
          id: `comp:${comp.id}:${item.questionId}`,
          subject: comp.subject,
          topicId: item.topicId,
          topicLabel: item.topicLabel,
          maxPoints: item.maxPoints > 0 ? item.maxPoints : 1,
          status: item.status,
          fraction: item.status === "scored" ? item.fraction : null,
          sourceType: "comprehensive_test",
          sourceId: comp.id,
          sourceTitle: comp.title,
          timestamp: ts,
          practiceHref: `/sv/kiem-tra-tong?attempt=${comp.id}`,
          practiceLabel: `Xem lại ${comp.title}`,
        });
      }

      const gr = comp.gradingResult;
      rawHistoryEntries.push({
        id: `comp:${comp.id}`,
        kind: "comprehensive_test",
        subject: comp.subject,
        title: comp.title,
        subtitle: `${comp.selectionSummary.weakGapCount} câu lỗ hổng · ${comp.selectionSummary.coverageCount} câu phủ chuyên đề`,
        timestamp: ts,
        status: gr.evaluatedCount > 0 ? "graded" : "unverified",
        statusLabel: gr.evaluatedCount > 0 ? "Đã chấm" : "Chưa xác minh",
        scoreEarned: gr.scoreEarned,
        scoreMax: gr.scoreMax,
        understandingPercent: gr.understandingPercent,
        evaluatedCount: gr.evaluatedCount,
        plannedCount: gr.plannedCount,
        wrongCount: gr.wrongCount,
        detailHref: `/sv/kiem-tra-tong?attempt=${comp.id}`,
        wrongReviewHref: `/sv/kiem-tra-tong?attempt=${comp.id}`,
        summaryNote: `${gr.correctCount}/${gr.plannedCount} câu đúng`,
        topicStats: gr.topicBreakdown.map((t) => ({
          topicId: t.topicId,
          topicLabel: t.topicLabel,
          percent: t.percent,
          status: t.status,
        })),
      });
    } else {
      rawHistoryEntries.push({
        id: `comp:${comp.id}`,
        kind: "comprehensive_test",
        subject: comp.subject,
        title: comp.title,
        subtitle: `${comp.questions.length} câu · Đang làm dở`,
        timestamp: comp.createdAt,
        status: "in_progress",
        statusLabel: "Đang làm",
        scoreEarned: null,
        scoreMax: 10,
        understandingPercent: null,
        evaluatedCount: 0,
        plannedCount: comp.questions.length,
        wrongCount: 0,
        detailHref: `/sv/kiem-tra-tong?attempt=${comp.id}`,
        wrongReviewHref: null,
        summaryNote: "Tiếp tục làm và nộp bài để cập nhật tiến độ Trước / Sau.",
        topicStats: [],
      });
    }
  }

  // =========================================================================
  // AGGREGATE: Mastery map, FSRS queue, Before/After, Readiness, History
  // =========================================================================
  const masteryAgg = aggregateStudentEvidence(evidenceRecords, {
    includeCanonicalEmptyTopics: true,
  });

  const fsrs = buildFsrsSchedule({
    subjects: masteryAgg.subjects,
    savedCards: state.fsrsCards,
    targetExamDates: state.targetExamDates,
    now: new Date(),
  });

  const subjects: SubjectOverviewBundle[] = masteryAgg.subjects.map((subj) => {
    const beforeAfter = computeBeforeAfterComparison({
      subject: subj.subject,
      records: evidenceRecords,
      currentTopics: subj.topics,
    });

    const subjAttempts = state.comprehensiveAttempts
      .filter((a) => a.subject === subj.subject)
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1));

    const reviewedTopicsInSubj = new Set(
      fsrs.queue
        .filter((c) => c.subject === subj.subject && (c.reps ?? 0) > 0)
        .map((c) => c.topicId)
    ).size;

    const readiness = computeComprehensiveReadiness({
      subject: subj.subject,
      hasBaseline: beforeAfter.milestoneCount >= 1,
      weakTopicsCount: subj.priorityGaps.length,
      reviewedTopicsCount: reviewedTopicsInSubj,
      recentAttemptsCount: subjAttempts.filter((a) => a.status === "submitted").length,
    });

    return {
      ...subj,
      targetExamDate: state.targetExamDates[subj.subject] ?? null,
      beforeAfter,
      comprehensiveReadiness: readiness,
      recentComprehensiveAttempts: subjAttempts.slice(0, 6).map((a: StoredComprehensiveAttempt) => ({
        id: a.id,
        title: a.title,
        status: a.status,
        createdAt: a.createdAt,
        submittedAt: a.submittedAt,
        scoreEarned: a.gradingResult?.scoreEarned ?? null,
        scoreMax: a.gradingResult?.scoreMax ?? 10,
        understandingPercent: a.gradingResult?.understandingPercent ?? null,
      })),
    };
  });

  const history = buildUnifiedHistory(rawHistoryEntries);
  const historyCounts = summarizeHistoryCounts(history);

  return {
    overview: {
      overall: masteryAgg.overall,
      subjects,
      fsrs: {
        queue: fsrs.queue,
        eligibleCount: fsrs.eligibleCount,
        dueNowCount: fsrs.dueNowCount,
        upcomingCount: fsrs.upcomingCount,
        reviewedCount: fsrs.reviewedCount,
      },
      history,
      historyCounts,
      targetExamDates: state.targetExamDates,
      storageMode,
      generatedAt: new Date().toISOString(),
    },
    state,
    storageMode,
  };
}
