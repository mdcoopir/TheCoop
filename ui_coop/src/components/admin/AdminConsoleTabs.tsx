import { For, Show } from "solid-js";
import {
  Bell,
  BookOpen,
  DollarSign,
  FileText,
  Megaphone,
  Percent,
  Receipt,
  TrendingUp,
  Users,
  Wrench,
} from "@lucide/solid";

export type AdminConsoleTabKey =
  | "pricing"
  | "finance"
  | "tax"
  | "discounts"
  | "banners"
  | "policies"
  | "ads"
  | "knowledge"
  | "users"
  | "tools";

interface AdminConsoleTabsProps {
  active: AdminConsoleTabKey;
  onSelect: (tab: AdminConsoleTabKey) => void;
  pendingAdsCount?: number;
  knowledgeDocsCount?: number;
  showTestTools?: boolean;
}

export default function AdminConsoleTabs(props: AdminConsoleTabsProps) {
  const tabs = () => {
    const base: Array<{
      key: AdminConsoleTabKey;
      label: string;
      badge?: number;
      badgeClass?: string;
    }> = [
      { key: "pricing", label: "Platform Pricing" },
      { key: "finance", label: "Platform Finance" },
      { key: "tax", label: "Tax & 1099" },
      { key: "discounts", label: "Discounts & Groups" },
      { key: "banners", label: "System Banners" },
      { key: "policies", label: "Cancellation Policies" },
      {
        key: "ads",
        label: "Ad Moderation",
        badge: props.pendingAdsCount && props.pendingAdsCount > 0 ? props.pendingAdsCount : undefined,
        badgeClass: "badge-warning",
      },
      {
        key: "knowledge",
        label: "AI Knowledge Base",
        badge:
          props.knowledgeDocsCount && props.knowledgeDocsCount > 0
            ? props.knowledgeDocsCount
            : undefined,
        badgeClass: "badge-ghost",
      },
      { key: "users", label: "Users & Roles" },
    ];

    if (props.showTestTools) {
      base.push({ key: "tools", label: "Test Tools" });
    }
    return base;
  };

  const renderIcon = (key: AdminConsoleTabKey) => {
    switch (key) {
      case "pricing":
        return <DollarSign class="w-4 h-4 shrink-0" />;
      case "finance":
        return <TrendingUp class="w-4 h-4 shrink-0" />;
      case "tax":
        return <Receipt class="w-4 h-4 shrink-0" />;
      case "discounts":
        return <Percent class="w-4 h-4 shrink-0" />;
      case "banners":
        return <Bell class="w-4 h-4 shrink-0" />;
      case "policies":
        return <FileText class="w-4 h-4 shrink-0" />;
      case "ads":
        return <Megaphone class="w-4 h-4 shrink-0" />;
      case "knowledge":
        return <BookOpen class="w-4 h-4 shrink-0" />;
      case "users":
        return <Users class="w-4 h-4 shrink-0" />;
      case "tools":
        return <Wrench class="w-4 h-4 shrink-0" />;
    }
  };

  return (
    <nav aria-label="Admin Console Sections">
      <div
        role="tablist"
        class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2"
      >
        <For each={tabs()}>
          {(tab) => {
            const isActive = () => props.active === tab.key;
            return (
              <button
                type="button"
                role="tab"
                aria-selected={isActive() ? "true" : "false"}
                onClick={() => props.onSelect(tab.key)}
                class={`min-h-[3rem] rounded-box border px-3 py-2 text-left flex items-center justify-between gap-2 transition cursor-pointer ${
                  isActive()
                    ? "border-primary bg-primary/10 text-primary ring-1 ring-primary shadow-sm"
                    : "border-base-300 bg-base-100 hover:border-primary/50 hover:bg-base-200/50"
                }`}
              >
                <span class="flex items-center gap-2 min-w-0">
                  {renderIcon(tab.key)}
                  <span class="text-xs font-semibold leading-tight">{tab.label}</span>
                </span>
                <Show when={typeof tab.badge === "number"}>
                  <span class={`badge badge-xs shrink-0 ${tab.badgeClass ?? "badge-ghost"}`}>
                    {tab.badge}
                  </span>
                </Show>
              </button>
            );
          }}
        </For>
      </div>
    </nav>
  );
}
