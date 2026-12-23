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
    title: "Profile & ID Verification",
    content:
      "Use Profile & ID Verification to update your name, email address, phone number, address, and how you plan to use Vacation Marketplace. Both your email address and mobile phone number must be verified before booking stays, publishing a rental property, or purchasing an ad campaign.",
  },
  {
    category: "HOST_GUIDE",
    title: "Setting Up Host Payouts and Publishing a Listing",
    content:
      "Before changing a property status from DRAFT to ACTIVE, hosts must connect a payout account via Stripe Connect in Dashboard > Payout Setup. Once identity and bank details are verified by Stripe, you can publish your listing, set nightly rates, cleaning fees, security deposits, and block personal dates on your calendar.",
  },
  {
    category: "BOOKING_POLICIES",
    title: "How Booking Holds, Double-Booking Protection, and Payments Work",
    content:
      "When you select check-in and check-out dates and proceed to checkout, Vacation Marketplace places a temporary calendar hold while you complete payment via Stripe. After payment succeeds, the guest charge is held by the platform until one day after the scheduled check-in date, when the host payout is released to the host's Stripe Connect account. The host amount excludes the Vacation Marketplace service fee.",
  },
  {
    category: "BOOKING_POLICIES",
    title: "Cancellation Policies",
    content:
      "Hosts choose a Flexible, Moderate, or Strict cancellation policy for each listing. Current refund windows and percentages are configured by administrators and shown on the property listing. Booking cancellation terms are snapshotted when a reservation is created. The platform does not collect security deposits; any deposit collected separately must be returned in full.",
  },
  {
    category: "MONETIZATION",
    title: "Ad-Free Premium Accounts and Self-Serve Advertising",
    content:
      "Free accounts display promoted user listings and 3rd-party advertisements on the home page, search results, and listing sidebars. Upgrading to a Premium Account in Account > Subscription removes all advertisements across the entire platform. Verified users and hosts can also purchase promoted ad campaigns in Dashboard > Ads for the Home Hero, Search Top, or Listing Sidebar placements.",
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