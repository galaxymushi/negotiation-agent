import { google } from "@ai-sdk/google";
import { groq } from "@ai-sdk/groq";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { defineAgent } from "eve";
import { createExchangeModel } from "./lib/failover-model.js";

const openrouter = createOpenAICompatible({
  name: "openrouter",
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY,
  headers: {
    "HTTP-Referer": "https://negotiation-agent-seven.vercel.app",
    "X-Title": "Negotiation Agent",
  },
});

const exchangeModel = createExchangeModel([
  google("gemini-3.5-flash-lite"),
  openrouter("nvidia/nemotron-3.5-lightning:free"),
  google("gemini-3.8-flash"),
  groq("openai/gpt-oss-20b"),
]);

export default defineAgent({
  model: exchangeModel,
  modelContextWindowTokens: 128000,
  compaction: {
    modelContextWindowTokens: 128000,
  },
});
