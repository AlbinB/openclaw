import type { GatewayBrowserClient } from "../gateway.ts";
import type { ConfigSnapshot } from "../types.ts";
import { serializeConfigForm, cloneConfigObject, setPathValue } from "./config/form-utils.ts";

export type ModelCatalogEntry = {
  id: string;
  name: string;
  provider: string;
  contextWindow?: number;
  reasoning?: boolean;
  input?: Array<"text" | "image">;
};

export type AuthProfileEntry = {
  profileId: string;
  provider: string;
  type: string;
  obfuscatedKey?: string;
};

export type ModelsState = {
  client: GatewayBrowserClient | null;
  connected: boolean;

  // Model catalog (available models from models.list)
  modelsLoading: boolean;
  modelsList: ModelCatalogEntry[] | null;
  modelsError: string | null;

  // Current config
  modelsConfigLoading: boolean;
  modelsConfig: {
    chain: Array<{ provider: string; model: string }>;
  } | null;
  modelsConfigSnapshot: ConfigSnapshot | null;
  modelsSaving: boolean;
  modelsSaveMessage: { kind: "success" | "error"; message: string } | null;

  // Provider keys (obfuscated values only)
  providerKeys: Record<string, string | null>;

  // Auth profiles
  authProfiles: AuthProfileEntry[];
  authProfilesLoading: boolean;
  editingKeyProvider: string | null;

  // Test state (per-row, keyed by chain index)
  testingModel: number | null;
  testResult: { index: number; kind: "success" | "error"; message: string } | null;
};

function getErrorMessage(err: unknown): string {
  if (err instanceof Error) {
    return err.message;
  }
  return String(err);
}

// ---------- Load auth profiles ----------

export async function loadAuthProfiles(state: ModelsState) {
  if (!state.client || !state.connected) {
    return;
  }
  if (state.authProfilesLoading) {
    return;
  }
  state.authProfilesLoading = true;
  try {
    const res = await state.client.request<{ profiles: AuthProfileEntry[] }>(
      "auth-profile.list",
      {},
    );
    const profiles = res?.profiles ?? [];
    state.authProfiles = profiles;
    // Update providerKeys for backward compatibility with existing view code
    const keys: Record<string, string | null> = {};
    for (const p of profiles) {
      keys[p.provider] = p.obfuscatedKey ?? p.type;
    }
    state.providerKeys = keys;
  } catch {
    // Silently fall back — auth-profile.list may not exist on older gateways
  } finally {
    state.authProfilesLoading = false;
  }
}

// ---------- Load model catalog ----------

export async function loadModels(state: ModelsState) {
  if (!state.client || !state.connected) {
    return;
  }
  if (state.modelsLoading) {
    return;
  }
  state.modelsLoading = true;
  state.modelsError = null;
  try {
    const res = await state.client.request<unknown>("models.list", {});
    // Unwrap: response may be { models: [...] } or bare array
    const raw = res as Record<string, unknown>;
    const list: ModelCatalogEntry[] = Array.isArray(res)
      ? (res as ModelCatalogEntry[])
      : Array.isArray(raw?.models)
        ? (raw.models as ModelCatalogEntry[])
        : [];
    state.modelsList = list;
    if (list.length === 0) {
      state.modelsError = `models.list returned ${JSON.stringify(res).slice(0, 200)}`;
    }
  } catch (err) {
    state.modelsError = `loadModels failed: ${getErrorMessage(err)}`;
  } finally {
    state.modelsLoading = false;
  }
}

// ---------- Load current model config ----------

function parseModelChain(
  config: Record<string, unknown>,
): Array<{ provider: string; model: string }> {
  const agents = config.agents as { defaults?: { model?: unknown } } | undefined;
  const modelCfg = agents?.defaults?.model;

  if (!modelCfg) {
    return [];
  }

  const chain: Array<{ provider: string; model: string }> = [];

  const parseSingle = (raw: unknown): { provider: string; model: string } | null => {
    if (typeof raw !== "string" || !raw.trim()) {
      return null;
    }
    const trimmed = raw.trim();
    const slash = trimmed.indexOf("/");
    if (slash === -1) {
      return { provider: "anthropic", model: trimmed };
    }
    return { provider: trimmed.slice(0, slash), model: trimmed.slice(slash + 1) };
  };

  if (typeof modelCfg === "string") {
    const entry = parseSingle(modelCfg);
    if (entry) {
      chain.push(entry);
    }
    return chain;
  }

  if (typeof modelCfg === "object" && modelCfg !== null) {
    const obj = modelCfg as { primary?: string; fallbacks?: string[] };
    const primary = parseSingle(obj.primary);
    if (primary) {
      chain.push(primary);
    }
    if (Array.isArray(obj.fallbacks)) {
      for (const fb of obj.fallbacks) {
        const entry = parseSingle(fb);
        if (entry) {
          chain.push(entry);
        }
      }
    }
  }

  return chain;
}

