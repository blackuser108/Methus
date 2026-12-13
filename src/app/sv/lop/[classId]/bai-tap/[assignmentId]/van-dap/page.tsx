"use client";

import { authenticatedFetch } from "@/lib/services/ai-fetch";
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Cloud,
  Loader2,
  Lock,
  ShieldAlert,
  ShieldCheck,
  XCircle,
} from "lucide-react";
import { useAuth } from "@/components/providers/AuthProvider";
import { useToast } from "@/components/providers/ToastProvider";
import { LatexText } from "@/components/ui/LatexText";
import { Modal } from "@/components/ui/Modal";
import { MascotHandCyan, MascotWaveBlack, PuzzleMixYellow } from "@/components/ui/MethusMascots";
import {
  HandwrittenEssayUploader,
  createInitialEssayItem,
  uploadMultipleImagesAndRunOcr,
} from "@/components/exam/HandwrittenEssayUploader";
import type { AssignmentModel, SubmissionModel } from "@/lib/models/domain";
import type { InterviewQuestionRecord } from "@/lib/models/interview";
import {
  type AssignmentExamConfig,
  type ClassroomVivaFlag,
  type ClassroomVivaSection,
  type EssaySubmissionItem,
  type ExamQuestion,
  type VivaExamItem,
  SUBMIT_REASON_LEFT_SCREEN,
  SUBMIT_REASON_TIMEOUT,
  getEffectiveEssayCount,
  getEssayItemImages,
  isTrueFalseQuestion,
  parseAssignmentExamConfig,
  resolveEssaysForSubmission,
  resolveQuestionsForSubmission,
  resolveQuizDataFromSubmission,
} from "@/lib/models/exam";
import { assignmentsService } from "@/lib/services/assignments";
import { submissionsService } from "@/lib/services/submissions";
import { interviewAnswersService } from "@/lib/services/interview-answers";
import { essayStorageService } from "@/lib/services/essay-storage";
import {
  type ExamAttemptDraft,
  finalizeAndSubmitExam,
  loadExamDraft,
  saveExamDraft,
} from "@/lib/services/exam-draft";
import { extractErrorMessage, formatCountdown } from "@/lib/utils/format";

function parseSectionParam(raw: string | null): ClassroomVivaSection | null {
  if (raw === "mcq" || raw === "true_false" || raw === "essay") return raw;
  return null;
}

