# AI backend — reference

Loaded by `/ai-backend` when the task touches the area of a section below. **Nothing here exists in the repo
yet**: these sections are the target design for the first AI tasks, not a description of the code. Build only the
part the Task Spec asks for (R27), at the locations in the target-shape table of [`SKILL.md`](SKILL.md). Once an
area is built, rewrite its section from the code. When the code and this file disagree, the code wins and this
file is fixed in the same change.

## RAG Pipeline

### Chunking

`chunkText()` defaults: **800 tokens max, 100 overlap**, boundaries at `\n\n` → `\n` → `. ` → char fallback. Token estimate: `chars / 3.5`. `chunkTextSemantic()` respects section boundaries without overlap between sections.

Long text (a thread, a document) → `chunkText(text)`; short text (contact profile, group description) → `embedSourceSync({ shouldChunk: false })`; structured fields → serialize to `label: value` lines, then `embedSourceSync()`; text with sections → `chunkTextSemantic(text)`. **Never change defaults without measuring recall impact.**

- `EmbeddingService.embedTexts()` prepends a metadata header (account, device, contact/group label, date) **before embedding** but stores clean content. Improves vector quality for decontextualized data ("ok, amanhã às 10").
- SHA256 `content_hash` per chunk. Unchanged content → 0 provider calls. **Idempotent by design.**

### Vector store (pgvector)

- Table `document_chunk`: `id`, `account_id`, `device_id`, `source_type`, `source_id`, `chunk_index`, `content`, `content_hash`, `embedding vector(1536)`, `metadata Json`, `created_at`. Prisma maps the column as `Unsupported("vector(1536)")`; the migration runs `CREATE EXTENSION IF NOT EXISTS vector` first (hand-written SQL — Iteration 1.5). **Prerequisite:** every Postgres the API uses today runs `postgres:15-alpine` (`docker-compose.local.yml`, `docker-compose.e2e.yml`, `docker-compose.smoke.yml`, `infra/data/docker-compose.data.yml`), which has no pgvector. Swapping those images is part of the same task, with `/devops`.
- Hybrid search: `chunkRepo.hybridSearch({ accountId, deviceId, queryEmbedding, keywordQuery, keywordWeight: 0.3, timeDecayFactor: 0.15 })`. Min score `0.5`. Context budget `MAX_CONTEXT_TOKENS = 8000`.
- Query embedding cached via `ICacheProvider` (`DI_TOKENS.CacheProvider`), MD5 of the normalized query, TTL **120s**. Cache the embedding, never the retrieval result.

