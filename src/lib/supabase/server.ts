import { createClient } from "@supabase/supabase-js";
import { NextResponse } from "next/server";
import { SUPABASE_PUBLISHABLE_KEY, SUPABASE_URL } from "./client";

const auth = { persistSession: false, autoRefreshToken: false };

export async function requireSession(request: Request) {
  const token = request.headers.get("authorization")?.match(/^Bearer (\S+)$/i)?.[1];
  if (!token) return { error: NextResponse.json({ error: "Cần đăng nhập." }, { status: 401 }) } as const;
  if (!SUPABASE_URL || !SUPABASE_PUBLISHABLE_KEY) {
    return { error: NextResponse.json({ error: "Web chưa được cấu hình kết nối Supabase." }, { status: 503 }) } as const;
  }
  const client = createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
    auth,
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data, error } = await client.auth.getUser(token);
  if (error || !data.user) {
    return { error: NextResponse.json({ error: "Phiên đăng nhập không còn hợp lệ." }, { status: 401 }) } as const;
  }
  return { client, user: data.user } as const;
}

export function getServiceClient() {
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  return SUPABASE_URL && key ? createClient(SUPABASE_URL, key, { auth }) : null;
}
