/* VINKI TOKO - api/sinkron.js
   Menerima ringkasan rekap dari HP kasir (hanya teks rekap, bukan seluruh data). */
const { db, siapkan, bacaBody, cekKunci, normalNomor } = require('./_lib');

const JENIS = ['harian', 'mingguan', 'bulanan'];

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return res.status(405).json({ ok: false, pesan: 'Hanya POST' });
    const id = cekKunci(req);
    if (!id) return res.status(401).json({ ok: false, pesan: 'Kode rahasia toko salah' });

    const body = bacaBody(req);
    const tujuan = normalNomor(body.tujuan || '');
    const aktif = body.aktif === true;
    const items = Array.isArray(body.items) ? body.items.slice(0, 20) : [];

    await siapkan();
    const q = db();
    await q`insert into toko_setelan (id, tujuan, aktif, diperbarui) values (${id}, ${tujuan}, ${aktif}, now())
            on conflict (id) do update set tujuan = excluded.tujuan, aktif = excluded.aktif, diperbarui = now()`;

    let tersimpan = 0;
    for (const it of items) {
      const jenis = String(it && it.jenis);
      const periode = String(it && it.periode);
      const teks = String((it && it.teks) || '');
      if (!JENIS.includes(jenis) || !/^\d{4}-\d{2}-\d{2}$/.test(periode) || !teks || teks.length > 6000) continue;
      await q`insert into toko_rekap (id, jenis, periode, teks, diperbarui) values (${id}, ${jenis}, ${periode}, ${teks}, now())
              on conflict (id, jenis, periode) do update set teks = excluded.teks, diperbarui = now()`;
      tersimpan++;
    }
    return res.status(200).json({ ok: true, tersimpan: tersimpan, waktu: Date.now() });
  } catch (e) {
    console.error('sinkron gagal', e);
    return res.status(500).json({ ok: false, pesan: String(e.message || e) });
  }
};