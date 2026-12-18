// ============================================================
// /api/privacy/requests — Privacy & Trust Centre
//
//   GET  — list data-subject requests (agent+; RLS scopes to the
//          account — viewers have no access by design).
//   POST — file a request (agent+, audited).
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

export const PRIVACY_KINDS = ["access", "deletion", "correction", "objection"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export async function GET() {
  try {
    const ctx = await requireRole("agent");
    const { data, error } = await ctx.supabase
      .from("privacy_requests")
      .select(SAFE_COLUMNS)
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false })
      .limit(200);

    if (error) {
      console.error("[privacy] list error:", error.message);
      return NextResponse.json(
        { error: "Failed to load privacy requests" },
        { status: 500 },
      );
    }
    return NextResponse.json({ requests: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    if (!can(ctx.role, "customers.write")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`privacy:create:${ctx.userId}`, RATE_LIMITS.crud);
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as {
      kind?: unknown;
      subject_name?: unknown;
      subject_email?: unknown;
      subject_ref?: unknown;
      notes?: unknown;
    } | null;

    if (
      typeof body?.kind !== "string" ||
      !(PRIVACY_KINDS as readonly string[]).includes(body.kind)
    ) {
      return NextResponse.json(
        { error: `kind must be one of: ${PRIVACY_KINDS.join(", ")}` },
        { status: 400 },
      );
    }

    const subjectName =
      typeof body.subject_name === "string" && body.subject_name.trim()
        ? body.subject_name.trim().slice(0, 200)
        : null;
    const subjectEmail =
      typeof body.subject_email === "string" && body.subject_email.trim()
        ? body.subject_email.trim().slice(0, 320)
        : null;
    if (subjectEmail && !EMAIL_RE.test(subjectEmail)) {
      return NextResponse.json(
        { error: "subject_email must be a valid email address" },
        { status: 400 },
      );
    }
    const subjectRef =
      typeof body.subject_ref === "string" && body.subject_ref.trim()
        ? body.subject_ref.trim().slice(0, 200)
        : null;
    const notes =
      typeof body.notes === "string" && body.notes.trim()
        ? body.notes.trim().slice(0, 4000)
        : null;

    const { data, error } = await ctx.supabase
      .from("privacy_requests")
      .insert({
        account_id: ctx.accountId,
        requested_by: ctx.userId,
        kind: body.kind,
        subject_name: subjectName,
        subject_email: subjectEmail,
        subject_ref: subjectRef,
        notes,
        status: "pending",
      })
      .select(SAFE_COLUMNS)
      .single();

    if (error) {
      console.error("[privacy] insert error:", error.message);
      return NextResponse.json(
        { error: "Failed to file the request" },
        { status: 500 },
      );
    }

    await recordAuditEvent(ctx, {
      action: "privacy.created",
      targetType: "privacy_request",
      targetId: data.id,
      metadata: { kind: body.kind as string },
    });

    return NextResponse.json({ request: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
