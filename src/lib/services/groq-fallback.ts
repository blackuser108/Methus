export interface GroqChatJsonParams {
  systemPrompt: string;
  userPrompt: string;
  imageBase64?: string;
  mimeType?: string;
  temperature?: number;
  maxTokens?: number;
  timeoutMs?: number;
}

const GROQ_CHAT_URL = "https://api.groq.com/openai/v1/chat/completions";
const DEFAULT_GROQ_MODEL = "llama-3.3-70b-versatile";
const DEFAULT_GROQ_VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";

export function isGroqConfigured(): boolean {
  return Boolean(process.env.GROQ_API_KEY?.trim());
}

function stripJsonFences(raw: string): string {
  const trimmed = raw.trim();
  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  return fenced ? fenced[1].trim() : trimmed;
}

export async function callGroqChatJson<T = Record<string, unknown>>(
  params: GroqChatJsonParams
): Promise<T | null> {
  const apiKey = process.env.GROQ_API_KEY?.trim();
  if (!apiKey) return null;

  const hasImage = Boolean(params.imageBase64?.trim());
  const model = hasImage
    ? process.env.GROQ_VISION_MODEL?.trim() || DEFAULT_GROQ_VISION_MODEL
    : process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL;

  const userContent = hasImage
    ? [
        { type: "text", text: params.userPrompt },
        {
          type: "image_url",
          image_url: {
            url: params.imageBase64!.trim().startsWith("data:")
              ? params.imageBase64!.trim()
              : `data:${params.mimeType || "image/jpeg"};base64,${params.imageBase64!.trim()}`,
          },
        },
      ]
    : params.userPrompt;

  try {
    const res = await fetch(GROQ_CHAT_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      signal: AbortSignal.timeout(params.timeoutMs ?? 20_000),
      body: JSON.stringify({
        model,
        messages: [
          { role: "system", content: params.systemPrompt },
          { role: "user", content: userContent },
        ],
        temperature: params.temperature ?? 0.2,
        max_tokens: params.maxTokens ?? 2048,
        response_format: { type: "json_object" },
      }),
      cache: "no-store",
    });

    if (!res.ok) return null;
    const payload = (await res.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = payload.choices?.[0]?.message?.content;
    if (!content || typeof content !== "string") return null;

    const cleaned = stripJsonFences(content);
    if (!cleaned) return null;
    return JSON.parse(cleaned) as T;
  } catch {
    return null;
  }
}
