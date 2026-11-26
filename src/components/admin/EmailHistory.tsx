"use client";

import { ChevronDown } from "lucide-react";
import { useState } from "react";
import { STATUS_HINT, STATUS_LABEL, STATUS_TONE, isEmailStatus } from "@/lib/email-status";

export type SentEmail = {
  id: number;
  to_email: string;
  to_name: string;
  template: string;
  subject: string;
  status: string;
  error: string;
  sent_by: string;
  provider_id: string;
  created_at: string;
  updated_at: string;
};

export function EmailHistory({ rows }: { rows: SentEmail[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const [filter, setFilter] = useState("all");

  const shown = rows.filter((r) => filter === "all" || r.status === filter);
  const states = Array.from(new Set(rows.map((r) => r.status)));

  if (rows.length === 0)
    return (
      <p className="mt-10 rounded-2xl border border-dashed border-line p-10 text-center text-muted">
        No emails sent yet. Open an applicant in <span className="text-fg">Applications</span> and press Email.
      </p>
    );

  return (
    <div className="mt-8">
      <div className="flex flex-wrap items-center gap-2">
        <select className="admin-input max-w-[220px]" value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="all">All statuses</option>
          {states.map((s) => (
            <option key={s} value={s}>
              {isEmailStatus(s) ? STATUS_LABEL[s] : s}
            </option>
          ))}
        </select>
        <span className="ml-auto font-mono text-xs text-dim">
          {shown.length} of {rows.length}
        </span>
      </div>

      <div className="mt-4 space-y-2">
        {shown.map((r) => {
          const status = isEmailStatus(r.status) ? r.status : "queued";
          const isOpen = open === r.id;
          return (
            <div key={r.id} className="rounded-2xl border border-line bg-bg-2">
              <button onClick={() => setOpen(isOpen ? null : r.id)} className="flex w-full items-center gap-3 p-4 text-left">
                <ChevronDown className={`h-4 w-4 shrink-0 text-dim transition ${isOpen ? "rotate-180" : ""}`} />
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{r.subject}</div>
                  <div className="truncate text-xs text-dim">
                    {r.to_name} · {r.to_email} · {new Date(r.created_at).toLocaleString()}
                  </div>
                </div>
                <span
                  title={STATUS_HINT[status]}
                  className={`shrink-0 rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase ${STATUS_TONE[status]}`}
                >
                  {STATUS_LABEL[status]}
                </span>
              </button>
              {isOpen && (
                <dl className="grid gap-2 border-t border-line p-4 text-sm sm:grid-cols-2">
                  <Fact k="What this status means" v={STATUS_HINT[status]} />
                  <Fact k="Template" v={r.template} />
                  <Fact k="Sent by" v={r.sent_by || "—"} />
                  <Fact k="Last update" v={new Date(r.updated_at).toLocaleString()} />
                  <Fact k="Resend id" v={r.provider_id || "—"} />
                  {r.error && <Fact k="Error" v={r.error} tone="text-danger" />}
                </dl>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

const Fact = ({ k, v, tone = "text-fg/85" }: { k: string; v: string; tone?: string }) => (
  <div className="flex gap-2">
    <dt className="shrink-0 text-dim">{k}:</dt>
    <dd className={`min-w-0 break-words ${tone}`}>{v}</dd>
  </div>
);
