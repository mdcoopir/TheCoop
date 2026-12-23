import { z } from "zod";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import {
  evaluateUserMemberships,
  type MembershipUserLike,
} from "./memberships.service.js";

export const MAX_SELECTED_JOURNAL_HIGHLIGHTS = 8;

export interface JournalSourceInput {
  journalId: string;
  title: string;
  contentHtml: string;
  guestFirstName: string;
  checkInIso: string;
}

export interface ExtractedHighlightCandidate {
  journalId: string | null;
  headline: string;
  highlightText: string;
  guestFirstName: string | null;
  stayMonthLabel: string | null;
}

const aiHighlightResponseSchema = z.object({
  highlights: z
    .array(
      z.object({
        journalId: z.string().optional().nullable(),
        headline: z.string().trim().min(3).max(120),
        highlightText: z.string().trim().min(10).max(500),
      })
    )
    .max(10),
});

export function isHostPlusMember(user: MembershipUserLike): boolean {
  return evaluateUserMemberships(user).hasHostPlus;
}

export function stripHtmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h2|h3|blockquote)>/gi, ". ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/\s+/g, " ")
    .replace(/\.\s*\./g, ".")
    .trim();
}

export function formatStayMonthLabel(isoDate: string): string | null {
  const match = /^(\d{4})-(\d{2})-\d{2}/.exec(isoDate.trim());
  if (!match) return null;
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const d = new Date(Date.UTC(year, monthIdx, 1));
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function normalizeForDedupe(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
}

function buildFallbackHeadline(journalTitle: string, sentence: string): string {
  const trimmedTitle = journalTitle.trim();
  if (trimmedTitle.length >= 4 && trimmedTitle.length <= 80) {
    return trimmedTitle;
  }
  const words = sentence.split(/\s+/).slice(0, 6).join(" ");
  return words.slice(0, 80) || "Guest Trip Highlight";
}

export function extractHighlightsFallback(
  journals: JournalSourceInput[],
  maxCount = 6
): ExtractedHighlightCandidate[] {
  const results: ExtractedHighlightCandidate[] = [];
  const seen = new Set<string>();

  for (const journal of journals) {
    if (results.length >= maxCount) break;
    const plain = stripHtmlToPlainText(journal.contentHtml);
    if (!plain) continue;

    const sentences = plain
      .split(/(?<=[.!?])\s+/)
      .map((s) => s.trim())
      .filter((s) => s.length >= 25 && s.length <= 360);

    const candidates = sentences.length > 0 ? sentences.slice(0, 2) : [plain.slice(0, 320)];
    const stayMonthLabel = formatStayMonthLabel(journal.checkInIso);

    for (let idx = 0; idx < candidates.length && results.length < maxCount; idx += 1) {
      const text = candidates[idx];
      if (!text) continue;
      const key = normalizeForDedupe(text);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      results.push({
        journalId: journal.journalId,
        headline:
          idx === 0
            ? buildFallbackHeadline(journal.title, text)
            : buildFallbackHeadline("", text),
        highlightText: text.slice(0, 480),
        guestFirstName: journal.guestFirstName.trim() || null,
        stayMonthLabel,
      });
    }
  }

  return results;
}

export async function extractTripJournalHighlights(params: {
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  journals: JournalSourceInput[];
  maxHighlights?: number;
  generateContent?: typeof ai.models.generateContent;
}): Promise<{
  highlights: ExtractedHighlightCandidate[];
  extractionMode: "AI" | "FALLBACK";
}> {
  const maxHighlights = Math.min(Math.max(params.maxHighlights ?? 6, 1), 8);
  const usableJournals = params.journals
    .map((j) => ({
      ...j,
      plainText: stripHtmlToPlainText(j.contentHtml).slice(0, 2500),
      stayMonthLabel: formatStayMonthLabel(j.checkInIso),
    }))
    .filter((j) => j.plainText.length >= 15);

  if (usableJournals.length === 0) {
    return { highlights: [], extractionMode: "AI" };
  }

  const journalMap = new Map(usableJournals.map((j) => [j.journalId, j]));

  const prompt = [
    `You are helping a vacation rental Host Plus member curate guest highlights for their property listing.`,
    `Property: "${params.propertyTitle}" in ${params.propertyCity}, ${params.propertyState}.`,
    `Review the shared guest trip journals below and extract between 1 and ${maxHighlights} authentic, specific, positive highlights that prospective guests would love to read on the property page.`,
    `Rules:`,
    `- Ground EVERY highlight strictly in the provided trip journals; never invent amenities or claims.`,
    `- Do NOT include last names, emails, phone numbers, street addresses, or private personal info.`,
    `- Keep each "headline" concise (3-9 words, max 80 chars) and each "highlightText" warm, natural, and concise (1-2 sentences, max 280 chars).`,
    `- Include the matching "journalId" from the source journal for each highlight.`,
    `- Return ONLY valid JSON matching: {"highlights":[{"journalId":"...","headline":"...","highlightText":"..."}]}`,
    ``,
    `Guest Trip Journals:`,
    JSON.stringify(
      usableJournals.map((j) => ({
        journalId: j.journalId,
        guestFirstName: j.guestFirstName,
        stayMonth: j.stayMonthLabel ?? "Recent stay",
        title: j.title,
        story: j.plainText,
      }))
    ),
  ].join("\n");

  try {
    const callGenerate =
      params.generateContent ?? ai.models.generateContent.bind(ai.models);
    const response = await callGenerate({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.3,
      },
    });

    const rawText = (response.text ?? "").trim();
    const cleanedJson = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/```$/i, "")
      .trim();

    const parsed = aiHighlightResponseSchema.parse(JSON.parse(cleanedJson));
    const seen = new Set<string>();
    const results: ExtractedHighlightCandidate[] = [];

    for (const item of parsed.highlights) {
      if (results.length >= maxHighlights) break;
      const key = normalizeForDedupe(item.highlightText);
      if (!key || seen.has(key)) continue;
      seen.add(key);

      const source = item.journalId ? journalMap.get(item.journalId) : undefined;
      results.push({
        journalId: source?.journalId ?? usableJournals[0]?.journalId ?? null,
        headline: item.headline.slice(0, 120),
        highlightText: item.highlightText.slice(0, 500),
        guestFirstName: source?.guestFirstName ?? usableJournals[0]?.guestFirstName ?? null,
        stayMonthLabel: source?.stayMonthLabel ?? usableJournals[0]?.stayMonthLabel ?? null,
      });
    }

    if (results.length > 0) {
      return { highlights: results, extractionMode: "AI" };
    }
  } catch (err) {
    console.warn("Gemini highlight extraction failed; using fallback extractor:", err);
  }

  return {
    highlights: extractHighlightsFallback(params.journals, maxHighlights),
    extractionMode: "FALLBACK",
  };
}
