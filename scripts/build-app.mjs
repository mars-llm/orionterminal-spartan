import { createHash } from 'node:crypto';
import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const sources = new URL('../src/', import.meta.url);
export const output = new URL('../index.html', import.meta.url);

// Keep cascade and classic-script initialization order explicit. No runtime imports.
export const styles = ['base', 'charts', 'settings-and-sharing', 'mobile'];
export const scripts = [
  'network-and-config', 'preferences', 'market-cache', 'candle-rows', 'transport',
  'chart-data', 'appearance', 'screener', 'ui-helpers', 'rankings', 'results',
  'scan-controls', 'share-codec', 'sharing', 'settings-dialog', 'chart-preview', 'startup',
];

function slot(template, marker, value) {
  const parts = template.split(marker);
  if (parts.length !== 2) throw new Error('Expected exactly one template slot: ' + marker);
  return parts[0] + value + parts[1];
}

async function bundle(names, directory, extension) {
  const contents = await Promise.all(names.map(async name => {
    const path = directory + '/' + name + '.' + extension;
    const text = await readFile(new URL(path, sources), 'utf8');
    const closingTag = extension === 'js' ? /<\/script\b/i : /<\/style\b/i;
    if (closingTag.test(text)) throw new Error('Unescaped HTML closing tag in ' + path);
    return text;
  }));
  return contents.join('\n');
}

export async function buildApp() {
  const [template, css, js] = await Promise.all([
    readFile(new URL('template.html', sources), 'utf8'),
    bundle(styles, 'styles', 'css'),
    bundle(scripts, 'scripts', 'js'),
  ]);
  let html = slot(template, '/* @app-styles */\n', css);
  html = slot(html, '/* @app-scripts */\n', js);
  const hashes = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
    .filter(([, attrs]) => !/\bsrc\s*=/i.test(attrs))
    .map(([, , body]) => "'sha256-" + createHash('sha256').update(body).digest('base64') + "'");
  return slot(html, '@app-script-hashes', hashes.join(' '));
}

export async function writeApp() {
  await writeFile(output, await buildApp());
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  if (!args.length) await writeApp();
  else if (args.length === 1 && args[0] === '--check') {
    if (await readFile(output, 'utf8') !== await buildApp()) {
      throw new Error('index.html is out of date. Run npm run build.');
    }
  } else throw new Error('Usage: node scripts/build-app.mjs [--check]');
}
