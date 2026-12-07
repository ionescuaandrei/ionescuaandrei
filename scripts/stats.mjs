// Builds dist/stats.svg and dist/activity.svg for the profile README.
//
// Runs in .github/workflows/profile.yml with the repository's own
// GITHUB_TOKEN, so the cards never depend on a third-party stats service
// staying online. Usage:  GITHUB_TOKEN=... node scripts/stats.mjs <login>

import { mkdirSync, writeFileSync } from "node:fs";

const login = process.argv[2] || process.env.GITHUB_REPOSITORY_OWNER;
const token = process.env.GITHUB_TOKEN;
if (!login || !token) {
  console.error("usage: GITHUB_TOKEN=... node scripts/stats.mjs <login>");
  process.exit(1);
}

const query = `query($login: String!) {
  user(login: $login) {
    followers { totalCount }
    repositories(ownerAffiliations: OWNER, isFork: false, first: 100, privacy: PUBLIC) {
      totalCount
      nodes {
        stargazerCount
        languages(first: 10, orderBy: { field: SIZE, direction: DESC }) {
          edges { size node { name color } }
        }
      }
    }
    contributionsCollection {
      totalCommitContributions
      totalPullRequestContributions
      totalPullRequestReviewContributions
      restrictedContributionsCount
      contributionCalendar {
        totalContributions
        weeks { contributionDays { date contributionCount } }
      }
    }
  }
}`;

const res = await fetch("https://api.github.com/graphql", {
  method: "POST",
  headers: { Authorization: `bearer ${token}`, "Content-Type": "application/json", "User-Agent": "profile-stats" },
  body: JSON.stringify({ query, variables: { login } }),
});
const json = await res.json();
if (!res.ok || json.errors) {
  console.error(JSON.stringify(json.errors ?? json, null, 2));
  process.exit(1);
}

const u = json.data.user;
const cc = u.contributionsCollection;
const days = cc.contributionCalendar.weeks.flatMap((w) => w.contributionDays);
const stars = u.repositories.nodes.reduce((n, r) => n + r.stargazerCount, 0);

// Language share across public repos, by bytes.
const langs = new Map();
for (const r of u.repositories.nodes)
  for (const e of r.languages.edges) {
    const l = langs.get(e.node.name) ?? { size: 0, color: e.node.color || "#8e8e93" };
    l.size += e.size;
    langs.set(e.node.name, l);
  }
const total = [...langs.values()].reduce((n, l) => n + l.size, 0) || 1;
const top = [...langs.entries()].sort((a, b) => b[1].size - a[1].size).slice(0, 6);

// Longest and current streaks from the calendar.
let longest = 0, run = 0;
for (const d of days) { run = d.contributionCount ? run + 1 : 0; longest = Math.max(longest, run); }
let current = 0;
for (let i = days.length - 1; i >= 0; i--) {
  if (days[i].contributionCount) current++;
  else if (i === days.length - 1) continue; // today may still be empty
  else break;
}

/* ---------- shared look: matches ionescuandrei.tech ---------- */
const font = `-apple-system, BlinkMacSystemFont, 'SF Pro Display', 'Segoe UI', Helvetica, Arial, sans-serif`;
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const fmt = (n) => n.toLocaleString("en-US");
const days_ = (n) => `${n} ${n === 1 ? "day" : "days"}`;
const defs = `
  <linearGradient id="accent" x1="0" y1="0" x2="1" y2="0">
    <stop offset="0" stop-color="#64d2ff"/><stop offset="0.5" stop-color="#0a84ff"/><stop offset="1" stop-color="#bf5af2"/>
  </linearGradient>`;

/* ---------- stats.svg ---------- */
const W = 860, H = 250;
const tiles = [
  ["Contributions · last year", fmt(cc.contributionCalendar.totalContributions)],
  ["Commits · last year", fmt(cc.totalCommitContributions + cc.restrictedContributionsCount)],
  ["Pull requests", fmt(cc.totalPullRequestContributions)],
  ["Longest streak", days_(longest)],
  ["Current streak", days_(current)],
  ["Public repos · stars", `${u.repositories.totalCount} · ${stars}`],
];
let x = 0;
const bar = top.map(([name, l]) => {
  const w = Math.max(2, (l.size / total) * 340);
  const r = `<rect x="${(470 + x).toFixed(1)}" y="78" width="${w.toFixed(1)}" height="10" fill="${l.color}"/>`;
  x += w;
  return r;
}).join("");
const legend = top.map(([name, l], i) => {
  const cx = 470 + (i % 2) * 175, cy = 120 + Math.floor(i / 2) * 32;
  return `<circle cx="${cx + 5}" cy="${cy - 4}" r="5" fill="${l.color}"/>
    <text x="${cx + 18}" y="${cy}" class="lbl">${esc(name)} <tspan class="dim">${((l.size / total) * 100).toFixed(1)}%</tspan></text>`;
}).join("");

