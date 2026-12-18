"use client";

// ============================================================
// PrivacyPanel — Settings → Privacy & Trust Centre
//
// Any agent+ can file a data-subject request (access / deletion /
// correction / objection). Admins advance its status. There is no
// delete path — requests are retained as compliance evidence (DB
// policy removes the DELETE privilege entirely).
//
// NOTE (product honesty): the request workflow, retention, and audit
// are implemented and enforceable. Jurisdiction-specific templates
// (Kenya / EU / UK / US) are configurable scaffolding, not legal
// advice — see docs/leadflow/privacy.md. No jurisdiction is marked
// production-approved without legal review.
// ============================================================

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Fingerprint, Loader2, Plus } from "lucide-react";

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

const KINDS = ["access", "deletion", "correction", "objection"];
const STATUS_FLOW: Record<string, string[]> = {
  pending: ["in_progress", "completed", "rejected"],
  in_progress: ["completed", "rejected"],
  completed: [],
  rejected: ["pending"],
};

interface Request {
  id: string;
  kind: string;
  subject_name: string | null;
  subject_email: string | null;
  status: string;
  created_at: string;
}

export function PrivacyPanel() {
  const { canEditSettings } = useAuth();
  const isAdmin = canEditSettings;

  const [items, setItems] = useState<Request[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);

  async function load() {
    const res = await fetch("/api/privacy/requests");
    setLoading(false);
    if (!res.ok) {
      toast.error("Could not load privacy requests");
      return;
    }
    const json = (await res.json()) as { requests: Request[] };
    setItems(json.requests);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const res = await fetch("/api/privacy/requests");
      setLoading(false);
      if (!res.ok) {
        toast.error("Could not load privacy requests");
        return;
      }
      const json = (await res.json()) as { requests: Request[] };
      if (active) setItems(json.requests);
    })();
    return () => {
      active = false;
    };
  }, []);

  async function advance(id: string, status: string) {
    const res = await fetch(`/api/privacy/requests/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    });
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not update request");
    } else {
      toast.success("Request updated");
    }
    void load();
  }

  return (
    <div>
      <SettingsPanelHead
        title="Privacy & Trust Centre"
        description="Data-subject requests, consent, and processing records. Requests are kept as compliance evidence and cannot be deleted."
        action={
          <Button onClick={() => setCreateOpen(true)} disabled={createOpen}>
            <Plus className="h-4 w-4" /> New request
          </Button>
        }
      />

      {createOpen ? (
        <CreateRequest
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
              No data-subject requests yet.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {items.map((r) => (
                <li key={r.id} className="p-4">
                  <div className="flex items-center gap-2">
                    <span className="font-medium">{r.kind}</span>
                    <Badge
                      variant={
                        r.status === "completed"
                          ? "default"
                          : r.status === "rejected"
                            ? "destructive"
                            : "secondary"
                      }
                    >
                      {r.status}
                    </Badge>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {new Date(r.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {r.subject_name ?? "Unnamed subject"}
                    {r.subject_email ? ` · ${r.subject_email}` : ""}
                  </p>
                  {isAdmin && STATUS_FLOW[r.status]?.length ? (
                    <div className="mt-2 flex flex-wrap gap-2">
                      {STATUS_FLOW[r.status].map((s) => (
                        <Button
                          key={s}
                          size="sm"
                          variant="outline"
                          onClick={() => advance(r.id, s)}
                        >
                          Mark {s}
                        </Button>
                      ))}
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

function CreateRequest({
  onDone,
  onCancel,
}: {
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    kind: "access",
    subject_name: "",
    subject_email: "",
    notes: "",
  });

  async function submit() {
    setBusy(true);
    const res = await fetch("/api/privacy/requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: form.kind,
        subject_name: form.subject_name || null,
        subject_email: form.subject_email || null,
        notes: form.notes || null,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not file request");
      return;
    }
    toast.success("Request filed");
    onDone();
  }

  return (
    <Card className="mb-4">
      <CardHeader>
        <CardTitle className="text-base">New data-subject request</CardTitle>
        <CardDescription>
          Record a request for access, correction, deletion, or objection to
          processing.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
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
          <Label className="text-muted-foreground">Subject name (optional)</Label>
          <Input
            value={form.subject_name}
            maxLength={200}
            onChange={(e) => setForm((f) => ({ ...f, subject_name: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Subject email (optional)</Label>
          <Input
            type="email"
            value={form.subject_email}
            maxLength={320}
            onChange={(e) => setForm((f) => ({ ...f, subject_email: e.target.value }))}
          />
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Notes (optional)</Label>
          <Input
            value={form.notes}
            maxLength={4000}
            onChange={(e) => setForm((f) => ({ ...f, notes: e.target.value }))}
          />
        </div>
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={busy}>
            <Fingerprint className="h-4 w-4" /> File request
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
