// Bagian bersama. Semua teks dipasang sebagai teks, bukan HTML.
const $ = (id) => document.getElementById(id);
function el(tag, text, attrs = {}) {
  const n = document.createElement(tag);
  if (text != null) n.textContent = text;
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  return n;
}
const projectOf = (task) => task.workspace_path?.split('/').filter(Boolean).pop() ?? 'tanpa project';

document.body.insertAdjacentHTML('afterbegin', `
<header>
  <strong class="logo">&lt;/&gt; Development</strong>
  <nav><a href="/">Project</a><a href="/kanban">Kanban</a></nav>
  <small id="conn" role="status">Memuat…</small>
  <button id="theme" type="button">Ganti tema</button>
</header>`);
document.body.insertAdjacentHTML('beforeend', `
<dialog id="panel" aria-label="Detail">
  <form method="dialog"><button>Tutup (Esc)</button></form>
  <div id="detail"></div>
</dialog>`);
document.querySelector(`nav a[href="${location.pathname}"]`)?.setAttribute('aria-current', 'page');

$('theme').onclick = () => {
  const gelap = document.documentElement.dataset.theme
    ? document.documentElement.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  document.documentElement.dataset.theme = gelap ? 'light' : 'dark';
  try { localStorage.setItem('theme', document.documentElement.dataset.theme); } catch { /* tidak diingat */ }
};
try { const t = localStorage.getItem('theme'); if (t) document.documentElement.dataset.theme = t; } catch { /* abaikan */ }

async function api(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(await res.text());
  return res.json();
}

function panel(...nodes) {
  $('detail').replaceChildren(...nodes);
  if (!$('panel').open) $('panel').showModal();
}

function entriLog(e) {
  const box = el('article', null, { class: 'entri' });
  box.append(el('strong', `${e.waktu} · ${e.worker} · ${e.kartu}`));
  const dl = el('dl');
  for (const [k, v] of Object.entries(e.fields)) if (v !== '-') dl.append(el('dt', k), el('dd', v));
  box.append(dl);
  return box;
}

async function openCard(id) {
  panel(el('p', 'Membaca kartu…'));
  try {
    const { task, latest_summary: ringkas } = await api(`/api/tasks/${id}`);
    panel(el('h2', task.title), el('p', `${task.status} · ${task.assignee ?? 'tanpa worker'} · ${projectOf(task)} · ${task.id}`, { class: 'muted' }),
      el('h3', 'Instruksi'), el('pre', task.body || 'Tanpa instruksi.'),
      el('h3', 'Ringkasan'), el('pre', ringkas || task.last_failure_error || 'Belum ada.'));
  } catch (e) {
    panel(el('p', `Gagal membaca kartu: ${e.message}`, { class: 'bad' }));
  }
}

// Muat ulang berkala; bangun ulang hanya kalau datanya berubah
function live(urls, render) {
  let last = '';
  async function tick() {
    if (!last || !document.hidden) { // muat pertama tetap jalan walau tab di belakang
      try {
        const data = await Promise.all(urls.map(api));
        const json = JSON.stringify(data);
        if (json !== last) { last = json; render(...data); }
        $('conn').textContent = '● Langsung';
      } catch {
        $('conn').textContent = 'Terputus, mencoba lagi…';
      }
    }
    setTimeout(tick, 5000);
  }
  tick();
}
