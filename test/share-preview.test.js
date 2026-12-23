import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const site = 'https://vsu-lens.m1vj.com/';
const publicDir = new URL('../public/', import.meta.url);
const html = (await readFile(new URL('index.html', publicDir), 'utf8')).replace(/<!--[\s\S]*?-->/g, '');

const tags = (name) => [...html.matchAll(new RegExp(`<${name}\\b[^>]*>`, 'gi'))].map(([tag]) =>
  Object.fromEntries([...tag.matchAll(/([\w:-]+)\s*=\s*"([^"]*)"/g)].map(([, key, value]) => [key.toLowerCase(), value])));

function meta(key) {
  const found = tags('meta').filter((tag) => (tag.property ?? tag.name) === key);
  assert.equal(found.length, 1, `expected exactly one ${key}`);
  assert.ok(found[0].content?.trim(), `${key} must not be empty`);
  return found[0].content;
}

test('share preview metadata describes the canonical site', () => {
  meta('og:title');
  meta('og:description');
  assert.equal(meta('og:type'), 'website');
  const canonical = tags('link').filter((tag) => tag.rel === 'canonical');
  assert.equal(canonical.length, 1, 'expected exactly one canonical link');
  assert.equal(canonical[0].href, site);
  assert.equal(meta('og:url'), site);
});

test('share preview uses one large image on both cards', () => {
  const image = meta('og:image');
  assert.ok(image.startsWith(site), 'og:image must be an absolute URL on the canonical origin');
  assert.equal(meta('og:image:type'), 'image/png');
  assert.equal(meta('og:image:width'), '1200');
  assert.equal(meta('og:image:height'), '630');
  assert.ok(meta('og:image:alt').trim().length >= 20, 'og:image:alt must describe the image');
  assert.equal(meta('twitter:card'), 'summary_large_image');
  assert.equal(meta('twitter:image'), image);
});

test('share image is a 1200x630 PNG under 1 MB', async () => {
  const png = await readFile(new URL(`.${new URL(meta('og:image')).pathname}`, publicDir));
  assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
  assert.equal(png.toString('latin1', 12, 16), 'IHDR');
  assert.equal(png.readUInt32BE(16), 1200);
  assert.equal(png.readUInt32BE(20), 630);
  assert.ok(png.length < 1_000_000, `share image is ${png.length} bytes`);
});
