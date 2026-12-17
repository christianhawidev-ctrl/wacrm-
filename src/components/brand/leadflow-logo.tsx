import { cn } from "@/lib/utils";

// ============================================================
// LeadFlow brand mark — the single source of truth for the logo.
//
// A deep-navy rounded tile carrying an emerald "flow" arrow
// (rising trend line + arrowhead) — the product's core metaphor:
// business in motion. Used by the sidebar logo, the generated
// favicon (src/app/icon.tsx mirrors this design), and the auth
// screens. Keep the two in sync when the mark changes.
// ============================================================

export const LEADFLOW_NAVY = "#0e2140";
export const LEADFLOW_EMERALD = "#10b981";

interface MarkProps {
  /** Rendered size in px (square). Default 32. */
  size?: number;
  className?: string;
  /** Accessible label. Pass `null` for purely decorative marks
   *  that sit next to a visible wordmark. */
  title?: string | null;
}

/** The icon-only mark (navy tile + emerald flow arrow). */
export function LeadFlowMark({
  size = 32,
  className,
  title = "LeadFlow",
}: MarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      role={title ? "img" : undefined}
      aria-label={title ?? undefined}
      aria-hidden={title ? undefined : true}
      className={cn("shrink-0", className)}
    >
      <rect width="32" height="32" rx="8" fill={LEADFLOW_NAVY} />
      {/* Rising flow line */}
      <path
        d="M7 21.5 L13 14.5 L17.5 18 L25 9.5"
        stroke={LEADFLOW_EMERALD}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      {/* Arrowhead */}
      <path
        d="M19.5 9.5 H25 V15"
        stroke={LEADFLOW_EMERALD}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface LogoProps {
  size?: number;
  className?: string;
  /** Wordmark colour classes — defaults to foreground. */
  textClassName?: string;
  showWordmark?: boolean;
}

/** Mark + "LeadFlow" wordmark — for the sidebar and auth headers. */
export function LeadFlowLogo({
  size = 32,
  className,
  textClassName,
  showWordmark = true,
}: LogoProps) {
  return (
    <span className={cn("inline-flex items-center gap-2", className)}>
      <LeadFlowMark size={size} title={null} />
      {showWordmark && (
        <span
          className={cn(
            "text-sm font-semibold tracking-tight text-foreground",
            textClassName,
          )}
        >
          Lead<span className="text-[#10b981]">Flow</span>
        </span>
      )}
    </span>
  );
}
