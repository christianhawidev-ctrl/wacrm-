// ============================================================
// /api/integrations — Integration Hub
//
//   GET  — list connections (member+, safe columns only).
//   POST — create a connection (admin+, integrations.manage).
//
// Security posture:
//   * base_url passes the SSRF guard before anything is stored or
//     fetched; the DB CHECK (073) independently demands https.
//   * The credential is AES-GCM encrypted (app ENCRYPTION_KEY)
//     before it touches the row and is never returned by any
//     endpoint — only a display hint.
//   * Every mutation is recorded in the audit trail.
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { can } from "@/lib/auth/permissions";
import { recordAuditEvent } from "@/lib/audit/record";
import {
  assertSafeOutboundUrl,
  UrlGuardError,
} from "@/lib/integrations/url-guard";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { encrypt } from "@/lib/whatsapp/encryption";

export const SAFE_COLUMNS =
  "id, name, kind, base_url, auth_type, secret_hint, status, scopes, last_test_at, last_test_ok, last_error, created_by, created_at, updated_at";

export const CONNECTION_KINDS = [
  "rest",
  "webhook",
  "email",
  "accounting",
  "inventory",
  "payment",
  "ecommerce",
  "calendar",
  "erp",
  "whatsapp",
  "other",
] as const;

export const AUTH_TYPES = ["none", "basic", "bearer", "api_key"] as const;

export interface CreateConnectionInput {
  name: string;
  kind: (typeof CONNECTION_KINDS)[number];
  base_url: string;
  auth_type: (typeof AUTH_TYPES)[number];
  secret: string | null;
}

/**
 * Shared create/update payload validation. `partial` omits the
 * required-field checks so PATCH can send any subset.
 */
export function parseConnectionInput(
  raw: unknown,
  opts: { partial?: boolean } = {},
): { ok: true; value: Partial<CreateConnectionInput> } | { ok: false; error: string } {
  const partial = opts.partial === true;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }
  const body = raw as Record<string, unknown>;
  const out: Partial<CreateConnectionInput> = {};

  if (!partial || body.name !== undefined) {
    if (typeof body.name !== "string" || !body.name.trim()) {
      return { ok: false, error: "name is required" };
    }
    const name = body.name.trim();
    if (name.length > 80) return { ok: false, error: "name must be at most 80 characters" };
    out.name = name;
  }

  if (!partial || body.kind !== undefined) {
    if (
      typeof body.kind !== "string" ||
      !(CONNECTION_KINDS as readonly string[]).includes(body.kind)
    ) {
      return { ok: false, error: `kind must be one of: ${CONNECTION_KINDS.join(", ")}` };
    }
    out.kind = body.kind as CreateConnectionInput["kind"];
  }

  if (!partial || body.base_url !== undefined) {
    if (typeof body.base_url !== "string" || !body.base_url.trim()) {
      return { ok: false, error: "base_url is required" };
    }
    try {
      out.base_url = assertSafeOutboundUrl(body.base_url.trim()).toString();
    } catch (err) {
      if (err instanceof UrlGuardError) return { ok: false, error: err.message };
      throw err;
    }
  }

  if (!partial || body.auth_type !== undefined) {
    if (
      typeof body.auth_type !== "string" ||
      !(AUTH_TYPES as readonly string[]).includes(body.auth_type)
    ) {
      return { ok: false, error: `auth_type must be one of: ${AUTH_TYPES.join(", ")}` };
    }
    out.auth_type = body.auth_type as CreateConnectionInput["auth_type"];
  }

  if (body.secret !== undefined) {
    if (body.secret === null) {
      out.secret = null;
    } else if (typeof body.secret !== "string" || body.secret.length === 0) {
      return { ok: false, error: "secret must be a non-empty string or null" };
    } else if (body.secret.length > 4096) {
      return { ok: false, error: "secret must be at most 4096 characters" };
    } else {
      out.secret = body.secret;
    }
  }

  // "secret required for auth_type ≠ none" is enforced by the
  // create route (it needs to know create vs update), not here.

  return { ok: true, value: out };
}

/** Short display hint — never the secret itself. */
export function secretHint(secret: string): string {
  return secret.length <= 4 ? "••••" : `…${secret.slice(-4)}`;
}

export async function GET() {
  try {
    const ctx = await requireRole("viewer");
    const { data, error } = await ctx.supabase
      .from("integration_connections")
      .select(SAFE_COLUMNS)
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[integrations] list error:", error.message);
      return NextResponse.json(
        { error: "Failed to load connections" },
        { status: 500 },
      );
    }
    return NextResponse.json({ connections: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "integrations.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(
      `integration:create:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    const parsed = parseConnectionInput(body);
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const authType = parsed.value.auth_type!;
    if (authType !== "none" && !parsed.value.secret) {
      return NextResponse.json(
        { error: "secret is required for this auth_type" },
        { status: 400 },
      );
    }

    const { data, error } = await ctx.supabase
      .from("integration_connections")
      .insert({
        account_id: ctx.accountId,
        created_by: ctx.userId,
        name: parsed.value.name,
        kind: parsed.value.kind,
        base_url: parsed.value.base_url,
        auth_type: authType,
        secret_cipher: authType === "none" ? null : encrypt(parsed.value.secret!),
        secret_hint: authType === "none" ? null : secretHint(parsed.value.secret!),
      })
      .select(SAFE_COLUMNS)
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "A connection with this name already exists" },
          { status: 409 },
        );
      }
      console.error("[integrations] insert error:", error.message);
      return NextResponse.json(
        { error: "Failed to create connection" },
        { status: 500 },
      );
    }

    await recordAuditEvent(ctx, {
      action: "integration.created",
      targetType: "integration_connection",
      targetId: data.id,
      metadata: {
        name: parsed.value.name ?? "",
        kind: parsed.value.kind ?? "",
        auth_type: authType,
      },
    });

    return NextResponse.json({ connection: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
