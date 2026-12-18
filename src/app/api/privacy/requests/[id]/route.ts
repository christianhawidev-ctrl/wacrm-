// ============================================================
// /api/privacy/requests/[id]
//
//   PATCH — advance / close a data-subject request (admin+,
//           privacy.manage). Status transitions are validated and
//           audited; `completed` stamps completed_at and
//           handled_by server-side.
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
  "id, kind, subject_name, subject_email, subject_ref, status, notes, requested_by, handled_by, completed_at, created_at, updated_at";

const STATUSES = ["pending", "in_progress", "completed", "rejected"] as const;

const ALLOWED_TRANSITIONS: Record<string, readonly string[]> = {
  pending: ["in_progress", "completed", "rejected"],
  in_progress: ["completed", "rejected"],
  completed: [],
  rejected: ["pending"], // reopen on appeal
};

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "privacy.manage")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`privacy:update:${ctx.userId}`, RATE_LIMITS.adminAction);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = (await request.json().catch(() => null)) as {
      status?: unknown;
      notes?: unknown;
    } | null;

    if (
      typeof body?.status !== "string" ||
      !(STATUSES as readonly string[]).includes(body.status)
    ) {
      return NextResponse.json(
        { error: `status must be one of: ${STATUSES.join(", ")}` },
        { status: 400 },
      );
    }

    const { data: existing } = await ctx.supabase
      .from("privacy_requests")
      .select("id, status, kind")
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Request not found" }, { status: 404 });
    }

    const allowed = ALLOWED_TRANSITIONS[existing.status] ?? [];
    if (!allowed.includes(body.status)) {
      return NextResponse.json(
        { error: `Cannot move a ${existing.status} request to ${body.status}` },
        { status: 409 },
      );
    }

    const update: Record<string, unknown> = {
      status: body.status,
      handled_by: ctx.userId,
    };
    if (body.status === "completed") {
      update.completed_at = new Date().toISOString();
    }
    if (typeof body.notes === "string") {
      update.notes = body.notes.trim().slice(0, 4000);
    }

    const { data, error } = await ctx.supabase
      .from("privacy_requests")
      .update(update)
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .select(SAFE_COLUMNS)
      .maybeSingle();

    if (error) {
      console.error("[privacy] update error:", error.message);
      return NextResponse.json(
        { error: "Failed to update the request" },
        { status: 500 },
      );
    }

    await recordAuditEvent(ctx, {
      action: "privacy.status_changed",
      targetType: "privacy_request",
      targetId: id,
      metadata: { from: existing.status, to: body.status as string, kind: existing.kind },
    });

    return NextResponse.json({ request: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}
