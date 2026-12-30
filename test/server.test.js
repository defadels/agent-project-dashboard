import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm, readFile, readdir } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { Script } from 'node:vm';
import { execFileSync } from 'node:child_process';
import { createServer, parseLog } from '../server.js';

const STATE_SCRIPTS = path.join(process.env.HOME, 'Development/.koordinator');
let dev, server, port;

before(async () => {
  dev = await mkdtemp(path.join(tmpdir(), 'koor-'));
  await mkdir(path.join(dev, 'toko'));
  await writeFile(path.join(dev, 'toko/artisan'), '');
  await mkdir(path.join(dev, 'data_backup_db'));
  const env = { ...process.env, DEV_ROOT: dev };
  execFileSync('python3', [path.join(STATE_SCRIPTS, 'scan.py')], { env });
  execFileSync('python3', [path.join(STATE_SCRIPTS, 'catat.py'), 'toko', '--worker', 'dev-laravel', '--status', 'selesai', '--ringkas', 'uji | coba\nbaris dua'], { env });
  server = createServer({ state: path.join(dev, '.koordinator'), run: async () => '[]' });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(async () => { server.close(); await rm(dev, { recursive: true, force: true }); });

const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
    let body = '';
    res.on('data', (d) => (body += d));
    res.on('end', () => resolve({ status: res.statusCode, body }));
  }).on('error', reject).end();
});

test('registry mengenali Laravel dan melewati folder backup, log ikut terbaca', async () => {
  const { projects } = JSON.parse((await get('/api/projects')).body);
  assert.deepEqual(projects.map((p) => p.name), ['toko']);
  assert.equal(projects[0].worker, 'dev-laravel');
  assert.equal(projects[0].log_terakhir.fields.Dikerjakan, 'uji | coba baris dua');
});

test('project baru dilaporkan sekali saja', async () => {
  await mkdir(path.join(dev, 'baru'));
  await writeFile(path.join(dev, 'baru/package.json'), '{}');
  const scan = () => execFileSync('python3', [path.join(STATE_SCRIPTS, 'scan.py'), '--notify'], { env: { ...process.env, DEV_ROOT: dev } }).toString();
  assert.match(scan(), /baru \(node\), worker: dev-web/);
  assert.equal(scan(), '');
});

test('catat.py menolak project di luar registry', () => {
  assert.throws(() => execFileSync('python3', [path.join(STATE_SCRIPTS, 'catat.py'), '../x', '--worker', 'a', '--status', 'selesai', '--ringkas', 'b'], { env: { ...process.env, DEV_ROOT: dev }, stdio: 'pipe' }));
});

test('log hanya untuk nama di registry', async () => {
  assert.equal((await get('/api/log?project=toko')).status, 200);
  assert.equal((await get('/api/log?project=' + encodeURIComponent('../../x'))).status, 404);
});

test('menolak host asing, origin asing, dan metode tulis', async () => {
  assert.equal((await get('/api/projects', { host: 'evil.test' })).status, 403);
  assert.equal((await get('/api/projects', { origin: 'http://evil.test' })).status, 403);
  assert.equal((await get('/api/projects', {}, 'POST')).status, 405);
});

test('log terbaru di atas', () => {
  assert.equal(parseLog('## 1 | a | k\n- Status: x\n\n## 2 | b | k\n- Status: y\n')[0].worker, 'b');
});

test('skrip halaman tidak salah sintaks', async () => {
  const pub = new URL('../public/', import.meta.url);
  for (const name of await readdir(pub)) {
    const isi = await readFile(new URL(name, pub), 'utf8');
    if (name.endsWith('.js')) new Script(isi);
    for (const [, code] of isi.matchAll(/<script>\n([\s\S]*?)<\/script>/g)) new Script(code);
  }
});
