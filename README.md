# Dashboard Koordinator Development

Dashboard **baca-saja** untuk koordinator dan worker di `~/Development`: daftar project beserta status git-nya, riwayat commit, riwayat pekerjaan worker, Pull request dan Issue GitHub, serta kartu board Kanban `development`. Terpisah dari dashboard konten tim; tidak ada tombol yang mengubah apa pun. Memerintah tim dilakukan lewat chat dengan agent `koordinator`, bukan dari dashboard.

## Tampilan

Semua gambar diambil dari dashboard yang berjalan dengan data nyata di mesin ini (lebar 1280 px).

![Daftar project](docs/screenshots/project-daftar.png)

Halaman **Project**: satu kartu per project dengan stack, worker, branch, jumlah perubahan belum di-commit, commit terakhir, pekerjaan tim terakhir, dan lencana PR/Issue terbuka di GitHub.

![Detail project: riwayat commit](docs/screenshots/project-detail-commit.png)

Detail project, tab **Riwayat commit**: semua commit di branch aktif (di sini 92 commit untuk `lingkarkreatifsolusi.com`).

![Detail project: Pull request](docs/screenshots/project-detail-pr-issue.png)

Detail project, tab **Pull request** (tab **Issue** serupa): filter Terbuka / Ditutup-merge / Semua, status, branch asal → tujuan, dan ringkasan CI. Contoh: PR Dependabot dengan CI gagal.

![Halaman Kanban](docs/screenshots/kanban.png)

Halaman **Kanban**: kartu board `development` dalam kolom Antre, Dikerjakan, Terblokir, Review, dan Selesai, dengan pencarian serta filter project dan worker.

![Detail kartu Kanban](docs/screenshots/kanban-kartu.png)

Klik kartu untuk membuka panel **Instruksi** dan **Ringkasan** hasil kerja worker.

![Tema gelap](docs/screenshots/tema-gelap.png)

**Tema gelap** (tombol "Ganti tema"; pilihan diingat di browser, bawaannya mengikuti sistem).

## Fitur

- **Project**: registry `~/Development/.koordinator/projects.json`, stack, worker, branch, perubahan belum di-commit, log pekerjaan terakhir. Cari berdasarkan nama, filter stack dan worker. Tiap project ber-git punya lencana **PR n** dan **Issue n** (jumlah yang terbuka di GitHub), dimuat bertahap di latar belakang (maksimal 3 sekaligus).
- **Detail project** (klik kartu project; panah kiri/kanan berpindah tab):
  - **Riwayat pekerjaan worker**: log `~/Development/.koordinator/log/<project>.md` digabung dengan kartu board `development` yang `workspace_path`-nya project itu, terbaru di atas. Penggabungan dilakukan di browser dari `/api/log` dan `/api/tasks`. Klik kartu untuk membuka detailnya.
  - **Riwayat commit**: semua commit di HEAD (branch aktif): hash pendek, tanggal, penulis, judul. Project tanpa git atau tanpa commit menampilkan "Belum ada commit".
  - **Pull request** dan **Issue** dari GitHub, dimuat saat tabnya dibuka (bukan lewat polling). Tiap baris: nomor, judul, status (terbuka/draft/merged/ditutup), penulis, tanggal, label; PR juga branch asal → tujuan, ringkasan CI (lulus/gagal/berjalan/tanpa CI), jumlah file dan tambah/hapus. Klik baris untuk deskripsi, file berubah, CI, commit, review, dan komentar. "Buka di GitHub" membuka tab baru; "Muat ulang" mengambil data segar.
- **Kanban**: kartu board `development` per kolom status; klik kartu untuk instruksi dan ringkasan.
- **Tema gelap/terang**.
- **Penyegaran tiap 5 detik** untuk data project dan kanban (berhenti saat tab tersembunyi; tampilan dibangun ulang hanya bila datanya berubah).

## Prasyarat

- Node.js >= 22 (tanpa dependensi npm).
- `git`.
- Hermes CLI (`hermes kanban`) untuk halaman Kanban dan kartu aktif di daftar project.
- GitHub CLI `gh` yang sudah login (`gh auth login`) untuk PR dan Issue. Token tetap di keyring `gh`; dashboard tidak membaca atau menyimpannya. Tanpa login, bagian PR/Issue menampilkan "gh belum login: jalankan gh auth login". Repo ditentukan dari `git remote get-url origin` folder project (SSH atau HTTPS `github.com`). Remote bukan GitHub, tanpa remote, atau tanpa git ditampilkan sebagai "tidak tersedia" beserta alasannya, bukan galat.
- Registry project di `~/Development/.koordinator/projects.json`. Perbarui dengan:

      python3 ~/Development/.koordinator/scan.py

## Menjalankan

    npm start      # http://127.0.0.1:4318
    npm test       # node --test

