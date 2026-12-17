// ============================================================
// /api/tasks/[id]
//
//   PATCH  — update a task (agent+, tasks.write).
//   DELETE — delete a task (creator, or admin+ via tasks.delete.any).
//
// Row visibility and cross-account protection come from the `tasks`
// RLS policies and the enforce_task_refs trigger (071); this layer
// validates the payload and applies the operation-level permission.
// ============================================================

import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { can } from "@/lib/auth/permissions";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";
import { validateTaskInput } from "@/lib/tasks/validate";

const TASK_COLUMNS =
  "id, title, description, status, priority, due_at, contact_id, deal_id, assignee_id, created_by, created_at, updated_at";

export async function PATCH(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");
    if (!can(ctx.role, "tasks.write")) {
      return NextResponse.json({ error: "Not permitted" }, { status: 403 });
    }

    const limit = checkRateLimit(`task:update:${ctx.userId}`, RATE_LIMITS.crud);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;
    const body = await request.json().catch(() => null);
    const result = validateTaskInput(body, { partial: true });
    if (!result.ok) {
      return NextResponse.json({ error: result.error }, { status: 400 });
    }
    if (Object.keys(result.value).length === 0) {
      return NextResponse.json({ error: "No fields to update" }, { status: 400 });
    }

    // .eq("account_id", …) keeps the write explicitly tenant-scoped
    // even though RLS would too — belt and braces on every mutation.
    const { data, error } = await ctx.supabase
      .from("tasks")
      .update(result.value)
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .select(TASK_COLUMNS)
      .maybeSingle();

    if (error) {
      if (error.code === "23514" || error.code === "23503") {
        return NextResponse.json(
          { error: "Linked contact, deal or assignee is not available" },
          { status: 400 },
        );
      }
      console.error("[tasks] update error:", error.message);
      return NextResponse.json({ error: "Failed to update task" }, { status: 500 });
    }
    if (!data) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }
    return NextResponse.json({ task: data });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function DELETE(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const ctx = await requireRole("agent");

    const limit = checkRateLimit(`task:delete:${ctx.userId}`, RATE_LIMITS.crud);
    if (!limit.success) return rateLimitResponse(limit);

    const { id } = await params;

    // Load the row first so the operation-level permission can be
    // evaluated against the actual creator (RLS lets an agent read
    // every task in the account, but deleting someone else's task
    // requires tasks.delete.any).
    const { data: existing } = await ctx.supabase
      .from("tasks")
      .select("id, created_by")
      .eq("id", id)
      .eq("account_id", ctx.accountId)
      .maybeSingle();

    if (!existing) {
      return NextResponse.json({ error: "Task not found" }, { status: 404 });
    }

    const isCreator = existing.created_by === ctx.userId;
    if (!isCreator && !can(ctx.role, "tasks.delete.any")) {
      return NextResponse.json(
        { error: "You can only delete tasks you created" },
        { status: 403 },
      );
    }

    const { error } = await ctx.supabase
      .from("tasks")
      .delete()
      .eq("id", id)
      .eq("account_id", ctx.accountId);

    if (error) {
      console.error("[tasks] delete error:", error.message);
      return NextResponse.json({ error: "Failed to delete task" }, { status: 500 });
    }
    return NextResponse.json({ ok: true });
  } catch (err) {
    return toErrorResponse(err);
  }
}
