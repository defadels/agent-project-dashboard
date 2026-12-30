import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createServer } from '../server.js';
import { parseRemote, ringkasCI, urlAman, batasi, buatCache, gh as ghAsli } from '../github-data.js';

let root, server, port, panggilan, jawab, jam;

const orang = { login: 'dewi' };
const pr = (n, o = {}) => ({
  number: n, title: `PR ${n}`, state: 'OPEN', isDraft: false, author: orang, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
  mergedAt: null, closedAt: null, headRefName: 'fitur', baseRefName: 'main', labels: [{ name: 'bug' }], url: `https://github.com/acme/app/pull/${n}`,
  additions: 3, deletions: 1, changedFiles: 2, reviewDecision: '', statusCheckRollup: [], ...o,
});
const isu = (n, o = {}) => ({
  number: n, title: `Issue ${n}`, state: 'OPEN', author: orang, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-02T00:00:00Z',
  closedAt: null, labels: [], comments: [{}, {}], url: `https://github.com/acme/app/issues/${n}`, ...o,
});

// gh pengganti: mencatat argumen, jawaban bawaan bisa diganti per tes lewat `jawab`
const ghPalsu = async (args) => {
  panggilan.push(args);
  if (jawab) return jawab(args);
  const sub = args.slice(0, 2).join(' ');
  if (sub === 'pr list') return JSON.stringify([pr(7), pr(6, { state: 'MERGED', mergedAt: '2026-12-03T00:00:00Z' }), pr(5, { state: 'CLOSED', closedAt: '2026-12-03T00:00:00Z' }), pr(4, { isDraft: true })]);
  if (sub === 'issue list') return JSON.stringify([isu(3), isu(2, { state: 'CLOSED', closedAt: '2026-12-03T00:00:00Z' })]);
  if (sub === 'pr view') return JSON.stringify({
    ...pr(Number(args[2])), body: '<script>alert(1)</script> deskripsi', files: [{ path: 'a.js', additions: 2, deletions: 1 }],
    commits: [{ oid: 'abcdef1234', messageHeadline: 'feat: x', authors: [orang], committedDate: '2026-12-01T00:00:00Z' }],
    comments: [{ author: orang, createdAt: '2026-12-02T00:00:00Z', body: '<b>hai</b>', url: 'https://evil.test/x' }],
    reviews: [{ author: orang, state: 'APPROVED', submittedAt: '2026-12-02T00:00:00Z', body: 'ok' }],
    statusCheckRollup: [{ __typename: 'CheckRun', name: 'build', status: 'COMPLETED', conclusion: 'FAILURE', detailsUrl: 'https://github.com/acme/app/actions/runs/1' }],
  });
  if (sub === 'issue view') return JSON.stringify({ ...isu(Number(args[2])), body: 'isi issue', comments: [{ author: orang, createdAt: '2026-12-02T00:00:00Z', body: 'komentar', url: 'https://github.com/acme/app/issues/3#c1' }] });
  throw new Error('tak terduga');
};
const gagal = (stderr, o = {}) => async () => { throw Object.assign(new Error('gh keluar'), { stderr, code: 1, ...o }); };

before(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'koor-gh-'));
  const state = path.join(root, 'state');
  await mkdir(state);
  const env = { ...process.env, GIT_AUTHOR_NAME: 'x', GIT_AUTHOR_EMAIL: 'a@b.c', GIT_COMMITTER_NAME: 'x', GIT_COMMITTER_EMAIL: 'x@y.z' };
  const buat = async (nama, remote) => {
    const dir = path.join(root, nama);
    await mkdir(dir);
    execFileSync('git', ['init', '-q'], { cwd: dir, env });
    if (remote) execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: dir, env });
    return dir;
  };
  await writeFile(path.join(state, 'projects.json'), JSON.stringify({
    diperbarui: null,
    projects: {
      ssh: { path: await buat('ssh', 'git@github.com:acme/app.git'), git: true },
      https: { path: await buat('https', 'https://github.com/acme/web.site.git'), git: true },
      lain: { path: await buat('lain', 'https://pub-repository.sumutprov.go.id/developer/simantap.git'), git: true },
      tanparemote: { path: await buat('tanparemote'), git: true },
      polos: { path: path.join(root, 'polos'), git: false },
      hilang: { path: path.join(root, 'tidak-ada'), git: true },
    },
  }));
  server = createServer({ state, run: async () => '[]', gh: ghPalsu, now: () => jam });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  port = server.address().port;
});
after(async () => { server.close(); await rm(root, { recursive: true, force: true }); });
beforeEach(() => { panggilan = []; jawab = null; jam += 10 * 60_000; }); // lompat jauh: cache tes sebelumnya sudah kedaluwarsa
jam = 1_800_000_000_000;

