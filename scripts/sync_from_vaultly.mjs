// Pulls the links marked "show on portfolio" and the published CV from
// Vaultly (Supabase, read-only with the publishable key) and writes them into
// index.html between the vaultly markers. Node 20+, no dependencies.
//
//   SUPABASE_URL=... SUPABASE_PUBLISHABLE_KEY=... VAULTLY_OWNER_ID=... \
//     node scripts/sync_from_vaultly.mjs [index.html]
//
// Exits 0 whether or not anything changed; prints "changed" or "unchanged".

import { readFile, writeFile } from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

const ICONS = {
  facebook: 'ti-brand-facebook',
  instagram: 'ti-brand-instagram',
  whatsapp: 'ti-brand-whatsapp',
  google: 'ti-brand-google',
  x: 'ti-brand-x',
  tiktok: 'ti-brand-tiktok',
  snapchat: 'ti-brand-snapchat',
  telegram: 'ti-brand-telegram',
  linkedin: 'ti-brand-linkedin',
  github: 'ti-brand-github',
  youtube: 'ti-brand-youtube',
  microsoft: 'ti-brand-windows',
  apple: 'ti-brand-apple',
  amazon: 'ti-brand-amazon',
  paypal: 'ti-brand-paypal',
  discord: 'ti-brand-discord',
  spotify: 'ti-brand-spotify',
  netflix: 'ti-brand-netflix',
};

export function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/** The link if it is an http(s) web address, else null. */
export function safeUrl(url) {
  try {
    const u = new URL(String(url));
    return u.protocol === 'https:' || u.protocol === 'http:' ? u.href : null;
  } catch {
    return null;
  }
}

/** Comparable form of a link: no scheme, "www.", query, hash or trailing "/". */
export function linkKey(url) {
  try {
    const u = new URL(url);
    const host = u.hostname.toLowerCase().replace(/^www\./, '');
    return host + u.pathname.replace(/\/+$/, '').toLowerCase();
  } catch {
    return String(url);
  }
}

/** The links block; links already on the page (outside the markers) are skipped. */
export function renderLinks(links, existingUrls = []) {
  const seen = new Set(existingUrls.map(linkKey));
  const lines = [];
  for (const link of [...links].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0))) {
    const url = safeUrl(link.url);
    if (!url || seen.has(linkKey(url))) continue;
    seen.add(linkKey(url));
    const icon = ICONS[link.site_id] ?? 'ti-link';
    lines.push(
      `    <a class="cbtn" href="${escapeHtml(url)}" target="_blank" rel="noopener noreferrer">` +
        `<i class="ti ${icon}" style="font-size:16px;"></i>${escapeHtml(link.title)}</a>`,
    );
  }
  return lines.join('\n');
}

/** The "download CV" button, or nothing when no CV is published. */
export function renderCv(cv, supabaseUrl, ownerId) {
  if (!cv) return '';
  const path = String(cv.storage_path);
  // Only the owner's own folder, plain names: nothing to escape out of.
  if (!path.startsWith(`${ownerId}/`) || !/^[0-9a-f-]+\/cv(\.[a-z0-9]{1,8})?$/.test(path)) return '';
  const base = safeUrl(supabaseUrl);
  if (!base) return '';
  const href =
    `${base.replace(/\/+$/, '')}/storage/v1/object/public/public-files/${path}` +
    `?download=${encodeURIComponent(cv.file_name)}`;
  return (
    `      <a class="btn" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">` +
    `<i class="ti ti-download" style="font-size:14px;"></i> download cv</a>`
  );
}

/** Replaces what sits between `<!-- vaultly:NAME:start -->` and its end marker. */
export function replaceBlock(html, name, content) {
  const start = `<!-- vaultly:${name}:start -->`;
  const end = `<!-- vaultly:${name}:end -->`;
  const i = html.indexOf(start);
  const j = html.indexOf(end);
  if (i < 0 || j < i) throw new Error(`index.html has no vaultly:${name} markers`);
  const indent = html.slice(html.lastIndexOf('\n', j) + 1, j);
  const body = content ? `\n${content}\n${indent}` : `\n${indent}`;
  return html.slice(0, i + start.length) + body + html.slice(j);
}

/** Every href on the page outside the vaultly blocks. */
export function hrefsOutsideBlocks(html) {
  const outside = html.replace(/<!-- vaultly:(\w+):start -->[\s\S]*?<!-- vaultly:\1:end -->/g, '');
  return [...outside.matchAll(/href="([^"]+)"/g)].map((m) => m[1]);
}

export function render(html, { links, cv, supabaseUrl, ownerId }) {
  const withLinks = replaceBlock(html, 'links', renderLinks(links, hrefsOutsideBlocks(html)));
  return replaceBlock(withLinks, 'cv', renderCv(cv, supabaseUrl, ownerId));
}

async function fetchJson(base, key, path) {
  const res = await fetch(`${base.replace(/\/+$/, '')}/rest/v1/${path}`, {
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`${path.split('?')[0]}: HTTP ${res.status}`);
  return res.json();
}

async function main() {
  const { SUPABASE_URL: url, SUPABASE_PUBLISHABLE_KEY: key, VAULTLY_OWNER_ID: owner } = process.env;
  if (!url || !key || !owner) throw new Error('Set SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY and VAULTLY_OWNER_ID');
  if (!/^[0-9a-f-]{36}$/.test(owner)) throw new Error('VAULTLY_OWNER_ID must be a user id (uuid)');
  if (key.startsWith('sb_secret_')) throw new Error('Use the publishable key, never the secret key');

  const file = process.argv[2] ?? 'index.html';
  const owned = `owner_id=eq.${owner}`;
  const [links, cvs] = await Promise.all([
    fetchJson(url, key, `links?select=title,url,site_id,sort_order&is_public=eq.true&${owned}&order=sort_order`),
    fetchJson(url, key, `published_cv?select=file_name,storage_path&${owned}`),
  ]);
  const html = await readFile(file, 'utf8');
  const next = render(html, { links, cv: cvs[0] ?? null, supabaseUrl: url, ownerId: owner });
  if (next === html) {
    console.log('unchanged');
  } else {
    await writeFile(file, next);
    console.log('changed');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e.message);
    process.exit(1);
  });
}
