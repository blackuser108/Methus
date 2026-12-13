import { NextResponse } from "next/server";
import { requireSession } from "@/lib/supabase/server";
import { buildStudentLearningOverview } from "@/lib/services/learning-aggregator";

export const maxDuration = 30;

export async function GET(request: Request) {
  const session = await requireSession(request);
  if (session.error) return session.error;

  try {
    const { overview } = await buildStudentLearningOverview({
      client: session.client,
      userId: session.user.id,
    });
    return NextResponse.json(overview, {
      headers: { "Cache-Control": "private, no-store" },
    });
  } catch {
    return NextResponse.json(
      { error: "Không thể tổng hợp dữ liệu ôn tập lúc này. Vui lòng thử lại." },
      { status: 503 }
    );
  }
}
