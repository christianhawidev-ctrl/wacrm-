import { ImageResponse } from "next/og";

// LeadFlow favicon — generated at build time by Next.js and
// auto-injected as <link rel="icon">. Mirrors the brand mark in
// src/components/brand/leadflow-logo.tsx (deep-navy tile, emerald
// flow arrow): keep the two in sync.

export const runtime = "edge";
export const size = { width: 32, height: 32 };
export const contentType = "image/png";

const NAVY = "#0e2140";
const EMERALD = "#10b981";

export default function Icon() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          background: NAVY,
          borderRadius: 8,
        }}
      >
        <svg
          width="22"
          height="22"
          viewBox="0 0 32 32"
          fill="none"
        >
          <path
            d="M7 21.5 L13 14.5 L17.5 18 L25 9.5"
            stroke={EMERALD}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M19.5 9.5 H25 V15"
            stroke={EMERALD}
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </div>
    ),
    { ...size },
  );
}
