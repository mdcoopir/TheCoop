import { For, Show, createMemo } from "solid-js";
import { BedDouble, Plus, Trash2, Users } from "@lucide/solid";
import {
  BED_TYPE_OPTIONS,
  createBedItem,
  getBedTypeOption,
  summarizeBedConfigurations,
  type BedConfigurationItem,
  type BedType,
} from "~/lib/bed-configurations";

interface BedConfigurationsEditorProps {
  beds: BedConfigurationItem[];
  onChange: (next: BedConfigurationItem[]) => void;
}

const QUICK_ADD_PRESETS: Array<{ label: string; type: BedType; room: string }> = [
  { label: "+ King (2)", type: "KING", room: "Primary Bedroom" },
  { label: "+ Queen (2)", type: "QUEEN", room: "Bedroom" },
  { label: "+ Twin (1)", type: "TWIN", room: "Bedroom" },
  { label: "+ Bunk Bed (2)", type: "BUNK_TWIN_OVER_TWIN", room: "Bunk Room" },
  { label: "+ Sofa Bed (2)", type: "SOFA_BED", room: "Living Room" },
  { label: "+ Couch (1)", type: "COUCH", room: "Living Room" },
];

export default function BedConfigurationsEditor(props: BedConfigurationsEditorProps) {
  const totals = createMemo(() => summarizeBedConfigurations(props.beds));

  const updateRow = (id: string, patch: Partial<BedConfigurationItem>) => {
    props.onChange(
      props.beds.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  };

  const handleBedTypeChange = (id: string, nextType: BedType) => {
    const meta = getBedTypeOption(nextType);
    updateRow(id, {
      bedType: nextType,
      sleepCapacity: meta.defaultSleepCapacity,
    });
  };

  const addBed = (type: BedType = "QUEEN", room = "") => {
    props.onChange([...props.beds, createBedItem(type, room)]);
  };

  const removeBed = (id: string) => {
    if (props.beds.length <= 1) return;
    props.onChange(props.beds.filter((item) => item.id !== id));
  };

  return (
    <div class="rounded-box border border-base-300 bg-base-200/40 p-4 space-y-3">
      <div class="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 class="text-sm font-bold flex items-center gap-1.5">
            <BedDouble class="w-4 h-4 text-primary" /> Beds &amp; Sleeping Capacity
          </h3>
          <p class="text-xs opacity-75">
            List every bed and its sleep capacity. <strong>Total Beds</strong> and{" "}
            <strong>Max Guests</strong> are calculated automatically from your beds below.
          </p>
        </div>

        <div class="flex flex-wrap items-center gap-2">
          <span class="badge badge-neutral badge-sm gap-1">
            <BedDouble class="w-3 h-3" /> {totals().totalBeds} bed
            {totals().totalBeds === 1 ? "" : "s"}
          </span>
          <span class="badge badge-primary badge-sm gap-1 font-semibold">
            <Users class="w-3 h-3" /> Max Guests: {totals().maxGuests}
          </span>
        </div>
      </div>

      {/* Quick-Add Bed Presets */}
      <div class="flex flex-wrap items-center gap-1.5">
        <span class="text-[11px] font-semibold uppercase opacity-65 mr-1">Quick Add:</span>
        <For each={QUICK_ADD_PRESETS}>
          {(preset) => (
            <button
              type="button"
              class="btn btn-outline btn-xs"
              onClick={() => addBed(preset.type, preset.room)}
            >
              {preset.label}
            </button>
          )}
        </For>
      </div>

      {/* Configured Beds List */}
      <div class="space-y-2">
        <For each={props.beds}>
          {(item, idx) => {
            const rowCapacity = () => item.quantity * item.sleepCapacity;
            return (
              <div class="grid grid-cols-1 sm:grid-cols-12 gap-2 items-end rounded-lg bg-base-100 border border-base-300 p-2.5">
                <label class="form-control sm:col-span-3">
                  <span class="label-text text-[11px] font-semibold mb-0.5">
                    Room / Space (optional)
                  </span>
                  <input
                    type="text"
                    maxlength={80}
                    placeholder={`e.g. Bedroom ${idx() + 1} or Living Room`}
                    class="input input-bordered input-xs w-full"
                    value={item.roomLabel ?? ""}
                    onInput={(e) =>
                      updateRow(item.id, { roomLabel: e.currentTarget.value || null })
                    }
                  />
                </label>

                <label class="form-control sm:col-span-4">
                  <span class="label-text text-[11px] font-semibold mb-0.5">Bed Type</span>
                  <select
                    aria-label={`Bed type ${idx() + 1}`}
                    class="select select-bordered select-xs w-full"
                    value={item.bedType}
                    onChange={(e) => handleBedTypeChange(item.id, e.currentTarget.value as BedType)}
                  >
                    <optgroup label="Standard Beds">
                      <For each={BED_TYPE_OPTIONS.filter((o) => o.category === "Standard Beds")}>
                        {(opt) => (
                          <option value={opt.type}>
                            {opt.label} (default sleeps {opt.defaultSleepCapacity})
                          </option>
                        )}
                      </For>
                    </optgroup>
                    <optgroup label="Bunk & Multi-Sleeper">
                      <For
                        each={BED_TYPE_OPTIONS.filter((o) => o.category === "Bunk & Multi-Sleeper")}
                      >
                        {(opt) => (
                          <option value={opt.type}>
                            {opt.label} (default sleeps {opt.defaultSleepCapacity})
                          </option>
                        )}
                      </For>
                    </optgroup>
                    <optgroup label="Living Area & Extra">
                      <For
                        each={BED_TYPE_OPTIONS.filter((o) => o.category === "Living Area & Extra")}
                      >
                        {(opt) => (
                          <option value={opt.type}>
                            {opt.label} (default sleeps {opt.defaultSleepCapacity})
                          </option>
                        )}
                      </For>
                    </optgroup>
                  </select>
                </label>

                <label class="form-control sm:col-span-1">
                  <span class="label-text text-[11px] font-semibold mb-0.5">Qty</span>
                  <input
                    type="number"
                    aria-label={`Bed quantity ${idx() + 1}`}
                    min={1}
                    max={20}
                    class="input input-bordered input-xs w-full"
                    value={item.quantity}
                    onInput={(e) =>
                      updateRow(item.id, {
                        quantity: Math.max(1, Math.min(20, Number(e.currentTarget.value) || 1)),
                      })
                    }
                  />
                </label>

                <label class="form-control sm:col-span-2">
                  <span class="label-text text-[11px] font-semibold mb-0.5">Sleeps / Bed</span>
                  <input
                    type="number"
                    aria-label={`Sleep capacity per bed ${idx() + 1}`}
                    min={1}
                    max={6}
                    class="input input-bordered input-xs w-full"
                    value={item.sleepCapacity}
                    onInput={(e) =>
                      updateRow(item.id, {
                        sleepCapacity: Math.max(1, Math.min(6, Number(e.currentTarget.value) || 1)),
                      })
                    }
                  />
                </label>

                <div class="sm:col-span-2 flex items-center justify-between sm:justify-end gap-1.5 pt-1 sm:pt-0">
                  <span class="badge badge-primary badge-outline badge-xs whitespace-nowrap">
                    Sleeps {rowCapacity()}
                  </span>
                  <button
                    type="button"
                    class="btn btn-ghost btn-xs text-error"
                    aria-label={`Remove bed ${idx() + 1}`}
                    disabled={props.beds.length <= 1}
                    title={
                      props.beds.length <= 1
                        ? "At least one bed is required"
                        : "Remove this bed"
                    }
                    onClick={() => removeBed(item.id)}
                  >
                    <Trash2 class="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          }}
        </For>
      </div>

      <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
        <button
          type="button"
          class="btn btn-primary btn-outline btn-xs gap-1"
          onClick={() => addBed("QUEEN", "")}
        >
          <Plus class="w-3.5 h-3.5" /> Add Another Bed
        </button>

        <Show when={totals().maxGuests > 60}>
          <span class="text-xs text-warning font-medium">
            Maximum supported guest capacity is 60 guests.
          </span>
        </Show>
      </div>
    </div>
  );
}
