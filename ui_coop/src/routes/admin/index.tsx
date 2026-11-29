import { For, Show, createEffect, createSignal } from "solid-js";
import { Title } from "@solidjs/meta";
import {
  ShieldCheck,
  Megaphone,
  BookOpen,
  Check,
  X,
  ExternalLink,
  PlusCircle,
  Trash2,
  Sparkles,
} from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";

interface PendingAdCampaign {
  id: string;
  placement: "HOME_HERO" | "SEARCH_TOP" | "LISTING_SIDEBAR";
  title: string;
  imageUrl: string;
  targetUrl: string;
  amountPaidCents: number;
  status: string;
  createdAt: string;
  advertiserEmail: string | null;
}

interface KnowledgeDoc {
  id: string;
  category: string;
  title: string;
  content: string;
  updatedAt: string;
}

type KnowledgeCategory =
  | "LANDLORD_GUIDE"
  | "TENANT_FAQ"
  | "POLICIES"
  | "VERIFICATION"
  | "BILLING_ADS";

const DEFAULT_SEED_DOCS: Array<{
  category: KnowledgeCategory;
  title: string;
  content: string;
}> = [
  {
    category: "VERIFICATION",
    title: "Account Verification Requirements (Email & SMS OTP)",
    content:
      "All users on The Coop must verify both their email address and mobile phone number via SMS OTP before booking stays, creating property listings, or purchasing self-serve ad campaigns. Landlords must also complete Stripe Connect payout onboarding before switching a listing from DRAFT to ACTIVE.",
  },
  {
    category: "POLICIES",
    title: "Booking Pricing, Service Fees, and Security Holds",
    content:
      "Reservations include the host's nightly rate (plus any seasonal rate overrides), an optional one-time cleaning fee, and a 12% Coop platform service fee. If a property specifies a refundable security deposit, it is held at checkout and released after checkout inspection.",
  },
  {
    category: "BILLING_ADS",
    title: "Coop Premium Ad-Free Membership & Self-Serve Ads",
    content:
      "Coop Premium members ($9.99/month or $89.99/year via Stripe Billing) browse 100% ad-free with all user-paid banners and 3rd-party display ads suppressed across every page. Verified users can promote listings or businesses via Self-Serve Ad Campaigns ($50/day Home Hero, $25/day Search Top, $15/day Listing Sidebar) subject to admin moderation approval.",
  },
];

