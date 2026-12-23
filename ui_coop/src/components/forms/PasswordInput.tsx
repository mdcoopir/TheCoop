import { Show, createSignal } from "solid-js";
import { Eye, EyeOff, Lock } from "@lucide/solid";

export interface PasswordInputProps {
  value: string;
  onInput: (value: string) => void;
  placeholder?: string;
  autocomplete?: string;
  minlength?: number;
  required?: boolean;
  disabled?: boolean;
  id?: string;
  name?: string;
  fieldLabel?: string;
}

export default function PasswordInput(props: PasswordInputProps) {
  const [visible, setVisible] = createSignal(false);
  const labelTarget = () => props.fieldLabel ?? "password";

  return (
    <div class="relative">
      <Lock class="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 opacity-50 pointer-events-none" />
      <input
        id={props.id}
        name={props.name}
        type={visible() ? "text" : "password"}
        placeholder={props.placeholder ?? "••••••••"}
        autocomplete={props.autocomplete}
        minlength={props.minlength}
        required={props.required}
        disabled={props.disabled}
        class="input input-bordered input-sm w-full pl-9 pr-9"
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
      />
      <button
        type="button"
        class="absolute right-2.5 top-1/2 -translate-y-1/2 text-base-content/60 hover:text-base-content focus:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
        aria-label={visible() ? `Hide ${labelTarget()}` : `Show ${labelTarget()}`}
        aria-pressed={visible() ? "true" : "false"}
        disabled={props.disabled}
        onClick={() => setVisible((prev) => !prev)}
      >
        <Show when={visible()} fallback={<Eye class="w-4 h-4" />}>
          <EyeOff class="w-4 h-4" />
        </Show>
      </button>
    </div>
  );
}