| Variabel | Bawaan | Arti |
| --- | --- | --- |
| `PORT` | `4318` | port (selalu di `127.0.0.1`) |
| `DEV_ROOT` | `~/Development` | folder induk; registry dan log dibaca dari `$DEV_ROOT/.koordinator` |

Contoh: `PORT=4400 DEV_ROOT=/path/lain npm start`.

## Endpoint API

Semua `GET`, baca-saja. Parameter `project` harus nama yang ada di registry (selain itu `404`).

| Endpoint | Isi |
| --- | --- |
| `/` | halaman Project |
| `/kanban` | halaman Kanban |
| `/app.js`, `/github.js`, `/app.css` | berkas statis halaman |
| `/api/projects` | registry project + log terakhir tiap project |
| `/api/log?project=<nama>` | entri log pekerjaan project, terbaru di atas |
| `/api/commits?project=<nama>&limit=<n>` | riwayat commit `[{hash, tanggal, penulis, judul}]`; tanpa `limit` = semua commit di HEAD; `limit` opsional membatasi, minimal 1; `[]` bila tanpa git/commit |
| `/api/github?project=<nama>` | daftar PR dan issue: `{tersedia, repo, url, pulls[], issues[], pulls_terpotong, issues_terpotong, galat?, diambil}`; 100 PR dan 100 issue terbaru (semua status), PR terbuka yang lebih lama tetap ikut |
| `/api/github/ringkasan?project=<nama>` | jumlah PR dan issue terbuka, ringan, untuk lencana di daftar project |
| `/api/github/pr?project=<nama>&number=<n>` | detail satu PR: deskripsi, file, commit, pemeriksaan CI, review, komentar |
| `/api/github/issue?project=<nama>&number=<n>` | detail satu issue: deskripsi, komentar |
| `/api/tasks` | semua kartu board `development` (`hermes kanban list --json`) |
| `/api/tasks/<id>` | satu kartu beserta instruksi dan ringkasan (`hermes kanban show`); `id` berbentuk `t_<hex>` |

Catatan perilaku:

- Endpoint GitHub yang tidak bisa dipakai (remote non-GitHub, tanpa remote/git, `gh` belum login atau gagal) membalas `200 {tersedia:false, kode, alasan}`. `number` harus bilangan bulat positif (selain itu `400`; PR/issue yang tidak ada `404`).
- `?segar=1` melewati cache (diabaikan bila data baru berumur < 5 detik). Cache memori 60 detik per repo/nomor; permintaan serentak berbagi satu panggilan `gh`, kegagalan tidak di-cache, dan `gh` berjalan maksimal 3 sekaligus.
- Selain itu: `405` untuk metode selain GET, `403` untuk Host/Origin asing, `404` untuk path lain.

## Keamanan

- Mendengarkan hanya di `127.0.0.1`.
- Host dan Origin divalidasi (hanya `127.0.0.1:<port>` dan `localhost:<port>`); permintaan API lintas situs (`Sec-Fetch-Site`) ditolak (`403`).
- Baca-saja: hanya metode GET; tidak ada merge, close, atau komentar ke GitHub.
- Tanpa shell: perintah dijalankan dengan `execFile` dan argumen tetap. Satu-satunya perintah: `git log`, `git remote get-url origin`, `gh pr list|view`, `gh issue list|view`, dan `hermes kanban ... list/show`.
- Nama project hanya dari registry; path git dan OWNER/REPO diambil dari registry/remote, tidak pernah dari parameter permintaan.
- Teks dari log, kartu, git, dan GitHub dipasang di browser sebagai `textContent` (bukan HTML), dan tautan GitHub hanya `https://github.com/...`.

## Struktur folder

    server.js          server HTTP, routing, git log, pemanggil hermes kanban
    github-data.js     pengambilan PR/Issue lewat gh (cache, batas paralel)
    public/
      index.html       halaman Project dan detail project
      kanban.html      halaman Kanban
      app.js           bagian bersama: header, tema, panel detail, penyegaran 5 detik
      github.js        tab PR/Issue dan lencana di sisi browser
      app.css          gaya
    test/              tes node:test (server, commits, github)
    docs/screenshots/  gambar untuk README

## Catatan

- Server **tidak restart otomatis**. Setelah kode berubah, hentikan dan jalankan ulang `npm start`.
- Halaman Kanban butuh `hermes kanban` yang bisa dijalankan dari proses server. Dari dalam sesi worker Hermes (variabel lingkungan `HERMES_*` terpasang) perintah itu diblokir sehingga `/api/tasks` membalas 500 dan halaman menampilkan "Terputus"; jalankan server dari terminal biasa atau tanpa variabel `HERMES_*`.
- Screenshot di atas adalah data pada saat pengambilan dan akan berbeda dengan data Anda.
