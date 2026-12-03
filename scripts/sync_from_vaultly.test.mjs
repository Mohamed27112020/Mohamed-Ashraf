import assert from 'node:assert/strict';
import test from 'node:test';

import { render, renderCv, renderLinks, replaceBlock, safeUrl } from './sync_from_vaultly.mjs';

const OWNER = '0b6f3c1e-1111-4222-8333-444455556666';
const PAGE = `<div class="hero-cta">
      <a class="btn" href="https://github.com/me">github</a>
      <!-- vaultly:cv:start -->
      <!-- vaultly:cv:end -->
    </div>
  <div class="contact-row">
    <a class="cbtn" href="https://www.linkedin.com/in/me/">linkedin</a>
    <!-- vaultly:links:start -->
    <!-- vaultly:links:end -->
  </div>`;

test('only web links are allowed', () => {
  assert.equal(safeUrl('javascript:alert(1)'), null);
  assert.equal(safeUrl('data:text/html,x'), null);
  assert.equal(safeUrl('https://facebook.com/me'), 'https://facebook.com/me');
});

test('links are escaped, ordered, and get their brand icon', () => {
  const html = renderLinks([
    { title: 'B<script>', url: 'https://b.com/"x', site_id: null, sort_order: 2 },
    { title: 'Facebook', url: 'https://facebook.com/me', site_id: 'facebook', sort_order: 1 },
    { title: 'Bad', url: 'javascript:alert(1)', site_id: null, sort_order: 0 },
  ]);
  const lines = html.split('\n');
  assert.equal(lines.length, 2);
  assert.match(lines[0], /ti-brand-facebook/);
  assert.match(lines[1], /B&lt;script&gt;/);
  assert.match(lines[1], /href="https:\/\/b.com\/%22x"/);
  assert.doesNotMatch(html, /javascript/);
});

test('a link already on the page is not added twice', () => {
  const out = render(PAGE, {
    links: [
      { title: 'LinkedIn', url: 'https://linkedin.com/in/me', site_id: 'linkedin', sort_order: 0 },
      { title: 'GitHub', url: 'https://github.com/me/', site_id: 'github', sort_order: 1 },
      { title: 'Instagram', url: 'https://instagram.com/me', site_id: 'instagram', sort_order: 2 },
    ],
    cv: null,
    supabaseUrl: 'https://x.supabase.co',
    ownerId: OWNER,
  });
  assert.equal((out.match(/linkedin/gi) ?? []).length, 2); // the original href and text only
  assert.match(out, /instagram\.com\/me/);
  assert.equal((out.match(/github\.com\/me/g) ?? []).length, 1);
});

test('the CV button points at the public file, with its name', () => {
  const html = renderCv(
    { file_name: 'Mohamed CV.pdf', storage_path: `${OWNER}/cv.pdf` },
    'https://x.supabase.co/',
    OWNER,
  );
  assert.match(
    html,
    new RegExp(`href="https://x.supabase.co/storage/v1/object/public/public-files/${OWNER}/cv.pdf\\?download=Mohamed%20CV.pdf"`),
  );
});

test("a CV outside the owner's folder is ignored", () => {
  assert.equal(renderCv({ file_name: 'a', storage_path: 'someone-else/cv.pdf' }, 'https://x.supabase.co', OWNER), '');
  assert.equal(renderCv({ file_name: 'a', storage_path: `${OWNER}/../x` }, 'https://x.supabase.co', OWNER), '');
});

test('rendering twice gives the same page, and empty data empties the blocks', () => {
  const data = {
    links: [{ title: 'X', url: 'https://x.com/me', site_id: 'x', sort_order: 0 }],
    cv: { file_name: 'cv.pdf', storage_path: `${OWNER}/cv.pdf` },
    supabaseUrl: 'https://x.supabase.co',
    ownerId: OWNER,
  };
  const once = render(PAGE, data);
  assert.equal(render(once, data), once);
  assert.equal(render(once, { ...data, links: [], cv: null }), PAGE);
});

test('a page without markers is an error, not a silent no-op', () => {
  assert.throws(() => replaceBlock('<p></p>', 'links', ''), /markers/);
});