function StudentExamInterviewContent() {
  const params = useParams<{ classId: string; assignmentId: string }>();
  const { classId, assignmentId } = params;
  const searchParams = useSearchParams();
  const querySection = parseSectionParam(searchParams.get("section"));
  const router = useRouter();
  const { profile } = useAuth();
  const toast = useToast();

  const [activeSection, setActiveSection] = useState<ClassroomVivaSection | null>(
    querySection
  );
  const [orchestratorMeta, setOrchestratorMeta] = useState<{
    mandatoryCount: number;
    extraCount: number;
    statsEligible: boolean;
    statsUsed: boolean;
    orchestratorMode: string;
  } | null>(null);
  const [textAnswers, setTextAnswers] = useState<Record<string, string>>({});
  const [sectionEvalError, setSectionEvalError] = useState<string | null>(null);

  const [assignment, setAssignment] = useState<AssignmentModel | null>(null);
  const [examConfig, setExamConfig] = useState<AssignmentExamConfig | null>(
    null
  );
  const [attemptQuestions, setAttemptQuestions] = useState<ExamQuestion[]>([]);
  const [legacySubmission, setLegacySubmission] =
    useState<SubmissionModel | null>(null);
  const [draft, setDraft] = useState<ExamAttemptDraft | null>(null);

  const [vivaItems, setVivaItems] = useState<VivaExamItem[]>([]);
  const [mcAnswers, setMcAnswers] = useState<Record<string, string>>({});
  const [tfAnswers, setTfAnswers] = useState<
    Record<string, Record<string, boolean>>
  >({});
  /** Các câu làm sai ở Bước 1 -> làm tự luận viết tay nhiều ảnh + OCR giống Phần III */
  const [essaySubmissions, setEssaySubmissions] = useState<
    Record<string, EssaySubmissionItem>
  >({});
  const [editingMap, setEditingMap] = useState<Record<number, boolean>>({});
  const [storageNotice, setStorageNotice] = useState<string | null>(null);
  const [previewImage, setPreviewImage] = useState<{
    url: string;
    title: string;
  } | null>(null);

  const [activeNumber, setActiveNumber] = useState<number>(1);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [focusViolations, setFocusViolations] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isFinishing, setIsFinishing] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [violationModalMsg, setViolationModalMsg] = useState<string | null>(
    null
  );

  const completedRef = useRef(false);
  const isAutoSubmittingRef = useRef(false);
  const lastViolationTsRef = useRef(0);
  const violationsRef = useRef(0);
  const draftRef = useRef<ExamAttemptDraft | null>(null);
  const itemsRef = useRef<VivaExamItem[]>([]);
  const mcRef = useRef(mcAnswers);
  const tfRef = useRef(tfAnswers);
  const textRef = useRef(textAnswers);
  const sectionRef = useRef<ClassroomVivaSection | null>(activeSection);
  const essaySubsRef = useRef(essaySubmissions);

  useEffect(() => {
    textRef.current = textAnswers;
  }, [textAnswers]);
  useEffect(() => {
    sectionRef.current = activeSection;
  }, [activeSection]);

  useEffect(() => {
    draftRef.current = draft;
  }, [draft]);
  useEffect(() => {
    itemsRef.current = vivaItems;
  }, [vivaItems]);
  useEffect(() => {
    mcRef.current = mcAnswers;
  }, [mcAnswers]);
  useEffect(() => {
    tfRef.current = tfAnswers;
  }, [tfAnswers]);
  useEffect(() => {
    essaySubsRef.current = essaySubmissions;
  }, [essaySubmissions]);
  useEffect(() => {
    violationsRef.current = focusViolations;
  }, [focusViolations]);

  const persistVivaDraft = useCallback(
    (overrides?: Partial<ExamAttemptDraft>): ExamAttemptDraft | null => {
      const cur = draftRef.current;
      if (!cur) return null;
      const sec = sectionRef.current;
      const stepForSection: ExamAttemptDraft["step"] =
        sec === "mcq"
          ? "viva_mcq"
          : sec === "true_false"
            ? "viva_tf"
            : sec === "essay"
              ? "viva_essay"
              : "viva";
      const updated: ExamAttemptDraft = {
        ...cur,
        step: stepForSection,
        focusViolations: violationsRef.current,
        vivaExamItems: sec ? cur.vivaExamItems : itemsRef.current,
        vivaMcAnswers: sec ? cur.vivaMcAnswers : { ...mcRef.current },
        vivaTfAnswers: sec
          ? cur.vivaTfAnswers
          : Object.fromEntries(
              Object.entries(tfRef.current).map(([k, v]) => [k, { ...v }])
            ),
        vivaEssaySubmissions: sec
          ? cur.vivaEssaySubmissions
          : { ...essaySubsRef.current },
        ...(sec
          ? {
              vivaItemsBySection: {
                ...(cur.vivaItemsBySection ?? {}),
                [sec]: itemsRef.current,
              },
              vivaTextAnswersBySection: {
                ...(cur.vivaTextAnswersBySection ?? {}),
                [sec]: { ...textRef.current },
              },
              vivaMcAnswersBySection: {
                ...(cur.vivaMcAnswersBySection ?? {}),
                [sec]: { ...mcRef.current },
              },
              vivaTfAnswersBySection: {
                ...(cur.vivaTfAnswersBySection ?? {}),
                [sec]: Object.fromEntries(
                  Object.entries(tfRef.current).map(([k, v]) => [k, { ...v }])
                ),
              },
              vivaEssaySubmissionsBySection: {
                ...(cur.vivaEssaySubmissionsBySection ?? {}),
                [sec]: { ...essaySubsRef.current },
              },
            }
          : {}),
        ...overrides,
        updatedAtIso: new Date().toISOString(),
      };
      saveExamDraft(updated);
      setDraft(updated);
      draftRef.current = updated;
      return updated;
    },
    []
  );

  // Tự động lưu bản nháp khi thí sinh thao tác (không ghi đè khi đã bấm hoàn thành sang Phần III)
  useEffect(() => {
    if (
      isLoading ||
      !draftRef.current ||
      vivaItems.length === 0 ||
      completedRef.current
    ) {
      return;
    }
    persistVivaDraft();
  }, [
    mcAnswers,
    tfAnswers,
    textAnswers,
    essaySubmissions,
    focusViolations,
    isLoading,
    vivaItems.length,
    persistVivaDraft,
  ]);

  const updateVivaEssayItem = useCallback(
    (
      itemNumber: number,
      updater: (prev: EssaySubmissionItem) => EssaySubmissionItem
    ) => {
      const key = String(itemNumber);
      setEssaySubmissions((prev) => {
        const current = prev[key] ?? createInitialEssayItem(itemNumber);
        const nextItem = updater(current);
        const nextMap = { ...prev, [key]: nextItem };
        essaySubsRef.current = nextMap;
        return nextMap;
      });
    },
    []
  );

  // Tải đề Vấn đáp AI 2 phần (Phần I: Câu đúng thay số | Phần II: Câu sai làm tự luận viết tay giống Phần III)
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

        const cfg = parseAssignmentExamConfig(a);
        const existingDraft = loadExamDraft(a.id, profile.id);

        if (existingSub) {
          const quiz = resolveQuizDataFromSubmission(existingSub);
          if (quiz?.interviewCompleted) {
            completedRef.current = true;
            router.replace(
              `/sv/lop/${classId}/bai-tap/${assignmentId}/ket-qua`
            );
            return;
          }
          setLegacySubmission(existingSub);
          setAssignment(a);
          setExamConfig(cfg);
          const resolvedQs = resolveQuestionsForSubmission(cfg, quiz);
          setAttemptQuestions(resolvedQs);

          const res = await authenticatedFetch("/api/ai/van_dap_ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "init",
              assignmentId: a.id,
              assignmentTitle: a.title,
              questions: resolvedQs,
              answers: quiz?.answers ?? {},
              trueFalseAnswers: quiz?.trueFalseAnswers ?? {},
            }),
          });
          const data = (await res.json()) as { items?: VivaExamItem[] };
          if (!active) return;
          setVivaItems(data.items ?? []);
          setIsLoading(false);
          return;
        }

        if (!existingDraft) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
          return;
        }

        // Enforce section locks strictly from draft.step + sectionLocks — NEVER let ?section= override!
        if (
          existingDraft.step === "mcq" ||
          existingDraft.step === "true_false" ||
          existingDraft.step === "objective"
        ) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
          return;
        }
        if (existingDraft.step === "essay") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/tu-luan`);
          return;
        }
        if (existingDraft.step === "done") {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/ket-qua`);
          return;
        }

        const resolvedSection: ClassroomVivaSection | null =
          existingDraft.step === "viva_mcq"
            ? "mcq"
            : existingDraft.step === "viva_tf"
              ? "true_false"
              : existingDraft.step === "viva_essay"
                ? "essay"
                : null;

        const locks = existingDraft.sectionLocks ?? {};
        if (resolvedSection === "mcq" && !locks.mcqLocked) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
          return;
        }
        if (resolvedSection === "true_false" && !locks.tfLocked) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/lam-bai`);
          return;
        }
        if (resolvedSection === "essay" && !locks.essayLocked) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/tu-luan`);
          return;
        }
        if (querySection && resolvedSection && querySection !== resolvedSection) {
          router.replace(
            `/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap?section=${resolvedSection}`
          );
          return;
        }
        if (querySection && !resolvedSection) {
          router.replace(`/sv/lop/${classId}/bai-tap/${assignmentId}/van-dap`);
          return;
        }

        setActiveSection(resolvedSection);
        sectionRef.current = resolvedSection;
        setSectionEvalError(null);

        const byNum = new Map(cfg.questions.map((q) => [q.number, q]));
        const resolvedQs = existingDraft.selectedQuestionNumbers
          .map((n) => byNum.get(n))
          .filter((q): q is ExamQuestion => Boolean(q));
        const finalQs = resolvedQs.length > 0 ? resolvedQs : cfg.questions;

        setAssignment(a);
        setExamConfig(cfg);
        setAttemptQuestions(finalQs);
        setDraft(existingDraft);
        draftRef.current = existingDraft;
        setFocusViolations(existingDraft.focusViolations ?? 0);
        violationsRef.current = existingDraft.focusViolations ?? 0;

        const left = Math.max(
          0,
          Math.floor(
            (new Date(existingDraft.deadlineIso).getTime() - Date.now()) / 1000
          )
        );
        setRemainingSeconds(left);

        // Chế độ Vấn đáp cuốn chiếu theo từng phần (mcq | true_false | essay)
        if (resolvedSection) {
          const savedSectionItems = existingDraft.vivaItemsBySection?.[resolvedSection];
          const savedOrch = existingDraft.orchestratorBySection?.[resolvedSection] as
            | {
                mandatoryCount?: number;
                extraCount?: number;
                statsEligible?: boolean;
                statsUsed?: boolean;
                orchestratorMode?: string;
              }
            | undefined;

          // Always isolate per-section state to prevent cross-section collision!
          const nextText = existingDraft.vivaTextAnswersBySection?.[resolvedSection] ?? {};
          const nextMc = existingDraft.vivaMcAnswersBySection?.[resolvedSection] ?? {};
          const nextTf = existingDraft.vivaTfAnswersBySection?.[resolvedSection] ?? {};
          const nextSubs =
            existingDraft.vivaEssaySubmissionsBySection?.[resolvedSection] ?? {};
          setTextAnswers(nextText);
          textRef.current = nextText;
          setMcAnswers(nextMc);
          mcRef.current = nextMc;
          setTfAnswers(nextTf);
          tfRef.current = nextTf;
          setEssaySubmissions(nextSubs);
          essaySubsRef.current = nextSubs;
          const initEdits: Record<number, boolean> = {};
          for (const sub of Object.values(nextSubs)) {
            if (sub.ocrStatus === "needs_review") {
              initEdits[sub.questionNumber] = true;
            }
          }
          setEditingMap(initEdits);

          if (Array.isArray(savedSectionItems) && savedSectionItems.length > 0) {
            setVivaItems(savedSectionItems);
            itemsRef.current = savedSectionItems;
            if (savedOrch) {
              setOrchestratorMeta({
                mandatoryCount: savedOrch.mandatoryCount ?? 0,
                extraCount: savedOrch.extraCount ?? 0,
                statsEligible: Boolean(savedOrch.statsEligible),
                statsUsed: Boolean(savedOrch.statsUsed),
                orchestratorMode: savedOrch.orchestratorMode ?? "deterministic_fallback",
              });
            }
            setIsLoading(false);
            return;
          }

          const resolvedEssays = resolveEssaysForSubmission(cfg, {
            answers: existingDraft.answers,
            trueFalseAnswers: existingDraft.trueFalseAnswers,
            selectedQuestionNumbers: existingDraft.selectedQuestionNumbers,
            selectedEssayNumbers: existingDraft.selectedEssayNumbers,
            note: "",
            autoSubmitted: false,
            focusViolations: existingDraft.focusViolations,
            interviewCompleted: false,
            interviewRecords: [],
            essayAnswers: existingDraft.essayAnswers,
          });

          const res = await authenticatedFetch("/api/ai/van_dap_ai", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              action: "orchestrate_section",
              assignmentId: a.id,
              assignmentTitle: a.title,
              section: resolvedSection,
              questions: finalQs,
              essayQuestions: resolvedEssays,
              answers: existingDraft.answers,
              trueFalseAnswers: existingDraft.trueFalseAnswers,
              essayAnswers: existingDraft.essayAnswers,
              essaySympyResults: existingDraft.essaySympyResults ?? {},
            }),
          });
          const data = (await res.json()) as {
            items?: VivaExamItem[];
            plan?: {
              mandatoryCount?: number;
              extraCount?: number;
              statsEligible?: boolean;
              statsUsed?: boolean;
              orchestratorMode?: string;
            };
          };
          if (!active) return;

          const builtItems = data.items ?? [];
          const planMeta = {
            mandatoryCount: data.plan?.mandatoryCount ?? 0,
            extraCount: data.plan?.extraCount ?? 0,
            statsEligible: Boolean(data.plan?.statsEligible),
            statsUsed: Boolean(data.plan?.statsUsed),
            orchestratorMode: data.plan?.orchestratorMode ?? "deterministic_fallback",
          };
          setVivaItems(builtItems);
          itemsRef.current = builtItems;
          setOrchestratorMeta(planMeta);
          persistVivaDraft({
            vivaItemsBySection: {
              ...(existingDraft.vivaItemsBySection ?? {}),
              [resolvedSection]: builtItems,
            },
            orchestratorBySection: {
              ...(existingDraft.orchestratorBySection ?? {}),
              [resolvedSection]: planMeta,
            },
          });
          setIsLoading(false);
          return;
        }

        // Kiểm tra xem draft đã có vivaExamItems hợp lệ (kèm sourceQuestionType) chưa
        const savedItems = existingDraft.vivaExamItems;
        const hasValidSavedItems =
          Array.isArray(savedItems) &&
          savedItems.length > 0 &&
          savedItems.every((it) => Boolean(it.sourceQuestionType));

        if (hasValidSavedItems) {
          setVivaItems(savedItems);
          itemsRef.current = savedItems;
          setMcAnswers(existingDraft.vivaMcAnswers ?? {});
          setTfAnswers(existingDraft.vivaTfAnswers ?? {});
          const restoredSubs = existingDraft.vivaEssaySubmissions ?? {};
          setEssaySubmissions(restoredSubs);
          essaySubsRef.current = restoredSubs;
          const initEdits: Record<number, boolean> = {};
          for (const sub of Object.values(restoredSubs)) {
            if (sub.ocrStatus === "needs_review") {
              initEdits[sub.questionNumber] = true;
            }
          }
          setEditingMap(initEdits);
          setIsLoading(false);
          return;
        }

        const res = await authenticatedFetch("/api/ai/van_dap_ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "init",
            assignmentId: a.id,
            assignmentTitle: a.title,
            questions: finalQs,
            answers: existingDraft.answers,
            trueFalseAnswers: existingDraft.trueFalseAnswers,
          }),
        });
        const data = (await res.json()) as { items?: VivaExamItem[] };
        if (!active) return;

        const builtItems = data.items ?? [];
        setVivaItems(builtItems);
        itemsRef.current = builtItems;
        persistVivaDraft({ vivaExamItems: builtItems });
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
  }, [assignmentId, classId, persistVivaDraft, profile, querySection, router, toast]);

  // Chấm lô toàn bộ Vấn đáp AI (hỗ trợ cả chế độ cuốn chiếu theo phần lẫn chế độ 2 phần cũ)
  const evaluateAllVivaAnswers = useCallback(async (options?: {
    allowEmergencyFallback?: boolean;
  }): Promise<{
    records: InterviewQuestionRecord[];
    understandingPct: number | null;
    vivaFlags?: ClassroomVivaFlag[];
  }> => {
    // Rút gọn ảnh inline base64 nặng trước khi gửi lên API để không bao giờ vượt giới hạn body
    const lightweightEssaySubs: Record<string, EssaySubmissionItem> = {};
    for (const [k, sub] of Object.entries(essaySubsRef.current)) {
      const imgs = getEssayItemImages(sub).map((img) => ({
        ...img,
        imageUrl: img.imageUrl.startsWith("data:")
          ? "inline://attached"
          : img.imageUrl,
      }));
      lightweightEssaySubs[k] = {
        ...sub,
        images: imgs,
        imageUrl: imgs[0]?.imageUrl ?? null,
      };
    }

    const sec = sectionRef.current;
    if (sec) {
      let apiErrorMsg =
        "Dịch vụ chấm Vấn đáp AI tạm thời gián đoạn. Vui lòng thử bấm Hoàn tất lại (bài làm của bạn đã được lưu an toàn).";
      try {
        const res = await authenticatedFetch("/api/ai/van_dap_ai", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "evaluate_section_viva",
            assignmentId,
            assignmentTitle: assignment?.title ?? "Bài kiểm tra",
            section: sec,
            items: itemsRef.current,
            textAnswers: textRef.current,
            mcAnswers: mcRef.current,
            tfAnswers: tfRef.current,
            essaySubmissions: lightweightEssaySubs,
            essaySympyResults: draftRef.current?.essaySympyResults ?? {},
          }),
        });
        if (res.ok) {
          setSectionEvalError(null);
          const data = (await res.json()) as {
            records?: InterviewQuestionRecord[];
            understandingPct?: number | null;
            vivaFlags?: ClassroomVivaFlag[];
          };
          const mergedRecords = (data.records ?? []).map((rec) => {
            const origSub = essaySubsRef.current[String(rec.number)];
            const origImgs = getEssayItemImages(origSub);
            if (origImgs.length > 0) {
              return { ...rec, images: origImgs };
            }
            return rec;
          });
          return {
            records: mergedRecords,
            understandingPct:
              typeof data.understandingPct === "number"
                ? data.understandingPct
                : null,
            vivaFlags: Array.isArray(data.vivaFlags) ? data.vivaFlags : [],
          };
        }
        const errPayload = (await res.json().catch(() => null)) as { error?: string } | null;
        if (errPayload?.error) apiErrorMsg = errPayload.error;
      } catch {
        // Handled cleanly below without falling through to legacy evaluate_batch
      }

      // NEVER fall through to legacy evaluate_batch with sanitized items in sectioned mode!
      if (!options?.allowEmergencyFallback) {
        setSectionEvalError(apiErrorMsg);
        throw new Error(apiErrorMsg);
      }

      const preservedRecords: InterviewQuestionRecord[] = itemsRef.current.map((item) => {
        const key = String(item.number);
        const origSub = essaySubsRef.current[key];
        const origImgs = getEssayItemImages(origSub);
        const txt = (textRef.current[key] ?? origSub?.ocrText ?? "").trim();
        return {
          number: item.number,
          section: sec,
          strategy: item.strategy ?? null,
          wrongSubItems: item.wrongSubItems,
          stepGaps: item.stepGaps,
          mode: item.mode,
          sourceQuestionType: item.sourceQuestionType ?? null,
          question: item.vivaPrompt || item.question,
          studentAnswer:
            txt || (origImgs.length > 0 ? `(Đã nộp ${origImgs.length} ảnh viết tay)` : ""),
          images: origImgs.length > 0 ? origImgs : undefined,
          ocrText: origSub?.ocrText || null,
          expectedAnswer: "",
          isCorrect: null,
          rating: null,
          sourceQuestions: [item.sourceQuestionNumber],
          aiFeedback: "Đã lưu bài làm vấn đáp khi nộp tự động — chờ giảng viên đối chiếu.",
        };
      });
      return { records: preservedRecords, understandingPct: null, vivaFlags: [] };
    }

    try {
      const res = await authenticatedFetch("/api/ai/van_dap_ai", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "evaluate_batch",
          items: itemsRef.current,
          mcAnswers: mcRef.current,
          tfAnswers: tfRef.current,
          essaySubmissions: lightweightEssaySubs,
        }),
      });
      if (res.ok) {
        const data = (await res.json()) as {
          records?: InterviewQuestionRecord[];
          understandingPct?: number;
        };
        // Khôi phục lại danh sách ảnh gốc của client vào records
        const mergedRecords = (data.records ?? []).map((rec) => {
          const origSub = essaySubsRef.current[String(rec.number)];
          const origImgs = getEssayItemImages(origSub);
          if (origImgs.length > 0) {
            return { ...rec, images: origImgs };
          }
          return rec;
        });
        return {
          records: mergedRecords,
          understandingPct:
            typeof data.understandingPct === "number"
              ? data.understandingPct
              : null,
        };
      }
    } catch {
      // Fallback chấm cục bộ bên dưới để không bao giờ chặn chuyển sang Phần III Tự luận
    }

    // Preserve submissions for manual review when assessment is unavailable.
    const fallbackRecords: InterviewQuestionRecord[] = itemsRef.current.map(
      (item) => {
        const key = String(item.number);
        if (item.mode === "convert_essay") {
          const origSub = essaySubsRef.current[key];
          const imgs = getEssayItemImages(origSub);
          const ocrText = (origSub?.ocrText ?? "").trim();
          return {
            number: item.number,
            mode: "convert_essay",
            sourceQuestionType: item.sourceQuestionType ?? "singleChoice",
            subStatements:
              item.sourceQuestionType === "trueFalse"
                ? item.options.map((o) => ({ label: o.label, text: o.text }))
                : undefined,
            question: item.question,
            studentAnswer:
              ocrText ||
              (imgs.length > 0 ? `(Đã nộp ${imgs.length} ảnh viết tay)` : ""),
            images: imgs,
            ocrText: ocrText || null,
            ocrConfidence: origSub?.ocrConfidence ?? null,
            ocrStatus: origSub?.ocrStatus ?? null,
            expectedAnswer: item.expectedAnswer,
            isCorrect: null,
            rating: null,
            sourceQuestions: [item.sourceQuestionNumber],
            aiFeedback:
              imgs.length > 0
                ? "Đã ghi nhận bài làm tự luận viết tay để Giảng viên đối chiếu."
                : "Chưa tải ảnh bài làm tự luận cho câu này.",
          };
        }
        const picked = mcRef.current[key] ?? "";
        const tf = tfRef.current[key] ?? {};
        const studentAnswer =
          item.questionType === "trueFalse"
            ? Object.entries(tf)
              .map(([k, v]) => `${k}: ${v ? "Đúng" : "Sai"}`)
              .join(", ") || "Chưa chọn"
            : picked
              ? `Chọn ${picked}`
              : "Chưa chọn";
        return {
          number: item.number,
          mode: "repeat_objective",
          sourceQuestionType:
            item.questionType === "trueFalse" ? "trueFalse" : "singleChoice",
          question: item.question,
          studentAnswer,
          expectedAnswer: item.expectedAnswer,
          isCorrect: null,
          rating: null,
          sourceQuestions: [item.sourceQuestionNumber],
          aiFeedback: "Đã ghi nhận câu trả lời kiểm tra lại.",
        };
      }
    );
    return { records: fallbackRecords, understandingPct: null, vivaFlags: [] };
  }, [assignment?.title, assignmentId]);

  // Tự động nộp toàn bộ bài thi khi hết giờ hoặc vi phạm rời màn hình lần cuối
  const handleEmergencySubmit = useCallback(
    async (reason: string) => {
      if (
        isAutoSubmittingRef.current ||
        completedRef.current ||
        !profile ||
        !assignment ||
        !examConfig
      ) {
        return;
      }
      isAutoSubmittingRef.current = true;
      completedRef.current = true;

      try {
        const evaluated = await evaluateAllVivaAnswers({
          allowEmergencyFallback: true,
        });
        const latestDraft = persistVivaDraft({
          vivaRecords: evaluated.records,
          vivaUnderstandingPct: evaluated.understandingPct,
          vivaCompleted: true,
          vivaCompletedAtIso: new Date().toISOString(),
        });

        if (latestDraft) {
          await finalizeAndSubmitExam({
            assignmentId: assignment.id,
            assignmentTitle: assignment.title,
            studentId: profile.id,
            studentName: profile.fullName,
            maxScore: assignment.maxScore,
            examConfig,
            attemptQuestions,
            draft: latestDraft,
            autoSubmitted: true,
            submitReason: reason,
          });
        }
        toast.showError("Bài thi đã tự động nộp do hết thời gian hoặc vi phạm.");
        router.replace(
          `/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`
        );
      } catch (error) {
        isAutoSubmittingRef.current = false;
        completedRef.current = false;
        toast.showError(extractErrorMessage(error));
      }
    },
    [
      assignment,
      attemptQuestions,
      classId,
      evaluateAllVivaAnswers,
      examConfig,
      persistVivaDraft,
      profile,
      router,
      toast,
    ]
  );

  // Đồng hồ đếm ngược
  useEffect(() => {
    if (isLoading || !draft || completedRef.current) return;
    const deadlineMs = new Date(draft.deadlineIso).getTime();
    const id = window.setInterval(() => {
      if (completedRef.current) {
        window.clearInterval(id);
        return;
      }
      const left = Math.floor((deadlineMs - Date.now()) / 1000);
      if (left <= 0) {
        window.clearInterval(id);
        setRemainingSeconds(0);
        void handleEmergencySubmit(SUBMIT_REASON_TIMEOUT);
      } else {
        setRemainingSeconds(left);
      }
    }, 1000);
    return () => window.clearInterval(id);
  }, [draft, handleEmergencySubmit, isLoading]);

  // Giám sát Thi Tập trung
  useEffect(() => {
    if (isLoading || !draft || !examConfig) return;
    const maxV = examConfig.maxFocusViolations || 3;

    const handleVisibility = () => {
      if (!document.hidden || completedRef.current) return;
      const now = Date.now();
      if (now - lastViolationTsRef.current < 1500) return;
      lastViolationTsRef.current = now;

      const next = violationsRef.current + 1;
      violationsRef.current = next;
      setFocusViolations(next);
      persistVivaDraft({ focusViolations: next });

      if (next >= maxV) {
        void handleEmergencySubmit(SUBMIT_REASON_LEFT_SCREEN);
      } else {
        setViolationModalMsg(
          `Hệ thống ghi nhận bạn vừa rời màn hình trong bước Vấn đáp AI (Vi phạm ${next}/${maxV}).`
        );
      }
    };

    document.addEventListener("visibilitychange", handleVisibility);
    return () =>
      document.removeEventListener("visibilitychange", handleVisibility);
  }, [draft, examConfig, handleEmergencySubmit, isLoading, persistVivaDraft]);

  // Upload nhiều ảnh + OCR cho 1 câu làm sai ở Phần II Vấn đáp AI
  const handleFilesSelected = (item: VivaExamItem, files: File[]) => {
    if (!profile || !assignment || isFinishing) return;
    setActiveNumber(item.number);
    const currentItem =
      essaySubsRef.current[String(item.number)] ??
      createInitialEssayItem(item.number);
    const subStatements =
      item.sourceQuestionType === "trueFalse"
        ? item.options.map((o) => ({ label: o.label, text: o.text }))
        : undefined;

    void uploadMultipleImagesAndRunOcr({
      files,
      assignmentId: assignment.id,
      studentId: profile.id,
      questionNumber: item.number,
      displayNumber: item.number,
      questionText: item.question,
      topic: item.topic,
      subStatements,
      scope: "viva",
      currentItem,
      onUpdate: (updater) => updateVivaEssayItem(item.number, updater),
      onSetEditing: (editing) =>
        setEditingMap((prev) => ({ ...prev, [item.number]: editing })),
      onStorageNotice: (msg) => setStorageNotice(msg),
      onSuccessToast: (msg) => toast.showSuccess(msg),
      onErrorToast: (msg) => toast.showError(msg),
    });
  };

  const handleRemoveImage = (itemNumber: number, imageId: string) => {
    const current = essaySubsRef.current[String(itemNumber)];
    const targetImg = getEssayItemImages(current).find((i) => i.id === imageId);
    if (targetImg?.storagePath) {
      void essayStorageService.deleteEssayImage(targetImg.storagePath);
    }
    updateVivaEssayItem(itemNumber, (prev) => {
      const remaining = getEssayItemImages(prev).filter((i) => i.id !== imageId);
      if (remaining.length === 0) {
        return createInitialEssayItem(itemNumber);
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

  const handleConfirmOcr = (itemNumber: number) => {
    const sub = essaySubsRef.current[String(itemNumber)];
    if (!sub || !sub.ocrText.trim()) {
      toast.showError("Nội dung bản đọc công thức không được để trống.");
      return;
    }
    updateVivaEssayItem(itemNumber, (prev) => ({
      ...prev,
      ocrStatus: "confirmed",
      ocrWarning: null,
      ocrHighlightSnippet: null,
      confirmedAt: new Date().toISOString(),
    }));
    setEditingMap((prev) => ({ ...prev, [itemNumber]: false }));
    toast.showSuccess(`Đã xác nhận bản đọc công thức Câu ${itemNumber}.`);
  };

  // Hoàn thành Vấn đáp AI -> mở Phần III Tự luận hoặc nộp luôn nếu không có Tự luận
  const handleFinishViva = async () => {
    if (!assignment || !examConfig || !profile || isFinishing) return;
    setIsFinishing(true);
    setConfirmOpen(false);
    completedRef.current = true;

    try {
      const evaluated = await evaluateAllVivaAnswers();
      const totalEssayCount = getEffectiveEssayCount(examConfig);
      const level = evaluated.understandingPct === null ? "Chưa đủ dữ liệu" : `${evaluated.understandingPct}%`;
      const summaryText = `Đã ghi nhận vấn đáp (${evaluated.records.length} câu). Mức hiểu: ${level}.`;

      // Luồng cũ nếu đã có submission trước đó
      if (legacySubmission && !draftRef.current) {
        if (evaluated.records.length > 0) {
          await interviewAnswersService.upsertAnswers({
            submissionId: legacySubmission.id,
            records: evaluated.records.map((r) => ({
              ...r,
              submissionId: legacySubmission.id,
            })),
          });
        }
        await submissionsService.update(legacySubmission.id, {
          interviewCompleted: true,
          interviewCompletedAt: new Date(),
        });
        toast.showSuccess("Đã hoàn thành Vấn đáp AI!");
        router.replace(
          `/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`
        );
        return;
      }

      const curDraft = draftRef.current;
      const sec = sectionRef.current;

      // Luồng khóa cuốn chiếu theo từng phần: mở khóa phần kế tiếp hoặc nộp bài!
      if (sec && curDraft) {
        const nextRecordsBySection = {
          ...(curDraft.vivaRecordsBySection ?? {}),
          [sec]: evaluated.records.map((r) => ({ ...r, section: sec })),
        };
        const mergedAllRecords: InterviewQuestionRecord[] = [];
        for (const sKey of ["mcq", "true_false", "essay"] as const) {
          const arr = nextRecordsBySection[sKey];
          if (Array.isArray(arr)) mergedAllRecords.push(...arr);
        }
        const numberedRecords = mergedAllRecords.map((r, i) => ({
          ...r,
          number: i + 1,
        }));

        const nextSectionUnderstanding = {
          ...(curDraft.sectionUnderstanding ?? {}),
          [sec]: evaluated.understandingPct,
        };
        const validPcts = [
          nextSectionUnderstanding.mcq,
          nextSectionUnderstanding.true_false,
          nextSectionUnderstanding.essay,
        ].filter((v): v is number => typeof v === "number" && Number.isFinite(v));
        const overallPct =
          validPcts.length > 0
            ? Math.round(validPcts.reduce((a, b) => a + b, 0) / validPcts.length)
            : evaluated.understandingPct;
        nextSectionUnderstanding.overall = overallPct;

        const flagSectionName = sec === "essay" ? "written" : sec;
        const keptFlags = (curDraft.vivaFlags ?? []).filter(
          (f) => f.section !== flagSectionName
        );
        const nextFlags = [...keptFlags, ...(evaluated.vivaFlags ?? [])];

        const tfCountInAttempt = attemptQuestions.filter(isTrueFalseQuestion).length;
        const curLocks = curDraft.sectionLocks ?? {};

        if (sec === "mcq") {
          const nextLocks = { ...curLocks, mcqLocked: true, mcqVivaDone: true };
          if (tfCountInAttempt > 0) {
            persistVivaDraft({
              step: "true_false",
              sectionLocks: nextLocks,
              vivaRecordsBySection: nextRecordsBySection,
              vivaRecords: numberedRecords,
              sectionUnderstanding: nextSectionUnderstanding,
              vivaUnderstandingPct: overallPct,
              vivaFlags: nextFlags,
              vivaAiSummary: summaryText,
            });
            toast.showSuccess(
              "Đã hoàn tất Vấn đáp Phần I · Mở khóa Phần II (Đúng / Sai)!"
            );
            router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/lam-bai`);
            return;
          }
          if (totalEssayCount > 0) {
            persistVivaDraft({
              step: "essay",
              sectionLocks: { ...nextLocks, tfLocked: true, tfVivaDone: true },
              vivaRecordsBySection: nextRecordsBySection,
              vivaRecords: numberedRecords,
              sectionUnderstanding: nextSectionUnderstanding,
              vivaUnderstandingPct: overallPct,
              vivaFlags: nextFlags,
              vivaAiSummary: summaryText,
            });
            toast.showSuccess(
              `Đã hoàn tất Vấn đáp Phần I · Mở khóa ${totalEssayCount} câu Tự luận!`
            );
            router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/tu-luan`);
            return;
          }
          const finalDraft = persistVivaDraft({
            step: "done",
            sectionLocks: { ...nextLocks, tfLocked: true, essayLocked: true },
            vivaRecordsBySection: nextRecordsBySection,
            vivaRecords: numberedRecords,
            sectionUnderstanding: nextSectionUnderstanding,
            vivaUnderstandingPct: overallPct,
            vivaFlags: nextFlags,
            vivaCompleted: true,
            vivaCompletedAtIso: new Date().toISOString(),
            vivaAiSummary: summaryText,
          });
          if (finalDraft) {
            await finalizeAndSubmitExam({
              assignmentId: assignment.id,
              assignmentTitle: assignment.title,
              studentId: profile.id,
              studentName: profile.fullName,
              maxScore: assignment.maxScore,
              examConfig,
              attemptQuestions,
              draft: finalDraft,
              autoSubmitted: false,
            });
          }
          toast.showSuccess("Đã hoàn tất bài thi & Vấn đáp AI!");
          router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`);
          return;
        }

        if (sec === "true_false") {
          const nextLocks = {
            ...curLocks,
            mcqLocked: true,
            tfLocked: true,
            tfVivaDone: true,
          };
          if (totalEssayCount > 0) {
            persistVivaDraft({
              step: "essay",
              sectionLocks: nextLocks,
              vivaRecordsBySection: nextRecordsBySection,
              vivaRecords: numberedRecords,
              sectionUnderstanding: nextSectionUnderstanding,
              vivaUnderstandingPct: overallPct,
              vivaFlags: nextFlags,
              vivaAiSummary: summaryText,
            });
            toast.showSuccess(
              `Đã hoàn tất Vấn đáp Phần II · Mở khóa ${totalEssayCount} câu Tự luận!`
            );
            router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/tu-luan`);
            return;
          }
          const finalDraft = persistVivaDraft({
            step: "done",
            sectionLocks: { ...nextLocks, essayLocked: true },
            vivaRecordsBySection: nextRecordsBySection,
            vivaRecords: numberedRecords,
            sectionUnderstanding: nextSectionUnderstanding,
            vivaUnderstandingPct: overallPct,
            vivaFlags: nextFlags,
            vivaCompleted: true,
            vivaCompletedAtIso: new Date().toISOString(),
            vivaAiSummary: summaryText,
          });
          if (finalDraft) {
            await finalizeAndSubmitExam({
              assignmentId: assignment.id,
              assignmentTitle: assignment.title,
              studentId: profile.id,
              studentName: profile.fullName,
              maxScore: assignment.maxScore,
              examConfig,
              attemptQuestions,
              draft: finalDraft,
              autoSubmitted: false,
            });
          }
          toast.showSuccess("Đã hoàn tất bài thi & Vấn đáp AI!");
          router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`);
          return;
        }

        // sec === "essay"
        const finalDraft = persistVivaDraft({
          step: "done",
          sectionLocks: {
            ...curLocks,
            mcqLocked: true,
            tfLocked: true,
            essayLocked: true,
            essayVivaDone: true,
          },
          vivaRecordsBySection: nextRecordsBySection,
          vivaRecords: numberedRecords,
          sectionUnderstanding: nextSectionUnderstanding,
          vivaUnderstandingPct: overallPct,
          vivaFlags: nextFlags,
          vivaCompleted: true,
          vivaCompletedAtIso: new Date().toISOString(),
          vivaAiSummary: summaryText,
        });
        if (finalDraft) {
          await finalizeAndSubmitExam({
            assignmentId: assignment.id,
            assignmentTitle: assignment.title,
            studentId: profile.id,
            studentName: profile.fullName,
            maxScore: assignment.maxScore,
            examConfig,
            attemptQuestions,
            draft: finalDraft,
            autoSubmitted: false,
          });
        }
        toast.showSuccess("Đã hoàn tất Vấn đáp Phần III & nộp toàn bộ bài thi!");
        router.replace(`/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`);
        return;
      }

      const updatedDraft = persistVivaDraft({
        step: totalEssayCount > 0 ? "essay" : "viva",
        vivaRecords: evaluated.records,
        vivaCompleted: true,
        vivaCompletedAtIso: new Date().toISOString(),
        vivaUnderstandingPct: evaluated.understandingPct,
        vivaAiSummary: summaryText,
      });

      if (totalEssayCount > 0) {
        toast.showSuccess(
          `Đã hoàn thành Vấn đáp AI! Mở khóa ${totalEssayCount} câu Tự luận viết tay.`
        );
        router.push(
          `/sv/lop/${classId}/bai-tap/${assignment.id}/tu-luan`
        );
        return;
      }

      if (updatedDraft) {
        await finalizeAndSubmitExam({
          assignmentId: assignment.id,
          assignmentTitle: assignment.title,
          studentId: profile.id,
          studentName: profile.fullName,
          maxScore: assignment.maxScore,
          examConfig,
          attemptQuestions,
          draft: updatedDraft,
          autoSubmitted: false,
        });
      }
      toast.showSuccess("Đã hoàn thành Vấn đáp AI & nộp bài thi!");
      router.replace(
        `/sv/lop/${classId}/bai-tap/${assignment.id}/ket-qua`
      );
    } catch (error) {
      completedRef.current = false;
      setIsFinishing(false);
      toast.showError(
        `Không thể hoàn tất Vấn đáp AI: ${extractErrorMessage(error)}`
      );
    }
  };

  const repeatItems = useMemo(
    () => vivaItems.filter((it) => it.mode === "repeat_objective"),
    [vivaItems]
  );
  const essayItems = useMemo(
    () => vivaItems.filter((it) => it.mode === "convert_essay"),
    [vivaItems]
  );

  const isItemAnswered = useCallback(
    (item: VivaExamItem): boolean => {
      const key = String(item.number);
      if (activeSection) {
        if ((textAnswers[key] ?? "").trim().length > 0) return true;
      }
      if (item.mode === "convert_essay") {
        const sub = essaySubmissions[key];
        const imgs = getEssayItemImages(sub);
        return imgs.length > 0 && sub?.ocrStatus === "confirmed";
      }
      if (item.questionType === "trueFalse") {
        const tf = tfAnswers[key];
        return (
          Boolean(tf) &&
          item.options.length > 0 &&
          Object.keys(tf).length === item.options.length
        );
      }
      return Boolean(mcAnswers[key]);
    },
    [activeSection, essaySubmissions, mcAnswers, textAnswers, tfAnswers]
  );

  const isItemPartial = useCallback(
    (item: VivaExamItem): boolean => {
      const key = String(item.number);
      if (item.mode === "convert_essay") {
        const sub = essaySubmissions[key];
        const imgs = getEssayItemImages(sub);
        return imgs.length > 0 && sub?.ocrStatus !== "confirmed";
      }
      if (item.questionType === "trueFalse") {
        const tf = tfAnswers[key];
        const cnt = tf ? Object.keys(tf).length : 0;
        return cnt > 0 && cnt < item.options.length;
      }
      return false;
    },
    [essaySubmissions, tfAnswers]
  );

  const scrollToItem = (num: number) => {
    setActiveNumber(num);
    const el = document.getElementById(`viva-q-${num}`);
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  };

  if (isLoading || !assignment || !examConfig) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F8F9F4] text-[#55585C]">
        <Loader2 className="h-8 w-8 animate-spin text-[#161514]" />
        <p className="text-sm font-semibold">
          AI đang phân tách câu đúng (thay số) &amp; câu sai (tự luận viết tay)...
        </p>
      </div>
    );
  }

  const repeatAnswered = repeatItems.filter((it) => isItemAnswered(it)).length;
  const essayAnswered = essayItems.filter((it) => isItemAnswered(it)).length;
  const essayNeedsReview = essayItems.filter((it) => {
    const sub = essaySubmissions[String(it.number)];
    return (
      getEssayItemImages(sub).length > 0 && sub?.ocrStatus === "needs_review"
    );
  }).length;
  const totalAnswered = repeatAnswered + essayAnswered;
  const unansweredCount = Math.max(0, vivaItems.length - totalAnswered);
  const essayCount = getEffectiveEssayCount(examConfig);
  const tfCountInAttempt = attemptQuestions.filter(isTrueFalseQuestion).length;
  const maxViolations = examConfig.maxFocusViolations ?? 3;
  const sectionTitleLabel =
    activeSection === "mcq"
      ? "Vấn đáp AI · Phần I (Trắc nghiệm)"
      : activeSection === "true_false"
        ? "Vấn đáp AI · Phần II (Đúng / Sai)"
        : activeSection === "essay"
          ? "Vấn đáp AI · Phần III (Tự luận + SymPy)"
          : `Vấn đáp AI · ${assignment.title}`;
  const ctaLabel =
    activeSection === "mcq"
      ? tfCountInAttempt > 0
        ? "Hoàn tất & Mở Phần II (Đúng/Sai)"
        : essayCount > 0
          ? "Hoàn tất & Mở Phần III (Tự luận)"
          : "Hoàn tất & Nộp bài thi"
      : activeSection === "true_false"
        ? essayCount > 0
          ? "Hoàn tất & Mở Phần III (Tự luận)"
          : "Hoàn tất & Nộp bài thi"
        : activeSection === "essay"
          ? "Hoàn tất & Nộp bài thi"
          : essayCount > 0
            ? "Hoàn thành"
            : "Nộp bài thi";

  return (
    <div className="min-h-screen bg-gradient-to-br from-[#F8F9F4] to-[#F2FFC4] pb-16">
      {/* Sticky Top Header */}
      <header className="sticky top-0 z-40 border-b border-[#E9EAE5] bg-white/95 backdrop-blur-sm">
        <div className="mx-auto flex max-w-[1220px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <span className="inline-grid h-10 w-10 shrink-0 place-items-center rounded-[14px] bg-[#CBF71F] text-lg font-extrabold text-[#161514]">
              m
            </span>
            <div className="min-w-0">
              <h1 className="truncate text-sm font-extrabold text-[#161514] sm:text-base">
                {sectionTitleLabel}
              </h1>
              <p className="truncate text-xs font-medium text-[#55585C]">
                {activeSection
                  ? `${assignment.title} · ${orchestratorMeta ? `${orchestratorMeta.mandatoryCount} câu bắt buộc + ${orchestratorMeta.extraCount} câu kiểm tra hiểu sâu` : `${vivaItems.length} câu vấn đáp`} · Đánh giá % Độ hiểu bài (không trừ điểm gốc)`
                  : `Bước 2/3 · Đã lưu ${attemptQuestions.length} câu Phần I & II · Phần 1: Câu đúng (${repeatItems.length}) · Phần 2: Câu sai (${essayItems.length})`}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-full bg-[#EEFBE8] px-3 py-1.5 text-xs font-extrabold text-[#2F6A19]">
              Phần I &amp; II: Đã lưu
            </span>

            <span
              className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold ${focusViolations === 0
                ? "bg-[#FFF6E0] text-[#92400E]"
                : "bg-[#FFD6F5] text-[#9D174D]"
                }`}
            >
              {focusViolations === 0 ? (
                <ShieldCheck className="h-3.5 w-3.5" />
              ) : (
                <ShieldAlert className="h-3.5 w-3.5" />
              )}
              Thi Tập trung ({Math.min(focusViolations, maxViolations)}/{maxViolations})
            </span>

            {remainingSeconds != null && (
              <div
                className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 font-mono text-sm font-extrabold tabular-nums ${remainingSeconds <= 60
                  ? "bg-[#DC2626] text-white"
                  : "bg-[#161514] text-white"
                  }`}
              >
                <Clock className="h-4 w-4 text-[#CBF71F]" />
                <span>{formatCountdown(remainingSeconds)}</span>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Main 2-Column Exam Workspace */}
      <div className="mx-auto mt-6 grid max-w-[1220px] gap-6 px-4 sm:px-6 lg:grid-cols-[1fr_320px]">
        <div className="space-y-6">
          {sectionEvalError && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[20px] border border-[#FCA5A5] bg-[#FEF2F2] px-4 py-3 text-xs text-[#991B1B]">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#DC2626]" />
                <div>
                  <p className="font-bold">Chưa thể chấm Vấn đáp AI lúc này</p>
                  <p className="mt-0.5">{sectionEvalError}</p>
                </div>
              </div>
              <button
                type="button"
                disabled={isFinishing}
                onClick={() => void handleFinishViva()}
                className="shrink-0 rounded-full bg-[#161514] px-4 py-1.5 text-xs font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60"
              >
                Thử chấm lại
              </button>
            </div>
          )}

          {storageNotice && (
            <div className="flex items-start gap-2.5 rounded-[20px] bg-[#EEF9FE] px-4 py-3 text-xs text-[#2457D6]">
              <Cloud className="mt-0.5 h-4 w-4 shrink-0" />
              <div>
                <p className="font-bold">Chế độ lưu ảnh dự phòng đang hoạt động</p>
                <p className="mt-0.5 opacity-90">
                  {storageNotice}. Ảnh vẫn được lưu kèm bài nộp để chấm điểm bình
                  thường; để lưu trực tiếp trên Cloud Bucket, hãy chạy file SQL
                  tạo bucket{" "}
                  <code className="font-mono font-bold">essay-submissions</code>{" "}
                  trên Supabase Storage.
                </p>
              </div>
            </div>
          )}

          {/* Phần 1 · Câu làm đúng */}
          {repeatItems.length > 0 && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#F2FFC4] px-5 py-3.5">
                <div>
                  <h2 className="text-[15px] font-extrabold text-[#161514]">
                    Phần 1: Câu đúng (
                    {repeatItems.length === 1
                      ? `Câu ${repeatItems[0].number}`
                      : `Câu ${repeatItems[0].number} – Câu ${repeatItems[repeatItems.length - 1].number}`}
                    )
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-[#55585C]">
                    Chọn lại đáp án để xác minh mức độ hiểu bản chất (tránh đoán mò).
                  </p>
                </div>
                <span className="rounded-full bg-white px-3.5 py-1 text-xs font-extrabold text-[#161514]">
                  Đã làm {repeatAnswered}/{repeatItems.length} câu
                </span>
              </div>

              {repeatItems.map((item) => {
                const key = String(item.number);
                const isActive = activeNumber === item.number;
                const isTf = item.questionType === "trueFalse";
                const picked = mcAnswers[key];
                const tfMap = tfAnswers[key] ?? {};
                const tfPickedCount = Object.keys(tfMap).length;
                const tfAllPicked =
                  isTf &&
                  item.options.length > 0 &&
                  tfPickedCount === item.options.length;

                return (
                  <article
                    key={item.number}
                    id={`viva-q-${item.number}`}
                    onClick={() => setActiveNumber(item.number)}
                    className={`scroll-mt-24 rounded-[24px] border bg-white p-5 transition sm:p-6 ${isActive
                      ? "border-[#161514] shadow-[0_8px_24px_rgba(22,21,20,0.06)]"
                      : "border-[#E9EAE5]"
                      }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#161514] uppercase">
                        CÂU {item.number}
                      </span>
                      {isTf ? (
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-bold ${tfAllPicked
                            ? "bg-[#CBF71F] text-[#161514]"
                            : tfPickedCount > 0
                              ? "bg-[#FFF6E0] text-[#92400E]"
                              : "bg-[#F8F9F4] text-[#55585C]"
                            }`}
                        >
                          {tfPickedCount > 0
                            ? `Đã chọn ${tfPickedCount}/${item.options.length} ý`
                            : "Chưa chọn"}
                        </span>
                      ) : (
                        <span
                          className={`rounded-full px-3 py-1 text-xs font-bold ${picked
                            ? "bg-[#CBF71F] text-[#161514]"
                            : "bg-[#F8F9F4] text-[#55585C]"
                            }`}
                        >
                          {picked ? `Đã chọn ${picked}` : "Chưa chọn"}
                        </span>
                      )}
                    </div>

                    <div className="mt-3.5 text-[15.5px] font-medium leading-relaxed text-[#161514]">
                      <LatexText text={item.question} />
                    </div>

                    {activeSection && (
                      <div className="mt-3.5 rounded-[16px] border border-[#C8DEC1] bg-[#EDF6ED]/70 p-3.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold text-[#1B3B2E]">
                          <span className="rounded-full bg-[#1B3B2E] px-2.5 py-0.5 text-[#CBF71F]">
                            {item.mandatory ? "Bắt buộc 100%" : "Kiểm tra hiểu sâu"}
                          </span>
                          {item.rationaleVi && (
                            <span className="font-semibold text-[#374151]">
                              {item.rationaleVi}
                            </span>
                          )}
                        </div>
                        {item.vivaPrompt && (
                          <div className="mt-2 text-sm font-semibold text-[#161514]">
                            <LatexText text={item.vivaPrompt} />
                          </div>
                        )}
                        <textarea
                          rows={3}
                          disabled={isFinishing}
                          value={textAnswers[key] ?? ""}
                          onChange={(e) => {
                            setActiveNumber(item.number);
                            setTextAnswers((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }));
                          }}
                          placeholder="Nhập lập luận ngắn gọn (công thức, bước biến đổi chính hoặc điều kiện biên)..."
                          className="mt-2.5 w-full rounded-[12px] border border-[#CFD8D3] bg-white px-3 py-2 text-sm text-[#161514] outline-none focus:border-[#161514]"
                        />
                      </div>
                    )}

                    {isTf ? (
                      <div className="mt-4 space-y-2.5">
                        {item.options.map((opt) => {
                          const labelKey = opt.label.toUpperCase();
                          const val = tfMap[labelKey];
                          const pickTf = (boolVal: boolean) => {
                            if (isFinishing) return;
                            setActiveNumber(item.number);
                            setTfAnswers((prev) => ({
                              ...prev,
                              [key]: {
                                ...(prev[key] ?? {}),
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
                                    : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514]"
                                    }`}
                                >
                                  Đúng
                                </button>
                                <button
                                  type="button"
                                  onClick={() => pickTf(false)}
                                  className={`rounded-full border px-4 py-1.5 text-xs font-extrabold transition ${val === false
                                    ? "border-[#161514] bg-[#FF6BDD] text-[#161514]"
                                    : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514]"
                                    }`}
                                >
                                  Sai
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                        {item.options.map((opt) => {
                          const isSelected = picked === opt.label;
                          return (
                            <button
                              key={opt.label}
                              type="button"
                              disabled={isFinishing}
                              onClick={() => {
                                setActiveNumber(item.number);
                                setMcAnswers((prev) => ({
                                  ...prev,
                                  [key]: opt.label,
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
                    )}
                  </article>
                );
              })}
            </section>
          )}

          {/* Phần 2 · Câu làm sai */}
          {essayItems.length > 0 && (
            <section className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-[20px] bg-[#FFF6E0] px-5 py-3.5">
                <div>
                  <h2 className="text-[15px] font-extrabold text-[#161514]">
                    Phần 2: Câu sai (
                    {essayItems.length === 1
                      ? `Câu ${essayItems[0].number}`
                      : `Câu ${essayItems[0].number} – Câu ${essayItems[essayItems.length - 1].number}`}
                    )
                  </h2>
                  <p className="mt-0.5 text-xs font-medium text-[#92400E]">
                    Các câu làm chưa đúng ở Bước 1 chuyển sang Tự luận viết tay
                    (câu Đúng/Sai làm tự luận đầy đủ cả 4 ý). Chụp và tải một
                    hoặc nhiều ảnh bài làm, sau đó xác nhận bản đọc OCR.
                  </p>
                </div>
                <span className="rounded-full bg-white px-3.5 py-1 text-xs font-extrabold text-[#92400E]">
                  Đã xác nhận {essayAnswered}/{essayItems.length} câu
                </span>
              </div>

              {essayItems.map((item) => {
                const key = String(item.number);
                const sub =
                  essaySubmissions[key] ?? createInitialEssayItem(item.number);
                const imgs = getEssayItemImages(sub);
                const isEditing = Boolean(editingMap[item.number]);
                const isConfirmed =
                  imgs.length > 0 && sub.ocrStatus === "confirmed";
                const isWarning =
                  imgs.length > 0 && sub.ocrStatus === "needs_review";
                const isUploadError =
                  sub.uploadStatus === "error" && imgs.length === 0;
                const isActive = activeNumber === item.number;
                const isTfEssay =
                  item.sourceQuestionType === "trueFalse" &&
                  item.options.length > 0;

                const cardBorderCls = isWarning
                  ? "border-[2px] border-[#FFD43B] bg-[#FFFDF5]"
                  : isUploadError
                    ? "border-[#FF6BDD] bg-white"
                    : isActive
                      ? "border-[#161514] bg-white shadow-[0_8px_24px_rgba(22,21,20,0.06)]"
                      : "border-[#E9EAE5] bg-white";

                return (
                  <article
                    key={item.number}
                    id={`viva-q-${item.number}`}
                    onClick={() => setActiveNumber(item.number)}
                    className={`scroll-mt-24 rounded-[24px] border p-5 transition sm:p-6 ${cardBorderCls}`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full bg-[#F8F9F4] px-3 py-1 text-[11px] font-extrabold tracking-wider text-[#161514] uppercase">
                          CÂU {item.number}
                        </span>
                        {isTfEssay && (
                          <span className="rounded-full bg-[#FFF6E0] px-2.5 py-0.5 text-[11px] font-bold text-[#92400E]">
                            Đúng/Sai · Tự luận {item.options.length} ý
                          </span>
                        )}
                      </div>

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

                    <div className="mt-3.5 text-[15.5px] font-medium leading-relaxed text-[#161514]">
                      <LatexText text={item.question} />
                    </div>

                    {activeSection && (
                      <div className="mt-3.5 rounded-[16px] border border-[#F59E0B]/40 bg-[#FFFDF5] p-3.5">
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px] font-extrabold">
                          <span className="rounded-full bg-[#161514] px-2.5 py-0.5 text-[#CBF71F]">
                            {item.mandatory ? "Bắt buộc 100%" : "Kiểm tra hiểu sâu"}
                          </span>
                          {item.wrongSubItems && item.wrongSubItems.length > 0 && (
                            <span className="rounded-full bg-[#FEE2E2] px-2.5 py-0.5 text-[#B91C1C]">
                              Ý sai Đúng/Sai: {item.wrongSubItems.join(", ")}
                            </span>
                          )}
                          {item.sympyVerdict && (
                            <span
                              className={`rounded-full px-2.5 py-0.5 ${
                                item.sympyVerdict === "verified_correct"
                                  ? "bg-[#DCFCE7] text-[#15803D]"
                                  : item.sympyVerdict === "verified_incorrect"
                                    ? "bg-[#FEE2E2] text-[#B91C1C]"
                                    : "bg-[#FEF3C7] text-[#92400E]"
                              }`}
                            >
                              SymPy: {item.sympyVerdict}
                            </span>
                          )}
                        </div>
                        {item.stepGaps && item.stepGaps.length > 0 && (
                          <div className="mt-2 rounded-[12px] border border-[#FECACA] bg-[#FEF2F2] px-3 py-2 text-xs text-[#991B1B]">
                            <strong>Lỗ hổng bước giải phát hiện:</strong>{" "}
                            {item.stepGaps.join(" • ")}
                          </div>
                        )}
                        {item.vivaPrompt && (
                          <div className="mt-2 text-sm font-semibold text-[#161514]">
                            <LatexText text={item.vivaPrompt} />
                          </div>
                        )}
                        <textarea
                          rows={3}
                          disabled={isFinishing}
                          value={textAnswers[key] ?? ""}
                          onChange={(e) => {
                            setActiveNumber(item.number);
                            setTextAnswers((prev) => ({
                              ...prev,
                              [key]: e.target.value,
                            }));
                          }}
                          placeholder={
                            item.wrongSubItems && item.wrongSubItems.length > 0
                              ? `Giải thích ngắn gọn các ý sai (${item.wrongSubItems.join(", ")})...`
                              : "Nhập giải thích bước biến đổi / sửa lỗi của em (hoặc tải ảnh tự luận bên dưới)..."
                          }
                          className="mt-2.5 w-full rounded-[12px] border border-[#CFD8D3] bg-white px-3 py-2 text-sm text-[#161514] outline-none focus:border-[#161514]"
                        />
                      </div>
                    )}

                    {isTfEssay && (
                      <div className="mt-3.5 rounded-[18px] bg-[#FFF6E0] p-4">
                        <p className="mb-2.5 text-xs font-bold text-[#92400E]">
                          {item.wrongSubItems && item.wrongSubItems.length > 0
                            ? `Các ý em chọn chưa đúng (${item.wrongSubItems.join(", ")}) — chỉ cần giải thích trực tiếp đúng các ý này:`
                            : `Yêu cầu trình bày tự luận, chứng minh / giải thích đầy đủ cả ${item.options.length} ý dưới đây trên giấy rồi chụp ảnh nộp bài:`}
                        </p>
                        <div className="space-y-2">
                          {item.options.map((opt) => (
                            <div
                              key={opt.label}
                              className="flex items-start gap-2.5 rounded-[12px] bg-white px-3 py-2 text-sm text-[#161514]"
                            >
                              <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#FFD43B] text-xs font-extrabold text-[#161514]">
                                {opt.label}
                              </span>
                              <div className="min-w-0 flex-1 pt-0.5 font-normal leading-snug">
                                <LatexText text={opt.text} />
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}

                    <HandwrittenEssayUploader
                      displayNumber={item.number}
                      item={sub}
                      isEditing={isEditing}
                      disabled={isFinishing}
                      onFilesSelected={(files) =>
                        handleFilesSelected(item, files)
                      }
                      onRemoveImage={(imgId) =>
                        handleRemoveImage(item.number, imgId)
                      }
                      onOcrTextChange={(nextText) =>
                        updateVivaEssayItem(item.number, (prev) => ({
                          ...prev,
                          ocrText: nextText,
                          studentEditedOcr: true,
                        }))
                      }
                      onConfirmOcr={() => handleConfirmOcr(item.number)}
                      onStartEditOcr={() =>
                        setEditingMap((prev) => ({
                          ...prev,
                          [item.number]: true,
                        }))
                      }
                      onPreviewImage={(preview) => setPreviewImage(preview)}
                    />
                  </article>
                );
              })}
            </section>
          )}

          {/* Figma Section: vấn đáp AI — Bottom Yellow Reassurance Banner */}
          <div className="flex flex-col justify-between gap-4 rounded-[24px] bg-white p-5 sm:flex-row sm:items-center">
            <div>
              <h3 className="text-base font-extrabold text-[#161514]">
                Cứ giải thích theo cách của bạn
              </h3>
              <p className="mt-1 text-xs font-semibold text-[#161514]/80">
                Nêu rõ các bước bạn đã làm để giảng viên có căn cứ khi xem bài.
              </p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <MascotWaveBlack className="h-12 w-12" />
              <PuzzleMixYellow className="h-12 w-12" />
            </div>
          </div>

          {/* Mobile CTA */}
          <div className="lg:hidden">
            <button
              type="button"
              disabled={isFinishing}
              onClick={() => setConfirmOpen(true)}
              className="flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] text-sm font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60"
            >
              {isFinishing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <>
                  <span>{ctaLabel}</span>
                  <ArrowRight className="h-4 w-4 text-[#CBF71F]" />
                </>
              )}
            </button>
          </div>
        </div>

        {/* Right: Sticky Companion Card + Navigator */}
        <aside className="hidden lg:block">
          <div className="sticky top-24 space-y-4">
            <div className="rounded-[24px] bg-white p-5 text-center">
              <div className="mx-auto flex justify-center">
                <MascotHandCyan className="h-14 w-14" />
              </div>
              <p className="mt-2.5 text-sm font-extrabold text-[#161514]">
                Trợ lý Vấn đáp AI
              </p>
              <p className="mt-1 text-xs leading-relaxed text-[#55585C]">
                Câu đúng kiểm tra thay số nhanh; câu sai trình bày viết tay để giảng viên đánh giá đúng năng lực.
              </p>
            </div>

            <div className="rounded-[24px] border border-[#E9EAE5] bg-white p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-extrabold text-[#161514]">
                  Tổng quan ({vivaItems.length} câu)
                </h2>
                <span className="shrink-0 rounded-full bg-[#CBF71F] px-3 py-1 text-xs font-extrabold text-[#161514]">
                  {totalAnswered}/{vivaItems.length} xong
                </span>
              </div>

              <div className="mt-4 space-y-3.5">
                {repeatItems.length > 0 && (
                  <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-[#161514]">
                        Phần 1: Câu đúng (
                        {repeatItems.length === 1
                          ? repeatItems[0].number
                          : `${repeatItems[0].number}–${repeatItems[repeatItems.length - 1].number}`}
                        )
                      </span>
                      <span
                        className={`font-extrabold ${repeatAnswered === repeatItems.length
                          ? "text-[#4D6300]"
                          : "text-[#B45309]"
                          }`}
                      >
                        {repeatAnswered}/{repeatItems.length}
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                      {repeatItems.map((item) => {
                        const done = isItemAnswered(item);
                        const partial = isItemPartial(item);
                        const isActive = activeNumber === item.number;
                        return (
                          <button
                            key={item.number}
                            type="button"
                            onClick={() => scrollToItem(item.number)}
                            className={`flex h-9 items-center justify-center rounded-[12px] border text-xs font-extrabold transition ${isActive
                              ? "border-[#161514] bg-[#161514] text-[#CBF71F]"
                              : done
                                ? "border-[#BCE39D] bg-[#CBF71F] text-[#161514]"
                                : partial
                                  ? "border-[#FFD43B] bg-[#FFD43B] text-[#161514]"
                                  : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514]"
                              }`}
                          >
                            {item.number}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {essayItems.length > 0 && (
                  <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-extrabold text-[#161514]">
                        Phần 2: Câu sai (
                        {essayItems.length === 1
                          ? essayItems[0].number
                          : `${essayItems[0].number}–${essayItems[essayItems.length - 1].number}`}
                        )
                      </span>
                      <span
                        className={`font-extrabold ${essayAnswered === essayItems.length
                          ? "text-[#4D6300]"
                          : "text-[#B45309]"
                          }`}
                      >
                        {essayAnswered}/{essayItems.length}
                      </span>
                    </div>
                    <div className="mt-2.5 grid grid-cols-5 gap-1.5">
                      {essayItems.map((item) => {
                        const done = isItemAnswered(item);
                        const partial = isItemPartial(item);
                        const isActive = activeNumber === item.number;
                        return (
                          <button
                            key={item.number}
                            type="button"
                            onClick={() => scrollToItem(item.number)}
                            className={`flex h-9 items-center justify-center rounded-[12px] border text-xs font-extrabold transition ${isActive
                              ? "border-[#161514] bg-[#161514] text-[#CBF71F]"
                              : done
                                ? "border-[#BCE39D] bg-[#CBF71F] text-[#161514]"
                                : partial
                                  ? "border-[#FFD43B] bg-[#FFD43B] text-[#161514]"
                                  : "border-[#E9EAE5] bg-white text-[#55585C] hover:border-[#161514]"
                              }`}
                          >
                            {item.number}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {essayCount > 0 && (
                  <div className="rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-extrabold text-[#161514]">
                        Phần III · Tự luận ({essayCount} câu)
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
                          <span>{attemptQuestions.length + i + 1}</span>
                        </div>
                      ))}
                    </div>
                    <p className="mt-2 text-[11.5px] leading-relaxed text-[#55585C]">
                      Mở khóa ngay sau khi bạn hoàn thành Vấn đáp AI.
                    </p>
                  </div>
                )}
              </div>

              <button
                type="button"
                disabled={isFinishing}
                onClick={() => setConfirmOpen(true)}
                className="mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-[#161514] px-4 text-xs font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-60 sm:text-sm"
              >
                {isFinishing ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <>
                    <span className="truncate">{ctaLabel}</span>
                    <ArrowRight className="h-4 w-4 shrink-0 text-[#CBF71F]" />
                  </>
                )}
              </button>
            </div>
          </div>
        </aside>
      </div>

      {/* Confirm Finish Viva Modal */}
      <Modal
        open={confirmOpen}
        onClose={() => setConfirmOpen(false)}
        title="Xác nhận hoàn thành Vấn đáp AI"
        footer={
          <>
            <button
              type="button"
              onClick={() => setConfirmOpen(false)}
              className="rounded-full border border-[#E9EAE5] px-4 py-2 text-sm font-bold text-[#55585C] hover:bg-[#F8F9F4]"
            >
              Kiểm tra lại
            </button>
            <button
              type="button"
              disabled={isFinishing}
              onClick={() => void handleFinishViva()}
              className="inline-flex items-center gap-2 rounded-full bg-[#161514] px-5 py-2 text-sm font-extrabold text-white hover:bg-[#3A3834] disabled:opacity-60"
            >
              {isFinishing && <Loader2 className="h-4 w-4 animate-spin" />}
              {ctaLabel}
            </button>
          </>
        }
      >
        <div className="space-y-2.5 text-sm leading-relaxed text-[#55585C]">
          <p>
            Bạn đã hoàn thành{" "}
            <strong className="text-[#161514]">
              {totalAnswered}/{vivaItems.length} câu
            </strong>{" "}
            trong phần Vấn đáp AI
            {unansweredCount > 0
              ? ` (còn ${unansweredCount} câu chưa hoàn tất).`
              : "."}
          </p>
          {essayNeedsReview > 0 && (
            <p className="rounded-[16px] bg-[#FFF6E0] p-3 text-xs font-semibold text-[#92400E]">
              Có {essayNeedsReview} câu tự luận vấn đáp đang có cảnh báo OCR
              chưa bấm &quot;Xác nhận bản đọc&quot;.
            </p>
          )}
          <p className="rounded-[16px] bg-[#F2FFC4] p-3 text-xs font-medium text-[#161514]">
            {essayCount > 0
              ? `Sau khi xác nhận, toàn bộ đáp án và ảnh bài làm tự luận Vấn đáp AI sẽ được lưu cho Giảng viên đối chiếu và mở khóa ngay ${essayCount} câu Tự luận viết tay.`
              : "Sau khi xác nhận, toàn bộ bài thi sẽ được nộp lên hệ thống."}
          </p>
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
            Quay lại Vấn đáp AI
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

export default function StudentExamInterviewPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen flex-col items-center justify-center gap-3 bg-[#F8F9F4] text-[#55585C]">
          <Loader2 className="h-8 w-8 animate-spin text-[#161514]" />
          <p className="text-sm font-semibold">Đang tải phiên Vấn đáp AI...</p>
        </div>
      }
    >
      <StudentExamInterviewContent />
    </Suspense>
  );
}
