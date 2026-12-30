import http from 'node:http';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { buatGithub, GalatGh } from './github-data.js';

// Hanya membaca. Tanpa shell, jadi argumen tidak pernah ditafsirkan.
export function hermes(args) {
  return new Promise((resolve, reject) => {
    execFile('hermes', ['kanban', '--board', 'development', ...args], { timeout: 60_000, cwd: os.tmpdir(), maxBuffer: 20e6 },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

// Hanya `git log` pada HEAD. Path dari registry, bukan dari permintaan. Pemisah: RS antar-commit, NUL antar-kolom.
// limit null = semua commit. maxBuffer 200 MB cukup untuk jutaan commit (sekitar 100 byte per commit).
export function gitLog(dir, limit = null) {
  const batas = limit == null ? [] : [`--max-count=${limit}`];
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, 'log', ...batas, '--no-color', '--format=%x1e%h%x00%aI%x00%an%x00%s'],
      { timeout: 30_000, cwd: os.tmpdir(), maxBuffer: 200e6, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
      (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

export function parseCommits(isi) {
  return isi.split('\x1e').filter(Boolean).map((rec) => {
    const [hash, tanggal, penulis, judul = ''] = rec.replace(/\n$/, '').split('\0');
    return { hash, tanggal, penulis, judul };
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
  '/github.js': ['github.js', 'text/javascript'],
  '/app.css': ['app.css', 'text/css'],
};

const GITHUB = { '/api/github': 'daftar', '/api/github/ringkasan': 'ringkasan', '/api/github/pr': 'pr', '/api/github/issue': 'issue' };

// gh dan remote bisa diganti (tes); ttl cache GitHub bawaan 60 detik
export function createServer({ state, run = hermes, git = gitLog, gh, remote, ttl, now }) {
  const github = buatGithub({ gh, remote, ttl, now });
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
      if (url.pathname === '/api/commits') {
        const name = url.searchParams.get('project') ?? '';
        const { projects } = await registry(state);
        if (!Object.hasOwn(projects, name)) return send(404, 'project tidak dikenal');
        // Tanpa limit (atau limit tak valid) = semua commit; limit eksplisit dihormati, minimal 1
        const mentah = url.searchParams.get('limit');
        const n = mentah === null || mentah === '' ? NaN : Math.trunc(Number(mentah));
        const limit = Number.isFinite(n) ? Math.max(n, 1) : null;
        if (!projects[name].git) return json([]);
        try {
          return json(parseCommits(await git(projects[name].path, limit)));
        } catch (e) {
          // Repo tanpa commit atau folder hilang: git keluar dengan kode non-nol. Git tidak terpasang tetap 500.
          if (typeof e.code === 'number') return json([]);
          throw e;
        }
      }
      if (Object.hasOwn(GITHUB, url.pathname)) {
        const jenis = GITHUB[url.pathname];
        const name = url.searchParams.get('project') ?? '';
        const { projects } = await registry(state);
        // Repo ditentukan dari remote origin folder di registry, tidak pernah dari parameter permintaan
        if (!Object.hasOwn(projects, name)) return send(404, 'project tidak dikenal');
        let nomor;
        if (jenis === 'pr' || jenis === 'issue') {
          const mentah = url.searchParams.get('number') ?? '';
          if (!/^[1-9][0-9]{0,8}$/.test(mentah)) return send(400, 'nomor harus bilangan bulat positif');
          nomor = Number(mentah);
        }
        try {
          return json(await github(jenis, projects[name], nomor, url.searchParams.get('segar') === '1'));
        } catch (e) {
          if (!(e instanceof GalatGh)) throw e;
          if (e.status === 404) return send(404, `${jenis === 'pr' ? 'PR' : 'Issue'} #${nomor} tidak ditemukan`);
          return json({ tersedia: false, kode: e.kode, alasan: e.message });
        }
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
