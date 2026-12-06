import { describe, it, expect } from 'vitest';
import {
  rankAndCapModels,
  resolveEffectiveBaseUrl,
} from '../services/byokService';

describe('byokService helpers', () => {
  it('routes Otari EU keys to the EU gateway and leaves other keys unchanged', () => {
    expect(
      resolveEffectiveBaseUrl({
        provider: 'otari',
        baseUrl: 'https://api.otari.ai/api/v1',
        apiKey: 'otk_v1_eu_abc123',
      })
    ).toBe('https://eu.api.otari.ai/api/v1');

    expect(
      resolveEffectiveBaseUrl({
        provider: 'otari',
        baseUrl: 'https://api.otari.ai/api/v1/',
        apiKey: 'otk_v1_us_abc123',
      })
    ).toBe('https://api.otari.ai/api/v1');

    expect(
      resolveEffectiveBaseUrl({
        provider: 'openrouter',
        baseUrl: 'https://openrouter.ai/api/v1',
        apiKey: 'sk-or-v1-123',
      })
    ).toBe('https://openrouter.ai/api/v1');
  });

  it('filters excluded substrings, ranks cheap/fast models, and round-robins across suppliers', () => {
    const models = rankAndCapModels([
      'text-embedding-3-large',
      'whisper-1',
      'deepseek-reasoner',
      'deepseek-v4-flash',
      'gemini-3.8-flash',
      'gemini-2.5-pro-preview',
      'claude-haiku-4.5',
      'gpt-5-mini',
      'gpt-5-nano:free',
    ]);

    const ids = models.map((m) => m.id);
    expect(ids).not.toContain('text-embedding-3-large');
    expect(ids).not.toContain('whisper-1');
    expect(ids).not.toContain('gpt-5-nano:free');
    expect(ids[0]).toBe('deepseek-v4-flash');
    expect(ids).toContain('gemini-3.8-flash');
    expect(ids).toContain('claude-haiku-4.5');
    expect(ids).toContain('gpt-5-mini');
  });
});
