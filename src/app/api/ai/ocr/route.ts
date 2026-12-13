import { requireSession } from "@/lib/supabase/server";
import { ESSAY_STORAGE_BUCKET } from "@/lib/services/essay-storage";
import { callGroqChatJson, isGroqConfigured } from "@/lib/services/groq-fallback";
import { decodeFastApiOcr, ocrSubject, ownedEssayObjectKey, type FastApiOcrEnvelope } from "@/lib/services/handwriting-ocr";
import { NextResponse } from "next/server";

export const maxDuration = 60;

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-2.5-flash";

interface OcrRequestBody {
  imageBase64?: string;
  storagePath?: string;
  imageId?: string;
  subject?: string;
  questionNumber: number;
  questionText: string;
  topic?: string;
  rubricHint?: string | null;
  fileName?: string;
  pageIndex?: number;
  totalPages?: number;
}

function buildFallbackOcr(body: OcrRequestBody) {
  const qLower = `${body.questionText} ${body.topic ?? ""}`.toLowerCase();
  const pageTag =
    typeof body.pageIndex === "number" && body.pageIndex > 1
      ? ` (tiếp theo — ảnh ${body.pageIndex})`
      : "";

  if (qLower.includes("x + 1") || qLower.includes("căn thức") || body.questionNumber === 11) {
    return {
      provider: "methus_ocr_sim",
      ocrText:
        `Đặt u = √(x + 1) ⇒ u² = x + 1 ⇒ x = u² - 1, dx = 2u du.${pageTag}\nĐổi cận: x = 0 ⇒ u = 1 ; x = 3 ⇒ u = 2.\nI = ∫₁² ((u² - 1)/u) · 2u du = 2 [u³/3 - u]₁² = 8/3.`,
      confidence: 98,
      needsReview: false,
      warning: null,
      highlightSnippet: null,
      qualityNote: "Ảnh rõ nét · Độ tin cậy OCR 98%",
    };
  }

  if (qLower.includes("suy rộng") || qLower.includes("1/x^2") || qLower.includes("1 / x²") || body.questionNumber === 12) {
    return {
      provider: "methus_ocr_sim",
      ocrText:
        `J = ∫₁^∞ x⁻² dx = [ +1/x ]₁^∞ (OCR nghi ngờ dấu trừ ở -1/x)${pageTag}\nKết quả nhận diện: 1 - 1/b → 1 (Hội tụ).`,
      confidence: 83,
      needsReview: true,
      warning:
        "Có ký hiệu viết tay chưa rõ nét. Vui lòng sửa lại ký hiệu bị nhận sai trước khi nộp bài.",
      highlightSnippet: "+1/x",
      qualityNote: "Có ký hiệu viết tay chưa rõ nét",
    };
  }

  if (qLower.includes("ln(x)") || qLower.includes("từng phần") || body.questionNumber === 13) {
    return {
      provider: "methus_ocr_sim",
      ocrText:
        `Đặt u = ln(x) ⇒ du = (1/x) dx ; dv = x dx ⇒ v = x²/2.${pageTag}\nK = [x²/2 · ln(x)]₁^e - ∫₁^e (x/2) dx = e²/2 - (e² - 1)/4 = (e² + 1)/4.`,
      confidence: 96,
      needsReview: false,
      warning: null,
      highlightSnippet: null,
      qualityNote: "Ảnh rõ nét · Độ tin cậy OCR 96%",
    };
  }

  const baseFromRubric = body.rubricHint
    ? `${body.rubricHint}${pageTag}`
    : `Bài làm viết tay Câu ${body.questionNumber}${pageTag}:\nBiến đổi biểu thức theo yêu cầu đề bài và rút gọn kết quả cuối cùng.`;

  return {
    provider: "methus_ocr_sim",
    ocrText: baseFromRubric,
    confidence: 94,
    needsReview: false,
    warning: null,
    highlightSnippet: null,
    qualityNote: "Ảnh rõ nét · Độ tin cậy OCR 94%",
  };
}

