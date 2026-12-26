/* auth.js: login lewat Supabase Auth. Peran melekat pada akun (tabel users), jadi tampilan setelah masuk
   ditentukan oleh akun, bukan oleh pilihan tab. Peran ada dua: nakes (pakar sudah termasuk) dan admin rumah sakit.
   Pasien memakai aplikasi, jadi akunnya ditolak di sini. */
const Auth = (() => {
  const ROLE_NAME = { nakes: 'Tenaga kesehatan', admin: 'Admin rumah sakit' };

  function alasanDitolak(u, chosenRole) {
    if (!u || u.role === 'pasien') return 'Akun ini akun pasien. Masuk lewat aplikasi CegahKu di HP.';
    if (!u.aktif) return 'Akun ini dinonaktifkan. Hubungi admin rumah sakit.';
    if (u.role !== chosenRole) return `Akun ini terdaftar sebagai ${ROLE_NAME[u.role]}. Pilih tab "${ROLE_NAME[u.role]}" lalu masuk lagi.`;
    return null;
  }

  async function login(email, password, chosenRole) {
    const { error } = await sb.auth.signInWithPassword({ email: String(email).trim().toLowerCase(), password });
    if (error) return { ok: false, error: error.code === 'invalid_credentials' ? 'Email atau kata sandi salah.' : 'Tidak bisa masuk. Periksa internet Anda lalu coba lagi.' };
    try { await Store.load(); } catch (e) { await sb.auth.signOut({ scope: 'local' }); return { ok: false, error: e.message }; }
    const ditolak = alasanDitolak(Store.db.saya || Store.db.ditolak, chosenRole);
    if (ditolak) { await sb.auth.signOut({ scope: 'local' }); return { ok: false, error: ditolak }; }
    return { ok: true, user: Store.db.saya };
  }

  const current = () => Store.db.saya;

  async function logout() {
    // Nakes yang keluar tidak boleh tetap terlihat online oleh pasien.
    if (current() && current().role === 'nakes') await sb.from('users').update({ online: false }).eq('user_id', current().id);
    await sb.auth.signOut({ scope: 'local' });
  }

  return { login, current, logout };
})();
