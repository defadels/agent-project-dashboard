// PR dan Issue GitHub di detail project + lencana di daftar project (bergantung pada app.js).
// Semua teks dari GitHub dipasang sebagai teks (textContent); href hanya https://github.com/...
const GH = { cache: new Map(), filter: { pr: 'terbuka', issue: 'terbuka' }, ringkas: new Map(), minta: new Set(), antre: [], aktif: 0 };
const GH_TTL = 60_000;
const GH_STATUS = { terbuka: 'Terbuka', draft: 'Draft', merged: 'Merged', ditutup: 'Ditutup' };
const GH_CI = { lulus: 'CI lulus', gagal: 'CI gagal', berjalan: 'CI berjalan', 'tidak ada': 'Tanpa CI' };

function ghUrl(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && x.hostname === 'github.com' && !x.port && !x.username && !x.password ? x.href : null;
  } catch { return null; }
}
const ghTgl = (iso) => (iso ? String(iso).slice(0, 10) : '—');

function ghTautan(href, teks = 'Buka di GitHub ↗') {
  const h = ghUrl(href);
  return h ? el('a', teks, { href: h, target: '_blank', rel: 'noopener noreferrer', class: 'ext' }) : null;
}

// Cache klien 60 dtk; polling 5 detik halaman tidak menyentuh ini. segar=1 dari tombol Muat ulang.
function ghAmbil(url, segar = false) {
  const k = GH.cache.get(url);
  if (k && !segar && Date.now() - k.t < GH_TTL) return k.p;
  const p = api(segar ? `${url}&segar=1` : url);
  const e = { t: Date.now(), p };
  GH.cache.set(url, e);
  p.catch(() => { if (GH.cache.get(url) === e) GH.cache.delete(url); });
  return p;
}

function ghChip(teks, kelas) { return el('span', teks, { class: `chip ${kelas}` }); }
function ghBlok(teks) { return el('pre', teks || 'Tanpa isi.', { class: 'gh-teks' }); }

function ghKomentar(c) {
  const a = el('article', null, { class: 'entri' });
  a.append(el('strong', `${c.penulis} · ${ghTgl(c.tanggal)}`));
  if (c.status) a.append(el('span', ` ${c.status}`, { class: 'muted' }));
  a.append(ghBlok(c.body));
  return a;
}

function ghRingkasan(titel, anak, buka = false) {
  const d = el('details', null, buka ? { open: '' } : {});
  d.append(el('summary', titel), ...anak);
  return d;
}

