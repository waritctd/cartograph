import { createSupabaseServerClient } from "./supabase";

// No organization filter on purpose: the policy scopes this to the token's org.
export async function listAnalyses() {
  const { data } = await createSupabaseServerClient()
    .from("analyses")
    .select("id, status, created_at, projects(repo_url)")
    .order("created_at", { ascending: false })
    .limit(100)
    .throwOnError();
  return data;
}
