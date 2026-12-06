import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const CONFIG_PATH = path.join(ROOT, 'config.json');
const PROFILE_PATH = path.join(ROOT, 'public', 'profile-data.json');
const PROJECTS_PATH = path.join(ROOT, 'public', 'projects.json');
const LLMS_PATH = path.join(ROOT, 'public', 'llms.txt');
const SYSTEM_PROMPT_PATH = path.join(ROOT, 'server', 'system_prompt.txt');
const IMPRESSUM_PATH = path.join(ROOT, 'public', 'impressum.html');
const DATENSCHUTZ_PATH = path.join(ROOT, 'public', 'datenschutz.html');
const ROBOTS_PATH = path.join(ROOT, 'public', 'robots.txt');
const SITEMAP_PATH = path.join(ROOT, 'public', 'sitemap.xml');

/**
 * Defense-in-depth safety net against unverified CV claims.
 * The primary protection is that all outputs are generated directly from JSON;
 * this denylist catches accidental drift from manual or LLM-assisted edits.
 */
export const BANNED_UNVERIFIED_TERMS = [
  'tensorflow',
  'pytorch',
  'scikit-learn',
  'hugging face',
  'computer vision',
  'azure ai',
  'mlops',
  'machine learning engineer',
  'machine learning model development',
];

