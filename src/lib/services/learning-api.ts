import { authenticatedFetch } from "@/lib/services/ai-fetch";
import type { SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import type { FsrsCardState, FsrsRatingValue } from "@/lib/learning/fsrs-engine.mjs";
import type {
  LearningStorageMode,
  StoredComprehensiveAttempt,
  StudentLearningOverviewPayload,
} from "@/lib/learning/types";
import type { ComprehensiveReadiness } from "@/lib/learning/comprehensive-builder.mjs";

async function parseJson<T>(response: Response, fallbackError: string): Promise<T> {
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(
      typeof (payload as { error?: unknown }).error === "string"
        ? (payload as { error: string }).error
        : fallbackError
    );
  }
  return payload as T;
}

export const learningApi = {
  async getOverview(): Promise<StudentLearningOverviewPayload> {
    const res = await authenticatedFetch("/api/learning/overview", {
      cache: "no-store",
    });
    return parseJson<StudentLearningOverviewPayload>(
      res,
      "Không thể tải bản đồ lỗ hổng và lịch ôn FSRS."
    );
  },

  async submitFsrsReview(params: {
    subject: SubjectId;
    topicId: string;
    rating: FsrsRatingValue;
  }): Promise<{
    card: FsrsCardState;
    overview: StudentLearningOverviewPayload;
    storageMode: LearningStorageMode;
  }> {
    const res = await authenticatedFetch("/api/learning/fsrs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "review",
        subject: params.subject,
        topicId: params.topicId,
        rating: params.rating,
      }),
    });
    return parseJson(res, "Không thể cập nhật lịch ôn FSRS.");
  },

  async setTargetExamDate(params: {
    subject: SubjectId;
    targetExamDate: string | null;
  }): Promise<{
    targetExamDates: Partial<Record<SubjectId, string | null>>;
    overview: StudentLearningOverviewPayload;
    storageMode: LearningStorageMode;
  }> {
    const res = await authenticatedFetch("/api/learning/fsrs", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "set_target_date",
        subject: params.subject,
        targetExamDate: params.targetExamDate,
      }),
    });
    return parseJson(res, "Không thể lưu ngày thi mục tiêu.");
  },

  async getComprehensiveAttempt(attemptId: string): Promise<{
    attempt: StoredComprehensiveAttempt;
    storageMode: LearningStorageMode;
  }> {
    const res = await authenticatedFetch(
      `/api/learning/comprehensive?attemptId=${encodeURIComponent(attemptId)}`,
      { cache: "no-store" }
    );
    return parseJson(res, "Không thể tải bài kiểm tra tổng.");
  },

  async startComprehensiveTest(params: {
    subject: SubjectId;
    forceNew?: boolean;
    questionCount?: number;
  }): Promise<{
    attempt: StoredComprehensiveAttempt;
    resumed: boolean;
    readiness?: ComprehensiveReadiness | null;
    storageMode: LearningStorageMode;
  }> {
    const res = await authenticatedFetch("/api/learning/comprehensive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "start",
        subject: params.subject,
        forceNew: params.forceNew === true,
        questionCount: params.questionCount,
      }),
    });
    return parseJson(res, "Không thể khởi tạo bài kiểm tra tổng.");
  },

  async submitComprehensiveTest(params: {
    attemptId: string;
    answers: Record<string, string | Record<string, string | null> | null>;
  }): Promise<{
    attempt: StoredComprehensiveAttempt;
    overview: StudentLearningOverviewPayload;
    storageMode: LearningStorageMode;
  }> {
    const res = await authenticatedFetch("/api/learning/comprehensive", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "submit",
        attemptId: params.attemptId,
        answers: params.answers,
      }),
    });
    return parseJson(res, "Không thể nộp và chấm bài kiểm tra tổng.");
  },
};
