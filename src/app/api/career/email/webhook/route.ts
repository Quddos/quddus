import { createHmac, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { ensureCareerSchema } from "@/lib/career-db";
import { sql } from "@/lib/db";
import { EVENT_STATUS, isEmailStatus, nextStatus, type EmailStatus } from "@/lib/email-status";

// Resend's delivery events. Signed with Svix; anything that fails verification
// is rejected before a single row is read or written.

const TOLERANCE_SECONDS = 5 * 60;

function verify(raw: string, id: string, timestamp: string, signature: string, secret: string) {
  const age = Math.abs(Date.now() / 1000 - Number(timestamp));
  if (!Number.isFinite(age) || age > TOLERANCE_SECONDS) return false;

  // Secrets are given as "whsec_<base64>"; the bytes after the prefix are the key.
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const expected = createHmac("sha256", key).update(`${id}.${timestamp}.${raw}`).digest("base64");
  const expectedBuf = Buffer.from(expected);

  // The header carries one or more space-separated "v1,<signature>" pairs.
  return signature.split(" ").some((part) => {
    const value = part.split(",")[1];
    if (!value) return false;
    const given = Buffer.from(value);
    return given.length === expectedBuf.length && timingSafeEqual(given, expectedBuf);
  });
}

export async function POST(request: Request) {
  const secret = process.env.RESEND_WEBHOOK_SECRET?.trim();
  if (!secret) {
    // Without a secret nothing can be trusted, so nothing is accepted.
    return NextResponse.json({ error: "Webhooks are not configured." }, { status: 503 });
  }

  const id = request.headers.get("svix-id") ?? "";
  const timestamp = request.headers.get("svix-timestamp") ?? "";
  const signature = request.headers.get("svix-signature") ?? "";
  // The raw body, exactly as sent — parsing it first would break the signature.
  const raw = await request.text();

  if (!id || !timestamp || !signature || !verify(raw, id, timestamp, signature, secret)) {
    return NextResponse.json({ error: "Invalid signature." }, { status: 401 });
  }

  let payload: { type?: string; created_at?: string; data?: { email_id?: string } };
  try {
    payload = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Malformed payload." }, { status: 400 });
  }

  const incoming = EVENT_STATUS[payload.type ?? ""];
  const providerId = payload.data?.email_id ?? "";
  const occurredAt = payload.created_at ?? null;

  await ensureCareerSchema();

  const rows = providerId
    ? ((await sql()`SELECT id, status FROM career_emails WHERE provider_id = ${providerId} LIMIT 1`) as {
        id: number;
        status: string;
      }[])
    : [];
  const record = rows[0] ?? null;

  // Claim the event by its Svix id. A redelivery of one we have already handled
  // inserts nothing, so it can never apply the same change twice.
  const claimed = (await sql()`INSERT INTO career_email_events (event_id, email_id, type, occurred_at)
    VALUES (${id}, ${record?.id ?? null}, ${payload.type ?? ""}, ${occurredAt})
    ON CONFLICT (event_id) DO NOTHING
    RETURNING event_id`) as { event_id: string }[];

  if (claimed.length === 0) return NextResponse.json({ ok: true, deduplicated: true });

  // An event for an email we have no record of, or an event type we don't
  // track: acknowledged so Resend stops retrying, but nothing is changed.
  if (!record || !incoming) return NextResponse.json({ ok: true, ignored: true });

  const current: EmailStatus = isEmailStatus(record.status) ? record.status : "queued";
  const settled = nextStatus(current, incoming);
  if (settled !== current) {
    await sql()`UPDATE career_emails SET status = ${settled}, updated_at = now() WHERE id = ${record.id}`;
  }

  return NextResponse.json({ ok: true, status: settled });
}
