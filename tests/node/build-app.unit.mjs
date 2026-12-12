import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { buildApp, output, scripts, styles } from '../../scripts/build-app.mjs';

test('every runtime source is bundled exactly once and the checked-in HTML is current', async () => {
  for (const [dir, names, extension] of [['scripts', scripts, 'js'], ['styles', styles, 'css']]) {
    const files = await readdir(new URL('../../src/' + dir + '/', import.meta.url));
    assert.deepEqual(names.map(name => name + '.' + extension).sort(), files.sort());
  }
  const html = await buildApp();
  assert.ok(html === await readFile(output, 'utf8'), 'Stale index.html. Run npm run build.');
  assert.ok(html === await buildApp(), 'Assembly is not deterministic.');
});

test('the standalone app and its structured data have exact inline script hashes', async () => {
  const html = await buildApp();
  const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
  assert.deepEqual(blocks.map(([, attrs]) => attrs.trim()), ['type="application/ld+json"', '']);
  const hashes = blocks.map(([, , body]) => "'sha256-" + createHash('sha256').update(body).digest('base64') + "'");
  const policy = html.match(/<meta http-equiv="Content-Security-Policy" content="([^"]+)"/)[1];
  const scriptSrc = policy.split(';').map(d => d.trim()).find(d => d.startsWith('script-src '));
  assert.deepEqual(scriptSrc.match(/'sha256-[^']+'/g), hashes);
  assert.doesNotMatch(scriptSrc, /unsafe-inline/);
  assert.doesNotMatch(html, /(?:src|href)=["'](?:\.\/)?src\//);
});
