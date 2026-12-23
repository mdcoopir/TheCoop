import { For, Show, createMemo } from "solid-js";
import { CheckCircle2, Circle } from "@lucide/solid";
import { evaluatePasswordPolicy } from "~/lib/password-policy";

export interface PasswordRequirementsProps {
  password: string;
}

export default function PasswordRequirements(props: PasswordRequirementsProps) {
  const evaluation = createMemo(() => evaluatePasswordPolicy(props.password));

  const strengthLabel = () => {
    switch (evaluation().strength) {
      case "strong":
        return "Strong";
      case "good":
        return "Good";
      case "fair":
        return "Fair";
      case "weak":
        return "Weak";
      default:
        return "";
    }
  };

  const strengthBarClass = () => {
    switch (evaluation().strength) {
      case "strong":
        return "bg-success";
      case "good":
        return "bg-info";
      case "fair":
        return "bg-warning";
      case "weak":
        return "bg-error";
      default:
        return "bg-base-300";
    }
  };

  const strengthTextClass = () => {
    switch (evaluation().strength) {
      case "strong":
        return "text-success";
      case "good":
        return "text-info";
      case "fair":
        return "text-warning";
      case "weak":
        return "text-error";
      default:
        return "opacity-60";
    }
  };

  return (
    <div class="rounded-lg border border-base-300 bg-base-200/40 px-3 py-2.5 space-y-2 text-[11px]">
      <Show when={props.password.length > 0}>
        <div class="space-y-1">
          <div class="flex items-center justify-between">
            <span class="opacity-70 font-medium">Password strength</span>
            <span class={`font-semibold ${strengthTextClass()}`}>{strengthLabel()}</span>
          </div>
          <div class="w-full h-1.5 rounded-full bg-base-300 overflow-hidden">
            <div
              class={`h-full transition-all duration-200 ${strengthBarClass()}`}
              style={{ width: `${(evaluation().score / 5) * 100}%` }}
            />
          </div>
        </div>
      </Show>

      <ul class="grid grid-cols-1 sm:grid-cols-2 gap-x-3 gap-y-1" aria-label="Password requirements">
        <For each={evaluation().rules}>
          {(rule) => (
            <li
              class={`flex items-center gap-1.5 transition-colors ${
                rule.met ? "text-success font-medium" : "opacity-75"
              }`}
            >
              <Show
                when={rule.met}
                fallback={<Circle class="w-3 h-3 shrink-0 opacity-60" />}
              >
                <CheckCircle2 class="w-3 h-3 shrink-0" />
              </Show>
              <span>{rule.label}</span>
            </li>
          )}
        </For>
      </ul>
    </div>
  );
}
