import appConfig from '../config.json';

export type ByokProvider = 'otari' | 'openrouter' | 'openai' | 'custom';

export interface ByokConfig {
  enabled: boolean;
  provider: ByokProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
}

export interface ProviderPreset {
  label: string;
  baseUrl: string;
  euBaseUrl?: string;
  defaultModel: string;
}

export interface ModelOption {
  id: string;
  label: string;
}

export interface KeyValidationResult {
  valid: boolean;
  message: string;
  models: ModelOption[];
}

const STORAGE_KEY = 'tdeak_byok_config';

export const PROVIDER_PRESETS: Record<ByokProvider, ProviderPreset> = appConfig.byok
  .providers as Record<ByokProvider, ProviderPreset>;

export function getDefaultByokConfig(): ByokConfig {
  const defaultProvider = appConfig.byok.defaultProvider as ByokProvider;
  const preset = PROVIDER_PRESETS[defaultProvider];
  return {
    enabled: false,
    provider: defaultProvider,
    baseUrl: preset.baseUrl,
    model: preset.defaultModel,
    apiKey: '',
  };
}

export function loadByokConfig(): ByokConfig {
  const defaults = getDefaultByokConfig();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<ByokConfig>;
      const provider =
        parsed.provider && parsed.provider in PROVIDER_PRESETS
          ? parsed.provider
          : defaults.provider;
      const preset = PROVIDER_PRESETS[provider];
      return {
        enabled: Boolean(parsed.enabled),
        provider,
        baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl.trim() ? parsed.baseUrl : preset.baseUrl,
        model: typeof parsed.model === 'string' && parsed.model.trim() ? parsed.model : preset.defaultModel,
        apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      };
    }
  } catch (err) {
    console.error('Failed to read BYOK config', err);
  }
  return defaults;
}

export function saveByokConfig(config: ByokConfig): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(config));
  } catch (err) {
    console.error('Failed to save BYOK config', err);
  }
}

export function clearByokConfig(): ByokConfig {
  resetByokEngine();
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch (err) {
    console.error('Failed to clear BYOK config', err);
  }
  return getDefaultByokConfig();
}

/**
 * Otari EU keys (`otk_v1_eu_...`) require the EU gateway (`eu.api.otari.ai`);
 * the global gateway rejects them with HTTP 421.
 */
export function resolveEffectiveBaseUrl(
  config: Pick<ByokConfig, 'provider' | 'baseUrl' | 'apiKey'>
): string {
  const base = config.baseUrl.trim().replace(/\/+$/, '');
  const key = config.apiKey.trim();
  const otariPreset = PROVIDER_PRESETS.otari;
  if (
    key.startsWith('otk_v1_eu_') &&
    otariPreset.euBaseUrl &&
    (config.provider === 'otari' || base === otariPreset.baseUrl.replace(/\/+$/, ''))
  ) {
    return otariPreset.euBaseUrl.replace(/\/+$/, '');
  }
  return base;
}

function getSupplierKey(id: string): string {
  const lower = id.toLowerCase();
  if (lower.includes('/')) {
    const prefix = lower.split('/')[0];
    return prefix === 'alibaba' ? 'qwen' : prefix;
  }
  if (lower.startsWith('gpt-') || lower.startsWith('o1') || lower.startsWith('o3') || lower.startsWith('o4')) return 'openai';
  if (lower.startsWith('claude')) return 'anthropic';
  if (lower.startsWith('gemini')) return 'google';
  if (lower.startsWith('deepseek')) return 'deepseek';
  if (lower.startsWith('qwen')) return 'qwen';
  if (lower.startsWith('llama')) return 'meta-llama';
  if (lower.startsWith('mistral') || lower.startsWith('ministral')) return 'mistralai';
  if (lower.startsWith('grok')) return 'x-ai';
  return 'other';
}

function scoreCheapFast(id: string): number {
  const lower = id.toLowerCase();
  const cheapKeywords = appConfig.byok.cheapFastKeywords;
  let score = 0;
  for (let i = 0; i < cheapKeywords.length; i++) {
    if (lower.includes(cheapKeywords[i])) {
      score += 20 - i;
    }
  }
  if (/\d{4}-\d{2}-\d{2}|-\d{4}$/.test(lower)) score -= 5;
  if (lower.includes('preview') || lower.includes('-exp')) score -= 3;
  score -= Math.floor(id.length / 25);
  return score;
}

