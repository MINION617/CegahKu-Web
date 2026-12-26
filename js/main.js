/* main.js: memulai aplikasi, menampilkan halaman masuk atau dasbor sesuai role,
   dan meneruskan klik serta isian form ke tampilan role yang aktif. */
const Views = window.Views;
const App = { user: null, sel: {}, draf: {}, filter: 'semua', query: '', loginRole: 'nakes' };
const $ = (s, r = document) => r.querySelector(s);

function currentRoute() {
  const menu = Views[App.user.role].menu();
  const h = location.hash.slice(1);
  return menu.some(m => m.id === h) ? h : menu[0].id;
}

// Halaman digambar ulang saat ada data baru. Teks yang sedang diketik dan posisi kursor harus tetap ada,
// kecuali halaman atau pasiennya berganti, supaya balasan tidak pindah ke pasien lain.
let halaman = '';
function simpanKetikan() {
  const lama = halaman, el = document.activeElement;
  const teks = [...document.querySelectorAll('#main textarea[id]:not(#rek-teks), #side textarea[id]')].map(t => [t.id, t.value]);
  const fokus = el && el.id && el.selectionStart != null ? [el.id, el.selectionStart, el.selectionEnd] : null;
  const rincian = !!$('#main details[open]');
  return () => {
    if (lama !== halaman) return;
    teks.forEach(([id, v]) => { const t = document.getElementById(id); if (t) t.value = v; });
    if (rincian && $('#main details')) $('#main details').open = true;
    const f = fokus && document.getElementById(fokus[0]);
    if (f && f !== document.activeElement) { f.focus({ preventScroll: true }); f.setSelectionRange(fokus[1], fokus[2]); }
  };
}

function render() {
  if (!App.user) return;
  const kembalikan = simpanKetikan();
  // Izin atau status akun bisa diubah admin kapan saja: ambil data akun terbaru di setiap gambar ulang.
  const fresh = Auth.current();
  if (!fresh) { showLogin(); return; }
  App.user = fresh;
  const v = Views[App.user.role];
  const menu = v.menu();
  const r = currentRoute();
  $('#role-tag').textContent = v.label;
  $('#nav').innerHTML = menu.map(m => {
    const n = m.badge ? m.badge() : 0;
    return `<a href="#${m.id}" class="nav-item ${m.id === r ? 'active' : ''}" ${m.id === r ? 'aria-current="page"' : ''}>${UI.icon(m.icon)}<span>${m.label}</span>${n ? `<b class="badge">${n}</b>` : ''}</a>`;
  }).join('');
  $('#who').innerHTML = `
    <div class="who-row"><span class="avatar">${UI.inisial(App.user.nama)}</span>
      <span><span class="who-name">${UI.esc(App.user.nama)}</span><br><span class="who-role">${UI.esc(App.user.jabatan)}</span></span></div>
    <button class="btn btn-sm btn-ghost" data-act="keluar">${UI.icon('logout')} Keluar</button>`;
  $('#main').innerHTML = v.render(r);
  $('#side').innerHTML = v.side(r);
  halaman = [App.user.id, r, App.sel.konsul, App.sel.tab].join();
  kembalikan();
  if (v.after) v.after(r);
  document.title = `${menu.find(m => m.id === r).label} · CegahKu ${v.label}`;
}

function showLogin() {
  App.user = null;
  sb.removeAllChannels();
  clearInterval(cadangan);
  UI.closeModal();
  $('#shell').hidden = true;
  $('#login').hidden = false;
  document.title = 'CegahKu Klinik';
}
function showShell(user) {
  App.user = user; App.sel = {}; App.draf = {}; App.filter = 'semua'; App.query = '';
  $('#login').hidden = true;
  $('#shell').hidden = false;
  render();
  Store.dengarkan(segarkan);
  // Cadangan bila sambungan real-time putus: SOS tidak boleh terlewat.
  clearInterval(cadangan);
  cadangan = setInterval(segarkan, 30000);
}

