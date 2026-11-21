import { auth } from "@clerk/nextjs/server";
import { createClient } from "@supabase/supabase-js";
import type { Database } from "./database.types";

// The Clerk session token is sent on every request so row-level policies can
// read its claims. Clerk v2 tokens carry the organization at o.id (not
// org_id), so a policy reads auth.jwt()->'o'->>'id'. An anonymous client would
// look fine until the first policy exists. Per-request: auth() reads the request.
// Call only on an authenticated path: the constructor calls accessToken eagerly
// (for Realtime), and supabase-js catches a throw from it per query, resolving
// { data: null, error } rather than rejecting. Callers must check `error` or
// use .throwOnError().
export function createSupabaseServerClient() {
  return createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      accessToken: async () => {
        const token = await (await auth()).getToken();
        // On null, supabase-js would fall back to the publishable key
        // (anonymous); throwing turns that into an error result instead.
        if (!token) throw new Error("No Clerk session token; refusing to query anonymously");
        return token;
      },
    },
  );
}
