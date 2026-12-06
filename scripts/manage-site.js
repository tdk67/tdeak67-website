import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAllDerived, generateDerived } from './generate-derived.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

const PROJECTS_FILE = path.join(ROOT, 'public', 'projects.json');
const PROFILE_FILE = path.join(ROOT, 'public', 'profile-data.json');
const CONFIG_FILE = path.join(ROOT, 'config.json');

function loadEnv() {
  const envPath = path.join(ROOT, '.env');
  if (fs.existsSync(envPath)) {
    const content = fs.readFileSync(envPath, 'utf-8');
    for (const line of content.split('\n')) {
      const match = line.match(/^\s*([\w.-]+)\s*=\s*(.*)?\s*$/);
      if (match) {
        const key = match[1];
        if (key in process.env) continue; // Existing process environment always wins
        let val = match[2] || '';
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.substring(1, val.length - 1);
        }
        process.env[key] = val.trim();
      }
    }
  }
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_FILE)) {
    throw new Error(`Missing required config file: ${CONFIG_FILE}`);
  }
  const config = JSON.parse(fs.readFileSync(CONFIG_FILE, 'utf-8'));
  if (!config?.cli?.cvParserModel || !config?.cli?.geminiApiBaseUrl) {
    throw new Error('config.json is missing cli.cvParserModel or cli.geminiApiBaseUrl.');
  }
  return config;
}

