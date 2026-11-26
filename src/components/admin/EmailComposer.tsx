"use client";

import { AlertTriangle, ArrowLeft, Check, Eye, Loader2, Send, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import {
  applicantEmailsAction,
  previewEmailAction,
  sendEmailsAction,
  type HistoryRow,
  type PreviewResult,
  type RecipientResult,
} from "@/app/admin/email-actions";
import { STATUS_LABEL, STATUS_TONE, isEmailStatus } from "@/lib/email-status";
import { TEMPLATES, templateById, type TemplateId } from "@/lib/email-templates";

export type Recipient = { applicantId: number; name: string; email: string };

type Step = "write" | "preview" | "confirm" | "done";

const chip = (status: string) => {
  const s = isEmailStatus(status) ? status : "queued";
  return { label: STATUS_LABEL[s], tone: STATUS_TONE[s] };
};

export function EmailComposer({ recipients, onClose }: { recipients: Recipient[]; onClose: () => void }) {
  const first = templateById("progress");
  const [step, setStep] = useState<Step>("write");
  const [template, setTemplate] = useState<TemplateId>("progress");
  const [subject, setSubject] = useState(first.subject);
  const [body, setBody] = useState(first.body);
  const [interviewDate, setDate] = useState("");
  const [interviewTime, setTime] = useState("");
  const [meetLink, setLink] = useState("");
  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [results, setResults] = useState<RecipientResult[] | null>(null);
  const [dryRun, setDryRun] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  // Ids are minted once per send and reused if that same send is retried, so a
  // double click can't produce two emails. A later send makes fresh ids.
  const attempts = useRef<Record<number, string> | null>(null);

  const bulk = recipients.length > 1;
  const def = templateById(template);
  const draft = { template, subject, body, interviewDate, interviewTime, meetLink };

  useEffect(() => {
    // Only shown for a single recipient, where "already emailed" is meaningful.
    if (recipients.length !== 1) return;
    let live = true;
    applicantEmailsAction(recipients[0].applicantId)
      .then((rows) => live && setHistory(rows))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [recipients]);

  function pickTemplate(id: TemplateId) {
    const t = templateById(id);
    setTemplate(id);
    setSubject(t.subject);
    setBody(t.body);
  }

  async function openPreview() {
    setError("");
    setBusy(true);
    const res = await previewEmailAction(draft, recipients[0].applicantId);
    setBusy(false);
    if (res.error) return setError(res.error);
    setPreview(res);
    setStep("preview");
  }

  async function send() {
    setError("");
    setBusy(true);
    attempts.current ??= Object.fromEntries(
      recipients.map((r) => [r.applicantId, `${r.applicantId}-${crypto.randomUUID()}`]),
    );
    const res = await sendEmailsAction({
      ...draft,
      recipients: recipients.map((r) => ({ applicantId: r.applicantId, attemptId: attempts.current![r.applicantId] })),
    });
    setBusy(false);
    if (res.error) {
      // A failed send keeps its ids so an immediate retry is the same attempt.
      return setError(res.error);
    }
    setResults(res.results ?? []);
    setDryRun(Boolean(res.dryRun));
    setStep("done");
  }

  const label = "mb-1.5 block text-xs font-medium uppercase tracking-wider text-muted";

  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center overflow-y-auto bg-black/70 p-4 backdrop-blur-sm">
      <div className="my-8 w-full max-w-3xl rounded-2xl border border-line bg-bg-2 shadow-2xl">
        <div className="flex items-center justify-between gap-4 border-b border-line p-5">
          <div>
            <h2 className="font-display text-lg font-semibold">
              {step === "done" ? "Sending report" : bulk ? `Email ${recipients.length} applicants` : "Send an email"}
            </h2>
            <p className="mt-0.5 text-sm text-muted">
              {bulk
                ? "Each person receives their own separate email."
                : `${recipients[0]?.name} · ${recipients[0]?.email}`}
            </p>
          </div>
          <button onClick={onClose} className="admin-btn shrink-0" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5">
          {step === "write" && (
            <div className="space-y-4">
              {history.length > 0 && (
                <div className="rounded-xl border border-line p-3 text-sm">
                  <div className="mono-label mb-2">Already sent to this applicant</div>
                  <ul className="space-y-1.5">
                    {history.slice(0, 3).map((h) => (
                      <li key={h.id} className="flex flex-wrap items-center gap-2 text-muted">
                        <span className={`rounded-full border px-2 py-0.5 font-mono text-[10px] uppercase ${chip(h.status).tone}`}>
                          {chip(h.status).label}
                        </span>
                        <span className="text-fg/80">{h.subject || templateById(h.template).label}</span>
                        <span className="text-dim">{new Date(h.created_at).toLocaleString()}</span>
                      </li>
                    ))}
                  </ul>
                  <p className="mt-2 text-xs text-dim">
                    Sending again is fine — a rescheduled interview or an updated invitation is a new email with its
                    own record.
                  </p>
                </div>
              )}

              <div>
                <span className={label}>Template</span>
                <div className="grid gap-2 sm:grid-cols-3">
                  {TEMPLATES.map((t) => (
                    <button
                      key={t.id}
                      onClick={() => pickTemplate(t.id)}
                      className={`rounded-xl border p-3 text-left transition ${
                        template === t.id ? "border-cyan/60 bg-cyan/[0.06]" : "border-line hover:border-line-strong"
                      }`}
                    >
                      <div className="text-sm font-medium">{t.label}</div>
                      <div className="mt-0.5 text-xs text-dim">{t.description}</div>
                    </button>
                  ))}
                </div>
              </div>

              {def.interview && (
                <div className="grid gap-3 rounded-xl border border-line p-4 sm:grid-cols-3">
                  <label className="block">
                    <span className={label}>Interview date</span>
                    <input className="admin-input" placeholder="Tuesday, 2 December 2026" value={interviewDate} onChange={(e) => setDate(e.target.value)} />
                  </label>
                  <label className="block">
                    <span className={label}>Time (with timezone)</span>
                    <input className="admin-input" placeholder="4:30 pm IST" value={interviewTime} onChange={(e) => setTime(e.target.value)} />
                  </label>
                  <label className="block">
                    <span className={label}>Google Meet link</span>
                    <input className="admin-input" placeholder="https://meet.google.com/..." value={meetLink} onChange={(e) => setLink(e.target.value)} />
                  </label>
                </div>
              )}

              <label className="block">
                <span className={label}>Subject</span>
                <input className="admin-input" value={subject} onChange={(e) => setSubject(e.target.value)} />
              </label>

              <label className="block">
                <span className={label}>Message</span>
                <textarea className="admin-input font-sans" rows={14} value={body} onChange={(e) => setBody(e.target.value)} />
              </label>

              <p className="text-xs text-dim">
                Personalised for each recipient:{" "}
                <code className="text-muted">{"{{preferred_name}} {{full_name}} {{job_title}} {{status}}"}</code>
                {def.interview && (
                  <>
                    {" "}
                    <code className="text-muted">{"{{interview_date}} {{interview_time}} {{meet_link}}"}</code>
                  </>
                )}
              </p>
            </div>
          )}

          {step === "preview" && preview && (
            <div className="space-y-4">
              <div className="rounded-xl border border-line p-4 text-sm">
                <div className="grid gap-1.5">
                  <Line k="From" v={preview.config?.from ?? ""} />
                  <Line k="To" v={preview.recipient ?? ""} />
                  <Line k="Bcc" v={preview.config?.bccSet ? "Added privately on send — recipients never see it" : "Not configured"} />
                  <Line k="Reply-To" v={preview.config?.replyTo || "Not set"} />
                  <Line k="Subject" v={preview.subject ?? ""} />
                </div>
                {bulk && (
                  <p className="mt-3 text-xs text-dim">
                    Shown for {recipients[0].name}. Every other recipient gets the same message with their own details.
                  </p>
                )}
              </div>
              <div className="overflow-hidden rounded-xl border border-line bg-white">
                <iframe title="Email preview" srcDoc={preview.html} sandbox="" className="h-[420px] w-full" />
              </div>
            </div>
          )}

          {step === "confirm" && (
            <div className="space-y-4">
              <div className="flex items-start gap-3 rounded-xl border border-amber/40 bg-amber/[0.06] p-4">
                <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber" />
                <div className="text-sm">
                  <p className="font-medium text-fg">
                    About to send {recipients.length} separate email{recipients.length === 1 ? "" : "s"}.
                  </p>
                  <p className="mt-1 text-muted">
                    One message per person — nobody sees anyone else&apos;s address. Check the list before confirming.
                  </p>
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto rounded-xl border border-line">
                {recipients.map((r, i) => (
                  <div key={r.applicantId} className={`flex items-center justify-between gap-3 p-3 text-sm ${i ? "border-t border-line/60" : ""}`}>
                    <span className="font-medium">{r.name}</span>
                    <span className="truncate text-muted">{r.email}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {step === "done" && results && (
            <div className="space-y-3">
              {dryRun && (
                <div className="flex items-start gap-3 rounded-xl border border-amber/40 bg-amber/[0.06] p-4 text-sm">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber" />
                  <span>
                    <strong className="text-fg">Dry run.</strong> Every message was rendered and recorded, but nothing
                    was sent. Set <code>CAREER_EMAIL_DRY_RUN=0</code> in Vercel to send for real.
                  </span>
                </div>
              )}
              {results.map((r) => (
                <div key={r.applicantId} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line p-3 text-sm">
                  <div className="min-w-0">
                    <div className="font-medium">{r.name}</div>
                    <div className="truncate text-xs text-dim">{r.email}</div>
                    {r.error && <div className="mt-1 text-xs text-danger">{r.error}</div>}
                    {r.duplicate && !r.error && (
                      <div className="mt-1 text-xs text-muted">Already handled — this exact send was not repeated.</div>
                    )}
                  </div>
                  <span className={`rounded-full border px-2.5 py-1 font-mono text-[10px] uppercase ${r.status === "skipped" ? "border-line text-muted" : chip(r.status).tone}`}>
                    {r.status === "skipped" ? "Skipped" : chip(r.status).label}
                  </span>
                </div>
              ))}
            </div>
          )}

          {error && <p className="mt-4 rounded-lg border border-danger/40 bg-danger/[0.07] px-3 py-2 text-sm text-danger">{error}</p>}
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-line p-5">
          {step === "write" && (
            <>
              <button onClick={onClose} className="admin-btn">Cancel</button>
              <button onClick={openPreview} disabled={busy || !subject.trim() || !body.trim()} className="inline-flex items-center gap-2 rounded-lg bg-fg px-4 py-2.5 text-sm font-medium text-bg transition hover:bg-cyan disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="h-4 w-4" />} Preview
              </button>
            </>
          )}
          {step === "preview" && (
            <>
              <button onClick={() => setStep("write")} className="admin-btn">
                <ArrowLeft className="h-4 w-4" /> Edit
              </button>
              <button onClick={() => setStep("confirm")} className="inline-flex items-center gap-2 rounded-lg bg-fg px-4 py-2.5 text-sm font-medium text-bg transition hover:bg-cyan">
                Continue <Send className="h-4 w-4" />
              </button>
            </>
          )}
          {step === "confirm" && (
            <>
              <button onClick={() => setStep("preview")} className="admin-btn" disabled={busy}>
                <ArrowLeft className="h-4 w-4" /> Back
              </button>
              <button onClick={send} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-fg px-4 py-2.5 text-sm font-medium text-bg transition hover:bg-cyan disabled:opacity-60">
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
                Send {recipients.length} email{recipients.length === 1 ? "" : "s"}
              </button>
            </>
          )}
          {step === "done" && (
            <button onClick={onClose} className="ml-auto inline-flex items-center gap-2 rounded-lg bg-fg px-4 py-2.5 text-sm font-medium text-bg transition hover:bg-cyan">
              <Check className="h-4 w-4" /> Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

const Line = ({ k, v }: { k: string; v: string }) => (
  <div className="flex gap-2">
    <span className="w-20 shrink-0 text-dim">{k}</span>
    <span className="min-w-0 break-words text-fg/85">{v}</span>
  </div>
);
