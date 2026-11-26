// Delivery states for an applicant email, and the rules for moving between them.
//
// The distinction that matters: "sent" means Resend accepted the request, which
// is NOT the same as the message reaching anyone. Only an email.delivered
// webhook may set "delivered".

export const EMAIL_STATUSES = [
  "dry_run",
  "queued",
  "sent",
  "delayed",
  "delivered",
  "bounced",
  "complained",
  "failed",
] as const;

export type EmailStatus = (typeof EMAIL_STATUSES)[number];

// How far along a delivery is. Only used to compare two non-terminal states so
// a webhook arriving out of order can't drag a record backwards.
const PROGRESS: Record<EmailStatus, number> = {
  dry_run: 0,
  queued: 1,
  sent: 2,
  delayed: 3,
  delivered: 4,
  bounced: 0,
  complained: 0,
  failed: 0,
};

const TERMINAL = new Set<EmailStatus>(["bounced", "complained", "failed"]);

// Resend event names we act on. Anything else (opens, clicks) is ignored.
export const EVENT_STATUS: Record<string, EmailStatus> = {
  "email.sent": "sent",
  "email.delivered": "delivered",
  "email.delivery_delayed": "delayed",
  "email.bounced": "bounced",
  "email.complained": "complained",
  "email.failed": "failed",
};

// The status a record should hold after an event, given what it holds now.
export function nextStatus(current: EmailStatus, incoming: EmailStatus): EmailStatus {
  // A spam complaint is the most serious signal and can follow a delivery.
  if (incoming === "complained") return "complained";
  // Otherwise a settled outcome stays settled: a late "sent" can't undo a bounce.
  if (TERMINAL.has(current)) return current;
  if (TERMINAL.has(incoming)) return incoming;
  return PROGRESS[incoming] > PROGRESS[current] ? incoming : current;
}

export const STATUS_LABEL: Record<EmailStatus, string> = {
  dry_run: "Dry run",
  queued: "Queued",
  sent: "Accepted",
  delayed: "Delayed",
  delivered: "Delivered",
  bounced: "Bounced",
  complained: "Marked as spam",
  failed: "Failed",
};

export const STATUS_HINT: Record<EmailStatus, string> = {
  dry_run: "Rendered and logged only — nothing was sent.",
  queued: "Written down, not handed to Resend yet.",
  sent: "Resend accepted it. Not confirmed delivered yet.",
  delayed: "Temporarily rejected; Resend is still retrying.",
  delivered: "The recipient's mail server accepted the message.",
  bounced: "Permanently rejected. The address may be wrong.",
  complained: "The recipient marked it as spam.",
  failed: "It could not be sent. See the error.",
};

// Tailwind classes for the status chip, keyed by state.
export const STATUS_TONE: Record<EmailStatus, string> = {
  dry_run: "border-line text-muted",
  queued: "border-line text-muted",
  sent: "border-amber/40 text-amber",
  delayed: "border-amber/40 text-amber",
  delivered: "border-cyan/40 text-cyan",
  bounced: "border-danger/40 text-danger",
  complained: "border-danger/40 text-danger",
  failed: "border-danger/40 text-danger",
};

export const isEmailStatus = (v: string): v is EmailStatus =>
  (EMAIL_STATUSES as readonly string[]).includes(v);
