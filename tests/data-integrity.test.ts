import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BANNED_UNVERIFIED_TERMS } from '../scripts/generate-derived.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function parseMonthYear(token: string): number {
  const trimmed = token.trim();
  if (/^present$/i.test(trimmed)) return Number.MAX_SAFE_INTEGER;
  const match = trimmed.match(/^(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})$/i);
  if (!match) return NaN;
  const months = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
  const m = months.indexOf(match[1].toLowerCase());
  const y = Number(match[2]);
  return y * 12 + m;
}

describe('Source data & derived artifact invariants', () => {
  it('profile-data.json satisfies structural, link, date, and completeness invariants', () => {
    const data = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public', 'profile-data.json'), 'utf8')
    );

    expect(data.profile.name).toBeTruthy();
    expect(data.profile.githubUrl).toMatch(/^https:\/\/github\.com\/[A-Za-z0-9_-]+$/);
    expect(data.profile.linkedinUrl).toMatch(/^https:\/\/www\.linkedin\.com\//);
    expect(data.profile.portfolioUrl).toMatch(/^https:\/\//);
    expect(data.profile.primaryEmployerLabel).toBeTruthy();
    expect(data.profile.areaServedLabel).toBeTruthy();
    expect(data.profile.address?.street).toBeTruthy();
    expect(data.profile.address?.postalCode).toMatch(/^\d{5}$/);

    expect(Array.isArray(data.experiences) && data.experiences.length > 0).toBe(true);
    for (const exp of data.experiences) {
      expect(exp.role).toBeTruthy();
      expect(exp.company).toBeTruthy();
      const parts = String(exp.period).split(/[–-]/);
      expect(parts.length).toBe(2);
      const start = parseMonthYear(parts[0]);
      const end = parseMonthYear(parts[1]);
      expect(Number.isNaN(start)).toBe(false);
      expect(Number.isNaN(end)).toBe(false);
      expect(end).toBeGreaterThanOrEqual(start);
    }

    expect(Array.isArray(data.certifications) && data.certifications.length > 0).toBe(true);
    const certKeys = new Set<string>();
    for (const cert of data.certifications) {
      const key = `${cert.issuer}|${cert.name}|${cert.id || ''}`;
      expect(certKeys.has(key)).toBe(false);
      certKeys.add(key);
      if (cert.verifyUrl) {
        expect(cert.verifyUrl).toMatch(/^https:\/\//);
      }
    }
  });

  it('projects.json has unique IDs, explicit linkType, valid URLs, and badges on visible entries', () => {
    const projects = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public', 'projects.json'), 'utf8')
    );
    const ids = new Set<string>();
    for (const p of projects) {
      expect(ids.has(p.id)).toBe(false);
      ids.add(p.id);
      expect(p.liveUrl).toMatch(/^https:\/\//);
      expect(['live', 'post']).toContain(p.linkType);
      if (p.showOnSite !== false) {
        expect(p.badge?.label).toBeTruthy();
      }
    }
  });

  it('llms.txt, system_prompt.txt, and legal pages are accurate, complete, and consistent with config.json', () => {
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
    const llms = fs.readFileSync(path.join(ROOT, 'public', 'llms.txt'), 'utf8');
    const prompt = fs.readFileSync(path.join(ROOT, 'server', 'system_prompt.txt'), 'utf8');
    const impressum = fs.readFileSync(path.join(ROOT, 'public', 'impressum.html'), 'utf8');
    const datenschutz = fs.readFileSync(path.join(ROOT, 'public', 'datenschutz.html'), 'utf8');

    for (const term of BANNED_UNVERIFIED_TERMS) {
      expect(llms.toLowerCase()).not.toContain(term);
      expect(prompt.toLowerCase()).not.toContain(term);
    }

    // llms.txt includes internship clarity, agent guidance, and senior LHS/Ericsson achievements
    expect(llms).toContain('Internship');
    expect(llms).not.toContain('Internship [Internship]');
    expect(llms).toContain('## For AI Agents');
    expect(llms).toContain('core billing systems (CBEV, Ericsson Billing)');
    expect(llms).not.toContain('Charging and Billing Evolved');
    expect(llms).toContain('Corda R3');
    expect(llms).toContain('T-Mobile USA');
    expect(llms).toContain('/agent-manifest.json');
    expect(llms).toContain('/profile-data.json');
    expect(llms).toContain('/projects.json');
    expect(llms).toContain('/tdeak67_portfolio.network.json');

    // Privacy policy matches current chat-popup BYOK architecture (no stale #assistant / Anthropic)
    expect(impressum).toContain('Dietzenbach');
    expect(datenschutz).toContain('Hostinger');
    expect(datenschutz).toContain('Google Gemini API');
    expect(datenschutz).toContain('paid Google Gemini API tier');
    expect(datenschutz).toContain('not used to train');
    expect(llms).not.toContain('Generative AI Mastermind');
    expect(datenschutz).toContain('self-hosted');
    expect(datenschutz).not.toContain('fonts.googleapis.com');
    expect(datenschutz).not.toContain('#assistant');
    expect(datenschutz).not.toContain('Anthropic');
    for (const provider of Object.values(config.byok.providers) as Array<{ label: string }>) {
      expect(datenschutz).toContain(provider.label);
    }
  });

  it('agent-manifest.json does not contain template flight-booking sample query', () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, 'public', 'agent-manifest.json'), 'utf8')
    );
    const queries: string[] = manifest.networks[0].sample_queries;
    expect(queries.join(' ').toLowerCase()).not.toContain('book a flight');
  });
});
