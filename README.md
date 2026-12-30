# Dashboard Koordinator Development

Tampilan baca-saja untuk tim worker di `~/Development`. Terpisah dari dashboard konten.

    npm start      # http://127.0.0.1:4318
    npm test

- Halaman Project: registry (`~/Development/.koordinator/projects.json`), stack, worker, branch, perubahan belum di-commit, log pekerjaan. Tiap project ber-git punya lencana kecil **PR n** dan **Issue n** (jumlah yang terbuka di GitHub), dimuat bertahap di latar belakang (maksimal 3 sekaligus).
- Klik project untuk detail dengan empat tab (panah kiri/kanan berpindah tab):
  - **Riwayat pekerjaan worker**: log `~/Development/.koordinator/log/<project>.md` digabung dengan kartu board `development` yang `workspace_path`-nya project itu, terbaru di atas. Klik kartu untuk membuka detailnya. Penggabungan dilakukan di browser dari `/api/log` dan `/api/tasks`.
  - **Riwayat commit**: hash pendek, tanggal, penulis, judul (`git log`), terbaru di atas. Project tanpa git atau tanpa commit menampilkan "Belum ada commit".
  - **Pull request (N terbuka)** dan **Issue (N terbuka)** dari GitHub, dimuat saat tabnya dibuka (bukan lewat polling 5 detik). Filter Terbuka / Ditutup-merge / Semua (bawaan Terbuka). Tiap baris: nomor, judul, status (terbuka/draft/merged/ditutup), penulis, tanggal, label; PR juga branch asal → tujuan, ringkasan CI (lulus/gagal/berjalan/tanpa CI), jumlah file dan tambah/hapus. Klik baris untuk deskripsi, file berubah, CI, commit, review, dan komentar; "Buka di GitHub" membuka tab baru. Tombol "Muat ulang" mengambil data segar. Teks dari GitHub hanya dipasang sebagai teks, dan tautan hanya `https://github.com/...`.
- Halaman Kanban: kartu di board Hermes `development`. Klik kartu untuk instruksi dan ringkasan.
- Data project/kanban disegarkan tiap 5 detik. Untuk memperbarui registry: `python3 ~/Development/.koordinator/scan.py`.

## Syarat GitHub

PR dan Issue memakai GitHub CLI: pasang `gh` dan login sekali dengan `gh auth login` (token tetap di keyring `gh`; dashboard tidak membaca atau menyimpannya). Tanpa login, bagian PR/Issue menampilkan "gh belum login: jalankan gh auth login". Repo ditentukan dari `git remote get-url origin` folder project (format `git@github.com:OWNER/REPO.git` atau `https://github.com/OWNER/REPO.git`). Remote bukan github.com (mis. server git internal) atau tanpa remote ditampilkan sebagai "tidak tersedia" beserta alasannya, bukan galat.

## Endpoint (semua GET, baca-saja)

| Endpoint | Isi |
| --- | --- |
| `/api/projects` | registry project + log terakhir |
| `/api/log?project=<nama>` | entri log project, terbaru di atas |
| `/api/commits?project=<nama>&limit=<n>` | riwayat commit `[{hash, tanggal, penulis, judul}]`; tanpa `limit` = semua commit di HEAD (branch aktif); `limit` opsional membatasi, minimal 1 |
| `/api/github?project=<nama>` | `{tersedia, repo, url, pulls[], issues[], pulls_terpotong, issues_terpotong, galat?, diambil}`; 100 PR dan 100 issue terbaru (semua status), PR terbuka yang lebih lama tetap ikut. `terpotong: true` bila mencapai 100. Setiap PR membawa `ci`: `lulus` / `gagal` / `berjalan` / `tidak ada` |
| `/api/github/ringkasan?project=<nama>` | `{pr_terbuka, issue_terbuka, ...}` ringan untuk lencana (cache sama dengan `/api/github`) |
| `/api/github/pr?project=<nama>&number=<n>` | detail PR: deskripsi, file, commit, pemeriksaan CI, review, komentar |
| `/api/github/issue?project=<nama>&number=<n>` | detail issue: deskripsi, komentar |
| `/api/tasks`, `/api/tasks/<id>` | kartu board `development` |

Tidak tersedia (remote non-GitHub, tanpa remote/git, `gh` belum login atau gagal) -> `200 {tersedia:false, kode, alasan}`. `number` harus bilangan bulat positif (selain itu 400). `?segar=1` melewati cache (diabaikan bila data baru berumur < 5 detik).

Cache memori 60 detik per repo/nomor; permintaan serentak berbagi satu panggilan `gh`, kegagalan tidak di-cache, dan `gh` berjalan maksimal 3 sekaligus. `project` harus ada di registry (selain itu 404); path git dan OWNER/REPO diambil dari registry/remote, tidak pernah dari permintaan. Satu-satunya perintah yang dijalankan: `git log`, `git remote get-url origin`, `gh pr list|view`, `gh issue list|view`, dan `hermes kanban ... list/show`, tanpa shell (tidak ada merge, close, atau komentar). Host/Origin asing ditolak (403), metode selain GET 405.

Memerintah tim dilakukan lewat chat dengan agent `koordinator`, bukan dari dashboard.
