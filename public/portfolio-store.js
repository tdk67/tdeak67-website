// Shared read-only data queries for both page-local site-actions.js and cross-origin bridge-actions.js.
// Resolves profile-data.json and projects.json relative to the site root.

const SITE_ROOT = new URL("./", import.meta.url);

async function fetchJson(relativePath) {
  const url = new URL(relativePath, SITE_ROOT).href;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch ${relativePath}: HTTP ${res.status}`);
  }
  return res.json();
}

export async function getProfileSummary() {
  const data = await fetchJson("profile-data.json");
  const p = data.profile;
  return {
    name: p.name,
    title: p.title,
    location: p.location,
    availability: p.availability,
    summary: p.summary,
    languages: p.languages,
    stats: p.stats,
    coreStack: p.coreStack,
    aiAutomation: p.aiAutomation,
    linkedinUrl: p.linkedinUrl,
    portfolioUrl: p.portfolioUrl,
    githubUrl: p.githubUrl,
    email: p.email,
  };
}

export async function listProjects(args = {}) {
  const projects = await fetchJson("projects.json");
  const visible = projects.filter((p) => p.showOnSite !== false);
  const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
  const matched = query
    ? visible.filter(
        (p) =>
          p.title.toLowerCase().includes(query) ||
          p.description.toLowerCase().includes(query) ||
          p.id.toLowerCase().includes(query)
      )
    : visible;
  return {
    count: matched.length,
    projects: matched.map((p) => ({
      id: p.id,
      title: p.title,
      description: p.description,
      githubUrl: p.githubUrl,
      liveUrl: p.liveUrl,
    })),
  };
}

export async function getExperienceAndSkills(args = {}) {
  const data = await fetchJson("profile-data.json");
  const topic = typeof args.topic === "string" ? args.topic.trim().toLowerCase() : "";
  if (!topic) {
    return {
      experiences: data.experiences,
      skills: data.skills,
      certifications: data.certifications,
      education: data.profile.education,
    };
  }
  const experiences = (data.experiences || []).filter(
    (e) =>
      e.role.toLowerCase().includes(topic) ||
      e.company.toLowerCase().includes(topic) ||
      e.details.some((d) => d.toLowerCase().includes(topic))
  );
  const skills = (data.skills || []).filter(
    (s) =>
      s.category.toLowerCase().includes(topic) ||
      s.skills.some((item) => item.toLowerCase().includes(topic))
  );
  const certifications = (data.certifications || []).filter(
    (c) =>
      c.name.toLowerCase().includes(topic) ||
      c.issuer.toLowerCase().includes(topic) ||
      c.description.toLowerCase().includes(topic)
  );
  return {
    topic,
    experiences,
    skills,
    certifications,
    education: data.profile.education,
  };
}

export async function getContactAndLinks() {
  const data = await fetchJson("profile-data.json");
  const p = data.profile;
  return {
    name: p.name,
    email: p.email,
    linkedinUrl: p.linkedinUrl,
    portfolioUrl: p.portfolioUrl,
    githubUrl: p.githubUrl,
    location: p.location,
    availability: p.availability,
  };
}
