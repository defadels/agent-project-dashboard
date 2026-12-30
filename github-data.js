import { execFile } from 'node:child_process';
import os from 'node:os';

// Hanya membaca. gh dipanggil lewat execFile (tanpa shell), cwd tmp, dengan timeout dan maxBuffer.
// Token tidak pernah dibaca atau dicetak di sini: gh mengambilnya sendiri dari keyring.
const BOLEH = new Set(['pr list', 'pr view', 'issue list', 'issue view']);
const BATAS = 100;

export function gh(args) {
  if (!BOLEH.has(args.slice(0, 2).join(' '))) return Promise.reject(new Error('subperintah gh tidak diizinkan'));
  const env = {
    ...process.env,
    PATH: `${process.env.PATH ?? ''}:/opt/homebrew/bin:/usr/local/bin`,
    GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1',
  };
  return new Promise((resolve, reject) => {
    execFile('gh', args, { timeout: 30_000, cwd: os.tmpdir(), maxBuffer: 50e6, env },
      (err, stdout, stderr) => (err ? reject(Object.assign(err, { stderr: String(stderr ?? '') })) : resolve(stdout)));
  });
}

export function gitRemote(dir) {
  return new Promise((resolve, reject) => {
    execFile('git', ['-C', dir, 'remote', 'get-url', 'origin'],
      { timeout: 10_000, cwd: os.tmpdir(), env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } },
      (err, stdout) => (err ? reject(err) : resolve(stdout.trim())));
  });
}

export class GalatGh extends Error {
  constructor(kode, alasan, status = 200) { super(alasan); this.kode = kode; this.status = status; }
}

// Hanya host github.com persis; userinfo (mis. token di URL) tidak pernah dikembalikan.
const REMOTE = /^(?:https?:\/\/(?:[^@/\s]+@)?|ssh:\/\/(?:[^@/\s]+@)?|git@)github\.com[:/]([A-Za-z0-9_][A-Za-z0-9_.-]*)\/([A-Za-z0-9_][A-Za-z0-9_.-]*?)(?:\.git)?\/?$/;
export function parseRemote(url) {
  const m = REMOTE.exec(String(url ?? '').trim());
  return m ? `${m[1]}/${m[2]}` : null;
}

function hostRemote(url) {
  const s = String(url ?? '').trim();
  try { return new URL(s).hostname || null; } catch { /* mungkin bentuk scp: user@host:path */ }
  return /^(?:[^@/\s]+@)?([^:/\s]+):/.exec(s)?.[1] ?? null;
}

// https://github.com/... saja yang boleh jadi tautan
export function urlAman(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && x.hostname === 'github.com' && !x.port && !x.username && !x.password ? x.href : null;
  } catch { return null; }
}

// gagal > berjalan > lulus; tanpa pemeriksaan = tidak ada
function hasilCek(c) {
  if (c?.status === undefined && c?.state !== undefined) { // StatusContext
    if (c.state === 'SUCCESS') return 'lulus';
    return ['PENDING', 'EXPECTED'].includes(c.state) ? 'berjalan' : 'gagal';
  }
  if (c?.status !== 'COMPLETED') return 'berjalan';
  return ['SUCCESS', 'NEUTRAL', 'SKIPPED'].includes(c.conclusion) ? 'lulus' : 'gagal';
}
export function ringkasCI(rollup) {
  if (!Array.isArray(rollup) || !rollup.length) return 'tidak ada';
  const h = rollup.map(hasilCek);
  return h.includes('gagal') ? 'gagal' : h.includes('berjalan') ? 'berjalan' : 'lulus';
}

const orang = (a) => a?.login ?? a?.name ?? 'tidak diketahui';
const nama = (l) => (l ?? []).map((x) => x.name).filter(Boolean);
const potong = (s, n = 60_000) => String(s ?? '').slice(0, n);

export function statusPR(p) {
  return p.state === 'MERGED' ? 'merged' : p.state === 'CLOSED' ? 'ditutup' : p.isDraft ? 'draft' : 'terbuka';
}

export function ringkasPR(p) {
  return {
    nomor: p.number, judul: p.title, status: statusPR(p), terbuka: p.state === 'OPEN', penulis: orang(p.author),
    dibuat: p.createdAt, diperbarui: p.updatedAt, merged: p.mergedAt ?? null, ditutup: p.closedAt ?? null,
    dari: p.headRefName, ke: p.baseRefName, label: nama(p.labels), url: urlAman(p.url),
    tambah: p.additions ?? 0, hapus: p.deletions ?? 0, file: p.changedFiles ?? 0,
    keputusan: p.reviewDecision || null, ci: ringkasCI(p.statusCheckRollup),
  };
}

export function ringkasIssue(i) {
  return {
    nomor: i.number, judul: i.title, status: i.state === 'OPEN' ? 'terbuka' : 'ditutup', terbuka: i.state === 'OPEN',
    penulis: orang(i.author), dibuat: i.createdAt, diperbarui: i.updatedAt, ditutup: i.closedAt ?? null,
    label: nama(i.labels), url: urlAman(i.url), jumlah_komentar: Array.isArray(i.comments) ? i.comments.length : (i.comments?.totalCount ?? 0),
  };
}

