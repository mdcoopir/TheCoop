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

async function embedText(text: string): Promise<number[] | undefined> {
  const embedRes = await ai.models.embedContent({
    model: GEMINI_EMBEDDING_MODEL,
    contents: text,
  });

  return embedRes.embeddings?.[0]?.values;
}

export async function generateDocumentEmbedding(content: string): Promise<number[]> {
  const embedding = await embedText(content);
  if (!embedding) {
    throw new Error("Vertex AI did not return an embedding for the knowledge document.");
  }
  return embedding;
}

/**
 * Embeds a user question and retrieves the top matching platform help docs via pgvector
 */
export async function searchKnowledgeBase(query: string, limit = 3) {
  const vector = await embedText(query);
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