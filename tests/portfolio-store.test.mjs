import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getProfileSummary,
  listProjects,
  getExperienceAndSkills,
  getContactAndLinks,
} from '../public/portfolio-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

describe('portfolio-store.js', () => {
  const profileJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public', 'profile-data.json'), 'utf8')
  );
  const projectsJson = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'public', 'projects.json'), 'utf8')
  );

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = String(url);
        if (target.endsWith('/profile-data.json')) {
          return { ok: true, status: 200, json: async () => profileJson };
        }
        if (target.endsWith('/projects.json')) {
          return { ok: true, status: 200, json: async () => projectsJson };
        }
        return { ok: false, status: 404, json: async () => ({}) };
      })
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('returns accurate profile summary with verified GitHub URL', async () => {
    const summary = await getProfileSummary();
    expect(summary.name).toBe('Tamas Deak');
    expect(summary.githubUrl).toBe('https://github.com/tdk67');
    expect(summary.linkedinUrl).toBe('https://www.linkedin.com/in/tdeak67');
  });

  it('filters visible projects by query', async () => {
    const all = await listProjects();
    expect(all.count).toBe(projectsJson.filter((p) => p.showOnSite !== false).length);

    const audio = await listProjects({ query: 'decision-1' });
    expect(audio.count).toBe(1);
    expect(audio.projects[0].id).toBe('decision-model-audio');
  });

  it('filters experiences, skills, and certifications by topic', async () => {
    const unfiltered = await getExperienceAndSkills();
    expect(unfiltered.certifications.length).toBe(profileJson.certifications.length);

    const kotlin = await getExperienceAndSkills({ topic: 'kotlin' });
    expect(kotlin.experiences.length).toBeGreaterThan(0);
    expect(kotlin.skills.some((c) => c.skills.includes('Kotlin'))).toBe(true);
  });

  it('returns contact and primary links', async () => {
    const contact = await getContactAndLinks();
    expect(contact.email).toBe(profileJson.profile.email);
    expect(contact.portfolioUrl).toBe('https://portfolio.taskmind-ai.com');
  });
});
