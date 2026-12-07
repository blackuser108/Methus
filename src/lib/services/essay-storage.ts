import { getSupabaseClient } from "../supabase/client";

export const ESSAY_STORAGE_BUCKET =
  process.env.NEXT_PUBLIC_ESSAY_STORAGE_BUCKET || "essay-submissions";

const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB raw limit
const ALLOWED_MIME_TYPES = new Set([
  "image/jpeg",
  "image/jpg",
  "image/png",
  "image/webp",
  "image/heic",
]);

export interface EssayUploadResult {
  imageUrl: string;
  storagePath: string | null;
  storageProvider: "supabase" | "inline_fallback";
  fileName: string;
  fileSizeBytes: number;
  previewBase64: string;
  bucketWarning?: string;
}

function sanitizeFileName(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]/g, "_")
    .replace(/_+/g, "_")
    .slice(0, 80);
}

/**
 * Nén và chuẩn hoá kích thước ảnh chụp điện thoại (tối đa 1600px, JPEG 0.84)
 * để vừa rõ nét cho AI OCR công thức toán, vừa tiết kiệm băng thông Cloud Storage.
 */
async function compressImageFile(
  file: File
): Promise<{ blob: Blob; dataUrl: string }> {
  const originalDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Không thể đọc tệp ảnh từ thiết bị."));
    reader.readAsDataURL(file);
  });

  if (typeof window === "undefined") {
    return { blob: file, dataUrl: originalDataUrl };
  }

  return new Promise((resolve) => {
    const img = new window.Image();
    img.onload = () => {
      const maxDim = 1500;
      let width = img.width;
      let height = img.height;
      if (width > maxDim || height > maxDim) {
        if (width >= height) {
          height = Math.round((height * maxDim) / width);
          width = maxDim;
        } else {
          width = Math.round((width * maxDim) / height);
          height = maxDim;
        }
      }

      const canvas = document.createElement("canvas");
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext("2d");
      if (!ctx) {
        resolve({ blob: file, dataUrl: originalDataUrl });
        return;
      }

      ctx.fillStyle = "#FFFFFF";
      ctx.fillRect(0, 0, width, height);
      ctx.drawImage(img, 0, 0, width, height);

      const dataUrl = canvas.toDataURL("image/jpeg", 0.84);
      canvas.toBlob(
        (blob) => {
          resolve({
            blob: blob ?? file,
            dataUrl,
          });
        },
        "image/jpeg",
        0.84
      );
    };
    img.onerror = () => resolve({ blob: file, dataUrl: originalDataUrl });
    img.src = originalDataUrl;
  });
}

/**
 * Tạo ảnh nháp viết tay dạng PNG từ nội dung công thức (hỗ trợ demo nhanh tại Hackathon
 * khi không có sẵn ảnh chụp bài làm trên máy).
 */
export async function generateDemoHandwrittenFile(params: {
  questionNumber: number;
  lines: string[];
}): Promise<File> {
  const canvas = document.createElement("canvas");
  canvas.width = 960;
  canvas.height = 460;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Trình duyệt không hỗ trợ tạo ảnh canvas.");
  }

  // Nền giấy kẻ ngang nhẹ
  ctx.fillStyle = "#FCFCFA";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.strokeStyle = "#E5ECE8";
  ctx.lineWidth = 1;
  for (let y = 76; y < canvas.height - 24; y += 52) {
    ctx.beginPath();
    ctx.moveTo(32, y);
    ctx.lineTo(canvas.width - 32, y);
    ctx.stroke();
  }

  // Lề đỏ vở viết
  ctx.strokeStyle = "#F5C6C6";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(74, 0);
  ctx.lineTo(74, canvas.height);
  ctx.stroke();

  // Tiêu đề câu
  ctx.fillStyle = "#1B3B2E";
  ctx.font = "italic 700 26px Georgia, serif";
  ctx.fillText(`Bai lam tu luan - Cau ${params.questionNumber}:`, 92, 62);

  // Các dòng chữ viết tay mực xanh đậm
  ctx.fillStyle = "#1E3A5F";
  ctx.font = "italic 25px 'Comic Sans MS', 'Segoe Print', Georgia, serif";
  params.lines.forEach((line, idx) => {
    ctx.fillText(line, 92, 120 + idx * 52);
  });

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error("Không thể xuất ảnh mẫu."))),
      "image/jpeg",
      0.88
    );
  });

  return new File([blob], `bai_lam_cau_${params.questionNumber}.jpg`, {
    type: "image/jpeg",
  });
}

