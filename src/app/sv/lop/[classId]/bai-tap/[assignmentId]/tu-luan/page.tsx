"use client";

import { authenticatedFetch } from "@/lib/services/ai-fetch";
import React, { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Loader2,
  Send,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { LatexText } from "@/components/ui/LatexText";
import { Modal } from "@/components/ui/Modal";
import { MascotDomeLime, PuzzleCream } from "@/components/ui/MethusMascots";
import {
  HandwrittenEssayUploader,
  createInitialEssayItem,
  uploadMultipleImagesAndRunOcr,
} from "@/components/exam/HandwrittenEssayUploader";
import type { AssignmentModel } from "@/lib/models/domain";
import {
  type AssignmentExamConfig,
  type EssayQuestion,
  type EssaySubmissionItem,
  type EssaySympyGradeSummary,
  type ExamQuestion,
  SUBMIT_REASON_LEFT_SCREEN,
  SUBMIT_REASON_MANUAL,
  SUBMIT_REASON_TIMEOUT,
  applyEqualPointsToEssays,
  generateAttemptEssays,
  getEffectiveEssayCount,
  getEssayItemImages,
  getExamScoreAllocation,
  isSectionedExamConfig,
  isTrueFalseQuestion,
  parseAssignmentExamConfig,
  resolveQuizDataFromSubmission,
} from "@/lib/models/exam";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { essayStorageService } from "@/lib/services/essay-storage";
import {
  type ExamAttemptDraft,
  finalizeAndSubmitExam,
  loadExamDraft,
  saveExamDraft,
} from "@/lib/services/exam-draft";
import { extractErrorMessage, formatCountdown } from "@/lib/utils/format";

export default function StudentExamEssayPage() {
  const params = useParams<{ classId: string; assignmentId: string }>();
  const { classId, assignmentId } = params;
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();

  const [assignment, setAssignment] = useState<AssignmentModel | null>(null);
  const [examConfig, setExamConfig] = useState<AssignmentExamConfig | null>(
    null
  );
  const [attemptQuestions, setAttemptQuestions] = useState<ExamQuestion[]>([]);
  const [attemptEssays, setAttemptEssays] = useState<EssayQuestion[]>([]);
  const [draft, setDraft] = useState<ExamAttemptDraft | null>(null);
  const [essayItems, setEssayItems] = useState<EssaySubmissionItem[]>([]);
  const [editingMap, setEditingMap] = useState<Record<number, boolean>>({});
  const [storageNotice, setStorageNotice] = useState<string | null>(null);

  const [remainingSeconds, setRemainingSeconds] = useState(0);
  const [focusViolations, setFocusViolations] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmSubmitOpen, setConfirmSubmitOpen] = useState(false);
  const [pendingUploads, setPendingUploads] = useState(0);
  const [previewImage, setPreviewImage] = useState<{
    url: string;
    title: string;
  } | null>(null);
  const [violationModalMsg, setViolationModalMsg] = useState<string | null>(
    null
  );

  const draftRef = useRef<ExamAttemptDraft | null>(null);
  const itemsRef = useRef<EssaySubmissionItem[]>([]);
  const hasSubmittedRef = useRef(false);
  const isSubmittingRef = useRef(false);
  const pendingQuestionsRef = useRef(new Set<number>());
  const violationsRef = useRef(0);
  const lastViolationTsRef = useRef(0);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    itemsRef.current = essayItems;
  }, [essayItems]);
  useEffect(() => {
    violationsRef.current = focusViolations;
  }, [focusViolations]);

  const persistEssaysToDraft = useCallback(
    (nextItems: EssaySubmissionItem[], extraViolations?: number) => {
      const cur = draftRef.current;
      if (!cur) return null;
      const updated: ExamAttemptDraft = {
        ...cur,
        step: "essay",
        focusViolations: extraViolations ?? violationsRef.current,
        essayAnswers: nextItems,
        updatedAtIso: new Date().toISOString(),
      };
      saveExamDraft(updated);
      setDraft(updated);
      draftRef.current = updated;
      return updated;
    },
    []
  );

  const updateItem = useCallback(
    (
      questionNumber: number,
      updater: (prev: EssaySubmissionItem) => EssaySubmissionItem
    ) => {
      setEssayItems((prev) => {
        const next = prev.map((it) =>
          it.questionNumber === questionNumber ? updater(it) : it
        );
        itemsRef.current = next;
        persistEssaysToDraft(next);
        return next;
      });
    },
    [persistEssaysToDraft]
  );

  // Tải đề & khôi phục bản nháp Phần III
  useEffect(() => {
    let active = true;
    const load = async () => {
      if (!profile || !assignmentId) return;
      try {
        const [a, existingSub] = await Promise.all([
          assignmentsService.getById(assignmentId),
          submissionsService.getByAssignmentAndStudent({
            assignmentId,
            studentId: profile.id,
          }),
        ]);
        if (!active) return;

        if (!a) {
          toast.showError("Không tìm thấy kíp thi.");
          router.replace(`/sv/lop/${classId}`);
          return;
        }

        if (existingSub) {
          const quiz = resolveQuizDataFromSubmission(existingSub);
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
        const existingDraft = loadExamDraft(a.id, profile.id);
        if (!existingDraft) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
          return;
        }

        if (existingDraft.step === "viva_mcq") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=mcq`);
          return;
        }
        if (existingDraft.step === "viva_tf") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=true_false`);
          return;
        }
        if (existingDraft.step === "viva_essay") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=essay`);
          return;
        }
        if (existingDraft.step === "done") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/ket-qua`);
          return;
        }

        const byNum = new Map(cfg.questions.map((q) => [q.number, q]));
        const resolvedQs = existingDraft.selectedQuestionNumbers
          .map((n) => byNum.get(n))
          .filter((q): q is ExamQuestion => Boolean(q));

        // Enforce section locks strictly in sectionedLockedMode — even when vivaEnabled === false!
        if (isSectionedExamConfig(cfg)) {
          if (
            existingDraft.step === "mcq" ||
            existingDraft.step === "true_false" ||
            existingDraft.step === "objective"
          ) {
            router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
            return;
          }
          const locks = existingDraft.sectionLocks ?? {};
          const hasMcq = resolvedQs.some((q) => !isTrueFalseQuestion(q));
          const hasTf = resolvedQs.some((q) => isTrueFalseQuestion(q));
          if (hasMcq && !locks.mcqLocked) {
            router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
            return;
          }
          if (cfg.vivaEnabled && hasMcq && !locks.mcqVivaDone) {
            router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=mcq`);
            return;
          }
          if (hasTf && !locks.tfLocked) {
            router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
            return;
          }
          if (cfg.vivaEnabled && hasTf && !locks.tfVivaDone) {
            router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=true_false`);
            return;
          }
        } else if (
          cfg.vivaEnabled &&
          !existingDraft.vivaCompleted &&
          existingDraft.step !== "essay"
        ) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap`);
          return;
        }

        if (getEffectiveEssayCount(cfg) === 0) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap`);
          return;
        }

        const essayByNum = new Map(
          cfg.essayQuestions.map((eq) => [eq.number, eq])
        );
        const pickedFromDraft = (existingDraft.selectedEssayNumbers ?? [])
          .map((n) => essayByNum.get(n))
          .filter((eq): eq is EssayQuestion => Boolean(eq));
        const rawActiveEssays =
          pickedFromDraft.length > 0
            ? pickedFromDraft
            : generateAttemptEssays(cfg);
        const essayAlloc = getExamScoreAllocation(
          cfg,
          a.maxScore,
          rawActiveEssays
        );
        const activeEssays =
          essayAlloc.essayMaxScore > 0
            ? applyEqualPointsToEssays(
              rawActiveEssays,
              essayAlloc.essayMaxScore
            )
            : rawActiveEssays;

        const normalizedEssays: EssaySubmissionItem[] = activeEssays.map(
          (eq) => {
            const found = existingDraft.essayAnswers.find(
              (item) => item.questionNumber === eq.number
            );
            return found ?? createInitialEssayItem(eq.number);
          }
        );

        const initialEdits: Record<number, boolean> = {};
        for (const it of normalizedEssays) {
          if (it.ocrStatus === "needs_review") {
            initialEdits[it.questionNumber] = true;
          }
        }

        const left = Math.max(
          0,
          Math.floor(
            (new Date(existingDraft.deadlineIso).getTime() - Date.now()) / 1000
          )
        );

        setAssignment(a);
        setExamConfig(cfg);
        setAttemptQuestions(
          resolvedQs.length > 0 ? resolvedQs : cfg.questions
        );
        setAttemptEssays(activeEssays);
        const syncedDraft: ExamAttemptDraft = {
          ...existingDraft,
          selectedEssayNumbers: activeEssays.map((eq) => eq.number),
        };
        setDraft(syncedDraft);
        draftRef.current = syncedDraft;
        setEssayItems(normalizedEssays);
        itemsRef.current = normalizedEssays;
        setEditingMap(initialEdits);
        setFocusViolations(existingDraft.focusViolations ?? 0);
        violationsRef.current = existingDraft.focusViolations ?? 0;
        setRemainingSeconds(left);
        setIsLoading(false);
      } catch (error) {
        if (!active) return;
        toast.showError(extractErrorMessage(error));
        router.replace(`/sv/lop/${classId}`);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [assignmentId, classId, profile, router, toast]);

  const submitWholeExam = useCallback(
    async (autoSubmitted: boolean, reason: string) => {
      if (
        isSubmittingRef.current ||
        hasSubmittedRef.current ||
        (!autoSubmitted && pendingQuestionsRef.current.size > 0) ||
        !profile ||
        !assignment ||
        !examConfig
      ) {
        return;
      }
      isSubmittingRef.current = true;
      setIsSubmitting(true);
      setConfirmSubmitOpen(false);

      const latestDraft = persistEssaysToDraft(itemsRef.current);
      if (!latestDraft) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        return;
      }

      try {
        // Trong chế độ khóa cuốn chiếu (sectionLockedMode) + có bật Vấn đáp AI:
        // Nộp Phần III -> gọi /api/ai/grade (SymPy + Rubric) để phát hiện stepGaps -> chuyển sang Vấn đáp Phần III!
        if (
          !autoSubmitted &&
          isSectionedExamConfig(examConfig) &&
          examConfig.vivaEnabled &&
          !latestDraft.sectionLocks?.essayVivaDone
        ) {
          const alloc = getExamScoreAllocation(
            examConfig,
            assignment.maxScore,
            attemptEssays
          );
          let essaySympyResults: Record<string, EssaySympyGradeSummary> = {};
          try {
            const lightweightAnswers = itemsRef.current.map((it) => ({
              ...it,
              images: getEssayItemImages(it).map((img) => ({
                ...img,
                imageUrl: img.imageUrl.startsWith("data:")
                  ? "inline://attached"
                  : img.imageUrl,
              })),
              imageUrl: null,
            }));
            const gradeRes = await authenticatedFetch("/api/ai/grade", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                assignmentTitle: assignment.title,
                objectiveScore: 0,
                objectiveMaxScore: alloc.objectiveMaxScore,
                vivaMaxScore: 0,
                essayMaxScore: alloc.essayMaxScore,
                objectiveQuestionCount: attemptQuestions.length,
                essayQuestions: attemptEssays,
                essayAnswers: lightweightAnswers,
                vivaRecords: [],
              }),
            });
            if (gradeRes.ok) {
              const gradeData = (await gradeRes.json()) as {
                essaySympyResults?: Record<string, EssaySympyGradeSummary>;
              };
              if (gradeData.essaySympyResults) {
                essaySympyResults = gradeData.essaySympyResults;
              }
            }
          } catch {
            // Fallback: vẫn mở Vấn đáp Phần III dù SymPy tạm gián đoạn
          }

          const nextDraft: ExamAttemptDraft = {
            ...latestDraft,
            step: "viva_essay",
            essaySympyResults,
            sectionLocks: {
              ...(latestDraft.sectionLocks ?? {}),
              mcqLocked: true,
              tfLocked: true,
              essayLocked: true,
            },
            updatedAtIso: new Date().toISOString(),
          };
          saveExamDraft(nextDraft);
          hasSubmittedRef.current = true;
          toast.showSuccess(
            "Đã chấm sơ bộ Tự luận (SymPy) — chuyển sang Vấn đáp AI Phần III!"
          );
          router.replace(
            `/sv/lop/${classId}/bai-tap/${assignment.id}/van-dap?section=essay`
          );
          return;
        }

        await finalizeAndSubmitExam({
          assignmentId: assignment.id,
          assignmentTitle: assignment.title,
          studentId: profile.id,
          studentName: profile.fullName,
          maxScore: assignment.maxScore,
          examConfig,
          attemptQuestions,
          draft: latestDraft,
          autoSubmitted,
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

        toast.showSuccess(
          autoSubmitted
            ? "Đã tự động nộp toàn bộ bài thi!"
            : "Đã nộp toàn bộ bài thi thành công!"
        );
        router.replace(
          `/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`
        );
      } catch (error) {
        isSubmittingRef.current = false;
        setIsSubmitting(false);
        toast.showError(
          `Không thể nộp bài thi: ${extractErrorMessage(error)}`
        );
      }
    },
    [
      assignment,
      attemptEssays,
      attemptQuestions,
      classId,
      examConfig,
      persistEssaysToDraft,
      profile,
      router,
      toast,
    ]
  );

  // Đồng hồ đếm ngược
  useEffect(() => {
    if (isLoading || !draft || hasSubmittedRef.current) return;
    const deadlineMs = new Date(draft.deadlineIso).getTime();
    const id = window.setInterval(() => {
      if (hasSubmittedRef.current || isSubmittingRef.current) {
        window.clearInterval(id);
        return;
      }
      const left = Math.floor((deadlineMs - Date.now()) / 1000);
      if (left <= 0) {
        window.clearInterval(id);
        setRemainingSeconds(0);
        void submitWholeExam(true, SUBMIT_REASON_TIMEOUT);
      } else {
        setRemainingSeconds(left);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [draft, isLoading, submitWholeExam]);

  // Giám sát Thi Tập trung (0/3)
  useEffect(() => {
    if (isLoading || !draft || !examConfig) return;
    const maxV = examConfig.maxFocusViolations || 3;

    const handleVisibility = () => {
      if (
        !document.hidden ||
        hasSubmittedRef.current ||
        isSubmittingRef.current
      ) {
        return;
      }
      const now = Date.now();
      if (now - lastViolationTsRef.current < 1500) return;
      lastViolationTsRef.current = now;

      const next = violationsRef.current + 1;
      violationsRef.current = next;
      setFocusViolations(next);
      persistEssaysToDraft(itemsRef.current, next);

      if (next >= maxV) {
        void submitWholeExam(true, SUBMIT_REASON_LEFT_SCREEN);
      } else {
        setViolationModalMsg(
          `Hệ thống ghi nhận bạn vừa rời màn hình trong Phần III Tự luận (Vi phạm ${next}/${maxV}).`
        );
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [draft, examConfig, isLoading, persistEssaysToDraft, submitWholeExam]);

  const handleFilesSelected = (
    eq: EssayQuestion,
    displayNum: number,
    files: File[]
  ) => {
    if (!profile || !assignment || isSubmittingRef.current || pendingQuestionsRef.current.has(eq.number)) return;
    pendingQuestionsRef.current.add(eq.number);
    setPendingUploads(pendingQuestionsRef.current.size);
    const currentItem =
      itemsRef.current.find((i) => i.questionNumber === eq.number) ??
      createInitialEssayItem(eq.number);

    void uploadMultipleImagesAndRunOcr({
      files,
      assignmentId: assignment.id,
      studentId: profile.id,
      questionNumber: eq.number,
      displayNumber: displayNum,
      questionText: eq.question,
      topic: eq.topic,
      rubricHint: eq.rubricHint ?? null,
      scope: "essay",
      currentItem,
      onUpdate: (updater) => updateItem(eq.number, updater),
      onSetEditing: (editing) =>
        setEditingMap((prev) => ({ ...prev, [eq.number]: editing })),
      onStorageNotice: (msg) => setStorageNotice(msg),
      onSuccessToast: (msg) => toast.showSuccess(msg),
      onErrorToast: (msg) => toast.showError(msg),
    }).finally(() => {
      pendingQuestionsRef.current.delete(eq.number);
      setPendingUploads(pendingQuestionsRef.current.size);
    });
  };

  const handleRemoveImage = (questionNumber: number, imageId: string) => {
    const current = itemsRef.current.find(
      (i) => i.questionNumber === questionNumber
    );
    const targetImg = getEssayItemImages(current).find((i) => i.id === imageId);
    if (targetImg?.storagePath) {
      void essayStorageService.deleteEssayImage(targetImg.storagePath);
    }
    updateItem(questionNumber, (prev) => {
      const remaining = getEssayItemImages(prev).filter((i) => i.id !== imageId);
      if (remaining.length === 0) {
        return createInitialEssayItem(questionNumber);
      }
      const first = remaining[0];
      const rebuiltOcr = prev.studentEditedOcr
        ? prev.ocrText
        : remaining
          .map((img, idx) =>
            remaining.length > 1
              ? `[Trang ${idx + 1}]\n${(img.ocrText ?? "").trim()}`
              : (img.ocrText ?? "").trim()
          )
          .filter(Boolean)
          .join("\n\n") || prev.ocrText;
      return {
        ...prev,
        images: remaining,
        imageUrl: first.imageUrl,
        storagePath: first.storagePath ?? null,
        storageProvider: first.storageProvider ?? null,
        fileName: first.fileName ?? null,
        fileSizeBytes: first.fileSizeBytes ?? null,
        uploadStatus: "uploaded",
        ocrText: rebuiltOcr,
      };
    });
  };

  const handleConfirmOcr = (questionNumber: number, displayNum: number) => {
    const item = itemsRef.current.find(
      (i) => i.questionNumber === questionNumber
    );
    if (!item || !item.ocrText.trim()) {
      toast.showError("Nội dung bản đọc công thức không được để trống.");
      return;
    }
    updateItem(questionNumber, (prev) => ({
      ...prev,
      ocrStatus: "confirmed",
      ocrWarning: null,
      ocrHighlightSnippet: null,
      confirmedAt: new Date().toISOString(),
    }));
    setEditingMap((prev) => ({ ...prev, [questionNumber]: false }));
    toast.showSuccess(`Đã xác nhận bản đọc công thức Câu ${displayNum}.`);
  };

  if (isLoading || !assignment || !examConfig) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F8F9F4] text-[#55585C]">
        <Loader2 className="h-8 w-8 animate-spin text-[#161514]" />
        <p className="text-sm font-semibold">Đang mở Phần III · Tự luận...</p>
      </div>
    );
  }

  const essayQuestions = attemptEssays;
  const objectiveOffset = attemptQuestions.length;
  const firstDisplayNum = objectiveOffset + 1;
  const lastDisplayNum = objectiveOffset + essayQuestions.length;
  const vivaTotal = Math.max(
    attemptQuestions.length,
    draft?.vivaRecords.length ?? 0
  );
  const confirmedCount = essayItems.filter(
    (it) =>
      (getEssayItemImages(it).length > 0 && it.ocrStatus === "confirmed") ||
      (it.ocrText.trim().length > 0 && it.ocrStatus === "confirmed")
  ).length;
  const needsReviewCount = essayItems.filter(
    (it) => getEssayItemImages(it).length > 0 && it.ocrStatus === "needs_review"
  ).length;
  const missingUploadCount = essayItems.filter(
    (it) => getEssayItemImages(it).length === 0 && !it.ocrText.trim()
  ).length;
  const willRouteToEssayViva =
    isSectionedExamConfig(examConfig) && examConfig.vivaEnabled;
  const submitBtnLabel = pendingUploads > 0
    ? "Đang xử lý ảnh"
    : willRouteToEssayViva
      ? "Chấm SymPy & Vấn đáp Phần III"
      : "Nộp toàn bộ bài thi";

  return (
    <div className="min-h-screen bg-[#F8F9F4] pb-16">
      {/* Sticky Header */}
      <header className="sticky top-0 z-40 border-b border-[#E9EAE5] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1160px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[#CBF71F] text-lg font-extrabold text-[#161514]">
              m
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold text-[#161514] sm:text-base">
                Phần III · Tự luận (
                {firstDisplayNum === lastDisplayNum
                  ? `Câu ${firstDisplayNum}`
                  : `Câu ${firstDisplayNum} – Câu ${lastDisplayNum}`}
                )
              </h1>
              <p className="truncate text-xs font-medium text-[#55585C]">
                {assignment.title} · Vấn đáp AI đã hoàn tất ({vivaTotal}/
                {vivaTotal})
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEFBE8] px-3 py-1.5 text-xs font-extrabold text-[#2F6A19]">
              TN &amp; Đ/S <Check className="h-3.5 w-3.5" />
            </span>
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEFBE8] px-3 py-1.5 text-xs font-extrabold text-[#2F6A19]">
              Vấn đáp AI <Check className="h-3.5 w-3.5" />
            </span>

            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-sm font-extrabold tabular-nums ${remainingSeconds <= 60
                ? "bg-[#DC2626] text-white"
                : "bg-[#161514] text-white"
                }`}
            >
              <Clock className="h-4 w-4 text-[#CBF71F]" />
              <span>{formatCountdown(remainingSeconds)}</span>
            </div>

            <button
              type="button"
              disabled={isSubmitting || pendingUploads > 0}
              onClick={() => setConfirmSubmitOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#161514] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60 sm:text-sm"
            >
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4 text-[#CBF71F]" />
              )}
              {submitBtnLabel}
            </button>
          </div>
        </div>
      </header>

      <main className="mx-auto mt-6 max-w-[1160px] space-y-5 px-4 sm:px-6">
        {/* Figma Section: tự luận — Bright Cyan Hero Banner */}
        <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-[#35C8F4] p-6 sm:flex-row sm:items-center">
          <div>
            <span className="inline-flex rounded-full bg-[#161514] px-3 py-1 text-[11px] font-extrabold text-[#CBF71F]">
              BƯỚC 3/3 · TỰ LUẬN VIẾT TAY + AI OCR
            </span>
            <h2 className="mt-2.5 text-xl font-extrabold tracking-tight text-[#161514] sm:text-2xl">
              Chặng cuối rồi!
            </h2>
            <p className="mt-1 text-xs font-semibold text-[#161514]/80 sm:text-sm">
              Chụp ảnh bài viết tay rõ nét, kiểm tra công thức OCR và bấm Xác nhận trước khi nộp bài.
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
            <MascotDomeLime className="h-14 w-14 sm:h-16 sm:w-16" />
            <PuzzleCream className="h-14 w-14 sm:h-16 sm:w-16" />
          </div>
        </div>

        {storageNotice && (
          <div className="flex items-start gap-2.5 rounded-[20px] bg-[#EEF9FE] px-4 py-3 text-xs text-[#2457D6]">
            <Cloud className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-bold">Chế độ lưu ảnh dự phòng đang hoạt động</p>
              <p className="mt-0.5 opacity-90">
                {storageNotice}. Ảnh vẫn được lưu kèm bài nộp để chấm điểm bình
                thường; để lưu trực tiếp trên Cloud Bucket, hãy tạo bucket{" "}
                <code className="font-mono font-bold">essay-submissions</code>{" "}
                trên Supabase Storage.
              </p>
            </div>
          </div>
        )}

        <nav aria-label="Đến câu tự luận" className="flex flex-wrap items-center gap-2">
          {essayQuestions.map((question, index) => {
            const item = essayItems.find((answer) => answer.questionNumber === question.number);
            const complete = item?.ocrStatus === "confirmed" && getEssayItemImages(item).length > 0;
            const number = objectiveOffset + index + 1;
            return (
              <a
                key={question.number}
                href={`#essay-question-${number}`}
                aria-label={`Câu ${number}${complete ? ", đã xác nhận" : ""}`}
                className={`methus-button methus-button-outline ${complete ? "bg-[#F2FFC4]" : ""}`}
              >
                Câu {number}
              </a>
            );
          })}
        </nav>

        {/* Essay Question Cards */}
        {essayQuestions.map((eq, idx) => {
          const displayNum = objectiveOffset + idx + 1;
          const item =
            essayItems.find((i) => i.questionNumber === eq.number) ??
            createInitialEssayItem(eq.number);
          const imgs = getEssayItemImages(item);
          const isEditing = Boolean(editingMap[eq.number]);

          const isConfirmed =
            imgs.length > 0 && item.ocrStatus === "confirmed";
          const isWarning =
            imgs.length > 0 && item.ocrStatus === "needs_review";
          const isUploadError =
            item.uploadStatus === "error" && imgs.length === 0;

          const cardBorderCls = isWarning
            ? "border-[2px] border-[#FFD43B] bg-[#FFFDF5]"
            : isUploadError
              ? "border-[#FF6BDD] bg-white"
              : "border-[#E9EAE5] bg-white";

          return (
            <section
              key={eq.number}
              id={`essay-question-${displayNum}`}
              tabIndex={-1}
              className={`scroll-mt-36 rounded-[24px] border p-5 transition sm:p-6 ${cardBorderCls}`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#161514] uppercase">
                  CÂU {displayNum} ({eq.maxPoints} ĐIỂM)
                </span>

                {isConfirmed ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold text-[#161514]">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Đã tải {imgs.length} ảnh &amp; Xác nhận bản đọc
                  </span>
                ) : isWarning ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD43B] px-3 py-1 text-xs font-extrabold text-[#161514]">
                    <AlertTriangle className="h-3.5 w-3.5" />
                    Cần kiểm tra &amp; sửa bản đọc công thức
                  </span>
                ) : isUploadError ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#FFD6F5] px-3 py-1 text-xs font-bold text-[#9D174D]">
                    <XCircle className="h-3.5 w-3.5" />
                    Lỗi tải ảnh — Cần tải lại
                  </span>
                ) : (
                  <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-xs font-bold text-[#55585C]">
                    Chưa tải ảnh bài làm
                  </span>
                )}
              </div>

              <div className="mt-3.5 text-[15px] font-medium leading-relaxed text-[#161514]">
                <LatexText text={eq.question} />
              </div>

              <HandwrittenEssayUploader
                displayNumber={displayNum}
                item={item}
                isEditing={isEditing}
                disabled={isSubmitting}
                onFilesSelected={(files) =>
                  handleFilesSelected(eq, displayNum, files)
                }
                onRemoveImage={(imgId) => handleRemoveImage(eq.number, imgId)}
                onOcrTextChange={(nextText) =>
                  updateItem(eq.number, (prev) => ({
                    ...prev,
                    ocrText: nextText,
                    studentEditedOcr: true,
                  }))
                }
                onConfirmOcr={() => handleConfirmOcr(eq.number, displayNum)}
                onStartEditOcr={() =>
                  setEditingMap((prev) => ({ ...prev, [eq.number]: true }))
                }
                onPreviewImage={(preview) => setPreviewImage(preview)}
              />
            </section>
          );
        })}

        {/* Bottom Summary & Submit Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-[24px] bg-[#F2FFC4] p-6">
          <div>
            <p className="text-base font-extrabold text-[#161514]">
              Tiến độ Phần III · Tự luận: Đã xác nhận {confirmedCount}/
              {essayQuestions.length} câu
            </p>
            <p className="mt-0.5 text-xs font-medium text-[#55585C]">
              {needsReviewCount > 0
                ? `Còn ${needsReviewCount} câu cần bạn rà soát và bấm "Xác nhận bản đọc".`
                : missingUploadCount > 0
                  ? `Còn ${missingUploadCount} câu chưa tải ảnh bài làm viết tay.`
                  : "Tất cả ảnh bài làm và bản đọc công thức đã sẵn sàng để nộp cho Giảng viên chấm điểm."}
            </p>
          </div>

          <button
            type="button"
            disabled={isSubmitting || pendingUploads > 0}
            onClick={() => setConfirmSubmitOpen(true)}
            className="inline-flex items-center gap-2 rounded-full bg-[#161514] px-6 py-3 text-sm font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60"
          >
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Send className="h-4 w-4 text-[#CBF71F]" />
            )}
            {submitBtnLabel}
          </button>
        </div>
      </main>

      {/* Final Submit Confirmation Modal */}
      <Modal
        open={confirmSubmitOpen}
        onClose={() => setConfirmSubmitOpen(false)}
        title="Xác nhận nộp toàn bộ bài thi"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmSubmitOpen(false)}
              className="rounded-full border border-[#E9EAE5] px-4 py-2 text-sm font-bold text-[#55585C] hover:bg-[#F8F9F4]"
            >
              Kiểm tra lại
            </button>
            <button
              type="button"
              disabled={isSubmitting || pendingUploads > 0}
              onClick={() => void submitWholeExam(false, SUBMIT_REASON_MANUAL)}
              className="inline-flex items-center gap-2 rounded-full bg-[#161514] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#3A3834] disabled:opacity-60"
            >
              {isSubmitting && <Loader2 className="h-4 w-4 animate-spin" />}
              Xác nhận nộp bài
            </button>
          </>
        }
      >
        <div className="space-y-3 text-sm text-[#55585C]">
          <ul className="space-y-1.5 rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-4 text-xs">
            <li className="flex items-center justify-between">
              <span>Phần I &amp; II (Trắc nghiệm &amp; Đúng/Sai)</span>
              <strong className="text-[#2F6A19]">Đã lưu ✓</strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Bước 2 · Vấn đáp AI</span>
              <strong className="text-[#2F6A19]">
                Hoàn tất ({vivaTotal}/{vivaTotal}) ✓
              </strong>
            </li>
            <li className="flex items-center justify-between">
              <span>Phần III · Tự luận viết tay (OCR)</span>
              <strong
                className={
                  confirmedCount === essayQuestions.length
                    ? "text-[#2F6A19]"
                    : "text-[#B45309]"
                }
              >
                {confirmedCount}/{essayQuestions.length} câu đã xác nhận
              </strong>
            </li>
          </ul>

          {(needsReviewCount > 0 || missingUploadCount > 0) && (
            <div className="flex items-start gap-2 rounded-[16px] bg-[#FFF6E0] p-3 text-xs text-[#92400E]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                {missingUploadCount > 0
                  ? `Bạn vẫn còn ${missingUploadCount} câu Tự luận chưa tải ảnh. `
                  : ""}
                {needsReviewCount > 0
                  ? `Có ${needsReviewCount} bản đọc OCR đang có cảnh báo chưa bấm Xác nhận. `
                  : ""}
                Sau khi nộp, bạn sẽ không thể chỉnh sửa lại bài làm.
              </span>
            </div>
          )}
        </div>
      </Modal>

      {/* Enlarge Image Lightbox Modal */}
      <Modal
        open={Boolean(previewImage)}
        onClose={() => setPreviewImage(null)}
        title={previewImage?.title ?? "Ảnh bài làm"}
        maxWidthClass="max-w-3xl"
      >
        {previewImage && (
          <div className="overflow-hidden rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4]">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={previewImage.url}
              alt={previewImage.title}
              className="max-h-[70vh] w-full object-contain"
            />
          </div>
        )}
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
            Quay lại làm Tự luận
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