const komentar = (c) => ({ penulis: orang(c.author), tanggal: c.createdAt, body: potong(c.body, 20_000), url: urlAman(c.url) });

// Pesan gh -> kode + kalimat jelas. Hanya baris pertama stderr (dipotong) yang dipakai.
export function galatDariGh(e) {
  const err = String(e?.stderr ?? '');
  if (e?.code === 'ENOENT') return new GalatGh('gh_tidak_ada', 'gh belum terpasang: jalankan brew install gh');
  if (e?.killed || e?.signal === 'SIGTERM') return new GalatGh('gh_lambat', 'gh terlalu lama menjawab (lebih dari 30 detik), coba Muat ulang');
  if (/gh auth login|GH_TOKEN|not logged in|authentication required|HTTP 401|Bad credentials/i.test(err)) return new GalatGh('gh_belum_login', 'gh belum login: jalankan gh auth login');
  if (/disabled issues/i.test(err)) return new GalatGh('issue_nonaktif', 'Issue dinonaktifkan di repo ini');
  if (/Could not resolve to a (PullRequest|Issue)|no pull requests? found|no issues? found/i.test(err)) return new GalatGh('tidak_ditemukan', 'Tidak ditemukan', 404);
  if (/Could not resolve to a Repository|HTTP 404|not found/i.test(err)) return new GalatGh('repo_tidak_ditemukan', 'Repo tidak ditemukan atau akun gh tidak punya akses');
  if (/rate limit|HTTP 403/i.test(err)) return new GalatGh('gh_dibatasi', 'Batas laju GitHub tercapai atau akses ditolak, coba lagi nanti');
  if (/error connecting|dial tcp|no such host|timeout|network/i.test(err)) return new GalatGh('gh_jaringan', 'Tidak bisa terhubung ke GitHub (jaringan)');
  const baris = err.split('\n').find((b) => b.trim())?.trim().slice(0, 200);
  return new GalatGh('gh_gagal', `gh gagal${baris ? `: ${baris}` : ''}`);
}

// Maksimal n pemanggilan berjalan bersamaan; slot diserahkan langsung ke antrean agar batas tidak bocor
export function batasi(fn, n = 3) {
  let aktif = 0;
  const antre = [];
  return async (...a) => {
    if (aktif >= n) await new Promise((r) => antre.push(r)); else aktif++;
    try { return await fn(...a); } finally { if (antre.length) antre.shift()(); else aktif--; }
  };
}

// Cache memori per kunci; permintaan yang sama dibagi satu panggilan. `segar` melewati cache,
// tapi tidak bila isinya baru berumur < minimalSegar (tombol Muat ulang tidak bisa dipakai menghantam GitHub).
export function buatCache({ ttl = 60_000, now = Date.now, max = 300, minimalSegar = 5_000 } = {}) {
  const peta = new Map();
  return async function ambil(kunci, muat, segar = false) {
    const e = peta.get(kunci);
    const umur = e ? now() - e.t : Infinity;
    if (e && umur < ttl && !(segar && umur >= minimalSegar)) return e.p;
    for (const [k, v] of peta) if (now() - v.t >= ttl) peta.delete(k);
    while (peta.size >= max) peta.delete(peta.keys().next().value);
    const baru = { t: now(), p: muat() };
    peta.set(kunci, baru);
    baru.p.catch(() => { if (peta.get(kunci) === baru) peta.delete(kunci); }); // kegagalan tidak di-cache
    return baru.p;
  };
}

const KOLOM_PR = 'number,title,state,isDraft,author,createdAt,updatedAt,mergedAt,closedAt,headRefName,baseRefName,labels,url,additions,deletions,changedFiles,reviewDecision,statusCheckRollup';
const KOLOM_ISSUE = 'number,title,state,author,createdAt,updatedAt,closedAt,labels,comments,url';
const KOLOM_PR_DETAIL = `${KOLOM_PR},body,files,comments,commits,reviews`;
const KOLOM_ISSUE_DETAIL = `${KOLOM_ISSUE},body`;

