"use client";

// ============================================================
// BusinessPanel — Settings → Business profile
//
// Edits the account's international config: country / timezone /
// industry / business size. Admin+ only (gated here and by the
// `/api/account/business` PATCH route + RLS). All persisted fields
// are workspace context, not secrets, so any member may read them.
// ============================================================

import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Building2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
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

// Curated, internationally-relevant subset. Country is only ever
// validated server-side as a 2-letter ISO-3166 code, so this list is
// a UX aid, not a security boundary.
const COUNTRIES: { code: string; label: string }[] = [
  { code: "KE", label: "Kenya" },
  { code: "UG", label: "Uganda" },
  { code: "TZ", label: "Tanzania" },
  { code: "NG", label: "Nigeria" },
  { code: "GH", label: "Ghana" },
  { code: "ZA", label: "South Africa" },
  { code: "EG", label: "Egypt" },
  { code: "GB", label: "United Kingdom" },
  { code: "IE", label: "Ireland" },
  { code: "DE", label: "Germany" },
  { code: "FR", label: "France" },
  { code: "ES", label: "Spain" },
  { code: "PT", label: "Portugal" },
  { code: "US", label: "United States" },
  { code: "CA", label: "Canada" },
  { code: "AE", label: "United Arab Emirates" },
  { code: "IN", label: "India" },
  { code: "SG", label: "Singapore" },
  { code: "AU", label: "Australia" },
];

const SIZES: { value: string; label: string }[] = [
  { value: "solo", label: "Solo / freelancer" },
  { value: "small", label: "Small (2–20)" },
  { value: "medium", label: "Medium (21–200)" },
  { value: "enterprise", label: "Enterprise (200+)" },
];

interface Business {
  country: string | null;
  timezone: string | null;
  industry: string | null;
  business_size: string | null;
  name: string | null;
}

export function BusinessPanel() {
  const { canEditSettings, accountRole } = useAuth();
  const isAdmin = canEditSettings;

  const [data, setData] = useState<Business | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState({
    country: "",
    timezone: "Africa/Nairobi",
    industry: "",
    business_size: "small",
  });

  useEffect(() => {
    let alive = true;
    (async () => {
      const res = await fetch("/api/account/business");
      if (!res.ok) {
        if (alive) {
          setLoading(false);
          toast.error("Could not load the business profile");
        }
        return;
      }
      const json = (await res.json()) as { business: Business };
      if (!alive) return;
      setData(json.business);
      setForm({
        country: json.business.country ?? "",
        timezone: json.business.timezone ?? "Africa/Nairobi",
        industry: json.business.industry ?? "",
        business_size: json.business.business_size ?? "small",
      });
      setLoading(false);
    })();
    return () => {
      alive = false;
    };
  }, []);

  const dirty =
    !data ||
    data.country !== (form.country || null) ||
    data.timezone !== form.timezone ||
    data.industry !== (form.industry.trim() || null) ||
    data.business_size !== form.business_size;

  async function save() {
    if (!isAdmin) return;
    setSaving(true);
    const res = await fetch("/api/account/business", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        country: form.country || null,
        timezone: form.timezone,
        industry: form.industry.trim() || null,
        business_size: form.business_size,
      }),
    });
    setSaving(false);
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not save the business profile");
      return;
    }
    const json = (await res.json()) as { business: Business };
    setData(json.business);
    toast.success("Business profile updated");
  }

  if (loading) {
    return (
      <Card>
        <CardContent className="flex items-center gap-2 p-6 text-sm text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading…
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
      <SettingsPanelHead
        title="Business profile"
        description="International configuration for this workspace. These values drive localisation, compliance scope, and reporting — they are not regulatory settings by themselves."
        action={
          <Button onClick={save} disabled={!isAdmin || saving || !dirty}>
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            Save changes
          </Button>
        }
      />

      <Card>
        <CardContent className="space-y-5 p-6">
          {!isAdmin ? (
            <p className="rounded-md bg-muted px-3 py-2 text-xs text-muted-foreground">
              Only administrators can edit the business profile.
            </p>
          ) : null}

          <div className="space-y-2">
            <Label className="text-muted-foreground">Country</Label>
            <Select
              value={form.country}
              onValueChange={(v) => setForm((f) => ({ ...f, country: v as string }))}
              disabled={!isAdmin}
            >
              <SelectTrigger className="w-full">
                <SelectValue placeholder="Select a country" />
              </SelectTrigger>
              <SelectContent>
                {COUNTRIES.map((c) => (
                  <SelectItem key={c.code} value={c.code}>
                    {c.label} ({c.code})
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label className="text-muted-foreground">Timezone</Label>
            <input
              value={form.timezone}
              onChange={(e) => setForm((f) => ({ ...f, timezone: e.target.value }))}
              disabled={!isAdmin}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              placeholder="Africa/Nairobi"
            />
            <p className="text-xs text-muted-foreground">
              IANA zone used to render due dates and reports (e.g. Africa/Nairobi,
              Europe/London, America/New_York).
            </p>
          </div>

          <div className="space-y-2">
            <Label className="text-muted-foreground">Industry</Label>
            <input
              value={form.industry}
              onChange={(e) => setForm((f) => ({ ...f, industry: e.target.value }))}
              disabled={!isAdmin}
              maxLength={80}
              className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
              placeholder="e.g. Retail, Logistics, Professional services"
            />
          </div>

          <div className="space-y-2">
            <Label className="text-muted-foreground">Business size</Label>
              <Select
                value={form.business_size}
                onValueChange={(v) => setForm((f) => ({ ...f, business_size: v as string }))}
                disabled={!isAdmin}
              >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {SIZES.map((s) => (
                  <SelectItem key={s.value} value={s.value}>
                    {s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
