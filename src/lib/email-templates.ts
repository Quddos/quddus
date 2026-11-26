// Email bodies the admin starts from, and the rendering that turns an edited
// draft into the HTML and plain text an applicant receives.

export type TemplateId = "progress" | "interview" | "custom";

export type TemplateDef = {
  id: TemplateId;
  label: string;
  description: string;
  subject: string;
  body: string;
  interview?: boolean;
};

// {{tokens}} are replaced with the recipient's own details before sending.
export const TOKENS = [
  "preferred_name",
  "full_name",
  "job_title",
  "status",
  "interview_date",
  "interview_time",
  "meet_link",
] as const;

export type TokenValues = Record<(typeof TOKENS)[number], string>;

export const TEMPLATES: TemplateDef[] = [
  {
    id: "progress",
    label: "Congratulations / moving forward",
    description: "Tell an applicant their application is progressing.",
    subject: "Good news about your DiaspAfra application, {{preferred_name}}",
    body: `Hi {{preferred_name}},

Thank you for applying for the {{job_title}} role at DiaspAfra. We have reviewed your application and we would like to take it forward.

Your application is now at the "{{status}}" stage. We will be in touch shortly with the next step, so please keep an eye on your WhatsApp and your inbox.

Congratulations, and thank you for your interest in working with us.

Warm regards,
DiaspAfra Human Resources`,
  },
  {
    id: "interview",
    label: "Interview invitation",
    description: "Invite an applicant to a call, with the date, time and link.",
    subject: "Interview invitation — {{job_title}} at DiaspAfra",
    body: `Hi {{preferred_name}},

We enjoyed reading your application for the {{job_title}} role, and we would like to invite you to a short introductory interview. Here are the details:

If that time does not suit you, simply reply to let us know and we will gladly arrange another.

Please join a few minutes early, and make sure you are somewhere with a steady internet connection.

We look forward to meeting you.

Warm regards,
DiaspAfra Human Resources`,
    interview: true,
  },
  {
    id: "custom",
    label: "Custom message",
    description: "Write your own subject and message.",
    subject: "",
    body: "",
  },
];

export const templateById = (id: string) => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES[2];

export type InterviewDetails = {
  date: string;
  time: string;
  link: string;
};

export function tokenValues(input: {
  preferredName: string;
  fullName: string;
  jobTitle: string;
  status: string;
  interview?: InterviewDetails;
}): TokenValues {
  return {
    preferred_name: input.preferredName || input.fullName.split(" ")[0] || "there",
    full_name: input.fullName,
    job_title: input.jobTitle || "the role",
    status: input.status,
    interview_date: input.interview?.date ?? "",
    interview_time: input.interview?.time ?? "",
    meet_link: input.interview?.link ?? "",
  };
}

export function applyTokens(text: string, values: TokenValues) {
  return text.replace(/\{\{\s*([a-z_]+)\s*\}\}/g, (whole, key: string) =>
    key in values ? values[key as keyof TokenValues] : whole,
  );
}

const escapeHtml = (s: string) =>
  s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");

// Only http(s) links are ever turned into anchors, and the href is escaped.
const safeUrl = (url: string) => (/^https?:\/\/[^\s"'<>]+$/i.test(url.trim()) ? url.trim() : "");

const paragraphs = (body: string) =>
  body
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p style="margin:0 0 16px;">${escapeHtml(block).replace(/\n/g, "<br />")}</p>`)
    .join("");

function interviewBlock(d: InterviewDetails) {
  const rows: string[] = [];
  const add = (label: string, value: string) =>
    rows.push(
      `<tr><td style="padding:4px 16px 4px 0;color:#566076;font-size:14px;">${label}</td>` +
        `<td style="padding:4px 0;color:#0d1222;font-size:14px;font-weight:600;">${value}</td></tr>`,
    );
  if (d.date) add("Date", escapeHtml(d.date));
  if (d.time) add("Time", escapeHtml(d.time));
  const link = safeUrl(d.link);
  if (link)
    add(
      "Google Meet",
      `<a href="${escapeHtml(link)}" style="color:#0b7f6c;">${escapeHtml(link)}</a>`,
    );
  if (rows.length === 0) return "";
  return (
    `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 20px;border:1px solid #e3e6ef;border-radius:10px;padding:14px 16px;background:#f7f8fb;">` +
    rows.join("") +
    `</table>`
  );
}

function interviewText(d: InterviewDetails) {
  const lines: string[] = [];
  if (d.date) lines.push(`Date: ${d.date}`);
  if (d.time) lines.push(`Time: ${d.time}`);
  const link = safeUrl(d.link);
  if (link) lines.push(`Google Meet: ${link}`);
  return lines.length ? `${lines.join("\n")}\n\n` : "";
}

// The wrapper every message is sent in: a plain, light, single-column layout
// that holds up in Gmail, Outlook and mobile clients.
function shell(inner: string) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8" /><meta name="viewport" content="width=device-width,initial-scale=1" /></head>
<body style="margin:0;padding:0;background:#f1f3f8;">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f3f8;padding:28px 12px;">
<tr><td align="center">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#ffffff;border:1px solid #e3e6ef;border-radius:14px;padding:32px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#0d1222;line-height:1.6;font-size:15px;">
<tr><td>
<div style="font-size:15px;font-weight:700;letter-spacing:-0.01em;margin:0 0 24px;">DiaspAfra</div>
${inner}
<div style="margin-top:28px;padding-top:18px;border-top:1px solid #e3e6ef;color:#8b93a7;font-size:12px;line-height:1.5;">
DiaspAfra Human Resources · <a href="https://career.diaspafra.org" style="color:#8b93a7;">career.diaspafra.org</a><br />
You are receiving this because you applied for a role with us.
</div>
</td></tr></table>
</td></tr></table>
</body></html>`;
}

export type Rendered = { subject: string; html: string; text: string };

// Turns the admin's draft into the final message for one recipient.
export function renderEmail(input: {
  subject: string;
  body: string;
  values: TokenValues;
  interview?: InterviewDetails;
}): Rendered {
  const subject = applyTokens(input.subject, input.values).trim();
  const body = applyTokens(input.body, input.values).trim();
  const details = input.interview ?? { date: "", time: "", link: "" };

  // The block sits after the greeting and the line that introduces it, so a
  // reader meets the sentence before the table.
  const blocks = body.split(/\n{2,}/);
  const cut = Math.min(2, blocks.length);
  const lead = blocks.slice(0, cut).join("\n\n");
  const rest = blocks.slice(cut).join("\n\n");
  const html = shell(paragraphs(lead) + interviewBlock(details) + paragraphs(rest));

  const text = [
    lead,
    interviewText(details).trimEnd(),
    rest,
    "",
    "— DiaspAfra Human Resources · career.diaspafra.org",
  ]
    .filter((part) => part !== "")
    .join("\n\n");

  return { subject, html, text };
}