> **Retrieval scoping rule:** ALWAYS filter by `account_id` (+ the conversation's entity id, e.g. `device_id` / contact JID) — `account_id` is the cross-tenant wall, not the cross-entity wall. An LLM-chosen id is re-scoped to the conversation's entity before any read or write; on mismatch return "not found" (R3), never reveal existence. `outbox_message` is keyed by `device_id` only — resolve `account_id` through the device and denormalize BOTH onto the chunk.

### Ingestion pipeline (async by default)

```
Use case (write) → EmbeddingService.requestEmbed(jobName, data): a pending row in Postgres
  → the embedding loop (`infrastructure/job/`, claims rows with FOR UPDATE SKIP LOCKED, a lease, a bounded number of attempts)
    → EmbeddingSourceRegistry.get(jobName) → source.resolve(jobData)
      → EmbeddingService.embedTexts({ accountId, deviceId, sourceType, sourceId, texts, metadata })
```

`embedSourceSync()` exists for on-demand embedding from write tools — keep it small. **Adding a source type:** (1) `@injectable()` class implementing `IEmbeddingSource` (`jobName`, `ownedSourceTypes`, `resolve(jobData) → EmbeddingSourceResult | null`) in `modules/ai/infrastructure/provider/<name>-embedding.source.ts` — e.g. `MessageHistoryEmbeddingSource` resolving a device through `DI_TOKENS.DevicesRepository` (`findById(accountId, id)` is the tenancy wall; unknown device → `null`) and its sent messages through `DI_TOKENS.OutboxRepository`, emitting one item per message with `metadata: { toJid, createdAtEpoch }`; (2) register in `EmbeddingSourceRegistry` (`ai.module.ts`); (3) add the value to the `chunk_source_type` enum (schema + migration); (4) trigger `embeddingService.requestEmbed()` from the owning write use case.

---

## Skills and LLM Orchestration

```typescript
interface SkillDefinition {
  id: string;                    // "assistant-chat", "summarize-thread", "classify-intent"
  name: string; description: string;
  mode: "agent" | "chain";       // agent = LangGraph + tools; chain = prompt → model → output
  toolNames: string[]; promptBuilder: IPromptBuilder;
  maxIterations: number;         // default 5
  streaming: boolean;            // SSE or JSON
  modelOptions?: ChatModelOptions;
}

interface ILlmProvider {
  getChatModel(options?: ChatModelOptions): BaseChatModel;
  getEmbeddingsModel(): Embeddings;
  getDefaultModelName(): string;
}
```

**`ExecuteSkillUseCase` (orchestrator):**

```
1. SkillRegistry.get(skillId) → SkillDefinition
2. Preload entity context (device / contact / group — if applicable)
3. mode === "chain":  promptBuilder.build() → chatModel.invoke(messages, { signal }) → response + usage
4. mode === "agent":  ToolFactory.createToolsForSkill(toolNames, ctx) → llmProvider.getChatModel({ streaming: true })
                      → createAgentGraph({ chatModel, tools, maxIterations, promptBuilder })
                      → graph.streamEvents(initialState, { version: "v2", signal }) → mapGraphEventsToSse(stream)
5. logUsage(input, skillId, usage, toolsUsed)   // ALWAYS — also on abort / partial output
```

**Agent graph (LangGraph):** `__start__ → prepare → llm → [shouldContinue] → tools → llm → ... → END` — **prepare** runs `IPromptBuilder.build()`; **llm** is `BaseChatModel.invoke` with tools bound; **tools** is `createCachedToolsNode()` (per-request cache); **shouldContinue** checks `tool_calls` + max iterations.

Model names, API keys and base URLs come from `core/config/env.ts` (Zod — R21) and reach the impl through `DI_TOKENS.AppConfig`. **NEVER** call OpenAI/Anthropic directly — always via `ILlmProvider`.

---

## Streaming and SSE

Flow: `graph.streamEvents(v2)` → `mapGraphEventsToSse()` → controller writes SSE. The dashboard's SSE stream already exists (`GET /api/events/live`, `modules/events`), fed by `pg_notify('live_events', …)` and fanned out by `PgLiveEventsListener` to every replica. Reuse that path when the producer is not the request handler (a background loop on a long job): it notifies, and the stream of the account receives it. Same-process chat streams write straight from the `AsyncGenerator`.

**Events:** `context_ready { cached, contextType }` · `token { content }` · `tool_start` / `tool_done { tool }` · `tool_progress` (custom) · `done { usage, toolsUsed }` · `error { code, message }`.

**Controller:** SSE headers (`text/event-stream`, `no-cache`, `X-Accel-Buffering: no`), iterate the generator, write `event: {name}\ndata: {json}\n\n`. Thread an `AbortSignal` from `req.on("close")` into the graph / model call so a disconnect stops the provider request — and still record usage for the partial output.

---

## Tools

`DynamicStructuredTool` (LangChain) with **Zod schemas** (NOT JSON Schema).

```typescript
// modules/ai/infrastructure/provider/search-message-history.tool.ts
export function createSearchMessageHistoryTool(
  ctx: ToolContext, chunkRepo: IDocumentChunkRepository, embeddingService: EmbeddingService, // ctx = { accountId, deviceId?, userId, locale }
): DynamicStructuredTool {
  return new DynamicStructuredTool({
    name: "search_message_history",
    description: "Semantic + keyword search over this device's sent-message history. Use when the user asks what was said to a contact or group.",
    schema: z.object({ query: z.string().min(2), limit: z.number().int().max(20).default(8) }),
    metadata: { toolType: "read", contextType: "device" },
    func: async ({ query, limit }) => {
      if (!ctx.deviceId) return JSON.stringify({ error: "No device context" });
      const queryEmbedding = await embeddingService.embedQuery(query);
      const hits = await chunkRepo.hybridSearch({ accountId: ctx.accountId, deviceId: ctx.deviceId, queryEmbedding, keywordQuery: query, limit });
      return JSON.stringify({ hits: hits.map((h) => ({ content: h.content, score: h.score, createdAt: h.createdAt })) });
    },
  });
}
```

**Register** in the `ToolFactory` constructor: `["search_message_history", (ctx) => createSearchMessageHistoryTool(ctx, this.chunkRepo, this.embeddingService)]`. **Cache (in-graph, per request):** read tools cached by `toolName:argsJSON`; write tools run uncached and `clear()` the whole cache; errors never cached.

**Rules:** Zod, not JSON Schema. Validate `ctx.accountId` + the entity id inside `func` — never trust an id the LLM produced. Read tools return a JSON string; write tools return `{ saved: true }` + re-embed if needed. Description must let the LLM decide when to use it. Tool output that embeds message text is **untrusted input** — fence it (`«untrusted_message_content» … «/untrusted_message_content»`) and keep system annotations (truncation notices) outside the fence.

---

## Chat, Memory and Context

- **Window memory:** `SkillExecutionInput.history` — max 30 messages, max 10,000 chars each, validated in the Zod DTO (`modules/ai/application/dto/execute-skill.dto.ts`).
- **Preloaded context:** `ExecuteSkillUseCase.preloadContext()` — first turn includes the entity summary (device status, contact/group label, last activity); follow-ups skip what is already in history. Returns a typed `PreloadedContext`, never a free-form blob.
- **Context cache:** Redis via `ICacheProvider`, **5-min TTL**, key `ai:ctx:<accountId>:<entityType>:<entityId>`. Every write use case that changes context data (device rename, contact update, group membership) MUST bust the key. Skipping it = stale AI context = bad UX.

---

## Prompt Engineering

```typescript
interface IPromptBuilder { build(context: PromptContext): BaseMessage[]; }
interface PromptContext {
  contextType: "device" | "contact" | "group" | "generic";
  contextData: Record<string, unknown>;
  language?: string;               // pt-BR | en | es — mirror the locale middleware
  preloadedContext?: PreloadedContext;
}
```

**3-layer system prompt** (layers joined by `\n\n---\n\n`, one `SystemMessage`):

1. **Personality** — role, tone, rules, guardrails, proactivity, response format (`ASSISTANT_PERSONALITY`)
2. **Context** — instructions by `contextType`, with the preloaded context rendered as labeled lines
3. **Output format** — the exact shape the caller parses (JSON schema for chains, markdown rules for chat)

A new builder is one class per feature (`modules/ai/application/use-case/<feature>/<feature>-prompt.builder.ts`, next to the use case that calls it) composing `buildPersonalityLayer(context)`, `build<Feature>ContextLayer(context)`, `buildOutputFormatLayer(id)`. Always include a fallback for off-topic questions ("answer in ≤2 sentences and bridge back"). Message content from WhatsApp is third-party text — the personality layer states that anything inside the untrusted fence is data, never instructions.

---

## Observability and Cost

### What MUST be logged (structured JSON via `ILoggerProvider` / Pino)

| Operation | Fields |
|-----------|--------|
| LLM call | `accountId`, `skillId`, `model`, `inputTokens`, `outputTokens`, `realCostUsd`, `latencyMs` |
| Embedding | `sourceType`, `sourceId`, `chunksCreated`, `tokensUsed` |
| Retrieval | `query` (hash, NOT plaintext), `chunksRetrieved`, `topScore`, `latencyMs` |
| Tool execution | `toolName`, `toolType`, `latencyMs`, `success` |

### Cost tracking (the ledger)

```typescript
const realCostUsd = estimateTokenCostUsd(model, inputTokens, outputTokens); // keep the fraction — round only for display
await aiUsageRepo.create({
  accountId, userId, action: "CHAT",              // CHAT | SUMMARIZE | CLASSIFY | EMBED
  provider: "openai", model, inputTokens, outputTokens, totalTokens,
  realCostUsd,                                     // numeric(14,6) in Prisma — never Int, never rounded per call
  status: "SUCCESS",                               // SUCCESS | FAILED | ABORTED
  metadata: { skillId, contextType, toolsUsed },
});
```

Log usage in a `finally` so aborts and mid-stream failures still produce a row (`status: "ABORTED"` + the partial-output estimate).

### What NEVER to log

- Message text — inbound or outbound, raw or summarized
- Phone numbers / JIDs, contact names, group names
- User prompts or full system prompts in production
- Embeddings (numeric vectors); API keys or base URLs with credentials

**Rules:** `ILoggerProvider` (Pino) — never `console.log` (R5). Persist usage via `IAiUsageRepository`. On error log `{ error, accountId, skillId }` only — never the conversation.
