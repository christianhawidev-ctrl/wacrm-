// ============================================================
// /api/integrations/[id]
//
//   PATCH  — update name / URL / auth / status, rotate the secret
//            (admin+, integrations.manage). Audited.
//   DELETE — revoke + remove the connection (admin+). Audited.
//
// The stored ciphertext is only rewritten when a new secret is
// supplied; responses never carry `secret_cipher`.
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
import { encrypt } from "@/lib/whatsapp/encryption";
import {
  parseConnectionInput,
  secretHint,
  SAFE_COLUMNS,
} from "../route";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "integrations.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(
      `integration:update:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const parsed = parseConnectionInput(body, { partial: true });
    if (!parsed.ok) {
      return NextResponse.json({ error: parsed.error }, { status: 400 });
    }

    const update: Record<string, unknown> = {};
    if (parsed.value.name !== undefined) update.name = parsed.value.name;
    if (parsed.value.kind !== undefined) update.kind = parsed.value.kind;
    if (parsed.value.base_url !== undefined) update.base_url = parsed.value.base_url;
    if (parsed.value.auth_type !== undefined) update.auth_type = parsed.value.auth_type;
    if (parsed.value.secret !== undefined) {
      if (parsed.value.secret === null) {
        update.secret_cipher = null;
        update.secret_hint = null;
      } else {
        update.secret_cipher = encrypt(parsed.value.secret);
        update.secret_hint = secretHint(parsed.value.secret);
      }
    }
    if (typeof (body as Record<string, unknown>)?.status === "string") {
      const status = (body as { status: unknown }).status;
      if (status !== "active" && status !== "disabled") {
        return NextResponse.json(
          { error: "status must be active or disabled" },
          { status: 400 },
        );
      }
      update.status = status;
    }
    if (Object.keys(update).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    const { data, error } = await ctx.supabase
      .from("integration_connections")
      .update(update)
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .select(SAFE_COLUMNS)
      .maybeSingle();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "A connection with this name already exists" },
          { status: 409 },
        );
      }
      if (error.code === "23514") {
        return NextResponse.json(
          { error: "base_url must be a valid https:// URL" },
          { status: 400 },
        );
      }
      console.error("[integrations] update error:", error.message);
      return NextResponse.json(
        { error: "Failed to update connection" },
        { status: 500 },
      );
    }
    if (!data) {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }

    await recordAuditEvent(ctx, {
      action:
        parsed.value.secret !== undefined && parsed.value.secret !== null
          ? "integration.secret_rotated"
          : "integration.updated",
      targetType: "integration_connection",
      targetId: id,
      metadata: {
        fields: Object.keys(update).join(","),
        status: typeof update.status === "string" ? update.status : null,
      },
    });

    return NextResponse.json({ connection: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "integrations.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(
      `integration:delete:${ctx.userId}`,
      RATE_LIMITS.adminAction,
    );
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    const { data: existing } = await ctx.supabase
      .from("integration_connections")
      .select("id, name")
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Connection not found" }, { status: 404 });
    }

    const { error } = await ctx.supabase
      .from("integration_connections")
      .delete()
      .eq("id", id)
      .eq("account_id", ctx.accountId);

    if (error) {
      console.error("[integrations] delete error:", error.message);
      return NextResponse.json(
        { error: "Failed to delete connection" },
        { status: 500 },
      );
    }

    await recordAuditEvent(ctx, {
      action: "integration.revoked",
      targetType: "integration_connection",
      targetId: id,
      metadata: { name: existing.name },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