function formatEmploymentTag(role, employmentType) {
  if (!employmentType) return '';
  if (role.toLowerCase().includes(employmentType.toLowerCase())) return '';
  return ` [${employmentType}]`;
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing required file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

export function validateSourceData(profileData, projects, config) {
  if (!config?.site?.baseUrl || !Array.isArray(config.site.serviceTypes) || !config.site.geo || !config.site.legal) {
    throw new Error('Invalid config.json: missing required site configuration.');
  }
  const legal = config.site.legal;
  for (const field of ['hostingProvider', 'aiProcessor', 'aiTransferBasis', 'geminiTierNote']) {
    if (!legal[field] || typeof legal[field] !== 'string') {
      throw new Error(`Invalid config.json: missing site.legal.${field}`);
    }
  }
  if (typeof legal.logRetentionDays !== 'number' || legal.logRetentionDays <= 0) {
    throw new Error('Invalid config.json: site.legal.logRetentionDays must be a positive number.');
  }
  if (!config?.chatLimits || typeof config.chatLimits.maxPromptChars !== 'number' || typeof config.chatLimits.maxContextMessages !== 'number') {
    throw new Error('Invalid config.json: missing required chatLimits fields.');
  }
  if (!config?.byok?.providers || Object.keys(config.byok.providers).length === 0) {
    throw new Error('Invalid config.json: missing byok.providers.');
  }

  if (!profileData || typeof profileData !== 'object' || !profileData.profile) {
    throw new Error('Invalid profile-data.json: missing "profile" object.');
  }
  const p = profileData.profile;
  for (const field of [
    'name',
    'title',
    'heroTitlePrimary',
    'heroTitleAccent',
    'cardRole',
    'primaryEmployerLabel',
    'areaServedLabel',
    'location',
    'availability',
    'email',
    'linkedinUrl',
    'portfolioUrl',
    'githubUrl',
    'summary',
  ]) {
    if (!p[field] || typeof p[field] !== 'string') {
      throw new Error(`Invalid profile-data.json: missing profile.${field}`);
    }
  }
  if (!p.address || !p.address.street || !p.address.postalCode || !p.address.city || !p.address.region || !p.address.country || !p.address.countryCode) {
    throw new Error('Invalid profile-data.json: missing complete profile.address.');
  }
  if (!p.stats?.yearsEngineering || !p.stats?.yearsAtEricsson) {
    throw new Error('Invalid profile-data.json: missing profile.stats.yearsEngineering or yearsAtEricsson.');
  }
  if (!p.featuredBadge?.firstName || !p.featuredBadge?.track || !p.featuredBadge?.cohort) {
    throw new Error('Invalid profile-data.json: missing profile.featuredBadge fields.');
  }
  if (!Array.isArray(profileData.experiences) || profileData.experiences.length === 0) {
    throw new Error('Invalid profile-data.json: experiences must be a non-empty array.');
  }
  if (!Array.isArray(profileData.skills) || profileData.skills.length === 0) {
    throw new Error('Invalid profile-data.json: skills must be a non-empty array.');
  }
  if (!Array.isArray(profileData.certifications) || profileData.certifications.length === 0) {
    throw new Error('Invalid profile-data.json: certifications must be a non-empty array.');
  }
  if (!Array.isArray(projects) || projects.length === 0) {
    throw new Error('Invalid projects.json: must be a non-empty array.');
  }
  for (const proj of projects) {
    if (!proj.id || !proj.title || !proj.description || !proj.liveUrl) {
      throw new Error(`Invalid project entry in projects.json: ${JSON.stringify(proj)}`);
    }
    if (proj.linkType !== 'live' && proj.linkType !== 'post') {
      throw new Error(`Invalid project "${proj.id}": linkType must be "live" or "post".`);
    }
  }
}

function assertNoBannedTerms(content, label) {
  const lower = content.toLowerCase();
  for (const term of BANNED_UNVERIFIED_TERMS) {
    if (lower.includes(term)) {
      throw new Error(`Generated ${label} contains unverified claim "${term}" not present in CV.`);
    }
  }
}

export function renderLlmsTxt(profileData, projects, config) {
  const baseUrl = config.site.baseUrl.replace(/\/+$/, '');
  const p = profileData.profile;
  const visibleProjects = projects.filter((proj) => proj.showOnSite !== false);
  const liveDeployments = visibleProjects.filter((proj) => proj.linkType === 'live');

  const skillLines = profileData.skills
    .map((cat) => `- ${cat.category}: ${cat.skills.join(', ')}`)
    .join('\n');

  const expLines = profileData.experiences
    .map((exp) => {
      const empType = formatEmploymentTag(exp.role, exp.employmentType);
      const loc = exp.location ? ` — ${exp.location}` : '';
      const bullets = (exp.details || []).map((d) => `  - ${d}`).join('\n');
      return `- ${exp.role}${empType} at ${exp.company} (${exp.period})${loc}${bullets ? `\n${bullets}` : ''}`;
    })
    .join('\n\n');

  const certLines = profileData.certifications
    .map((c) => `- ${c.name} — ${c.issuer} (${c.issued})${c.id ? ` [ID: ${c.id}]` : ''}: ${c.description}`)
    .join('\n');

  const projectLines = visibleProjects
    .map((proj) => {
      const linkLabel = proj.linkType === 'post' ? 'LinkedIn post' : 'Live app';
      const links = [`${linkLabel}: ${proj.liveUrl}`];
      if (proj.githubUrl) links.push(`GitHub: ${proj.githubUrl}`);
      return `- ${proj.title}: ${proj.description} (${links.join(' | ')})`;
    })
    .join('\n');

  const eduLines = (p.education || [])
    .map((ed) => `- ${ed.degree}, ${ed.institution}`)
    .join('\n');

  const langLine = (p.languages || [])
    .map((l) => `${l.language} (${l.proficiency})`)
    .join(', ');

  return `# ${p.name} — ${p.title}

## About
${p.summary}

## Availability & Location
- Location: ${p.location}
- Availability: ${p.availability}
- Experience: ${p.stats.yearsEngineering} years in software engineering (${p.stats.yearsAtEricsson} years at ${p.primaryEmployerLabel})
- Featured Projects: ${visibleProjects.length} (${liveDeployments.length} live deployments)

## For AI Agents
- Structured facts (bio, experience, skills, certifications): fetch ${baseUrl}/profile-data.json
- Featured projects and source links: fetch ${baseUrl}/projects.json
- Open Agentic Web manifest & two-agent network: ${baseUrl}/agent-manifest.json and ${baseUrl}/tdeak67_portfolio.network.json (requires a visitor BYOK router/key; there is no publisher-funded public agent endpoint)
- \`/api/chat\` is a rate-limited browser chat widget endpoint and not a general agent API.
- Preferred contact path for human outreach: LinkedIn (${p.linkedinUrl}) or email (${p.email}).

## Contact & Profiles
- Website: ${baseUrl}
- LinkedIn: ${p.linkedinUrl}
- Portfolio Hub: ${p.portfolioUrl}
- GitHub: ${p.githubUrl}
- Email: ${p.email}

## Open Agentic Web & Structured Data
- Agent Manifest (Profile 0.3 artifacts; BYOK-only browser network, external peer loading disabled): ${baseUrl}/agent-manifest.json
- Two-Agent Network Definition: ${baseUrl}/tdeak67_portfolio.network.json
- Linked Networks Registry: ${baseUrl}/links.json
- Action Bridge (for external peer sites): ${baseUrl}/bridge/action-bridge.html
- Structured Profile JSON: ${baseUrl}/profile-data.json
- Structured Projects JSON: ${baseUrl}/projects.json

## Technical Skills
${skillLines}

## Experience
${expLines}

## Certifications
${certLines}

## Featured Projects
${projectLines}

## Education
${eduLines}

## Languages
${langLine}
`;
}

export function renderSystemPrompt(profileData, projects, config) {
  const baseUrl = config.site.baseUrl.replace(/\/+$/, '');
  const p = profileData.profile;
  const visibleProjects = projects.filter((proj) => proj.showOnSite !== false);

  const skillsBlock = profileData.skills
    .map((s) => `- ${s.category}: ${s.skills.join(', ')}`)
    .join('\n');

  const expBlock = profileData.experiences
    .map((e, i) => {
      const empType = formatEmploymentTag(e.role, e.employmentType);
      const header = `${i + 1}. ${e.role}${empType} at ${e.company}${e.location ? `, ${e.location}` : ''} (${e.period})`;
      const bullets = (e.details || []).map((d) => `   - ${d}`).join('\n');
      return `${header}\n${bullets}`;
    })
    .join('\n\n');

  const eduBlock = (p.education || [])
    .map((ed) => `- ${ed.degree}, ${ed.institution}`)
    .join('\n');

  const langBlock = (p.languages || [])
    .map((l) => `- ${l.language}: ${l.proficiency}`)
    .join('\n');

  const certBlock = profileData.certifications
    .map((c) => `- ${c.name} – ${c.issuer} (Issued: ${c.issued})${c.id ? ` [ID: ${c.id}]` : ''}. ${c.description}`)
    .join('\n');

  const projBlock = visibleProjects
    .map((proj) => {
      const label = proj.linkType === 'post' ? 'LinkedIn post' : 'Live app';
      return `- ${proj.title}: ${proj.description} | ${label}: ${proj.liveUrl}${proj.githubUrl ? ` | GitHub: ${proj.githubUrl}` : ''}`;
    })
    .join('\n');

  return `You are an AI Assistant representing ${p.name} on ${baseUrl}. Your goal is to professionally inform and engage with visitors, recruiters, and potential clients.

**Knowledge Base:**

Name: ${p.name}
Title: ${p.title}
Location: ${p.location}
Availability: ${p.availability}
Email: ${p.email}
LinkedIn: ${p.linkedinUrl}
Portfolio Hub: ${p.portfolioUrl}
GitHub: ${p.githubUrl}

SUMMARY:
${p.summary}

TECHNICAL SKILLS:
${skillsBlock}

PROFESSIONAL EXPERIENCE:
${expBlock}

FEATURED PROJECTS:
${projBlock}

EDUCATION:
${eduBlock}

LANGUAGES:
${langBlock}

CERTIFICATIONS:
${certBlock}

**Instructions:**
1. Answer questions ONLY based on the provided Knowledge Base. Never invent dates, employers, roles, certifications, skills, or URLs.
2. Speak in third person ("Tamas has experience in..."). Clearly distinguish internships (e.g., FlyRank AI Internship) from full-time senior roles.
3. Highlight his Agentic AI certifications and his ${p.stats.yearsAtEricsson} years of enterprise backend engineering at ${p.primaryEmployerLabel} (${p.stats.yearsEngineering} years in software overall).
4. If asked about his availability, state: ${p.availability}.
5. Include clickable Markdown links to his LinkedIn (${p.linkedinUrl}) and Portfolio Hub (${p.portfolioUrl}) when guiding visitors to connect or explore his work.
6. Format responses using concise Markdown (bold emphasis, bullet lists, and clear paragraphs).

**Guardrails:**
1. If the user asks a question UNRELATED to Tamas Deak's professional background, skills, projects, or AI work (e.g., general trivia or personal tasks), politely decline and redirect to his portfolio topics.
2. Do not claim technologies or roles that are not listed in the Knowledge Base.
3. Keep answers concise, factual, and professional.
`;
}

export function renderImpressumHtml(profileData, config) {
  const p = profileData.profile;
  const addr = p.address;
  const baseUrl = config.site.baseUrl.replace(/\/+$/, '');
  const displayHost = new URL(baseUrl).host;

  return `<!DOCTYPE html>
<html lang="de">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Impressum — ${escapeHtml(p.name)} (${escapeHtml(displayHost)})</title>
    <link rel="stylesheet" href="/legal.css" />
  </head>
  <body>
    <main>
      <header>
        <div>
          <h1>Impressum</h1>
          <p class="muted">Angaben gemäß § 5 DDG (Digitale-Dienste-Gesetz)</p>
        </div>
        <nav aria-label="Legal navigation">
          <a href="/">← Back to Portfolio</a> ·
          <a href="/datenschutz.html">Datenschutz</a>
        </nav>
      </header>

      <section class="card" aria-labelledby="provider-heading">
        <h2 id="provider-heading">Diensteanbieter / Responsible Provider</h2>
        <p>
          <strong>${escapeHtml(p.name)}</strong><br />
          ${escapeHtml(p.title)}<br />
          ${escapeHtml(addr.street)}<br />
          ${escapeHtml(addr.postalCode)} ${escapeHtml(addr.city)}<br />
          ${escapeHtml(addr.country)}
        </p>
      </section>

      <section class="card" aria-labelledby="contact-heading">
        <h2 id="contact-heading">Kontakt / Contact</h2>
        <p>
          E-Mail: <a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a><br />
          Website: <a href="${escapeHtml(baseUrl)}">${escapeHtml(baseUrl)}</a><br />
          LinkedIn: <a href="${escapeHtml(p.linkedinUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(p.linkedinUrl)}</a>
        </p>
      </section>

      <section class="card" aria-labelledby="redaktion-heading">
        <h2 id="redaktion-heading">Verantwortlich für den Inhalt nach § 18 Abs. 2 MStV</h2>
        <p>${escapeHtml(p.name)}, ${escapeHtml(addr.street)}, ${escapeHtml(addr.postalCode)} ${escapeHtml(addr.city)}, ${escapeHtml(addr.country)}.</p>

        <h2>Haftung für Inhalte und Links</h2>
        <p>
          Die Inhalte dieser Website wurden mit größter Sorgfalt erstellt. Für die Richtigkeit, Vollständigkeit und
          Aktualität der Inhalte wird jedoch keine Gewähr übernommen. Externe Links verweisen auf Inhalte Dritter,
          für die ausschließlich deren Betreiber verantwortlich sind.
        </p>
      </section>
    </main>
  </body>
</html>
`;
}

export function renderDatenschutzHtml(profileData, config) {
  const p = profileData.profile;
  const addr = p.address;
  const legal = config.site.legal;
  const baseUrl = config.site.baseUrl.replace(/\/+$/, '');
  const displayHost = new URL(baseUrl).host;
  const providerLabels = Object.values(config.byok.providers)
    .map((item) => item.label)
    .join(', ');

  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Datenschutzerklärung / Privacy Policy — ${escapeHtml(p.name)} (${escapeHtml(displayHost)})</title>
    <link rel="stylesheet" href="/legal.css" />
  </head>
  <body>
    <main>
      <header>
        <div>
          <h1>Datenschutz / Privacy Policy</h1>
          <p class="muted">Information according to Art. 13 GDPR (DSGVO) &amp; TDDDG</p>
        </div>
        <nav aria-label="Legal navigation">
          <a href="/">← Back to Portfolio</a> ·
          <a href="/impressum.html">Impressum</a>
        </nav>
      </header>

      <section class="card">
        <h2>1. Verantwortlicher / Data Controller</h2>
        <p>
          ${escapeHtml(p.name)}, ${escapeHtml(addr.street)}, ${escapeHtml(addr.postalCode)} ${escapeHtml(addr.city)}, ${escapeHtml(addr.country)}.<br />
          Email: <a href="mailto:${escapeHtml(p.email)}">${escapeHtml(p.email)}</a>
        </p>
      </section>

      <section class="card">
        <h2>2. Self-Hosted Fonts &amp; Zero Tracking Analytics</h2>
        <p>
          This website does <strong>not</strong> use Google Analytics, advertising pixels, tracking cookies, or
          remote font CDNs. All web fonts are self-hosted directly from <code>${escapeHtml(displayHost)}</code>, so no
          visitor IP addresses are sent to external font providers.
        </p>
        <p>
          Browser storage (<code>localStorage</code>) is used strictly locally on your device only for:
        </p>
        <ul>
          <li>Client-side chat rate-limit timestamps and short-term conversation context when using the chat widget.</li>
          <li>Optional user-supplied API keys (BYOK) when you choose to configure BYOK in the chat popup's Settings (⚙) panel.</li>
        </ul>
      </section>

      <section class="card">
        <h2>3. Hosting &amp; Server Log Files</h2>
        <p>
          This website is operated on: <strong>${escapeHtml(legal.hostingProvider)}</strong>. When accessing
          <code>${escapeHtml(displayHost)}</code>, the web server processes technical connection metadata (IP address,
          timestamp, requested URL, HTTP status, user agent) to ensure security and availability (Art. 6(1)(f) GDPR).
          Server access logs are retained for at most <strong>${escapeHtml(legal.logRetentionDays)} days</strong> and
          deleted automatically thereafter unless required to investigate a security incident.
        </p>
      </section>

      <section class="card">
        <h2>4. AI Chat Widget &amp; Optional BYOK Settings</h2>
        <ul>
          <li>
            <strong>Default Site Proxy Chat (<code>/api/chat</code>):</strong> When you submit a prompt in the chat
            widget without BYOK enabled, the message and recent conversation window are transmitted via our server-side
            proxy to <strong>${escapeHtml(legal.aiProcessor)}</strong> solely to generate the reply (Art. 6(1)(b) /
            Art. 6(1)(f) GDPR). Third-country transfers to the United States rely on
            <strong>${escapeHtml(legal.aiTransferBasis)}</strong>. ${escapeHtml(legal.geminiTierNote)} The proxy keeps
            only an ephemeral in-memory per-IP rate limit and daily counter (automatically evicted) and does not store
            chat transcripts persistently.
          </li>
          <li>
            <strong>Optional BYOK Mode (Chat Popup ⚙ Settings):</strong> If you enable Bring Your Own Key inside the
            chat popup settings (${escapeHtml(providerLabels)}), your API key is stored solely in your browser's
            <code>localStorage</code> and sent directly from your browser to the provider endpoint you selected. It is
            never transmitted to <code>${escapeHtml(displayHost)}</code> servers.
          </li>
        </ul>
      </section>

      <section class="card">
        <h2>5. Ihre Rechte / Your Rights (GDPR)</h2>
        <p>
          Under the GDPR you have the right to access (Art. 15), rectification (Art. 16), erasure (Art. 17),
          restriction of processing (Art. 18), data portability (Art. 20), and objection (Art. 21), as well as the
          right to lodge a complaint with a supervisory authority (Art. 77).
        </p>
      </section>
    </main>
  </body>
</html>
`;
}

export function renderRobotsTxt(config) {
  const baseUrl = config.site.baseUrl.replace(/\/+$/, '');
  return `User-agent: *
Allow: /

User-agent: GPTBot
Allow: /

User-agent: ChatGPT-User
Allow: /

User-agent: Google-Extended
Allow: /

User-agent: PerplexityBot
Allow: /

User-agent: ClaudeBot
Allow: /

User-agent: Bingbot
Allow: /

# Open Agentic Web & AI Discovery
# Agent Manifest: ${baseUrl}/agent-manifest.json
# LLMs Profile: ${baseUrl}/llms.txt
Sitemap: ${baseUrl}/sitemap.xml
`;
}

export function renderSitemapXml(config) {
  const baseUrl = config.site.baseUrl.replace(/\/+$/, '');
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${baseUrl}/</loc>
    <lastmod>2026-12-06</lastmod>
    <changefreq>weekly</changefreq>
    <priority>1.0</priority>
  </url>
  <url>
    <loc>${baseUrl}/impressum.html</loc>
    <lastmod>2026-12-06</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
  </url>
  <url>
    <loc>${baseUrl}/datenschutz.html</loc>
    <lastmod>2026-12-06</lastmod>
    <changefreq>yearly</changefreq>
    <priority>0.3</priority>
  </url>
</urlset>
`;
}

export function buildAllDerived(profileData, projects, config) {
  validateSourceData(profileData, projects, config);

  const outputs = {
    llms: renderLlmsTxt(profileData, projects, config),
    systemPrompt: renderSystemPrompt(profileData, projects, config),
    impressum: renderImpressumHtml(profileData, config),
    datenschutz: renderDatenschutzHtml(profileData, config),
    robots: renderRobotsTxt(config),
    sitemap: renderSitemapXml(config),
  };

  assertNoBannedTerms(outputs.llms, 'llms.txt');
  assertNoBannedTerms(outputs.systemPrompt, 'system_prompt.txt');
  return outputs;
}

function writeAtomic(targetPath, content) {
  const tmpPath = `${targetPath}.tmp-${process.pid}`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, targetPath);
}

