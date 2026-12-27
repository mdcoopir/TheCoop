import { z } from "zod";

export const COMMUNICATION_PREFERENCE_CHANNELS = [
  "IN_APP_CHAT",
  "TEXT_SMS",
  "EMAIL",
  "PHONE_CALL",
] as const;

export type CommunicationPreferenceChannel =
  (typeof COMMUNICATION_PREFERENCE_CHANNELS)[number];

const VALID_CHANNEL_SET = new Set<string>(COMMUNICATION_PREFERENCE_CHANNELS);

export function sanitizeCommunicationPreferences(
  raw: readonly string[] | null | undefined
): CommunicationPreferenceChannel[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<CommunicationPreferenceChannel>();
  const out: CommunicationPreferenceChannel[] = [];
  for (const item of raw) {
    const normalized = String(item).trim().toUpperCase();
    if (VALID_CHANNEL_SET.has(normalized)) {
      const channel = normalized as CommunicationPreferenceChannel;
      if (!seen.has(channel)) {
        seen.add(channel);
        out.push(channel);
      }
    }
  }
  return out;
}

export const communicationPreferencesSchema = z
  .array(z.enum(COMMUNICATION_PREFERENCE_CHANNELS))
  .max(COMMUNICATION_PREFERENCE_CHANNELS.length)
  .transform((items) => sanitizeCommunicationPreferences(items));

export const communicationPreferenceNoteSchema = z
  .string()
  .trim()
  .max(200, "Communication preference note must be 200 characters or fewer")
  .transform((val) => (val.length > 0 ? val : null))
  .nullable()
  .optional();