const get = (url, headers = {}, method = 'GET') => new Promise((resolve, reject) => {
  http.request({ host: '127.0.0.1', port, path: url, method, headers }, (res) => {
    let body = '';
    res.on('data', (d) => (body += d));
    res.on('end', () => resolve({ status: res.statusCode, body }));
  }).on('error', reject).end();
});
const ambil = async (url) => { const r = await get(url); return { status: r.status, data: r.status === 200 ? JSON.parse(r.body) : r.body }; };

test('parseRemote: SSH, HTTPS, ssh://, dengan/tanpa .git, nama repo berisi titik', () => {
  assert.equal(parseRemote('git@github.com:acme/app.git'), 'acme/app');
  assert.equal(parseRemote('git@github.com:acme/app'), 'acme/app');
  assert.equal(parseRemote('https://github.com/acme/app.git'), 'acme/app');
  assert.equal(parseRemote('https://github.com/acme/app'), 'acme/app');
  assert.equal(parseRemote('https://github.com/acme/app/'), 'acme/app');
  assert.equal(parseRemote('ssh://git@github.com/acme/app.git'), 'acme/app');
  assert.equal(parseRemote('https://github.com/Project-Super/katalaps.sumutprov.go.id.git'), 'Project-Super/katalaps.sumutprov.go.id');
  assert.equal(parseRemote('https://user:rahasia@github.com/acme/app.git'), 'acme/app');
  assert.equal(parseRemote('https://github.com/defadels/my-cv-builder-app.git\n'), 'defadels/my-cv-builder-app');
});

test('parseRemote: bukan github.com atau bentuk aneh -> null', () => {
  for (const u of ['https://pub-repository.sumutprov.go.id/developer/simantap.git', 'https://github.com.evil.test/a/b.git', 'https://evilgithub.com/a/b',
    'git@gitlab.com:a/b.git', 'https://github.com/a', 'https://github.com/a/b/c', 'https://github.com/-a/b', 'file:///x/github.com/a/b', '', null, undefined]) {
    assert.equal(parseRemote(u), null, String(u));
  }
});

test('ringkasCI: gagal > berjalan > lulus > tidak ada', () => {
  const ok = { status: 'COMPLETED', conclusion: 'SUCCESS' };
  assert.equal(ringkasCI([]), 'tidak ada');
  assert.equal(ringkasCI(null), 'tidak ada');
  assert.equal(ringkasCI([ok, { status: 'COMPLETED', conclusion: 'SKIPPED' }, { status: 'COMPLETED', conclusion: 'NEUTRAL' }]), 'lulus');
  assert.equal(ringkasCI([ok, { status: 'IN_PROGRESS', conclusion: '' }]), 'berjalan');
  assert.equal(ringkasCI([ok, { status: 'QUEUED' }]), 'berjalan');
  assert.equal(ringkasCI([ok, { status: 'COMPLETED', conclusion: 'FAILURE' }]), 'gagal');
  assert.equal(ringkasCI([{ status: 'IN_PROGRESS' }, { status: 'COMPLETED', conclusion: 'TIMED_OUT' }]), 'gagal');
  assert.equal(ringkasCI([{ __typename: 'StatusContext', state: 'SUCCESS' }]), 'lulus');
  assert.equal(ringkasCI([{ __typename: 'StatusContext', state: 'PENDING' }]), 'berjalan');
  assert.equal(ringkasCI([{ __typename: 'StatusContext', state: 'ERROR' }]), 'gagal');
});

test('urlAman: hanya https://github.com', () => {
  assert.ok(urlAman('https://github.com/acme/app/pull/1'));
  for (const u of ['javascript:alert(1)', 'http://github.com/a', 'https://evil.test/x', 'https://github.com.evil.test/x', 'https://github.com@evil.test/x', 'https://u:p@github.com/x', 'https://github.com:8443/x', '', null, 'data:text/html,x']) {
    assert.equal(urlAman(u), null, String(u));
  }
});

