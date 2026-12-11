/* VINKI TOKO - api/cron-rekap.js
   Dijalankan Vercel Cron tiap hari jam 21.00 WIB (14.00 UTC).
   Mengirim rekap harian lewat Fonnte. Hari Minggu ditambah mingguan,
   akhir bulan ditambah bulanan. */
const { db, siapkan, periodeSekarang, kirimRekapToko } = require('./_lib');

module.exports = async (req, res) => {
  try {
    const rahasia = process.env.CRON_SECRET;
    if (!rahasia) return res.status(500).json({ ok: false, pesan: 'CRON_SECRET belum diisi di Vercel' });
    if (req.headers.authorization !== 'Bearer ' + rahasia) return res.status(401).json({ ok: false, pesan: 'Tidak diizinkan' });

    await siapkan();
    const q = db();
    const p = periodeSekarang();
    const toko = await q`select id, tujuan from toko_setelan where aktif = true and tujuan <> ''`;

    const hasil = [];
    for (const t of toko) {
      const daftar = [['harian', p.harian]];
      if (p.hariMinggu) daftar.push(['mingguan', p.mingguan]);
      if (p.akhirBulan) daftar.push(['bulanan', p.bulanan]);
      for (const [jenis, periode] of daftar) {
        hasil.push(await kirimRekapToko(t.id, t.tujuan, jenis, periode, false));
      }
    }
    // bersihkan data lama
    await q`delete from toko_rekap where diperbarui < now() - interval '90 days'`;
    await q`delete from toko_terkirim where waktu < now() - interval '90 days'`;
    return res.status(200).json({ ok: true, toko: toko.length, hasil: hasil });
  } catch (e) {
    console.error('cron gagal', e);
    return res.status(500).json({ ok: false, pesan: String(e.message || e) });
  }
};