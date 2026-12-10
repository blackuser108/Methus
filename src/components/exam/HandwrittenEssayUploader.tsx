"use client";

import { authenticatedFetch } from "@/lib/services/ai-fetch";
import React, { useRef } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cloud,
  Edit3,
  Eye,
  ImagePlus,
  Loader2,
  Plus,
  RefreshCw,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import {
  type EssaySubmissionItem,
  type EssayUploadedImage,
  getEssayItemImages,
} from "@/lib/models/exam";
import {
  essayStorageService,
  formatFileSize,
} from "@/lib/services/essay-storage";
import { extractErrorMessage } from "@/lib/utils/format";

export function createInitialEssayItem(
  questionNumber: number
): EssaySubmissionItem {
  return {
    questionNumber,
    images: [],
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
  };
}

/**
 * Tải một hoặc nhiều ảnh cho cùng 1 câu tự luận lên Supabase Storage và chạy AI OCR,
 * nối tiếp vào danh sách ảnh hiện có của câu hỏi.
 */
export async function uploadMultipleImagesAndRunOcr(params: {
  files: File[];
  assignmentId: string;
  studentId: string;
  questionNumber: number;
  displayNumber: number;
  questionText: string;
  topic?: string;
  rubricHint?: string | null;
  subStatements?: Array<{ label: string; text: string }>;
  scope: "essay" | "viva";
  currentItem: EssaySubmissionItem;
  onUpdate: (updater: (prev: EssaySubmissionItem) => EssaySubmissionItem) => void;
  onSetEditing: (editing: boolean) => void;
  onStorageNotice?: (msg: string) => void;
  onSuccessToast?: (msg: string) => void;
  onErrorToast?: (msg: string) => void;
}) {
  const {
    files,
    assignmentId,
    studentId,
    questionNumber,
    displayNumber,
    questionText,
    topic,
    rubricHint,
    subStatements,
    scope,
    currentItem,
    onUpdate,
    onSetEditing,
    onStorageNotice,
    onSuccessToast,
    onErrorToast,
  } = params;

  if (files.length === 0) return;

  const existingImages = getEssayItemImages(currentItem);
  const previousNeedsReview = existingImages.length > 0 && currentItem.ocrStatus !== "confirmed";
  onUpdate((prev) => ({
    ...prev,
    uploadStatus: "uploading",
    uploadError: null,
    ocrStatus: existingImages.length > 0 ? prev.ocrStatus : "waiting",
  }));

  const newlyUploaded: Array<{
    img: EssayUploadedImage;
    previewBase64: string;
  }> = [];

  try {
    for (let i = 0; i < files.length; i++) {
      const file = files[i];
      const pageIdx = existingImages.length + i;
      const uploaded = await essayStorageService.uploadEssayImage({
        file,
        assignmentId,
        studentId,
        questionNumber,
        scope,
        pageIndex: pageIdx,
      });

      if (uploaded.bucketWarning && onStorageNotice) {
        onStorageNotice(uploaded.bucketWarning);
      }

      newlyUploaded.push({
        img: {
          id: `${scope}-q${questionNumber}-${Date.now()}-${i}-${Math.random().toString(36).slice(2, 6)}`,
          imageUrl: uploaded.imageUrl,
          storagePath: uploaded.storagePath,
          storageProvider: uploaded.storageProvider,
          fileName: uploaded.fileName,
          fileSizeBytes: uploaded.fileSizeBytes,
          uploadedAt: new Date().toISOString(),
        },
        previewBase64: uploaded.previewBase64,
      });
    }

    onUpdate((prev) => {
      const mergedImages = [
        ...getEssayItemImages(prev),
        ...newlyUploaded.map((x) => x.img),
      ];
      const first = mergedImages[0];
      return {
        ...prev,
        images: mergedImages,
        imageUrl: first?.imageUrl ?? null,
        storagePath: first?.storagePath ?? null,
        storageProvider: first?.storageProvider ?? null,
        fileName: first?.fileName ?? null,
        fileSizeBytes: first?.fileSizeBytes ?? null,
        uploadStatus: "uploaded",
        uploadError: null,
        ocrStatus: "processing",
      };
    });

    const questionContext =
      subStatements && subStatements.length > 0
        ? `${questionText}\nCác ý cần giải tự luận:\n${subStatements.map((s) => `${s.label}. ${s.text}`).join("\n")}`
        : questionText;

    const ocrChunks: Array<{
      pageNum: number;
      imgId: string;
      ocrText: string;
      confidence: number;
      needsReview: boolean;
      warning: string | null;
      highlightSnippet: string | null;
    }> = [];

    for (let i = 0; i < newlyUploaded.length; i++) {
      const entry = newlyUploaded[i];
      const pageNum = existingImages.length + i + 1;
      try {
        const ocrRes = await authenticatedFetch("/api/ai/ocr", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            imageBase64: entry.previewBase64,
            storagePath: entry.img.storagePath,
            imageId: entry.img.id,
            questionNumber,
            questionText: questionContext,
            topic: topic ?? "",
            rubricHint: rubricHint ?? null,
            fileName: entry.img.fileName ?? undefined,
            pageIndex: pageNum,
            totalPages: existingImages.length + newlyUploaded.length,
          }),
        });
        const ocrData = (await ocrRes.json()) as {
          error?: string;
          ocrText?: string;
          confidence?: number;
          needsReview?: boolean;
          warning?: string | null;
          highlightSnippet?: string | null;
        };
        const ocrText = (ocrData.ocrText ?? "").trim();
        ocrChunks.push({
          pageNum, imgId: entry.img.id, ocrText,
          confidence: ocrData.confidence ?? 0,
          needsReview: !ocrRes.ok || !ocrText || Boolean(ocrData.needsReview),
          warning: ocrData.warning ?? ocrData.error ?? null,
          highlightSnippet: ocrData.highlightSnippet ?? null,
        });
      } catch {
        ocrChunks.push({ pageNum, imgId: entry.img.id, ocrText: "", confidence: 0, needsReview: true,
          warning: `Chưa đọc được trang ${pageNum}. Hãy kiểm tra ảnh hoặc nhập bản gõ thủ công.`,
          highlightSnippet: null });
      }
    }

    const anyNeedsReview = previousNeedsReview || ocrChunks.some((c) => c.needsReview);
    const firstWarning =
      (previousNeedsReview ? currentItem.ocrWarning : null) ?? ocrChunks.find((c) => c.warning)?.warning ?? null;
    const firstHighlight =
      (previousNeedsReview ? currentItem.ocrHighlightSnippet : null) ??
        ocrChunks.find((c) => c.highlightSnippet)?.highlightSnippet ?? null;
    const avgConfidence = Math.round(
      ocrChunks.reduce((sum, c) => sum + c.confidence, 0) /
        Math.max(1, ocrChunks.length)
    );

    const chunkMap = new Map(ocrChunks.map((c) => [c.imgId, c]));

    onUpdate((prev) => {
      const prevImgs = getEssayItemImages(prev).map((img) => {
        const hit = chunkMap.get(img.id);
        return hit
          ? { ...img, ocrText: hit.ocrText, ocrConfidence: hit.confidence }
          : img;
      });
      const totalImgs = prevImgs.length;
      const prevText = (prev.ocrText ?? "").trim();

      const newTextBlock = ocrChunks
        .filter((c) => c.ocrText)
        .map((c) =>
          totalImgs > 1 ? `[Trang ${c.pageNum}]\n${c.ocrText}` : c.ocrText
        )
        .join("\n\n");

      let combinedOcr = newTextBlock;
      if (prevText.length > 0 && newTextBlock.length > 0) {
        const labeledPrev =
          existingImages.length === 1 && !prevText.startsWith("[Trang 1]")
            ? `[Trang 1]\n${prevText}`
            : prevText;
        combinedOcr = `${labeledPrev}\n\n${newTextBlock}`;
      } else if (prevText.length > 0) {
        combinedOcr = prevText;
      }

      const first = prevImgs[0];
      return {
        ...prev,
        images: prevImgs,
        imageUrl: first?.imageUrl ?? null,
        storagePath: first?.storagePath ?? null,
        storageProvider: first?.storageProvider ?? null,
        fileName: first?.fileName ?? null,
        fileSizeBytes: first?.fileSizeBytes ?? null,
        ocrText: combinedOcr,
        ocrConfidence: avgConfidence,
        ocrStatus: anyNeedsReview ? "needs_review" : "confirmed",
        ocrWarning: firstWarning,
        ocrHighlightSnippet: firstHighlight,
        studentEditedOcr: prev.studentEditedOcr ?? false,
        confirmedAt: anyNeedsReview ? null : new Date().toISOString(),
      };
    });

    onSetEditing(anyNeedsReview);

    if (anyNeedsReview) {
      onErrorToast?.(
        `Câu ${displayNumber}: AI OCR nghi ngờ ký hiệu chưa rõ nét — vui lòng kiểm tra và xác nhận bản đọc.`
      );
    } else {
      onSuccessToast?.(
        newlyUploaded.length > 1
          ? `Đã tải ${newlyUploaded.length} ảnh & nhận diện OCR Câu ${displayNumber} (độ tin cậy ${avgConfidence}%).`
          : `Đã tải ảnh & nhận diện OCR Câu ${displayNumber} (độ tin cậy ${avgConfidence}%).`
      );
    }
  } catch (error) {
    const msg = extractErrorMessage(error);
    onUpdate((prev) => {
      const stillHasImages = getEssayItemImages(prev).length > 0;
      return {
        ...prev,
        uploadStatus: stillHasImages ? "uploaded" : "error",
        uploadError: msg,
        ocrStatus: stillHasImages ? prev.ocrStatus : "waiting",
      };
    });
    onErrorToast?.(`Lỗi tải ảnh Câu ${displayNumber}: ${msg}`);
  }
}