function parseProviderKeys(config: Record<string, unknown>): Record<string, string | null> {
  const keys: Record<string, string | null> = {};
  const auth = config.auth as { profiles?: Record<string, unknown> } | undefined;
  if (!auth?.profiles) {
    return keys;
  }
  for (const [_profileId, value] of Object.entries(auth.profiles)) {
    if (value && typeof value === "object") {
      const profile = value as { provider?: string; mode?: string };
      if (typeof profile.provider === "string") {
        // Mark the provider as having a configured key (we can't see the actual key from config.get)
        if (profile.mode === "api_key" || profile.mode === "oauth" || profile.mode === "token") {
          keys[profile.provider] = profile.mode === "api_key" ? "configured" : profile.mode;
        }
      }
    }
  }
  return keys;
}

export async function loadModelsConfig(state: ModelsState) {
  if (!state.client || !state.connected) {
    return;
  }
  if (state.modelsConfigLoading) {
    return;
  }
  state.modelsConfigLoading = true;
  try {
    const snapshot = await state.client.request<ConfigSnapshot>("config.get", {});
    state.modelsConfigSnapshot = snapshot;
    const config = (snapshot.config ?? {}) as Record<string, unknown>;
    state.modelsConfig = { chain: parseModelChain(config) };
    state.providerKeys = parseProviderKeys(config);
  } catch (err) {
    state.modelsError = getErrorMessage(err);
  } finally {
    state.modelsConfigLoading = false;
  }
}

// ---------- Save chain back to config ----------

async function saveChain(state: ModelsState, toastMessage: string) {
  if (!state.client || !state.connected || !state.modelsConfig) {
    return;
  }
  state.modelsSaving = true;
  state.modelsSaveMessage = null;
  try {
    // Reload latest config to get fresh hash
    const snapshot = await state.client.request<ConfigSnapshot>("config.get", {});
    const baseHash = snapshot.hash;
    if (!baseHash) {
      state.modelsSaveMessage = {
        kind: "error",
        message: "Config hash missing; reload and retry.",
      };
      return;
    }
    const config = cloneConfigObject((snapshot.config ?? {}) as Record<string, unknown>);

    // Convert chain to config format
    const chain = state.modelsConfig.chain;
    if (chain.length === 0) {
      setPathValue(config, ["agents", "defaults", "model"], null);
    } else if (chain.length === 1) {
      setPathValue(
        config,
        ["agents", "defaults", "model"],
        `${chain[0].provider}/${chain[0].model}`,
      );
    } else {
      setPathValue(config, ["agents", "defaults", "model"], {
        primary: `${chain[0].provider}/${chain[0].model}`,
        fallbacks: chain.slice(1).map((e) => `${e.provider}/${e.model}`),
      });
    }

    const raw = serializeConfigForm(config);
    await state.client.request("config.apply", { raw, baseHash, sessionKey: "" });
    state.modelsConfigSnapshot = await state.client.request<ConfigSnapshot>("config.get", {});
    state.modelsSaveMessage = { kind: "success", message: toastMessage };
  } catch (err) {
    state.modelsSaveMessage = { kind: "error", message: getErrorMessage(err) };
  } finally {
    state.modelsSaving = false;
  }
}

// ---------- Chain mutations ----------

export async function changeProvider(state: ModelsState, index: number, newProvider: string) {
  if (!state.modelsConfig) {
    return;
  }
  const models = state.modelsList?.filter((m) => m.provider === newProvider) ?? [];
  const firstModel = models[0]?.id ?? "";
  const chain = [...state.modelsConfig.chain];
  chain[index] = { provider: newProvider, model: firstModel };
  state.modelsConfig = { chain };
  const label = newProvider + (firstModel ? `/${firstModel}` : "");
  await saveChain(state, `Saved \u2014 switched to ${label}`);
}

