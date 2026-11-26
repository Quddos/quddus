// Server-side email sending. The API key is read here and nowhere else; this
// module must never be imported from a client component.
import { Resend } from "resend";
import { ensureCareerSchema } from "./career-db";
import { sql } from "./db";
import type { EmailStatus } from "./email-status";

const DEFAULT_DOMAIN = "career.diaspafra.org";

export type EmailConfig = {
  from: string;
  bcc: string;
  replyTo: string;
  dryRun: boolean;
  hasKey: boolean;
  hasWebhookSecret: boolean;
  warnings: string[];
};

const isEmail = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v.trim());

// Pulls the address out of "Name <a@b.c>" so it can be compared.
const bareAddress = (v: string) => (v.match(/<([^>]+)>/)?.[1] ?? v).trim().toLowerCase();

export function emailConfig(): EmailConfig {
  const warnings: string[] = [];
  // The Vercel Resend integration sets RESEND_EMAIL_DOMAIN; CAREER_EMAIL_FROM
  // overrides it when the sending identity differs from the bare domain.
  const domain = process.env.RESEND_EMAIL_DOMAIN?.trim() || DEFAULT_DOMAIN;
  const from = process.env.CAREER_EMAIL_FROM?.trim() || `DiaspAfra Human Resources <hr@${domain}>`;
  const bcc = process.env.CAREER_EMAIL_BCC?.trim() || "";

  let replyTo = process.env.CAREER_EMAIL_REPLY_TO?.trim() || "";
  if (replyTo && !isEmail(bareAddress(replyTo))) {
    warnings.push("CAREER_EMAIL_REPLY_TO is not a valid address and was ignored.");
    replyTo = "";
  }
  // The BCC address is meant to stay invisible: Reply-To would publish it to
  // every recipient, so that configuration is refused rather than honoured.
  if (replyTo && bcc && bareAddress(replyTo) === bareAddress(bcc)) {
    warnings.push("CAREER_EMAIL_REPLY_TO matches the BCC address, so it was ignored to keep that address private.");
    replyTo = "";
  }
  if (bcc && !isEmail(bareAddress(bcc))) warnings.push("CAREER_EMAIL_BCC is not a valid address.");

  // Sending stays off unless it has been switched on deliberately.
  const dryRun = (process.env.CAREER_EMAIL_DRY_RUN ?? "1").trim() !== "0";

  return {
    from,
    bcc,
    replyTo,
    dryRun,
    hasKey: Boolean(process.env.RESEND_API_KEY),
    hasWebhookSecret: Boolean(process.env.RESEND_WEBHOOK_SECRET),
    warnings,
  };
}

let client: Resend | null = null;
function resend() {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error("RESEND_API_KEY is not set on this deployment.");
  client ??= new Resend(key);
  return client;
}

export type SendInput = {
  attemptId: string;
  applicantId: number | null;
  applicationId: number | null;
  toEmail: string;
  toName: string;
  template: string;
  subject: string;
  html: string;
  text: string;
  sentBy: string;
};

export type SendOutcome = {
  status: EmailStatus;
  emailId: number;
  error?: string;
  duplicate?: boolean;
};

// Records the attempt, then sends it. The attempt id is unique per click, so a
// retried or double-submitted request lands on the existing row instead of
// producing a second email, while a genuine resend (a rescheduled interview,
// say) carries a new id and goes out normally.
export async function sendApplicantEmail(input: SendInput): Promise<SendOutcome> {
  await ensureCareerSchema();

  if (!isEmail(input.toEmail)) {
    return { status: "failed", emailId: 0, error: `"${input.toEmail}" is not a valid email address.` };
  }

  const cfg = emailConfig();

  const inserted = (await sql()`INSERT INTO career_emails
      (attempt_id, applicant_id, application_id, to_email, to_name, template, subject, html, text, status, sent_by)
      VALUES (${input.attemptId}, ${input.applicantId}, ${input.applicationId}, ${input.toEmail},
        ${input.toName}, ${input.template}, ${input.subject}, ${input.html}, ${input.text}, 'queued', ${input.sentBy})
      ON CONFLICT (attempt_id) DO NOTHING
      RETURNING id`) as { id: number }[];

  if (inserted.length === 0) {
    // This attempt has already been handled — a double click, or a retry of a
    // request that got through. Report what happened to it rather than resend.
    const existing = (await sql()`SELECT id, status, error FROM career_emails
      WHERE attempt_id = ${input.attemptId} LIMIT 1`) as { id: number; status: string; error: string }[];
    const row = existing[0];
    return {
      status: (row?.status as EmailStatus) ?? "queued",
      emailId: row?.id ?? 0,
      error: row?.error || undefined,
      duplicate: true,
    };
  }

  const emailId = inserted[0].id;

  if (cfg.dryRun) {
    await sql()`UPDATE career_emails SET status = 'dry_run', updated_at = now() WHERE id = ${emailId}`;
    return { status: "dry_run", emailId };
  }

  try {
    const { data, error } = await resend().emails.send(
      {
        from: cfg.from,
        to: input.toEmail,
        subject: input.subject,
        html: input.html,
        text: input.text,
        ...(cfg.bcc ? { bcc: cfg.bcc } : {}),
        ...(cfg.replyTo ? { replyTo: cfg.replyTo } : {}),
      },
      { idempotencyKey: `career-email:${input.attemptId}`.slice(0, 256) },
    );
    if (error) {
      const message = `${error.name ?? "error"}: ${error.message ?? "Resend rejected the request."}`;
      await sql()`UPDATE career_emails SET status = 'failed', error = ${message}, updated_at = now()
        WHERE id = ${emailId}`;
      return { status: "failed", emailId, error: message };
    }
    // Accepted by Resend. Delivery is only confirmed by a webhook.
    await sql()`UPDATE career_emails SET status = 'sent', provider_id = ${data?.id ?? ""}, error = '', updated_at = now()
      WHERE id = ${emailId}`;
    return { status: "sent", emailId };
  } catch (e) {
    const message = (e as Error).message || "The request to Resend failed.";
    await sql()`UPDATE career_emails SET status = 'failed', error = ${message}, updated_at = now()
      WHERE id = ${emailId}`;
    return { status: "failed", emailId, error: message };
  }
}
