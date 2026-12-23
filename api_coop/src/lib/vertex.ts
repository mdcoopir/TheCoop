import { GoogleGenAI } from "@google/genai";
import { sql } from "drizzle-orm";
import { db } from "../db/index.js";
import { env } from "../config/env.js";

const useGeminiApiKey = Boolean(env.GEMINI_API_KEY);

// Gemini 3.5+ Flash models on Vertex AI are served on the "global" endpoint.
// If GEMINI_API_KEY is configured, use the Gemini Developer API directly instead of Vertex AI.
export const ai = useGeminiApiKey
  ? new GoogleGenAI({ apiKey: env.GEMINI_API_KEY! })
  : new GoogleGenAI({
      vertexai: true,
      project: env.GCP_PROJECT_ID,
      location: env.VERTEX_LOCATION,
    });

// Vertex AI regional embedding models (e.g. text-embedding-005, 768 dims) run on regional endpoints (us-central1).
const embeddingAi = useGeminiApiKey
  ? ai
  : new GoogleGenAI({
      vertexai: true,
      project: env.GCP_PROJECT_ID,
      location: env.VERTEX_EMBEDDING_LOCATION,
    });

export const GEMINI_CHAT_MODEL = env.GEMINI_CHAT_MODEL;
export const GEMINI_EMBEDDING_MODEL = useGeminiApiKey
  ? "gemini-embedding-001"
  : env.GEMINI_EMBEDDING_MODEL;

async function embedText(text: string): Promise<number[] | undefined> {
  const embedRes = await embeddingAi.models.embedContent({
    model: GEMINI_EMBEDDING_MODEL,
    contents: text,
    ...(GEMINI_EMBEDDING_MODEL === "gemini-embedding-001"
      ? { config: { outputDimensionality: 768 } }
      : {}),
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