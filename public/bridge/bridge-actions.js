import {
  getProfileSummary,
  listProjects,
  getExperienceAndSkills,
  getContactAndLinks,
} from "../portfolio-store.js";

const EVERY_SITE = ["*"];

export function registerActions(actions) {
  actions.register({
    name: "get_profile_summary",
    description:
      "Read Tamas Deak's public bio, current title, availability, location, languages, core stack, and primary links (LinkedIn, Portfolio, GitHub, email).",
    effect: "read",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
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
      "List Tamas Deak's featured AI and software projects with descriptions, githubUrl, and liveUrl.",
    effect: "read",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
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
      "Read Tamas Deak's public work experience timeline, technical skills, certifications, and education.",
    effect: "read",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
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
      "Read Tamas Deak's public contact details and external links: LinkedIn URL, Portfolio Hub URL, GitHub URL, and email address.",
    effect: "read",
    availability: "bridge",
    callerOrigins: EVERY_SITE,
    inputSchema: {
      type: "object",
      properties: {},
      additionalProperties: false,
    },
    execute: getContactAndLinks,
  });
}

export default { registerActions };
