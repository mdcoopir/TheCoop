import { GoogleGenAI } from "@google/genai";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { env } from "../config/env.js";

export const ai = new GoogleGenAI({
  vertexai: true,
  project: env.GCP_PROJECT_ID,
  location: env.GCP_LOCATION,
});

export const GEMINI_CHAT_MODEL = "gemini-2.5-flash";
export const GEMINI_EMBEDDING_MODEL = "text-embedding-004";

/**
 * Embeds a user question and retrieves the top matching platform help docs via pgvector
 */
export async function searchKnowledgeBase(query: string, limit = 3) {
  const embedRes = await ai.models.embedContent({
    model: GEMINI_EMBEDDING_MODEL,
    contents: query,
  });

  const vector = embedRes.embeddings?.[0]?.values;
  if (!vector) return [];

  const vectorLiteral = `[${vector.join(",")}]`;
  const result = await db.execute(sql`
    SELECT title, category, content
    FROM ai_knowledge_docs
    ORDER BY embedding <=> ${vectorLiteral}::vector
    LIMIT ${limit}
  `);

  return result.rows as Array<{ title: string; category: string; content: string }>;
}