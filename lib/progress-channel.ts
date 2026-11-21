import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "./database.types.ts";
import { parseProgress, progressTopic, type Progress } from "./progress.ts";

const REJOIN_DELAY_MS = 2000;

type Handlers = {
  onProgress: (progress: Progress) => void;
  onJoined: () => void;
  onLost: () => void;
};

// Realtime creates its message partitions when a project's first socket
// connects after being idle, and that first join fails with MissingPartition.
// One rejoin covers it; a second failure is real and is reported.
export function joinProgressChannel(
  supabase: SupabaseClient<Database>,
  analysisId: string,
  { onProgress, onJoined, onLost }: Handlers,
) {
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: RealtimeChannel | undefined;

  const join = (canRejoin: boolean) => {
    const channel = supabase.channel(progressTopic(analysisId), { config: { private: true } });
    active = channel;
    channel.on("broadcast", { event: "progress" }, ({ payload }) => {
      const progress = parseProgress(payload);
      if (progress) onProgress(progress);
    });
    channel.subscribe((state) => {
      if (stopped || active !== channel) return;
      if (state === "SUBSCRIBED") onJoined();
      if (state !== "CHANNEL_ERROR" && state !== "TIMED_OUT") return;
      if (!canRejoin) {
        onLost();
        return;
      }
      active = undefined;
      // Removal must finish first, or supabase.channel() hands back this dead channel.
      void supabase.removeChannel(channel).finally(() => {
        if (!stopped) timer = setTimeout(() => join(false), REJOIN_DELAY_MS);
      });
    });
  };

  supabase.realtime
    .setAuth()
    .then(() => {
      if (!stopped) join(true);
    })
    .catch(() => {
      if (!stopped) onLost();
    });

  return () => {
    stopped = true;
    clearTimeout(timer);
    if (active) void supabase.removeChannel(active);
  };
}
