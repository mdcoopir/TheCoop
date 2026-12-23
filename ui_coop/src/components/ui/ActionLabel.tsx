import { Show, type Element as JSXElement } from "solid-js";
import { Check } from "@lucide/solid";

export interface ActionLabelProps {
  pending: boolean;
  done?: boolean;
  idle: string;
  pendingText: string;
  doneText: string;
  idleIcon?: JSXElement;
  showSpinner?: boolean;
}

/**
 * Inline button content that smoothly transitions:
 *   idle (optional icon + idle text)
 *   -> pending (spinner + pendingText)
 *   -> done (checkmark + doneText)
 */
export function ActionLabel(props: ActionLabelProps) {
  return (
    <Show
      when={props.pending}
      fallback={
        <Show
          when={props.done}
          fallback={
            <>
              <Show when={props.idleIcon}>{props.idleIcon}</Show>
              {props.idle}
            </>
          }
        >
          <Check class="w-3.5 h-3.5 shrink-0" />
          {props.doneText}
        </Show>
      }
    >
      <Show when={props.showSpinner !== false}>
        <span class="loading loading-spinner loading-xs shrink-0" />
      </Show>
      {props.pendingText}
    </Show>
  );
}
