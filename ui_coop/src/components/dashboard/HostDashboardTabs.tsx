import { Show } from "solid-js";
import { Building2, BarChart3, CalendarDays, MessageSquare, Megaphone, Plug } from "@lucide/solid";

export type HostDashboardTabKey =
  | "overview"
  | "calendar"
  | "financials"
  | "messages"
  | "ads"
  | "integrations";

interface HostDashboardTabsProps {
  active: HostDashboardTabKey;
  onSelect: (tab: HostDashboardTabKey) => void;
  pendingChangeRequestsCount?: number;
}

export default function HostDashboardTabs(props: HostDashboardTabsProps) {
  const tabs: Array<{
    key: HostDashboardTabKey;
    label: string;
    icon: HostDashboardTabKey;
  }> = [
    { key: "overview", label: "Overview & Listings", icon: "overview" },
    { key: "calendar", label: "Calendar", icon: "calendar" },
    { key: "financials", label: "Earnings & Taxes", icon: "financials" },
    { key: "messages", label: "Inbox & Auto-Messages", icon: "messages" },
    { key: "ads", label: "Ad Manager", icon: "ads" },
    { key: "integrations", label: "PMS & OwnerRez", icon: "integrations" },
  ];

  const renderIcon = (icon: HostDashboardTabKey) => {
    switch (icon) {
      case "overview":
        return <Building2 class="w-4 h-4 shrink-0" />;
      case "calendar":
        return <CalendarDays class="w-4 h-4 shrink-0" />;
      case "financials":
        return <BarChart3 class="w-4 h-4 shrink-0" />;
      case "messages":
        return <MessageSquare class="w-4 h-4 shrink-0" />;
      case "ads":
        return <Megaphone class="w-4 h-4 shrink-0" />;
      case "integrations":
        return <Plug class="w-4 h-4 shrink-0" />;
    }
  };

  return (
    <nav aria-label="Host Dashboard Sections">
      <div
        role="tablist"
        class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
      >
        {tabs.map((tab) => {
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
                {renderIcon(tab.icon)}
                <span class="text-xs font-semibold leading-tight">{tab.label}</span>
              </span>
              <Show
                when={
                  tab.key === "calendar" &&
                  (props.pendingChangeRequestsCount ?? 0) > 0
                }
              >
                <span class="badge badge-warning badge-xs font-bold shrink-0">
                  {props.pendingChangeRequestsCount}
                </span>
              </Show>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