export default function AdminDashboardPage() {
  const { user, loading, getIdToken } = useAuth();

  const [pendingAds, setPendingAds] = createSignal<PendingAdCampaign[]>([]);
  const [knowledgeDocs, setKnowledgeDocs] = createSignal<KnowledgeDoc[]>([]);
  const [fetching, setFetching] = createSignal(true);
  const [moderatingId, setModeratingId] = createSignal<string | null>(null);

  // Knowledge Doc Form State
  const [docCategory, setDocCategory] = createSignal<KnowledgeCategory>("TENANT_FAQ");
  const [docTitle, setDocTitle] = createSignal("");
  const [docContent, setDocContent] = createSignal("");
  const [savingDoc, setSavingDoc] = createSignal(false);
  const [seedingDefaults, setSeedingDefaults] = createSignal(false);

  const [feedback, setFeedback] = createSignal<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const isAdmin = () => user()?.role === "ADMIN";

  const loadAdminData = async () => {
    setFetching(true);
    try {
      const token = await getIdToken();
      const headers = { Authorization: `Bearer ${token}` };

      const [adsRes, docsRes] = await Promise.all([
        fetch(`${import.meta.env.VITE_API_URL}/api/admin/ads/pending`, { headers }),
        fetch(`${import.meta.env.VITE_API_URL}/api/admin/knowledge-docs`, { headers }),
      ]);

      if (adsRes.ok) {
        const adsData = (await adsRes.json()) as { campaigns?: PendingAdCampaign[] };
        setPendingAds(adsData.campaigns ?? []);
      }
      if (docsRes.ok) {
        const docsData = (await docsRes.json()) as { docs?: KnowledgeDoc[] };
        setKnowledgeDocs(docsData.docs ?? []);
      }
    } finally {
      setFetching(false);
    }
  };

  createEffect(
    () => user(),
    (currentUser) => {
      if (currentUser?.role === "ADMIN") {
        void loadAdminData();
      } else if (currentUser) {
        setFetching(false);
      }
    }
  );

  const handleModerateAd = async (campaignId: string, decision: "APPROVE" | "REJECT") => {
    setModeratingId(campaignId);
    setFeedback(null);

    try {
      const token = await getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL}/api/admin/ads/${campaignId}/moderate`,
        {
          method: "PATCH",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ decision }),
        }
      );

      if (!res.ok) {
        const errData = (await res.json()) as { error?: string };
        setFeedback({ type: "error", text: errData.error || "Failed to moderate ad campaign." });
        return;
      }

      setPendingAds((prev) => prev.filter((c) => c.id !== campaignId));
      setFeedback({
        type: "success",
        text:
          decision === "APPROVE"
            ? "Ad campaign approved and set to ACTIVE."
            : "Ad campaign rejected.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error moderating ad campaign." });
    } finally {
      setModeratingId(null);
    }
  };

  const handleCreateDoc = async (e: Event) => {
    e.preventDefault();
    setSavingDoc(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      const res = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/knowledge-docs`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          category: docCategory(),
          title: docTitle().trim(),
          content: docContent().trim(),
        }),
      });

      const data = (await res.json()) as { doc?: KnowledgeDoc; error?: string };
      if (!res.ok || !data.doc) {
        setFeedback({
          type: "error",
          text: data.error || "Failed to embed and save knowledge document.",
        });
        return;
      }

      const createdDoc = data.doc;
      setKnowledgeDocs((prev) => [createdDoc, ...prev]);
      setDocTitle("");
      setDocContent("");
      setFeedback({
        type: "success",
        text: "Document embedded via Vertex AI and added to pgvector RAG knowledge base.",
      });
    } catch {
      setFeedback({ type: "error", text: "Network error saving knowledge document." });
    } finally {
      setSavingDoc(false);
    }
  };

  const handleSeedDefaultDocs = async () => {
    setSeedingDefaults(true);
    setFeedback(null);

    try {
      const token = await getIdToken();
      let addedCount = 0;

      for (const seed of DEFAULT_SEED_DOCS) {
        const res = await fetch(`${import.meta.env.VITE_API_URL}/api/admin/knowledge-docs`, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(seed),
        });
        if (res.ok) {
          addedCount += 1;
        }
      }

      await loadAdminData();
      setFeedback({
        type: "success",
        text: `Seeded ${addedCount} core platform documents into pgvector.`,
      });
    } catch {
      setFeedback({ type: "error", text: "Error seeding default RAG documentation." });
    } finally {
      setSeedingDefaults(false);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    setFeedback(null);
    try {
      const token = await getIdToken();
      const res = await fetch(
        `${import.meta.env.VITE_API_URL}/api/admin/knowledge-docs/${docId}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${token}` },
        }
      );

      if (res.ok) {
        setKnowledgeDocs((prev) => prev.filter((d) => d.id !== docId));
        setFeedback({ type: "success", text: "Knowledge document removed." });
      }
    } catch {
      setFeedback({ type: "error", text: "Network error deleting document." });
    }
  };

  return (
    <main class="max-w-6xl mx-auto px-4 py-6 space-y-6">
      <Title>Admin Moderation & AI RAG Knowledge Base | The Coop</Title>

      <div class="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 class="text-2xl font-bold flex items-center gap-2">
            <ShieldCheck class="w-6 h-6 text-primary" /> Platform Admin Console
          </h1>
          <p class="text-sm opacity-75">
            Review paid ad creatives and manage Vertex AI RAG knowledge base embeddings.
          </p>
        </div>
      </div>

      <Show when={feedback()}>
        {(msg) => (
          <div class={`alert ${msg().type === "success" ? "alert-success" : "alert-error"} text-sm`}>
            <span>{msg().text}</span>
          </div>
        )}
      </Show>

      <Show
        when={!loading()}
        fallback={<div class="skeleton h-96 w-full rounded-box" />}
      >
        <Show
          when={isAdmin()}
          fallback={
            <div class="card bg-base-200 p-10 text-center space-y-2">
              <h2 class="text-lg font-bold">Administrator Access Required</h2>
              <p class="text-sm opacity-75">
                Your account must have the <code>ADMIN</code> role to moderate ad campaigns or
                manage AI knowledge docs.
              </p>
              <div class="pt-2">
                <a href="/search" class="btn btn-primary btn-sm">
                  Return to Search
                </a>
              </div>
            </div>
          }
        >
          <div class="space-y-8">
            {/* ============================================================= */}
            {/* SECTION 1: PENDING AD CAMPAIGN MODERATION QUEUE               */}
            {/* ============================================================= */}
            <section class="space-y-3">
              <div class="flex items-center justify-between">
                <h2 class="text-lg font-bold flex items-center gap-2">
                  <Megaphone class="w-5 h-5 text-primary" /> Ad Moderation Queue (
                  {pendingAds().length} Pending)
                </h2>
              </div>

              <Show
                when={!fetching()}
                fallback={<div class="skeleton h-40 w-full rounded-box" />}
              >
                <Show
                  when={pendingAds().length > 0}
                  fallback={
                    <div class="card bg-base-200 p-6 text-center text-sm opacity-75">
                      No paid ad campaigns currently awaiting moderation review.
                    </div>
                  }
                >
                  <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <For each={pendingAds()}>
                      {(ad) => (
                        <div class="card bg-base-100 border border-base-300 shadow-sm overflow-hidden">
                          <figure class="h-40 bg-base-200 relative">
                            <img
                              src={ad.imageUrl}
                              alt={ad.title}
                              class="w-full h-full object-cover"
                            />
                            <span class="badge badge-neutral badge-sm absolute top-2 left-2">
                              {ad.placement}
                            </span>
                            <span class="badge badge-success badge-sm absolute top-2 right-2">
                              ${(ad.amountPaidCents / 100).toFixed(2)} Paid
                            </span>
                          </figure>

                          <div class="card-body p-4 space-y-2">
                            <div>
                              <h3 class="font-bold text-base">{ad.title}</h3>
                              <p class="text-xs opacity-70">
                                Advertiser: {ad.advertiserEmail ?? "Unknown"}
                              </p>
                            </div>

                            <a
                              href={ad.targetUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              class="link link-primary text-xs flex items-center gap-1 truncate"
                            >
                              <ExternalLink class="w-3.5 h-3.5 shrink-0" />
                              {ad.targetUrl}
                            </a>

                            <div class="flex items-center justify-end gap-2 pt-2 border-t border-base-200">
                              <button
                                type="button"
                                class="btn btn-error btn-outline btn-xs gap-1"
                                disabled={moderatingId() === ad.id}
                                onClick={() => void handleModerateAd(ad.id, "REJECT")}
                              >
                                <X class="w-3.5 h-3.5" /> Reject
                              </button>
                              <button
                                type="button"
                                class="btn btn-success btn-xs gap-1"
                                disabled={moderatingId() === ad.id}
                                onClick={() => void handleModerateAd(ad.id, "APPROVE")}
                              >
                                <Check class="w-3.5 h-3.5" /> Approve & Go Live
                              </button>
                            </div>
                          </div>
                        </div>
                      )}
                    </For>
                  </div>
                </Show>
              </Show>
            </section>

            {/* ============================================================= */}
            {/* SECTION 2: AI RAG KNOWLEDGE BASE (ai_knowledge_docs)          */}
            {/* ============================================================= */}
            <section class="grid grid-cols-1 lg:grid-cols-5 gap-6 pt-4 border-t border-base-300">
              {/* Left 2 Columns: Add / Embed New Knowledge Document */}
              <form
                onSubmit={handleCreateDoc}
                class="lg:col-span-2 card bg-base-100 border border-base-300 shadow-sm p-5 space-y-4 h-fit"
              >
                <div class="flex items-center justify-between">
                  <h2 class="font-bold text-base flex items-center gap-2">
                    <Sparkles class="w-4 h-4 text-primary" /> Add RAG Knowledge Doc
                  </h2>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs"
                    disabled={seedingDefaults()}
                    onClick={() => void handleSeedDefaultDocs()}
                  >
                    {seedingDefaults() ? "Seeding..." : "Seed Defaults"}
                  </button>
                </div>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Category</span>
                  <select
                    class="select select-bordered select-sm w-full"
                    value={docCategory()}
                    onChange={(e) => setDocCategory(e.currentTarget.value as KnowledgeCategory)}
                  >
                    <option value="TENANT_FAQ">Tenant FAQ</option>
                    <option value="LANDLORD_GUIDE">Landlord Guide</option>
                    <option value="POLICIES">Booking & Fee Policies</option>
                    <option value="VERIFICATION">Verification & Trust</option>
                    <option value="BILLING_ADS">Subscriptions & Ads</option>
                  </select>
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">Document Title</span>
                  <input
                    type="text"
                    placeholder="e.g. Cancellation & Security Deposit Policy"
                    class="input input-bordered input-sm w-full"
                    value={docTitle()}
                    onInput={(e) => setDocTitle(e.currentTarget.value)}
                    required
                  />
                </label>

                <label class="form-control">
                  <span class="label-text text-xs font-semibold mb-1">
                    Content (Embedded via Vertex AI text-embedding)
                  </span>
                  <textarea
                    rows={6}
                    placeholder="Write clear, factual platform rules and instructions for the AI assistant to retrieve..."
                    class="textarea textarea-bordered text-xs w-full"
                    value={docContent()}
                    onInput={(e) => setDocContent(e.currentTarget.value)}
                    required
                  />
                </label>

                <button
                  type="submit"
                  class="btn btn-primary btn-sm w-full gap-1.5"
                  disabled={savingDoc()}
                >
                  <PlusCircle class="w-4 h-4" />
                  {savingDoc() ? "Generating Embedding..." : "Embed & Save Document"}
                </button>
              </form>

              {/* Right 3 Columns: Indexed pgvector Documents List */}
              <div class="lg:col-span-3 space-y-3">
                <h2 class="font-bold text-base flex items-center gap-2">
                  <BookOpen class="w-4 h-4 text-primary" /> Indexed RAG Knowledge Base (
                  {knowledgeDocs().length})
                </h2>

                <Show
                  when={!fetching()}
                  fallback={<div class="skeleton h-64 w-full rounded-box" />}
                >
                  <Show
                    when={knowledgeDocs().length > 0}
                    fallback={
                      <div class="card bg-base-200 p-8 text-center space-y-2">
                        <p class="text-sm font-semibold">Knowledge base is currently empty</p>
                        <p class="text-xs opacity-75">
                          Click "Seed Defaults" on the left to populate core verification, pricing,
                          and subscription docs for the AI assistant.
                        </p>
                      </div>
                    }
                  >
                    <div class="space-y-3">
                      <For each={knowledgeDocs()}>
                        {(doc) => (
                          <div class="card bg-base-100 border border-base-300 p-4 space-y-1.5">
                            <div class="flex items-start justify-between gap-2">
                              <div>
                                <span class="badge badge-outline badge-xs mb-1">
                                  {doc.category}
                                </span>
                                <h3 class="font-bold text-sm">{doc.title}</h3>
                              </div>
                              <button
                                type="button"
                                class="btn btn-ghost btn-xs text-error"
                                title="Delete document"
                                onClick={() => void handleDeleteDoc(doc.id)}
                              >
                                <Trash2 class="w-3.5 h-3.5" />
                              </button>
                            </div>
                            <p class="text-xs opacity-80 whitespace-pre-line">{doc.content}</p>
                          </div>
                        )}
                      </For>
                    </div>
                  </Show>
                </Show>
              </div>
            </section>
          </div>
        </Show>
      </Show>
    </main>
  );
}