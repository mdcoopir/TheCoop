import { Show } from "solid-js";
import { Building2, BarChart3, CalendarDays, MessageSquare, Megaphone } from "@lucide/solid";

export type HostDashboardTabKey = "overview" | "calendar" | "financials" | "messages" | "ads";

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
    }
  };

  return (
    <nav aria-label="Host Dashboard Sections" class="border-b border-base-300 overflow-x-auto">
      <div role="tablist" class="tabs tabs-border flex-nowrap min-w-max gap-1">
        {tabs.map((tab) => {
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
              {renderIcon(tab.icon)}
              <span>{tab.label}</span>
              <Show
                when={
                  tab.key === "calendar" &&
                  (props.pendingChangeRequestsCount ?? 0) > 0
                }
              >
                <span class="badge badge-warning badge-xs font-bold">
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
