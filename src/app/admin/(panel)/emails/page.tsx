import { AlertTriangle } from "lucide-react";
import { Suspense } from "react";
import { EmailHistory, type SentEmail } from "@/components/admin/EmailHistory";
import { getAdmin } from "@/lib/auth";
import { ensureCareerSchema } from "@/lib/career-db";
import { hasDatabase, sql } from "@/lib/db";
import { emailConfig } from "@/lib/email";

async function Emails() {
  if (!(await getAdmin())) return null;
  if (!hasDatabase()) return <p className="py-10 text-muted">Database not configured.</p>;
  await ensureCareerSchema();
  const cfg = emailConfig();
  const rows = (await sql()`SELECT id, to_email, to_name, template, subject, status, error, sent_by,
      provider_id, created_at, updated_at
    FROM career_emails ORDER BY created_at DESC LIMIT 300`) as SentEmail[];

  return (
    <>
      <div className="mt-6 space-y-3">
        {cfg.dryRun && (
          <Notice tone="amber">
            <strong className="text-fg">Dry run is on.</strong> Emails are rendered and recorded here, but nothing
            leaves the server. Set <code>CAREER_EMAIL_DRY_RUN=0</code> in Vercel to send for real.
          </Notice>
        )}
        {!cfg.dryRun && !cfg.hasKey && (
          <Notice tone="danger">
            <strong className="text-fg">RESEND_API_KEY is missing.</strong> Sending will fail until it is set on this
            deployment.
          </Notice>
        )}
        {!cfg.hasWebhookSecret && (
          <Notice tone="line">
            Delivery tracking is not configured. Without <code>RESEND_WEBHOOK_SECRET</code>, emails stay at
            &ldquo;Accepted&rdquo; — which means Resend took the request, not that anyone received it.
          </Notice>
        )}
        {cfg.warnings.map((w) => (
          <Notice key={w} tone="amber">
            {w}
          </Notice>
        ))}
        <div className="rounded-2xl border border-line p-4 text-sm text-muted">
          Sending as <span className="text-fg">{cfg.from}</span>
          {cfg.bcc ? " · every email is blind-copied privately" : " · no BCC configured"}
          {cfg.replyTo ? ` · replies go to ${cfg.replyTo}` : " · no Reply-To set"}
        </div>
      </div>
      <EmailHistory
        rows={rows.map((r) => ({
          ...r,
          created_at: new Date(r.created_at).toISOString(),
          updated_at: new Date(r.updated_at).toISOString(),
        }))}
      />
    </>
  );
}

const TONES: Record<string, string> = {
  amber: "border-amber/40 bg-amber/[0.06]",
  danger: "border-danger/40 bg-danger/[0.06]",
  line: "border-line",
};

const Notice = ({ tone, children }: { tone: string; children: React.ReactNode }) => (
  <div className={`flex items-start gap-3 rounded-2xl border p-4 text-sm text-muted ${TONES[tone]}`}>
    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
    <span>{children}</span>
  </div>
);

export default function EmailsPage() {
  return (
    <div className="py-8">
      <h1 className="font-display text-3xl font-semibold">Emails</h1>
      <p className="mt-1 text-muted">Every message sent from the dashboard, with its delivery state.</p>
      <Suspense fallback={<div className="mono-label py-10">Loading…</div>}>
        <Emails />
      </Suspense>
    </div>
  );
}
