// ============================================================
// /api/tasks — Tasks & reminders
//
//   GET  — list the account's tasks (viewer+, RLS-scoped).
//   POST — create a task (agent+, permission-checked).
//
// Every payload goes through validateTaskInput (allow-list,
// bounds, enums); account scoping comes from the session context
// and the `tasks` RLS policies — the client never supplies an
// account id.
// ============================================================

import { NextResponse } from "next/server";

import { getCurrentAccount, requireRole, toErrorResponse } from "@/lib/auth/account";
import { can } from "@/lib/auth/permissions";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { TASK_STATUSES, validateTaskInput } from "@/lib/tasks/validate";

const TASK_COLUMNS =
  "id, title, description, status, priority, due_at, contact_id, deal_id, assignee_id, created_by, created_at, updated_at";

const MAX_LIST = 500;

function badRequest(message: string): NextResponse {
  return NextResponse.json({ error: message }, { status: 400 });
}

export async function GET(request: Request) {
  try {
    const ctx = await getCurrentAccount();
    const url = new URL(request.url);
    const status = url.searchParams.get("status");
    const assignee = url.searchParams.get("assignee");
    const due = url.searchParams.get("due");

    let query = ctx.supabase
      .from("tasks")
      .select(TASK_COLUMNS)
      .eq("account_id", ctx.accountId)
      .order("due_at", { ascending: true, nullsFirst: false })
      .order("created_at", { ascending: false })
      .limit(MAX_LIST);

    if (status) {
      if (!(TASK_STATUSES as readonly string[]).includes(status)) {
        return badRequest("status must be open, in_progress or done");
      }
      query = query.eq("status", status);
    }
    if (assignee === "me") {
      query = query.eq("assignee_id", ctx.userId);
    } else if (assignee === "unassigned") {
      query = query.is("assignee_id", null);
    }
    if (due === "overdue") {
      query = query
        .lt("due_at", new Date().toISOString())
        .neq("status", "done");
    } else if (due === "today") {
      const end = new Date();
      end.setHours(23, 59, 59, 999);
      query = query
        .gte("due_at", new Date().toISOString())
        .lte("due_at", end.toISOString())
        .neq("status", "done");
    }

    const { data, error } = await query;
    if (error) {
      console.error("[tasks] list error:", error.message);
      return NextResponse.json({ error: "Failed to load tasks" }, { status: 500 });
    }
    return NextResponse.json({ tasks: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    const ctx = await requireRole("agent");
    if (!can(ctx.role, "tasks.write")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`task:create:${ctx.userId}`, RATE_LIMITS.crud);
    if (!limit.success) return rateLimitResponse(limit);

    const body = await request.json().catch(() => null);
    const result = validateTaskInput(body);
    if (!result.ok) return badRequest(result.error);

    const { data, error } = await ctx.supabase
      .from("tasks")
      .insert({
        account_id: ctx.accountId,
        created_by: ctx.userId,
        ...result.value,
      })
      .select(TASK_COLUMNS)
      .single();

    if (error) {
      // The tenancy trigger (071) raises check_violation for
      // cross-account contact/deal/assignee links.
      if (error.code === "23514" || error.code === "23503") {
        return badRequest("Linked contact, deal or assignee is not available");
      }
      console.error("[tasks] insert error:", error.message);
      return NextResponse.json({ error: "Failed to create task" }, { status: 500 });
    }
    return NextResponse.json({ task: data }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
