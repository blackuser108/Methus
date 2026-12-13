"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Clock,
  Loader2,
  Lock,
  Maximize2,
  ShieldAlert,
  ShieldCheck,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { LatexText } from "@/components/ui/LatexText";
import { Modal } from "@/components/ui/Modal";
import { MascotClawBlack, PuzzleLockBlue } from "@/components/ui/MethusMascots";
import type { AssignmentModel } from "@/lib/models/domain";
import {
  type AssignmentExamConfig,
  type ExamQuestion,
  SUBMIT_REASON_LEFT_SCREEN,
  SUBMIT_REASON_TIMEOUT,
  computeExamDeadlineFrom,
  evaluateQuizSubmissionDetailed,
  generateAttemptEssays,
  generateAttemptQuestions,
  getEffectiveEssayCount,
  getExamScoreAllocation,
  getExamWindowStatusAt,
  isSectionedExamConfig,
  isTrueFalseQuestion,
  parseAssignmentExamConfig,
  resolveQuizDataFromSubmission,
} from "@/lib/models/exam";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import {
  type ExamAttemptDraft,
  type SectionLocksState,
  finalizeAndSubmitExam,
  loadExamDraft,
  saveExamDraft,
} from "@/lib/services/exam-draft";
import { extractErrorMessage, formatCountdown } from "@/lib/utils/format";

