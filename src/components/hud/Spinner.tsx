// The small radar spinner (.hud-spinner in globals.css). Takes the text
// colour of wherever it sits, so the same one works in a green button, a
// red one, or a muted label.
export default function Spinner({ size = 14, className = "" }: { size?: number; className?: string }) {
  return <span aria-hidden="true" className={`hud-spinner ${className}`} style={{ width: size, height: size }} />;
}

// Spinner plus a mono status line — the "something is loading" marker on
// page skeletons and inside panels that load their own data.
export function HudLoader({ label = "Acquiring signal", className = "" }: { label?: string; className?: string }) {
  return (
    <div
      role="status"
      className={`inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.2em] text-accent ${className}`}
    >
      <Spinner size={16} />
      <span>
        {"// "}
        {label}
        <span aria-hidden="true" className="hud-cursor">
          _
        </span>
      </span>
    </div>
  );
}