// Satu bagian (tab) untuk satu jenis: 'pr' atau 'issue'. Mengembalikan { kotak, muat }.
function ghBagian(p, jenis, setLabel) {
  const pr = jenis === 'pr';
  const nm = pr ? 'Pull request' : 'Issue';
  const sebut = pr ? 'PR' : 'issue';
  const kotak = el('div', null, { class: 'gh' });
  const q = encodeURIComponent(p.name);
  let terakhir = null;
  let dimuat = false;

  const pesan = (teks, kelas = 'muted') => el('p', teks, { class: kelas, role: kelas === 'bad' ? 'alert' : 'status' });
  const tombolMuat = (fn) => {
    const b = el('button', 'Muat ulang', { type: 'button', class: 'muat' });
    b.onclick = fn;
    return b;
  };

  async function daftar(segar = false) {
    kotak.replaceChildren(pesan('Memuat dari GitHub…'));
    let d;
    try { d = await ghAmbil(`/api/github?project=${q}`, segar); } catch (e) {
      kotak.replaceChildren(pesan(`Gagal memuat dari GitHub: ${e.message}`, 'bad'), tombolMuat(() => daftar(true)));
      return;
    }
    if (!d.tersedia) {
      setLabel(nm);
      const gh = d.kode?.startsWith('gh_') || d.kode === 'repo_tidak_ditemukan';
      kotak.replaceChildren(pesan(d.alasan, gh ? 'bad' : 'muted'), ...(gh ? [tombolMuat(() => daftar(true))] : []));
      return;
    }
    const semua = pr ? d.pulls : d.issues;
    const galat = d.galat?.[pr ? 'pulls' : 'issues'];
    const terbuka = semua.filter((x) => x.terbuka).length;
    setLabel(`${nm} (${terbuka} terbuka)`);

    const kepala = el('div', null, { class: 'gh-kepala' });
    kepala.append(el('h3', `${nm} (${terbuka} terbuka)`), ghTautan(`${d.url}/${pr ? 'pulls' : 'issues'}`) ?? '', tombolMuat(() => daftar(true)));
    const info = el('p', `${d.repo} · diambil ${(d.diambil ?? '').slice(11, 16)} UTC`, { class: 'muted' });
    const filter = el('div', null, { role: 'group', 'aria-label': `Filter ${sebut}`, class: 'filter' });
    const ul = el('ul', null, { class: 'gh-daftar', 'aria-label': nm });
    const status = el('p', null, { class: 'muted', role: 'status' });
    const opsi = [['terbuka', 'Terbuka'], ['tutup', pr ? 'Ditutup/merge' : 'Ditutup'], ['semua', 'Semua']];
    const cocok = (x, f) => f === 'semua' || (f === 'terbuka') === x.terbuka;
    const tombol = opsi.map(([k, t]) => {
      const b = el('button', `${t} (${semua.filter((x) => cocok(x, k)).length})`, { type: 'button' });
      b.onclick = () => { GH.filter[jenis] = k; isi(); b.focus(); };
      return b;
    });
    function isi() {
      const f = GH.filter[jenis];
      tombol.forEach((b, i) => b.setAttribute('aria-pressed', String(opsi[i][0] === f)));
      const tampil = semua.filter((x) => cocok(x, f));
      ul.replaceChildren(...tampil.map((x) => ghBaris(x)));
      status.textContent = tampil.length ? `${tampil.length} ${sebut} ditampilkan.`
        : f === 'terbuka' ? `Tidak ada ${sebut} terbuka`
          : f === 'tutup' ? `Tidak ada ${sebut} yang ditutup${pr ? ' atau merge' : ''}` : `Belum ada ${sebut}`;
    }
    filter.append(...tombol);
    kotak.replaceChildren(kepala, info);
    if (galat) kotak.append(pesan(`Gagal memuat ${sebut}: ${galat}`, 'bad'));
    else {
      if (pr ? d.pulls_terpotong : d.issues_terpotong) kotak.append(pesan(`Daftar terpotong: hanya 100 ${sebut} terbaru dari GitHub (yang terbuka tetap dimuat).`, 'wait'));
      kotak.append(filter, status, ul);
      isi();
    }
    if (terakhir != null) { [...ul.querySelectorAll('button.baris')].find((b) => b.dataset.nomor === String(terakhir))?.focus(); terakhir = null; }
  }

  function ghBaris(x) {
    const li = el('li');
    const b = el('button', null, { type: 'button', class: 'baris', 'data-nomor': String(x.nomor) });
    const atas = el('span', null, { class: 'atas' });
    atas.append(el('code', `#${x.nomor}`), el('strong', x.judul), ghChip(GH_STATUS[x.status] ?? x.status, `st-${x.status}`));
    const waktu = x.merged ? `merge ${ghTgl(x.merged)}` : x.ditutup ? `ditutup ${ghTgl(x.ditutup)}` : `dibuat ${ghTgl(x.dibuat)}`;
    const meta = el('span', `${x.penulis} · ${waktu}${pr ? ` · ${x.dari} → ${x.ke}` : ''}`, { class: 'muted' });
    const bawah = el('span', null, { class: 'bawah' });
    for (const l of x.label) bawah.append(el('span', l, { class: 'label' }));
    if (pr) {
      bawah.append(ghChip(GH_CI[x.ci] ?? x.ci, `ci-${x.ci.replace(' ', '-')}`),
        el('span', `${x.file} file · +${x.tambah} −${x.hapus}`, { class: 'muted' }));
    } else if (x.jumlah_komentar) bawah.append(el('span', `${x.jumlah_komentar} komentar`, { class: 'muted' }));
    b.append(atas, meta, bawah);
    b.onclick = () => detail(x.nomor);
    li.append(b);
    return li;
  }

  async function detail(n, segar = false) {
    terakhir = n;
    kotak.replaceChildren(pesan(`Memuat ${sebut} #${n}…`));
    const kembali = el('button', '← Kembali ke daftar', { type: 'button' });
    kembali.onclick = () => daftar();
    let d;
    try { d = await ghAmbil(`/api/github/${jenis}?project=${q}&number=${n}`, segar); } catch (e) {
      kotak.replaceChildren(kembali, pesan(`Gagal memuat ${sebut} #${n}: ${e.message}`, 'bad'), tombolMuat(() => detail(n, true)));
      return;
    }
    if (!d.tersedia) { kotak.replaceChildren(kembali, pesan(d.alasan, 'bad'), tombolMuat(() => detail(n, true))); return; }

    const judul = el('h3', `#${d.nomor} ${d.judul}`, { tabindex: '-1' });
    const bar = el('div', null, { class: 'gh-kepala' });
    bar.append(kembali, ghTautan(d.url) ?? '', tombolMuat(() => detail(n, true)));
    const meta = el('p', `${d.penulis} · dibuat ${ghTgl(d.dibuat)} · diperbarui ${ghTgl(d.diperbarui)}${pr ? ` · ${d.dari} → ${d.ke}` : ''}`, { class: 'muted' });
    const bawah = el('p', null, { class: 'bawah' });
    bawah.append(ghChip(GH_STATUS[d.status], `st-${d.status}`), ...d.label.map((l) => el('span', l, { class: 'label' })));
    kotak.replaceChildren(bar, judul, meta, bawah);

    if (pr) {
      const ringkas = [`${d.commit.length} commit`, `${d.file} file`, `+${d.tambah} −${d.hapus}`, GH_CI[d.ci], d.keputusan ? `review: ${d.keputusan}` : null].filter(Boolean);
      kotak.append(el('p', ringkas.join(' · ')));
    }
    kotak.append(el('h4', 'Deskripsi'), ghBlok(d.body || 'Tanpa deskripsi.'));
    if (pr) {
      const baris = (kiri, kanan, href) => {
        const li = el('li');
        li.append(el('span', kiri), ' ');
        const a = href ? ghTautan(href, kanan) : null;
        li.append(a ?? el('span', kanan, { class: 'muted' }));
        return li;
      };
      const files = el('ul', null, { class: 'gh-daftar kecil', 'aria-label': 'File berubah' });
      files.append(...d.files.map((f) => baris(f.path, `+${f.tambah} −${f.hapus}`)));
      const catatFile = d.files.length < d.file ? [el('p', `Menampilkan ${d.files.length} dari ${d.file} file (dibatasi GitHub).`, { class: 'wait' })] : [];
      kotak.append(ghRingkasan(`File berubah (${d.file})`, [...catatFile, files], true));
      if (d.cek.length) {
        const cek = el('ul', null, { class: 'gh-daftar kecil', 'aria-label': 'Pemeriksaan CI' });
        cek.append(...d.cek.map((c) => baris(c.nama, c.hasil, c.url)));
        kotak.append(ghRingkasan(`Pemeriksaan CI (${d.cek.length}) · ${d.ci}`, [cek], d.ci !== 'lulus'));
      }
      if (d.commit.length) {
        const cm = el('ul', null, { class: 'gh-daftar kecil', 'aria-label': 'Commit' });
        cm.append(...d.commit.map((c) => { const li = el('li'); li.append(el('code', c.oid), ` ${c.judul} `, el('span', `${c.penulis} · ${ghTgl(c.tanggal)}`, { class: 'muted' })); return li; }));
        kotak.append(ghRingkasan(`Commit (${d.commit.length})`, [cm]));
      }
      if (d.review.length) kotak.append(ghRingkasan(`Review (${d.review.length})`, d.review.map(ghKomentar), true));
    }
    kotak.append(el('h4', `Komentar (${d.komentar.length})`), ...(d.komentar.length ? d.komentar.map(ghKomentar) : [el('p', 'Belum ada komentar.', { class: 'muted' })]));
    judul.focus();
  }

  return { kotak, muat() { if (!dimuat) { dimuat = true; daftar(); } } };
}