export async function POST(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;
  try {
    const body = (await request.json()) as OcrRequestBody;
    if (!body || typeof body.questionText !== "string" || !body.questionText.trim() ||
        !Number.isSafeInteger(body.questionNumber) || body.questionNumber < 1) {
      return NextResponse.json({ error: "Thiếu mã câu hoặc nội dung đề bài." }, { status: 400 });
    }

    const objectKey = ownedEssayObjectKey(body.storagePath, session.user.id);
    if (body.storagePath && !objectKey) {
      return NextResponse.json({ error: "Không thể đọc ảnh ở vị trí này." }, { status: 403 });
    }
    const serviceUrl = process.env.AI_SERVICE_URL?.trim();
    const serviceKey = process.env.AI_SERVICE_KEY?.trim();
    if (objectKey && serviceUrl && serviceKey) {
      try {
        const { data } = await session.client.storage.from(ESSAY_STORAGE_BUCKET).createSignedUrl(objectKey, 600);
        if (data?.signedUrl) {
          const response = await fetch(`${serviceUrl.replace(/\/+$/, "")}/v1/ocr/parse`, {
            method: "POST",
            headers: { "Content-Type": "application/json", "X-AI-Service-Key": serviceKey },
            signal: AbortSignal.timeout(18000),
            body: JSON.stringify({
              submission_id: typeof body.imageId === "string" ? body.imageId.slice(0, 64) : crypto.randomUUID(),
              question_id: `question-${body.questionNumber}`,
              subject: ocrSubject(body.subject, typeof body.topic === "string" ? body.topic : "", body.questionText),
              problem_latex: body.questionText.slice(0, 4000),
              image_url: data.signedUrl,
            }),
          });
          const result = decodeFastApiOcr(await response.json() as FastApiOcrEnvelope);
          if (result) return NextResponse.json(result);
        }
      } catch {
        // A failed Storage or OCR service call can use the existing inline/manual path.
      }
    }

    if (typeof body.imageBase64 === "string" && body.imageBase64) {
      const match = /^data:([^;]+);base64,(.+)$/.exec(body.imageBase64);
      const mimeType = match?.[1] || "image/jpeg";
      const rawBase64 = match?.[2] || body.imageBase64;

      const prompt = `Bạn là hệ thống OCR toán học viết tay của Methus.
Hãy đọc ảnh bài làm tự luận viết tay cho câu hỏi: "${body.questionText}".
Trích xuất chính xác từng dòng lời giải bằng tiếng Việt kết hợp ký hiệu toán học/LaTeX dễ đọc.
Nếu có ký hiệu viết mờ hoặc dễ nhầm dấu (như dấu +/-, cận tích phân, số mũ), hãy đánh dấu needsReview = true và ghi rõ highlightSnippet (chuỗi ngắn nằm chính xác trong ocrText).

Trả về JSON:
{
  "ocrText": "nội dung bản đọc công thức",
  "confidence": 95,
  "needsReview": false,
  "warning": null,
  "highlightSnippet": null,
  "qualityNote": "Ảnh rõ nét · Độ tin cậy OCR 95%"
}`;

      type OcrParsed = {
        ocrText?: string;
        confidence?: number;
        needsReview?: boolean;
        warning?: string | null;
        highlightSnippet?: string | null;
        qualityNote?: string;
      };

      const formatOcrResponse = (
        parsed: OcrParsed,
        provider: "gemini_vision" | "groq_vision"
      ) => {
        if (!parsed.ocrText) return null;
        const conf =
          typeof parsed.confidence === "number"
            ? Math.round(Math.max(40, Math.min(100, parsed.confidence)))
            : 92;
        return NextResponse.json({
          provider,
          ocrText: parsed.ocrText,
          confidence: conf,
          needsReview: Boolean(parsed.needsReview || conf < 88),
          warning: parsed.warning ?? null,
          highlightSnippet: parsed.highlightSnippet ?? null,
          qualityNote: parsed.qualityNote || `Độ tin cậy OCR ${conf}%`,
        });
      };

      if (GEMINI_API_KEY) {
        try {
          const res = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`,
            {
              method: "POST",
              signal: AbortSignal.timeout(18000),
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                contents: [
                  {
                    parts: [
                      { text: prompt },
                      { inline_data: { mime_type: mimeType, data: rawBase64 } },
                    ],
                  },
                ],
                generationConfig: {
                  temperature: 0.1,
                  responseMimeType: "application/json",
                },
              }),
            }
          );

          if (res.ok) {
            const data = (await res.json()) as {
              candidates?: Array<{
                content?: { parts?: Array<{ text?: string }> };
              }>;
            };
            const text = data.candidates?.[0]?.content?.parts?.[0]?.text;
            if (text) {
              const out = formatOcrResponse(
                JSON.parse(text) as OcrParsed,
                "gemini_vision"
              );
              if (out) return out;
            }
          }
        } catch {
          // Fall through to Groq Vision fallback below
        }
      }

      if (isGroqConfigured()) {
        const groqParsed = await callGroqChatJson<OcrParsed>({
          systemPrompt:
            "Bạn là hệ thống OCR toán học viết tay của Methus. Chỉ trả về JSON hợp lệ đúng cấu trúc yêu cầu.",
          userPrompt: prompt,
          imageBase64: rawBase64,
          mimeType,
          temperature: 0.1,
        });
        if (groqParsed) {
          const out = formatOcrResponse(groqParsed, "groq_vision");
          if (out) return out;
        }
      }
    }

    if (process.env.METHUS_DEMO_AI === "true") {
      return NextResponse.json({ ...buildFallbackOcr(body), needsReview: true, qualityNote: "Kết quả OCR mô phỏng" });
    }
    return NextResponse.json({ error: "OCR chưa có kết quả. Hãy nhập hoặc sửa bản gõ trước khi nộp." }, { status: 503 });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Không thể đọc OCR ảnh bài làm.",
      },
      { status: 500 }
    );
  }
}
