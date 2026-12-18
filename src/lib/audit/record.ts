// ============================================================
// Audit trail writer — server-side only.
//
// Best-effort recorder for sensitive operations. The contract:
//   * NEVER throws — an audit failure must not roll back or fail
//     the business operation that triggered it (the request would
//     retry and double-write). Failures are logged to the server
//     console for ops attention.
//   * Actor is ALWAYS the session user (auth.uid()); the RLS
//     INSERT policy in migration 072 enforces this at the database
//     level too, so a compromised client cannot forge events.
//   * metadata must never contain credentials, tokens, or
//     personal data beyond ids/labels — callers pass ids and
//     coarse facts only.
// ============================================================

import type { SupabaseClient } from "@supabase/supabase-js";

export interface AuditContext {
  supabase: SupabaseClient;
  accountId: string;
  userId: string;
}

export interface AuditEvent {
  /** Dotted action, e.g. 'member.role_changed'. */
  action: string;
  targetType?: string;
  targetId?: string;
  /** Coarse facts only — ids, roles, statuses. No secrets. */
  metadata?: Record<string, string | number | boolean | null>;
}

/** Maximum metadata payload we forward (mirrors the DB CHECK). */
const MAX_METADATA_CHARS = 4096;

function sanitizeMetadata(
  metadata: AuditEvent["metadata"],
): Record<string, unknown> {
  if (!metadata) return {};
  const out: Record<string, unknown> = {};
  let size = 0;
  for (const [key, value] of Object.entries(metadata)) {
    const k = key.slice(0, 60);
    const v =
      typeof value === "string" ? value.slice(0, 500) : value;
    const serialized = JSON.stringify(v);
    size += k.length + (serialized?.length ?? 0);
    if (size > MAX_METADATA_CHARS) break;
    out[k] = v;
  }
  return out;
}

/**
 * Append one audit event. Fire-and-forget semantics: resolves true
 * on success, false on failure (already logged). Callers should
 * `await recordAuditEvent(...)` so ordering is stable within a
 * request, but never branch on the result.
 */
export async function recordAuditEvent(
  ctx: AuditContext,
  event: AuditEvent,
): Promise<boolean> {
  try {
    // Denormalise the actor label so the trail survives the actor
    // leaving the account (auth.uid() becomes NULL on user delete).
    const { data: profile } = await ctx.supabase
      .from("profiles")
      .select("email, full_name")
      .eq("user_id", ctx.userId)
      .maybeSingle();

    const label =
      (profile?.full_name && String(profile.full_name)) ||
      (profile?.email && String(profile.email)) ||
      null;

    const { error } = await ctx.supabase.from("audit_events").insert({
      account_id: ctx.accountId,
      actor_user_id: ctx.userId,
      actor_label: label,
      action: event.action,
      target_type: event.targetType ?? null,
      target_id: event.targetId ?? null,
      metadata: sanitizeMetadata(event.metadata),
    });

    if (error) {
      console.error(
        `[audit] failed to record ${event.action}: ${error.message}`,
      );
      return false;
    }
    return true;
  } catch (err) {
    console.error(`[audit] failed to record ${event.action}:`, err);
    return false;
  }
}
