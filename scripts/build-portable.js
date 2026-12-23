import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

const root = join(import.meta.dirname, '..');
const destination = process.env.PORTABLE_OUTPUT || join(root, 'VSU-Laude-Lens.html');

const [html, css, engineSource, appSource] = await Promise.all([
  readFile(join(root, 'public/index.html'), 'utf8'),
  readFile(join(root, 'public/styles.css'), 'utf8'),
  readFile(join(root, 'public/grade-engine.js'), 'utf8'),
  readFile(join(root, 'public/app.js'), 'utf8'),
]);

const engine = engineSource.replaceAll(/^export /gm, '');
const app = appSource.replace(/^import .*?;\s*/m, '');
const script = `${engine}\n${app}`;
const logo = await readFile(join(root, 'public/laude-lens.svg'), 'base64');
const campus = await readFile(join(root, 'public/campus.svg'), 'base64');
const guide = await readFile(join(root, 'public/guide.js'), 'utf8');
const portable = html
  .replace('<script type="module" src="/guide.js"></script>', `<script type="module">\n${guide}\n</script>`)
  .replace('<link rel="stylesheet" href="/styles.css">', `<style>\n${css}\n</style>`)
  .replace('<script type="module" src="/app.js"></script>', `<script type="module">\n${script}\n</script>`);

await writeFile(destination, portable
  .replace(/<link rel="apple-touch-icon"[^>]*>/, '')
  .replaceAll('/laude-lens.svg', `data:image/svg+xml;base64,${logo}`)
  .replaceAll('/campus.svg', `data:image/svg+xml;base64,${campus}`), 'utf8');
process.stdout.write(`Portable build written to ${destination}\n`);
