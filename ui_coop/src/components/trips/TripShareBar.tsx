import { Show, createSignal } from "solid-js";
import {
  Check,
  Copy,
  ExternalLink,
  Mail,
  MessageCircle,
  Share2,
} from "@lucide/solid";

interface TripShareBarProps {
  shareUrl: string;
  title: string;
  destination: string;
  showPreviewLink?: boolean;
}

export function buildTripShareLinks(params: {
  shareUrl: string;
  title: string;
  destination: string;
}) {
  const headline = `${params.title} (${params.destination})`;
  const message = `Check out my trip journal: ${headline}`;
  const fullTextWithUrl = `${message} ${params.shareUrl}`;

  return {
    emailHref: `mailto:?subject=${encodeURIComponent(headline)}&body=${encodeURIComponent(
      `${message}\n\nRead it here:\n${params.shareUrl}`
    )}`,
    smsHref: `sms:?&body=${encodeURIComponent(fullTextWithUrl)}`,
    facebookHref: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(
      params.shareUrl
    )}`,
    xHref: `https://twitter.com/intent/tweet?text=${encodeURIComponent(
      message
    )}&url=${encodeURIComponent(params.shareUrl)}`,
    tiktokCaption: `${message} #travel #vacation #vacationmarketplace ${params.shareUrl}`,
  };
}

export default function TripShareBar(props: TripShareBarProps) {
  const [copiedMode, setCopiedMode] = createSignal<"link" | "tiktok" | null>(null);

  const links = () =>
    buildTripShareLinks({
      shareUrl: props.shareUrl,
      title: props.title,
      destination: props.destination,
    });

  const copyText = async (text: string, mode: "link" | "tiktok") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => {
        setCopiedMode((cur) => (cur === mode ? null : cur));
      }, 3000);
    } catch {
      // Fallback: user can select from the readonly link box
    }
  };

  const handleShareTikTok = async () => {
    const caption = links().tiktokCaption;
    await copyText(caption, "tiktok");
    window.open("https://www.tiktok.com/upload", "_blank", "noopener,noreferrer");
  };

  const handleNativeShare = async () => {
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: props.title,
          text: `Check out my trip journal: ${props.title} (${props.destination})`,
          url: props.shareUrl,
        });
      } catch {
        // User cancelled native share sheet
      }
    }
  };

  const supportsNativeShare = () =>
    typeof navigator !== "undefined" && typeof navigator.share === "function";

  return (
    <div class="rounded-box border border-primary/30 bg-primary/5 p-3.5 space-y-3">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <span class="text-xs font-bold flex items-center gap-1.5 text-primary">
          <Share2 class="w-3.5 h-3.5" /> Share with Friends &amp; Family
        </span>
        <Show when={props.showPreviewLink !== false}>
          <a
            href={props.shareUrl}
            target="_blank"
            rel="noopener noreferrer"
            class="link link-primary text-xs inline-flex items-center gap-1 font-medium"
          >
            Preview Shared Page <ExternalLink class="w-3 h-3" />
          </a>
        </Show>
      </div>

      {/* Direct Shareable Link */}
      <div class="flex items-center gap-1.5">
        <input
          type="text"
          readonly
          aria-label="Shareable trip journal link"
          value={props.shareUrl}
          class="input input-bordered input-xs flex-1 font-mono text-[11px] bg-base-100"
        />
        <button
          type="button"
          class="btn btn-primary btn-xs gap-1 shrink-0"
          onClick={() => void copyText(props.shareUrl, "link")}
        >
          <Show when={copiedMode() === "link"} fallback={<Copy class="w-3 h-3" />}>
            <Check class="w-3 h-3" />
          </Show>
          {copiedMode() === "link" ? "Link Copied!" : "Copy Link"}
        </button>
      </div>

      {/* Share Channel Buttons */}
      <div class="flex flex-wrap items-center gap-1.5">
        <a
          href={links().emailHref}
          class="btn btn-outline btn-xs gap-1 bg-base-100"
        >
          <Mail class="w-3.5 h-3.5" /> Email
        </a>

        <a
          href={links().smsHref}
          class="btn btn-outline btn-xs gap-1 bg-base-100"
        >
          <MessageCircle class="w-3.5 h-3.5" /> Text / SMS
        </a>

        <a
          href={links().facebookHref}
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-outline btn-xs gap-1 bg-base-100"
        >
          Facebook
        </a>

        <button
          type="button"
          class="btn btn-outline btn-xs gap-1 bg-base-100"
          onClick={() => void handleShareTikTok()}
        >
          {copiedMode() === "tiktok" ? "Copied for TikTok!" : "TikTok"}
        </button>

        <a
          href={links().xHref}
          target="_blank"
          rel="noopener noreferrer"
          class="btn btn-outline btn-xs gap-1 bg-base-100"
        >
          X (Twitter)
        </a>

        <Show when={supportsNativeShare()}>
          <button
            type="button"
            class="btn btn-ghost btn-xs gap-1"
            onClick={() => void handleNativeShare()}
          >
            <Share2 class="w-3 h-3" /> More...
          </button>
        </Show>
      </div>

      <Show when={copiedMode() === "tiktok"}>
        <p class="text-[11px] text-primary font-medium">
          Your TikTok caption &amp; trip link were copied to your clipboard — paste them into your
          TikTok post!
        </p>
      </Show>
    </div>
  );
}
