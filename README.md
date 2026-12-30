# Dashboard Koordinator Development

Tampilan baca-saja untuk tim worker di `~/Development`. Terpisah dari dashboard konten.

    npm start      # http://127.0.0.1:4318
    npm test

- Halaman Project: registry (`~/Development/.koordinator/projects.json`), stack, worker, branch, perubahan belum di-commit, log pekerjaan.
- Klik project untuk detail dengan dua tab (panah kiri/kanan berpindah tab):
  - **Riwayat pekerjaan worker**: log `~/Development/.koordinator/log/<project>.md` digabung dengan kartu board `development` yang `workspace_path`-nya project itu, terbaru di atas. Klik kartu untuk membuka detailnya. Penggabungan dilakukan di browser dari `/api/log` dan `/api/tasks`.
  - **Riwayat commit**: hash pendek, tanggal, penulis, judul (`git log`), terbaru di atas. Project tanpa git atau tanpa commit menampilkan "Belum ada commit".
- Halaman Kanban: kartu di board Hermes `development`. Klik kartu untuk instruksi dan ringkasan.
- Data disegarkan tiap 5 detik. Untuk memperbarui registry: `python3 ~/Development/.koordinator/scan.py`.

## Endpoint (semua GET, baca-saja)

| Endpoint | Isi |
| --- | --- |
| `/api/projects` | registry project + log terakhir |
| `/api/log?project=<nama>` | entri log project, terbaru di atas |
| `/api/commits?project=<nama>&limit=<n>` | riwayat commit `[{hash, tanggal, penulis, judul}]`; tanpa `limit` = semua commit di HEAD (branch aktif); `limit` opsional membatasi, minimal 1 |
| `/api/tasks`, `/api/tasks/<id>` | kartu board `development` |

`project` harus ada di registry (selain itu 404); path git diambil dari registry, bukan dari permintaan. Satu-satunya perintah yang dijalankan: `git log` dan `hermes kanban ... list/show`, tanpa shell. Host/Origin asing ditolak (403), metode selain GET 405.

Memerintah tim dilakukan lewat chat dengan agent `koordinator`, bukan dari dashboard.