const stats = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="GitHub stats for ${esc(login)}">
  <defs>${defs}<clipPath id="barclip"><rect x="470" y="78" width="340" height="10" rx="5"/></clipPath></defs>
  <style>
    .t { font: 600 18px ${font}; fill: #f5f5f7; }
    .num { font: 700 26px ${font}; fill: #f5f5f7; }
    .lbl { font: 500 13px ${font}; fill: #f5f5f7; }
    .dim { fill: #86868b; }
    .cap { font: 500 12px ${font}; fill: #86868b; }
    /* resting state is fully visible; the animation only plays *from* hidden */
    .in { animation: in .8s ease-out both; }
    @keyframes in { from { opacity: 0; transform: translateY(6px); } }
  </style>
  <rect width="${W}" height="${H}" rx="22" fill="#0b0b0f"/>
  <rect x="0.5" y="0.5" width="${W - 1}" height="${H - 1}" rx="21.5" fill="none" stroke="#2c2c2e"/>
  <text x="32" y="48" class="t">GitHub, in numbers</text>
  <rect x="32" y="60" width="44" height="3" rx="1.5" fill="url(#accent)"/>
  ${tiles.map(([k, v], i) => {
    const tx = 32 + (i % 2) * 200, ty = 108 + Math.floor(i / 2) * 50;
    return `<g class="in" style="animation-delay:${i * 90}ms"><text x="${tx}" y="${ty}" class="num">${esc(v)}</text><text x="${tx}" y="${ty + 18}" class="cap">${esc(k)}</text></g>`;
  }).join("")}
  <text x="470" y="48" class="t">Top languages</text>
  <g clip-path="url(#barclip)">${bar}</g>
  ${legend}
</svg>`;

/* ---------- activity.svg: last 90 days ---------- */
const recent = days.slice(-90);
const AW = 1200, AH = 260, pl = 48, pr = 24, pt = 56, pb = 36;
const max = Math.max(4, ...recent.map((d) => d.contributionCount));
const px = (i) => pl + (i / (recent.length - 1)) * (AW - pl - pr);
const py = (v) => pt + (1 - v / max) * (AH - pt - pb);
// Catmull-Rom → Bézier for a smooth line; control points are clamped to the
// baseline so the curve never dips below zero between spikes.
const base = py(0);
const clampY = (p) => [p[0], Math.min(base, p[1])];
const pts = recent.map((d, i) => [px(i), py(d.contributionCount)]);
let line = `M${pts[0][0].toFixed(1)},${pts[0][1].toFixed(1)}`;
for (let i = 0; i < pts.length - 1; i++) {
  const p0 = pts[i - 1] ?? pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] ?? p2;
  const c1 = clampY([p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6]);
  const c2 = clampY([p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6]);
  line += ` C${c1.map((n) => n.toFixed(1))} ${c2.map((n) => n.toFixed(1))} ${p2.map((n) => n.toFixed(1))}`;
}
const area = `${line} L${px(recent.length - 1).toFixed(1)},${AH - pb} L${pl},${AH - pb} Z`;
const grid = [0, 0.5, 1].map((f) => {
  const v = Math.round(max * f), y = py(v);
  return `<line x1="${pl}" x2="${AW - pr}" y1="${y.toFixed(1)}" y2="${y.toFixed(1)}" stroke="#2c2c2e" stroke-dasharray="3 5"/><text x="${pl - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" class="cap">${v}</text>`;
}).join("");
const month = (s) => new Date(s + "T00:00:00Z").toLocaleString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
const ticks = [0, 30, 60, recent.length - 1].map((i) => `<text x="${px(i).toFixed(1)}" y="${AH - 12}" text-anchor="middle" class="cap">${month(recent[i].date)}</text>`).join("");
const sum90 = recent.reduce((n, d) => n + d.contributionCount, 0);

const activity = `<svg xmlns="http://www.w3.org/2000/svg" width="${AW}" height="${AH}" viewBox="0 0 ${AW} ${AH}" role="img" aria-label="Contributions over the last 90 days">
  <defs>${defs}
    <linearGradient id="fill" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0a84ff" stop-opacity="0.45"/><stop offset="1" stop-color="#0a84ff" stop-opacity="0"/>
    </linearGradient>
  </defs>
  <style>
    .t { font: 600 18px ${font}; fill: #f5f5f7; }
    .cap { font: 500 12px ${font}; fill: #86868b; }
    /* resting state is fully drawn; the animation only plays *from* hidden */
    .line { stroke-dasharray: 4000; animation: draw 2.4s ease-out both; }
    .area { animation: fade 1.2s 0.8s ease-out both; }
    @keyframes draw { from { stroke-dashoffset: 4000; } }
    @keyframes fade { from { opacity: 0; } }
  </style>
  <rect width="${AW}" height="${AH}" rx="22" fill="#0b0b0f"/>
  <rect x="0.5" y="0.5" width="${AW - 1}" height="${AH - 1}" rx="21.5" fill="none" stroke="#2c2c2e"/>
  <text x="${pl}" y="34" class="t">Last 90 days</text>
  <text x="${AW - pr}" y="34" text-anchor="end" class="cap">${fmt(sum90)} contributions</text>
  ${grid}
  <path d="${area}" fill="url(#fill)" class="area"/>
  <path d="${line}" fill="none" stroke="url(#accent)" stroke-width="3" stroke-linecap="round" class="line"/>
  ${ticks}
</svg>`;

mkdirSync("dist", { recursive: true });
writeFileSync("dist/stats.svg", stats);
writeFileSync("dist/activity.svg", activity);
console.log(`stats: ${cc.contributionCalendar.totalContributions} contributions, ${u.repositories.totalCount} repos, langs: ${top.map(([n]) => n).join(", ")}`);
