import type { LanguageModel } from "ai";

type ModelObject = Extract<LanguageModel, { specificationVersion: "v4" }>;

const DEFAULT_COOLDOWN_MS = 5 * 60 * 1000;

/**
 * Wraps multiple AI SDK LanguageModels with automatic failover and failure cooldowns.
 * Skips recently failed/rate-limited models immediately so tool loops stay fast.
 */
export function createExchangeModel(
  models: ModelObject[],
  cooldownMs = DEFAULT_COOLDOWN_MS,
): ModelObject {
  if (models.length === 0) {
    throw new Error("createExchangeModel requires at least one model.");
  }

  const cooldownUntil = new Map<number, number>();

  function getCandidates(): number[] {
    const now = Date.now();
    const healthy: number[] = [];
    const cooling: number[] = [];
    for (let i = 0; i < models.length; i++) {
      const until = cooldownUntil.get(i) ?? 0;
      if (until <= now) healthy.push(i);
      else cooling.push(i);
    }
    return healthy.length > 0 ? [...healthy, ...cooling] : models.map((_, i) => i);
  }

  function markFailed(index: number, reason: string): void {
    cooldownUntil.set(index, Date.now() + cooldownMs);
    const m = models[index];
    console.warn(
      `[exchange-model] ${m.provider}/${m.modelId} failed (cooldown ${Math.round(cooldownMs / 1000)}s): ${reason}`,
    );
  }

  const primary = models[0];

  return {
    specificationVersion: primary.specificationVersion,
    provider: "exchange",
    modelId: models.map((m) => m.modelId).join(" | "),
    get supportedUrls() {
      return primary.supportedUrls;
    },
    async doGenerate(options: Parameters<typeof primary.doGenerate>[0]) {
      let lastError: unknown;
      for (const idx of getCandidates()) {
        try {
          const res = await models[idx].doGenerate(options);
          cooldownUntil.delete(idx);
          return res;
        } catch (err) {
          lastError = err;
          markFailed(idx, err instanceof Error ? err.message : String(err));
        }
      }
      throw lastError;
    },
    async doStream(options: Parameters<typeof primary.doStream>[0]) {
      let lastError: unknown;
      for (const idx of getCandidates()) {
        try {
          const result = await models[idx].doStream(options);
          const reader = result.stream.getReader();
          const first = await reader.read();

          if (
            !first.done &&
            first.value &&
            typeof first.value === "object" &&
            "type" in first.value &&
            first.value.type === "error"
          ) {
            await reader.cancel().catch(() => {});
            lastError =
              "error" in first.value
                ? first.value.error
                : new Error("Model stream returned immediate error");
            markFailed(idx, String(lastError));
            continue;
          }

          cooldownUntil.delete(idx);

          const passthrough = new ReadableStream({
            start(controller) {
              if (!first.done) {
                controller.enqueue(first.value);
              } else {
                controller.close();
                return;
              }
              (async () => {
                try {
                  while (true) {
                    const { done, value } = await reader.read();
                    if (done) {
                      controller.close();
                      break;
                    }
                    controller.enqueue(value);
                  }
                } catch (streamErr) {
                  controller.error(streamErr);
                }
              })();
            },
            cancel(reason) {
              return reader.cancel(reason);
            },
          });

          return {
            ...result,
            stream: passthrough as typeof result.stream,
          };
        } catch (err) {
          lastError = err;
          markFailed(idx, err instanceof Error ? err.message : String(err));
        }
      }
      throw lastError;
    },
  } as ModelObject;
}