interface HandwrittenEssayUploaderProps {
  displayNumber: number;
  item: EssaySubmissionItem;
  isEditing: boolean;
  disabled?: boolean;
  onFilesSelected: (files: File[]) => void;
  onRemoveImage: (imageId: string) => void;
  onOcrTextChange: (nextText: string) => void;
  onConfirmOcr: () => void;
  onStartEditOcr: () => void;
  onPreviewImage: (preview: { url: string; title: string }) => void;
}

export function HandwrittenEssayUploader({
  displayNumber,
  item,
  isEditing,
  disabled = false,
  onFilesSelected,
  onRemoveImage,
  onOcrTextChange,
  onConfirmOcr,
  onStartEditOcr,
  onPreviewImage,
}: HandwrittenEssayUploaderProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const images = getEssayItemImages(item);
  const isUploading = item.uploadStatus === "uploading";
  const isUploadError = item.uploadStatus === "error" && images.length === 0;
  const isWarning = images.length > 0 && item.ocrStatus === "needs_review";

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const list = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = "";
    if (list.length > 0) {
      onFilesSelected(list);
    }
  };

  return (
    <>
      <input
        ref={inputRef}
        type="file"
        multiple
        accept="image/jpeg,image/png,image/webp"
        disabled={disabled || isUploading}
        onChange={handleInputChange}
        className="hidden"
      />

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* Column 1: Multi-Image Handwritten Upload */}
        <div className="flex flex-col">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-extrabold tracking-wider uppercase">
            <span className="text-[#55585C]">
              1. TẢI ẢNH BÀI LÀM VIẾT TAY (NHIỀU ẢNH)
            </span>
            <span
              className={
                images.length > 0 && !isUploading
                  ? "rounded-full bg-[#EEFBE8] px-2.5 py-0.5 text-[#2F6A19]"
                  : isUploadError
                    ? "rounded-full bg-[#FFD6F5] px-2.5 py-0.5 text-[#9D174D]"
                    : isUploading
                      ? "rounded-full bg-[#EEF9FE] px-2.5 py-0.5 text-[#2457D6]"
                      : "rounded-full bg-[#F8F9F4] px-2.5 py-0.5 text-[#55585C]"
              }
            >
              {isUploading
                ? "ĐANG TẢI LÊN CLOUD..."
                : images.length > 0
                  ? `ĐÃ TẢI ${images.length} ẢNH`
                  : isUploadError
                    ? "UPLOAD THẤT BẠI"
                    : "CHƯA TẢI ẢNH"}
            </span>
          </div>

          {images.length > 0 ? (
            <div className="flex flex-1 flex-col justify-between gap-3 rounded-[18px] border border-[#E9EAE5] bg-[#F8F9F4] p-3.5">
              <div className="space-y-2.5">
                {images.map((img, idx) => (
                  <div
                    key={img.id}
                    className="flex items-center justify-between gap-2.5 rounded-[14px] border border-[#E9EAE5] bg-white p-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-2.5">
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewImage({
                            url: img.imageUrl,
                            title: `Ảnh ${idx + 1} · Câu ${displayNumber} — ${img.fileName ?? ""}`,
                          })
                        }
                        className="group relative h-12 w-14 shrink-0 overflow-hidden rounded-[10px] border border-[#E9EAE5] bg-[#F8F9F4]"
                        title="Bấm để phóng to ảnh"
                      >
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={img.imageUrl}
                          alt={`Bài làm Câu ${displayNumber} - Trang ${idx + 1}`}
                          className="h-full w-full object-cover transition group-hover:scale-105"
                        />
                        <span className="absolute inset-0 flex items-center justify-center bg-[#161514]/0 text-white opacity-0 transition group-hover:bg-[#161514]/40 group-hover:opacity-100">
                          <Eye className="h-3.5 w-3.5" />
                        </span>
                      </button>

                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-[#161514]">
                          <span className="mr-1.5 rounded-full bg-[#F2FFC4] px-2 py-0.5 text-[10px] font-extrabold text-[#161514]">
                            Ảnh {idx + 1}
                          </span>
                          {img.fileName ||
                            `bai_lam_cau_${displayNumber}_trang_${idx + 1}.jpg`}
                        </p>
                        <p
                          className={`mt-0.5 text-[11px] ${
                            isWarning
                              ? "font-semibold text-[#B45309]"
                              : "text-[#55585C]"
                          }`}
                        >
                          {formatFileSize(img.fileSizeBytes)} ·{" "}
                          {img.ocrConfidence != null
                            ? `OCR ${img.ocrConfidence}%`
                            : isWarning
                              ? "Cần kiểm tra bản đọc"
                              : `Độ tin cậy OCR ${item.ocrConfidence ?? 95}%`}
                        </p>
                        <span className="mt-0.5 inline-flex items-center gap-1 text-[10.5px] font-semibold text-[#4D6300]">
                          <Cloud className="h-3 w-3" />
                          {img.storageProvider === "supabase"
                            ? "Supabase Cloud"
                            : "Bộ nhớ dự phòng"}
                        </span>
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={disabled || isUploading}
                      onClick={() => onRemoveImage(img.id)}
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-[#E9EAE5] text-[#55585C] transition hover:border-[#F9A8D4] hover:bg-[#FFF1FA] hover:text-[#BE185D] disabled:opacity-50"
                      title="Xóa ảnh này"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ))}
              </div>

              {isUploading && (
                <div className="flex items-center justify-center gap-2 rounded-full bg-[#EEF9FE] py-2 text-xs font-bold text-[#2457D6]">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Đang tải thêm ảnh lên Cloud Storage...
                </div>
              )}

              {item.uploadError && (
                <p className="text-[11px] font-semibold text-[#BE185D]">
                  Lỗi: {item.uploadError}
                </p>
              )}

              <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#E9EAE5] pt-2.5">
                <span className="text-[11px] text-[#55585C]">
                  Có thể tải thêm nhiều trang cho cùng 1 câu hỏi
                </span>
                <button
                  type="button"
                  disabled={disabled || isUploading}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full border border-[#161514] bg-white px-3.5 py-1.5 text-xs font-bold text-[#161514] transition hover:bg-[#F2FFC4] disabled:opacity-50"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Thêm ảnh
                </button>
              </div>
            </div>
          ) : isUploading ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[18px] border border-dashed border-[#35C8F4] bg-[#EEF9FE] p-6 text-center">
              <Loader2 className="h-6 w-6 animate-spin text-[#2457D6]" />
              <p className="text-xs font-bold text-[#2457D6]">
                Đang nén ảnh &amp; tải lên Cloud Storage...
              </p>
            </div>
          ) : isUploadError ? (
            <div className="flex flex-1 flex-col justify-between gap-3 rounded-[18px] border border-dashed border-[#FF6BDD] bg-[#FFF1FA] p-4">
              <div className="flex items-start gap-2.5 text-xs text-[#9D174D]">
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">Không thể tải ảnh lên</p>
                  <p className="mt-0.5">
                    {item.uploadError ||
                      "Kết nối bị gián đoạn hoặc định dạng không hợp lệ."}
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  disabled={disabled}
                  onClick={() => inputRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#161514] px-4 py-2 text-xs font-bold text-white hover:bg-[#3A3834]"
                >
                  <RefreshCw className="h-3.5 w-3.5" />
                  Thử tải lại ảnh
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-1 flex-col items-center justify-center gap-3 rounded-[18px] border-2 border-dashed border-[#D7DDD1] bg-[#F8F9F4] p-5 text-center transition hover:border-[#161514] hover:bg-[#F2FFC4]/40">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-[#EEF9FE] text-[#2457D6]">
                <ImagePlus className="h-5 w-5" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-[#161514]">
                  Chụp hoặc tải ảnh bài làm tự luận viết tay
                </p>
                <p className="mt-0.5 text-[11px] text-[#55585C]">
                  Hỗ trợ chọn <strong>nhiều ảnh cùng lúc</strong> (JPG, PNG,
                  WebP · tối đa 10 MB/ảnh)
                </p>
              </div>
              <button
                type="button"
                disabled={disabled}
                onClick={() => inputRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#161514] px-4 py-2 text-xs font-bold text-white transition hover:bg-[#3A3834] disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                Chọn ảnh bài làm
              </button>
            </div>
          )}
        </div>

        {/* Column 2: OCR / LaTeX Formula Preview & Confirm */}
        <div className="flex flex-col">
          <div className="mb-2 flex items-center justify-between gap-2 text-[11px] font-extrabold tracking-wider uppercase">
            <span className="text-[#55585C]">
              2. KHUNG BẢN ĐỌC CÔNG THỨC (OCR / LATEX)
            </span>
            <span
              className={`rounded-full px-2.5 py-0.5 ${
                item.ocrStatus === "confirmed"
                  ? "bg-[#CBF71F] text-[#161514]"
                  : item.ocrStatus === "needs_review"
                    ? "bg-[#FFD43B] text-[#161514]"
                    : item.ocrStatus === "processing"
                      ? "bg-[#EEF9FE] text-[#2457D6]"
                      : "bg-[#F8F9F4] text-[#55585C]"
              }`}
            >
              {item.ocrStatus === "confirmed"
                ? "ĐÃ XÁC NHẬN ✓"
                : item.ocrStatus === "needs_review"
                  ? "CẦN SỬA BẢN ĐỌC"
                  : item.ocrStatus === "processing"
                    ? "ĐANG ĐỌC OCR..."
                    : "ĐANG CHỜ ẢNH HỢP LỆ"}
            </span>
          </div>

          {item.ocrStatus === "waiting" ? (
            <div className="flex flex-1 items-center justify-center rounded-[18px] border border-dashed border-[#E9EAE5] bg-[#F8F9F4] p-5 text-center text-xs text-[#55585C]">
              Tải một hoặc nhiều ảnh bài làm ở cột bên trái để AI tự động trích
              xuất công thức toán sang bản đọc OCR/LaTeX.
            </div>
          ) : item.ocrStatus === "processing" ? (
            <div className="flex flex-1 flex-col items-center justify-center gap-2 rounded-[18px] border border-[#35C8F4]/50 bg-[#EEF9FE] p-5 text-center">
              <Loader2 className="h-5 w-5 animate-spin text-[#2457D6]" />
              <p className="text-xs font-bold text-[#2457D6]">
                AI Vision đang đọc chữ viết tay &amp; biểu thức toán học...
              </p>
            </div>
          ) : (
            <div
              className={`flex flex-1 flex-col justify-between rounded-[18px] border p-4 ${
                item.ocrStatus === "needs_review"
                  ? "border-[#FFD43B] bg-[#FFF6E0]"
                  : "border-[#E9EAE5] bg-[#F8F9F4]"
              }`}
            >
              {item.ocrHighlightSnippet &&
                item.ocrStatus === "needs_review" && (
                  <div className="mb-2.5 flex flex-wrap items-center gap-1.5 rounded-[12px] border border-[#FFD43B] bg-white px-3 py-2 text-xs text-[#92400E]">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-[#D97706]" />
                    <span>OCR nghi ngờ ký hiệu:</span>
                    <mark className="rounded-md bg-[#FFF04A] px-1.5 py-0.5 font-mono font-extrabold text-[#161514]">
                      {item.ocrHighlightSnippet}
                    </mark>
                  </div>
                )}

              {isEditing ? (
                <textarea
                  rows={4}
                  disabled={disabled}
                  value={item.ocrText}
                  onChange={(e) => onOcrTextChange(e.target.value)}
                  className="w-full rounded-[14px] border border-[#D7DDD1] bg-white p-3 font-mono text-xs leading-relaxed text-[#161514] outline-none focus:border-[#161514]"
                />
              ) : (
                <div className="rounded-[14px] border border-[#E9EAE5] bg-white p-3 font-mono text-xs leading-relaxed whitespace-pre-wrap text-[#161514]">
                  {item.ocrText}
                </div>
              )}

              <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                {item.ocrStatus === "needs_review" ? (
                  <p className="text-xs font-semibold text-[#92400E]">
                    Vui lòng sửa lại ký hiệu bị nhận sai trước khi nộp bài.
                  </p>
                ) : (
                  <span className="text-[11px] font-medium text-[#55585C]">
                    {item.studentEditedOcr
                      ? "Đã chỉnh sửa & xác nhận bởi sinh viên"
                      : "Khớp với ảnh bài viết tay gốc"}
                  </span>
                )}

                {isEditing || item.ocrStatus === "needs_review" ? (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={onConfirmOcr}
                    className="inline-flex items-center gap-1.5 rounded-full bg-[#161514] px-4 py-2 text-xs font-extrabold text-white transition hover:bg-[#3A3834] disabled:opacity-50"
                  >
                    <CheckCircle2 className="h-3.5 w-3.5 text-[#CBF71F]" />
                    Xác nhận bản đọc
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={disabled}
                    onClick={onStartEditOcr}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#E9EAE5] bg-white px-3.5 py-1.5 text-xs font-bold text-[#161514] transition hover:border-[#161514] hover:bg-[#F2FFC4] disabled:opacity-50"
                  >
                    <Edit3 className="h-3.5 w-3.5" />
                    Chỉnh sửa lại
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </>
  );
}
