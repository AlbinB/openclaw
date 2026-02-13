import { html, nothing } from "lit";
import type { AuthProfileEntry, ModelCatalogEntry, ModelsState } from "../controllers/models.ts";

export type ModelsProps = {
  loading: boolean;
  models: ModelCatalogEntry[] | null;
  error: string | null;
  config: ModelsState["modelsConfig"];
  configLoading: boolean;
  saving: boolean;
  saveMessage: ModelsState["modelsSaveMessage"];
  providerKeys: Record<string, string | null>;
  authProfiles: AuthProfileEntry[];
  editingKeyProvider: string | null;
  testingModel: number | null;
  testResult: ModelsState["testResult"];

  onChangeProvider: (index: number, provider: string) => void;
  onChangeModel: (index: number, model: string) => void;
  onMoveModel: (index: number, direction: "up" | "down") => void;
  onRemoveModel: (index: number) => void;
  onAddModel: (provider: string, model: string, apiKey?: string) => void;
  onReplaceKey: (provider: string, newKey: string) => void;
  onRemoveKey: (provider: string) => void;
  onStartEditKey: (provider: string) => void;
  onCancelEditKey: () => void;
  onSaveKey: (provider: string, key: string) => void;
  onTestModel: (index: number) => void;
  onRefresh: () => void;
};

// Group models by provider for dropdown population
function modelsByProvider(models: ModelCatalogEntry[]): Map<string, ModelCatalogEntry[]> {
  const map = new Map<string, ModelCatalogEntry[]>();
  for (const m of models) {
    const list = map.get(m.provider) ?? [];
    list.push(m);
    map.set(m.provider, list);
  }
  return map;
}

function uniqueProviders(models: ModelCatalogEntry[]): string[] {
  return [...new Set(models.map((m) => m.provider))].toSorted();
}

export function renderModels(props: ModelsProps) {
  const chain = props.config?.chain ?? [];
  const allModels = props.models ?? [];
  const providers = uniqueProviders(allModels);
  const grouped = modelsByProvider(allModels);

  return html`
    <section class="models-page">
      <section class="card">
        <div class="row" style="justify-content: space-between;">
          <div>
            <div class="card-title">Configured Models</div>
            <div class="card-sub">Position determines priority. Model at #1 is the primary.</div>
          </div>
          <button class="btn" ?disabled=${props.loading || props.configLoading} @click=${props.onRefresh}>
            ${props.loading || props.configLoading ? "Loading\u2026" : "Refresh"}
          </button>
        </div>

        ${props.error ? html`<div class="callout danger" style="margin-top: 12px;">${props.error}</div>` : nothing}

        ${
          props.saveMessage
            ? html`
          <div class="callout ${props.saveMessage.kind === "success" ? "success" : "danger"}" style="margin-top: 12px;">
            ${props.saveMessage.message}
          </div>`
            : nothing
        }

        <div class="models-list" style="margin-top: 16px;">
          ${
            chain.length === 0
              ? html`
                  <div class="muted" style="padding: 24px 0; text-align: center">
                    No models configured. Click "+ Add Model" to get started.
                  </div>
                `
              : chain.map((entry, i) =>
                  renderModelRow(props, entry, i, chain.length, allModels, grouped, providers),
                )
          }
        </div>

        ${renderAddModelButton(props, providers, grouped)}
      </section>
    </section>
  `;
}

