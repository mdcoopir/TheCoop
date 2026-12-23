import { For, Show } from "solid-js";
import {
  AlertCircle,
  CalendarDays,
  CheckCircle2,
  DollarSign,
  ImagePlus,
  MapPin,
  ShieldCheck,
  Users,
} from "@lucide/solid";

export type ListPropertyTabKey =
  | "basics"
  | "space"
  | "pricing"
  | "calendar"
  | "policies"
  | "photos";

export const LIST_PROPERTY_TAB_ORDER: ListPropertyTabKey[] = [
  "basics",
  "space",
  "pricing",
  "calendar",
  "policies",
  "photos",
];

export interface ListPropertyTabStatus {
  missingItems: string[];
}

export type ListPropertyTabStatusMap = Partial<
  Record<ListPropertyTabKey, ListPropertyTabStatus>
>;

interface ListPropertyTabsProps {
  active: ListPropertyTabKey;
  onSelect: (tab: ListPropertyTabKey) => void;
  photoCount?: number;
  calendarBlockCount?: number;
  tabStatus?: ListPropertyTabStatusMap;
}

export default function ListPropertyTabs(props: ListPropertyTabsProps) {
  const tabs = () => [
    { key: "basics" as const, step: 1, label: "Location & Details" },
    { key: "space" as const, step: 2, label: "Space & Amenities" },
    { key: "pricing" as const, step: 3, label: "Pricing & Fees" },
    { key: "calendar" as const, step: 4, label: "Calendar" },
    { key: "policies" as const, step: 5, label: "Policies & Sync" },
    { key: "photos" as const, step: 6, label: "Photos" },
  ];

  const getMissingItems = (key: ListPropertyTabKey): string[] =>
    props.tabStatus?.[key]?.missingItems ?? [];

  const activeMissingItems = () => getMissingItems(props.active);

  const renderIcon = (key: ListPropertyTabKey) => {
    switch (key) {
      case "basics":
        return <MapPin class="w-3.5 h-3.5 shrink-0" />;
      case "space":
        return <Users class="w-3.5 h-3.5 shrink-0" />;
      case "pricing":
        return <DollarSign class="w-3.5 h-3.5 shrink-0" />;
      case "calendar":
        return <CalendarDays class="w-3.5 h-3.5 shrink-0" />;
      case "policies":
        return <ShieldCheck class="w-3.5 h-3.5 shrink-0" />;
      case "photos":
        return <ImagePlus class="w-3.5 h-3.5 shrink-0" />;
    }
  };

  return (
    <div class="space-y-2.5">
      <nav aria-label="List Your Property Sections">
        <div
          role="tablist"
          class="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2"
        >
          <For each={tabs()}>
            {(tab) => {
              const isActive = () => props.active === tab.key;
              const missing = () => getMissingItems(tab.key);
              const missingCount = () => missing().length;
              const isPhotos = tab.key === "photos";
              const isCalendar = tab.key === "calendar";
              const photoCount = () => props.photoCount ?? 0;
              const blockCount = () => props.calendarBlockCount ?? 0;
              const tooltip = () =>
                missingCount() > 0
                  ? `Needs more info: ${missing().join(", ")}`
                  : isPhotos && photoCount() === 0
                    ? "Optional for draft — add photos before publishing live"
                    : isCalendar
                      ? "All future dates default to available — block personal/maintenance dates or set custom date rates"
                      : "All required info completed";

              return (
                <button
                  type="button"
                  role="tab"
                  aria-selected={isActive() ? "true" : "false"}
                  title={tooltip()}
                  onClick={() => props.onSelect(tab.key)}
                  class={`min-h-[3.5rem] rounded-box border px-2.5 py-2 text-left flex flex-col justify-between gap-1 transition cursor-pointer ${
                    isActive()
                      ? "border-primary bg-primary/10 text-primary ring-1 ring-primary shadow-sm"
                      : missingCount() > 0
                        ? "border-warning/50 bg-base-100 hover:border-warning hover:bg-warning/5"
                        : "border-base-300 bg-base-100 hover:border-primary/50 hover:bg-base-200/50"
                  }`}
                >
                  <div class="flex items-center justify-between gap-1 w-full">
                    <span
                      class={`inline-flex items-center gap-1 text-[11px] font-bold ${
                        isActive() ? "text-primary" : "opacity-70"
                      }`}
                    >
                      {renderIcon(tab.key)}
                      <span>{tab.step}.</span>
                    </span>

                    <Show when={missingCount() > 0}>
                      <span
                        class="badge badge-warning badge-xs gap-0.5 font-semibold"
                        aria-label={`${missingCount()} required ${
                          missingCount() === 1 ? "item" : "items"
                        } needed`}
                      >
                        <AlertCircle class="w-2.5 h-2.5" />
                        {missingCount()}
                      </span>
                    </Show>

                    <Show when={missingCount() === 0 && isCalendar}>
                      <Show
                        when={blockCount() > 0}
                        fallback={
                          <span class="badge badge-ghost badge-xs opacity-75">Optional</span>
                        }
                      >
                        <span class="badge badge-info badge-xs">{blockCount()}</span>
                      </Show>
                    </Show>

                    <Show when={missingCount() === 0 && isPhotos}>
                      <Show
                        when={photoCount() > 0}
                        fallback={
                          <span class="badge badge-ghost badge-xs opacity-75">Optional</span>
                        }
                      >
                        <span class="badge badge-success badge-xs gap-0.5">
                          <CheckCircle2 class="w-2.5 h-2.5" />
                          {photoCount()}
                        </span>
                      </Show>
                    </Show>

                    <Show
                      when={
                        missingCount() === 0 &&
                        !isPhotos &&
                        !isCalendar &&
                        Boolean(props.tabStatus)
                      }
                    >
                      <CheckCircle2
                        class="w-3.5 h-3.5 text-success shrink-0"
                        aria-label="Tab complete"
                      />
                    </Show>
                  </div>

                  <span class="text-xs font-semibold leading-tight">
                    {tab.label}
                  </span>
                </button>
              );
            }}
          </For>
        </div>
      </nav>

      <Show when={activeMissingItems().length > 0}>
        <div
          class="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-lg border border-warning/35 bg-warning/10 px-3 py-1.5 text-xs"
          role="status"
          aria-live="polite"
        >
          <span class="font-semibold text-warning-content flex items-center gap-1 shrink-0">
            <AlertCircle class="w-3.5 h-3.5 text-warning shrink-0" />
            Needs info on this tab:
          </span>
          <span class="opacity-85">{activeMissingItems().join(" · ")}</span>
        </div>
      </Show>
    </div>
  );
}
