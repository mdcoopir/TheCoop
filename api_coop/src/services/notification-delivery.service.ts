import { env } from "../config/env.js";

export type ChannelDeliveryStatus =
  | "SENT"
  | "MOCK_SENT"
  | "SKIPPED_OPT_OUT"
  | "SKIPPED_UNVERIFIED"
  | "SKIPPED_OFF"
  | "FAILED";

export type EffectiveEmailMode = "off" | "mock" | "resend" | "sendgrid";
export type EffectiveSmsMode = "off" | "mock" | "twilio";

export interface MessageDeliveryRecipient {
  email: string | null | undefined;
  emailVerifiedAt?: Date | null | undefined;
  emailNotificationsEnabled?: boolean | null | undefined;
  phoneNumber: string | null | undefined;
  phoneVerifiedAt?: Date | null | undefined;
  smsNotificationsEnabled?: boolean | null | undefined;
  firstName?: string | null | undefined;
}

export interface DeliverMessageChannelsInput {
  conversationId: string;
  senderName: string;
  propertyTitle: string;
  subject: string;
  body: string;
  recipient: MessageDeliveryRecipient;
  sendEmail: boolean;
  sendSms: boolean;
}

export interface DeliverMessageChannelsResult {
  sentViaEmail: boolean;
  sentViaSms: boolean;
  emailDeliveryStatus: ChannelDeliveryStatus | null;
  smsDeliveryStatus: ChannelDeliveryStatus | null;
}

export function resolveEmailProviderMode(): EffectiveEmailMode {
  if (env.EMAIL_PROVIDER_MODE) return env.EMAIL_PROVIDER_MODE;
  if (env.RESEND_API_KEY) return "resend";
  if (env.SENDGRID_API_KEY) return "sendgrid";
  return env.APP_ENV === "local" || env.APP_ENV === "test" ? "mock" : "off";
}

