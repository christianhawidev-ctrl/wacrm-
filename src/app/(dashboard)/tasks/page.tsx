"use client";

// ============================================================
// Tasks — Tasks & reminders (LeadFlow Universal CRM)
//
// Client UI over /api/tasks. Reads any member (viewer+); creates /
// edits / deletes require agent+ (the API enforces tasks.write and
// the creator-vs-tasks.delete.any rule, so the client gating here
// is UX only). Authorisation is always re-checked server-side.
// ============================================================

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  Check,
  ListTodo,
  Loader2,
  Plus,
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
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useAuth } from "@/hooks/use-auth";

interface Task {
  id: string;
  title: string;
  description: string | null;
  status: "open" | "in_progress" | "done";
  priority: "low" | "normal" | "high" | "urgent";
  due_at: string | null;
  contact_id: string | null;
  deal_id: string | null;
  assignee_id: string | null;
  created_by: string;
  created_at: string;
}

interface Member {
  user_id: string;
  full_name: string;
  role: string;
}

const STATUSES: Task["status"][] = ["open", "in_progress", "done"];
const PRIORITIES: Task["priority"][] = ["low", "normal", "high", "urgent"];

function fmtDue(iso: string | null): string {
  if (!iso) return "—";
  const d = new Date(iso);
  return d.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function TasksPage() {
  const { accountRole, user } = useAuth();
  const canWrite = accountRole === "admin" || accountRole === "agent" || accountRole === "owner";

  const [tasks, setTasks] = useState<Task[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  const [filterStatus, setFilterStatus] = useState<string>("all");
  const [filterAssignee, setFilterAssignee] = useState<string>("all");
  const [filterDue, setFilterDue] = useState<string>("all");

  const [createOpen, setCreateOpen] = useState(false);

  async function loadTasks() {
    const params = new URLSearchParams();
    if (filterStatus !== "all") params.set("status", filterStatus);
    if (filterAssignee !== "all") params.set("assignee", filterAssignee);
    if (filterDue !== "all") params.set("due", filterDue);
    const res = await fetch(`/api/tasks?${params.toString()}`);
    setLoading(false);
    if (!res.ok) {
      toast.error("Could not load tasks");
      return;
    }
    const json = (await res.json()) as { tasks: Task[] };
    setTasks(json.tasks);
  }

  useEffect(() => {
    let active = true;
    (async () => {
      const params = new URLSearchParams();
      if (filterStatus !== "all") params.set("status", filterStatus);
      if (filterAssignee !== "all") params.set("assignee", filterAssignee);
      if (filterDue !== "all") params.set("due", filterDue);
      const res = await fetch(`/api/tasks?${params.toString()}`);
      setLoading(false);
      if (!res.ok) {
        toast.error("Could not load tasks");
        return;
      }
      const json = (await res.json()) as { tasks: Task[] };
      if (active) setTasks(json.tasks);
    })();
    return () => {
      active = false;
    };
  }, [filterStatus, filterAssignee, filterDue]);

  useEffect(() => {
    fetch("/api/account/members")
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => setMembers(j?.members ?? []))
      .catch(() => setMembers([]));
  }, []);

  const memberName = (id: string | null) =>
    id ? (members.find((m) => m.user_id === id)?.full_name || "Assigned") : "Unassigned";

  async function toggleStatus(t: Task) {
    const next: Task["status"] = t.status === "done" ? "open" : "done";
    setBusy(t.id);
    const res = await fetch(`/api/tasks/${t.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status: next }),
    });
    setBusy(null);
    if (!res.ok) toast.error("Could not update task");
    else void loadTasks();
  }

  async function remove(t: Task) {
    setBusy(t.id);
    const res = await fetch(`/api/tasks/${t.id}`, { method: "DELETE" });
    setBusy(null);
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not delete task");
    } else {
      toast.success("Task deleted");
      void loadTasks();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-foreground">
            <ListTodo className="h-6 w-6" /> Tasks
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Follow-ups, reminders and assignments for your team.
          </p>
        </div>
        {canWrite ? (
          <Button onClick={() => setCreateOpen(true)} disabled={createOpen}>
            <Plus className="h-4 w-4" /> New task
          </Button>
        ) : null}
      </div>

      <Card>
        <CardContent className="flex flex-wrap items-end gap-3 p-4">
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Status</Label>
            <Select value={filterStatus} onValueChange={(v) => setFilterStatus(v as string)}>
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All</SelectItem>
                {STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {s}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Assignee</Label>
            <Select value={filterAssignee} onValueChange={(v) => setFilterAssignee(v as string)}>
              <SelectTrigger className="w-40">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Everyone</SelectItem>
                <SelectItem value="me">Assigned to me</SelectItem>
                <SelectItem value="unassigned">Unassigned</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1">
            <Label className="text-xs text-muted-foreground">Due</Label>
            <Select value={filterDue} onValueChange={(v) => setFilterDue(v as string)}>
              <SelectTrigger className="w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Any time</SelectItem>
                <SelectItem value="overdue">Overdue</SelectItem>
                <SelectItem value="today">Today</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </CardContent>
      </Card>

      {createOpen ? (
        <CreateTask
          members={members}
          defaultAssignee={user?.id ?? ""}
          onDone={() => {
            setCreateOpen(false);
            void loadTasks();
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
          ) : tasks.length === 0 ? (
            <div className="p-6 text-sm text-muted-foreground">
              No tasks match these filters.
            </div>
          ) : (
            <ul className="divide-y divide-border">
              {tasks.map((t) => (
                <li key={t.id} className="flex items-start gap-3 p-4">
                  <button
                    type="button"
                    disabled={!canWrite || busy === t.id}
                    onClick={() => toggleStatus(t)}
                    title={t.status === "done" ? "Reopen" : "Mark done"}
                    className="mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded border border-border text-emerald-600 disabled:opacity-50"
                  >
                    {t.status === "done" ? <Check className="h-3.5 w-3.5" /> : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={
                          t.status === "done"
                            ? "font-medium line-through text-muted-foreground"
                            : "font-medium"
                        }
                      >
                        {t.title}
                      </span>
                      <Badge variant="outline" className="text-xs">
                        {t.priority}
                      </Badge>
                      {t.status !== "done" ? (
                        <Badge variant="secondary" className="text-xs">
                          {t.status}
                        </Badge>
                      ) : null}
                    </div>
                    {t.description ? (
                      <p className="mt-1 text-sm text-muted-foreground">{t.description}</p>
                    ) : null}
                    <p className="mt-1 text-xs text-muted-foreground">
                      {memberName(t.assignee_id)} · due {fmtDue(t.due_at)}
                    </p>
                  </div>
                  {canWrite ? (
                    <Button
                      size="icon"
                      variant="ghost"
                      title="Delete"
                      disabled={busy === t.id}
                      onClick={() => remove(t)}
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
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

function CreateTask({
  members,
  defaultAssignee,
  onDone,
  onCancel,
}: {
  members: Member[];
  defaultAssignee: string;
  onDone: () => void;
  onCancel: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    title: "",
    description: "",
    priority: "normal" as Task["priority"],
    due_at: "",
    assignee_id: defaultAssignee || "none",
  });

  async function submit() {
    if (!form.title.trim()) {
      toast.error("Title is required");
      return;
    }
    setBusy(true);
    const assigneeId = form.assignee_id === "none" ? null : form.assignee_id;
    const res = await fetch("/api/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        title: form.title,
        description: form.description || null,
        priority: form.priority,
        due_at: form.due_at ? new Date(form.due_at).toISOString() : null,
        assignee_id: assigneeId,
      }),
    });
    setBusy(false);
    if (!res.ok) {
      const e = (await res.json().catch(() => null)) as { error?: string } | null;
      toast.error(e?.error ?? "Could not create task");
      return;
    }
    toast.success("Task created");
    onDone();
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">New task</CardTitle>
        <CardDescription>Assign it to a team member and set a due date.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label className="text-muted-foreground">Title</Label>
          <Input
            value={form.title}
            maxLength={200}
            onChange={(e) => setForm((f) => ({ ...f, title: e.target.value }))}
            placeholder="e.g. Call back Acme Ltd about proposal"
          />
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Description (optional)</Label>
          <Textarea
            value={form.description}
            maxLength={4000}
            onChange={(e) => setForm((f) => ({ ...f, description: e.target.value }))}
          />
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-2">
            <Label className="text-muted-foreground">Priority</Label>
              <Select
              value={form.priority}
              onValueChange={(v) => setForm((f) => ({ ...f, priority: v as Task["priority"] }))}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {PRIORITIES.map((p) => (
                  <SelectItem key={p} value={p}>
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label className="text-muted-foreground">Due (optional)</Label>
            <Input
              type="datetime-local"
              value={form.due_at}
              onChange={(e) => setForm((f) => ({ ...f, due_at: e.target.value }))}
            />
          </div>
        </div>
        <div className="space-y-2">
          <Label className="text-muted-foreground">Assignee</Label>
              <Select
                value={form.assignee_id}
                onValueChange={(v) => setForm((f) => ({ ...f, assignee_id: v as string }))}
              >
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="none">Unassigned</SelectItem>
              {members.map((m) => (
                <SelectItem key={m.user_id} value={m.user_id}>
                  {m.full_name || m.role}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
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
