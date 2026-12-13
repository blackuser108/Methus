import { NextResponse } from "next/server";
import { requireSession } from "@/lib/supabase/server";
import { buildStudentLearningOverview } from "@/lib/services/learning-aggregator";
import {
  loadStudentLearningState,
  saveStudentLearningState,
} from "@/lib/services/learning-store";
import {
  createInitialFsrsCard,
  isValidTargetExamDate,
  makeFsrsCardKey,
  reviewFsrsCard,
  type FsrsRatingValue,
} from "@/lib/learning/fsrs-engine.mjs";
import { isTrackedSubject } from "@/lib/learning/subjects-catalog.mjs";

export const maxDuration = 30;

const reply = (error: string, status: number) => NextResponse.json({ error }, { status });

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object") {
    return reply("Dữ liệu yêu cầu không hợp lệ.", 400);
  }

  const action = body.action;
  const subject = body.subject;
  if (!isTrackedSubject(subject)) {
    return reply("Môn học không hợp lệ (chỉ hỗ trợ Giải tích 1 và Đại số tuyến tính).", 400);
  }

  const userId = session.user.id;
  try {
    const loaded = await loadStudentLearningState(userId);
    const state = loaded.state;

    if (action === "set_target_date") {
      const rawDate = body.targetExamDate;
      let normalizedDate: string | null = null;
      if (rawDate != null && String(rawDate).trim() !== "") {
        const candidate = String(rawDate).trim();
        if (!isValidTargetExamDate(candidate)) {
          return reply("Ngày thi mục tiêu phải có định dạng YYYY-MM-DD hợp lệ.", 400);
        }
        normalizedDate = candidate;
      }

      const nextState = {
        ...state,
        targetExamDates: {
          ...state.targetExamDates,
          [subject]: normalizedDate,
        },
      };

      const storageMode = await saveStudentLearningState(userId, nextState);
      const { overview } = await buildStudentLearningOverview({
        client: session.client,
        userId,
        preloadedState: { state: nextState, storageMode },
      });

      return NextResponse.json(
        {
          targetExamDates: nextState.targetExamDates,
          overview,
          storageMode,
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    if (action === "review") {
      const topicId = typeof body.topicId === "string" ? body.topicId.trim() : "";
      const ratingNum =
        typeof body.rating === "number" && Number.isInteger(body.rating)
          ? body.rating
          : NaN;
      if (!topicId || ![1, 2, 3, 4].includes(ratingNum)) {
        return reply("Thiếu chuyên đề hoặc mức nhớ FSRS không hợp lệ (1–4).", 400);
      }
      const rating = ratingNum as FsrsRatingValue;

      // Strictly verify that this topic has real eligible measured evidence for this student (AC3)
      const beforeBuild = await buildStudentLearningOverview({
        client: session.client,
        userId,
        preloadedState: loaded,
      });
      const subjectData = beforeBuild.overview.subjects.find((s) => s.subject === subject);
      const topicSummary = subjectData?.topics.find((t) => t.topicId === topicId);

      if (!topicSummary || topicSummary.status !== "measured" || !(topicSummary.evaluated > 0)) {
        return reply(
          "Chuyên đề này chưa đủ dữ liệu đã chấm nên chưa thể tạo lịch ôn FSRS.",
          409
        );
      }

      const key = makeFsrsCardKey(subject, topicId);
      const targetExamDate = state.targetExamDates[subject] ?? null;
      const now = new Date();
      const baseCard =
        state.fsrsCards[key] ??
        createInitialFsrsCard(topicSummary, { now, targetExamDate });
      if (!baseCard) {
        return reply("Không thể khởi tạo thẻ ôn FSRS cho chuyên đề này.", 409);
      }

      const updatedCard = reviewFsrsCard(baseCard, rating, { now, targetExamDate });
      const nextState = {
        ...state,
        fsrsCards: {
          ...state.fsrsCards,
          [key]: updatedCard,
        },
        reviewLogs: [
          ...state.reviewLogs.slice(-199),
          {
            id: crypto.randomUUID(),
            subject,
            topicId,
            topicLabel: topicSummary.topicLabel,
            rating,
            scheduledDays: updatedCard.scheduledDays,
            reviewedAt: updatedCard.lastReviewAt ?? now.toISOString(),
          },
        ],
      };

      const storageMode = await saveStudentLearningState(userId, nextState);
      const { overview } = await buildStudentLearningOverview({
        client: session.client,
        userId,
        preloadedState: { state: nextState, storageMode },
      });

      return NextResponse.json(
        {
          card: updatedCard,
          overview,
          storageMode,
        },
        { headers: { "Cache-Control": "private, no-store" } }
      );
    }

    return reply("Thao tác FSRS không được hỗ trợ.", 400);
  } catch (err) {
    console.error("[api/learning/fsrs] POST failed:", err);
    return reply("Hệ thống lưu trữ lịch ôn FSRS đang tạm bận, vui lòng thử lại.", 503);
  }
}
