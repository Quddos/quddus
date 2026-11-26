"use server";

import { z } from "zod";
import { getAdmin } from "@/lib/auth";
import { ensureCareerSchema } from "@/lib/career-db";
import { sql } from "@/lib/db";
import { emailConfig, sendApplicantEmail } from "@/lib/email";
import type { EmailStatus } from "@/lib/email-status";
import { renderEmail, templateById, tokenValues, type InterviewDetails } from "@/lib/email-templates";

async function requireAdmin() {
  const admin = await getAdmin();
  if (!admin) throw new Error("Not signed in");
  await ensureCareerSchema();
  return admin;
}

const draftSchema = z.object({
  template: z.enum(["progress", "interview", "custom"]),
  subject: z.string().trim().min(1, "Give the email a subject.").max(200),
  body: z.string().trim().min(1, "Write a message.").max(20000),
  interviewDate: z.string().trim().max(60).default(""),
  interviewTime: z.string().trim().max(60).default(""),
  meetLink: z.string().trim().max(400).default(""),
});

const sendSchema = draftSchema.extend({
  // One attempt id per recipient, made when Send is pressed. Re-sending the
  // same ids is treated as a duplicate submit; a new send makes new ids.
  recipients: z
    .array(z.object({ applicantId: z.number().int().positive(), attemptId: z.string().min(8).max(100) }))
    .min(1, "Choose at least one applicant.")
    .max(200),
});

export type Draft = z.input<typeof draftSchema>;

type ApplicantRow = {
  id: number;
  email: string;
  full_name: string;
  preferred_name: string;
  application_id: number | null;
  job_title: string;
  status: string;
};

// Applicant details always come from the database, never from the browser.
async function loadApplicants(ids: number[]) {
  const rows = (await sql()`SELECT p.id, p.email, p.full_name, p.preferred_name,
      a.id AS application_id, COALESCE(a.job_title, '') AS job_title, COALESCE(a.status, '') AS status
    FROM career_applicants p
    LEFT JOIN LATERAL (
      SELECT id, job_title, status FROM career_applications
      WHERE applicant_id = p.id ORDER BY created_at DESC LIMIT 1
    ) a ON true
    WHERE p.id = ANY(${ids})`) as ApplicantRow[];
  return new Map(rows.map((r) => [r.id, r]));
}

const interviewOf = (d: z.infer<typeof draftSchema>): InterviewDetails => ({
  date: d.interviewDate,
  time: d.interviewTime,
  link: d.meetLink,
});

function renderFor(applicant: ApplicantRow, d: z.infer<typeof draftSchema>) {
  return renderEmail({
    subject: d.subject,
    body: d.body,
    values: tokenValues({
      preferredName: applicant.preferred_name,
      fullName: applicant.full_name,
      jobTitle: applicant.job_title,
      status: applicant.status,
      interview: interviewOf(d),
    }),
    interview: d.template === "interview" ? interviewOf(d) : undefined,
  });
}

export type PreviewResult = {
  error?: string;
  subject?: string;
  html?: string;
  text?: string;
  recipient?: string;
  config?: { from: string; bccSet: boolean; replyTo: string; dryRun: boolean; hasKey: boolean; warnings: string[] };
};

// Renders the draft exactly as the first recipient will receive it. Nothing is
// written down and nothing is sent.
export async function previewEmailAction(input: unknown, applicantId: number): Promise<PreviewResult> {
  await requireAdmin();
  const parsed = draftSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the fields." };
  const applicant = (await loadApplicants([applicantId])).get(applicantId);
  if (!applicant) return { error: "That applicant no longer exists." };
  const cfg = emailConfig();
  const { subject, html, text } = renderFor(applicant, parsed.data);
  return {
    subject,
    html,
    text,
    recipient: `${applicant.full_name} <${applicant.email}>`,
    config: {
      from: cfg.from,
      bccSet: Boolean(cfg.bcc),
      replyTo: cfg.replyTo,
      dryRun: cfg.dryRun,
      hasKey: cfg.hasKey,
      warnings: cfg.warnings,
    },
  };
}

export type RecipientResult = {
  applicantId: number;
  name: string;
  email: string;
  status: EmailStatus | "skipped";
  error?: string;
  duplicate?: boolean;
};

export type SendResult = { error?: string; dryRun?: boolean; results?: RecipientResult[] };

// Sends one separate email per applicant, in sequence, so no recipient ever
// sees another's address and Resend's rate limit is respected.
export async function sendEmailsAction(input: unknown): Promise<SendResult> {
  const admin = await requireAdmin();
  const parsed = sendSchema.safeParse(input);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  const d = parsed.data;

  const cfg = emailConfig();
  if (!cfg.dryRun && !cfg.hasKey) return { error: "RESEND_API_KEY is not set on this deployment." };

  const ids = d.recipients.map((r) => r.applicantId);
  const applicants = await loadApplicants(ids);
  const results: RecipientResult[] = [];

  for (const [i, recipient] of d.recipients.entries()) {
    const applicant = applicants.get(recipient.applicantId);
    if (!applicant) {
      results.push({
        applicantId: recipient.applicantId,
        name: "Unknown",
        email: "",
        status: "skipped",
        error: "This applicant no longer exists.",
      });
      continue;
    }
    // Stay inside Resend's rate limit without stalling a single send.
    if (i > 0 && !cfg.dryRun) await new Promise((r) => setTimeout(r, 600));

    const { subject, html, text } = renderFor(applicant, d);
    const outcome = await sendApplicantEmail({
      attemptId: recipient.attemptId,
      applicantId: applicant.id,
      applicationId: applicant.application_id,
      toEmail: applicant.email,
      toName: applicant.full_name,
      template: d.template,
      subject,
      html,
      text,
      sentBy: admin,
    });
    results.push({
      applicantId: applicant.id,
      name: applicant.full_name,
      email: applicant.email,
      status: outcome.status,
      error: outcome.error,
      duplicate: outcome.duplicate,
    });
  }

  return { results, dryRun: cfg.dryRun };
}

export type HistoryRow = {
  id: number;
  template: string;
  subject: string;
  status: string;
  error: string;
  sent_by: string;
  created_at: string;
};

// The recent emails shown in the composer, so an admin can see at a glance
// whether this person has already heard from us.
export async function applicantEmailsAction(applicantId: number): Promise<HistoryRow[]> {
  await requireAdmin();
  const rows = (await sql()`SELECT id, template, subject, status, error, sent_by, created_at
    FROM career_emails WHERE applicant_id = ${applicantId}
    ORDER BY created_at DESC LIMIT 10`) as HistoryRow[];
  return rows.map((r) => ({ ...r, created_at: new Date(r.created_at).toISOString() }));
}

export async function emailSettingsAction() {
  await requireAdmin();
  const cfg = emailConfig();
  return {
    from: cfg.from,
    bccSet: Boolean(cfg.bcc),
    replyTo: cfg.replyTo,
    dryRun: cfg.dryRun,
    hasKey: cfg.hasKey,
    hasWebhookSecret: cfg.hasWebhookSecret,
    warnings: cfg.warnings,
  };
}

export const templateDefaults = async (id: string) => {
  const t = templateById(id);
  return { subject: t.subject, body: t.body, interview: Boolean(t.interview) };
};
