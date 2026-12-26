/* store.js: membaca data dari Supabase ke bentuk yang dipakai tampilan, dan mengirim perubahan ke sana.
   Hak akses dijaga di database (RLS), jadi nakes hanya menerima pasiennya dan admin hanya data rumah sakitnya. */
const sb = SUPABASE_URL && SUPABASE_KEY
  // sessionStorage: sesi berakhir saat tab ditutup, karena komputer klinik sering dipakai bergantian.
  ? supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { storage: window.sessionStorage } }) : null;

const Store = (() => {
  const PERANTARA = { MA: 'Masalah asupan', MI: 'Masalah infeksi', ML: 'Riwayat lahir berisiko', MB: 'Faktor ibu', RS: 'Risiko stunting anak', RJ: 'Risiko kehamilan' };
  const KONSULTASI = `konsul_id,status,masuk,keluhan,izin_berbagi_data,
    anak(nama,jenis_kelamin,tgl_lahir,berat_lahir,panjang_lahir,usia_kehamilan,pengukuran(umur_bulan,tinggi_cm,z_tbu)),
    pasien:users!konsultasi_pasien_id_fkey(nama,no_hp,desa,profil_ibu!profil_ibu_user_id_fkey(*)),
    jawaban(var_kode,cf_user),hasil_spk(*),rekomendasi(isi,waktu_kirim),
    pesan(pesan_id,pengirim_id,isi,waktu),catatan_konsultasi(isi,waktu)`;
  let db = { saya: null };
  let urutan = 0;

  // Pesan kesalahan untuk pengguna. P0001 = raise exception di SQL, isinya sudah berbahasa Indonesia.
  function cek({ data, error }) {
    if (!error) return data;
    if (error.code === 'P0001') throw new Error(error.message);
    if (error.code === '42501') throw new Error('Akun Anda tidak punya izin untuk ini.');
    if (error.code === '23503') throw new Error('Data ini masih dipakai, jadi tidak bisa dihapus.');
    if (error.code === '23505') throw new Error('ID itu sudah dipakai.');
    if (!error.code) throw new Error('Tidak bisa terhubung ke server. Periksa internet Anda.');
    console.error(error);
    throw new Error('Server menolak permintaan. Periksa isian lalu coba lagi.');
  }

  const umurBulan = lahir => {
    const a = new Date(lahir + 'T00:00:00'), b = new Date();
    return (b.getFullYear() - a.getFullYear()) * 12 + b.getMonth() - a.getMonth() - (b.getDate() < a.getDate() ? 1 : 0);
  };
  const menurut = kunci => (a, b) => (a[kunci] > b[kunci]) - (a[kunci] < b[kunci]);

  function keKonsultasi(k, saya) {
    const a = k.anak, u = k.pasien, ib = u.profil_ibu, h = k.hasil_spk;
    return {
      id: k.konsul_id, status: k.status, masuk: k.masuk, keluhan: k.keluhan || 'Cek gejala dan asupan', izinData: k.izin_berbagi_data,
      ibu: u.nama, kontak: u.no_hp, desa: u.desa || '–',
      anak: a.nama, jk: a.jenis_kelamin, usiaBulan: umurBulan(a.tgl_lahir),
      lahir: { bb: a.berat_lahir, pb: a.panjang_lahir, usiaKehamilan: a.usia_kehamilan },
      kurva: a.pengukuran.sort(menurut('umur_bulan')).map(p => ({ bulan: p.umur_bulan, tb: p.tinggi_cm, z: p.z_tbu })),
      tinggiIbu: ib.tinggi_cm,
      ibuData: { fase: ib.fase_ibu, lila: ib.lila_cm, hb: ib.hb, ttdRutin: ib.ttd_rutin, jarakHamilBln: ib.jarak_hamil_bln, usia: ib.usia, tglPersalinan: ib.tgl_persalinan, penyakit: ib.penyakit },
      jawaban: Object.fromEntries(k.jawaban.map(j => [j.var_kode, j.cf_user])),
      spk: {
        RS: h.cf_rs, RJ: h.cf_rj, kategori: h.kategori, kategoriRJ: h.kategori_rj, penyebab: h.penyebab,
        nilai: h.nilai, fakta: h.fakta, terpakai: h.aturan_terpakai, versi: h.versi_aturan, draf: h.draf
      },
      rekomendasi: k.rekomendasi && { teks: k.rekomendasi.isi, oleh: saya.nama, waktu: k.rekomendasi.waktu_kirim },
      pesan: k.pesan.sort(menurut('pesan_id')).map(p => ({ dari: !p.pengirim_id ? 'sistem' : p.pengirim_id === saya.id ? 'nakes' : 'pasien', teks: p.isi, waktu: p.waktu })),
      catatan: k.catatan_konsultasi.sort(menurut('waktu')).map(c => ({ teks: c.isi, oleh: saya.nama, waktu: c.waktu }))
    };
  }
  const keRujukan = (r, dari) => ({
    id: r.rujukan_id, nakesId: r.nakes_id, dari, ibu: r.nama_ibu, anak: r.nama_anak, usiaBulan: r.usia_bulan, kontak: r.kontak,
    poli: r.poli_tujuan, urgensi: r.urgensi, alasan: r.alasan, waktu: r.waktu, status: r.status
  });
  const keAkun = u => ({ id: u.user_id, email: u.email, role: u.role, nama: u.nama, jabatan: u.profesi || '', kelolaAturan: u.boleh_kelola_aturan, aktif: u.aktif, online: u.online });

  async function muatNakes(saya) {
    const [konsultasi, rujukan, variabel, aturan, teks, versi] = (await Promise.all([
      sb.from('konsultasi').select(KONSULTASI), sb.from('rujukan').select(), sb.from('variabel').select().order('var_kode'),
      sb.from('aturan').select().order('aturan_id'), sb.from('teks_rekomendasi').select(), sb.from('versi_aturan').select('versi').single()
    ])).map(cek);
    const rekomendasi = { ibu: {} };
    teks.forEach(t => { if (t.kode.startsWith('ibu.')) rekomendasi.ibu[t.kode.slice(4)] = t.isi; else rekomendasi[t.kode] = t.isi; });
    return {
      saya,
      konsultasi: konsultasi.map(k => keKonsultasi(k, saya)),
      rujukan: rujukan.map(r => keRujukan(r, saya.nama)),
      aturan: {
        versi: versi.versi, perantara: PERANTARA, rekomendasi,
        variabel: variabel.map(v => ({ id: v.var_kode, label: v.label, pertanyaan: v.pertanyaan, kelompok: v.kelompok, sumber: v.diisi_oleh })),
        aturan: aturan.map(r => ({ id: r.aturan_id, jika: r.jika, maka: r.maka, cf: r.cf_pakar, aktif: r.aktif }))
      }
    };
  }

  async function muatAdmin(saya) {
    const [akun, rujukan, sos] = (await Promise.all([
      sb.from('users').select().eq('role', 'nakes').order('nama'), sb.from('rujukan').select(), sb.from('sos').select('*,log_status_sos(status,waktu)')
    ])).map(cek);
    const nama = id => (akun.find(a => a.user_id === id) || { nama: 'Tenaga kesehatan' }).nama;
    return {
      saya,
      akun: akun.map(keAkun),
      rujukan: rujukan.map(r => keRujukan(r, nama(r.nakes_id))),
      sos: sos.map(s => ({
        id: s.sos_id, pasien: s.nama, kontak: s.kontak, kondisi: s.kondisi, alamat: s.alamat || 'Alamat belum diisi', desa: s.desa || '–',
        catatan: s.catatan, lat: s.lat, lng: s.lng, waktu: s.waktu, status: s.status, selesai: s.selesai, log: s.log_status_sos
      }))
    };
  }

  // Memuat ulang semua data akun ini. db.saya null berarti belum masuk, atau akunnya bukan nakes/admin yang aktif.
  async function load() {
    const ini = ++urutan;
    const { data: { session } } = await sb.auth.getSession();
    let baru = { saya: null };
    if (session) {
      const u = cek(await sb.from('users').select().eq('user_id', session.user.id).maybeSingle());
      const saya = u && keAkun(u);
      if (saya && saya.aktif && saya.role !== 'pasien') baru = await (saya.role === 'nakes' ? muatNakes : muatAdmin)(saya);
      else baru.ditolak = saya;
    }
    // Jawaban server yang lebih lama tidak boleh menimpa yang lebih baru.
    if (ini === urutan) db = baru;
  }

  const rpc = async (nama, isi) => cek(await sb.rpc(nama, isi));

  // Membuat akun, mengganti sandi, dan menghapus akun butuh kunci rahasia, jadi lewat Edge Function.
  async function kelolaAkun(isi) {
    const { error } = await sb.functions.invoke('kelola-akun', { body: isi });
    if (!error) return;
    const balasan = error.context && error.context.json ? await error.context.json().catch(() => null) : null;
    throw new Error((balasan && balasan.error) || 'Fungsi kelola-akun tidak bisa dihubungi. Pastikan sudah di-deploy.');
  }

  // Memanggil onUbah saat pasien mengirim cek, pesan, atau SOS, dan setiap kali koneksi tersambung lagi.
  function dengarkan(onUbah) {
    const kanal = sb.channel('web');
    ['konsultasi', 'pesan', 'sos'].forEach(table => kanal.on('postgres_changes', { event: '*', schema: 'public', table }, onUbah));
    kanal.subscribe(status => { if (status === 'SUBSCRIBED') onUbah(); });
  }

  return { load, cek, rpc, kelolaAkun, dengarkan, get db() { return db; } };
})();
