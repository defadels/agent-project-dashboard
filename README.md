# Dashboard Koordinator Development

Tampilan baca-saja untuk tim worker di `~/Development`. Terpisah dari dashboard konten.

    npm start      # http://127.0.0.1:4318
    npm test

- Halaman Project: registry (`~/Development/.koordinator/projects.json`), stack, worker, branch, perubahan belum di-commit, log pekerjaan.
- Halaman Kanban: kartu di board Hermes `development`. Klik kartu untuk instruksi dan ringkasan.
- Data disegarkan tiap 5 detik. Untuk memperbarui registry: `python3 ~/Development/.koordinator/scan.py`.

Memerintah tim dilakukan lewat chat dengan agent `koordinator`, bukan dari dashboard.
