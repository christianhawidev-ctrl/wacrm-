# LeadFlow — Hardware Connectors (Device Gateway)

The Device Gateway lets a LeadFlow account register trusted **physical
hardware** — barcode scanners, receipt printers, label printers, POS
terminals, and workstations — and control their access from one place.
The schema, credential model, and approval flow are implemented and
shipped; the **runtime gateway daemon that devices actually talk to is
designed but not yet implemented** in this release. This document
describes both the shipped model and the intended protocol, so
operators and integrators can plan around it.

## Schema (`device_registrations`, migration `074`)

- `device_key_hash` — **SHA-256** of the device key. The plaintext is
  shown exactly once at registration and never stored.
- `name`, `kind` — one of `barcode_scanner`, `receipt_printer`,
  `label_printer`, `pos_terminal`, `workstation`.
- `status` — `pending` → `approved` | `revoked`.
- optional public-key / factory fingerprint for pinning.

## Lifecycle

```
 register (returns key ONCE, status=pending)
        │
        ▼
   pending ──approve──▶ approved ──revoke──▶ revoked
        │                                      │
        └──────────────────────────────────────┘
              (revoked devices cannot reconnect)
```

- Any **agent+** user may register a device (`/api/devices`, POST).
- Approval / revocation requires `devices.manage` (admin/owner) via
  `PATCH /api/devices/[id]`.
- Deletion also requires `devices.manage`.
- Listing is available to agent+ (RLS-scoped to the account).

## Intended gateway protocol (not yet implemented)

The planned runtime works as follows:

1. **Registration.** The device/agent generates a key, sends
   `device_key_hash` to `/api/devices`. The API returns the plaintext
   key once. The device stores it securely (e.g. TPM / secure
   enclave).
2. **Challenge.** On connect, the gateway issues a nonce. The device
   signs it with its key; the gateway verifies the hash before
   admitting the device. Revoked devices fail the check and are
   dropped.
3. **Scoped actions.** Approved devices receive only the capabilities
   their `kind` implies (e.g. a `barcode_scanner` pushes scan events;
   a `receipt_printer` accepts print jobs). The gateway enforces
   capabilities server-side — the device cannot widen them.
4. **Local-first.** Devices are expected to live on the operator's
   own network. The gateway should **only** accept connections from
   approved device keys; it must never be exposed to the public
   internet without the same URL guard and auth used elsewhere
   (see [security.md](./security.md)).

## Security notes

- Only the hash is persisted; a database breach cannot yield usable
  device keys.
- Approval is explicit and human-gated — no device connects without an
  owner/admin decision.
- Treat the gateway host like any internal service: bind it to the
  local network, require device-key auth, and keep it off public
  ingress.

> **Status:** shipping the data model + management API now; the
> live gateway daemon is roadmap. Do not depend on device connectivity
> in production until the runtime is released.