// ---- Lencana di daftar project: dimuat bertahap, maksimal 3 sekaligus, dari /api/github/ringkasan ----
function ghLencana(nama) {
  const box = el('span', null, { class: 'gh-lencana', 'data-gh': nama });
  const r = GH.ringkas.get(nama);
  if (!r?.tersedia) return box;
  for (const [teks, n, apa] of [['PR', r.pr_terbuka, r.pr_terpotong], ['Issue', r.issue_terbuka, r.issue_terpotong]]) {
    const c = el('span', `${teks} ${n}${apa ? '+' : ''}`, { class: `badge-gh${n ? '' : ' nol'}`, title: `${n} ${teks === 'PR' ? 'pull request' : 'issue'} terbuka di GitHub` });
    c.append(el('span', ' terbuka', { class: 'sr' }));
    box.append(c);
  }
  return box;
}

function ghTampilLencana(nama) {
  for (const n of document.querySelectorAll('[data-gh]')) if (n.dataset.gh === nama) n.replaceWith(ghLencana(nama));
}

async function ghJalan() {
  GH.aktif++;
  try {
    while (GH.antre.length) {
      const nama = GH.antre.shift();
      try { GH.ringkas.set(nama, await api(`/api/github/ringkasan?project=${encodeURIComponent(nama)}`)); } catch { GH.ringkas.set(nama, null); }
      ghTampilLencana(nama);
    }
  } finally { GH.aktif--; }
}

function ghMuatLencana(projects) {
  for (const p of projects) if (p.git && !GH.minta.has(p.name)) { GH.minta.add(p.name); GH.antre.push(p.name); }
  while (GH.aktif < 3 && GH.antre.length) ghJalan();
}
