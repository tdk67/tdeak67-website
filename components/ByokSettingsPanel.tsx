import React from 'react';
import {
  ByokConfig,
  ByokProvider,
  ModelOption,
  PROVIDER_PRESETS,
} from '../services/byokService';

interface ByokSettingsPanelProps {
  draftConfig: ByokConfig;
  availableModels: ModelOption[];
  validating: boolean;
  validationStatus: { valid: boolean; message: string } | null;
  customModelMode: boolean;
  enabledCheckboxRef: React.RefObject<HTMLInputElement>;
  onChangeDraft: (next: ByokConfig) => void;
  onProviderChange: (provider: ByokProvider) => void;
  onValidate: () => void;
  onToggleCustomModel: () => void;
  onUseSiteDefault: () => void;
  onCancel: () => void;
  onSave: () => void;
}

const ByokSettingsPanel: React.FC<ByokSettingsPanelProps> = ({
  draftConfig,
  availableModels,
  validating,
  validationStatus,
  customModelMode,
  enabledCheckboxRef,
  onChangeDraft,
  onProviderChange,
  onValidate,
  onToggleCustomModel,
  onUseSiteDefault,
  onCancel,
  onSave,
}) => {
  return (
    <div className="flex-1 overflow-y-auto p-4 bg-paper space-y-4 text-sm text-ink">
      <div>
        <h4 className="font-semibold text-base text-ink">BYOK Settings (Optional)</h4>
        <p className="text-xs text-muted mt-1 leading-relaxed">
          Use your own LLM API key (stored only in your browser) to run the two-agent Open Agentic
          Web network directly without the site proxy.
        </p>
      </div>

      <label
        htmlFor="byok-enabled"
        className="flex items-center gap-2.5 p-2.5 rounded-lg bg-paper-hi border border-rule cursor-pointer"
      >
        <input
          id="byok-enabled"
          ref={enabledCheckboxRef}
          type="checkbox"
          checked={draftConfig.enabled}
          onChange={(e) => onChangeDraft({ ...draftConfig, enabled: e.target.checked })}
          className="rounded text-accent focus:ring-accent"
        />
        <span className="font-medium text-sm text-ink">Enable Bring Your Own Key (BYOK)</span>
      </label>

      <div className="space-y-3">
        <div>
          <label htmlFor="byok-provider" className="block text-xs font-medium text-ink-2 mb-1">
            Provider
          </label>
          <select
            id="byok-provider"
            value={draftConfig.provider}
            onChange={(e) => onProviderChange(e.target.value as ByokProvider)}
            className="w-full px-3 py-2 rounded-lg bg-paper-hi border border-rule text-sm text-ink focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {Object.entries(PROVIDER_PRESETS).map(([key, preset]) => (
              <option key={key} value={key}>
                {preset.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor="byok-base-url" className="block text-xs font-medium text-ink-2 mb-1">
            Base URL (OpenAI-compatible)
          </label>
          <input
            id="byok-base-url"
            type="url"
            placeholder="https://api.example.com/v1"
            value={draftConfig.baseUrl}
            onChange={(e) => onChangeDraft({ ...draftConfig, baseUrl: e.target.value })}
            className="w-full px-3 py-2 rounded-lg bg-paper-hi border border-rule text-xs font-mono text-ink focus:outline-none focus:ring-2 focus:ring-accent"
          />
        </div>

        <div>
          <label htmlFor="byok-api-key" className="block text-xs font-medium text-ink-2 mb-1">
            API Key (saved in browser localStorage)
          </label>
          <div className="flex gap-2">
            <input
              id="byok-api-key"
              type="password"
              placeholder="sk-... / otk_... / sk-or-..."
              value={draftConfig.apiKey}
              onChange={(e) =>
                onChangeDraft({ ...draftConfig, apiKey: e.target.value })
              }
              className="flex-1 min-w-0 px-3 py-2 rounded-lg bg-paper-hi border border-rule text-xs font-mono text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
            <button
              type="button"
              disabled={validating || !draftConfig.apiKey.trim()}
              onClick={onValidate}
              className="px-3 py-2 rounded-lg bg-paper-2 border border-rule text-xs font-semibold text-ink hover:border-accent disabled:opacity-50 whitespace-nowrap focus:outline-none focus:ring-2 focus:ring-accent"
            >
              {validating ? 'Checking...' : 'Validate'}
            </button>
          </div>
          {validationStatus && (
            <p
              role="status"
              aria-live="polite"
              className={`mt-1.5 text-xs font-medium ${
                validationStatus.valid
                  ? 'text-emerald-800 dark:text-emerald-300'
                  : 'text-red-700 dark:text-red-300'
              }`}
            >
              {validationStatus.valid ? '✓ ' : '✕ '}
              {validationStatus.message}
            </p>
          )}
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label htmlFor="byok-model" className="block text-xs font-medium text-ink-2">
              Model {availableModels.length > 0 ? `(Top ${availableModels.length} supported)` : ''}
            </label>
            {availableModels.length > 0 && (
              <button
                type="button"
                onClick={onToggleCustomModel}
                className="text-[11px] font-medium text-accent hover:underline focus:outline-none focus:ring-1 focus:ring-accent rounded-sm"
              >
                {customModelMode ? 'Pick from list' : 'Enter custom ID'}
              </button>
            )}
          </div>
          {availableModels.length > 0 && !customModelMode ? (
            <select
              id="byok-model"
              value={draftConfig.model}
              onChange={(e) => onChangeDraft({ ...draftConfig, model: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-paper-hi border border-rule text-xs font-mono text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            >
              {availableModels.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.label}
                </option>
              ))}
            </select>
          ) : (
            <input
              id="byok-model"
              type="text"
              value={draftConfig.model}
              onChange={(e) => onChangeDraft({ ...draftConfig, model: e.target.value })}
              className="w-full px-3 py-2 rounded-lg bg-paper-hi border border-rule text-xs font-mono text-ink focus:outline-none focus:ring-2 focus:ring-accent"
            />
          )}
        </div>
      </div>

      <div className="flex items-center justify-between pt-2 gap-2">
        <button
          type="button"
          onClick={onUseSiteDefault}
          className="px-3 py-2 rounded-lg border border-rule bg-paper-hi text-xs font-medium text-ink-2 hover:bg-paper-2 focus:outline-none focus:ring-2 focus:ring-accent"
        >
          Use Site Default
        </button>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="px-3 py-2 rounded-lg text-xs font-medium text-ink-2 hover:text-ink focus:outline-none focus:ring-2 focus:ring-accent"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={validating}
            onClick={onSave}
            className="px-4 py-2 rounded-lg bg-accent text-accent-ink text-xs font-semibold hover:opacity-95 disabled:opacity-50 focus:outline-none focus:ring-2 focus:ring-accent"
          >
            {validating ? 'Validating...' : 'Save & Return'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ByokSettingsPanel;
