import profileData from './public/profile-data.json';
import projectsData from './public/projects.json';
import { Experience, SkillCategory, Certification, Project } from './types';

export const PROFILE_DATA = profileData.profile;
export const EXPERIENCES: Experience[] = profileData.experiences;
export const SKILLS: SkillCategory[] = profileData.skills;
export const CERTIFICATIONS: Certification[] = profileData.certifications;
export const PROJECTS: Project[] = (projectsData as Project[]).filter((p) => p.showOnSite !== false);

export const FEATURED_PROJECTS_COUNT = PROJECTS.length;
export const LIVE_DEPLOYMENTS_COUNT = PROJECTS.filter((p) => p.linkType === 'live').length;