export function rankAndCapModels(rawIds: string[]): ModelOption[] {
  const excluded = appConfig.byok.excludeModelSubstrings;
  const supplierOrder = appConfig.byok.supplierOrder;
  const maxPerSupplier = appConfig.byok.maxPerSupplier;
  const cap = appConfig.byok.maxListedModels;

  const filtered = Array.from(new Set(rawIds.filter(Boolean))).filter((id) => {
    const lower = id.toLowerCase();
    return !excluded.some((ex) => lower.includes(ex));
  });

  const buckets = new Map<string, string[]>();
  for (const id of filtered) {
    const supplier = getSupplierKey(id);
    if (!buckets.has(supplier)) buckets.set(supplier, []);
    buckets.get(supplier)!.push(id);
  }

  for (const [supplier, list] of buckets.entries()) {
    list.sort((a, b) => scoreCheapFast(b) - scoreCheapFast(a) || a.localeCompare(b));
    buckets.set(supplier, list.slice(0, maxPerSupplier));
  }

  const orderedSuppliers = [
    ...supplierOrder.filter((s) => buckets.has(s)),
    ...Array.from(buckets.keys()).filter((s) => !supplierOrder.includes(s)),
  ];

  const picked: string[] = [];
  for (let round = 0; round < maxPerSupplier && picked.length < cap; round++) {
    for (const supplier of orderedSuppliers) {
      if (picked.length >= cap) break;
      const list = buckets.get(supplier);
      if (list && list[round]) {
        picked.push(list[round]);
      }
    }
  }

  return picked.map((id) => ({ id, label: id }));
}

export function validateRouterUrl(
  config: Pick<ByokConfig, 'provider' | 'baseUrl' | 'apiKey'>
): string {
  const effective = resolveEffectiveBaseUrl(config);
  if (!effective) {
    throw new Error('Please enter a Base URL for your OpenAI-compatible router.');
  }
  let parsed: URL;
  try {
    parsed = new URL(effective);
  } catch {
    throw new Error('Base URL must be a valid https:// URL.');
  }
  const isLoopback = ['localhost', '127.0.0.1'].includes(parsed.hostname);
  if (parsed.protocol !== 'https:' && !isLoopback) {
    throw new Error('Base URL must use https://.');
  }
  return effective;
}

export async function validateAndFetchTopModels(
  config: Pick<ByokConfig, 'provider' | 'baseUrl' | 'apiKey'>
): Promise<KeyValidationResult> {
  const key = config.apiKey.trim();
  if (!key) {
    return { valid: false, message: 'Please enter an API key first.', models: [] };
  }

  let base: string;
  try {
    base = validateRouterUrl(config);
  } catch (err) {
    return {
      valid: false,
      message: err instanceof Error ? err.message : 'Invalid Base URL.',
      models: [],
    };
  }
  const headers: Record<string, string> = {
    Authorization: `Bearer ${key}`,
  };

  try {
    // OpenRouter /models is public; verify /auth/key first so invalid keys fail immediately
    if (config.provider === 'openrouter' || base.includes('openrouter.ai')) {
      const authRes = await fetch(`${base}/auth/key`, { headers });
      if (!authRes.ok) {
        return {
          valid: false,
          message: `Invalid OpenRouter API key (HTTP ${authRes.status}).`,
          models: [],
        };
      }
    }

    const modelsRes = await fetch(`${base}/models`, { headers });
    if (!modelsRes.ok) {
      return {
        valid: false,
        message: `Key rejected or endpoint unreachable (HTTP ${modelsRes.status}).`,
        models: [],
      };
    }

    const payload = (await modelsRes.json()) as { data?: Array<{ id?: string }> };
    const rawList = Array.isArray(payload?.data) ? payload.data : [];
    const topModels = rankAndCapModels(rawList.map((m) => m.id || ''));

    return {
      valid: true,
      message:
        topModels.length > 0
          ? `Key valid · Loaded top ${topModels.length} models`
          : 'Key valid (no model list returned; enter model ID manually)',
      models: topModels,
    };
  } catch (err) {
    return {
      valid: false,
      message: err instanceof Error ? `Validation failed: ${err.message}` : 'Validation request failed.',
      models: [],
    };
  }
}

interface RuntimeTurnEvent {
  type: string;
  visibility?: string;
  delta?: string;
  tool?: { name?: string };
  source?: { agent?: string };
  result?: { text?: string };
}

