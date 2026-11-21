// State is told apart by shape because colour is reserved for edge direction
// and file kind.
export function StateGlyph({ state }: { state: string }) {
  return (
    <svg viewBox="0 0 10 10" aria-hidden="true" className="size-2.5 shrink-0">
      <circle
        cx="5"
        cy="5"
        r="4"
        fill={state === "complete" ? "currentColor" : "none"}
        stroke="currentColor"
        strokeWidth="1.25"
      />
      {state === "running" && <path d="M5 1a4 4 0 0 1 0 8z" fill="currentColor" />}
      {state === "failed" && (
        <path d="M3.4 3.4l3.2 3.2m0-3.2L3.4 6.6" stroke="currentColor" strokeWidth="1.25" />
      )}
    </svg>
  );
}