test('batasi: maksimal 3 berjalan bersamaan, semuanya selesai', async () => {
  let aktif = 0, puncak = 0;
  const f = batasi(async (i) => { aktif++; puncak = Math.max(puncak, aktif); await new Promise((r) => setTimeout(r, 10)); aktif--; return i; }, 3);
  assert.deepEqual(await Promise.all(Array.from({ length: 10 }, (_, i) => f(i))), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  assert.equal(puncak, 3);
});

test('gh asli menolak subperintah selain pr/issue list/view', async () => {
  for (const a of [['pr', 'merge', '1'], ['pr', 'close', '1'], ['pr', 'comment', '1'], ['issue', 'close', '1'], ['issue', 'comment', '1'], ['api', 'x'], ['auth', 'token'], []]) {
    await assert.rejects(ghAsli(a), /tidak diizinkan/, a.join(' '));
  }
});

test('/api/github: SSH -> repo dari remote, perintah gh persis sesuai, data diringkas', async () => {
  const { status, data } = await ambil('/api/github?project=ssh');
  assert.equal(status, 200);
  assert.equal(data.tersedia, true);
  assert.equal(data.repo, 'acme/app');
  assert.equal(data.url, 'https://github.com/acme/app');
  assert.deepEqual(data.pulls.map((p) => [p.nomor, p.status, p.terbuka]), [[7, 'terbuka', true], [6, 'merged', false], [5, 'ditutup', false], [4, 'draft', true]]);
  assert.deepEqual(data.issues.map((i) => [i.nomor, i.status, i.jumlah_komentar]), [[3, 'terbuka', 2], [2, 'ditutup', 2]]);
  assert.deepEqual(data.pulls[0], {
    nomor: 7, judul: 'PR 7', status: 'terbuka', terbuka: true, penulis: 'dewi', dibuat: '2026-12-01T00:00:00Z', diperbarui: '2026-12-02T00:00:00Z',
    merged: null, ditutup: null, dari: 'fitur', ke: 'main', label: ['bug'], url: 'https://github.com/acme/app/pull/7', tambah: 3, hapus: 1, file: 2, keputusan: null, ci: 'tidak ada',
  });
  assert.equal(data.pulls_terpotong, false);
  assert.equal(data.issues_terpotong, false);
  const kolomPR = 'number,title,state,isDraft,author,createdAt,updatedAt,mergedAt,closedAt,headRefName,baseRefName,labels,url,additions,deletions,changedFiles,reviewDecision,statusCheckRollup';
  const kolomIssue = 'number,title,state,author,createdAt,updatedAt,closedAt,labels,comments,url';
  assert.deepEqual(panggilan.find((a) => a[0] === 'pr'), ['pr', 'list', '-R', 'acme/app', '--limit', '100', '--json', kolomPR, '--state', 'all']);
  assert.deepEqual(panggilan.find((a) => a[0] === 'issue'), ['issue', 'list', '-R', 'acme/app', '--limit', '100', '--json', kolomIssue, '--state', 'all']);
});

test('/api/github: HTTPS, nama repo berisi titik', async () => {
  assert.equal((await ambil('/api/github?project=https')).data.repo, 'acme/web.site');
  assert.ok(panggilan.every((a) => a[a.indexOf('-R') + 1] === 'acme/web.site'));
});

test('repo tidak pernah diambil dari parameter permintaan', async () => {
  await get('/api/github?project=ssh&repo=evil/x&R=evil/x&owner=evil');
  await get('/api/github/pr?project=ssh&number=7&repo=evil/x');
  assert.ok(panggilan.length >= 3);
  assert.ok(panggilan.every((a) => a[a.indexOf('-R') + 1] === 'acme/app'));
});

test('hanya pr list/view dan issue list/view; tidak ada merge, close, comment', async () => {
  await get('/api/github?project=ssh');
  await get('/api/github/pr?project=ssh&number=7');
  await get('/api/github/issue?project=ssh&number=3');
  const sub = new Set(panggilan.map((a) => a.slice(0, 2).join(' ')));
  assert.deepEqual([...sub].sort(), ['issue list', 'issue view', 'pr list', 'pr view']);
  assert.ok(panggilan.flat().every((x) => !/^(merge|close|comment|edit|create|review)$/.test(x)));
});

test('remote non-GitHub, tanpa remote, tanpa git, folder hilang -> tersedia:false dengan alasan, bukan 500', async () => {
  for (const [nama, kode, alasan] of [['lain', 'bukan_github', /pub-repository\.sumutprov\.go\.id/], ['tanparemote', 'tanpa_remote', /remote origin/], ['polos', 'tanpa_git', /belum memakai git/], ['hilang', 'tanpa_remote', /remote origin/]]) {
    for (const rute of ['/api/github', '/api/github/ringkasan', '/api/github/pr?number=1', '/api/github/issue?number=1']) {
      const sep = rute.includes('?') ? '&' : '?';
      const { status, data } = await ambil(`${rute}${sep}project=${nama}`);
      assert.equal(status, 200, `${nama} ${rute}`);
      assert.equal(data.tersedia, false);
      assert.equal(data.kode, kode);
      assert.match(data.alasan, alasan);
    }
  }
  assert.equal(panggilan.length, 0, 'gh tidak dipanggil');
});

test('alasan remote non-GitHub tidak membocorkan kredensial di URL', async () => {
  const reg = path.join(root, 'state', 'projects.json');
  const asli = await (await import('node:fs/promises')).readFile(reg, 'utf8');
  const dir = path.join(root, 'kred');
  await mkdir(dir);
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['remote', 'add', 'origin', 'https://pengguna:RAHASIA123@git.contoh.test/a/b.git'], { cwd: dir });
  const d = JSON.parse(asli);
  d.projects.kred = { path: dir, git: true };
  await writeFile(reg, JSON.stringify(d));
  try {
    const r = await get('/api/github?project=kred');
    assert.doesNotMatch(r.body, /RAHASIA123|pengguna/);
    assert.match(JSON.parse(r.body).alasan, /git\.contoh\.test/);
  } finally { await writeFile(reg, asli); }
});