interface RuntimeEngine {
  onConsent: ((info: { peerOrigin?: string }) => Promise<string>) | null;
  onLinkRequired: (() => Promise<string | null>) | null;
  top?: { base?: string; network?: { name?: string; findFrontMan?: () => string } };
  actions?: { catalog?: (arg: { base?: string; network?: string }) => Array<{ name: string }> };
  loadTop: () => Promise<unknown>;
  streamTurn: (userText: string) => AsyncIterable<RuntimeTurnEvent>;
}

let cachedEngineKey = '';
let cachedEngine: RuntimeEngine | null = null;

export function resetByokEngine(): void {
  cachedEngineKey = '';
  cachedEngine = null;
}

async function getOrCreateEngine(
  config: ByokConfig,
  onStatus?: (statusText: string) => void
): Promise<RuntimeEngine> {
  const effectiveBase = validateRouterUrl(config);
  const effectiveModel = config.model.trim();
  const effectiveKey = config.apiKey.trim();
  const cacheKey = `${effectiveBase}::${effectiveModel}::${effectiveKey}`;

  if (cachedEngine && cachedEngineKey === cacheKey) {
    return cachedEngine;
  }

  const runtimeUrl: string = '/runtime/index.js';
  const runtimeMod = (await import(/* @vite-ignore */ runtimeUrl)) as {
    Engine: new (opts: Record<string, unknown>) => RuntimeEngine;
    TraceBus: new () => unknown;
  };

  const trace = new runtimeMod.TraceBus();
  const engine = new runtimeMod.Engine({
    originUrl: window.location.origin,
    trace,
    sandboxWorkerUrl: '/runtime/sandbox-worker.js',
    byokKey: effectiveKey,
    routerOverride: effectiveBase,
    modelOverride: effectiveModel,
  });

  // Fail closed on unapproved cross-origin peers or unresolved links in headless mode
  engine.onConsent = async ({ peerOrigin }) => {
    onStatus?.(`Declined external peer request to ${peerOrigin || 'unknown origin'}.`);
    return 'decline';
  };
  engine.onLinkRequired = async () => null;

  await engine.loadTop();

  // Expose strictly read-only, non-secret metadata (never expose engine, trace, or visitor key)
  const netName = engine.top?.network?.name || '';
  const frontMan = engine.top?.network?.findFrontMan?.() || '';
  const actionNames = (
    engine.actions?.catalog?.({ base: engine.top?.base, network: netName }) || []
  ).map((a) => a.name);
  (window as unknown as { __tdeakAgentMeta?: unknown }).__tdeakAgentMeta = Object.freeze({
    networkName: netName,
    frontMan,
    actionNames: Object.freeze(actionNames),
  });

  cachedEngine = engine;
  cachedEngineKey = cacheKey;
  return engine;
}

/**
 * Execute a visitor prompt through the declarative two-agent Open Agentic Web
 * network (`portfolio_concierge` -> `evidence_specialist`) using the visitor's BYOK config.
 */
export async function* streamMessageWithByok(
  userMessage: string,
  config: ByokConfig,
  onStatus?: (statusText: string) => void
): AsyncGenerator<string, void, unknown> {
  if (!config.apiKey.trim()) {
    throw new Error('BYOK is enabled, but no API key is set in Settings.');
  }

  const engine = await getOrCreateEngine(config, onStatus);
  let streamedAny = false;

  try {
    onStatus?.('Running Open Agentic Web network…');
    for await (const ev of engine.streamTurn(userMessage)) {
      if (ev.type === 'agent.started' && ev.source?.agent && ev.source.agent !== 'portfolio_concierge') {
        onStatus?.(`Consulting ${ev.source.agent.replace(/_/g, ' ')}…`);
      } else if (ev.type === 'tool.started') {
        const toolLabel = (ev.tool?.name || 'tool').replace(/^website_/, '').replace(/_/g, ' ');
        onStatus?.(`Checking ${toolLabel}…`);
      } else if (ev.type === 'agent.output.delta' && ev.visibility === 'user' && ev.delta) {
        streamedAny = true;
        yield ev.delta;
      } else if (ev.type === 'turn.completed' && !streamedAny && ev.result?.text) {
        streamedAny = true;
        yield ev.result.text;
      }
    }
  } finally {
    onStatus?.('');
  }
}
