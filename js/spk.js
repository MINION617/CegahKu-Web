/* spk.js: hasil sistem pendukung keputusan. Forward chaining dan certainty factor dihitung di database
   (fungsi hitung_spk) saat pasien mengirim cek dan saat data ibu diubah, jadi website hanya menampilkan hasilnya.
   Kategori dari CF risiko stunting (RS): >= 0,80 tinggi, 0,50 sampai 0,79 sedang, < 0,50 rendah.
   Nilai CF dan kategori hanya dipakai di website tenaga kesehatan; orang tua menerima rekomendasi saja. */
const SPK = {
  hitung: k => k.spk,
  draf: k => k.spk.draf,
  risiko: k => ({ tinggi: 'merah', sedang: 'kuning', rendah: 'hijau' })[k.spk.kategori]
};