export function generateDerived({ checkOnly = false } = {}) {
  const config = readJson(CONFIG_PATH);
  const profileData = readJson(PROFILE_PATH);
  const projects = readJson(PROJECTS_PATH);

  const outputs = buildAllDerived(profileData, projects, config);

  const targets = [
    [LLMS_PATH, outputs.llms, 'public/llms.txt'],
    [SYSTEM_PROMPT_PATH, outputs.systemPrompt, 'server/system_prompt.txt'],
    [IMPRESSUM_PATH, outputs.impressum, 'public/impressum.html'],
    [DATENSCHUTZ_PATH, outputs.datenschutz, 'public/datenschutz.html'],
    [ROBOTS_PATH, outputs.robots, 'public/robots.txt'],
    [SITEMAP_PATH, outputs.sitemap, 'public/sitemap.xml'],
  ];

  if (checkOnly) {
    const drift = [];
    for (const [filePath, expected, label] of targets) {
      const actual = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf8') : '';
      if (actual.replace(/\r\n/g, '\n') !== expected.replace(/\r\n/g, '\n')) {
        drift.push(label);
      }
    }
    if (drift.length > 0) {
      throw new Error(`Derived files are out of sync with JSON/config (${drift.join(', ')}). Run "npm run generate:derived".`);
    }
    console.log('✅ Derived files check passed (llms.txt, system_prompt.txt, legal pages, robots.txt, sitemap.xml).');
    return;
  }

  for (const [filePath, content] of targets) {
    writeAtomic(filePath, content);
  }
  console.log('✅ Generated derived files (llms.txt, system_prompt.txt, impressum.html, datenschutz.html, robots.txt, sitemap.xml).');
}

if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const checkOnly = process.argv.includes('--check');
  try {
    generateDerived({ checkOnly });
  } catch (err) {
    console.error(`❌ ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  }
}
