import { getApiBaseUrl } from "~/lib/api-config";
import { For, Show, createEffect, createSignal } from "solid-js";
import { Bot, Send, Check, X, Sparkles } from "@lucide/solid";
import { useAuth } from "~/lib/auth-context";
import { AnchoredPlusCallout } from "~/components/membership/AnchoredHostPlusCallout";

interface PendingAction {
  messageId: string;
  toolName: string;
  summary: string;
  status?: "PENDING" | "APPROVED" | "CANCELLED";
}

interface ChatMessage {
  id: string;
  role: "USER" | "ASSISTANT";
  content: string;
  pendingAction?: PendingAction;
  requiresUpgrade?: boolean;
}

export default function AiChatDrawer() {
  const { user, getIdToken } = useAuth();

  const [sessionId, setSessionId] = createSignal<string | null>(null);
  const [messages, setMessages] = createSignal<ChatMessage[]>([
    {
      id: "welcome",
      role: "ASSISTANT",
      content:
        "Hi! I'm the Vacation Marketplace AI Assistant. Ask me about booking rules, verification, or ask me to search properties and manage your listing calendar.",
    },
  ]);
  const [input, setInput] = createSignal("");
  const [isStreaming, setIsStreaming] = createSignal(false);
  const [scrollEl, setScrollEl] = createSignal<HTMLDivElement | null>(null);

  // Solid 2.0 two-argument createEffect(compute, effect)
  createEffect(
    () => ({
      count: messages().length,
      lastContent: messages()[messages().length - 1]?.content ?? "",
      el: scrollEl(),
    }),
    ({ el }) => {
      if (el) {
        el.scrollTop = el.scrollHeight;
      }
    }
  );

  const appendTokenToAssistant = (assistantId: string, token: string) => {
    setMessages((prev) =>
      prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + token } : m))
    );
  };

  const attachPendingAction = (assistantId: string, action: PendingAction) => {
    setMessages((prev) =>
      prev.map((m) =>
        m.id === assistantId
          ? {
              ...m,
              content: m.content || "Please confirm if you would like me to run this action:",
              pendingAction: { ...action, status: "PENDING" },
            }
          : m
      )
    );
  };

  const sendMessage = async (e: Event) => {
    e.preventDefault();
    const text = input().trim();
    if (!text || isStreaming()) return;

    if (!user()) {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "USER", content: text },
        {
          id: crypto.randomUUID(),
          role: "ASSISTANT",
          content: "Please sign in to chat with the AI assistant and manage your account.",
        },
      ]);
      setInput("");
      return;
    }

    const currentUser = user()!;
    const hasAiAccess =
      typeof currentUser.hasAnyPlus === "boolean"
        ? currentUser.hasAnyPlus
        : currentUser.tier === "PREMIUM";

    if (!hasAiAccess) {
      setMessages((prev) => [
        ...prev,
        { id: crypto.randomUUID(), role: "USER", content: text },
        {
          id: crypto.randomUUID(),
          role: "ASSISTANT",
          content:
            "AI Assistant is included with Guest Plus (20% off booking service fees, 10% off ads, & Guest AI tools) and Host Plus (10% off Listing Boost, 10% off ads, & Host AI tools). Upgrade to unlock AI assistance!",
          requiresUpgrade: true,
        },
      ]);
      setInput("");
      return;
    }

    const assistantMsgId = crypto.randomUUID();
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "USER", content: text },
      { id: assistantMsgId, role: "ASSISTANT", content: "" },
    ]);
    setInput("");
    setIsStreaming(true);

    try {
      const token = await getIdToken();
      const response = await fetch(`${getApiBaseUrl()}/api/ai/chat/stream`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          ...(sessionId() ? { sessionId: sessionId() } : {}),
          message: text,
        }),
      });

      if (response.status === 403) {
        const errPayload = (await response.json().catch(() => ({}))) as {
          error?: string;
          code?: string;
        };
        if (errPayload.code === "PLUS_MEMBERSHIP_REQUIRED") {
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantMsgId
                ? {
                    ...m,
                    content:
                      errPayload.error ||
                      "AI Assistant requires a Guest Plus or Host Plus membership. Upgrade to unlock AI assistance across Vacation Marketplace.",
                    requiresUpgrade: true,
                  }
                : m
            )
          );
          return;
        }
      }

      if (!response.ok || !response.body) {
        throw new Error("Failed to connect to AI assistant stream");
      }

      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let buffer = "";

      while (true) {
        const { value, done } = await reader.read();
        if (done) break;

        buffer += value;
        const frames = buffer.split("\n\n");
        buffer = frames.pop() ?? "";

        for (const frame of frames) {
          let eventType = "message";
          let dataLine = "";

          for (const line of frame.split("\n")) {
            if (line.startsWith("event: ")) eventType = line.slice(7).trim();
            if (line.startsWith("data: ")) dataLine = line.slice(6).trim();
          }

          if (!dataLine) continue;
          const payload = JSON.parse(dataLine) as Record<string, unknown>;

          if (eventType === "session" && typeof payload.sessionId === "string") {
            setSessionId(payload.sessionId);
          } else if (eventType === "token" && typeof payload.text === "string") {
            appendTokenToAssistant(assistantMsgId, payload.text);
          } else if (
            eventType === "confirmation_required" &&
            typeof payload.messageId === "string" &&
            typeof payload.toolName === "string" &&
            typeof payload.summary === "string"
          ) {
            attachPendingAction(assistantMsgId, {
              messageId: payload.messageId,
              toolName: payload.toolName,
              summary: payload.summary,
            });
          } else if (eventType === "error") {
            const errText =
              typeof payload.message === "string" ? payload.message : "An error occurred.";
            appendTokenToAssistant(assistantMsgId, `\n[Error: ${errText}]`);
          }
        }
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Connection interrupted";
      appendTokenToAssistant(assistantMsgId, `Sorry, something went wrong: ${msg}`);
    } finally {
      setIsStreaming(false);
    }
  };

  const handleConfirmAction = async (
    chatMsgId: string,
    toolMessageId: string,
    approved: boolean
  ) => {
    try {
      const token = await getIdToken();
      const res = await fetch(`${getApiBaseUrl()}/api/ai/chat/confirm`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ messageId: toolMessageId, approved }),
      });

      if (!res.ok) return;

      setMessages((prev) =>
        prev.map((m) =>
          m.id === chatMsgId && m.pendingAction
            ? {
                ...m,
                pendingAction: {
                  ...m.pendingAction,
                  status: approved ? "APPROVED" : "CANCELLED",
                },
              }
            : m
        )
      );
    } catch {
      // Allow retry
    }
  };

  const startNewChat = () => {
    setSessionId(null);
    setMessages([
      {
        id: "welcome-reset",
        role: "ASSISTANT",
        content: "Started a fresh conversation. How can I help you today?",
      },
    ]);
  };

  return (
    <div class="drawer drawer-end z-50">
      <input id="coop-ai-drawer" type="checkbox" class="drawer-toggle" />
      <div class="drawer-side">
        <label for="coop-ai-drawer" aria-label="close sidebar" class="drawer-overlay" />
        <div class="bg-base-100 text-base-content min-h-full w-96 max-w-full flex flex-col p-4 shadow-2xl border-l border-base-300">
          {/* Drawer Header */}
          <div class="flex items-center justify-between pb-3 border-b border-base-300">
            <div class="flex items-center gap-2">
              <div class="p-1.5 rounded-lg bg-primary/10 text-primary">
                <Sparkles class="w-4 h-4" />
              </div>
              <div>
                <h2 class="font-bold text-base leading-tight">Vacation Marketplace AI Assistant</h2>
                <span class="text-[11px] opacity-60">Powered by Vertex AI</span>
              </div>
            </div>
            <div class="flex items-center gap-1">
              <button
                type="button"
                class="btn btn-xs btn-ghost"
                onClick={startNewChat}
                disabled={isStreaming()}
              >
                New Chat
              </button>
              <label for="coop-ai-drawer" class="btn btn-sm btn-circle btn-ghost">
                ✕
              </label>
            </div>
          </div>

          {/* Streaming Message List */}
          <div ref={setScrollEl} class="flex-1 overflow-y-auto py-4 space-y-3">
            <For each={messages()}>
              {(msg) => (
                <div class={`chat ${msg.role === "USER" ? "chat-end" : "chat-start"}`}>
                  <Show when={msg.role === "ASSISTANT"}>
                    <div class="chat-image avatar placeholder">
                      <div class="bg-neutral text-neutral-content w-7 rounded-full flex items-center justify-center">
                        <Bot class="w-4 h-4" />
                      </div>
                    </div>
                  </Show>
                  <div
                    class={`chat-bubble text-sm whitespace-pre-wrap ${
                      msg.role === "USER" ? "chat-bubble-primary" : ""
                    }`}
                  >
                    <Show
                      when={msg.content.length > 0}
                      fallback={<span class="loading loading-dots loading-xs" />}
                    >
                      {msg.content}
                    </Show>

                    {/* Plus Membership Upgrade Callout */}
                    <Show when={msg.requiresUpgrade}>
                      <div class="mt-2 text-base-content">
                        <AnchoredPlusCallout
                          plan="BOTH"
                          featureName="AI Assistant"
                          headline="Unlock Vacation Marketplace AI Assistant"
                          detail="Subscribe to Guest Plus or Host Plus to chat with the AI Assistant and unlock AI trip & host tools."
                          pointerAlign="left"
                        />
                      </div>
                    </Show>

                    {/* Human-in-the-Loop Tool Confirmation Widget */}
                    <Show when={msg.pendingAction}>
                      {(action) => (
                        <div class="mt-3 p-3 rounded-lg bg-base-100 text-base-content border border-base-300 shadow-sm">
                          <p class="text-xs font-semibold mb-2">{action().summary}</p>
                          <Show
                            when={action().status === "PENDING"}
                            fallback={
                              <span
                                class={`badge badge-sm ${
                                  action().status === "APPROVED" ? "badge-success" : "badge-ghost"
                                }`}
                              >
                                {action().status === "APPROVED" ? "Executed" : "Cancelled"}
                              </span>
                            }
                          >
                            <div class="flex gap-2">
                              <button
                                type="button"
                                class="btn btn-xs btn-success gap-1"
                                onClick={() =>
                                  handleConfirmAction(msg.id, action().messageId, true)
                                }
                              >
                                <Check class="w-3 h-3" /> Approve
                              </button>
                              <button
                                type="button"
                                class="btn btn-xs btn-ghost gap-1"
                                onClick={() =>
                                  handleConfirmAction(msg.id, action().messageId, false)
                                }
                              >
                                <X class="w-3 h-3" /> Cancel
                              </button>
                            </div>
                          </Show>
                        </div>
                      )}
                    </Show>
                  </div>
                </div>
              )}
            </For>
          </div>

          {/* Prompt Input Form */}
          <form onSubmit={sendMessage} class="pt-3 border-t border-base-300 flex gap-2">
            <input
              type="text"
              placeholder="Ask a question or request a task..."
              class="input input-bordered flex-1 input-sm"
              value={input()}
              onInput={(e) => setInput(e.currentTarget.value)}
              disabled={isStreaming()}
            />
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              disabled={isStreaming() || !input().trim()}
            >
              <Send class="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      </div>
    </div>
  );
}