function renderModelRow(
  props: ModelsProps,
  entry: { provider: string; model: string },
  index: number,
  total: number,
  _allModels: ModelCatalogEntry[],
  grouped: Map<string, ModelCatalogEntry[]>,
  providers: string[],
) {
  const isPrimary = index === 0;
  const isFirst = index === 0;
  const isLast = index === total - 1;
  const isTesting = props.testingModel === index;
  const testResult = props.testResult?.index === index ? props.testResult : null;
  const providerModels = grouped.get(entry.provider) ?? [];
  const profile = props.authProfiles.find((p) => p.provider === entry.provider) ?? null;

  return html`
    <div class="list-item" style="flex-direction: column; align-items: stretch;">
      <div class="row" style="align-items: center; gap: 12px;">
        <span class="chip ${isPrimary ? "chip-ok" : ""}" style="min-width: 28px; text-align: center; font-weight: 700;">
          ${index + 1}
        </span>

        <div style="display: flex; gap: 12px; flex: 1; min-width: 0;">
          <label class="field" style="flex: 1;">
            <span>Provider</span>
            <select
              .value=${entry.provider}
              @change=${(e: Event) => props.onChangeProvider(index, (e.target as HTMLSelectElement).value)}
              ?disabled=${props.saving}
            >
              ${providers.map((p) => html`<option value=${p} ?selected=${p === entry.provider}>${p}</option>`)}
              ${!providers.includes(entry.provider) ? html`<option value=${entry.provider} selected>${entry.provider}</option>` : nothing}
            </select>
          </label>
          <label class="field" style="flex: 1;">
            <span>Model</span>
            <select
              .value=${entry.model}
              @change=${(e: Event) => props.onChangeModel(index, (e.target as HTMLSelectElement).value)}
              ?disabled=${props.saving}
            >
              ${providerModels.map((m) => html`<option value=${m.id} ?selected=${m.id === entry.model}>${m.name || m.id}</option>`)}
              ${!providerModels.some((m) => m.id === entry.model) ? html`<option value=${entry.model} selected>${entry.model}</option>` : nothing}
            </select>
          </label>
        </div>

        <div class="row" style="gap: 4px; flex-shrink: 0;">
          <button
            class="btn"
            ?disabled=${isTesting || props.saving}
            @click=${() => props.onTestModel(index)}
            title="Send a test message"
            style="min-width: 40px;"
          >
            ${isTesting ? "..." : "Hi"}
          </button>
          <button
            class="btn"
            ?disabled=${isFirst || props.saving}
            @click=${() => props.onMoveModel(index, "up")}
            title="Move up"
          >\u2191</button>
          <button
            class="btn"
            ?disabled=${isLast || props.saving}
            @click=${() => props.onMoveModel(index, "down")}
            title="Move down"
          >\u2193</button>
          <button
            class="btn"
            ?disabled=${props.saving}
            @click=${() => props.onRemoveModel(index)}
            title="Remove"
            style="color: var(--danger-color, #d14343);"
          >\u2715</button>
        </div>
      </div>

      <div class="row" style="margin-top: 8px; padding-left: 42px; gap: 12px; align-items: center; flex-wrap: wrap;">
        <span class="chip ${isPrimary ? "chip-ok" : "chip-warn"}" style="font-size: 10px; text-transform: uppercase;">
          ${isPrimary ? "Primary" : "Fallback"}
        </span>
        ${renderKeyStatus(props, entry.provider, profile)}
      </div>

      ${
        testResult
          ? html`
        <div class="callout ${testResult.kind === "success" ? "success" : "danger"}" style="margin-top: 8px; margin-left: 42px;">
          ${testResult.kind === "success" ? "\u2713" : "\u2715"} ${testResult.message}
        </div>`
          : nothing
      }
    </div>
  `;
}

function renderKeyStatus(props: ModelsProps, provider: string, profile: AuthProfileEntry | null) {
  const isEditing = props.editingKeyProvider === provider;

  if (isEditing) {
    return html`
      <div class="row" style="gap: 8px; align-items: center; flex: 1;">
        <input
          type="password"
          class="input"
          placeholder="Paste new API key\u2026"
          style="flex: 1; font-size: 12px; padding: 4px 8px; font-family: var(--mono-font, monospace);"
          @keydown=${(e: KeyboardEvent) => {
            if (e.key === "Enter") {
              const input = e.target as HTMLInputElement;
              const value = input.value.trim();
              if (value) {
                props.onSaveKey(provider, value);
              }
            }
            if (e.key === "Escape") {
              props.onCancelEditKey();
            }
          }}
        />
        <button class="btn" style="font-size: 11px;" @click=${(e: Event) => {
          const input = (e.target as HTMLElement).parentElement?.querySelector("input");
          const value = input?.value.trim();
          if (value) {
            props.onSaveKey(provider, value);
          }
        }}>Save</button>
        <button class="btn" style="font-size: 11px;" @click=${() => props.onCancelEditKey()}>Cancel</button>
      </div>
    `;
  }

  if (profile?.obfuscatedKey) {
    return html`
      <span
        class="mono"
        style="font-size: 11px; letter-spacing: 0.5px; cursor: pointer; opacity: 0.8;"
        title="Click to manage key"
        @click=${() => props.onStartEditKey(provider)}
      >${profile.obfuscatedKey}</span>
      <button
        class="btn"
        style="font-size: 10px; padding: 2px 6px;"
        title="Replace API key"
        @click=${() => props.onStartEditKey(provider)}
      >Replace</button>
      <button
        class="btn"
        style="font-size: 10px; padding: 2px 6px; color: var(--danger-color, #d14343);"
        title="Remove API key"
        @click=${() => props.onRemoveKey(provider)}
      >Remove</button>
    `;
  }

  if (profile && !profile.obfuscatedKey) {
    // Has a profile but no displayable key (e.g., oauth)
    return html`<span class="chip chip-ok" style="font-size: 10px;">${profile.type.toUpperCase()}</span>`;
  }

  // No profile at all
  return html`
    <span class="muted" style="font-size: 12px; color: var(--warning-color, #d97706);">No API key</span>
    <button
      class="btn"
      style="font-size: 10px; padding: 2px 6px;"
      title="Add API key"
      @click=${() => props.onStartEditKey(provider)}
    >Add Key</button>
  `;
}

