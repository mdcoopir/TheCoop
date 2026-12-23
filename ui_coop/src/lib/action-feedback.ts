import { createSignal, onCleanup } from "solid-js";

export interface ActionButtonLabels {
  idle: string;
  pending: string;
  done: string;
}

export interface ActionFeedbackController {
  /** Mark an action key as completed; auto-clears back to idle after `durationMs`. */
  markDone: (key?: string, durationMs?: number) => void;
  /** Immediately clear a completed key (or all keys if omitted). */
  clear: (key?: string) => void;
  /** Returns true while the action key is in its brief "done" confirmation window. */
  isDone: (key?: string) => boolean;
  /** Returns the appropriate text for idle / pending / done states. */
  label: (pending: boolean, labels: ActionButtonLabels, key?: string) => string;
}

const DEFAULT_KEY = "default";
export const DEFAULT_ACTION_FEEDBACK_MS = 2400;

/**
 * Tracks brief per-button completion feedback ("Saving..." -> "Saved!")
 * with automatic timeout cleanup on unmount or re-trigger.
 */
export function createActionFeedback(
  defaultDurationMs = DEFAULT_ACTION_FEEDBACK_MS
): ActionFeedbackController {
  const [doneMap, setDoneMap] = createSignal<Record<string, boolean>>({});
  const timers = new Map<string, ReturnType<typeof setTimeout>>();

  const clearTimer = (key: string) => {
    const existing = timers.get(key);
    if (existing !== undefined) {
      clearTimeout(existing);
      timers.delete(key);
    }
  };

  const clear = (key?: string) => {
    if (key === undefined) {
      for (const timer of timers.values()) {
        clearTimeout(timer);
      }
      timers.clear();
      setDoneMap({});
      return;
    }
    clearTimer(key);
    setDoneMap((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const markDone = (key = DEFAULT_KEY, durationMs = defaultDurationMs) => {
    clearTimer(key);
    setDoneMap((prev) => ({ ...prev, [key]: true }));
    const timer = setTimeout(() => {
      timers.delete(key);
      setDoneMap((prev) => {
        if (!prev[key]) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, durationMs);
    timers.set(key, timer);
  };

  const isDone = (key = DEFAULT_KEY) => Boolean(doneMap()[key]);

  const label = (pending: boolean, labels: ActionButtonLabels, key = DEFAULT_KEY) => {
    if (pending) return labels.pending;
    if (isDone(key)) return labels.done;
    return labels.idle;
  };

  onCleanup(() => {
    for (const timer of timers.values()) {
      clearTimeout(timer);
    }
    timers.clear();
  });

  return {
    markDone,
    clear,
    isDone,
    label,
  };
}
