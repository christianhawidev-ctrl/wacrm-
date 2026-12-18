// ============================================================
// /api/account/business — international business configuration
//
//   GET  — read the profile (any member; it's workspace context,
//          not a secret).
//   PATCH — update country / timezone / industry / business_size
//           (admin+, settings.manage, audited).
//
// Validation philosophy: permissive but precise. Country must be
// ISO-3166-1 alpha-2; timezone must be a zone the runtime itself
// supports (Intl), so dates the app renders are guaranteed sane;
// industry/size are bounded free text / closed enum. Nothing here
// encodes any one jurisdiction's regulation — see
// docs/leadflow/privacy.md.
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { can } from "@/lib/auth/permissions";
import { recordAuditEvent } from "@/lib/audit/record";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

const COUNTRY_RE = /^[A-Z]{2}$/;
const BUSINESS_SIZES = ["solo", "small", "medium", "enterprise"] as const;

function supportedTimezones(): Set<string> {
  try {
    // Node ≥18 — list the runtime's own IANA database rather than
    // hard-coding a list that rots.
    return new Set(
      (Intl as unknown as { supportedValuesOf?: (k: string) => string[] })
        .supportedValuesOf?.("timeZone") ?? [],
    );
  } catch {
    return new Set();
  }
}

export async function GET() {
  try {
    const ctx = await requireRole("viewer");
    const { data, error } = await ctx.supabase
      .from("accounts")
      .select("country, timezone, industry, business_size, name")
      .eq("id", ctx.accountId)
      .maybeSingle();

    if (error || !data) {
      console.error("[business] load error:", error?.message);
      return NextResponse.json({ error: "Failed to load business profile" }, { status: 500 });
    }
    return NextResponse.json({ business: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function PATCH(request: Request) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "settings.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`business:update:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as {
      country?: unknown;
      timezone?: unknown;
      industry?: unknown;
      business_size?: unknown;
    } | null;
    if (body === null || typeof body !== "object") {
      return NextResponse.json({ error: "Request body must be a JSON object" }, { status: 400 });
    }

    const update: Record<string, unknown> = {};
    const changed: string[] = [];

    if (body.country !== undefined) {
      if (body.country === null || body.country === "") {
        update.country = null;
      } else if (typeof body.country !== "string" || !COUNTRY_RE.test(body.country)) {
        return NextResponse.json(
          { error: "country must be a two-letter ISO-3166 code (e.g. KE)" },
          { status: 400 },
        );
      } else {
        update.country = body.country.toUpperCase();
      }
      changed.push("country");
    }

    if (body.timezone !== undefined) {
      if (body.timezone === null || body.timezone === "") {
        update.timezone = null;
      } else if (
        typeof body.timezone !== "string" ||
        body.timezone.length > 64 ||
        (supportedTimezones().size > 0 && !supportedTimezones().has(body.timezone))
      ) {
        return NextResponse.json(
          { error: "timezone must be an IANA zone this server supports (e.g. Africa/Nairobi)" },
          { status: 400 },
        );
      } else {
        update.timezone = body.timezone;
      }
      changed.push("timezone");
    }

    if (body.industry !== undefined) {
      if (body.industry === null || body.industry === "") {
        update.industry = null;
      } else if (typeof body.industry !== "string" || body.industry.trim().length > 80) {
        return NextResponse.json(
          { error: "industry must be at most 80 characters" },
          { status: 400 },
        );
      } else {
        update.industry = body.industry.trim();
      }
      changed.push("industry");
    }

    if (body.business_size !== undefined) {
      if (body.business_size === null || body.business_size === "") {
        update.business_size = null;
      } else if (
        typeof body.business_size !== "string" ||
        !(BUSINESS_SIZES as readonly string[]).includes(body.business_size)
      ) {
        return NextResponse.json(
          { error: `business_size must be one of: ${BUSINESS_SIZES.join(", ")}` },
          { status: 400 },
        );
      } else {
        update.business_size = body.business_size;
      }
      changed.push("business_size");
    }

    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const { data, error } = await ctx.supabase
      .from("accounts")
      .update(update)
      .eq("id", ctx.accountId)
      .select("country, timezone, industry, business_size, name")
      .maybeSingle();

    if (error) {
      // The column CHECKs (076) are the backstop for anything the
      // route's validation let through.
      if (error.code === "23514") {
        return NextResponse.json({ error: "One of the values is not allowed" }, { status: 400 });
      }
      console.error("[business] update error:", error.message);
      return NextResponse.json({ error: "Failed to update business profile" }, { status: 500 });
    }

    await recordAuditEvent(ctx, {
      action: "account.business_updated",
      targetType: "account",
      targetId: ctx.accountId,
      metadata: { fields: changed.join(",") },
    });

    return NextResponse.json({ business: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
