"use client";

import { useAuth } from "@clerk/nextjs";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import type { Database } from "@/lib/database.types";
import { isUnfinished, STALE_AFTER_MS, type Progress } from "@/lib/progress";
import { joinProgressChannel } from "@/lib/progress-channel";

type GetToken = () => Promise<string | null>;

let browserClient: SupabaseClient<Database> | undefined;
let currentGetToken: GetToken | undefined;

// One client, so every row on the dashboard shares one socket. Clerk's getToken
// returns the session cookie's token and refreshes it, which a background tab needs.
function getBrowserClient(getToken: GetToken) {
  currentGetToken = getToken;
  browserClient ??= createClient<Database>(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!,
    {
      accessToken: async () => {
        const token = await currentGetToken?.();
        if (!token) throw new Error("No Clerk session token; refusing to subscribe anonymously");
        return token;
      },
    },
  );
  return browserClient;
}

export function useProgress(analysisId: string, initial: Progress) {
  const router = useRouter();
  const { getToken } = useAuth();
  const getTokenRef = useRef<GetToken>(() => getToken());
  const [live, setLive] = useState<Progress | null>(null);
  const [staleFor, setStaleFor] = useState<string | null>(null);
  const [disconnected, setDisconnected] = useState(false);

  const current =
    live && Date.parse(live.updatedAt) >= Date.parse(initial.updatedAt) ? live : initial;
  const unfinished = isUnfinished(current.status);
  const unfinishedRef = useRef(unfinished);

  useEffect(() => {
    getTokenRef.current = () => getToken();
  }, [getToken]);

  useEffect(() => {
    unfinishedRef.current = unfinished;
  }, [unfinished]);

  // Stays joined after a run ends, so a re-run from another tab reaches this row.
  useEffect(() => {
    return joinProgressChannel(getBrowserClient(() => getTokenRef.current()), analysisId, {
      onProgress: (next) => {
        setLive(next);
        if (!isUnfinished(next.status)) router.refresh();
      },
      onJoined: () => {
        setDisconnected(false);
        // One read after joining covers any stage that moved before the socket was up.
        // Finished rows skip it, or a dashboard would refresh once per row on load.
        if (unfinishedRef.current) router.refresh();
      },
      onLost: () => setDisconnected(true),
    });
  }, [analysisId, router]);

  useEffect(() => {
    if (!unfinished) return;
    const remaining = Date.parse(current.updatedAt) + STALE_AFTER_MS - Date.now();
    const timer = setTimeout(() => setStaleFor(current.updatedAt), Math.max(0, remaining));
    return () => clearTimeout(timer);
  }, [unfinished, current.updatedAt]);

  return {
    progress: current,
    stale: unfinished && staleFor === current.updatedAt,
    disconnected: unfinished && disconnected,
  };
}