export function buatGithub({ gh: jalan = gh, remote = gitRemote, ttl = 60_000, now = Date.now } = {}) {
  const panggil = batasi(jalan, 3);
  const cache = buatCache({ ttl, now });

  const json = async (args) => {
    let isi;
    try { isi = await panggil(args); } catch (e) { throw galatDariGh(e); }
    try { return JSON.parse(isi); } catch { throw new GalatGh('gh_gagal', 'gh gagal: keluaran tidak terbaca'); }
  };

  // Repo SELALU dari remote origin folder di registry, tidak pernah dari permintaan
  async function repoDari(proj) {
    if (!proj.git) throw new GalatGh('tanpa_git', 'Project ini belum memakai git, jadi tidak punya repo GitHub.');
    let url;
    try { url = await remote(proj.path); } catch (e) {
      if (typeof e.code === 'number' || e.code === 'ENOENT') throw new GalatGh('tanpa_remote', 'Project ini tidak punya remote origin (atau folder tidak terbaca), jadi tidak terhubung ke GitHub.');
      throw e;
    }
    const repo = parseRemote(url);
    if (repo) return repo;
    const host = hostRemote(url);
    throw new GalatGh('bukan_github', host === 'github.com'
      ? 'Format remote github.com tidak dikenali.'
      : `Remote origin bukan github.com (${host ?? 'tidak dikenal'}), jadi PR dan Issue GitHub tidak tersedia.`);
  }

  async function daftarMentah(jenis, repo, kolom) {
    const dasar = [jenis, 'list', '-R', repo, '--limit', String(BATAS), '--json', kolom];
    const semua = await json([...dasar, '--state', 'all']);
    if (semua.length < BATAS) return { item: semua, terpotong: false };
    // Daftar penuh terpotong: pastikan yang terbuka tetap lengkap dengan menggabungkan hasil --state open
    let terbuka = [];
    try { terbuka = await json([...dasar, '--state', 'open']); } catch { /* terbaik yang bisa */ }
    const ada = new Set(semua.map((x) => x.number));
    return { item: [...semua, ...terbuka.filter((x) => !ada.has(x.number))], terpotong: true };
  }

  async function muatDaftar(repo) {
    const [p, i] = await Promise.allSettled([daftarMentah('pr', repo, KOLOM_PR), daftarMentah('issue', repo, KOLOM_ISSUE)]);
    if (p.status === 'rejected' && i.status === 'rejected') throw p.reason;
    const galat = {};
    if (p.status === 'rejected') galat.pulls = p.reason.message;
    if (i.status === 'rejected') galat.issues = i.reason.message;
    const pulls = p.status === 'fulfilled' ? p.value.item.map(ringkasPR) : [];
    const issues = i.status === 'fulfilled' ? i.value.item.map(ringkasIssue) : [];
    const urut = (a, b) => b.nomor - a.nomor;
    return {
      tersedia: true, repo, url: `https://github.com/${repo}`,
      pulls: pulls.sort(urut), issues: issues.sort(urut),
      pulls_terpotong: p.status === 'fulfilled' && p.value.terpotong, issues_terpotong: i.status === 'fulfilled' && i.value.terpotong,
      galat: Object.keys(galat).length ? galat : undefined,
      diambil: new Date(now()).toISOString(),
    };
  }

  async function muatPR(repo, n) {
    const d = await json(['pr', 'view', String(n), '-R', repo, '--json', KOLOM_PR_DETAIL]);
    return {
      tersedia: true, repo, ...ringkasPR(d), body: potong(d.body),
      files: (d.files ?? []).map((f) => ({ path: f.path, tambah: f.additions ?? 0, hapus: f.deletions ?? 0 })),
      commit: (d.commits ?? []).map((c) => ({ oid: String(c.oid ?? '').slice(0, 7), judul: c.messageHeadline ?? '', penulis: orang(c.authors?.[0]), tanggal: c.committedDate ?? c.authoredDate ?? null })),
      cek: (d.statusCheckRollup ?? []).map((c) => ({ nama: c.name ?? c.context ?? '(tanpa nama)', hasil: hasilCek(c), url: urlAman(c.detailsUrl ?? c.targetUrl) })),
      komentar: (d.comments ?? []).map(komentar),
      review: (d.reviews ?? []).map((r) => ({ penulis: orang(r.author), status: r.state, tanggal: r.submittedAt ?? null, body: potong(r.body, 20_000) })),
      diambil: new Date(now()).toISOString(),
    };
  }

  async function muatIssue(repo, n) {
    const d = await json(['issue', 'view', String(n), '-R', repo, '--json', KOLOM_ISSUE_DETAIL]);
    return { tersedia: true, repo, ...ringkasIssue(d), body: potong(d.body), komentar: (d.comments ?? []).map(komentar), diambil: new Date(now()).toISOString() };
  }

  // jenis: daftar | ringkasan | pr | issue. Melempar GalatGh bila tidak tersedia.
  return async function layani(jenis, proj, n, segar = false) {
    const repo = await repoDari(proj);
    if (jenis === 'daftar' || jenis === 'ringkasan') {
      const d = await cache(`daftar|${repo}`, () => muatDaftar(repo), segar);
      if (jenis === 'daftar') return d;
      return {
        tersedia: true, repo, url: d.url, diambil: d.diambil,
        pr_terbuka: d.pulls.filter((x) => x.terbuka).length, issue_terbuka: d.issues.filter((x) => x.terbuka).length,
        pr_terpotong: d.pulls_terpotong, issue_terpotong: d.issues_terpotong, galat: d.galat,
      };
    }
    return cache(`${jenis}|${repo}|${n}`, () => (jenis === 'pr' ? muatPR(repo, n) : muatIssue(repo, n)), segar);
  };
}