function renderAddModelButton(
  props: ModelsProps,
  providers: string[],
  grouped: Map<string, ModelCatalogEntry[]>,
) {
  // The add panel uses inline script-free Lit state via a details/summary toggle
  return html`
    <details class="models-add-panel" style="margin-top: 12px;">
      <summary class="btn" style="width: 100%; text-align: center; cursor: pointer; list-style: none;">
        + Add Model
      </summary>
      <div style="padding: 16px 0 0;">
        ${renderAddForm(props, providers, grouped)}
      </div>
    </details>
  `;
}

function renderAddForm(
  props: ModelsProps,
  providers: string[],
  grouped: Map<string, ModelCatalogEntry[]>,
) {
  // State is managed by DOM events since we can't use Lit reactive state in a pure render function.
  // We use a form element and read values on submit.

  const handleSubmit = (e: Event) => {
    e.preventDefault();
    const form = e.target as HTMLFormElement;
    const formData = new FormData(form);
    const provider = formData.get("provider") as string;
    const model = formData.get("model") as string;
    const apiKey = formData.get("apiKey") as string;
    if (!provider || !model) {
      return;
    }
    props.onAddModel(provider, model, apiKey || undefined);
    form.reset();
    // Close the details panel
    const details = form.closest("details");
    if (details) {
      details.removeAttribute("open");
    }
  };

  const handleProviderChange = (e: Event) => {
    const select = e.target as HTMLSelectElement;
    const provider = select.value;
    const form = select.closest("form");
    if (!form) {
      return;
    }
    const modelSelect = form.querySelector<HTMLSelectElement>('select[name="model"]');
    if (!modelSelect) {
      return;
    }
    const models = grouped.get(provider) ?? [];
    modelSelect.innerHTML = "";
    if (!provider) {
      const opt = document.createElement("option");
      opt.value = "";
      opt.textContent = "Select a provider first\u2026";
      modelSelect.appendChild(opt);
      modelSelect.disabled = true;
    } else {
      const placeholder = document.createElement("option");
      placeholder.value = "";
      placeholder.textContent = "Select a model\u2026";
      modelSelect.appendChild(placeholder);
      for (const m of models) {
        const opt = document.createElement("option");
        opt.value = m.id;
        opt.textContent = m.name || m.id;
        modelSelect.appendChild(opt);
      }
      modelSelect.disabled = false;
    }

    // Toggle API key field visibility
    const keyExisting = form.querySelector<HTMLElement>(".add-key-existing");
    const keyNew = form.querySelector<HTMLElement>(".add-key-new");
    if (keyExisting && keyNew) {
      if (!provider) {
        keyExisting.style.display = "none";
        keyNew.style.display = "none";
      } else if (props.providerKeys[provider]) {
        keyExisting.style.display = "block";
        keyNew.style.display = "none";
        const text = keyExisting.querySelector(".add-key-existing-text");
        if (text) {
          text.textContent = `Using existing ${provider} API key`;
        }
      } else {
        keyExisting.style.display = "none";
        keyNew.style.display = "block";
      }
    }
  };

  return html`
    <form @submit=${handleSubmit}>
      <div class="row" style="gap: 16px;">
        <label class="field" style="flex: 1;">
          <span>Provider</span>
          <select name="provider" @change=${handleProviderChange} required>
            <option value="">Select a provider\u2026</option>
            ${providers.map((p) => html`<option value=${p}>${p}</option>`)}
          </select>
        </label>
        <label class="field" style="flex: 1;">
          <span>Model</span>
          <select name="model" disabled required>
            <option value="">Select a provider first\u2026</option>
          </select>
        </label>
      </div>

      <div class="add-key-existing" style="display: none; margin-top: 12px;">
        <div class="callout success">
          <span class="add-key-existing-text">Using existing API key</span>
        </div>
      </div>
      <div class="add-key-new" style="display: none; margin-top: 12px;">
        <label class="field">
          <span>API Key <span style="font-size: 11px; color: var(--warning-color, #d97706);">(required — no key for this provider)</span></span>
          <input type="password" name="apiKey" placeholder="Paste API key\u2026" style="font-family: var(--mono-font, monospace);" />
        </label>
      </div>

      <div class="row" style="justify-content: flex-end; gap: 8px; margin-top: 16px;">
        <button type="button" class="btn" @click=${(e: Event) => {
          const details = (e.target as HTMLElement).closest("details");
          if (details) {
            details.removeAttribute("open");
          }
        }}>Cancel</button>
        <button type="submit" class="btn primary" ?disabled=${props.saving}>Add Model</button>
      </div>
    </form>
  `;
}