test('project tak dikenal -> 404 di semua endpoint GitHub', async () => {
  for (const rute of ['/api/github', '/api/github/ringkasan', '/api/github/pr?number=1', '/api/github/issue?number=1', '/api/github/pr?number=abc']) {
    const sep = rute.includes('?') ? '&' : '?';
    assert.equal((await get(`${rute}${sep}project=tidak-ada`)).status, 404, rute);
    assert.equal((await get(rute)).status, 404, `${rute} tanpa project`);
    assert.equal((await get(`${rute}${sep}project=${encodeURIComponent('../../etc')}`)).status, 404);
    assert.equal((await get(`${rute}${sep}project=__proto__`)).status, 404);
  }
  assert.equal(panggilan.length, 0);
});

test('nomor tidak valid -> 400, tanpa memanggil gh', async () => {
  for (const jenis of ['pr', 'issue']) {
    for (const n of ['', 'abc', '0', '-1', '1.5', '1e3', '+5', '007', ' 5', '5 ', '99999999999', '0x10', '5;ls', '1%20--web']) {
      assert.equal((await get(`/api/github/${jenis}?project=ssh&number=${encodeURIComponent(n)}`)).status, 400, `${jenis} [${n}]`);
    }
    assert.equal((await get(`/api/github/${jenis}?project=ssh`)).status, 400);
  }
  assert.equal(panggilan.length, 0);
  assert.equal((await get('/api/github/pr?project=ssh&number=12')).status, 200);
});

test('detail PR: deskripsi, file, commit, CI, komentar, review; teks apa adanya, URL asing dibuang', async () => {
  const { data: d } = await ambil('/api/github/pr?project=ssh&number=7');
  assert.equal(d.nomor, 7);
  assert.equal(d.body, '<script>alert(1)</script> deskripsi');
  assert.deepEqual(d.files, [{ path: 'a.js', tambah: 2, hapus: 1 }]);
  assert.deepEqual(d.commit, [{ oid: 'abcdef1', judul: 'feat: x', penulis: 'dewi', tanggal: '2026-12-01T00:00:00Z' }]);
  assert.equal(d.ci, 'gagal');
  assert.deepEqual(d.cek, [{ nama: 'build', hasil: 'gagal', url: 'https://github.com/acme/app/actions/runs/1' }]);
  assert.equal(d.komentar[0].body, '<b>hai</b>');
  assert.equal(d.komentar[0].url, null);
  assert.equal(d.review[0].status, 'APPROVED');
  const a = panggilan[0];
  assert.deepEqual(a.slice(0, 5), ['pr', 'view', '7', '-R', 'acme/app']);
  assert.match(a[6], /body,files,comments,commits,reviews/);
});

