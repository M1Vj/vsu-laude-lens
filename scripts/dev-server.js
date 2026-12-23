import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import sampleSemesters from './sample-semesters.cjs';
import gradesHandler from '../api/grades.js';

const port = Number(process.env.PORT) || 3000;
const publicRoot = join(import.meta.dirname, '..', 'public');
const types = { '.svg': 'image/svg+xml', '.png': 'image/png', '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8' };

function responseAdapter(res) {
  res.status = (code) => { res.statusCode = code; return res; };
  res.json = (body) => {
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.end(JSON.stringify(body));
    return res;
  };
  return res;
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 4_096) throw Object.assign(new Error('Request too large'), { status: 413 });
    chunks.push(chunk);
  }
  return chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
}

const server = createServer({ maxHeaderSize: 8_192, requestTimeout: 20_000 }, async (req, res) => {
  try {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    if (url.pathname === '/api/grades') {
      try {
        req.body = await readBody(req);
      } catch (error) {
        responseAdapter(res);
        res.setHeader('Cache-Control', 'no-store');
        return res.status(error?.status === 413 ? 413 : 400).json({ error: error?.status === 413 ? 'Request is too large.' : 'Invalid JSON.' });
      }
      await gradesHandler(req, responseAdapter(res));
      return;
    }
    const preview = url.pathname === '/sample';
    const requested = url.pathname === '/' || preview ? 'index.html' : url.pathname.slice(1);
    const safePath = normalize(requested).replace(/^(\.\.(\/|\\|$))+/, '');
    const filePath = join(publicRoot, safePath);
    let body = await readFile(filePath);
    if (preview) {
      // Only the loopback preview includes synthetic records. No login or saved grades needed.
      const sample = JSON.stringify(sampleSemesters).replaceAll('&', '&amp;').replaceAll('<', '&lt;');
      body = body.toString().replace('<body>', () => `<body><template id="sample-record">${sample}</template>`);
    }
    res.statusCode = 200;
    res.setHeader('Content-Type', types[extname(filePath)] || 'application/octet-stream');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Content-Security-Policy', "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src 'self' data:; base-uri 'none'; form-action 'self'; frame-ancestors 'none'; object-src 'none'");
    res.end(body);
  } catch {
    res.statusCode = 404;
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.end('Not found');
  }
});

server.headersTimeout = 10_000;
server.keepAliveTimeout = 5_000;
server.on('clientError', (_error, socket) => {
  if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n');
});

server.listen(port, '127.0.0.1', () => {
  process.stdout.write(`VSU Laude Lens running at http://127.0.0.1:${port}\n`);
});
