"use client";

// ============================================================
// AuditPanel — Settings → Audit trail
//
// Admin+ view of the append-only audit log (`audit_events`). The
// server enforces the read permission (`audit.read`) and RLS
// independently restricts the rows to this account, so a member can
// never read another account's events.
// ============================================================

import { useEffect, useState } from "react";
import { History, Loader2 } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { useAuth } from "@/hooks/use-auth";
import { SettingsPanelHead } from "./settings-panel-head";

interface AuditEvent {
  id: string;
  actor_label: string | null;
  action: string;
  target_type: string | null;
  metadata: Record<string, unknown> | null;
  created_at: string;
}

export function AuditPanel() {
  const { canEditSettings } = useAuth();
  const isAdmin = canEditSettings;

  const [events, setEvents] = useState<AuditEvent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch("/api/audit?limit=100");
      if (!res.ok) {
        if (alive) setLoading(false);
        return;
      }
      const json = (await res.json()) as { events: AuditEvent[] };
      if (alive) {
        setEvents(json.events);
        setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  if (!isAdmin) {
    return (
      <div>
        <SettingsPanelHead title="Audit trail" />
        <Card>
          <CardContent className="p-6 text-sm text-muted-foreground">
            The audit trail is available to administrators only.
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div>
      <SettingsPanelHead
        title="Audit trail"
        description="Security-relevant actions across this workspace. This log is append-only and retained for compliance evidence."
      />
      <Card>
        <CardContent className="p-0">
          {loading ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : events.length === 0 ? (
            <div className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
              <History className="h-4 w-4" /> No audit events recorded yet.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {events.map((e) => (
                <li key={e.id} className="p-4">
                  <div className="flex items-center gap-2">
                    <Badge variant="outline" className="font-mono text-xs">
                      {e.action}
                    </Badge>
                    <span className="text-sm">
                      {e.actor_label ?? "system"}
                    </span>
                    <span className="ml-auto text-xs text-muted-foreground">
                      {new Date(e.created_at).toLocaleString()}
                    </span>
                  </div>
                  {e.metadata && Object.keys(e.metadata).length ? (
                    <pre className="mt-1 overflow-x-auto rounded-md bg-muted p-2 text-xs text-muted-foreground">
                      {JSON.stringify(e.metadata)}
                    </pre>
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
