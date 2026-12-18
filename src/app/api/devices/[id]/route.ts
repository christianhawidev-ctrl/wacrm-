// ============================================================
// /api/devices/[id]
//
//   PATCH  — { action: 'approve' | 'revoke' } (admin+,
//            devices.manage). Both transitions are audited and
//            validated server-side; status can never jump from
//            revoked back to approved (re-register instead).
//   DELETE — remove the registry row (admin+). Revocation is the
//            intended lifecycle action; delete is for clean-up of
//            test devices. Audited.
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

const SAFE_COLUMNS =
  "id, name, kind, status, approved_by, approved_at, revoked_at, last_seen_at, health, created_at, updated_at";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "devices.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`device:update:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = (await request.json().catch(() => null)) as {
      action?: unknown;
    } | null;
    const action = body?.action;
    if (action !== "approve" && action !== "revoke") {
      return NextResponse.json(
        { error: "action must be 'approve' or 'revoke'" },
        { status: 400 },
      );
    }

    const { data: existing } = await ctx.supabase
      .from("device_registrations")
      .select("id, name, status")
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    if (action === "approve" && existing.status !== "pending") {
      return NextResponse.json(
        { error: `Cannot approve a ${existing.status} device` },
        { status: 409 },
      );
    }
    if (action === "revoke" && existing.status === "revoked") {
      return NextResponse.json(
        { error: "Device is already revoked" },
        { status: 409 },
      );
    }

    const now = new Date().toISOString();
    const update =
      action === "approve"
        ? { status: "approved", approved_by: ctx.userId, approved_at: now, revoked_at: null }
        : { status: "revoked", revoked_at: now };

    const { data, error } = await ctx.supabase
      .from("device_registrations")
      .update(update)
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .select(SAFE_COLUMNS)
      .maybeSingle();

    if (error) {
      console.error("[devices] update error:", error.message);
      return NextResponse.json({ error: "Failed to update device" }, { status: 500 });
    }

    await recordAuditEvent(ctx, {
      action: action === "approve" ? "device.approved" : "device.revoked",
      targetType: "device",
      targetId: id,
      metadata: { name: existing.name, from: existing.status },
    });

    return NextResponse.json({ device: data });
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
    if (!can(ctx.role, "devices.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`device:delete:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    const { data: existing } = await ctx.supabase
      .from("device_registrations")
      .select("id, name")
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Device not found" }, { status: 404 });
    }

    const { error } = await ctx.supabase
      .from("device_registrations")
      .delete()
      .eq("id", id)
      .eq("account_id", ctx.accountId);

    if (error) {
      console.error("[devices] delete error:", error.message);
      return NextResponse.json({ error: "Failed to delete device" }, { status: 500 });
    }

    await recordAuditEvent(ctx, {
      action: "device.deleted",
      targetType: "device",
      targetId: id,
      metadata: { name: existing.name },
    });

    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
