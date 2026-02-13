import type { GatewayRequestHandlers } from "./types.js";
import { upsertAuthProfile } from "../../agents/auth-profiles/profiles.js";
import {
  ensureAuthProfileStore,
  updateAuthProfileStoreWithLock,
} from "../../agents/auth-profiles/store.js";
import { ErrorCodes, errorShape } from "../protocol/index.js";

function obfuscateKey(key: string): string {
  if (key.length <= 7) {
    return key.slice(0, 2) + "\u25cf".repeat(Math.max(key.length - 2, 1));
  }
  return key.slice(0, 4) + "\u25cf\u25cf\u25cf\u25cf\u25cf\u25cf\u25cf\u25cf" + key.slice(-3);
}

export const authProfileHandlers: GatewayRequestHandlers = {
  "auth-profile.list": async ({ respond }) => {
    try {
      const store = ensureAuthProfileStore();
      const entries: Array<{
        profileId: string;
        provider: string;
        type: string;
        obfuscatedKey?: string;
      }> = [];
      for (const [profileId, cred] of Object.entries(store.profiles)) {
        const entry: {
          profileId: string;
          provider: string;
          type: string;
          obfuscatedKey?: string;
        } = {
          profileId,
          provider: cred.provider,
          type: cred.type,
        };
        if (cred.type === "api_key" && cred.key) {
          entry.obfuscatedKey = obfuscateKey(cred.key);
        } else if (cred.type === "token" && cred.token) {
          entry.obfuscatedKey = obfuscateKey(cred.token);
        }
        entries.push(entry);
      }
      respond(true, { profiles: entries }, undefined);
    } catch (err) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, String(err)));
    }
  },

  "auth-profile.upsert": async ({ params, respond }) => {
    const provider = params.provider as string | undefined;
    const key = params.key as string | undefined;
    if (!provider || typeof provider !== "string") {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "missing provider"));
      return;
    }
    if (!key || typeof key !== "string") {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "missing key"));
      return;
    }
    try {
      upsertAuthProfile({
        profileId: `${provider}:default`,
        credential: { type: "api_key", provider, key },
      });
      respond(true, { ok: true }, undefined);
    } catch (err) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, String(err)));
    }
  },

  "auth-profile.remove": async ({ params, respond }) => {
    const provider = params.provider as string | undefined;
    if (!provider || typeof provider !== "string") {
      respond(false, undefined, errorShape(ErrorCodes.INVALID_REQUEST, "missing provider"));
      return;
    }
    try {
      const profileId = `${provider}:default`;
      const result = await updateAuthProfileStoreWithLock({
        updater: (store) => {
          if (!store.profiles[profileId]) {
            return false;
          }
          delete store.profiles[profileId];
          return true;
        },
      });
      if (!result) {
        respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, "failed to acquire lock"));
        return;
      }
      respond(true, { ok: true }, undefined);
    } catch (err) {
      respond(false, undefined, errorShape(ErrorCodes.UNAVAILABLE, String(err)));
    }
  },
};