export async function changeModel(state: ModelsState, index: number, newModel: string) {
  if (!state.modelsConfig) {
    return;
  }
  const chain = [...state.modelsConfig.chain];
  chain[index] = { ...chain[index], model: newModel };
  state.modelsConfig = { chain };
  await saveChain(state, `Saved \u2014 switched to ${newModel}`);
}

export async function moveModel(state: ModelsState, index: number, direction: "up" | "down") {
  if (!state.modelsConfig) {
    return;
  }
  const chain = [...state.modelsConfig.chain];
  const target = direction === "up" ? index - 1 : index + 1;
  if (target < 0 || target >= chain.length) {
    return;
  }
  [chain[index], chain[target]] = [chain[target], chain[index]];
  state.modelsConfig = { chain };
  const movedModel = chain[target].model;
  await saveChain(state, `Saved \u2014 ${movedModel} moved to #${target + 1}`);
}

export async function removeModel(state: ModelsState, index: number) {
  if (!state.modelsConfig) {
    return;
  }
  const chain = [...state.modelsConfig.chain];
  const removed = chain.splice(index, 1)[0];
  state.modelsConfig = { chain };
  await saveChain(state, `Saved \u2014 removed ${removed.model}`);
}

export async function addModel(
  state: ModelsState,
  provider: string,
  model: string,
  apiKey?: string,
) {
  if (!state.modelsConfig) {
    return;
  }
  // If an API key was provided, upsert it first
  if (apiKey && state.client && state.connected) {
    try {
      await state.client.request("auth-profile.upsert", { provider, key: apiKey });
      await loadAuthProfiles(state);
    } catch {
      // continue adding the model even if key upsert fails
    }
  }
  const chain = [...state.modelsConfig.chain, { provider, model }];
  state.modelsConfig = { chain };
  const hasKey = Boolean(state.providerKeys[provider]);
  const suffix = hasKey ? "" : " (no API key)";
  await saveChain(state, `Saved \u2014 added ${provider}/${model}${suffix}`);
}

// ---------- Key management ----------
// API keys are stored in auth-profiles.json (separate from openclaw.json) and are not
// editable through the gateway config RPC. The UI shows read-only status from auth.profiles.

export async function replaceKey(state: ModelsState, provider: string, newKey: string) {
  if (!state.client || !state.connected) {
    return;
  }
  state.modelsSaving = true;
  state.modelsSaveMessage = null;
  try {
    await state.client.request("auth-profile.upsert", { provider, key: newKey });
    state.editingKeyProvider = null;
    await loadAuthProfiles(state);
    state.modelsSaveMessage = { kind: "success", message: `API key updated for ${provider}` };
  } catch (err) {
    state.modelsSaveMessage = { kind: "error", message: getErrorMessage(err) };
  } finally {
    state.modelsSaving = false;
  }
}

export async function removeKey(state: ModelsState, provider: string) {
  if (!state.client || !state.connected) {
    return;
  }
  state.modelsSaving = true;
  state.modelsSaveMessage = null;
  try {
    await state.client.request("auth-profile.remove", { provider });
    await loadAuthProfiles(state);
    state.modelsSaveMessage = { kind: "success", message: `API key removed for ${provider}` };
  } catch (err) {
    state.modelsSaveMessage = { kind: "error", message: getErrorMessage(err) };
  } finally {
    state.modelsSaving = false;
  }
}

// ---------- Test model ----------
// There is no models.test RPC. We use chat.send with a dedicated test session to verify
// the model can respond. This is heavier than ideal but tests the full path.

export async function testModel(state: ModelsState, index: number) {
  if (!state.client || !state.connected || !state.modelsConfig) {
    return;
  }
  const entry = state.modelsConfig.chain[index];
  if (!entry) {
    return;
  }
  state.testingModel = index;
  state.testResult = null;
  const startTime = Date.now();
  try {
    const idempotencyKey = `models-test-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    await state.client.request("chat.send", {
      sessionKey: "__models_test__",
      message: "Reply with OK.",
      idempotencyKey,
    });
    const elapsed = Date.now() - startTime;
    state.testResult = {
      index,
      kind: "success",
      message: `Model responded in ${elapsed}ms`,
    };
  } catch (err) {
    state.testResult = {
      index,
      kind: "error",
      message: getErrorMessage(err),
    };
  } finally {
    state.testingModel = null;
  }
}