function readJson(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing data file: ${filePath}`);
  }
  return JSON.parse(fs.readFileSync(filePath, 'utf-8'));
}

function writeJsonAtomic(filePath, data) {
  const tmp = `${filePath}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`, 'utf-8');
  fs.renameSync(tmp, filePath);
}

function normKey(value) {
  return String(value || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function mergeExperiences(existingList, parsedList) {
  const merged = existingList.map((e) => ({ ...e }));
  const indexByKey = new Map();
  merged.forEach((e, idx) => indexByKey.set(`${normKey(e.company)}|${normKey(e.role)}`, idx));

  let added = 0;
  let updated = 0;
  for (const incoming of parsedList) {
    const key = `${normKey(incoming.company)}|${normKey(incoming.role)}`;
    if (indexByKey.has(key)) {
      const idx = indexByKey.get(key);
      const prev = merged[idx];
      merged[idx] = {
        ...prev,
        ...incoming,
        // Preserve curated metadata unless incoming explicitly supplies it
        highlightBadge: incoming.highlightBadge ?? prev.highlightBadge,
        employmentType: incoming.employmentType ?? prev.employmentType,
        location: incoming.location || prev.location,
      };
      updated++;
    } else {
      merged.unshift(incoming);
      added++;
    }
  }
  return { merged, added, updated };
}

function mergeSkills(existingList, parsedList) {
  const merged = existingList.map((c) => ({ ...c, skills: [...c.skills] }));
  const indexByCat = new Map();
  merged.forEach((c, idx) => indexByCat.set(normKey(c.category), idx));

  let added = 0;
  let updated = 0;
  for (const incoming of parsedList) {
    const key = normKey(incoming.category);
    if (indexByCat.has(key)) {
      const idx = indexByCat.get(key);
      const seen = new Set(merged[idx].skills.map((s) => normKey(s)));
      for (const s of incoming.skills || []) {
        if (!seen.has(normKey(s))) {
          merged[idx].skills.push(s);
          seen.add(normKey(s));
        }
      }
      updated++;
    } else {
      merged.push(incoming);
      added++;
    }
  }
  return { merged, added, updated };
}

function mergeCertifications(existingList, parsedList) {
  const merged = existingList.map((c) => ({ ...c }));
  const indexById = new Map();
  const indexByName = new Map();
  merged.forEach((c, idx) => {
    if (c.id) indexById.set(normKey(c.id), idx);
    indexByName.set(`${normKey(c.issuer)}|${normKey(c.name)}`, idx);
  });

  let added = 0;
  let updated = 0;
  for (const incoming of parsedList) {
    const idKey = incoming.id ? normKey(incoming.id) : null;
    const nameKey = `${normKey(incoming.issuer)}|${normKey(incoming.name)}`;
    const matchIdx = (idKey && indexById.get(idKey)) ?? indexByName.get(nameKey);
    if (matchIdx !== undefined) {
      const prev = merged[matchIdx];
      merged[matchIdx] = {
        ...prev,
        ...incoming,
        id: incoming.id || prev.id,
        verifyUrl: incoming.verifyUrl ?? prev.verifyUrl,
      };
      updated++;
    } else {
      merged.push(incoming);
      added++;
    }
  }
  return { merged, added, updated };
}

loadEnv();

async function main() {
  const args = process.argv.slice(2);
  const command = args[0];

  if (!command || command === 'help' || command === '--help' || command === '-h') {
    printHelp();
    return;
  }

  if (command === 'cv') {
    const positional = args.slice(1).filter((a) => a !== '--dry-run');
    const dryRun = args.includes('--dry-run');
    const cvFilePath = positional[0];
    if (!cvFilePath) {
      console.error('❌ Error: Please specify a path to the CV file. E.g., npm run manage cv cv.txt [--dry-run]');
      process.exit(1);
    }
    await handleCvUpdate(cvFilePath, { dryRun });
  } else if (command === 'project') {
    const subCommand = args[1];
    if (!subCommand) {
      console.error('❌ Error: Please specify a project subcommand (add, remove, list, toggle).');
      process.exit(1);
    }

    if (subCommand === 'list') {
      handleProjectList();
    } else if (subCommand === 'add') {
      await handleProjectAdd(args.slice(2));
    } else if (subCommand === 'remove') {
      const id = args[2];
      if (!id) {
        console.error('❌ Error: Please specify the project ID to remove.');
        process.exit(1);
      }
      handleProjectRemove(id);
    } else if (subCommand === 'toggle') {
      const id = args[2];
      if (!id) {
        console.error('❌ Error: Please specify the project ID to toggle visibility.');
        process.exit(1);
      }
      handleProjectToggle(id);
    } else {
      console.error(`❌ Error: Unknown project subcommand "${subCommand}".`);
      process.exit(1);
    }
  } else {
    console.error(`❌ Error: Unknown command "${command}".`);
    printHelp();
    process.exit(1);
  }
}

function printHelp() {
  console.log(`
🚀 Website Management CLI Tool

Usage:
  npm run manage <command> [arguments]

Commands:
  cv <file-path> [--dry-run]
                       Parses a CV text/markdown file via Gemini REST, merges changes into
                       public/profile-data.json preserving curated fields, validates all derived
                       outputs in memory before writing, and regenerates derived files.

  project list         Lists all registered projects from public/projects.json.

  project add          Adds a new project to public/projects.json and updates derived files.
                       Options:
                         --title "Project Name"
                         --desc "Project description"
                         --live "https://..."
                         --link-type "live|post" (optional; defaults to "live" unless LinkedIn URL)
                         --github "https://github.com/..." (optional)
                         --badge "Label" (optional)
                         --highlight (optional: highlights badge)
                         --hidden (optional: hides from front page initially)

  project remove <id>  Removes a project by ID from public/projects.json.

  project toggle <id>  Toggles the visibility (showOnSite) of a project on the website.

Notes:
  - Set API_KEY (or GEMINI_API_KEY) in .env before running "npm run manage cv".
`);
}

async function handleCvUpdate(cvFilePath, { dryRun = false } = {}) {
  const fullPath = path.resolve(cvFilePath);
  if (!fs.existsSync(fullPath)) {
    console.error(`❌ Error: File not found at "${fullPath}"`);
    process.exit(1);
  }

  const config = loadConfig();
  const model = config.cli.cvParserModel;
  const apiBase = config.cli.geminiApiBaseUrl.replace(/\/+$/, '');

  const cvText = fs.readFileSync(fullPath, 'utf-8');
  console.log(`📖 Read CV file (${cvText.length} characters)`);

  const apiKey = process.env.API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey) {
    console.error('❌ Error: Gemini API key is missing. Set API_KEY or GEMINI_API_KEY in .env.');
    process.exit(1);
  }

  console.log(`🧠 Parsing CV with Gemini API (${model})${dryRun ? ' [DRY RUN]' : ''}...`);

  const prompt = `You are a professional CV parser. Convert the raw CV text below into structured JSON matching the exact schema. Only include facts explicitly stated in the CV text.

Raw CV Text:
=========================================
${cvText}
=========================================`;

  const responseSchema = {
    type: 'OBJECT',
    properties: {
      summary: { type: 'STRING' },
      experiences: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            role: { type: 'STRING' },
            company: { type: 'STRING' },
            period: { type: 'STRING' },
            location: { type: 'STRING' },
            details: { type: 'ARRAY', items: { type: 'STRING' } },
          },
          required: ['role', 'company', 'period', 'details'],
        },
      },
      skills: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            category: { type: 'STRING' },
            skills: { type: 'ARRAY', items: { type: 'STRING' } },
          },
          required: ['category', 'skills'],
        },
      },
      certifications: {
        type: 'ARRAY',
        items: {
          type: 'OBJECT',
          properties: {
            name: { type: 'STRING' },
            issuer: { type: 'STRING' },
            issued: { type: 'STRING' },
            id: { type: 'STRING' },
            description: { type: 'STRING' },
          },
          required: ['name', 'issuer', 'issued', 'description'],
        },
      },
    },
    required: ['summary', 'experiences', 'skills', 'certifications'],
  };

  try {
    const res = await fetch(`${apiBase}/${model}:generateContent`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        generationConfig: {
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });

    if (!res.ok) {
      const errBody = await res.text();
      throw new Error(`Gemini API HTTP ${res.status}: ${errBody.slice(0, 300)}`);
    }

    const payload = await res.json();
    const rawText = payload?.candidates?.[0]?.content?.parts?.[0]?.text;
    if (!rawText) {
      throw new Error('Gemini response did not include generated JSON.');
    }

    const parsedData = JSON.parse(rawText);
    const existing = readJson(PROFILE_FILE);
    const existingProjects = readJson(PROJECTS_FILE);

    const expMerge = mergeExperiences(existing.experiences || [], parsedData.experiences || []);
    const skillMerge = mergeSkills(existing.skills || [], parsedData.skills || []);
    const certMerge = mergeCertifications(existing.certifications || [], parsedData.certifications || []);

    const updatedProfile = {
      ...existing,
      profile: {
        ...existing.profile,
        summary: parsedData.summary || existing.profile.summary,
      },
      experiences: expMerge.merged,
      skills: skillMerge.merged,
      certifications: certMerge.merged,
    };

    // Validate and generate all derived artifacts IN MEMORY first before touching disk
    buildAllDerived(updatedProfile, existingProjects, config);

    console.log(
      `📋 Merge summary: experiences(+${expMerge.added}/~${expMerge.updated}), skills(+${skillMerge.added}/~${skillMerge.updated}), certifications(+${certMerge.added}/~${certMerge.updated})`
    );

    if (dryRun) {
      console.log('ℹ️ Dry run complete — no files were modified.');
      return;
    }

    writeJsonAtomic(PROFILE_FILE, updatedProfile);
    generateDerived();
    console.log('🎉 Atomically updated public/profile-data.json and regenerated derived files!');
  } catch (error) {
    console.error('❌ Error parsing CV or updating public/profile-data.json (no files modified):', error);
    process.exit(1);
  }
}

function handleProjectList() {
  const projects = readJson(PROJECTS_FILE);
  console.log(`\n📚 Projects Registry (public/projects.json — ${projects.length} total):`);
  console.log('='.repeat(80));
  if (projects.length === 0) {
    console.log('No projects registered.');
    return;
  }

  projects.forEach((proj, idx) => {
    console.log(`${idx + 1}. [${proj.showOnSite ? 'VISIBLE ON SITE' : 'HIDDEN FROM SITE'}] ${proj.title} (ID: ${proj.id})`);
    console.log(`   Description: ${proj.description}`);
    console.log(`   Link (${proj.linkType}): ${proj.liveUrl}`);
    console.log(`   GitHub URL:  ${proj.githubUrl || 'N/A (Private)'}`);
    if (proj.badge?.label) {
      console.log(`   Badge:       ${proj.badge.label}`);
    }
    console.log('-'.repeat(80));
  });
}

async function handleProjectAdd(options) {
  let title = '';
  let description = '';
  let githubUrl = null;
  let liveUrl = '';
  let linkType = '';
  let badgeLabel = '';
  let badgeHighlight = false;
  let showOnSite = true;

  for (let i = 0; i < options.length; i++) {
    const opt = options[i];
    if (opt === '--title') {
      title = options[++i] || '';
    } else if (opt === '--desc') {
      description = options[++i] || '';
    } else if (opt === '--github') {
      const url = options[++i] || '';
      githubUrl = url === 'null' || url === '' ? null : url;
    } else if (opt === '--live') {
      liveUrl = options[++i] || '';
    } else if (opt === '--link-type') {
      linkType = options[++i] || '';
    } else if (opt === '--badge') {
      badgeLabel = options[++i] || '';
    } else if (opt === '--highlight') {
      badgeHighlight = true;
    } else if (opt === '--hidden') {
      showOnSite = false;
    }
  }

  if (!title || !description || !liveUrl) {
    console.error('❌ Error: Missing required options.');
    console.log('Required flags: --title "..." --desc "..." --live "..."');
    console.log('Optional flags: --link-type "live|post" --github "..." --badge "..." --highlight --hidden');
    process.exit(1);
  }

  const resolvedLinkType = linkType || (liveUrl.includes('linkedin.com') ? 'post' : 'live');
  if (resolvedLinkType !== 'live' && resolvedLinkType !== 'post') {
    console.error(`❌ Error: Invalid --link-type "${resolvedLinkType}". Must be "live" or "post".`);
    process.exit(1);
  }

  const id = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');
  const projects = readJson(PROJECTS_FILE);
  if (projects.some((p) => p.id === id)) {
    console.error(`❌ Error: A project with ID "${id}" already exists.`);
    process.exit(1);
  }

  const newProject = {
    id,
    title,
    description,
    githubUrl,
    liveUrl,
    linkType: resolvedLinkType,
    ...(badgeLabel ? { badge: { label: badgeLabel, highlight: badgeHighlight } } : {}),
    showOnSite,
  };

  const nextProjects = [...projects, newProject];
  const config = loadConfig();
  const profile = readJson(PROFILE_FILE);
  buildAllDerived(profile, nextProjects, config);

  writeJsonAtomic(PROJECTS_FILE, nextProjects);
  generateDerived();
  console.log(`🎉 Successfully added project: "${title}" (ID: ${id})`);
}

function handleProjectRemove(id) {
  const projects = readJson(PROJECTS_FILE);
  const index = projects.findIndex((p) => p.id === id);

  if (index === -1) {
    console.error(`❌ Error: Project with ID "${id}" not found.`);
    process.exit(1);
  }

  const nextProjects = projects.slice();
  const removed = nextProjects.splice(index, 1);
  const config = loadConfig();
  const profile = readJson(PROFILE_FILE);
  buildAllDerived(profile, nextProjects, config);

  writeJsonAtomic(PROJECTS_FILE, nextProjects);
  generateDerived();
  console.log(`🎉 Successfully removed project: "${removed[0].title}" (ID: ${id})`);
}

function handleProjectToggle(id) {
  const projects = readJson(PROJECTS_FILE);
  const index = projects.findIndex((p) => p.id === id);

  if (index === -1) {
    console.error(`❌ Error: Project with ID "${id}" not found.`);
    process.exit(1);
  }

  const nextProjects = projects.map((p, idx) =>
    idx === index ? { ...p, showOnSite: !p.showOnSite } : p
  );
  const config = loadConfig();
  const profile = readJson(PROFILE_FILE);
  buildAllDerived(profile, nextProjects, config);

  writeJsonAtomic(PROJECTS_FILE, nextProjects);
  generateDerived();
  console.log(`🎉 Project "${nextProjects[index].title}" visibility toggled to: ${nextProjects[index].showOnSite ? 'VISIBLE' : 'HIDDEN'}`);
}

main();
