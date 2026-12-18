"use client";

// ============================================================
// DevicesPanel — Settings → Devices (hardware connector registry)
//
// Agent+ can *register* a device (it lands `pending` and grants
// nothing). Admin+ approves / revokes / deletes. The one-time device
// key returned on creation is shown exactly once.
//
// NOTE (product honesty): the registry, approval lifecycle, and
// cryptographic key handling are implemented + unit-tested in V1. The
// local gateway / connector protocol that consumes approved devices is
// designed but not shipped as live code.
// ============================================================

import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  HardDrive,
  Loader2,
  Plus,
  ShieldX,
  Trash2,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";
import { SettingsPanelHead } from "./settings-panel-head";

const KINDS = [
  "scanner",
  "receipt_printer",
  "label_printer",
  "pos_terminal",
  "workstation",
  "gateway",
  "other",
];

interface Device {
  id: string;
  name: string;
  kind: string;
  status: "pending" | "approved" | "revoked";
  last_seen_at: string | null;
  created_at: string;
}

export function DevicesPanel() {
  const { canEditSettings, accountRole } = useAuth();
  const isAdmin = canEditSettings;
  const canRegister = accountRole === "admin" || accountRole === "agent" || accountRole === "owner";

  const [items, setItems] = useState<Device[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  async function load() {
    const res = await fetch("/api/devices");
    setLoading(false);
    if (!res.ok) {
      toast.error("Could not load devices");
      return;
    }
    const json = (await res.json()) as { devices: Device[] };
    setItems(json.devices);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await fetch("/api/devices");
      setLoading(false);
      if (!res.ok) {
        toast.error("Could not load devices");
        return;
      }
      const json = (await res.json()) as { devices: Device[] };
      if (active) setItems(json.devices);
    })();
    return () => {
      active = false;
    };
  }, []);

  async function act(id: string, action: "approve" | "revoke") {
    const res = await fetch(`/api/devices/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action }),
    });
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Action failed");
    } else {
      toast.success(action === "approve" ? "Device approved" : "Device revoked");
    }
    void load();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/devices/${id}`, { method: "DELETE" });
    if (!res.ok) toast.error("Could not delete device");
    else toast.success("Device deleted");
    void load();
  }

  return (
    <div>
      <SettingsPanelHead
        title="Devices"
        description="Register authorised hardware — scanners, printers, POS terminals, workstations. Each device needs owner approval before it can connect, and can be revoked instantly."
        action={
          canRegister ? (
            <Button onClick={() => setCreateOpen(true)} disabled={createOpen}>
              <Plus className="h-4 w-4" /> Register device
            </Button>
          ) : null
        }
      />

      {createOpen ? (
        <RegisterDevice
          onDone={() => {
            setCreateOpen(false);
            void load();
          }}
          onCancel={() => setCreateOpen(false)}
        />
      ) : null}

      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : items.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground">
              No devices registered.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((d) => (
                <li key={d.id} className="flex items-center gap-3 p-4">
                  <HardDrive className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{d.name}</span>
                      <Badge
                        variant={
                          d.status === "approved"
                            ? "default"
                            : d.status === "pending"
                              ? "secondary"
                              : "destructive"
                        }
                      >
                        {d.status}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {d.kind}
                      {d.last_seen_at
                        ? ` · last seen ${new Date(d.last_seen_at).toLocaleString()}`
                        : ""}
                    </p>
                  </div>
                  {isAdmin ? (
                    <div className="flex shrink-0 items-center gap-1">
                      {d.status === "pending" ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Approve"
                          onClick={() => act(d.id, "approve")}
                        >
                          <Check className="h-4 w-4" />
                        </Button>
                      ) : null}
                      {d.status !== "revoked" ? (
                        <Button
                          size="icon"
                          variant="ghost"
                          title="Revoke"
                          onClick={() => act(d.id, "revoke")}
                        >
                          <ShieldX className="h-4 w-4" />
                        </Button>
                      ) : null}
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Delete"
                        onClick={() => remove(d.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          )}
        </CardContent>
      </Card>
    </div>
  );
}

function RegisterDevice({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState<string | null>(null);
  const [form, setForm] = useState({ name: "", kind: "scanner", fingerprint: "" });

  async function submit() {
    setBusy(true);
    const res = await fetch("/api/devices", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name,
        kind: form.kind,
        public_fingerprint: form.fingerprint || null,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not register device");
      return;
    }
    const json = (await res.json()) as { device_key?: string };
    setKey(json.device_key ?? null);
  }

  if (key) {
    return (
      <Card className="mb-4 border-emerald-600/40">
        <CardHeader>
          <CardTitle className="text-base">Device registered</CardTitle>
          <CardDescription>
            Copy this key now. It is shown only once and cannot be recovered.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-3">
          <code className="block break-all rounded-md bg-muted p-3 text-sm">
            {key}
          </code>
          <div className="flex justify-end">
            <Button onClick={onDone}>Done</Button>
          </div>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="text-base">Register device</CardTitle>
        <CardDescription>
          The device will start in a pending state until an admin approves it.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label className="text-muted-foreground">Name</Label>
          <Input
            value={form.name}
            maxLength={80}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Front desk scanner"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Type</Label>
          <Select
            value={form.kind}
            onValueChange={(v) => setForm((f) => ({ ...f, kind: v as string }))}
          >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {KINDS.map((k) => (
                <SelectItem key={k} value={k}>
                  {k}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Public fingerprint (optional)</Label>
          <Input
            value={form.fingerprint}
            maxLength={200}
            onChange={(e) => setForm((f) => ({ ...f, fingerprint: e.target.value }))}
            placeholder="e.g. sha256:ab12…"
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Register
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