export default function StudentExamTakingPage() {
  const params = useParams<{ classId: string; assignmentId: string }>();
  const { classId, assignmentId } = params;
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();

  const [assignment, setAssignment] = useState<AssignmentModel | null>(null);
  const [examConfig, setExamConfig] = useState<AssignmentExamConfig | null>(
    null
  );
  const [questions, setQuestions] = useState<ExamQuestion[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [trueFalseAnswers, setTrueFalseAnswers] = useState<
    Record<string, Record<string, boolean>>
  >({});
  const [activeDisplayNumber, setActiveDisplayNumber] = useState<number>(1);
  const [focusViolations, setFocusViolations] = useState<number>(0);
  const [sectionLocks, setSectionLocks] = useState<SectionLocksState>({});

  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionReady, setSessionReady] = useState(false);
  const [fullscreenError, setFullscreenError] = useState<string | null>(null);
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [confirmNextOpen, setConfirmNextOpen] = useState(false);
  const [violationModalMsg, setViolationModalMsg] = useState<string | null>(
    null
  );

  const startedAtRef = useRef<Date>(new Date());
  const deadlineRef = useRef<Date>(new Date());
  const hasSubmittedRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const answersRef = useRef(answers);
  const tfAnswersRef = useRef(trueFalseAnswers);
  const questionsRef = useRef(questions);
  const assignmentRef = useRef(assignment);
  const configRef = useRef(examConfig);
  const violationsRef = useRef(focusViolations);
  const sectionLocksRef = useRef(sectionLocks);
  const lastViolationTsRef = useRef(0);

  useEffect(() => {
    sectionLocksRef.current = sectionLocks;
  }, [sectionLocks]);

  useEffect(() => {
    answersRef.current = answers;
  }, [answers]);
  useEffect(() => {
    tfAnswersRef.current = trueFalseAnswers;
  }, [trueFalseAnswers]);
  useEffect(() => {
    questionsRef.current = questions;
  }, [questions]);
  useEffect(() => {
    assignmentRef.current = assignment;
  }, [assignment]);
  useEffect(() => {
    configRef.current = examConfig;
  }, [examConfig]);
  useEffect(() => {
    violationsRef.current = focusViolations;
  }, [focusViolations]);

  const buildCurrentDraft = useCallback(
    (
      step: ExamAttemptDraft["step"],
      overrides?: Partial<ExamAttemptDraft>
    ): ExamAttemptDraft | null => {
      const curAssignment = assignmentRef.current;
      const curConfig = configRef.current;
      if (!profile || !curAssignment || !curConfig) return null;

      const existingDraft = loadExamDraft(curAssignment.id, profile.id);
      const curQuestions = questionsRef.current;

      const selectedEssays =
        existingDraft?.selectedEssayNumbers &&
          existingDraft.selectedEssayNumbers.length > 0
          ? existingDraft.selectedEssayNumbers
            .map((n) =>
              curConfig.essayQuestions.find((eq) => eq.number === n)
            )
            .filter((eq): eq is NonNullable<typeof eq> => Boolean(eq))
          : generateAttemptEssays(curConfig);

      const defaultEssays = selectedEssays.map((eq) => {
        const prev = existingDraft?.essayAnswers.find(
          (e) => e.questionNumber === eq.number
        );
        return (
          prev ?? {
            questionNumber: eq.number,
            imageUrl: null,
            storagePath: null,
            storageProvider: null,
            fileName: null,
            fileSizeBytes: null,
            uploadStatus: "idle" as const,
            uploadError: null,
            ocrText: "",
            ocrConfidence: null,
            ocrStatus: "waiting" as const,
            ocrWarning: null,
            ocrHighlightSnippet: null,
            studentEditedOcr: false,
            confirmedAt: null,
          }
        );
      });

      return {
        ...(existingDraft ?? {}),
        assignmentId: curAssignment.id,
        studentId: profile.id,
        step,
        startedAtIso: startedAtRef.current.toISOString(),
        deadlineIso: deadlineRef.current.toISOString(),
        selectedQuestionNumbers: curQuestions.map((q) => q.number),
        selectedEssayNumbers: selectedEssays.map((eq) => eq.number),
        answers: { ...answersRef.current },
        trueFalseAnswers: Object.fromEntries(
          Object.entries(tfAnswersRef.current).map(([k, v]) => [k, { ...v }])
        ),
        focusViolations: violationsRef.current,
        sectionLocks: {
          ...(existingDraft?.sectionLocks ?? {}),
          ...sectionLocksRef.current,
        },
        objectiveSavedAtIso:
          step !== "objective" && step !== "mcq" && step !== "true_false"
            ? new Date().toISOString()
            : existingDraft?.objectiveSavedAtIso ?? null,
        vivaContext: existingDraft?.vivaContext ?? null,
        vivaRecords: existingDraft?.vivaRecords ?? [],
        vivaCompleted: existingDraft?.vivaCompleted ?? false,
        vivaCompletedAtIso: existingDraft?.vivaCompletedAtIso ?? null,
        vivaUnderstandingPct: existingDraft?.vivaUnderstandingPct ?? null,
        vivaAiSummary: existingDraft?.vivaAiSummary ?? null,
        essayAnswers: defaultEssays,
        ...overrides,
        updatedAtIso: new Date().toISOString(),
      };
    },
    [profile]
  );

  // Tự động lưu bản nháp khi thí sinh chọn đáp án
  useEffect(() => {
    if (!sessionReady || isLoading || !configRef.current) return;
    const isSec = isSectionedExamConfig(configRef.current);
    const hasMcq = questionsRef.current.some((q) => !isTrueFalseQuestion(q));
    const currentStep: ExamAttemptDraft["step"] = !isSec
      ? "objective"
      : hasMcq && !sectionLocksRef.current.mcqLocked
        ? "mcq"
        : "true_false";
    const draft = buildCurrentDraft(currentStep);
    if (draft) saveExamDraft(draft);
  }, [answers, trueFalseAnswers, focusViolations, sectionLocks, sessionReady, isLoading, buildCurrentDraft]);

  const forceAutoSubmit = useCallback(
    async (reason: string) => {
      if (isSubmittingRef.current || hasSubmittedRef.current || !profile) return;
      const curAssignment = assignmentRef.current;
      const curConfig = configRef.current;
      if (!curAssignment || !curConfig) return;

      isSubmittingRef.current = true;
      setIsTransitioning(true);
      setConfirmNextOpen(false);

      const draft = buildCurrentDraft("objective");
      if (!draft) {
        isSubmittingRef.current = false;
        setIsTransitioning(false);
        return;
      }

      try {
        await finalizeAndSubmitExam({
          assignmentId: curAssignment.id,
          assignmentTitle: curAssignment.title,
          studentId: profile.id,
          studentName: profile.fullName,
          maxScore: curAssignment.maxScore,
          examConfig: curConfig,
          attemptQuestions: questionsRef.current,
          draft,
          autoSubmitted: true,
          submitReason: reason,
        });
        hasSubmittedRef.current = true;
        try {
          if (document.fullscreenElement && document.exitFullscreen) {
            await document.exitFullscreen();
          }
        } catch {
          // Ignore
        }
        toast.showError(
          reason === SUBMIT_REASON_LEFT_SCREEN
            ? "Đã vượt quá số lần vi phạm Thi Tập trung — hệ thống đã tự động nộp bài."
            : "Đã hết thời gian làm bài — hệ thống đã tự động nộp bài."
        );
        router.replace(
          `/sv/lop/${classId}/bai-tap/${curAssignment.id}/ket-qua`
        );
      } catch (error) {
        isSubmittingRef.current = false;
        setIsTransitioning(false);
        toast.showError(`Không thể tự động nộp bài: ${extractErrorMessage(error)}`);
      }
    },
    [buildCurrentDraft, classId, profile, router, toast]
  );

  const handleProceedToNextStep = useCallback(async () => {
    if (isTransitioning || !profile || !assignment || !examConfig) return;
    setIsTransitioning(true);
    setConfirmNextOpen(false);

    try {
      const isSectioned = isSectionedExamConfig(examConfig);
      const scQs = questionsRef.current.filter((q) => !isTrueFalseQuestion(q));
      const tfQs = questionsRef.current.filter((q) => isTrueFalseQuestion(q));
      const essaysTotal = getEffectiveEssayCount(examConfig);

      if (isSectioned) {
        const alloc = getExamScoreAllocation(examConfig, assignment.maxScore);
        const curLocks = sectionLocksRef.current;
        const activeObjSection: "mcq" | "true_false" =
          scQs.length > 0 && !curLocks.mcqLocked ? "mcq" : "true_false";

        if (activeObjSection === "mcq") {
          const mcqEval = evaluateQuizSubmissionDetailed(
            {
              answers: answersRef.current,
              trueFalseAnswers: {},
              selectedQuestionNumbers: scQs.map((q) => q.number),
              note: "",
              autoSubmitted: false,
              focusViolations: violationsRef.current,
              interviewCompleted: false,
              interviewRecords: [],
              essayAnswers: [],
            },
            scQs,
            alloc.mcqMaxScore ?? alloc.objectiveMaxScore,
            {
              examTemplate: examConfig.examTemplate,
              mcqMaxScore: alloc.mcqMaxScore ?? alloc.objectiveMaxScore,
              trueFalseMaxScore: 0,
              allOrNothingTrueFalse: true,
            }
          );
          const nextLocks: SectionLocksState = { ...curLocks, mcqLocked: true };
          const mcqResult = {
            answeredCount: mcqEval.answeredCount,
            correctCount: mcqEval.correctCount,
            totalQuestions: scQs.length,
            score: mcqEval.mcqScore ?? mcqEval.autoScore,
            maxScore: mcqEval.mcqMaxScore ?? alloc.mcqMaxScore ?? alloc.objectiveMaxScore,
            submittedAtIso: new Date().toISOString(),
          };

          if (examConfig.vivaEnabled) {
            const draft = buildCurrentDraft("viva_mcq", {
              sectionLocks: nextLocks,
              mcqResult,
            });
            if (draft) saveExamDraft(draft);
            router.replace(
              `/sv/lop/${classId}/bai-tap/${assignment.id}/van-dap?section=mcq`
            );
            return;
          }

          if (tfQs.length > 0) {
            sectionLocksRef.current = nextLocks;
            setSectionLocks(nextLocks);
            const draft = buildCurrentDraft("true_false", {
              sectionLocks: nextLocks,
              mcqResult,
            });
            if (draft) saveExamDraft(draft);
            setIsTransitioning(false);
            toast.showSuccess("Đã khóa Phần I · Mở khóa Phần II (Đúng / Sai).");
            return;
          }

          if (essaysTotal > 0) {
            const draft = buildCurrentDraft("essay", {
              sectionLocks: { ...nextLocks, tfLocked: true },
              mcqResult,
              vivaCompleted: true,
            });
            if (draft) saveExamDraft(draft);
            router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/tu-luan`);
            return;
          }

          const draft = buildCurrentDraft("done", {
            sectionLocks: { ...nextLocks, tfLocked: true, essayLocked: true },
            mcqResult,
            vivaCompleted: true,
          });
          if (!draft) return;
          await finalizeAndSubmitExam({
            assignmentId: assignment.id,
            assignmentTitle: assignment.title,
            studentId: profile.id,
            studentName: profile.fullName,
            maxScore: assignment.maxScore,
            examConfig,
            attemptQuestions: questionsRef.current,
            draft,
          });
          hasSubmittedRef.current = true;
          toast.showSuccess("Đã nộp toàn bộ bài thi thành công!");
          router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`);
          return;
        }

        // activeObjSection === "true_false"
        const tfEval = evaluateQuizSubmissionDetailed(
          {
            answers: {},
            trueFalseAnswers: tfAnswersRef.current,
            selectedQuestionNumbers: tfQs.map((q) => q.number),
            note: "",
            autoSubmitted: false,
            focusViolations: violationsRef.current,
            interviewCompleted: false,
            interviewRecords: [],
            essayAnswers: [],
          },
          tfQs,
          alloc.trueFalseMaxScore ?? alloc.objectiveMaxScore,
          {
            examTemplate: examConfig.examTemplate,
            mcqMaxScore: 0,
            trueFalseMaxScore: alloc.trueFalseMaxScore ?? alloc.objectiveMaxScore,
            allOrNothingTrueFalse: true,
          }
        );
        const nextLocks: SectionLocksState = {
          ...curLocks,
          mcqLocked: true,
          tfLocked: true,
        };
        const tfResult = {
          answeredCount: tfEval.answeredCount,
          correctCount: tfEval.correctCount,
          totalQuestions: tfQs.length,
          score: tfEval.trueFalseScore ?? tfEval.autoScore,
          maxScore: tfEval.trueFalseMaxScore ?? alloc.trueFalseMaxScore ?? alloc.objectiveMaxScore,
          submittedAtIso: new Date().toISOString(),
        };

        if (examConfig.vivaEnabled) {
          const draft = buildCurrentDraft("viva_tf", {
            sectionLocks: nextLocks,
            tfResult,
          });
          if (draft) saveExamDraft(draft);
          router.replace(
            `/sv/lop/${classId}/bai-tap/${assignment.id}/van-dap?section=true_false`
          );
          return;
        }

        if (essaysTotal > 0) {
          const draft = buildCurrentDraft("essay", {
            sectionLocks: nextLocks,
            tfResult,
            vivaCompleted: true,
          });
          if (draft) saveExamDraft(draft);
          router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/tu-luan`);
          return;
        }

        const draft = buildCurrentDraft("done", {
          sectionLocks: { ...nextLocks, essayLocked: true },
          tfResult,
          vivaCompleted: true,
        });
        if (!draft) return;
        await finalizeAndSubmitExam({
          assignmentId: assignment.id,
          assignmentTitle: assignment.title,
          studentId: profile.id,
          studentName: profile.fullName,
          maxScore: assignment.maxScore,
          examConfig,
          attemptQuestions: questionsRef.current,
          draft,
        });
        hasSubmittedRef.current = true;
        toast.showSuccess("Đã nộp toàn bộ bài thi thành công!");
        router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`);
        return;
      }

      // Legacy non-sectioned mode
      if (examConfig.vivaEnabled) {
        const draft = buildCurrentDraft("viva");
        if (draft) saveExamDraft(draft);
        router.replace(
          `/sv/lop/${classId}/bai-tap/${assignment.id}/van-dap`
        );
        return;
      }

      if (essaysTotal > 0) {
        const draft = buildCurrentDraft("essay");
        if (draft) {
          draft.vivaCompleted = true;
          saveExamDraft(draft);
        }
        router.replace(
          `/sv/lop/${classId}/bai-tap/${assignment.id}/tu-luan`
        );
        return;
      }

      // Đề không bật Vấn đáp & không có Tự luận -> nộp trực tiếp
      const draft = buildCurrentDraft("objective");
      if (!draft) return;
      draft.vivaCompleted = true;
      await finalizeAndSubmitExam({
        assignmentId: assignment.id,
        assignmentTitle: assignment.title,
        studentId: profile.id,
        studentName: profile.fullName,
        maxScore: assignment.maxScore,
        examConfig,
        attemptQuestions: questionsRef.current,
        draft,
      });
      hasSubmittedRef.current = true;
      try {
        if (document.fullscreenElement && document.exitFullscreen) {
          await document.exitFullscreen();
        }
      } catch {
        // Ignore
      }
      toast.showSuccess("Đã nộp toàn bộ bài thi thành công!");
      router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`);
    } catch (error) {
      setIsTransitioning(false);
      toast.showError(extractErrorMessage(error));
    }
  }, [assignment, buildCurrentDraft, classId, examConfig, isTransitioning, profile, router, toast]);

  // Tải đề thi & khôi phục bản nháp nếu đang làm dở
  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!profile || !assignmentId) return;
      try {
        const [a, existing] = await Promise.all([
          assignmentsService.getById(assignmentId),
          submissionsService.getByAssignmentAndStudent({
            assignmentId,
            studentId: profile.id,
          }),
        ]);
        if (!active) return;

        if (!a) {
          toast.showError("Không tìm thấy bài tập / kíp thi.");
          router.replace(`/sv/lop/${classId}`);
          return;
        }

        if (existing) {
          hasSubmittedRef.current = true;
          const quiz = resolveQuizDataFromSubmission(existing);
          if (quiz?.interviewCompleted) {
            router.replace(
              `/sv/lop/${classId}/bai-tap/${assignmentId}/ket-qua`
            );
          } else {
            router.replace(
              `/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap`
            );
          }
          return;
        }

        const cfg = parseAssignmentExamConfig(a);
        if (getExamWindowStatusAt(cfg, new Date()) !== "open") {
          toast.showError(
            "Kíp thi hiện không trong thời gian mở. Không thể làm bài."
          );
          router.replace(`/sv/lop/${classId}`);
          return;
        }

        const existingDraft = loadExamDraft(a.id, profile.id);
        if (existingDraft && existingDraft.step === "viva") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap`);
          return;
        }
        if (existingDraft && existingDraft.step === "viva_mcq") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=mcq`);
          return;
        }
        if (existingDraft && existingDraft.step === "viva_tf") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=true_false`);
          return;
        }
        if (existingDraft && existingDraft.step === "viva_essay") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=essay`);
          return;
        }
        if (existingDraft && existingDraft.step === "essay") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/tu-luan`);
          return;
        }

        let resolvedQs: ExamQuestion[] = [];
        if (existingDraft && existingDraft.selectedQuestionNumbers.length > 0) {
          const byNum = new Map(cfg.questions.map((q) => [q.number, q]));
          resolvedQs = existingDraft.selectedQuestionNumbers
            .map((n) => byNum.get(n))
            .filter((q): q is ExamQuestion => Boolean(q));
        }
        if (resolvedQs.length === 0) {
          resolvedQs = generateAttemptQuestions(cfg);
        }

        if (resolvedQs.length === 0 && cfg.essayQuestions.length === 0) {
          toast.showError("Kíp thi chưa có câu hỏi nào.");
          router.replace(`/sv/lop/${classId}`);
          return;
        }

        // Nếu đề chỉ có tự luận không có TN/ĐS
        if (resolvedQs.length === 0 && getEffectiveEssayCount(cfg) > 0) {
          const pickedEssays = generateAttemptEssays(cfg);
          const now = new Date();
          const deadline = computeExamDeadlineFrom(cfg, now);
          startedAtRef.current = now;
          deadlineRef.current = deadline;
          setAssignment(a);
          setExamConfig(cfg);
          const draft: ExamAttemptDraft = {
            assignmentId: a.id,
            studentId: profile.id,
            step: "essay",
            startedAtIso: now.toISOString(),
            deadlineIso: deadline.toISOString(),
            selectedQuestionNumbers: [],
            selectedEssayNumbers: pickedEssays.map((eq) => eq.number),
            answers: {},
            trueFalseAnswers: {},
            focusViolations: 0,
            sectionLocks: { mcqLocked: true, tfLocked: true, essayLocked: false },
            vivaRecords: [],
            vivaCompleted: !cfg.vivaEnabled || !isSectionedExamConfig(cfg),
            essayAnswers: pickedEssays.map((eq) => ({
              questionNumber: eq.number,
              imageUrl: null,
              storagePath: null,
              storageProvider: null,
              fileName: null,
              fileSizeBytes: null,
              uploadStatus: "idle",
              uploadError: null,
              ocrText: "",
              ocrConfidence: null,
              ocrStatus: "waiting",
              ocrWarning: null,
              ocrHighlightSnippet: null,
              studentEditedOcr: false,
              confirmedAt: null,
            })),
            updatedAtIso: now.toISOString(),
          };
          saveExamDraft(draft);
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/tu-luan`);
          return;
        }

        if (existingDraft) {
          startedAtRef.current = new Date(existingDraft.startedAtIso);
          deadlineRef.current = new Date(existingDraft.deadlineIso);
          setAnswers(existingDraft.answers ?? {});
          setTrueFalseAnswers(existingDraft.trueFalseAnswers ?? {});
          setFocusViolations(existingDraft.focusViolations ?? 0);
          const restoredLocks = existingDraft.sectionLocks ?? {};
          if (existingDraft.step === "true_false") {
            restoredLocks.mcqLocked = true;
          }
          setSectionLocks(restoredLocks);
          sectionLocksRef.current = restoredLocks;
          const left = Math.max(
            0,
            Math.floor((deadlineRef.current.getTime() - Date.now()) / 1000)
          );
          setRemainingSeconds(left);
          setSessionReady(true);
        } else if (Boolean(document.fullscreenElement)) {
          const now = new Date();
          const deadline = computeExamDeadlineFrom(cfg, now);
          startedAtRef.current = now;
          deadlineRef.current = deadline;
          setRemainingSeconds(
            Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000))
          );
          setSessionReady(true);
        }

        setAssignment(a);
        setExamConfig(cfg);
        setQuestions(resolvedQs);
        setIsLoading(false);
      } catch (error) {
        if (!active) return;
        toast.showError(extractErrorMessage(error));
        router.replace(`/sv/lop/${classId}`);
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [assignmentId, classId, profile, router, toast]);

  // Đồng hồ đếm ngược
  useEffect(() => {
    if (isLoading || !sessionReady || hasSubmittedRef.current) return;
    if (remainingSeconds <= 0) {
      void forceAutoSubmit(SUBMIT_REASON_TIMEOUT);
      return;
    }

    const id = window.setInterval(() => {
      if (hasSubmittedRef.current || isSubmittingRef.current) {
        window.clearInterval(id);
        return;
      }
      const left = Math.floor(
        (deadlineRef.current.getTime() - Date.now()) / 1000
      );
      if (left <= 0) {
        window.clearInterval(id);
        setRemainingSeconds(0);
        void forceAutoSubmit(SUBMIT_REASON_TIMEOUT);
      } else {
        setRemainingSeconds(left);
      }
    }, 1000);

    return () => window.clearInterval(id);
  }, [isLoading, sessionReady, remainingSeconds, forceAutoSubmit]);

  // Giám sát Thi Tập trung (0/3 vi phạm)
  useEffect(() => {
    if (isLoading || !sessionReady || !examConfig) return;
    const maxV = examConfig.maxFocusViolations || 3;

    const recordViolation = (reasonLabel: string) => {
      if (hasSubmittedRef.current || isSubmittingRef.current) return;
      const now = Date.now();
      if (now - lastViolationTsRef.current < 1500) return;
      lastViolationTsRef.current = now;

      const next = violationsRef.current + 1;
      violationsRef.current = next;
      setFocusViolations(next);

      if (next >= maxV) {
        void forceAutoSubmit(SUBMIT_REASON_LEFT_SCREEN);
      } else {
        setViolationModalMsg(
          `Hệ thống phát hiện bạn vừa ${reasonLabel} (Vi phạm ${next}/${maxV}). Nếu chạm mốc ${maxV}/${maxV}, bài thi sẽ tự động nộp và ghi nhận vào báo cáo gửi Giảng viên.`
        );
      }
    };

    const handleVisibility = () => {
      if (document.hidden) {
        recordViolation("chuyển tab hoặc ẩn trình duyệt");
      }
    };

    const handleBeforeUnload = (e: BeforeUnloadEvent) => {
      if (!hasSubmittedRef.current) {
        e.preventDefault();
        e.returnValue = "";
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("beforeunload", handleBeforeUnload);
    return () => {
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("beforeunload", handleBeforeUnload);
    };
  }, [isLoading, sessionReady, examConfig, forceAutoSubmit]);

  const startSession = async (withFullscreen: boolean) => {
    if (!examConfig) return;
    setFullscreenError(null);
    if (withFullscreen) {
      try {
        if (document.documentElement.requestFullscreen) {
          await document.documentElement.requestFullscreen();
        }
      } catch {
        setFullscreenError(
          "Trình duyệt không cho phép bật toàn màn hình tự động. Bạn vẫn có thể bấm 'Vào làm bài (Thi Tập trung)' bên dưới."
        );
        return;
      }
    }
    const now = new Date();
    const deadline = computeExamDeadlineFrom(examConfig, now);
    startedAtRef.current = now;
    deadlineRef.current = deadline;
    setRemainingSeconds(
      Math.max(0, Math.floor((deadline.getTime() - now.getTime()) / 1000))
    );
    setSessionReady(true);
  };

  // Tách Phần I (Trắc nghiệm) và Phần II (Đúng / Sai) theo đúng thiết kế
  const { scEntries, tfEntries } = useMemo(() => {
    const sc: Array<{ q: ExamQuestion; displayNumber: number }> = [];
    const tf: Array<{ q: ExamQuestion; displayNumber: number }> = [];
    questions.forEach((q, idx) => {
      const entry = { q, displayNumber: idx + 1 };
      if (isTrueFalseQuestion(q)) tf.push(entry);
      else sc.push(entry);
    });
    return { scEntries: sc, tfEntries: tf };
  }, [questions]);

  const isQuestionAnswered = useCallback(
    (q: ExamQuestion) => {
      if (isTrueFalseQuestion(q)) {
        const tf = trueFalseAnswers[String(q.number)];
        return Boolean(tf && Object.keys(tf).length === q.options.length && q.options.length > 0);
      }
      return Boolean(answers[String(q.number)]);
    },
    [answers, trueFalseAnswers]
  );

  const isQuestionPartiallyAnswered = useCallback(
    (q: ExamQuestion) => {
      if (!isTrueFalseQuestion(q)) return false;
      const tf = trueFalseAnswers[String(q.number)];
      const count = tf ? Object.keys(tf).length : 0;
      return count > 0 && count < q.options.length;
    },
    [trueFalseAnswers]
  );

  const scAnswered = scEntries.filter(({ q }) => isQuestionAnswered(q)).length;
  const tfAnswered = tfEntries.filter(({ q }) => isQuestionAnswered(q)).length;
  const answeredCount = scAnswered + tfAnswered;
  const essayCount = examConfig ? getEffectiveEssayCount(examConfig) : 0;
  const totalExamQuestions = questions.length + essayCount;
  const maxViolations = examConfig?.maxFocusViolations ?? 3;

  const scrollToQuestion = (displayNum: number) => {
    setActiveDisplayNumber(displayNum);
    const el = document.getElementById(`exam-q-${displayNum}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  if (isLoading || !assignment || !examConfig) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F8F9F4] text-[#55585C]">
        <Loader2 className="h-8 w-8 animate-spin text-[#161514]" />
        <p className="text-sm font-semibold">Đang chuẩn bị đề thi...</p>
      </div>
    );
  }

  if (!sessionReady) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#F2FFC4] p-6">
        <div className="w-full max-w-[540px] rounded-[28px] border border-[#E9EAE5] bg-white p-7 text-center shadow-[0_24px_60px_rgba(22,21,20,0.08)] sm:p-8">
          <div className="mx-auto flex items-center justify-center gap-3">
            <MascotClawBlack className="h-14 w-14" />
            <PuzzleLockBlue className="h-14 w-14" />
          </div>
          <span className="mt-4 inline-flex items-center gap-1.5 rounded-full bg-[#FFD43B] px-3 py-1 text-xs font-extrabold text-[#161514]">
            Chế độ Thi Tập trung
          </span>
          <h1 className="mt-3 text-2xl font-extrabold tracking-tight text-[#161514]">
            Sẵn sàng vào kíp thi
          </h1>
          <p className="mt-1 text-sm font-bold text-[#4D6300]">
            {assignment.title}
          </p>

          <div className="mt-5 grid grid-cols-3 gap-2 rounded-[20px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5 text-xs">
            <div>
              <p className="font-extrabold text-[#161514]">Bước 1</p>
              <p className="mt-0.5 text-[#55585C]">
                {scEntries.length} TN &amp; {tfEntries.length} Đ/S
              </p>
            </div>
            <div className="border-x border-[#E9EAE5]">
              <p className="font-extrabold text-[#161514]">Bước 2</p>
              <p className="mt-0.5 text-[#55585C]">
                Vấn đáp AI ({questions.length} câu)
              </p>
            </div>
            <div>
              <p className="font-extrabold text-[#161514]">Bước 3</p>
              <p className="mt-0.5 text-[#55585C]">
                {essayCount > 0 ? `${essayCount} Tự luận OCR` : "Chấm điểm"}
              </p>
            </div>
          </div>

          <p className="mt-4 text-sm leading-relaxed text-[#55585C]">
            Hệ thống kích hoạt giám sát{" "}
            <strong className="text-[#161514]">
              Thi Tập trung (0/{maxViolations} vi phạm)
            </strong>
            . Nếu bạn chuyển tab hoặc rời màn hình quá {maxViolations} lần, bài
            thi sẽ tự động nộp và ghi nhận vào hồ sơ chấm điểm của Giảng viên.
          </p>

          {fullscreenError && (
            <div className="mt-4 rounded-[16px] border border-[#FFD43B] bg-[#FFF6E0] p-3 text-xs font-medium text-[#92400E]">
              {fullscreenError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void startSession(true)}
            className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-sm font-extrabold text-white transition hover:bg-[#3A3834]"
          >
            <Maximize2 className="h-4 w-4 text-[#CBF71F]" />
            Bật toàn màn hình &amp; Bắt đầu làm bài
          </button>

          <button
            type="button"
            onClick={() => void startSession(false)}
            className="mt-2.5 flex h-11 w-full items-center justify-center gap-2 rounded-full border border-[#E9EAE5] bg-white text-xs font-bold text-[#161514] transition hover:bg-[#F2FFC4]"
          >
            Vào làm bài trực tiếp (Thi Tập trung)
          </button>

          <button
            type="button"
            onClick={() => router.replace(`/sv/lop/${classId}`)}
            className="mt-4 inline-flex items-center gap-1.5 text-xs font-bold text-[#55585C] hover:text-[#161514]"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Quay lại lớp học
          </button>
        </div>
      </div>
    );
  }

  const isUrgent = remainingSeconds <= 60;
  const isSectioned = isSectionedExamConfig(examConfig);
  const activeObjSection: "mcq" | "true_false" | "all" = !isSectioned
    ? "all"
    : scEntries.length > 0 && !sectionLocks.mcqLocked
      ? "mcq"
      : tfEntries.length > 0
        ? "true_false"
        : "mcq";

  const showMcqSection =
    scEntries.length > 0 &&
    (activeObjSection === "all" || activeObjSection === "mcq");
  const showTfSection =
    tfEntries.length > 0 &&
    (activeObjSection === "all" || activeObjSection === "true_false");

  const activeSectionTotal =
    activeObjSection === "mcq"
      ? scEntries.length
      : activeObjSection === "true_false"
        ? tfEntries.length
        : questions.length;
  const activeSectionAnswered =
    activeObjSection === "mcq"
      ? scAnswered
      : activeObjSection === "true_false"
        ? tfAnswered
        : answeredCount;
  const unansweredObjective = activeSectionTotal - activeSectionAnswered;

  const nextStepLabel = isSectioned
    ? activeObjSection === "mcq"
      ? examConfig.vivaEnabled
        ? "Nộp Phần I & Vấn đáp AI"
        : tfEntries.length > 0
          ? "Khóa Phần I & Mở Phần II (Đúng/Sai)"
          : essayCount > 0
            ? "Khóa Phần I & Sang Tự luận"
            : "Nộp toàn bộ bài thi"
      : examConfig.vivaEnabled
        ? "Nộp Phần II & Vấn đáp AI"
        : essayCount > 0
          ? "Khóa Phần II & Sang Tự luận"
          : "Nộp toàn bộ bài thi"
    : examConfig.vivaEnabled
      ? "Hoàn thành"
      : essayCount > 0
        ? `Chuyển sang Phần III · Tự luận (${essayCount} câu)`
        : "Nộp toàn bộ bài thi";

  return (
    <div className="min-h-screen bg-[#F8F9F4] pb-16">
      {/* Sticky Exam Topbar */}
      <header className="sticky top-0 z-40 border-b border-[#E9EAE5] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1220px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[#CBF71F] text-lg font-extrabold text-[#161514]">
              m
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold text-[#161514] sm:text-base">
                {assignment.title}
              </h1>
              <p className="truncate text-xs font-medium text-[#55585C]">
                Bước 1/3 · Trắc nghiệm
                {essayCount > 0 ? ` và ${essayCount} câu Tự luận` : ""}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold ${focusViolations === 0
                ? "bg-[#FFF6E0] text-[#92400E]"
                : "bg-[#FFD6F5] text-[#9D174D]"
                }`}
            >
              {focusViolations === 0 ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              Thi Tập trung ({focusViolations}/{maxViolations})
            </span>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-sm font-extrabold tabular-nums ${isUrgent
                ? "bg-[#DC2626] text-white"
                : "bg-[#161514] text-white"
                }`}
            >
              <Clock className="h-4 w-4 text-[#CBF71F]" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>
          </div>
        </div>
      </header>

      {/* Main 2-Column Workspace */}
      <div className="mx-auto mt-6 grid max-w-[1220px] gap-6 px-4 sm:px-6 lg:grid-cols-[1fr_320px]">
        {/* Left: Yellow Hero Banner + Sections & Question Cards */}
        <div className="space-y-6">
          {/* Figma [SV]: trắc nghiệm Yellow Hero Banner */}
          <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#FFD43B] p-6 sm:flex-row sm:items-center">
            <div className="min-w-0">
              <span className="inline-flex rounded-full bg-[#161514] px-3 py-1 text-[11px] font-extrabold text-[#CBF71F]">
                {activeObjSection === "mcq"
                  ? "PHẦN I · TRẮC NGHIỆM (KHÓA CUỐN CHIẾU)"
                  : activeObjSection === "true_false"
                    ? "PHẦN II · ĐÚNG / SAI (ALL-OR-NOTHING)"
                    : "BƯỚC 1 · LÀM BÀI TRẮC NGHIỆM & ĐÚNG/SAI"}
              </span>
              <h2 className="mt-2.5 text-xl font-extrabold tracking-tight text-[#161514] sm:text-2xl">
                {activeObjSection === "mcq"
                  ? "Hoàn thành Phần I · Trắc nghiệm trước nhé!"
                  : activeObjSection === "true_false"
                    ? "Phần II · Nhận định Đúng / Sai đã mở khóa!"
                    : "Bình tĩnh, làm từng câu nhé!"}
              </h2>
              <p className="mt-1 text-xs font-semibold text-[#161514]/80 sm:text-sm">
                {activeObjSection === "mcq"
                  ? `Phần II và Phần III đang khóa — bạn đã làm ${scAnswered}/${scEntries.length} câu Trắc nghiệm.`
                  : activeObjSection === "true_false"
                    ? `Phần I đã khóa • Đúng/Sai chấm all-or-nothing — đã làm ${tfAnswered}/${tfEntries.length} câu.`
                    : `Chọn đáp án cẩn thận — bạn đã hoàn thành ${answeredCount}/${questions.length} câu hỏi khách quan.`}
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
              <MascotClawBlack className="h-14 w-14 sm:h-16 sm:w-16" />
              <PuzzleLockBlue className="h-14 w-14 sm:h-16 sm:w-16" />
            </div>
          </div>

          {/* Phần I · Trắc nghiệm khách quan */}
          {showMcqSection && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#F2FFC4] px-5 py-3.5">
                <h2 className="text-[15px] font-extrabold text-[#161514]">
                  Phần I · Trắc nghiệm khách quan (Câu{" "}
                  {scEntries[0].displayNumber} – Câu{" "}
                  {scEntries[scEntries.length - 1].displayNumber})
                </h2>
                <span className="rounded-full bg-white px-3.5 py-1 text-xs font-extrabold text-[#161514]">
                  Đã làm {scAnswered}/{scEntries.length} câu
                </span>
              </div>

              {scEntries.map(({ q, displayNumber }) => {
                const picked = answers[String(q.number)];
                const isActive = activeDisplayNumber === displayNumber;
                return (
                  <article
                    key={`${q.number}-${displayNumber}`}
                    id={`exam-q-${displayNumber}`}
                    onClick={() => setActiveDisplayNumber(displayNumber)}
                    className={`scroll-mt-24 rounded-[24px] border bg-white p-5 transition sm:p-6 ${isActive
                      ? "border-[#161514] shadow-[0_8px_24px_rgba(22,21,20,0.06)]"
                      : "border-[#E9EAE5]"
                      }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#161514] uppercase">
                        CÂU {displayNumber}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${picked
                          ? "bg-[#CBF71F] text-[#161514]"
                          : "bg-[#F8F9F4] text-[#55585C]"
                          }`}
                      >
                        {picked ? `Đã chọn ${picked}` : "Chưa chọn"}
                      </span>
                    </div>

                    <div className="mt-3.5 text-[15.5px] font-medium leading-relaxed text-[#161514]">
                      <LatexText text={q.question} />
                    </div>

                    {/* 2x2 Options Grid — Figma dark active fill */}
                    <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {q.options.map((opt) => {
                        const isSelected = picked === opt.label;
                        return (
                          <button
                            key={opt.label}
                            type="button"
                            disabled={isTransitioning}
                            onClick={() => {
                              setActiveDisplayNumber(displayNumber);
                              setAnswers((prev) => ({
                                ...prev,
                                [String(q.number)]: opt.label,
                              }));
                            }}
                            className={`flex w-full items-center gap-3 rounded-[16px] border px-4 py-3 text-left text-sm transition ${isSelected
                              ? "border-[#161514] bg-[#161514] font-bold text-white"
                              : "border-[#E9EAE5] bg-[#F8F9F4] text-[#161514] hover:border-[#161514] hover:bg-white"
                              }`}
                          >
                            <span
                              className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-extrabold transition ${isSelected
                                ? "bg-[#CBF71F] text-[#161514]"
                                : "border border-[#E9EAE5] bg-white text-[#161514]"
                                }`}
                            >
                              {opt.label}
                            </span>
                            <div className="min-w-0 flex-1 leading-snug">
                              <LatexText text={opt.text} />
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          {/* Phần II · Đúng / Sai */}
          {showTfSection && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#EEFBE8] px-5 py-3.5">
                <h2 className="text-[15px] font-extrabold text-[#161514]">
                  Phần II · Câu hỏi Đúng / Sai (Câu{" "}
                  {tfEntries[0].displayNumber} – Câu{" "}
                  {tfEntries[tfEntries.length - 1].displayNumber})
                </h2>
                <span className="rounded-full bg-white px-3.5 py-1 text-xs font-extrabold text-[#161514]">
                  Đã làm {tfAnswered}/{tfEntries.length} câu
                </span>
              </div>

              {tfEntries.map(({ q, displayNumber }) => {
                const tfMap = trueFalseAnswers[String(q.number)] ?? {};
                const pickedCount = Object.keys(tfMap).length;
                const allPicked =
                  pickedCount === q.options.length && q.options.length > 0;
                const isActive = activeDisplayNumber === displayNumber;

                return (
                  <article
                    key={`${q.number}-${displayNumber}`}
                    id={`exam-q-${displayNumber}`}
                    onClick={() => setActiveDisplayNumber(displayNumber)}
                    className={`scroll-mt-24 rounded-[24px] border bg-white p-5 transition sm:p-6 ${isActive
                      ? "border-[#161514] shadow-[0_8px_24px_rgba(22,21,20,0.06)]"
                      : "border-[#E9EAE5]"
                      }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#161514] uppercase">
                        CÂU {displayNumber}
                      </span>
                      <span
                        className={`rounded-full px-3 py-1 text-xs font-bold ${allPicked
                          ? "bg-[#CBF71F] text-[#161514]"
                          : pickedCount > 0
                            ? "bg-[#FFF6E0] text-[#92400E]"
                            : "bg-[#F8F9F4] text-[#55585C]"
                          }`}
                      >
                        {pickedCount > 0
                          ? `Đã chọn ${pickedCount}/${q.options.length} ý`
                          : "Chưa chọn"}
                      </span>
                    </div>

                    <div className="mt-3.5 text-[15.5px] font-medium leading-relaxed text-[#161514]">
                      <LatexText text={q.question} />
                    </div>

                    <div className="mt-4 space-y-2.5">
                      {q.options.map((opt) => {
                        const labelKey = opt.label.toUpperCase();
                        const val = tfMap[labelKey];
                        const pickTf = (boolVal: boolean) => {
                          if (isTransitioning) return;
                          setActiveDisplayNumber(displayNumber);
                          setTrueFalseAnswers((prev) => ({
                            ...prev,
                            [String(q.number)]: {
                              ...(prev[String(q.number)] ?? {}),
                              [labelKey]: boolVal,
                            },
                          }));
                        };
                        return (
                          <div
                            key={opt.label}
                            className={`flex flex-col gap-2.5 rounded-[16px] border px-4 py-3 sm:flex-row sm:items-center ${typeof val === "boolean"
                              ? "border-[#D9E8A5] bg-[#F2FFC4]/35"
                              : "border-[#E9EAE5] bg-[#F8F9F4]"
                              }`}
                          >
                            <div className="flex min-w-0 flex-1 items-start gap-2.5 text-sm text-[#161514]">
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full border border-[#E9EAE5] bg-white text-xs font-extrabold text-[#161514]">
                                {opt.label}
                              </span>
                              <div className="min-w-0 flex-1 pt-0.5 leading-snug">
                                <LatexText text={opt.text} />
                              </div>
                            </div>
                            <div className="flex shrink-0 items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => pickTf(true)}
                                className={`rounded-full border px-4 py-1.5 text-xs font-extrabold transition ${val === true
                                  ? "border-[#161514] bg-[#CBF71F] text-[#161514]"
                                  : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514] hover:text-[#161514]"
                                  }`}
                              >
                                Đúng
                              </button>
                              <button
                                type="button"
                                onClick={() => pickTf(false)}
                                className={`rounded-full border px-4 py-1.5 text-xs font-extrabold transition ${val === false
                                  ? "border-[#161514] bg-[#FF6BDD] text-[#161514]"
                                  : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514] hover:text-[#161514]"
                                  }`}
                              >
                                Sai
                              </button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </article>
                );
              })}
            </section>
          )}

          {/* Mobile Bottom Action Button */}
          <div className="lg:hidden">
            <button
              type="button"
              disabled={isTransitioning}
              onClick={() => setConfirmNextOpen(true)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-sm font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60"
            >
              {isTransitioning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>{nextStepLabel}</span>
                  <ArrowRight className="h-4 w-4 text-[#CBF71F]" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right: Sticky 3-Part Question Navigator */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 rounded-[24px] border border-[#E9EAE5] bg-white p-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[15px] font-extrabold text-[#161514]">
                Tổng quan ({totalExamQuestions} câu)
              </h2>
              <span className="shrink-0 rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold text-[#161514]">
                {answeredCount}/{questions.length} xong
              </span>
            </div>

            <div className="mt-4 space-y-3.5">
              {scEntries.length > 0 && (
                <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-extrabold text-[#161514]">
                      Phần I · Trắc nghiệm ({scEntries[0].displayNumber}–
                      {scEntries[scEntries.length - 1].displayNumber})
                    </span>
                    {isSectioned && sectionLocks.mcqLocked ? (
                      <span className="rounded-full bg-[#EEFBE8] px-2 py-0.5 text-[11px] font-extrabold text-[#2F6A19]">
                        Đã khóa ✓
                      </span>
                    ) : (
                      <span
                        className={`font-extrabold ${scAnswered === scEntries.length
                          ? "text-[#4D6300]"
                          : "text-[#B45309]"
                          }`}
                      >
                        {scAnswered}/{scEntries.length}
                      </span>
                    )}
                  </div>
                  {isSectioned && sectionLocks.mcqLocked ? (
                    <p className="mt-2 text-[11px] text-[#55585C]">
                      Phần I &amp; Vấn đáp Phần I đã hoàn thành và khóa đáp án.
                    </p>
                  ) : (
                    <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                      {scEntries.map(({ q, displayNumber }) => {
                        const done = isQuestionAnswered(q);
                        const isActive = activeDisplayNumber === displayNumber;
                        return (
                          <button
                            key={displayNumber}
                            type="button"
                            onClick={() => scrollToQuestion(displayNumber)}
                            className={`flex h-9 items-center justify-center rounded-[12px] border text-xs font-extrabold transition ${isActive
                              ? "border-[#161514] bg-[#161514] text-[#CBF71F]"
                              : done
                                ? "border-[#BCE39D] bg-[#CBF71F] text-[#161514]"
                                : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514]"
                              }`}
                          >
                            {displayNumber}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {tfEntries.length > 0 && (
                <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-extrabold text-[#161514]">
                      Phần II · Đúng / Sai ({tfEntries[0].displayNumber}–
                      {tfEntries[tfEntries.length - 1].displayNumber})
                    </span>
                    {isSectioned && activeObjSection === "mcq" ? (
                      <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#55585C]">
                        Đang khóa
                      </span>
                    ) : (
                      <span
                        className={`font-extrabold ${tfAnswered === tfEntries.length
                          ? "text-[#4D6300]"
                          : "text-[#B45309]"
                          }`}
                      >
                        {tfAnswered}/{tfEntries.length}
                      </span>
                    )}
                  </div>
                  {isSectioned && activeObjSection === "mcq" ? (
                    <>
                      <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                        {tfEntries.map(({ displayNumber }) => (
                          <div
                            key={displayNumber}
                            className="flex h-9 items-center justify-center gap-0.5 rounded-[12px] border border-dashed border-[#D1D5DB] bg-white text-xs font-bold text-[#9CA3AF]"
                          >
                            <Lock className="h-3 w-3" />
                            <span>{displayNumber}</span>
                          </div>
                        ))}
                      </div>
                      <p className="mt-2 text-[11px] text-[#55585C]">
                        Mở khóa sau khi nộp Phần I &amp; hoàn thành Vấn đáp AI Phần I.
                      </p>
                    </>
                  ) : (
                    <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                      {tfEntries.map(({ q, displayNumber }) => {
                        const done = isQuestionAnswered(q);
                        const partial = isQuestionPartiallyAnswered(q);
                        const isActive = activeDisplayNumber === displayNumber;
                        return (
                          <button
                            key={displayNumber}
                            type="button"
                            onClick={() => scrollToQuestion(displayNumber)}
                            className={`flex h-9 items-center justify-center rounded-[12px] border text-xs font-extrabold transition ${isActive
                              ? "border-[#161514] bg-[#161514] text-[#CBF71F]"
                              : done
                                ? "border-[#BCE39D] bg-[#CBF71F] text-[#161514]"
                                : partial
                                  ? "border-[#FFD43B] bg-[#FFD43B] text-[#161514]"
                                  : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514]"
                              }`}
                          >
                            {displayNumber}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              {essayCount > 0 && (
                <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-extrabold text-[#161514]">
                      Phần III · Tự luận ({questions.length + 1}–
                      {totalExamQuestions})
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-0.5 text-[11px] font-bold text-[#55585C]">
                      Đang khóa
                    </span>
                  </div>
                  <div className="mt-2.5 grid grid-cols-3 gap-2">
                    {Array.from({ length: essayCount }).map((_, i) => (
                      <div
                        key={i}
                        className="flex h-9 items-center justify-center gap-1 rounded-[12px] border border-dashed border-[#D1D5DB] bg-white text-xs font-bold text-[#9CA3AF]"
                      >
                        <Lock className="h-3 w-3" />
                        <span>{questions.length + i + 1}</span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-[11.5px] leading-relaxed text-[#55585C]">
                    {essayCount} câu Tự luận sẽ mở khóa ngay sau khi bạn hoàn
                    thành bước{" "}
                    <strong className="text-[#161514]">Vấn đáp AI</strong>.
                  </p>
                </div>
              )}
            </div>

            <button
              type="button"
              disabled={isTransitioning}
              onClick={() => setConfirmNextOpen(true)}
              className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-sm font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60"
            >
              {isTransitioning ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>{nextStepLabel}</span>
                  <ArrowRight className="h-4 w-4 text-[#CBF71F]" />
                </>
              )}
            </button>
          </div>
        </aside>
      </div>

      {/* Confirm Transition to Step 2 Modal */}
      <Modal
        open={confirmNextOpen}
        onClose={() => setConfirmNextOpen(false)}
        title={
          examConfig.vivaEnabled
            ? "Xác nhận hoàn thành"
            : "Xác nhận chuyển bước tiếp theo"
        }
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmNextOpen(false)}
              className="rounded-full border border-[#E9EAE5] px-4 py-2 text-sm font-bold text-[#55585C] hover:bg-[#F8F9F4]"
            >
              Kiểm tra lại
            </button>
            <button
              type="button"
              disabled={isTransitioning}
              onClick={() => void handleProceedToNextStep()}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#161514] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#3A3834] disabled:opacity-60"
            >
              {isTransitioning && <Loader2 className="h-4 w-4 animate-spin" />}
              {nextStepLabel}
            </button>
          </>
        }
      >
        <div className="space-y-2.5 text-sm leading-relaxed text-[#55585C]">
          <p>
            Bạn đã hoàn thành{" "}
            <strong className="text-[#161514]">
              {activeSectionAnswered}/{activeSectionTotal} câu
            </strong>{" "}
            {activeObjSection === "mcq"
              ? "Phần I · Trắc nghiệm"
              : activeObjSection === "true_false"
                ? "Phần II · Đúng/Sai"
                : "Phần I & II"}
            {unansweredObjective > 0
              ? ` (còn ${unansweredObjective} câu chưa hoàn tất).`
              : "."}
          </p>
          {examConfig.vivaEnabled && (
            <p className="rounded-[16px] bg-[#F2FFC4] p-3.5 text-xs font-medium text-[#161514]">
              {isSectioned
                ? activeObjSection === "mcq"
                  ? "Sau khi nộp Phần I, đáp án Phần I sẽ khóa cứng (không thể sửa) và hệ thống chuyển sang Vấn đáp AI Phần I để xác minh độ hiểu bài, sau đó mới mở khóa phần tiếp theo."
                  : "Sau khi nộp Phần II (Đúng/Sai), đáp án sẽ khóa cứng và chuyển sang Vấn đáp AI Phần II (tập trung hỏi thẳng vào các ý Đúng/Sai bị sai hoặc kiểm tra điều kiện biên)."
                : `Sau khi chuyển sang Vấn đáp AI, đáp án Phần I & II sẽ được khóa để hệ thống tạo bài kiểm tra gồm 2 phần${essayCount > 0 ? `, sau đó mở khóa ngay ${essayCount} câu Tự luận viết tay.` : "."}`}
            </p>
          )}
        </div>
      </Modal>

      {/* Focus Violation Warning Modal */}
      <Modal
        open={Boolean(violationModalMsg)}
        dismissible={false}
        title="Cảnh báo chế độ Thi Tập trung"
        footer={
          <button
            type="button"
            onClick={() => setViolationModalMsg(null)}
            className="rounded-full bg-[#161514] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#3A3834]"
          >
            Đã hiểu &amp; Tiếp tục làm bài
          </button>
        }
      >
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-6 w-6 shrink-0 text-[#D97706]" />
          <p className="text-sm leading-relaxed text-[#161514]">
            {violationModalMsg}
          </p>
        </div>
      </Modal>
    </div>
  );
}
