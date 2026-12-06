import {
  getProfileSummary,
  listProjects,
  getExperienceAndSkills,
  getContactAndLinks,
} from "./portfolio-store.js";

const SECTIONS = ["about", "projects", "experience", "skills", "credentials", "assistant"];

export function registerActions(actions) {
  actions.register({
    name: "get_profile_summary",
    description:
      "Read Tamas Deak's bio, current title, availability, location, languages, core stack, and primary links (LinkedIn, Portfolio, GitHub, email). Call this before answering general questions about who Tamas is.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: getProfileSummary,
  });

  actions.register({
    name: "list_projects",
    description:
      "List Tamas Deak's featured AI and software projects with descriptions, githubUrl, and liveUrl. Pass an optional query string to filter by keyword (e.g. 'audio', 'robot', 'music', 'guardrail').",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        query: {
          type: "string",
          description: "Optional keyword to filter projects by title or description.",
        },
      },
      additionalProperties: false,
    },
    execute: listProjects,
  });

  actions.register({
    name: "get_experience_and_skills",
    description:
      "Read Tamas Deak's work experience timeline, technical skills, certifications, and education. Pass an optional topic string (e.g. 'Kotlin', 'Ericsson', 'Agentic AI') to filter matching entries.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {
        topic: {
          type: "string",
          description: "Optional keyword or technology to filter experience, skills, and certifications.",
        },
      },
      additionalProperties: false,
    },
    execute: getExperienceAndSkills,
  });

  actions.register({
    name: "get_contact_and_links",
    description:
      "Read Tamas Deak's contact details and external links: LinkedIn URL, Portfolio Hub URL, GitHub URL, and email address.",
    effect: "read",
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: getContactAndLinks,
  });

  actions.register({
    name: "navigate_to_section",
    description:
      "Scroll the page smoothly to a specific portfolio section: about, projects, experience, skills, credentials, or assistant.",
    effect: "write",
    inputSchema: {
      type: "object",
      required: ["section"],
      properties: {
        section: {
          type: "string",
          enum: SECTIONS,
          description: "Target section ID on the page.",
        },
      },
      additionalProperties: false,
    },
    execute: ({ section }) => {
      if (!SECTIONS.includes(section)) {
        return { ok: false, reason: `Unknown section '${section}'.`, field: "section" };
      }
      const el = document.getElementById(section);
      if (!el) {
        return { ok: false, reason: `Section '#${section}' is not present on this page.`, field: "section" };
      }
      el.scrollIntoView({ behavior: "smooth", block: "start" });
      return { ok: true, navigatedTo: `#${section}` };
    },
  });
}

export default { registerActions };