// ---------- data baru dari server ----------
let cadangan, jeda;
// Satu kiriman pasien mengubah beberapa tabel sekaligus, jadi ditunggu sebentar lalu dimuat sekali.
function segarkan() {
  clearTimeout(jeda);
  jeda = setTimeout(async () => {
    const lama = Store.db;
    try { await Store.load(); } catch (e) { UI.toast(e.message); return; }
    if (JSON.stringify(lama) === JSON.stringify(Store.db)) return;
    const baru = (Store.db.sos || []).filter(s => s.status === 'Baru' && !(lama.sos || []).some(x => x.id === s.id));
    if (baru.length) { UI.beep(); UI.toast('SOS baru masuk dari ' + baru[0].pasien + '.'); }
    render();
  }, 200);
}

// Hasil aksi: false = tidak ada yang berubah, Promise = perubahan dikirim ke server (isinya teks pemberitahuan).
let sibuk = false;
async function jalankan(hasil) {
  if (hasil === false) return;
  if (hasil instanceof Promise) {
    sibuk = true;
    try { UI.toast(await hasil); } catch (e) { UI.toast(e.message); return; } finally { sibuk = false; }
    UI.closeModal();
    try { await Store.load(); } catch (e) { UI.toast('Tersimpan, tetapi data terbaru belum bisa dimuat.'); }
  }
  render();
}

// ---------- halaman masuk ----------
function setLoginRole(role) {
  App.loginRole = role;
  document.querySelectorAll('[data-login-role]').forEach(b => {
    const on = b.dataset.loginRole === role;
    b.classList.toggle('is-on', on); b.setAttribute('aria-selected', on);
  });
  $('#login-error').textContent = '';
}
document.addEventListener('click', e => {
  const tab = e.target.closest('[data-login-role]');
  if (tab) setLoginRole(tab.dataset.loginRole);
});

// ---------- klik di dalam aplikasi ----------
document.addEventListener('click', e => {
  const t = e.target.closest('[data-act]');
  if (!t || !App.user || sibuk) return;
  const name = t.dataset.act;
  if (name === 'tutup-modal') { if (e.target === t || t.tagName === 'BUTTON') UI.closeModal(); return; }
  if (name === 'keluar') { Auth.logout().finally(showLogin); return; }
  if (t.tagName === 'BUTTON') e.preventDefault();
  jalankan(Views[App.user.role].act(name, t.dataset, t));
});

// ---------- form ----------
document.addEventListener('submit', async e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  if (f.dataset.form === 'login') {
    const tombol = f.querySelector('[type=submit]');
    tombol.disabled = true;
    const res = sb ? await Auth.login(f.elements.email.value, f.elements.password.value, App.loginRole)
      : { ok: false, error: 'Supabase belum diatur. Isi SUPABASE_URL dan SUPABASE_KEY di js/config.js.' };
    tombol.disabled = false;
    if (!res.ok) { $('#login-error').textContent = res.error; return; }
    f.reset();
    location.hash = '';
    showShell(res.user);
    return;
  }
  if (!App.user || sibuk) return;
  jalankan(Views[App.user.role].submit(f.dataset.form, f));
});

document.addEventListener('input', e => {
  if (e.target.id === 'cari-pasien' && App.user && Views[App.user.role].search) Views[App.user.role].search(e.target.value);
  if (e.target.id === 'rek-teks' && App.user && Views[App.user.role].draft) Views[App.user.role].draft(e.target.value);
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') UI.closeModal(); });
window.addEventListener('hashchange', () => { render(); if (App.user) segarkan(); });

(async function boot() {
  if (!sb) return;   // halaman masuk menjelaskan yang harus diisi
  try { await Store.load(); } catch (e) { $('#login-error').textContent = e.message; return; }
  if (Auth.current()) showShell(Auth.current());
})();
