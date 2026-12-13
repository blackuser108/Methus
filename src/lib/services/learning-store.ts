import type { SubjectId } from "@/lib/learning/subjects-catalog.mjs";
import type { FsrsCardState } from "@/lib/learning/fsrs-engine.mjs";
import type { PrivateComprehensiveKey } from "@/lib/learning/comprehensive-builder.mjs";
import type {
  FsrsReviewLog,
  LearningStorageMode,
  StoredComprehensiveAttempt,
  StudentLearningState,
} from "@/lib/learning/types";
import { getServiceClient } from "@/lib/supabase/server";

export type {
  FsrsReviewLog,
  LearningStorageMode,
  StoredComprehensiveAttempt,
  StudentLearningState,
};

const PRIVATE_BUCKET = "methus-learning-private";

// Process-level fallback only if neither SQL table nor Supabase service_role storage is available
const memoryStates = new Map<string, StudentLearningState>();
const memoryPrivateKeys = new Map<string, Record<string, PrivateComprehensiveKey>>();

let bucketReadyPromise: Promise<boolean> | null = null;

export function createEmptyLearningState(): StudentLearningState {
  return {
    version: 1,
    targetExamDates: {},
    fsrsCards: {},
    reviewLogs: [],
    comprehensiveAttempts: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeState(raw: unknown): StudentLearningState {
  if (!raw || typeof raw !== "object") return createEmptyLearningState();
  const obj = raw as Record<string, unknown>;
  return {
    version: 1,
    targetExamDates:
      obj.targetExamDates && typeof obj.targetExamDates === "object"
        ? (obj.targetExamDates as Partial<Record<SubjectId, string | null>>)
        : {},
    fsrsCards:
      obj.fsrsCards && typeof obj.fsrsCards === "object"
        ? (obj.fsrsCards as Record<string, FsrsCardState>)
        : {},
    reviewLogs: Array.isArray(obj.reviewLogs)
      ? (obj.reviewLogs as FsrsReviewLog[]).slice(-200)
      : [],
    comprehensiveAttempts: Array.isArray(obj.comprehensiveAttempts)
      ? (obj.comprehensiveAttempts as StoredComprehensiveAttempt[]).slice(-40)
      : [],
    updatedAt:
      typeof obj.updatedAt === "string" ? obj.updatedAt : new Date().toISOString(),
  };
}

function isMissingTableError(error: { code?: string; message?: string } | null | undefined): boolean {
  if (!error) return false;
  const text = `${error.code ?? ""} ${error.message ?? ""}`;
  return /PGRST205|PGRST204|42P01|42703|does not exist|schema cache/i.test(text);
}

async function ensurePrivateBucket(): Promise<boolean> {
  const service = getServiceClient();
  if (!service) return false;
  if (!bucketReadyPromise) {
    bucketReadyPromise = (async () => {
      try {
        const { data: existing, error: getErr } = await service.storage.getBucket(PRIVATE_BUCKET);
        if (!getErr && existing) return true;
        const { error: createErr } = await service.storage.createBucket(PRIVATE_BUCKET, {
          public: false,
          fileSizeLimit: 1024 * 1024,
          allowedMimeTypes: ["application/json"],
        });
        if (!createErr || /already exists/i.test(createErr.message ?? "")) {
          return true;
        }
        return false;
      } catch {
        return false;
      }
    })();
  }
  const ok = await bucketReadyPromise;
  if (!ok) bucketReadyPromise = null;
  return ok;
}

function isStorageNotFoundError(error: {
  message?: string | null;
  statusCode?: string | number | null;
  status?: number | null;
} | null): boolean {
  if (!error) return false;
  if (String(error.statusCode ?? "") === "404" || error.status === 404) return true;
  const msg = String(error.message ?? "").toLowerCase();
  return msg.includes("not found") || msg.includes("object not found") || msg.includes("no such");
}

/**
 * Load persisted B05 learning state strictly for the given authenticated studentId.
 * Automatically cascades: SQL table (if migrated) -> Private Supabase Storage -> Memory fallback.
 * Fails closed (throws) on transient SQL/Storage read errors so callers never overwrite saved state.
 */
export async function loadStudentLearningState(studentId: string): Promise<{
  state: StudentLearningState;
  storageMode: LearningStorageMode;
}> {
  const service = getServiceClient();
  if (!service) {
    return {
      state: normalizeState(memoryStates.get(studentId)),
      storageMode: "memory_fallback",
    };
  }

  // Tier 1: Optional SQL table
  const sqlRes = await service
    .from("methus_student_learning_state")
    .select("state")
    .eq("student_id", studentId)
    .maybeSingle();
  if (!sqlRes.error) {
    return {
      state: normalizeState(sqlRes.data?.state),
      storageMode: "sql",
    };
  }
  if (!isMissingTableError(sqlRes.error)) {
    throw new Error(`Không thể đọc dữ liệu học tập từ cơ sở dữ liệu (${sqlRes.error.code ?? "SQL_ERR"}).`);
  }

  // Tier 2: Private Supabase Storage bucket (when SQL migration has not been applied yet)
  const ready = await ensurePrivateBucket();
  if (ready) {
    const path = `state/${studentId}.json`;
    const { data, error } = await service.storage.from(PRIVATE_BUCKET).download(path);
    if (!error && data) {
      const text = await data.text();
      return {
        state: normalizeState(JSON.parse(text)),
        storageMode: "storage",
      };
    }
    if (error && !isStorageNotFoundError(error as { message?: string | null; statusCode?: string | number | null; status?: number | null })) {
      throw new Error("Không thể đọc dữ liệu học tập từ kho lưu trữ.");
    }
    // Missing file for new user is normal -> return clean empty state with "storage" mode
    return {
      state: createEmptyLearningState(),
      storageMode: "storage",
    };
  }

  return {
    state: normalizeState(memoryStates.get(studentId)),
    storageMode: "memory_fallback",
  };
}

/**
 * Persist B05 learning state strictly for the authenticated studentId.
 */
export async function saveStudentLearningState(
  studentId: string,
  state: StudentLearningState
): Promise<LearningStorageMode> {
  const stamped: StudentLearningState = {
    ...normalizeState(state),
    updatedAt: new Date().toISOString(),
  };

  const service = getServiceClient();
  if (!service) {
    memoryStates.set(studentId, stamped);
    return "memory_fallback";
  }

  // Tier 1: Optional SQL table
  try {
    const { error } = await service
      .from("methus_student_learning_state")
      .upsert(
        {
          student_id: studentId,
          state: stamped,
          updated_at: stamped.updatedAt,
        },
        { onConflict: "student_id" }
      );
    if (!error) return "sql";
    if (!isMissingTableError(error)) {
      throw new Error(`Không thể lưu dữ liệu học tập vào cơ sở dữ liệu (${error.code ?? "SQL_ERR"}).`);
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith("Không thể lưu")) {
      throw err;
    }
  }

  // Tier 2: Private Supabase Storage bucket
  try {
    const ready = await ensurePrivateBucket();
    if (ready) {
      const path = `state/${studentId}.json`;
      const body = new Blob([JSON.stringify(stamped)], { type: "application/json" });
      const { error } = await service.storage.from(PRIVATE_BUCKET).upload(path, body, {
        contentType: "application/json",
        upsert: true,
        cacheControl: "0",
      });
      if (!error) return "storage";
    }
  } catch {
    // Fall through cleanly to memory fallback only when Storage is unavailable
  }

  memoryStates.set(studentId, stamped);
  return "memory_fallback";
}

/**
 * Save server-only private answer keys for an active Comprehensive Test attempt.
 * NEVER readable by anon/authenticated clients.
 */
export async function saveComprehensivePrivateKeys(params: {
  studentId: string;
  attemptId: string;
  subject: SubjectId;
  keys: Record<string, PrivateComprehensiveKey>;
}): Promise<LearningStorageMode> {
  const memKey = `${params.studentId}:${params.attemptId}`;

  const service = getServiceClient();
  if (!service) {
    memoryPrivateKeys.set(memKey, params.keys);
    return "memory_fallback";
  }

  // Tier 1: Optional SQL table (service_role only, RLS enabled with zero client policies)
  try {
    const { error } = await service
      .from("methus_comprehensive_test_keys")
      .upsert(
        {
          attempt_id: params.attemptId,
          student_id: params.studentId,
          subject: params.subject,
          keys: params.keys,
        },
        { onConflict: "attempt_id" }
      );
    if (!error) return "sql";
  } catch {
    // Fall through cleanly
  }

  // Tier 2: Private Storage object
  try {
    const ready = await ensurePrivateBucket();
    if (ready) {
      const path = `private-keys/${params.studentId}/${params.attemptId}.json`;
      const payload = JSON.stringify({
        attemptId: params.attemptId,
        studentId: params.studentId,
        subject: params.subject,
        keys: params.keys,
      });
      const body = new Blob([payload], { type: "application/json" });
      const { error } = await service.storage.from(PRIVATE_BUCKET).upload(path, body, {
        contentType: "application/json",
        upsert: true,
        cacheControl: "0",
      });
      if (!error) return "storage";
    }
  } catch {
    // Fall through cleanly
  }

  memoryPrivateKeys.set(memKey, params.keys);
  return "memory_fallback";
}

/**
 * Load server-only private answer keys for grading a Comprehensive Test attempt.
 */
export async function loadComprehensivePrivateKeys(params: {
  studentId: string;
  attemptId: string;
}): Promise<Record<string, PrivateComprehensiveKey> | null> {
  const memKey = `${params.studentId}:${params.attemptId}`;
  const service = getServiceClient();

  if (service) {
    // Tier 1: Optional SQL table (service_role only)
    try {
      const { data, error } = await service
        .from("methus_comprehensive_test_keys")
        .select("keys")
        .eq("attempt_id", params.attemptId)
        .eq("student_id", params.studentId)
        .maybeSingle();
      if (!error && data?.keys && typeof data.keys === "object") {
        return data.keys as Record<string, PrivateComprehensiveKey>;
      }
    } catch {
      // Fall through cleanly
    }

    // Tier 2: Private Storage object
    try {
      const ready = await ensurePrivateBucket();
      if (ready) {
        const path = `private-keys/${params.studentId}/${params.attemptId}.json`;
        const { data, error } = await service.storage.from(PRIVATE_BUCKET).download(path);
        if (!error && data) {
          const parsed = JSON.parse(await data.text()) as {
            keys?: Record<string, PrivateComprehensiveKey>;
          };
          if (parsed?.keys && typeof parsed.keys === "object") {
            return parsed.keys;
          }
        }
      }
    } catch {
      // Fall through cleanly
    }
  }

  return memoryPrivateKeys.get(memKey) ?? null;
}
