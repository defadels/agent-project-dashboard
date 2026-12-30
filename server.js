import http from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';

// Hanya membaca. Tanpa shell, jadi argumen tidak pernah ditafsirkan.
export function hermes(args) {
  return new Promise((resolve, reject) => {
    execFile('hermes', ['kanban', '--board', 'development', ...args], { timeout: 60_000, cwd: os.tmpdir(), maxBuffer: 20e6 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

const text = (file) => readFile(file, 'utf8').catch((e) => { if (e.code === 'ENOENT') return ''; throw e; });

export function parseLog(isi) {
  return isi.split(/^## /m).slice(1).map((blok) => {
    const [head, ...baris] = blok.trim().split('\n');
    const [waktu, worker, kartu] = head.split(' | ');
    const fields = {};
    for (const b of baris) {
      const m = /^- ([^:]+): (.*)$/.exec(b);
      if (m) fields[m[1]] = m[2];
    }
    return { waktu, worker, kartu, fields };
  }).reverse(); // terbaru di atas
}

async function registry(state) {
  const isi = await text(path.join(state, 'projects.json'));
  return isi ? JSON.parse(isi) : { diperbarui: null, projects: {} };
}

export async function listProjects(state) {
  const { diperbarui, projects } = await registry(state);
  const list = await Promise.all(Object.entries(projects).map(async ([name, p]) => {
    const log = parseLog(await text(path.join(state, 'log', `${name}.md`)));
    return { name, ...p, jumlah_log: log.length, log_terakhir: log[0] ?? null };
  }));
  return { diperbarui, projects: list };
}

const PAGES = {
  '/': ['index.html', 'text/html'],
  '/kanban': ['kanban.html', 'text/html'],
  '/app.js': ['app.js', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'],
};

export function createServer({ state, run = hermes }) {
  return http.createServer(async (req, res) => {
    const send = (status, body, type = 'text/plain') => {
      res.writeHead(status, {
        'content-type': `${type}; charset=utf-8`,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
        'content-security-policy': "frame-ancestors 'none'",
      });
      res.end(body);
    };
    const json = (data) => send(200, JSON.stringify(data), 'application/json');
    try {
      // Cegah situs lain membaca data lewat browser (DNS rebinding / lintas origin)
      const { port } = req.socket.address();
      const hosts = [`127.0.0.1:${port}`, `localhost:${port}`];
      const { host, origin } = req.headers;
      if (!hosts.includes(host) || (origin && !hosts.some((h) => origin === `http://${h}`))) return send(403, 'ditolak');
      if (req.method !== 'GET') return send(405, 'hanya baca');
      const url = new URL(`http://${host}${req.url}`);
      const site = req.headers['sec-fetch-site'];
      if (url.pathname.startsWith('/api/') && site && !['same-origin', 'none'].includes(site)) return send(403, 'ditolak');

      if (Object.hasOwn(PAGES, url.pathname)) {
        const [name, type] = PAGES[url.pathname];
        return send(200, await readFile(new URL(`./public/${name}`, import.meta.url)), type);
      }
      if (url.pathname === '/api/projects') return json(await listProjects(state));
      if (url.pathname === '/api/log') {
        const name = url.searchParams.get('project') ?? '';
        // Nama harus ada di registry, jadi tidak ada path bebas dari permintaan
        if (!Object.hasOwn((await registry(state)).projects, name)) return send(404, 'project tidak dikenal');
        return json(parseLog(await text(path.join(state, 'log', `${name}.md`))));
      }
      if (url.pathname === '/api/tasks') return json(JSON.parse(await run(['list', '--json'])));
      const task = /^\/api\/tasks\/(t_[0-9a-f]+)$/.exec(url.pathname);
      if (task) return json(JSON.parse(await run(['show', task[1], '--json'])));
      send(404, 'tidak ada');
    } catch (e) {
      console.error(e);
      send(500, 'kesalahan server, lihat terminal');
    }
  });
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const dev = process.env.DEV_ROOT ?? path.join(os.homedir(), 'Development');
  const port = Number(process.env.PORT ?? 4318);
  createServer({ state: path.join(dev, '.koordinator') })
    .on('error', (e) => { console.error(e.code === 'EADDRINUSE' ? `Port ${port} sudah dipakai.` : e.message); process.exit(1); })
    .listen(port, '127.0.0.1', () => console.log(`Dashboard koordinator: http://127.0.0.1:${port}`));
}