test('detail issue: deskripsi dan komentar', async () => {
  const { data: d } = await ambil('/api/github/issue?project=ssh&number=3');
  assert.equal(d.body, 'isi issue');
  assert.equal(d.komentar.length, 1);
  assert.equal(d.komentar[0].url, 'https://github.com/acme/app/issues/3#c1');
  assert.deepEqual(panggilan[0].slice(0, 5), ['issue', 'view', '3', '-R', 'acme/app']);
});

test('URL dari GitHub yang bukan https://github.com dibuang (judul tetap teks)', async () => {
  jawab = (a) => JSON.stringify(a[0] === 'pr' ? [pr(1, { title: '<img src=x onerror=alert(1)>', url: 'javascript:alert(1)' })] : [isu(1, { url: 'https://evil.test/x' })]);
  const { data } = await ambil('/api/github?project=ssh');
  assert.equal(data.pulls[0].judul, '<img src=x onerror=alert(1)>');
  assert.equal(data.pulls[0].url, null);
  assert.equal(data.issues[0].url, null);
});

test('gh belum login -> pesan jelas, bukan 500', async () => {
  jawab = gagal('To get started with GitHub CLI, please run:  gh auth login');
  for (const rute of ['/api/github', '/api/github/ringkasan', '/api/github/pr?number=1', '/api/github/issue?number=1']) {
    const { status, data } = await ambil(`${rute}${rute.includes('?') ? '&' : '?'}project=ssh`);
    assert.equal(status, 200, rute);
    assert.equal(data.tersedia, false);
    assert.equal(data.kode, 'gh_belum_login');
    assert.equal(data.alasan, 'gh belum login: jalankan gh auth login');
  }
});

test('gh gagal lain: tidak terpasang, lambat, jaringan, repo tak ada, rate limit, tak dikenal', async () => {
  const cek = async (j, kode, alasan) => {
    jawab = j; jam += 10 * 60_000;
    const { status, data } = await ambil('/api/github?project=ssh');
    assert.equal(status, 200);
    assert.equal(data.kode, kode);
    assert.match(data.alasan, alasan);
  };
  await cek(gagal('', { code: 'ENOENT' }), 'gh_tidak_ada', /belum terpasang/);
  await cek(gagal('', { killed: true, code: null, signal: 'SIGTERM' }), 'gh_lambat', /terlalu lama/);
  await cek(gagal('error connecting to api.github.com'), 'gh_jaringan', /jaringan/);
  await cek(gagal('GraphQL: Could not resolve to a Repository with the name \'acme/app\'.'), 'repo_tidak_ditemukan', /Repo tidak ditemukan/);
  await cek(gagal('API rate limit exceeded'), 'gh_dibatasi', /Batas laju/);
  await cek(gagal('sesuatu yang aneh\nbaris dua'), 'gh_gagal', /^gh gagal: sesuatu yang aneh$/);
  await cek(async () => 'bukan json', 'gh_gagal', /tidak terbaca/);
});

test('PR/Issue tak ada -> 404; issue dinonaktifkan -> daftar PR tetap tampil', async () => {
  jawab = gagal('GraphQL: Could not resolve to a PullRequest with the number of 999.');
  assert.equal((await get('/api/github/pr?project=ssh&number=999')).status, 404);
  jawab = (a) => {
    if (a[0] === 'issue') throw Object.assign(new Error('x'), { stderr: "the 'acme/app' repository has disabled issues", code: 1 });
    return JSON.stringify([pr(1)]);
  };
  jam += 10 * 60_000;
  const { data } = await ambil('/api/github?project=ssh');
  assert.equal(data.tersedia, true);
  assert.equal(data.pulls.length, 1);
  assert.deepEqual(data.issues, []);
  assert.match(data.galat.issues, /dinonaktifkan/);
});

