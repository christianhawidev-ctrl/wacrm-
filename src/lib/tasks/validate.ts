// ============================================================
// Task input validation — pure, unit-testable, no I/O.
//
// Server-side validation for /api/tasks. Everything the client
// sends is untrusted: fields are allow-listed, lengths bounded,
// enums closed, UUIDs pattern-checked, and dates parsed before a
// single row is written. Unknown keys are dropped rather than
// forwarded so a client can never smuggle extra columns through.
// ============================================================

export const TASK_STATUSES = ["open", "in_progress", "done"] as const;
export type TaskStatus = (typeof TASK_STATUSES)[number];

export const TASK_PRIORITIES = ["low", "normal", "high", "urgent"] as const;
export type TaskPriority = (typeof TASK_PRIORITIES)[number];

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Sanity window for due dates — rejects epoch-0 and far-future
// typos (e.g. a timestamp in milliseconds interpreted as seconds).
const MIN_DUE_MS = Date.UTC(2000, 0, 1);
const MAX_DUE_MS = Date.UTC(2100, 0, 1);

const MAX_TITLE = 200;
const MAX_DESCRIPTION = 4000;

export interface TaskInput {
  title: string;
  description: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  due_at: string | null;
  contact_id: string | null;
  deal_id: string | null;
  assignee_id: string | null;
}

export type ValidationResult<T> =
  | { ok: true; value: T }
  | { ok: false; error: string };

/** undefined = "not provided" (skip on patch); null = "clear the link". */
function checkUuid(
  value: unknown,
  field: string,
): ValidationResult<string | null | undefined> {
  if (value === undefined) return { ok: true, value: undefined };
  if (value === null || value === "") return { ok: true, value: null };
  if (typeof value !== "string" || !UUID_RE.test(value)) {
    return { ok: false, error: `${field} must be a UUID` };
  }
  return { ok: true, value: value.toLowerCase() };
}

function checkEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  fallback: T,
  field: string,
  partial: boolean,
): ValidationResult<T | undefined> {
  if (value === undefined) {
    return { ok: true, value: partial ? undefined : fallback };
  }
  if (typeof value !== "string" || !(allowed as readonly string[]).includes(value)) {
    return {
      ok: false,
      error: `${field} must be one of: ${allowed.join(", ")}`,
    };
  }
  return { ok: true, value: value as T };
}

function checkDate(
  value: unknown,
  field: string,
  partial: boolean,
): ValidationResult<string | null | undefined> {
  if (value === undefined) {
    return { ok: true, value: partial ? undefined : null };
  }
  if (value === null || value === "") {
    return { ok: true, value: null };
  }
  if (typeof value !== "string") {
    return { ok: false, error: `${field} must be an ISO-8601 timestamp` };
  }
  const ms = Date.parse(value);
  if (Number.isNaN(ms) || ms < MIN_DUE_MS || ms > MAX_DUE_MS) {
    return { ok: false, error: `${field} is not a valid date` };
  }
  // Normalise to a canonical UTC timestamp so every client dialect
  // (with/without milliseconds, Z offset) lands in one shape.
  return { ok: true, value: new Date(ms).toISOString() };
}

/**
 * Validate a task create (`partial = false`) or update
 * (`partial = true`) payload. On success `value` contains only the
 * allow-listed fields, with `undefined` meaning "leave unchanged"
 * for updates.
 */
export function validateTaskInput(
  raw: unknown,
  opts: { partial?: boolean } = {},
): ValidationResult<Partial<TaskInput>> {
  const partial = opts.partial === true;
  if (raw === null || typeof raw !== "object" || Array.isArray(raw)) {
    return { ok: false, error: "Request body must be a JSON object" };
  }
  const body = raw as Record<string, unknown>;

  if (!partial) {
    if (typeof body.title !== "string" || !body.title.trim()) {
      return { ok: false, error: "title is required" };
    }
  }

  const out: Partial<TaskInput> = {};

  if (body.title !== undefined || !partial) {
    if (typeof body.title !== "string") {
      return { ok: false, error: "title must be a string" };
    }
    const title = body.title.trim();
    if (title.length < 1 || title.length > MAX_TITLE) {
      return {
        ok: false,
        error: `title must be 1-${MAX_TITLE} characters`,
      };
    }
    out.title = title;
  }

  if (body.description !== undefined) {
    if (body.description === null) {
      out.description = null;
    } else if (
      typeof body.description !== "string" ||
      body.description.length > MAX_DESCRIPTION
    ) {
      return {
        ok: false,
        error: `description must be a string of at most ${MAX_DESCRIPTION} characters`,
      };
    } else {
      out.description = body.description;
    }
  }

  const status = checkEnum(body.status, TASK_STATUSES, "open", "status", partial);
  if (!status.ok) return status;
  if (status.value !== undefined) out.status = status.value;

  const priority = checkEnum(
    body.priority,
    TASK_PRIORITIES,
    "normal",
    "priority",
    partial,
  );
  if (!priority.ok) return priority;
  if (priority.value !== undefined) out.priority = priority.value;

  const due = checkDate(body.due_at, "due_at", partial);
  if (!due.ok) return due;
  if (due.value !== undefined) out.due_at = due.value;

  for (const field of ["contact_id", "deal_id", "assignee_id"] as const) {
    const res = checkUuid(body[field], field);
    if (!res.ok) return res;
    if (res.value !== undefined) out[field] = res.value;
  }

  // On create, absent link fields default to NULL (no link) rather
  // than staying undefined — the DB columns are nullable with no
  // default, and we want every write explicit.
  if (!partial) {
    for (const field of ["contact_id", "deal_id", "assignee_id"] as const) {
      if (out[field] === undefined) out[field] = null;
    }
  }

  return { ok: true, value: out };
}
