import { For, Show } from "solid-js";
import {
  Bell,
  BookOpen,
  DollarSign,
  FileText,
  Megaphone,
  Percent,
  Users,
  Wrench,
} from "@lucide/solid";

export type AdminConsoleTabKey =
  | "pricing"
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
    <nav aria-label="Admin Console Sections" class="border-b border-base-300 overflow-x-auto">
      <div role="tablist" class="tabs tabs-border flex-nowrap min-w-max gap-1">
        <For each={tabs()}>
          {(tab) => {
            const isActive = () => props.active === tab.key;
            return (
              <button
                type="button"
                role="tab"
                aria-selected={isActive() ? "true" : "false"}
                onClick={() => props.onSelect(tab.key)}
                class={`tab gap-1.5 font-medium whitespace-nowrap cursor-pointer ${
                  isActive()
                    ? "tab-active text-primary font-semibold"
                    : "opacity-75 hover:opacity-100"
                }`}
              >
                {renderIcon(tab.key)}
                <span>{tab.label}</span>
                <Show when={typeof tab.badge === "number"}>
                  <span class={`badge badge-xs ${tab.badgeClass ?? "badge-ghost"}`}>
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
