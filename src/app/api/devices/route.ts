// ============================================================
// /api/devices — hardware connector registry
//
//   GET  — list registered devices (member+).
//   POST — register a device (agent+). Returns the opaque
//          `device_key` EXACTLY ONCE; only its SHA-256 hash is
//          stored. Devices start `pending` — an admin must approve
//          before the key grants anything.
//
// No device protocol is implemented here: this is the registry +
// lifecycle foundation (see docs/leadflow/hardware-connectors.md).
// ============================================================

import crypto from "node:crypto";
import { NextResponse } from "next/server";

import { requireRole, toErrorResponse } from "@/lib/auth/account";
import { recordAuditEvent } from "@/lib/audit/record";
import {
  checkRateLimit,
  rateLimitResponse,
  RATE_LIMITS,
} from "@/lib/rate-limit";

const SAFE_COLUMNS =
  "id, name, kind, status, public_fingerprint, approved_by, approved_at, revoked_at, last_seen_at, health, created_by, created_at, updated_at";

export const DEVICE_KINDS = [
  "barcode_scanner",
  "receipt_printer",
  "label_printer",
  "pos_terminal",
  "workstation",
] as const;

function sha256(value: string): string {
  return crypto.createHash("sha256").update(value, "utf8").digest("hex");
}

export async function GET() {
  try {
    const ctx = await requireRole("viewer");
    const { data, error } = await ctx.supabase
      .from("device_registrations")
      .select(SAFE_COLUMNS)
      .eq("account_id", ctx.accountId)
      .order("created_at", { ascending: false });

    if (error) {
      console.error("[devices] list error:", error.message);
      return NextResponse.json({ error: "Failed to load devices" }, { status: 500 });
    }
    return NextResponse.json({ devices: data ?? [] });
  } catch (err) {
    return toErrorResponse(err);
  }
}

export async function POST(request: Request) {
  try {
    // Agent+ may *propose* a registration — it lands `pending` and
    // grants nothing until an admin approves it (devices.manage).
    const ctx = await requireRole("agent");

    const limit = checkRateLimit(`device:create:${ctx.userId}`, RATE_LIMITS.crud);
    if (!limit.success) return rateLimitResponse(limit);

    const body = (await request.json().catch(() => null)) as {
      name?: unknown;
      kind?: unknown;
      public_fingerprint?: unknown;
    } | null;

    if (typeof body?.name !== "string" || !body.name.trim()) {
      return NextResponse.json({ error: "name is required" }, { status: 400 });
    }
    const name = body.name.trim();
    if (name.length > 80) {
      return NextResponse.json(
        { error: "name must be at most 80 characters" },
        { status: 400 },
      );
    }
    if (
      typeof body.kind !== "string" ||
      !(DEVICE_KINDS as readonly string[]).includes(body.kind)
    ) {
      return NextResponse.json(
        { error: `kind must be one of: ${DEVICE_KINDS.join(", ")}` },
        { status: 400 },
      );
    }
    let fingerprint: string | null = null;
    if (body.public_fingerprint !== undefined && body.public_fingerprint !== null) {
      if (
        typeof body.public_fingerprint !== "string" ||
        body.public_fingerprint.length > 200
      ) {
        return NextResponse.json(
          { error: "public_fingerprint must be a string of at most 200 characters" },
          { status: 400 },
        );
      }
      fingerprint = body.public_fingerprint;
    }

    // Opaque device credential: 32 random bytes, shown once.
    const deviceKey = `lfdev_${crypto.randomBytes(32).toString("hex")}`;

    const { data, error } = await ctx.supabase
      .from("device_registrations")
      .insert({
        account_id: ctx.accountId,
        created_by: ctx.userId,
        device_key_hash: sha256(deviceKey),
        name,
        kind: body.kind,
        public_fingerprint: fingerprint,
        status: "pending",
      })
      .select(SAFE_COLUMNS)
      .single();

    if (error) {
      if (error.code === "23505") {
        return NextResponse.json(
          { error: "A device with this name already exists" },
          { status: 409 },
        );
      }
      console.error("[devices] insert error:", error.message);
      return NextResponse.json({ error: "Failed to register device" }, { status: 500 });
    }

    await recordAuditEvent(ctx, {
      action: "device.registered",
      targetType: "device",
      targetId: data.id,
      metadata: { name, kind: body.kind as string },
    });

    // device_key is returned exactly once — never persisted plaintext.
    return NextResponse.json({ device: data, device_key: deviceKey }, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
