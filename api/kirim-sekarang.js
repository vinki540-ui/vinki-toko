/* VINKI TOKO - api/kirim-sekarang.js
   Tombol "Tes kirim sekarang" di aplikasi: kirim rekap yang sedang berjalan ke WA. */
const { db, siapkan, bacaBody, cekKunci, periodeSekarang, kirimRekapToko } = require('./_lib');

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, pesan: 'Hanya POST' });
    const id = cekKunci(req);
    if (!id) return res.status(401).json({ ok: false, pesan: 'Kode rahasia toko salah' });
    const jenis = String(bacaBody(req).jenis || 'harian');
    if (!['harian', 'mingguan', 'bulanan'].includes(jenis)) return res.status(400).json({ ok: false, pesan: 'Jenis rekap salah' });

    await siapkan();
    const q = db();
    const baris = await q`select tujuan from toko_setelan where id = ${id}`;
    if (!baris.length || !baris[0].tujuan) return res.status(400).json({ ok: false, pesan: 'Nomor WA pemilik belum tersinkron. Isi nomornya lalu tekan Simpan & Sinkron.' });

    const p = periodeSekarang();
    const hasil = await kirimRekapToko(id, baris[0].tujuan, jenis, p[jenis], true);
    const ok = hasil.hasil === 'terkirim';
    return res.status(ok ? 200 : 502).json({ ok: ok, hasil: hasil.hasil });
  } catch (e) {
    console.error('kirim-sekarang gagal', e);
    return res.status(500).json({ ok: false, pesan: String(e.message || e) });
  }
};