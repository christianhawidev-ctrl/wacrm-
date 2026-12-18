// ============================================================
// /api/audit — audit trail reader
//
//   GET — most recent events for the caller's account (admin+,
//         audit.read). RLS independently restricts reads to
//         admins, so this route's check is the operation-level
//         twin of the row-level policy.
//
// Query params: ?limit= (1–200, default 50) &action= (prefix
// match, optional).
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { can } from "@/lib/auth/permissions";

const SAFE_COLUMNS =
  "id, actor_user_id, actor_label, action, target_type, target_id, metadata, created_at";

export async function GET(request: Request) {
  try {
    const ctx = await requireRole("admin");
    if (!can(ctx.role, "audit.read")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const url = new URL(request.url);
    const rawLimit = Number(url.searchParams.get("limit") ?? "50");
    const limit = Number.isFinite(rawLimit)
      ? Math.min(Math.max(Math.trunc(rawLimit), 1), 200)
      : 50;
    const action = url.searchParams.get("action");

    let query = ctx.supabase
      .from("audit_events")
      .select(SAFE_COLUMNS)
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false })
      .limit(limit);

    if (action) {
      // Prefix match — `?action=integration.` shows the family.
      query = query.like("action", `${action}%`);
    }

    const { data, error } = await query;
    if (error) {
      console.error("[audit] list error:", error.message);
      return NextResponse.json({ error: "Failed to load audit trail" }, { status: 500 });
    }
    return NextResponse.json({ events: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}
