import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
const root = resolve('public');
const types = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json' };
createServer(async (req, res) => {
  try {
    const pathname = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
    const file = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    if (!file.startsWith(root + sep)) throw Error();
    const body = await readFile(file);
    res.writeHead(200, { 'Content-Type': (types[extname(file)] || 'text/plain') + '; charset=utf-8' });
    res.end(body);
  } catch {
    res.writeHead(404).end();
  }
}).listen(process.env.PORT || 4173, '127.0.0.1', () => console.log('http://127.0.0.1:' + (process.env.PORT || 4173)));