export const essayStorageService = {
  validateImageFile(file: File): string | null {
    if (file.size === 0) {
      return "Tệp ảnh rỗng. Vui lòng chụp hoặc chọn lại ảnh khác.";
    }
    if (file.size > MAX_FILE_SIZE_BYTES) {
      return "Ảnh vượt quá 10 MB. Vui lòng chọn ảnh có dung lượng nhỏ hơn.";
    }
    if (file.type && !ALLOWED_MIME_TYPES.has(file.type.toLowerCase())) {
      return "Chỉ hỗ trợ ảnh JPG, PNG hoặc WebP.";
    }
    return null;
  },

  /**
   * Tải ảnh bài làm tự luận lên Supabase Storage (bucket `essay-submissions`).
   * Nếu bucket chưa được khởi tạo trên Supabase Dashboard, tự động chuyển sang
   * lưu ảnh nén inline kèm cảnh báo cấu hình để luồng demo không bao giờ bị chặn.
   */
  async uploadEssayImage(params: {
    file: File;
    assignmentId: string;
    studentId: string;
    questionNumber: number;
    scope?: "essay" | "viva";
    pageIndex?: number;
  }): Promise<EssayUploadResult> {
    const validationError = this.validateImageFile(params.file);
    if (validationError) {
      throw new Error(validationError);
    }

    const { blob, dataUrl } = await compressImageFile(params.file);
    const safeName =
      sanitizeFileName(params.file.name) ||
      `bai_lam_cau_${params.questionNumber}.jpg`;
    const scopePrefix = params.scope === "viva" ? "viva" : "essay";
    const pagePart =
      typeof params.pageIndex === "number" ? `_p${params.pageIndex + 1}` : "";
    const uniqueSuffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const storagePath = `${params.assignmentId}/${params.studentId}/${scopePrefix}_q${params.questionNumber}${pagePart}_${uniqueSuffix}_${safeName}`;

    try {
      const supabase = getSupabaseClient();
      const { error: uploadError } = await supabase.storage
        .from(ESSAY_STORAGE_BUCKET)
        .upload(storagePath, blob, {
          contentType: "image/jpeg",
          cacheControl: "3600",
          upsert: true,
        });

      if (!uploadError) {
        const { data: pubData } = supabase.storage
          .from(ESSAY_STORAGE_BUCKET)
          .getPublicUrl(storagePath);

        if (pubData?.publicUrl) {
          return {
            imageUrl: pubData.publicUrl,
            storagePath,
            storageProvider: "supabase",
            fileName: params.file.name || safeName,
            fileSizeBytes: blob.size,
            previewBase64: dataUrl,
          };
        }
      }

      // Bucket chưa tồn tại hoặc chưa bật Storage RLS -> fallback mượt cho demo
      const reason =
        uploadError?.message ?? "Bucket Supabase Storage chưa được cấu hình.";
      return {
        imageUrl: dataUrl,
        storagePath: null,
        storageProvider: "inline_fallback",
        fileName: params.file.name || safeName,
        fileSizeBytes: blob.size,
        previewBase64: dataUrl,
        bucketWarning: `Đang lưu ảnh dự phòng inline do Supabase Storage (${ESSAY_STORAGE_BUCKET}): ${reason}`,
      };
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      return {
        imageUrl: dataUrl,
        storagePath: null,
        storageProvider: "inline_fallback",
        fileName: params.file.name || safeName,
        fileSizeBytes: blob.size,
        previewBase64: dataUrl,
        bucketWarning: `Đang lưu ảnh dự phòng inline: ${reason}`,
      };
    }
  },

  async deleteEssayImage(storagePath?: string | null): Promise<void> {
    if (!storagePath || !storagePath.trim()) return;
    try {
      const supabase = getSupabaseClient();
      await supabase.storage.from(ESSAY_STORAGE_BUCKET).remove([storagePath]);
    } catch {
      // Best-effort cleanup; ignore if bucket/policy not yet configured
    }
  },
};

export function formatFileSize(bytes?: number | null): string {
  if (!bytes || bytes <= 0) return "0 KB";
  if (bytes >= 1024 * 1024) {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  }
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
