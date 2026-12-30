import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer, parseCommits, gitLog } from '../server.js';

let root, server, port, panggilan, balasan;

// Registry buatan sendiri; tidak menyentuh ~/Development/.koordinator
before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'koor-git-'));
  const state = path.join(root, 'state');
  await mkdir(state);
  const repo = path.join(root, 'repo');
  const kosong = path.join(root, 'kosong');
  await mkdir(repo);
  await mkdir(kosong);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'Dewi | Uji', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@y.z' };
  const git = (cwd, ...args) => execFileSync('git', args, { cwd, env, stdio: 'pipe' });
  git(repo, 'init', '-q');
  await writeFile(path.join(repo, 'a.txt'), '1');
  git(repo, 'add', '.');
  git(repo, 'commit', '-q', '-m', 'feat: pertama | dengan "kutip" & <b>tag</b>');
  await writeFile(path.join(repo, 'a.txt'), '2');
  git(repo, 'commit', '-qam', 'fix: kedua');
  git(kosong, 'init', '-q');
  await writeFile(path.join(state, 'projects.json'), JSON.stringify({
    diperbarui: null,
    projects: {
      repo: { path: repo, git: true },
      kosong: { path: kosong, git: true },
      polos: { path: path.join(root, 'polos'), git: false },
      hilang: { path: path.join(root, 'tidak-ada'), git: true },
    },
  }));
  server = createServer({
    state,
    run: async () => '[]',
    git: async (dir, limit) => {
      if (balasan === undefined) return gitLog(dir, limit);
      panggilan = { dir, limit };
      return balasan;
    },
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(async () => { server.close(); await rm(root, { recursive: true, force: true }); });

const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
    let body = '';
    res.on('data', (d) => (body += d));
    res.on('end', () => resolve({ status: res.statusCode, body }));
  }).on('error', reject).end();
});

test('parseCommits memecah per RS dan NUL, judul boleh berisi spasi dan |', () => {
  const out = parseCommits('\x1eabc1234\x002026-12-30T10:00:00+07:00\x00Dewi | X\x00feat: a | b\n\x1edef5678\x002026-12-29T09:00:00+07:00\x00Budi\x00fix: c\n');
  assert.deepEqual(out, [
    { hash: 'abc1234', tanggal: '2026-12-30T10:00:00+07:00', penulis: 'Dewi | X', judul: 'feat: a | b' },
    { hash: 'def5678', tanggal: '2026-12-29T09:00:00+07:00', penulis: 'Budi', judul: 'fix: c' },
  ]);
  assert.deepEqual(parseCommits(''), []);
});

test('git asli: terbaru di atas, teks tidak diubah', async () => {
  balasan = undefined;
  const { status, body } = await get('/api/commits?project=repo');
  assert.equal(status, 200);
  const list = JSON.parse(body);
  assert.deepEqual(list.map((c) => c.judul), ['fix: kedua', 'feat: pertama | dengan "kutip" & <b>tag</b>']);
  assert.equal(list[0].penulis, 'Dewi | Uji');
  assert.match(list[0].hash, /^[0-9a-f]{7,}$/);
  assert.match(list[0].tanggal, /^\d{4}-\d\d-\d\dT/);
  assert.equal(JSON.parse((await get('/api/commits?project=repo&limit=1')).body).length, 1);
});

test('limit: bawaan tanpa batas (null), eksplisit dihormati, minimal 1, sampah jadi tanpa batas', async () => {
  balasan = '';
  const limit = async (q) => { await get(`/api/commits?project=repo${q}`); return panggilan.limit; };
  assert.equal(await limit(''), null);
  assert.equal(await limit('&limit=7'), 7);
  assert.equal(await limit('&limit=9999'), 9999);
  assert.equal(await limit('&limit=0'), 1);
  assert.equal(await limit('&limit=-5'), 1);
  assert.equal(await limit('&limit=abc'), null);
  assert.equal(await limit('&limit='), null);
});

test('repo >200 commit: jumlah sama persis dengan rev-list --count; limit eksplisit dihormati', async () => {
  const besar = path.join(root, 'besar');
  await mkdir(besar);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@y.z' };
  const git = (...args) => execFileSync('git', args, { cwd: besar, env, stdio: 'pipe' }).toString();
  git('init', '-q');
  const total = 253;
  for (let i = 1; i <= total; i++) git('commit', '-q', '--allow-empty', '-m', `chore: commit ${i}`);
  const reg = path.join(root, 'state', 'projects.json');
  const asli = await readFile(reg, 'utf8');
  const data = JSON.parse(asli);
  data.projects.besar = { path: besar, git: true };
  await writeFile(reg, JSON.stringify(data));
  try {
    balasan = undefined;
    const semua = JSON.parse((await get('/api/commits?project=besar')).body);
    assert.equal(semua.length, Number(git('rev-list', '--count', 'HEAD')));
    assert.equal(semua.length, total);
    assert.equal(new Set(semua.map((c) => c.hash)).size, total);
    assert.equal(semua[0].judul, `chore: commit ${total}`);
    assert.equal(JSON.parse((await get('/api/commits?project=besar&limit=10')).body).length, 10);
    assert.equal(JSON.parse((await get('/api/commits?project=besar&limit=250')).body).length, 250);
    assert.equal(JSON.parse((await get('/api/commits?project=besar&limit=9999')).body).length, total);
  } finally {
    await writeFile(reg, asli);
  }
});

test('path git diambil dari registry, bukan dari permintaan', async () => {
  balasan = '';
  await get('/api/commits?project=repo&path=/etc&dir=/etc');
  assert.match(panggilan.dir, /\/repo$/);
});

test('project tak dikenal atau berupa path -> 404', async () => {
  assert.equal((await get('/api/commits?project=tidak-ada')).status, 404);
  assert.equal((await get('/api/commits')).status, 404);
  assert.equal((await get('/api/commits?project=' + encodeURIComponent('../../etc'))).status, 404);
  assert.equal((await get('/api/commits?project=__proto__')).status, 404);
});

test('tanpa git, tanpa commit, atau folder hilang -> daftar kosong, bukan 500', async () => {
  balasan = undefined;
  for (const name of ['polos', 'kosong', 'hilang']) {
    const r = await get(`/api/commits?project=${name}`);
    assert.equal(r.status, 200, name);
    assert.deepEqual(JSON.parse(r.body), [], name);
  }
});

test('commits: Host/Origin asing ditolak, non-GET 405', async () => {
  assert.equal((await get('/api/commits?project=repo', { host: 'evil.test' })).status, 403);
  assert.equal((await get('/api/commits?project=repo', { origin: 'http://evil.test' })).status, 403);
  assert.equal((await get('/api/commits?project=repo', { 'sec-fetch-site': 'cross-site' })).status, 403);
  for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await get('/api/commits?project=repo', {}, m)).status, 405, m);
});
