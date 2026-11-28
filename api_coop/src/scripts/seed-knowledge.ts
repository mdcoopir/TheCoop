import "dotenv/config";
import { db, pool } from "../db/index.js";
import { aiKnowledgeDocs } from "../db/schema.js";
import { ai, GEMINI_EMBEDDING_MODEL } from "../lib/vertex.js";

interface SeedDoc {
  category: string;
  title: string;
  content: string;
}

const INITIAL_DOCS: SeedDoc[] = [
  {
    category: "VERIFICATION",
    title: "How to Verify Your Email and Phone Number",
    content:
      "To book a stay, publish a rental property, or purchase an ad campaign on The Coop, both your email address and phone number must be verified. Go to Account > Verification, click 'Send Verification Email' to confirm your inbox link, and enter your mobile number to receive a 6-digit SMS one-time passcode (OTP).",
  },
  {
    category: "LANDLORD_GUIDE",
    title: "Setting Up Landlord Payouts and Publishing a Listing",
    content:
      "Before changing a property status from DRAFT to ACTIVE, landlords must connect a payout account via Stripe Connect in Dashboard > Payout Setup. Once identity and bank details are verified by Stripe, you can publish your listing, set nightly rates, cleaning fees, security deposits, and block personal dates on your calendar.",
  },
  {
    category: "BOOKING_POLICIES",
    title: "How Booking Holds, Double-Booking Protection, and Payments Work",
    content:
      "When you select check-in and check-out dates and proceed to checkout, The Coop places a temporary hold on those dates while you complete payment via Stripe. Check-in starts on the first date and check-out occurs on the final date, allowing same-day turnovers without overlap. If payment is not completed, the hold is automatically released.",
  },
  {
    category: "MONETIZATION",
    title: "Ad-Free Premium Accounts and Self-Serve Advertising",
    content:
      "Free accounts display promoted user listings and 3rd-party advertisements on the home page, search results, and listing sidebars. Upgrading to a Premium Account in Account > Subscription removes all advertisements across the entire platform. Verified users and landlords can also purchase promoted ad campaigns in Dashboard > Ads for the Home Hero, Search Top, or Listing Sidebar placements.",
  },
];

async function seedKnowledgeBase() {
  console.log("Seeding AI knowledge base documents into Cloud SQL...");

  for (const doc of INITIAL_DOCS) {
    const embedRes = await ai.models.embedContent({
      model: GEMINI_EMBEDDING_MODEL,
      contents: `${doc.title}\n\n${doc.content}`,
    });

    const embedding = embedRes.embeddings?.[0]?.values;
    if (!embedding) {
      throw new Error(`Failed to generate embedding for "${doc.title}"`);
    }

    await db.insert(aiKnowledgeDocs).values({
      category: doc.category,
      title: doc.title,
      content: doc.content,
      embedding,
    });

    console.log(`Inserted: [${doc.category}] ${doc.title}`);
  }

  console.log("Knowledge base seeding complete.");
}

seedKnowledgeBase()
  .catch((err) => {
    console.error("Seed failed:", err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });