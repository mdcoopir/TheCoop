export type CommunicationPreferenceChannel =
  | "IN_APP_CHAT"
  | "TEXT_SMS"
  | "EMAIL"
  | "PHONE_CALL";

export interface CommunicationPreferenceOption {
  id: CommunicationPreferenceChannel;
  label: string;
  shortLabel: string;
  description: string;
}

export const COMMUNICATION_PREFERENCE_OPTIONS: readonly CommunicationPreferenceOption[] = [
  {
    id: "IN_APP_CHAT",
    label: "In-App Chat",
    shortLabel: "In-App Chat",
    description: "Live messages inside Vacation Marketplace",
  },
  {
    id: "TEXT_SMS",
    label: "Text (SMS)",
    shortLabel: "Text (SMS)",
    description: "SMS text messages to your mobile phone",
  },
  {
    id: "EMAIL",
    label: "Email",
    shortLabel: "Email",
    description: "Email updates and replies from hosts",
  },
  {
    id: "PHONE_CALL",
    label: "Phone Call",
    shortLabel: "Phone Call",
    description: "Direct phone call for check-in or questions",
  },
] as const;

export function getCommunicationPreferenceLabel(
  channel: CommunicationPreferenceChannel
): string {
  return (
    COMMUNICATION_PREFERENCE_OPTIONS.find((opt) => opt.id === channel)?.label ?? channel
  );
}

/**
 * The ordered `communicationPreferences` array treats index 0 as the guest's #1 Preferred channel
 * and any remaining entries as additional accepted channels.
 */
export function getPreferredCommunicationChannel(
  channels: readonly CommunicationPreferenceChannel[] | null | undefined
): CommunicationPreferenceChannel | null {
  return channels && channels.length > 0 ? (channels[0] ?? null) : null;
}

export function getAdditionalCommunicationChannels(
  channels: readonly CommunicationPreferenceChannel[] | null | undefined
): CommunicationPreferenceChannel[] {
  return channels && channels.length > 1 ? channels.slice(1) : [];
}

export function toggleCommunicationChannel(
  current: readonly CommunicationPreferenceChannel[],
  channel: CommunicationPreferenceChannel
): CommunicationPreferenceChannel[] {
  if (current.includes(channel)) {
    return current.filter((c) => c !== channel);
  }
  return [...current, channel];
}

export function setPreferredCommunicationChannel(
  current: readonly CommunicationPreferenceChannel[],
  channel: CommunicationPreferenceChannel
): CommunicationPreferenceChannel[] {
  return [channel, ...current.filter((c) => c !== channel)];
}

export function formatCommunicationPreferencesSummary(
  channels: readonly CommunicationPreferenceChannel[] | null | undefined
): string {
  if (!channels || channels.length === 0) return "No preference set";
  const [primary, ...rest] = channels;
  const primaryLabel = `${getCommunicationPreferenceLabel(primary!)} (Preferred)`;
  if (rest.length === 0) return primaryLabel;
  return `${primaryLabel}; also ${rest.map(getCommunicationPreferenceLabel).join(", ")}`;
}
