import { Router } from "express";
import { z } from "zod";
import { and, asc, eq } from "drizzle-orm";
import { db } from "../db/index.js";
import { aiChatSessions, aiChatMessages } from "../db/schema.js";
import { requireAuth, type AuthenticatedRequest } from "../middleware/auth.js";
import { validate } from "../middleware/validate.js";
import { ai, GEMINI_CHAT_MODEL } from "../lib/vertex.js";
import { evaluateUserMemberships } from "../services/memberships.service.js";
import {
  CONFIRMATION_REQUIRED_TOOLS,
  executeAiTool,
  formatConfirmationSummary,
  getToolsForUser,
} from "../services/ai-tools.service.js";

const router = Router();

const streamChatSchema = z.object({
  sessionId: z.string().uuid().optional(),
  message: z.string().min(1).max(2000),
});

const confirmActionSchema = z.object({
  messageId: z.string().uuid(),
  approved: z.boolean(),
});

function sendSse(res: any, event: string, data: Record<string, any>) {
  res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

// POST /api/ai/chat/stream
router.post(
  "/chat/stream",
  requireAuth,
  validate({ body: streamChatSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    const user = req.currentUser;
    if (!user) {
      return res.status(401).json({ error: "User profile not found" });
    }

    const memberships = evaluateUserMemberships(user);
    if (!memberships.hasAnyPlus) {
      return res.status(403).json({
        error:
          "AI Assistant is included with Guest Plus and Host Plus memberships. Upgrade to unlock AI assistance across Vacation Marketplace.",
        code: "PLUS_MEMBERSHIP_REQUIRED",
        requiredPlans: ["GUEST_PLUS", "HOST_PLUS"],
        upgradeUrl: "/account/subscription",
      });
    }

    const { message } = req.body as z.infer<typeof streamChatSchema>;
    let { sessionId } = req.body as z.infer<typeof streamChatSchema>;

    // 1. Verify ownership of an existing session (or create a new one) BEFORE starting SSE
    try {
      if (sessionId) {
        const [existingSession] = await db
          .select({ id: aiChatSessions.id })
          .from(aiChatSessions)
          .where(
            and(
              eq(aiChatSessions.id, sessionId),
              eq(aiChatSessions.userId, user.id)
            )
          )
          .limit(1);

        if (!existingSession) {
          return res.status(404).json({ error: "AI chat session not found" });
        }
      } else {
        const [created] = await db
          .insert(aiChatSessions)
          .values({ userId: user.id, title: message.slice(0, 60) })
          .returning();
        if (!created) {
          throw new Error("Failed to create AI chat session.");
        }
        sessionId = created.id;
      }
    } catch (err) {
      return next(err);
    }

    // 2. Set up SSE headers
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    try {
      sendSse(res, "session", { sessionId });

      // 3. Persist incoming user message
      await db.insert(aiChatMessages).values({
        sessionId,
        role: "USER",
        content: message,
      });

      // 4. Load recent conversation history
      const pastMessages = await db
        .select()
        .from(aiChatMessages)
        .where(eq(aiChatMessages.sessionId, sessionId))
        .orderBy(asc(aiChatMessages.createdAt))
        .limit(20);

      const contents: any[] = pastMessages
        .filter((m) => m.content)
        .map((m) => ({
          role: m.role === "USER" ? "user" : "model",
          parts: [{ text: m.content! }],
        }));

      const tools = [{ functionDeclarations: getToolsForUser(user) }];
      const activePlans = [
        memberships.hasGuestPlus ? "Guest Plus" : null,
        memberships.hasHostPlus ? "Host Plus" : null,
      ]
        .filter(Boolean)
        .join(" & ");
      const systemInstruction = `You are the Vacation Marketplace AI Assistant. Help ${user.firstName} (role: ${user.role}, memberships: ${activePlans || user.tier}) with short-term rentals, bookings, listings, ads, and platform rules. Always consult search_help_docs for policy/how-to questions.`;

      // 5. Agentic streaming loop
      let continueLoop = true;
      while (continueLoop) {
        continueLoop = false;
        const stream = await ai.models.generateContentStream({
          model: GEMINI_CHAT_MODEL,
          contents,
          config: { systemInstruction, tools },
        });

        let assistantText = "";
        let pendingFunctionCall: { name: string; args: Record<string, any> } | null = null;

        for await (const chunk of stream) {
          if (chunk.text) {
            assistantText += chunk.text;
            sendSse(res, "token", { text: chunk.text });
          }
          if (chunk.functionCalls && chunk.functionCalls.length > 0) {
            const fc = chunk.functionCalls[0];
            if (!fc) {
              throw new Error("Gemini returned an empty function call list.");
            }
            if (!fc.name) {
              throw new Error("Gemini returned a function call without a name.");
            }
            pendingFunctionCall = { name: fc.name, args: (fc.args as Record<string, any>) ?? {} };
          }
        }

        if (assistantText) {
          await db.insert(aiChatMessages).values({
            sessionId,
            role: "ASSISTANT",
            content: assistantText,
          });
        }

        // 6. Handle tool call if Gemini requested one
        if (pendingFunctionCall) {
          const { name, args } = pendingFunctionCall;

          if (CONFIRMATION_REQUIRED_TOOLS.has(name)) {
            // Pause and ask the user for explicit approval in the UI
            const summary = formatConfirmationSummary(name, args);
            const [savedToolMsg] = await db
              .insert(aiChatMessages)
              .values({
                sessionId,
                role: "TOOL",
                content: summary,
                toolName: name,
                toolPayload: args,
                requiresConfirmation: true,
              })
              .returning();

            if (!savedToolMsg) {
              throw new Error("Failed to save AI tool confirmation.");
            }

            sendSse(res, "confirmation_required", {
              messageId: savedToolMsg.id,
              toolName: name,
              summary,
            });
            break;
          }

          // Safe read-only tool: execute immediately and feed result back to Gemini
          const toolResult = await executeAiTool(name, args, user);
          await db.insert(aiChatMessages).values({
            sessionId,
            role: "TOOL",
            toolName: name,
            toolPayload: { args, result: toolResult },
          });

          contents.push({ role: "model", parts: [{ functionCall: { name, args } }] });
          contents.push({
            role: "user",
            parts: [{ functionResponse: { name, response: toolResult } }],
          });
          continueLoop = true;
        }
      }

      sendSse(res, "done", {});
      res.end();
    } catch (err: any) {
      sendSse(res, "error", { message: err.message || "AI stream failed" });
      res.end();
    }
  }
);

// POST /api/ai/chat/confirm — Executes or cancels a pending confirmation tool
router.post(
  "/chat/confirm",
  requireAuth,
  validate({ body: confirmActionSchema }),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const user = req.currentUser!;
      const memberships = evaluateUserMemberships(user);
      if (!memberships.hasAnyPlus) {
        return res.status(403).json({
          error:
            "AI Assistant is included with Guest Plus and Host Plus memberships. Upgrade to continue.",
          code: "PLUS_MEMBERSHIP_REQUIRED",
          requiredPlans: ["GUEST_PLUS", "HOST_PLUS"],
          upgradeUrl: "/account/subscription",
        });
      }
      const { messageId, approved } = req.body;

      const [toolMsg] = await db
        .select()
        .from(aiChatMessages)
        .innerJoin(aiChatSessions, eq(aiChatMessages.sessionId, aiChatSessions.id))
        .where(and(eq(aiChatMessages.id, messageId), eq(aiChatSessions.userId, user.id)))
        .limit(1);

      if (!toolMsg || !toolMsg.ai_chat_messages.requiresConfirmation) {
        return res.status(404).json({ error: "Pending action not found" });
      }
      if (toolMsg.ai_chat_messages.confirmedAt) {
        return res.status(400).json({ error: "Action was already processed" });
      }

      if (!approved) {
        await db
          .update(aiChatMessages)
          .set({ confirmedAt: new Date(), content: "Action cancelled by user." })
          .where(eq(aiChatMessages.id, messageId));
        return res.json({ status: "cancelled" });
      }

      const result = await executeAiTool(
        toolMsg.ai_chat_messages.toolName!,
        toolMsg.ai_chat_messages.toolPayload ?? {},
        user
      );

      await db
        .update(aiChatMessages)
        .set({
          confirmedAt: new Date(),
          toolPayload: { args: toolMsg.ai_chat_messages.toolPayload, result },
        })
        .where(eq(aiChatMessages.id, messageId));

      res.json({ status: "executed", result });
    } catch (err) {
      next(err);
    }
  }
);

export default router;