export function resolveSmsProviderMode(): EffectiveSmsMode {
  if (env.SMS_PROVIDER_MODE) return env.SMS_PROVIDER_MODE;
  if (env.TWILIO_ACCOUNT_SID && env.TWILIO_AUTH_TOKEN && env.TWILIO_FROM_NUMBER) {
    return "twilio";
  }
  return env.APP_ENV === "local" || env.APP_ENV === "test" ? "mock" : "off";
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

export function buildConversationInboxUrl(conversationId: string): string {
  const base = env.FRONTEND_URL.replace(/\/+$/, "");
  return `${base}/messages?conversation=${encodeURIComponent(conversationId)}`;
}

export function buildMessageEmailContent(input: {
  senderName: string;
  propertyTitle: string;
  subject: string;
  body: string;
  inboxUrl: string;
}): { subject: string; text: string; html: string } {
  const emailSubject = `[Vacation Marketplace] ${input.senderName} — ${input.subject}`;
  const text = [
    `New message from ${input.senderName} regarding ${input.propertyTitle}:`,
    "",
    input.body,
    "",
    `Reply in your Vacation Marketplace Inbox: ${input.inboxUrl}`,
    "",
    "You can manage email notification preferences anytime in your account settings.",
  ].join("\n");

  const htmlParagraphs = escapeHtml(input.body).replace(/\n/g, "<br/>");
  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1f2937;">
      <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin:0 0 8px;">Vacation Marketplace</p>
      <h2 style="font-size:18px;margin:0 0 12px;color:#111827;">Message from ${escapeHtml(input.senderName)}</h2>
      <p style="font-size:13px;color:#4b5563;margin:0 0 16px;">Property: <strong>${escapeHtml(input.propertyTitle)}</strong></p>
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:16px;font-size:14px;line-height:1.6;">
        ${htmlParagraphs}
      </div>
      <p style="margin:20px 0 0;">
        <a href="${escapeHtml(input.inboxUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">
          Reply in Inbox
        </a>
      </p>
      <p style="font-size:11px;color:#9ca3af;margin-top:20px;">
        To protect your privacy, reply directly inside Vacation Marketplace. You can update notification preferences in Account Settings.
      </p>
    </div>
  `.trim();

  return { subject: emailSubject, text, html };
}

export function buildMessageSmsText(input: {
  senderName: string;
  propertyTitle: string;
  body: string;
  inboxUrl: string;
}): string {
  const cleanBody = input.body.replace(/\s+/g, " ").trim();
  const excerpt = cleanBody.length > 260 ? `${cleanBody.slice(0, 257)}...` : cleanBody;
  return `[Vacation Marketplace] ${input.senderName} (${input.propertyTitle}): ${excerpt} Reply: ${input.inboxUrl} (Reply STOP to opt out)`;
}

async function sendViaEmailProvider(input: {
  to: string;
  subject: string;
  text: string;
  html: string;
}): Promise<ChannelDeliveryStatus> {
  const mode = resolveEmailProviderMode();
  if (mode === "off") return "SKIPPED_OFF";

  if (mode === "mock") {
    console.info(
      `[NotificationDelivery:MOCK_EMAIL] to=${input.to} subject="${input.subject}"`
    );
    return "MOCK_SENT";
  }

  try {
    if (mode === "resend") {
      if (!env.RESEND_API_KEY) return "SKIPPED_OFF";
      const res = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.RESEND_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          from: `${env.EMAIL_FROM_NAME} <${env.EMAIL_FROM_ADDRESS}>`,
          to: [input.to],
          subject: input.subject,
          text: input.text,
          html: input.html,
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.warn(`[NotificationDelivery] Resend error ${res.status}: ${errBody}`);
        return "FAILED";
      }
      return "SENT";
    }

    if (mode === "sendgrid") {
      if (!env.SENDGRID_API_KEY) return "SKIPPED_OFF";
      const res = await fetch("https://api.sendgrid.com/v3/mail/send", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${env.SENDGRID_API_KEY}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          personalizations: [{ to: [{ email: input.to }] }],
          from: { email: env.EMAIL_FROM_ADDRESS, name: env.EMAIL_FROM_NAME },
          subject: input.subject,
          content: [
            { type: "text/plain", value: input.text },
            { type: "text/html", value: input.html },
          ],
        }),
      });
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.warn(`[NotificationDelivery] SendGrid error ${res.status}: ${errBody}`);
        return "FAILED";
      }
      return "SENT";
    }

    return "SKIPPED_OFF";
  } catch (err) {
    console.warn("[NotificationDelivery] Email send failed:", err);
    return "FAILED";
  }
}

async function sendViaSmsProvider(input: {
  to: string;
  body: string;
}): Promise<ChannelDeliveryStatus> {
  const mode = resolveSmsProviderMode();
  if (mode === "off") return "SKIPPED_OFF";

  if (mode === "mock") {
    console.info(
      `[NotificationDelivery:MOCK_SMS] to=${input.to} len=${input.body.length}`
    );
    return "MOCK_SENT";
  }

  if (mode === "twilio") {
    if (!env.TWILIO_ACCOUNT_SID || !env.TWILIO_AUTH_TOKEN || !env.TWILIO_FROM_NUMBER) {
      return "SKIPPED_OFF";
    }
    try {
      const credentials = Buffer.from(
        `${env.TWILIO_ACCOUNT_SID}:${env.TWILIO_AUTH_TOKEN}`
      ).toString("base64");
      const form = new URLSearchParams({
        To: input.to,
        From: env.TWILIO_FROM_NUMBER,
        Body: input.body,
      });
      const res = await fetch(
        `https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(env.TWILIO_ACCOUNT_SID)}/Messages.json`,
        {
          method: "POST",
          headers: {
            Authorization: `Basic ${credentials}`,
            "Content-Type": "application/x-www-form-urlencoded",
          },
          body: form.toString(),
        }
      );
      if (!res.ok) {
        const errBody = await res.text().catch(() => "");
        console.warn(`[NotificationDelivery] Twilio error ${res.status}: ${errBody}`);
        return "FAILED";
      }
      return "SENT";
    } catch (err) {
      console.warn("[NotificationDelivery] SMS send failed:", err);
      return "FAILED";
    }
  }

  return "SKIPPED_OFF";
}

export async function deliverMessageChannels(
  input: DeliverMessageChannelsInput
): Promise<DeliverMessageChannelsResult> {
  const inboxUrl = buildConversationInboxUrl(input.conversationId);
  let emailDeliveryStatus: ChannelDeliveryStatus | null = null;
  let smsDeliveryStatus: ChannelDeliveryStatus | null = null;

  const tasks: Promise<void>[] = [];

  if (input.sendEmail) {
    tasks.push(
      (async () => {
        if (input.recipient.emailNotificationsEnabled === false) {
          emailDeliveryStatus = "SKIPPED_OPT_OUT";
          return;
        }
        const to = input.recipient.email?.trim();
        if (!to) {
          emailDeliveryStatus = "SKIPPED_UNVERIFIED";
          return;
        }
        const emailContent = buildMessageEmailContent({
          senderName: input.senderName,
          propertyTitle: input.propertyTitle,
          subject: input.subject,
          body: input.body,
          inboxUrl,
        });
        emailDeliveryStatus = await sendViaEmailProvider({
          to,
          ...emailContent,
        });
      })()
    );
  }

  if (input.sendSms) {
    tasks.push(
      (async () => {
        if (input.recipient.smsNotificationsEnabled === false) {
          smsDeliveryStatus = "SKIPPED_OPT_OUT";
          return;
        }
        const to = input.recipient.phoneNumber?.trim();
        if (!to || !input.recipient.phoneVerifiedAt) {
          smsDeliveryStatus = "SKIPPED_UNVERIFIED";
          return;
        }
        const smsText = buildMessageSmsText({
          senderName: input.senderName,
          propertyTitle: input.propertyTitle,
          body: input.body,
          inboxUrl,
        });
        smsDeliveryStatus = await sendViaSmsProvider({ to, body: smsText });
      })()
    );
  }

  await Promise.all(tasks);

  return {
    sentViaEmail: emailDeliveryStatus === "SENT" || emailDeliveryStatus === "MOCK_SENT",
    sentViaSms: smsDeliveryStatus === "SENT" || smsDeliveryStatus === "MOCK_SENT",
    emailDeliveryStatus,
    smsDeliveryStatus,
  };
}

export interface AiSeasonPriceRefreshAlertInput {
  recipient: MessageDeliveryRecipient;
  propertyId: string;
  propertyTitle: string;
  seasonLabel: string;
  startDate: string;
  endDate: string;
  previousNightlyRateCents: number;
  newAiBaseRateCents: number;
  newNightlyRateCents: number;
  adjustmentLabel: string;
  rationale: string;
  rolledOverYear: boolean;
}

export async function deliverAiSeasonPriceRefreshNotification(
  input: AiSeasonPriceRefreshAlertInput
): Promise<DeliverMessageChannelsResult> {
  const base = env.FRONTEND_URL.replace(/\/+$/, "");
  const manageUrl = `${base}/properties/edit/${encodeURIComponent(input.propertyId)}`;
  const prevUsd = `$${(input.previousNightlyRateCents / 100).toFixed(0)}`;
  const aiBaseUsd = `$${(input.newAiBaseRateCents / 100).toFixed(0)}`;
  const newUsd = `$${(input.newNightlyRateCents / 100).toFixed(0)}`;
  const diffCents = input.newNightlyRateCents - input.previousNightlyRateCents;
  const diffSummary =
    diffCents === 0
      ? "unchanged"
      : diffCents > 0
        ? `up $${(diffCents / 100).toFixed(0)}/night`
        : `down $${(Math.abs(diffCents) / 100).toFixed(0)}/night`;

  const subject = `[Vacation Marketplace] Seasonal AI Rate Updated for ${input.propertyTitle} (${input.seasonLabel}: ${newUsd}/night)`;

  const text = [
    `Hi ${input.recipient.firstName || "Host"},`,
    "",
    `Your AI-priced seasonal window "${input.seasonLabel}" (${input.startDate} to ${input.endDate}) for ${input.propertyTitle} has been automatically refreshed for the start of the season${input.rolledOverYear ? " (rolled over for the new year)" : ""}.`,
    "",
    `• Previous nightly rate: ${prevUsd}/night`,
    `• New AI market rate: ${aiBaseUsd}/night (${input.adjustmentLabel})`,
    `• New active seasonal rate: ${newUsd}/night (${diffSummary})`,
    "",
    `AI Rationale: ${input.rationale}`,
    "",
    `Review or adjust this rate anytime: ${manageUrl}`,
  ].join("\n");

  const html = `
    <div style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:600px;margin:0 auto;padding:24px;color:#1f2937;">
      <p style="font-size:12px;text-transform:uppercase;letter-spacing:0.06em;color:#6b7280;margin:0 0 8px;">Vacation Marketplace · AI Smart Pricing</p>
      <h2 style="font-size:18px;margin:0 0 12px;color:#111827;">Seasonal AI Price Refreshed: ${escapeHtml(input.seasonLabel)}</h2>
      <p style="font-size:14px;color:#374151;margin:0 0 14px;">
        Property: <strong>${escapeHtml(input.propertyTitle)}</strong> (${escapeHtml(input.startDate)} to ${escapeHtml(input.endDate)})${input.rolledOverYear ? " · Rolled over for the new year" : ""}
      </p>
      <div style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:10px;padding:16px;font-size:14px;line-height:1.7;">
        <div>Previous seasonal rate: <strong>${escapeHtml(prevUsd)}/night</strong></div>
        <div>Fresh AI base rate: <strong>${escapeHtml(aiBaseUsd)}/night</strong> (${escapeHtml(input.adjustmentLabel)})</div>
        <div style="font-size:16px;margin-top:6px;color:#4f46e5;">New active rate: <strong>${escapeHtml(newUsd)}/night</strong> (${escapeHtml(diffSummary)})</div>
        <p style="font-size:12px;color:#4b5563;margin:10px 0 0;">${escapeHtml(input.rationale)}</p>
      </div>
      <p style="margin:20px 0 0;">
        <a href="${escapeHtml(manageUrl)}" style="display:inline-block;background:#4f46e5;color:#ffffff;text-decoration:none;font-weight:600;font-size:14px;padding:10px 18px;border-radius:8px;">
          Review Seasonal Pricing
        </a>
      </p>
    </div>
  `.trim();

  const smsBody = `[Vacation Marketplace] AI updated "${input.seasonLabel}" (${input.startDate}–${input.endDate}) for ${input.propertyTitle}: ${prevUsd} → ${newUsd}/night (AI ${aiBaseUsd} ${input.adjustmentLabel}). Review: ${manageUrl}`;

  let emailDeliveryStatus: ChannelDeliveryStatus | null = null;
  let smsDeliveryStatus: ChannelDeliveryStatus | null = null;

  await Promise.all([
    (async () => {
      if (input.recipient.emailNotificationsEnabled === false) {
        emailDeliveryStatus = "SKIPPED_OPT_OUT";
        return;
      }
      const to = input.recipient.email?.trim();
      if (!to) {
        emailDeliveryStatus = "SKIPPED_UNVERIFIED";
        return;
      }
      emailDeliveryStatus = await sendViaEmailProvider({ to, subject, text, html });
    })(),
    (async () => {
      if (input.recipient.smsNotificationsEnabled === false) {
        smsDeliveryStatus = "SKIPPED_OPT_OUT";
        return;
      }
      const to = input.recipient.phoneNumber?.trim();
      if (!to || !input.recipient.phoneVerifiedAt) {
        smsDeliveryStatus = "SKIPPED_UNVERIFIED";
        return;
      }
      smsDeliveryStatus = await sendViaSmsProvider({ to, body: smsBody });
    })(),
  ]);

  return {
    sentViaEmail: emailDeliveryStatus === "SENT" || emailDeliveryStatus === "MOCK_SENT",
    sentViaSms: smsDeliveryStatus === "SENT" || smsDeliveryStatus === "MOCK_SENT",
    emailDeliveryStatus,
    smsDeliveryStatus,
  };
}
