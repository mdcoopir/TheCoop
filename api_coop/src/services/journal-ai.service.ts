import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";

export type JournalAiAction = "DRAFT" | "POLISH" | "HIGHLIGHTS" | "ITINERARY";

export interface TripJournalAiInput {
  action: JournalAiAction;
  propertyTitle: string;
  propertyCity: string;
  propertyState: string;
  checkIn: string;
  checkOut: string;
  guestCount: number;
  currentTitle?: string | undefined;
  currentHtml?: string | undefined;
  notes?: string | undefined;
}

export interface TripJournalAiResult {
  title: string;
  contentHtml: string;
  extractionMode: "AI" | "FALLBACK";
}

function stripHtmlTags(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6]|blockquote)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function buildFallbackJournal(input: TripJournalAiInput): TripJournalAiResult {
  const location = [input.propertyCity, input.propertyState].filter(Boolean).join(", ");
  const existingPlain = stripHtmlTags(input.currentHtml ?? "");
  const notesPlain = (input.notes ?? "").trim();
  const baseTitle =
    input.currentTitle?.trim() ||
    (location ? `Our Stay in ${location}` : `Trip Memories at ${input.propertyTitle}`);

  const detailParagraphs = [existingPlain, notesPlain]
    .filter(Boolean)
    .join("\n")
    .split(/\n+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const safeTitle = escapeHtml(baseTitle);
  const safeProp = escapeHtml(input.propertyTitle);
  const safeLoc = escapeHtml(location || "our getaway destination");
  const safeDates = `${escapeHtml(input.checkIn)} to ${escapeHtml(input.checkOut)}`;

  if (input.action === "ITINERARY") {
    const extraBullets =
      detailParagraphs.length > 0
        ? detailParagraphs.map((p) => `<li>${escapeHtml(p)}</li>`).join("")
        : `<li>Arrival &amp; settling into <strong>${safeProp}</strong></li><li>Exploring local dining, sights, and neighborhood favorites in ${safeLoc}</li><li>Slow morning checkout &amp; favorite trip takeaways</li>`;

    return {
      title: baseTitle,
      contentHtml: [
        `<h2>${safeTitle}</h2>`,
        `<p><strong>Trip Dates:</strong> ${safeDates} &middot; <strong>Location:</strong> ${safeLoc} &middot; <strong>Group Size:</strong> ${input.guestCount}</p>`,
        `<h3>Day-by-Day Highlights</h3>`,
        `<ul>${extraBullets}</ul>`,
        `<p><em>Tip: Add your favorite restaurants, photos, or inside jokes before sharing with friends and family.</em></p>`,
      ].join(""),
      extractionMode: "FALLBACK",
    };
  }

  if (input.action === "HIGHLIGHTS") {
    const bullets =
      detailParagraphs.length > 0
        ? detailParagraphs.map((p) => `<li>${escapeHtml(p)}</li>`).join("")
        : `<li>Cozy stay at <strong>${safeProp}</strong> in ${safeLoc}.</li><li>Great time together with our group of ${input.guestCount}.</li><li>Unforgettable moments from ${safeDates}.</li>`;

    return {
      title: baseTitle,
      contentHtml: [
        `<h2>Top Moments from ${safeLoc}</h2>`,
        `<p>A quick snapshot of our trip at <strong>${safeProp}</strong> (${safeDates}):</p>`,
        `<ul>${bullets}</ul>`,
      ].join(""),
      extractionMode: "FALLBACK",
    };
  }

  // DRAFT or POLISH
  const bodyHtml =
    detailParagraphs.length > 0
      ? detailParagraphs.map((p) => `<p>${escapeHtml(p)}</p>`).join("")
      : `<p>We spent an unforgettable stay at <strong>${safeProp}</strong> in ${safeLoc} from ${safeDates} with a group of ${input.guestCount}.</p><p>From relaxing around the home to discovering the best local spots nearby, this getaway was filled with memories we can't wait to share.</p>`;

  return {
    title: baseTitle,
    contentHtml: [
      `<h2>${safeTitle}</h2>`,
      bodyHtml,
      `<h3>Favorite Takeaways</h3>`,
      `<ul><li><strong>Home:</strong> ${safeProp} (${safeLoc})</li><li><strong>Dates:</strong> ${safeDates}</li><li><strong>Would we return?</strong> Absolutely!</li></ul>`,
    ].join(""),
    extractionMode: "FALLBACK",
  };
}

export async function assistTripJournal(
  input: TripJournalAiInput
): Promise<TripJournalAiResult> {
  const existingPlain = stripHtmlTags(input.currentHtml ?? "");
  const notesPlain = (input.notes ?? "").trim();
  const location = [input.propertyCity, input.propertyState].filter(Boolean).join(", ");

  const actionInstructions: Record<JournalAiAction, string> = {
    DRAFT:
      "Write a warm, lively first draft of a shareable trip journal using the trip details and any notes provided.",
    POLISH:
      "Polish and elevate the existing journal draft into smooth, engaging prose with clean headings and bullet points while keeping every fact accurate.",
    HIGHLIGHTS:
      "Turn the trip details and notes into a crisp 'Top Highlights & Favorite Moments' summary with bullet points that friends and family will love reading.",
    ITINERARY:
      "Organize the trip details and notes into a clean day-by-day trip recap / itinerary with short headings and bullet points.",
  };

  const prompt = [
    `You are the Vacation Marketplace Guest Plus Trip Journal AI Assistant.`,
    `Task: ${actionInstructions[input.action]}`,
    `Property: ${input.propertyTitle}`,
    `Location: ${location}`,
    `Dates: ${input.checkIn} to ${input.checkOut}`,
    `Guests: ${input.guestCount}`,
    input.currentTitle ? `Current Title: ${input.currentTitle}` : "",
    existingPlain ? `Existing Journal Draft:\n${existingPlain.slice(0, 4000)}` : "",
    notesPlain ? `Additional Guest Notes / Requests:\n${notesPlain.slice(0, 1500)}` : "",
    `Rules:`,
    `- Never invent exact private street addresses, emails, phone numbers, or booking codes.`,
    `- Output ONLY valid JSON with shape: { "title": string, "contentHtml": string }`,
    `- For contentHtml, use clean semantic HTML tags only: <h2>, <h3>, <p>, <ul>, <li>, <strong>, <em>, <blockquote>.`,
    `- Keep it warm, vivid, concise (150-350 words), and ready to share with friends & family.`,
  ]
    .filter(Boolean)
    .join("\n");

  try {
    const response = await ai.models.generateContent({
      model: GEMINI_CHAT_MODEL,
      contents: prompt,
      config: {
        responseMimeType: "application/json",
        temperature: 0.65,
      },
    });

    const rawText = (response.text ?? "").trim();
    if (!rawText) {
      return buildFallbackJournal(input);
    }

    const cleaned = rawText
      .replace(/^```json\s*/i, "")
      .replace(/^```\s*/i, "")
      .replace(/\s*```$/i, "")
      .trim();

    const parsed = JSON.parse(cleaned) as { title?: unknown; contentHtml?: unknown };
    const title =
      typeof parsed.title === "string" && parsed.title.trim().length > 0
        ? parsed.title.trim().slice(0, 160)
        : input.currentTitle?.trim() || `Our Stay in ${location}`;
    const contentHtml =
      typeof parsed.contentHtml === "string" && parsed.contentHtml.trim().length > 0
        ? parsed.contentHtml.trim()
        : "";

    if (!contentHtml) {
      return buildFallbackJournal(input);
    }

    return {
      title,
      contentHtml,
      extractionMode: "AI",
    };
  } catch {
    return buildFallbackJournal(input);
  }
}