test('terpotong: 100 item -> penanda terpotong dan PR terbuka lama tetap ikut', async () => {
  const seratus = Array.from({ length: 100 }, (_, i) => pr(500 - i, { state: 'CLOSED', closedAt: '2026-12-03T00:00:00Z' }));
  jawab = (a) => {
    if (a[0] === 'issue') return JSON.stringify([isu(1)]);
    return JSON.stringify(a.includes('open') ? [pr(2)] : seratus);
  };
  const { data } = await ambil('/api/github?project=ssh');
  assert.equal(data.pulls_terpotong, true);
  assert.equal(data.issues_terpotong, false);
  assert.equal(data.pulls.length, 101); // 100 + PR #2 yang terbuka dan lebih lama
  assert.ok(data.pulls.some((p) => p.nomor === 2 && p.terbuka));
  assert.equal(data.pulls.filter((p) => p.terbuka).length, 1);
  const r = (await ambil('/api/github/ringkasan?project=ssh')).data;
  assert.equal(r.pr_terbuka, 1);
  assert.equal(r.pr_terpotong, true);
});

test('ringkasan: jumlah terbuka PR dan issue, memakai cache yang sama dengan daftar', async () => {
  const { data } = await ambil('/api/github/ringkasan?project=ssh');
  assert.equal(data.pr_terbuka, 2); // #7 terbuka + #4 draft
  assert.equal(data.issue_terbuka, 1);
  assert.equal(data.repo, 'acme/app');
  const n = panggilan.length;
  await get('/api/github?project=ssh');
  assert.equal(panggilan.length, n);
});

test('cache 60 detik: pemanggilan berulang tidak memanggil gh lagi; kedaluwarsa memuat ulang', async () => {
  await get('/api/github?project=ssh');
  assert.equal(panggilan.length, 2);
  for (let i = 0; i < 11; i++) { jam += 5_000; await get('/api/github?project=ssh'); } // polling tiap 5 detik selama 55 detik
  assert.equal(panggilan.length, 2);
  jam += 5_000;
  await get('/api/github?project=ssh');
  assert.equal(panggilan.length, 4, 'lewat 60 detik: muat ulang');

  panggilan.length = 0;
  await get('/api/github/pr?project=ssh&number=7');
  await get('/api/github/pr?project=ssh&number=7');
  assert.equal(panggilan.length, 1);
  await get('/api/github/pr?project=ssh&number=8');
  await get('/api/github/issue?project=ssh&number=7');
  assert.equal(panggilan.length, 3, 'kunci berbeda per nomor dan jenis');
});

test('Muat ulang (segar=1) melewati cache, tapi tidak kalau baru < 5 detik', async () => {
  await get('/api/github?project=ssh');
  assert.equal(panggilan.length, 2);
  jam += 1_000;
  await get('/api/github?project=ssh&segar=1');
  assert.equal(panggilan.length, 2, 'terlalu cepat: diabaikan');
  jam += 5_000;
  await get('/api/github?project=ssh&segar=1');
  assert.equal(panggilan.length, 4, 'cukup tua: gh dipanggil lagi');
});

test('permintaan serentak yang sama berbagi satu panggilan gh; kegagalan tidak di-cache', async () => {
  await Promise.all([1, 2, 3, 4].map(() => get('/api/github?project=ssh')));
  assert.equal(panggilan.length, 2);

  jam += 10 * 60_000; panggilan.length = 0;
  jawab = gagal('gh auth login');
  assert.equal((await ambil('/api/github?project=ssh')).data.tersedia, false);
  jawab = null;
  assert.equal((await ambil('/api/github?project=ssh')).data.tersedia, true, 'setelah login, langsung pulih');
});

test('buatCache: batas ukuran membuang yang tertua', async () => {
  const c = buatCache({ max: 2, now: () => 0 });
  let n = 0;
  const muat = () => Promise.resolve(++n);
  await c('a', muat); await c('b', muat); await c('c', muat);
  assert.equal(await c('c', muat), 3);
  assert.equal(await c('a', muat), 4, 'a sudah dibuang');
});

test('endpoint GitHub: Host/Origin asing 403, non-GET 405', async () => {
  for (const rute of ['/api/github?project=ssh', '/api/github/ringkasan?project=ssh', '/api/github/pr?project=ssh&number=7', '/api/github/issue?project=ssh&number=3']) {
    assert.equal((await get(rute, { host: 'evil.test' })).status, 403, rute);
    assert.equal((await get(rute, { origin: 'http://evil.test' })).status, 403, rute);
    assert.equal((await get(rute, { 'sec-fetch-site': 'cross-site' })).status, 403, rute);
    for (const m of ['POST', 'PUT', 'DELETE', 'PATCH']) assert.equal((await get(rute, {}, m)).status, 405, `${m} ${rute}`);
  }
  assert.equal(panggilan.length, 0);
});
