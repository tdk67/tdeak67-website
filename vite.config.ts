import { defineConfig, Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import fs from 'node:fs';
import path from 'node:path';

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function safeJsonLd(obj: unknown): string {
  return JSON.stringify(obj, null, 2).replace(/</g, '\\u003c');
}

function requireField<T>(val: T | undefined | null, label: string): T {
  if (val === undefined || val === null || val === '') {
    throw new Error(`Missing required field: ${label}`);
  }
  return val;
}

function portfolioDataPlugin(): Plugin {
  return {
    name: 'portfolio-data-injection',
    transformIndexHtml(html) {
      const rootDir = import.meta.dirname;
      const config = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'config.json'), 'utf8'));
      const data = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'public/profile-data.json'), 'utf8'));
      const projects = JSON.parse(fs.readFileSync(path.resolve(rootDir, 'public/projects.json'), 'utf8'));

      const site = requireField(config?.site, 'config.json site');
      const baseUrl = requireField(site.baseUrl, 'config.json site.baseUrl').replace(/\/+$/, '');
      const serviceTypes = requireField(site.serviceTypes, 'config.json site.serviceTypes');
      const geo = requireField(site.geo, 'config.json site.geo');

      const p = requireField(data?.profile, 'profile-data.json profile');
      const addr = requireField(p.address, 'profile-data.json profile.address');
      const stats = requireField(p.stats, 'profile-data.json profile.stats');

      const name = requireField(p.name, 'profile.name');
      const title = requireField(p.title, 'profile.title');
      const summary = requireField(p.summary, 'profile.summary');
      const location = requireField(p.location, 'profile.location');
      const primaryEmployer = requireField(p.primaryEmployerLabel, 'profile.primaryEmployerLabel');
      const areaServedLabel = requireField(p.areaServedLabel, 'profile.areaServedLabel');
      const yearsEngineering = requireField(stats.yearsEngineering, 'profile.stats.yearsEngineering');
      const yearsAtEricsson = requireField(stats.yearsAtEricsson, 'profile.stats.yearsAtEricsson');

      const visibleProjects = (projects as Array<{
        id: string;
        title: string;
        description: string;
        githubUrl: string | null;
        liveUrl: string;
        linkType: 'live' | 'post';
        showOnSite?: boolean;
      }>).filter((proj) => proj.showOnSite !== false);

      const allSkills: string[] = (data.skills || []).flatMap(
        (cat: { category: string; skills: string[] }) => cat.skills || []
      );
      const keywords = [name, title, location, ...allSkills].join(', ');
      const metaDescription = `${name} is a ${title} based in ${location}, with ${yearsEngineering} years of software engineering experience (${yearsAtEricsson} years at ${primaryEmployer}).`;

      const personLd = {
        '@context': 'https://schema.org',
        '@type': 'Person',
        name,
        url: baseUrl,
        email: `mailto:${requireField(p.email, 'profile.email')}`,
        image: `${baseUrl}/og-image.jpg`,
        jobTitle: title,
        description: summary,
        address: {
          '@type': 'PostalAddress',
          addressLocality: requireField(addr.city, 'profile.address.city'),
          addressRegion: requireField(addr.region, 'profile.address.region'),
          postalCode: requireField(addr.postalCode, 'profile.address.postalCode'),
          addressCountry: requireField(addr.countryCode, 'profile.address.countryCode'),
        },
        sameAs: [p.linkedinUrl, p.portfolioUrl, p.githubUrl].filter(Boolean),
        knowsAbout: allSkills,
      };

      const serviceLd = {
        '@context': 'https://schema.org',
        '@type': 'Service',
        name: `${name} – AI & Solution Consulting`,
        description: `${title} based in ${location}.`,
        url: baseUrl,
        provider: {
          '@type': 'Person',
          name,
          url: baseUrl,
        },
        areaServed: [
          { '@type': 'State', name: requireField(addr.region, 'profile.address.region') },
          { '@type': 'Country', name: requireField(addr.country, 'profile.address.country') },
          { '@type': 'Place', name: areaServedLabel },
        ],
        serviceType: serviceTypes,
      };

      const headTags = [
        `<link rel="canonical" href="${escapeHtml(baseUrl)}/" />`,
        `<link rel="alternate" type="application/json" href="/agent-manifest.json" title="Open Agentic Web Manifest" />`,
        `<link rel="alternate" type="text/plain" href="/llms.txt" title="LLMs Profile" />`,
        `<meta name="description" content="${escapeHtml(metaDescription)}" />`,
        `<meta name="keywords" content="${escapeHtml(keywords)}" />`,
        `<meta property="og:site_name" content="${escapeHtml(name)} – Portfolio &amp; AI Engineering" />`,
        `<meta property="og:title" content="${escapeHtml(name)} | ${escapeHtml(title)}" />`,
        `<meta property="og:description" content="${escapeHtml(summary)}" />`,
        `<meta property="og:type" content="website" />`,
        `<meta property="og:url" content="${escapeHtml(baseUrl)}/" />`,
        `<meta property="og:image" content="${escapeHtml(baseUrl)}/og-image.jpg" />`,
        `<meta property="og:image:width" content="800" />`,
        `<meta property="og:image:height" content="800" />`,
        `<meta property="og:image:alt" content="${escapeHtml(name)} - ${escapeHtml(title)}" />`,
        `<meta property="og:locale" content="en_US" />`,
        `<meta property="og:locale:alternate" content="de_DE" />`,
        `<meta name="twitter:card" content="summary_large_image" />`,
        `<meta name="twitter:title" content="${escapeHtml(name)} | ${escapeHtml(title)}" />`,
        `<meta name="twitter:description" content="${escapeHtml(metaDescription)}" />`,
        `<meta name="twitter:image" content="${escapeHtml(baseUrl)}/og-image.jpg" />`,
        `<meta name="twitter:image:alt" content="${escapeHtml(name)} - ${escapeHtml(title)}" />`,
        `<meta name="geo.region" content="${escapeHtml(requireField(geo.region, 'site.geo.region'))}" />`,
        `<meta name="geo.placename" content="${escapeHtml(location)}" />`,
        `<meta name="geo.position" content="${escapeHtml(geo.latitude)};${escapeHtml(geo.longitude)}" />`,
        `<meta name="ICBM" content="${escapeHtml(geo.latitude)}, ${escapeHtml(geo.longitude)}" />`,
        `<script type="application/ld+json">\n${safeJsonLd(personLd)}\n    </script>`,
        `<script type="application/ld+json">\n${safeJsonLd(serviceLd)}\n    </script>`,
      ].join('\n    ');

      const skillsHtml = (data.skills || [])
        .map(
          (cat: { category: string; skills: string[] }) =>
            `<li><strong>${escapeHtml(cat.category)}:</strong> ${escapeHtml((cat.skills || []).join(', '))}</li>`
        )
        .join('\n        ');

      const projectsHtml = visibleProjects
        .map((proj) => {
          const linkLabel = proj.linkType === 'post' ? 'LinkedIn post' : 'Live app';
          const repoLink = proj.githubUrl
            ? ` · <a href="${escapeHtml(proj.githubUrl)}">GitHub</a>`
            : '';
          return `<li><strong>${escapeHtml(proj.title)}</strong>: ${escapeHtml(proj.description)} (<a href="${escapeHtml(proj.liveUrl)}">${linkLabel}</a>${repoLink})</li>`;
        })
        .join('\n        ');

      const expHtml = (data.experiences || [])
        .map((exp: { role: string; company: string; period: string; employmentType?: string; location?: string; details?: string[] }) => {
          const empType =
            exp.employmentType && !exp.role.toLowerCase().includes(exp.employmentType.toLowerCase())
              ? ` [${escapeHtml(exp.employmentType)}]`
              : '';
          const loc = exp.location ? ` · ${escapeHtml(exp.location)}` : '';
          const bullets = (exp.details || []).length
            ? `\n          <ul>${(exp.details || []).map((d) => `<li>${escapeHtml(d)}</li>`).join('')}</ul>`
            : '';
          return `<li><strong>${escapeHtml(exp.role)}</strong>${empType} — ${escapeHtml(exp.company)} (${escapeHtml(exp.period)})${loc}${bullets}</li>`;
        })
        .join('\n        ');

      const certsHtml = (data.certifications || [])
        .map(
          (c: { name: string; issuer: string; issued: string; id?: string }) =>
            `<li><strong>${escapeHtml(c.name)}</strong> — ${escapeHtml(c.issuer)} (${escapeHtml(c.issued)})${c.id ? ` [ID: ${escapeHtml(c.id)}]` : ''}</li>`
        )
        .join('\n        ');

      const staticMainHtml = `<main class="max-w-3xl mx-auto px-6 py-12 space-y-6 font-sans leading-relaxed">
        <h1>${escapeHtml(name)} — ${escapeHtml(title)}</h1>
        <p><strong>Location:</strong> ${escapeHtml(location)} | <strong>Availability:</strong> ${escapeHtml(p.availability)}</p>
        <p>${escapeHtml(summary)}</p>
        <h2>Featured Projects (${visibleProjects.length})</h2>
        <ul>
        ${projectsHtml}
        </ul>
        <h2>Experience</h2>
        <ul>
        ${expHtml}
        </ul>
        <h2>Core Skills</h2>
        <ul>
        ${skillsHtml}
        </ul>
        <h2>Certifications</h2>
        <ul>
        ${certsHtml}
        </ul>
        <h2>Links &amp; Open Agentic Web</h2>
        <p>
          <a href="${escapeHtml(p.linkedinUrl)}">LinkedIn</a> ·
          <a href="${escapeHtml(p.portfolioUrl)}">Portfolio</a> ·
          <a href="${escapeHtml(p.githubUrl)}">GitHub</a> ·
          <a href="mailto:${escapeHtml(p.email)}">Contact via Email (${escapeHtml(p.email)})</a>
        </p>
        <p>
          <a href="/agent-manifest.json">Agent Manifest</a> ·
          <a href="/tdeak67_portfolio.network.json">Agent Network</a> ·
          <a href="/profile-data.json">Profile JSON</a> ·
          <a href="/projects.json">Projects JSON</a> ·
          <a href="/llms.txt">llms.txt</a> ·
          <a href="/impressum.html">Impressum</a> ·
          <a href="/datenschutz.html">Datenschutz</a>
        </p>
      </main>`;

      if (!html.includes('<!-- PORTFOLIO_HEAD_INJECT -->')) {
        throw new Error('index.html is missing <!-- PORTFOLIO_HEAD_INJECT --> marker.');
      }
      if (!html.includes('<div id="root"></div>')) {
        throw new Error('index.html is missing <div id="root"></div> mount point.');
      }

      return html
        .replace('<!-- PORTFOLIO_HEAD_INJECT -->', headTags)
        .replace('<div id="root"></div>', `<div id="root">\n      ${staticMainHtml}\n    </div>`);
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig({
  plugins: [react(), portfolioDataPlugin()],
  server: {
    proxy: {
      '/api/chat': {
        target: 'http://127.0.0.1:8020',
        rewrite: (p) => p.replace(/^\/api\/chat/, '/v1/chat'),
        changeOrigin: true,
      },
    },
  },
  build: {
    chunkSizeWarningLimit: 1600,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules')) {
            if (id.includes('react-markdown') || id.includes('remark-gfm')) {
              return 'markdown';
            }
            return 'vendor';
          }
        },
      },
    },
  },
});
