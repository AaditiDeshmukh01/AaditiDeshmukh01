#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const PROFILE_PATH = path.join(ROOT, 'profile.json');
const ASSETS_DIR = path.join(ROOT, 'assets');

const SANS_FONT = '-apple-system, BlinkMacSystemFont, "Segoe UI", "Helvetica Neue", Arial, sans-serif';
const MONO_FONT = 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Consolas, "Liberation Mono", monospace';

function escapeXml(value) {
  return String(value)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function escapeMd(value) {
  return String(value).replaceAll('|', '\\|');
}

function wrapText(text, maxChars) {
  const words = String(text).trim().split(/\s+/).filter(Boolean);
  const lines = [];
  let current = '';

  for (const word of words) {
    if (!current) {
      current = word;
    } else if (current.length + 1 + word.length <= maxChars) {
      current += ` ${word}`;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

function estimateMonoWidth(text, fontSize) {
  // Tuned for system monospace fonts with slight headroom so pills never clip
  return String(text).length * fontSize * 0.62;
}

function getAccent(theme, accentKey) {
  switch (accentKey) {
    case 'coral':
      return {
        stroke: theme.coral,
        bg: theme.coralBg,
        border: theme.coralBorder,
        text: theme.coralText,
      };
    case 'lime':
      return {
        stroke: theme.lime,
        bg: theme.limeBg,
        border: theme.limeBorder,
        text: theme.limeText,
      };
    case 'amberSoft':
      return {
        stroke: theme.amberSoft,
        bg: theme.amberSoftBg,
        border: theme.amberSoftBorder,
        text: theme.amberSoftText,
      };
    default:
      return {
        stroke: theme.amber,
        bg: theme.amberBg,
        border: theme.amberBorder,
        text: theme.amberText,
      };
  }
}

function computeSkillLayout(skills, startX, endX, fontSize) {
  const padX = 20;
  const items = skills.map((label) => {
    const w = Math.ceil(estimateMonoWidth(label, fontSize) + padX);
    return { label, width: w };
  });

  const totalWidth = items.reduce((sum, item) => sum + item.width, 0);
  const available = endX - startX;
  const gap = items.length > 1 ? Math.max(8, (available - totalWidth) / (items.length - 1)) : 0;

  let cursor = startX;
  return items.map((item) => {
    const x = Math.round(cursor * 10) / 10;
    const cx = Math.round((x + item.width / 2) * 10) / 10;
    cursor += item.width + gap;
    return { ...item, x, cx };
  });
}

function renderHeroSvg(profile, mode) {
  const { width, height } = profile.hero;
  const theme = profile.themes[mode];
  const uid = mode === 'dark' ? 'd' : 'l';

  const taglineLines = wrapText(profile.tagline, 36);
  const statusFontSize = 12.5;
  const statusPillWidth = Math.ceil(estimateMonoWidth(profile.status, statusFontSize) + 42);

  // Main horizontal spine ("learning") across the bottom of the hero
  const spineY = 326;
  const spineStartX = 48;
  const spineEndX = 1030;

  // Main branch label pill flush right at the end of the spine
  const mainLabel = profile.graph.mainBranch || 'learning';
  const mainPillFont = 12.5;
  const mainPillW = Math.ceil(estimateMonoWidth(mainLabel, mainPillFont) + 34);
  const mainPillX = width - 48 - mainPillW;
  const mainPillY = spineY - 14;

  // Skills as compact commit tags cleanly distributed under the learning spine,
  // stopping well left of the arrowhead and "learning" branch pill.
  const skillFontSize = 11.2;
  const skillLayout = computeSkillLayout(profile.skills, 68, 1002, skillFontSize);
  const skillTagY = 358;
  const skillTagH = 26;

  // Pick branch fork X coordinates well clear of skill ticks and the init dot
  const occupiedXs = [spineStartX, ...skillLayout.map((s) => s.cx)];
  function pickSafeForkX(preferred) {
    for (let offset = 0; offset <= 60; offset += 2) {
      for (const candidate of [preferred + offset, preferred - offset]) {
        if (candidate < 516 || candidate > 840) continue;
        const minDist = Math.min(...occupiedXs.map((tx) => Math.abs(tx - candidate)));
        if (minDist >= 18) {
          occupiedXs.push(Math.round(candidate));
          return Math.round(candidate);
        }
      }
    }
    return Math.round(preferred);
  }

  // Balance branch Y positions cleanly based on project count
  const branchSpecs = profile.projects.length === 2
    ? [
        {
          preferredForkX: 560,
          bendX: 646,
          targetY: 126,
          endX: 950,
          pillX: 968,
          commits: [686, 778, 868, 950],
          drawDelay: 0.55,
          drawDur: 1.0,
          pulseDelay: 0.2,
        },
        {
          preferredForkX: 682,
          bendX: 760,
          targetY: 222,
          endX: 950,
          pillX: 968,
          commits: [792, 872, 950],
          drawDelay: 0.85,
          drawDur: 0.95,
          pulseDelay: 1.2,
        },
      ]
    : [
        {
          preferredForkX: 540,
          bendX: 624,
          targetY: 102,
          endX: 950,
          pillX: 968,
          commits: [668, 766, 860, 950],
          drawDelay: 0.55,
          drawDur: 1.0,
          pulseDelay: 0.2,
        },
        {
          preferredForkX: 658,
          bendX: 734,
          targetY: 176,
          endX: 950,
          pillX: 968,
          commits: [766, 860, 950],
          drawDelay: 0.85,
          drawDur: 0.95,
          pulseDelay: 1.1,
        },
        {
          preferredForkX: 768,
          bendX: 832,
          targetY: 250,
          endX: 950,
          pillX: 968,
          commits: [860, 950],
          drawDelay: 1.15,
          drawDur: 0.9,
          pulseDelay: 2.0,
        },
      ];

  const projects = profile.projects.slice(0, branchSpecs.length);

  const branchesMarkup = projects
    .map((proj, idx) => {
      const spec = branchSpecs[idx];
      const accent = getAccent(theme, proj.accentKey);
      const forkX = pickSafeForkX(spec.preferredForkX);
      const c1x = forkX + (spec.bendX - forkX) * 0.52;
      const c2x = forkX + (spec.bendX - forkX) * 0.42;
      const d = `M ${forkX} ${spineY} C ${c1x} ${spineY}, ${c2x} ${spec.targetY}, ${spec.bendX} ${spec.targetY} L ${spec.endX} ${spec.targetY}`;

      const branchLabel = proj.branch || proj.name;
      const pillFont = 12;
      const pillW = Math.min(182, Math.ceil(estimateMonoWidth(branchLabel, pillFont) + 26));
      const pillH = 26;
      const pillY = spec.targetY - pillH / 2;

      const midCommitNodes = spec.commits
        .slice(0, -1)
        .map((cx, ci) => {
          const delay = (spec.drawDelay + 0.35 + ci * 0.22).toFixed(2);
          return `
        <g class="fade-in" style="animation-delay:${delay}s">
          <circle cx="${cx}" cy="${spec.targetY}" r="5" fill="${theme.nodeCore}" stroke="${accent.stroke}" stroke-width="2.4" />
        </g>`;
        })
        .join('');

      const tipX = spec.commits[spec.commits.length - 1];
      const tipDelay = (spec.drawDelay + spec.drawDur - 0.15).toFixed(2);
      const labelDelay = (spec.drawDelay + spec.drawDur - 0.1).toFixed(2);

      // Subtle factual subtitle right-aligned beneath the horizontal run of each branch
      const subtitleX = spec.endX - 18;
      const subtitleY = spec.targetY + 23;
      const subtitleSvg = proj.subtitle
        ? `<text x="${subtitleX}" y="${subtitleY}" text-anchor="end" font-family='${MONO_FONT}' font-size="11" fill="${theme.textMuted}">${escapeXml(proj.subtitle)}</text>`
        : '';

      return `
      <!-- Branch: ${escapeXml(branchLabel)} -->
      <path d="${d}" fill="none" stroke="${accent.stroke}" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" pathLength="1" class="draw-line" style="animation-delay:${spec.drawDelay.toFixed(2)}s;animation-duration:${spec.drawDur.toFixed(2)}s" />
      <g class="fade-in" style="animation-delay:${spec.drawDelay.toFixed(2)}s">
        <circle cx="${forkX}" cy="${spineY}" r="5.5" fill="${accent.stroke}" stroke="${theme.nodeCore}" stroke-width="2" />
      </g>
      ${midCommitNodes}
      <g class="fade-in" style="animation-delay:${tipDelay}s">
        <circle cx="${tipX}" cy="${spec.targetY}" r="6.5" fill="${accent.stroke}" opacity="0.28" class="pulse-ring" style="animation-delay:${spec.pulseDelay.toFixed(2)}s" />
        <circle cx="${tipX}" cy="${spec.targetY}" r="6" fill="${accent.stroke}" stroke="${theme.nodeCore}" stroke-width="2" class="pulse-dot" style="animation-delay:${spec.pulseDelay.toFixed(2)}s" />
      </g>
      <g class="fade-in" style="animation-delay:${labelDelay}s">
        <rect x="${spec.pillX}" y="${pillY}" width="${pillW}" height="${pillH}" rx="13" fill="${accent.bg}" stroke="${accent.border}" stroke-width="1.2" />
        <circle cx="${spec.pillX + 12}" cy="${spec.targetY}" r="3.2" fill="${accent.stroke}" />
        <text x="${spec.pillX + 21}" y="${spec.targetY + 4}" font-family='${MONO_FONT}' font-size="${pillFont}" font-weight="600" fill="${accent.text}">${escapeXml(branchLabel)}</text>
        ${subtitleSvg}
      </g>`;
    })
    .join('\n');

  const skillNodesMarkup = skillLayout
    .map((skill, idx) => {
      const delay = (0.18 + idx * 0.08).toFixed(2);
      const pulseDelay = (idx * 0.31).toFixed(2);
      return `
      <g class="fade-in" style="animation-delay:${delay}s">
        <line x1="${skill.cx}" y1="${spineY + 4}" x2="${skill.cx}" y2="${skillTagY}" stroke="${theme.border}" stroke-width="1.2" stroke-dasharray="2 2" />
        <circle cx="${skill.cx}" cy="${spineY}" r="3.8" fill="${theme.nodeCore}" stroke="${theme.amber}" stroke-width="2" class="pulse-dot-subtle" style="animation-delay:${pulseDelay}s" />
        <rect x="${skill.x}" y="${skillTagY}" width="${skill.width}" height="${skillTagH}" rx="7" fill="${theme.pillBg}" stroke="${theme.border}" stroke-width="1" />
        <text x="${skill.cx}" y="${skillTagY + 17}" text-anchor="middle" font-family='${MONO_FONT}' font-size="${skillFontSize}" font-weight="500" fill="${theme.textSecondary}">${escapeXml(skill.label)}</text>
      </g>`;
    })
    .join('\n');

  // Subtle decorative guide dots at the right edge of the main spine
  const spineTailX = Math.min(spineEndX, mainPillX - 10);
  const taglineMarkup = taglineLines
    .map(
      (line, idx) =>
        `<text x="48" y="${224 + idx * 24}" font-family='${SANS_FONT}' font-size="16.5" font-weight="400" fill="${theme.textSecondary}">${escapeXml(line)}</text>`
    )
    .join('\n    ');
  const locationY = 224 + taglineLines.length * 24 + 12;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title-${uid} desc-${uid}">
  <title id="title-${uid}">${escapeXml(profile.name)} — ${escapeXml(profile.role)}</title>
  <desc id="desc-${uid}">${escapeXml(profile.tagline)} ${escapeXml(profile.location)}. Git graph showing ${escapeXml(mainLabel)} branch with ${escapeXml(projects.map((p) => p.name).join(', '))} and skills: ${escapeXml(profile.skills.join(', '))}.</desc>
  <defs>
    <linearGradient id="bg-${uid}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${theme.bgStart}" />
      <stop offset="100%" stop-color="${theme.bgEnd}" />
    </linearGradient>
    <pattern id="dots-${uid}" x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.05" fill="${theme.gridDot}" opacity="0.65" />
    </pattern>
    <clipPath id="card-${uid}">
      <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="18" />
    </clipPath>
  </defs>

  <style>
    .draw-line {
      stroke-dasharray: 1;
      stroke-dashoffset: 1;
      animation-name: drawStroke-${uid};
      animation-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
      animation-fill-mode: forwards;
    }
    .fade-in {
      opacity: 0;
      animation: fadeIn-${uid} 0.45s ease-out forwards;
    }
    .pulse-ring {
      transform-box: fill-box;
      transform-origin: center;
      animation: pulseRing-${uid} 3.2s ease-out infinite;
    }
    .pulse-dot {
      transform-box: fill-box;
      transform-origin: center;
      animation: pulseDot-${uid} 3.2s ease-in-out infinite;
    }
    .pulse-dot-subtle {
      transform-box: fill-box;
      transform-origin: center;
      animation: pulseSubtle-${uid} 4.2s ease-in-out infinite;
    }
    @keyframes drawStroke-${uid} {
      to { stroke-dashoffset: 0; }
    }
    @keyframes fadeIn-${uid} {
      from { opacity: 0; }
      to { opacity: 1; }
    }
    @keyframes pulseRing-${uid} {
      0% { transform: scale(1); opacity: 0.48; }
      70% { transform: scale(2.35); opacity: 0; }
      100% { transform: scale(2.35); opacity: 0; }
    }
    @keyframes pulseDot-${uid} {
      0%, 100% { transform: scale(1); }
      50% { transform: scale(1.14); }
    }
    @keyframes pulseSubtle-${uid} {
      0%, 100% { transform: scale(1); opacity: 0.92; }
      50% { transform: scale(1.22); opacity: 1; }
    }
    @media (prefers-reduced-motion: reduce) {
      .draw-line {
        animation: none;
        stroke-dashoffset: 0;
      }
      .fade-in {
        animation: none;
        opacity: 1;
      }
      .pulse-ring, .pulse-dot, .pulse-dot-subtle {
        animation: none;
      }
    }
  </style>

  <!-- Card background and subtle drafting dot grid -->
  <g clip-path="url(#card-${uid})">
    <rect width="${width}" height="${height}" fill="url(#bg-${uid})" />
    <rect width="${width}" height="${height}" fill="url(#dots-${uid})" />

    <!-- Subtle top accent rule (amber -> coral -> lime) -->
    <rect x="0" y="0" width="460" height="3.5" fill="${theme.amber}" />
    <rect x="460" y="0" width="380" height="3.5" fill="${theme.coral}" />
    <rect x="840" y="0" width="360" height="3.5" fill="${theme.lime}" />

    <!-- Top editorial git header strip -->
    <text x="48" y="29" font-family='${MONO_FONT}' font-size="11.5" fill="${theme.textMuted}">$ ${escapeXml(profile.graph.command)}</text>
    <text x="${width - 48}" y="29" text-anchor="end" font-family='${MONO_FONT}' font-size="11.5" fill="${theme.textMuted}">~/${escapeXml(profile.username)}</text>
    <line x1="48" y1="44" x2="${width - 48}" y2="44" stroke="${theme.divider}" stroke-width="1" />

    <!-- Subtle divider between intro column and git graph lanes -->
    <line x1="504" y1="68" x2="504" y2="296" stroke="${theme.divider}" stroke-width="1" stroke-dasharray="3 5" />

    <!-- Left intro column -->
    <g>
      <rect x="48" y="72" width="${statusPillWidth}" height="30" rx="15" fill="${theme.limeBg}" stroke="${theme.limeBorder}" stroke-width="1.2" />
      <circle cx="65" cy="87" r="4.5" fill="${theme.lime}" opacity="0.32" class="pulse-ring" style="animation-delay:0.5s" />
      <circle cx="65" cy="87" r="4" fill="${theme.lime}" class="pulse-dot" style="animation-delay:0.5s" />
      <text x="79" y="91.5" font-family='${MONO_FONT}' font-size="${statusFontSize}" font-weight="600" fill="${theme.limeText}">${escapeXml(profile.status)}</text>
    </g>

    <text x="48" y="154" font-family='${SANS_FONT}' font-size="48" font-weight="800" letter-spacing="-1.2" fill="${theme.textPrimary}">${escapeXml(profile.name)}</text>
    <text x="48" y="188" font-family='${SANS_FONT}' font-size="21" font-weight="600" fill="${theme.amberText}">${escapeXml(profile.role)}</text>

    ${taglineMarkup}

    <!-- Location pin icon + city -->
    <g transform="translate(48, ${locationY - 12})">
      <path d="M7 1C4.24 1 2 3.24 2 6c0 3.75 5 8.5 5 8.5s5-4.75 5-8.5c0-2.76-2.24-5-5-5zm0 6.8a1.8 1.8 0 1 1 0-3.6 1.8 1.8 0 0 1 0 3.6z" fill="${theme.textMuted}" />
      <text x="20" y="12" font-family='${MONO_FONT}' font-size="13.5" fill="${theme.textMuted}">${escapeXml(profile.location)}</text>
    </g>

    <!-- Git graph subtle section label in right column -->
    <text x="526" y="69" font-family='${MONO_FONT}' font-size="10.5" font-weight="600" letter-spacing="0.8" fill="${theme.textMuted}">BRANCHES</text>

    <!-- Main "learning" horizontal spine across bottom -->
    <path d="M ${spineStartX} ${spineY} L ${spineTailX} ${spineY}" fill="none" stroke="${theme.amber}" stroke-width="3.6" stroke-linecap="round" pathLength="1" class="draw-line" style="animation-delay:0s;animation-duration:1.35s" />
    <!-- Spine start anchor node -->
    <circle cx="${spineStartX}" cy="${spineY}" r="5.5" fill="${theme.amber}" stroke="${theme.nodeCore}" stroke-width="2" />
    <!-- Arrowhead at spine end -->
    <g class="fade-in" style="animation-delay:1.15s">
      <path d="M ${spineTailX - 8} ${spineY - 5.5} L ${spineTailX + 1} ${spineY} L ${spineTailX - 8} ${spineY + 5.5}" fill="none" stroke="${theme.amber}" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" />
    </g>

    <!-- Project branches -->
    ${branchesMarkup}

    <!-- Main branch label pill -->
    <g class="fade-in" style="animation-delay:1.25s">
      <rect x="${mainPillX}" y="${mainPillY}" width="${mainPillW}" height="28" rx="14" fill="${theme.amberBg}" stroke="${theme.amberBorder}" stroke-width="1.3" />
      <circle cx="${mainPillX + 13}" cy="${spineY}" r="3.8" fill="${theme.amber}" />
      <text x="${mainPillX + 23}" y="${spineY + 4.5}" font-family='${MONO_FONT}' font-size="${mainPillFont}" font-weight="700" fill="${theme.amberText}">${escapeXml(mainLabel)}</text>
    </g>

    <!-- Skills as compact commit tags along the learning spine -->
    ${skillNodesMarkup}

    <!-- Subtle footer note inside graph -->
    <text x="${width - 48}" y="${height - 14}" text-anchor="end" font-family='${MONO_FONT}' font-size="10" fill="${theme.textMuted}">commit tags · ${profile.skills.length} skills</text>
    <text x="48" y="${height - 14}" font-family='${MONO_FONT}' font-size="10" fill="${theme.textMuted}">origin/${escapeXml(mainLabel)}</text>
  </g>

  <!-- Crisp outer border -->
  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="18" fill="none" stroke="${theme.border}" stroke-width="1" />
</svg>
`;
}

function renderProjectSection(project) {
  const problemText = project.problem && project.problem.trim()
    ? escapeMd(project.problem.trim())
    : '_To be added_';

  const stackText = Array.isArray(project.stack) && project.stack.length > 0
    ? project.stack.map((item) => `\`${escapeMd(item)}\``).join(' · ')
    : '_To be added_';

  const linkParts = [];
  if (project.links && project.links.live) {
    linkParts.push(`[Live Demo](${project.links.live})`);
  }
  if (project.links && project.links.repo) {
    linkParts.push(`[GitHub](${project.links.repo})`);
  }
  const linksText = linkParts.length > 0 ? linkParts.join(' · ') : '_No public links yet_';

  return [
    '<details>',
    `<summary><strong>${escapeXml(project.name)}</strong></summary>`,
    '',
    `- **Problem:** ${problemText}`,
    `- **Stack:** ${stackText}`,
    `- **Links:** ${linksText}`,
    '',
    '</details>',
  ].join('\n');
}

function renderReadme(profile) {
  const linksLine = profile.links
    .map((link) => `<a href="${escapeXml(link.url)}"><strong>${escapeXml(link.label)}</strong></a>`)
    .join(' &nbsp;&middot;&nbsp; ');

  const skillsLine = profile.skills.map((s) => `\`${s}\``).join(' · ');
  const projectBlocks = profile.projects.map(renderProjectSection).join('\n\n');

  return `<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="${profile.hero.darkPath}" />
    <source media="(prefers-color-scheme: light)" srcset="${profile.hero.lightPath}" />
    <img alt="${escapeXml(profile.hero.alt)}" src="${profile.hero.lightPath}" width="100%" />
  </picture>
</p>

<p align="center">
  ${linksLine}
</p>

---

### \`${profile.whoami.heading}\`

${profile.whoami.text}

**Skills:** ${skillsLine}

---

### ${profile.projectsHeading}

${projectBlocks}

---

<p align="center">
  <em>${escapeXml(profile.footer)}</em>
</p>
`;
}

function main() {
  const raw = fs.readFileSync(PROFILE_PATH, 'utf8');
  const profile = JSON.parse(raw);

  fs.mkdirSync(ASSETS_DIR, { recursive: true });

  const lightSvg = renderHeroSvg(profile, 'light');
  const darkSvg = renderHeroSvg(profile, 'dark');
  const readme = renderReadme(profile);

  const lightOut = path.join(ROOT, profile.hero.lightPath);
  const darkOut = path.join(ROOT, profile.hero.darkPath);
  const readmeOut = path.join(ROOT, 'README.md');

  fs.mkdirSync(path.dirname(lightOut), { recursive: true });
  fs.mkdirSync(path.dirname(darkOut), { recursive: true });

  fs.writeFileSync(lightOut, lightSvg, 'utf8');
  fs.writeFileSync(darkOut, darkSvg, 'utf8');
  fs.writeFileSync(readmeOut, readme, 'utf8');

  console.log(`Generated:\n- ${lightOut}\n- ${darkOut}\n- ${readmeOut}`);
}

main();
