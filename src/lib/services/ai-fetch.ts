import { getSupabaseClient } from "../supabase/client";

export async function authenticatedFetch(path: `/api/${string}`, init: RequestInit = {}) {
  const { data: { session } } = await getSupabaseClient().auth.getSession();
  const headers = new Headers(init.headers);
  if (session?.access_token) headers.set("Authorization", `Bearer ${session.access_token}`);
  return fetch(path, { ...init, headers });
}
