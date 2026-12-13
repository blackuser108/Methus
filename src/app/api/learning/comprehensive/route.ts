import { NextResponse } from "next/server";
import { requireSession } from "@/lib/supabase/server";
import { buildStudentLearningOverview } from "@/lib/services/learning-aggregator";
import { loadSubjectQuestionPool } from "@/lib/services/comprehensive-pool";
import {
  loadComprehensivePrivateKeys,
  loadStudentLearningState,
  saveComprehensivePrivateKeys,
  saveStudentLearningState,
  type StoredComprehensiveAttempt,
} from "@/lib/services/learning-store";
import {
  containsPrivateKeyFields,
  gradeComprehensiveSubmission,
  selectComprehensiveQuestions,
} from "@/lib/learning/comprehensive-builder.mjs";
import {
  getSubjectMeta,
  isTrackedSubject,
} from "@/lib/learning/subjects-catalog.mjs";

export const maxDuration = 30;

const uuidPattern =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const reply = (error: string, status: number) =>
  NextResponse.json({ error }, { status });

function safeAttemptResponse(attempt: StoredComprehensiveAttempt) {
  if (containsPrivateKeyFields(attempt)) {
    throw new Error("Attempt payload contains forbidden private key fields");
  }
  return attempt;
}

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;

  const params = new URL(request.url).searchParams;
  const attemptId = params.get("attemptId");
  const subjectParam = params.get("subject");

  try {
    const loaded = await loadStudentLearningState(session.user.id);

    if (attemptId) {
      if (!uuidPattern.test(attemptId)) {
        return reply("Mã bài kiểm tra tổng không hợp lệ.", 400);
      }
      const found = loaded.state.comprehensiveAttempts.find((a) => a.id === attemptId);
      if (!found) {
        return reply("Không tìm thấy bài kiểm tra tổng thuộc tài khoản của bạn.", 404);
      }
      return NextResponse.json(
        { attempt: safeAttemptResponse(found), storageMode: loaded.storageMode },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    const attempts =
      subjectParam && isTrackedSubject(subjectParam)
        ? loaded.state.comprehensiveAttempts.filter((a) => a.subject === subjectParam)
        : loaded.state.comprehensiveAttempts;

    const sorted = [...attempts]
      .sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1))
      .map(safeAttemptResponse);

    return NextResponse.json(
      { attempts: sorted, storageMode: loaded.storageMode },
      { headers: { "Cache-Control": "private, no-store" } }
    );
  } catch (err) {
    console.error("[api/learning/comprehensive] GET failed:", err);
    return reply("Không thể tải danh sách bài kiểm tra tổng lúc này.", 503);
  }
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return reply("Dữ liệu yêu cầu không hợp lệ.", 400);
  }

  const action = body.action;
  const userId = session.user.id;
  try {
    const loaded = await loadStudentLearningState(userId);
    const state = loaded.state;

    // =========================================================================
    // START a new subject-specific Comprehensive Test
    // =========================================================================
    if (action === "start") {
      const subject = body.subject;
      if (!isTrackedSubject(subject)) {
        return reply("Chọn môn Giải tích 1 hoặc Đại số tuyến tính.", 400);
      }

      const forceNew = body.forceNew === true;
      const existingActive = state.comprehensiveAttempts.find(
        (a) => a.subject === subject && a.status === "in_progress"
      );
      if (existingActive && !forceNew) {
        return NextResponse.json(
          {
            attempt: safeAttemptResponse(existingActive),
            resumed: true,
            storageMode: loaded.storageMode,
          },
          { headers: { "Cache-Control": "private, no-store" } }
        );
      }

      const { overview } = await buildStudentLearningOverview({
        client: session.client,
        userId,
        preloadedState: loaded,
      });
      const subjectOverview = overview.subjects.find((s) => s.subject === subject);
      const pool = await loadSubjectQuestionPool(subject);
      if (pool.length === 0) {
        return reply("Chưa có câu hỏi đủ điều kiện cho môn học này.", 503);
      }

      const requestedCount = Number(body.questionCount);
      const targetCount =
        Number.isFinite(requestedCount) && requestedCount >= 6 && requestedCount <= 12
          ? Math.trunc(requestedCount)
          : Math.min(10, pool.length);

      const priorCount = state.comprehensiveAttempts.filter(
        (a) => a.subject === subject
      ).length;

      const selection = selectComprehensiveQuestions({
        subject,
        pool,
        topicMastery: subjectOverview?.topics ?? [],
        targetCount,
        seed: priorCount + 1,
      });

      if (selection.publicQuestions.length === 0) {
        return reply("Không thể tạo bộ câu hỏi kiểm tra tổng lúc này.", 503);
      }

      const meta = getSubjectMeta(subject)!;
      const attemptId = crypto.randomUUID();
      const attemptNumber = priorCount + 1;

      const attempt: StoredComprehensiveAttempt = {
        id: attemptId,
        subject,
        subjectTitle: meta.title,
        title: `Bài kiểm tra tổng ${meta.title} #${attemptNumber}`,
        status: "in_progress",
        createdAt: new Date().toISOString(),
        submittedAt: null,
        startedEarly: !(subjectOverview?.comprehensiveReadiness.recommended ?? false),
        selectionSummary: selection.summary,
        questions: selection.publicQuestions,
        answers: {},
        gradingResult: null,
      };

      // Save private answer keys strictly on server BEFORE persisting public attempt
      await saveComprehensivePrivateKeys({
        studentId: userId,
        attemptId,
        subject,
        keys: selection.privateKeysById,
      });

      // Replace any abandoned in-progress attempt of the same subject only if forceNew was requested
      const baseAttempts = forceNew
        ? state.comprehensiveAttempts.filter(
            (a) => !(a.subject === subject && a.status === "in_progress")
          )
        : state.comprehensiveAttempts;
      const nextState = {
        ...state,
        comprehensiveAttempts: [...baseAttempts, attempt].slice(-40),
      };

      const storageMode = await saveStudentLearningState(userId, nextState);

      return NextResponse.json(
        {
          attempt: safeAttemptResponse(attempt),
          resumed: false,
          readiness: subjectOverview?.comprehensiveReadiness ?? null,
          storageMode,
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    // =========================================================================
    // SUBMIT and grade a Comprehensive Test server-side
    // =========================================================================
    if (action === "submit") {
      const attemptId = typeof body.attemptId === "string" ? body.attemptId.trim() : "";
      if (!uuidPattern.test(attemptId)) {
        return reply("Mã bài kiểm tra tổng không hợp lệ.", 400);
      }

      const idx = state.comprehensiveAttempts.findIndex((a) => a.id === attemptId);
      if (idx === -1) {
        return reply("Không tìm thấy bài kiểm tra tổng thuộc tài khoản của bạn.", 404);
      }

      const attempt = state.comprehensiveAttempts[idx];
      if (attempt.status === "submitted" && attempt.gradingResult) {
        const { overview } = await buildStudentLearningOverview({
          client: session.client,
          userId,
          preloadedState: loaded,
        });
        return NextResponse.json(
          {
            attempt: safeAttemptResponse(attempt),
            overview,
            storageMode: loaded.storageMode,
          },
          { headers: { "Cache-Control": "private, no-store" } }
        );
      }

      const rawAnswers = body.answers;
      if (!rawAnswers || typeof rawAnswers !== "object" || Array.isArray(rawAnswers)) {
        return reply("Định dạng câu trả lời không hợp lệ.", 400);
      }

      // Sanitize answers to only known question IDs
      const validIds = new Set(attempt.questions.map((q) => q.id));
      const cleanAnswers: Record<string, string | Record<string, string | null> | null> = {};
      for (const [qId, val] of Object.entries(rawAnswers as Record<string, unknown>)) {
        if (!validIds.has(qId)) continue;
        if (val == null) {
          cleanAnswers[qId] = null;
        } else if (typeof val === "string") {
          cleanAnswers[qId] = val.trim().slice(0, 64);
        } else if (typeof val === "object" && !Array.isArray(val)) {
          const sub: Record<string, string | null> = {};
          for (const [k, v] of Object.entries(val as Record<string, unknown>)) {
            if (/^[A-E]$/i.test(k)) {
              const normalized =
                typeof v === "string" ? v.trim().toLowerCase() : "";
              sub[k.toUpperCase()] =
                normalized === "true" || normalized === "false" ? normalized : null;
            }
          }
          cleanAnswers[qId] = sub;
        }
      }

      // Load server-only private keys (with automatic reconstruction from server pool if cold memory restart)
      let privateKeys = await loadComprehensivePrivateKeys({
        studentId: userId,
        attemptId,
      });
      if (!privateKeys) {
        const pool = await loadSubjectQuestionPool(attempt.subject);
        const byId = new Map(pool.map((q) => [q.id, q]));
        privateKeys = {};
        for (const q of attempt.questions) {
          const matched = byId.get(q.id);
          if (matched) {
            privateKeys[q.id] = {
              submissionType: q.submissionType,
              answer: matched.answer ?? null,
              groupAnswers: matched.groupAnswers ?? null,
              maxPoints: q.maxPoints,
              topicId: q.topicId,
              topicLabel: q.topicLabel,
              hintTopic: q.topicLabel,
            };
          }
        }
      }

      // Fail closed before finalizing if any private grading key is unavailable
      const hasAllKeys = attempt.questions.every((q) => Boolean(privateKeys?.[q.id]));
      if (!hasAllKeys) {
        return reply(
          "Hệ thống chấm bài tạm thời chưa truy cập được bộ đáp án. Bài làm của bạn chưa bị chốt, vui lòng thử nộp lại.",
          503
        );
      }

      const submittedAt = new Date().toISOString();
      const gradingResult = gradeComprehensiveSubmission({
        attemptId,
        subject: attempt.subject,
        publicQuestions: attempt.questions,
        privateKeysById: privateKeys,
        answers: cleanAnswers,
        submittedAt,
      });

      const updatedAttempt: StoredComprehensiveAttempt = {
        ...attempt,
        status: "submitted",
        submittedAt,
        answers: cleanAnswers,
        gradingResult,
      };

      const nextState = {
        ...state,
        comprehensiveAttempts: state.comprehensiveAttempts.map((item, i) =>
          i === idx ? updatedAttempt : item
        ),
      };
      const storageMode = await saveStudentLearningState(userId, nextState);

      const { overview } = await buildStudentLearningOverview({
        client: session.client,
        userId,
        preloadedState: { state: nextState, storageMode },
      });

      return NextResponse.json(
        {
          attempt: safeAttemptResponse(updatedAttempt),
          overview,
          storageMode,
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return reply("Thao tác bài kiểm tra tổng không hợp lệ.", 400);
  } catch (err) {
    console.error("[api/learning/comprehensive] POST failed:", err);
    return reply("Hệ thống bài kiểm tra tổng đang tạm bận, vui lòng thử lại.", 503);
  }
}
