import { describe, expect, it } from "vitest";

import { validateTaskInput, TASK_STATUSES, TASK_PRIORITIES } from "./validate";

describe("validateTaskInput — create (partial: false)", () => {
  it("accepts a minimal valid payload and applies defaults", () => {
    const res = validateTaskInput({ title: "Call back Jane" });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.title).toBe("Call back Jane");
    expect(res.value.status).toBe("open");
    expect(res.value.priority).toBe("normal");
    expect(res.value.due_at).toBeNull();
    expect(res.value.contact_id).toBeNull();
  });

  it("rejects a missing / blank title", () => {
    expect(validateTaskInput({}).ok).toBe(false);
    expect(validateTaskInput({ title: "   " }).ok).toBe(false);
    expect(validateTaskInput({ title: 42 }).ok).toBe(false);
  });

  it("rejects a title over 200 characters", () => {
    expect(validateTaskInput({ title: "x".repeat(201) }).ok).toBe(false);
    expect(validateTaskInput({ title: "x".repeat(200) }).ok).toBe(true);
  });

  it("rejects unknown status / priority values", () => {
    expect(validateTaskInput({ title: "t", status: "archived" }).ok).toBe(false);
    expect(validateTaskInput({ title: "t", priority: "critical" }).ok).toBe(false);
    // …and accepts every documented enum member.
    for (const status of TASK_STATUSES) {
      expect(validateTaskInput({ title: "t", status }).ok).toBe(true);
    }
    for (const priority of TASK_PRIORITIES) {
      expect(validateTaskInput({ title: "t", priority }).ok).toBe(true);
    }
  });

  it("rejects malformed UUIDs but accepts canonical ones", () => {
    expect(
      validateTaskInput({ title: "t", contact_id: "not-a-uuid" }).ok,
    ).toBe(false);
    expect(
      validateTaskInput({ title: "t", contact_id: "123e4567-e89b-12d3-a456-426614174000" }).ok,
    ).toBe(true);
    // Empty string / null are the "no link" sentinels.
    expect(validateTaskInput({ title: "t", contact_id: "" }).ok).toBe(true);
    expect(validateTaskInput({ title: "t", deal_id: null }).ok).toBe(true);
  });

  it("rejects unparseable and out-of-range dates", () => {
    expect(validateTaskInput({ title: "t", due_at: "tomorrow" }).ok).toBe(false);
    expect(validateTaskInput({ title: "t", due_at: "1970-01-01T00:00:00Z" }).ok).toBe(false);
    expect(validateTaskInput({ title: "t", due_at: "2999-01-01T00:00:00Z" }).ok).toBe(false);
    expect(validateTaskInput({ title: "t", due_at: "2027-06-01T09:30:00Z" }).ok).toBe(true);
  });

  it("normalises dates to canonical UTC ISO", () => {
    const res = validateTaskInput({
      title: "t",
      due_at: "2027-06-01T12:30:00+03:00",
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.due_at).toBe("2027-06-01T09:30:00.000Z");
  });

  it("drops unknown keys instead of forwarding them", () => {
    const res = validateTaskInput({
      title: "t",
      account_id: "someone-elses-account",
      created_by: "spoofed",
      isAdmin: true,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).not.toHaveProperty("account_id");
    expect(res.value).not.toHaveProperty("created_by");
    expect(res.value).not.toHaveProperty("isAdmin");
  });

  it("rejects non-object bodies", () => {
    expect(validateTaskInput(null).ok).toBe(false);
    expect(validateTaskInput([]).ok).toBe(false);
    expect(validateTaskInput("title").ok).toBe(false);
  });
});

describe("validateTaskInput — update (partial: true)", () => {
  it("allows an empty patch", () => {
    const res = validateTaskInput({}, { partial: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({});
  });

  it("only includes provided fields", () => {
    const res = validateTaskInput({ status: "done" }, { partial: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toEqual({ status: "done" });
    expect(res.value).not.toHaveProperty("title");
  });

  it("still rejects provided-but-invalid fields", () => {
    expect(validateTaskInput({ title: "" }, { partial: true }).ok).toBe(false);
    expect(validateTaskInput({ status: "nope" }, { partial: true }).ok).toBe(false);
  });

  it("treats null due_at as clearing the reminder", () => {
    const res = validateTaskInput({ due_at: null }, { partial: true });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.due_at).toBeNull();
  });
});
