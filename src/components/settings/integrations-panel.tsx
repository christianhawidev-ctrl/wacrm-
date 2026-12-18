"use client";

// ============================================================
// IntegrationsPanel — Settings → Integration Hub
//
// Admin+ manages outbound connections (gated here + on the
// /api/integrations routes + RLS). Members can see the roster
// (names/kinds/status only) so they know what the workspace is
// wired to; secrets never leave the server.
//
// NOTE (product honesty): connection rows and the secure storage /
// test endpoint are implemented and unit-tested, but no third-party
// connector (accounting, payment, ERP, …) is shipped as live code in
// V1. They are registered as connection kinds only.
// ============================================================

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Activity,
  Loader2,
  PlugZap,
  Plus,
  RefreshCw,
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
  "rest",
  "webhook",
  "email",
  "accounting",
  "inventory",
  "payment",
  "ecommerce",
  "calendar",
  "erp",
  "whatsapp",
  "other",
];
const AUTH_TYPES = ["none", "basic", "bearer", "api_key"];

interface Connection {
  id: string;
  name: string;
  kind: string;
  base_url: string | null;
  auth_type: string;
  secret_hint: string | null;
  status: "active" | "disabled";
  last_test_at: string | null;
  last_test_ok: boolean | null;
  last_error: string | null;
  created_at: string;
}

export function IntegrationsPanel() {
  const { canEditSettings } = useAuth();
  const isAdmin = canEditSettings;

  const [items, setItems] = useState<Connection[]>([]);
  const [loading, setLoading] = useState(true);
  const [testing, setTesting] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);

  async function load() {
    const res = await fetch("/api/integrations");
    setLoading(false);
    if (!res.ok) {
      toast.error("Could not load integrations");
      return;
    }
    const json = (await res.json()) as { connections: Connection[] };
    setItems(json.connections);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await fetch("/api/integrations");
      setLoading(false);
      if (!res.ok) {
        toast.error("Could not load integrations");
        return;
      }
      const json = (await res.json()) as { connections: Connection[] };
      if (active) setItems(json.connections);
    })();
    return () => {
      active = false;
    };
  }, []);

  async function test(id: string) {
    setTesting(id);
    const res = await fetch(`/api/integrations/${id}/test`, { method: "HEAD" });
    setTesting(null);
    if (res.ok) {
      toast.success("Connection test passed");
    } else {
      toast.error("Connection test failed — see audit trail for detail");
    }
    void load();
  }

  async function setStatus(id: string, status: "active" | "disabled") {
    const res = await fetch(`/api/integrations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) toast.error("Could not update connection");
    void load();
  }

  async function remove(id: string) {
    const res = await fetch(`/api/integrations/${id}`, { method: "DELETE" });
    if (!res.ok) toast.error("Could not delete connection");
    else toast.success("Connection removed");
    void load();
  }

  return (
    <div>
      <SettingsPanelHead
        title="Integration Hub"
        description="Securely connect approved external systems. Credentials are encrypted and never returned to the browser. Connections are tested through an SSRF-guarded endpoint."
        action={
          isAdmin ? (
            <Button onClick={() => setCreateOpen(true)} disabled={createOpen}>
              <Plus className="h-4 w-4" /> New connection
            </Button>
          ) : null
        }
      />

      {createOpen ? (
        <CreateConnection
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
              No connections yet. Add a WhatsApp, email, REST, or webhook
              integration to get started.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((c) => (
                <li key={c.id} className="flex items-center gap-3 p-4">
                  <PlugZap className="h-5 w-5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{c.name}</span>
                      <Badge variant={c.status === "active" ? "default" : "secondary"}>
                        {c.status}
                      </Badge>
                    </div>
                    <p className="truncate text-xs text-muted-foreground">
                      {c.kind} · {c.base_url ?? "—"}
                      {c.secret_hint ? ` · token ${c.secret_hint}` : ""}
                    </p>
                    {c.last_test_at ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        Test {c.last_test_ok ? "passed" : "failed"} ·{" "}
                        {new Date(c.last_test_at).toLocaleString()}
                      </p>
                    ) : null}
                  </div>
                  {isAdmin ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Test connection"
                        disabled={testing === c.id}
                        onClick={() => test(c.id)}
                      >
                        {testing === c.id ? (
                          <Loader2 className="h-4 w-4 animate-spin" />
                        ) : (
                          <Activity className="h-4 w-4" />
                        )}
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title={c.status === "active" ? "Disable" : "Enable"}
                        onClick={() =>
                          setStatus(c.id, c.status === "active" ? "disabled" : "active")
                        }
                      >
                        <RefreshCw className="h-4 w-4" />
                      </Button>
                      <Button
                        size="icon"
                        variant="ghost"
                        title="Delete"
                        onClick={() => remove(c.id)}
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

function CreateConnection({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    name: "",
    kind: "rest",
    base_url: "",
    auth_type: "bearer",
    secret: "",
  });

  async function submit() {
    setBusy(true);
    const res = await fetch("/api/integrations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: form.name,
        kind: form.kind,
        base_url: form.base_url,
        auth_type: form.auth_type,
        secret: form.auth_type === "none" ? null : form.secret,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not create connection");
      return;
    }
    toast.success("Connection created");
    onDone();
  }

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="text-base">New connection</CardTitle>
        <CardDescription>
          Base URL must be https and resolve to a public address. Tokens are
          encrypted at rest.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label className="text-muted-foreground">Name</Label>
          <Input
            value={form.name}
            maxLength={80}
            onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))}
            placeholder="e.g. Production WhatsApp"
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label className="text-muted-foreground">Kind</Label>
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
            <Label className="text-muted-foreground">Auth type</Label>
            <Select
              value={form.auth_type}
              onValueChange={(v) => setForm((f) => ({ ...f, auth_type: v as string }))}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {AUTH_TYPES.map((a) => (
                  <SelectItem key={a} value={a}>
                    {a}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Base URL</Label>
          <Input
            value={form.base_url}
            onChange={(e) => setForm((f) => ({ ...f, base_url: e.target.value }))}
            placeholder="https://api.example.com"
          />
        </div>
        {form.auth_type !== "none" ? (
          <div className="space-y-2">
            <Label className="text-muted-foreground">Secret / token</Label>
            <Input
              type="password"
              value={form.secret}
              onChange={(e) => setForm((f) => ({ ...f, secret: e.target.value }))}
              placeholder="••••••••"
            />
          </div>
        ) : null}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null} Create
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
