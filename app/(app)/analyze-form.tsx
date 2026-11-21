"use client";

import { useActionState } from "react";
import { startAnalysis } from "./actions";

export function AnalyzeForm() {
  const [state, action, pending] = useActionState(startAnalysis, null);
  return (
    <form action={action} className="border-b border-border px-3 py-2">
      <div className="flex gap-2">
        <label htmlFor="repo-url" className="sr-only">Public GitHub repository URL</label>
        <input
          id="repo-url"
          name="url"
          type="url"
          required
          placeholder="https://github.com/owner/repository"
          aria-describedby={state ? "repo-url-error" : undefined}
          className="h-7 min-w-0 flex-1 border border-border bg-transparent px-2 font-mono"
        />
        <button type="submit" disabled={pending} className="h-7 border border-border px-3 disabled:text-muted">
          {pending ? "Starting" : "Analyze"}
        </button>
      </div>
      {state && <p id="repo-url-error" role="alert" className="mt-1 text-[11px]">{state.error}</p>}
    </form>
  );
}
