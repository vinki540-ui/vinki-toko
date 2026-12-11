/* =========================================================
   VINKI TOKO - js/pengeluaran.js   (Update v3 - Tahap 3)
   Catat pengeluaran toko (listrik, sewa, gaji, ongkir, dll).
   - Laba BERSIH di Rekap Otomatis = laba penjualan - pengeluaran
   - Pengeluaran yang diambil dari laci otomatis mengurangi hitungan
     "seharusnya ada di laci" saat Tutup Kasir
   - Ringkasan per kategori, bulan ini dan bulan lalu
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const rp = (n) => App.rupiah(n);
  const esc = (t) => App.esc(t);
  const dua = (n) => String(n).padStart(2, '0');
  const PREFIX = 'keluar-';
  const KATEGORI = ['Belanja stok', 'Listrik & air', 'Sewa tempat', 'Gaji / upah', 'Ongkir / transport', 'Makan & minum', 'Peralatan', 'Lainnya'];
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const BLN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  let semua = [];

  /* ---------------- Alat bantu ---------------- */
  function minta(r) { return new Promise((ok, gagal) => { r.onsuccess = () => ok(r.result); r.onerror = () => gagal(r.error); }); }
  function idBaru() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function ymd(ms) { const d = new Date(ms); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); }
  function tglPendek(ms) { const d = new Date(ms); return d.getDate() + ' ' + BLN[d.getMonth()]; }
  function awalBulan(geser) { const d = new Date(); return new Date(d.getFullYear(), d.getMonth() + geser, 1).getTime(); }
  function namaBulan(geser) { const d = new Date(new Date().getFullYear(), new Date().getMonth() + geser, 1); return BULAN[d.getMonth()] + ' ' + d.getFullYear(); }
  function awalHari() { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime(); }

  async function muat() {
    const db = await DB.buka();
    const baris = await minta(db.transaction('pengaturan').objectStore('pengaturan').getAll(IDBKeyRange.bound(PREFIX, PREFIX + '\uffff')));
    semua = baris.map((b) => b.nilai).filter(Boolean).sort((a, b) => b.waktu - a.waktu);
    return semua;
  }
  async function simpan(x) { await DB.simpanSetelan(PREFIX + x.id, x); }
  async function hapus(id) {
    const db = await DB.buka();
    const tx = db.transaction('pengaturan', 'readwrite');
    tx.objectStore('pengaturan').delete(PREFIX + id);
    await new Promise((ok, gagal) => { tx.oncomplete = ok; tx.onerror = () => gagal(tx.error); });
    window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'pengaturan' } }));
  }
  const jumlahkan = (arr) => arr.reduce((s, x) => s + (Number(x.jumlah) || 0), 0);

  // Dipakai Rekap Otomatis
  async function total(dari, sampai) {
    await muat();
    return jumlahkan(semua.filter((x) => x.waktu >= dari && x.waktu <= sampai));
  }
  async function totalLaci(dari, sampai) {
    await muat();
    return jumlahkan(semua.filter((x) => x.dariLaci && x.waktu >= dari && x.waktu <= sampai));
  }

  /* ---------------- Gaya ---------------- */
  function pasangGaya() {
    if ($('#pgGaya')) return;
    const s = document.createElement('style');
    s.id = 'pgGaya';
    s.textContent =
      '.pg-isian{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit;margin-bottom:8px}' +
      '.pg-form label.pg-lbl{display:block;font-weight:700;font-size:14px;margin:10px 0 4px}' +
      '.pg-cek{display:flex;gap:10px;align-items:flex-start;font-size:14px;margin:6px 0 12px}.pg-cek input{margin-top:3px;width:18px;height:18px}' +
      '.pg-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}' +
      '.pg-grid div{background:rgba(220,38,38,.07);border-radius:12px;padding:10px 12px}' +
      '.pg-grid small{display:block;font-size:12px;opacity:.7}.pg-grid b{font-size:16px}' +
      '.pg-aksi{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.pg-aksi .btn{flex:1;white-space:nowrap}' +
      '.pg-baris{display:flex;justify-content:space-between;align-items:center;gap:10px;padding:10px 0;border-bottom:1px solid rgba(0,0,0,.08);font-size:14px}' +
      '.pg-baris small{display:block;opacity:.7;font-size:12px}' +
      '.pg-kat{margin:10px 0}.pg-kat .r{display:flex;justify-content:space-between;font-size:13px;margin-bottom:3px}' +
      '.pg-bar{height:8px;border-radius:99px;background:rgba(0,0,0,.08);overflow:hidden;margin-bottom:8px}.pg-bar i{display:block;height:100%;background:#dc2626;border-radius:99px}' +
      '.pg-geser{display:flex;gap:8px;margin-bottom:8px}.pg-geser button{flex:1}';
    document.head.appendChild(s);
  }

  /* ---------------- Form catat ---------------- */
  function formCatat() {
    App.modalUmum('Catat Pengeluaran',
      '<div class="pg-form">' +
      '<label class="pg-lbl">Jumlah (Rp)</label><input id="pgJumlah" class="pg-isian" type="number" inputmode="numeric" min="1" placeholder="0">' +
      '<label class="pg-lbl">Kategori</label><select id="pgKat" class="pg-isian">' + KATEGORI.map((k) => '<option>' + esc(k) + '</option>').join('') + '</select>' +
      '<label class="pg-lbl">Catatan (boleh kosong)</label><input id="pgCat" class="pg-isian" maxlength="60" placeholder="Misal: token listrik, beli plastik">' +
      '<label class="pg-lbl">Tanggal</label><input id="pgTgl" class="pg-isian" type="date" value="' + ymd(Date.now()) + '">' +
      '<label class="pg-cek"><input type="checkbox" id="pgLaci" checked><span>Uang diambil dari <b>laci kasir</b> (mengurangi hitungan uang di laci saat Tutup Kasir)</span></label>' +
      '<button class="btn utama penuh besar" id="pgSimpan" type="button">Simpan Pengeluaran</button></div>');
    $('#pgSimpan').addEventListener('click', async () => {
      const jumlah = Math.floor(Number($('#pgJumlah').value) || 0);
      if (jumlah <= 0) { App.toast('Isi jumlah pengeluaran', 'gagal'); return; }
      const tgl = $('#pgTgl').value || ymd(Date.now());
      const p = tgl.split('-').map(Number);
      const sekarang = new Date();
      const waktu = tgl === ymd(Date.now())
        ? Date.now()
        : new Date(p[0], p[1] - 1, p[2], 12, 0, 0).getTime();
      if (waktu > sekarang.getTime() + 864e5) { App.toast('Tanggal tidak boleh di masa depan', 'gagal'); return; }
      await simpan({
        id: idBaru(), waktu: waktu, jumlah: jumlah, kategori: $('#pgKat').value,
        catatan: $('#pgCat').value.trim(), dariLaci: $('#pgLaci').checked
      });
      App.toast('Pengeluaran ' + rp(jumlah) + ' tersimpan', 'sukses');
      App.tutupModal('modalUmum');
    });
    setTimeout(() => { const j = $('#pgJumlah'); if (j) j.focus(); }, 100);
  }

  /* ---------------- Riwayat ---------------- */
  async function bukaRiwayat(geser) {
    geser = geser || 0;
    await muat();
    const dari = awalBulan(geser), sampai = awalBulan(geser + 1) - 1;
    const daftar = semua.filter((x) => x.waktu >= dari && x.waktu <= sampai);
    const tot = jumlahkan(daftar);

    let h = '<div class="pg-geser"><button class="btn kecil ' + (geser === 0 ? 'utama' : '') + '" data-pg-g="0" type="button">' + esc(namaBulan(0)) + '</button>' +
      '<button class="btn kecil ' + (geser === -1 ? 'utama' : '') + '" data-pg-g="-1" type="button">' + esc(namaBulan(-1)) + '</button></div>';
    h += '<div class="pg-grid"><div><small>Total pengeluaran</small><b>' + rp(tot) + '</b></div><div><small>Jumlah catatan</small><b>' + daftar.length + '</b></div></div>';

    if (daftar.length) {
      const perKat = {};
      daftar.forEach((x) => { perKat[x.kategori] = (perKat[x.kategori] || 0) + x.jumlah; });
      const urut = Object.entries(perKat).sort((a, b) => b[1] - a[1]);
      h += '<div class="pg-kat">' + urut.map(([k, v]) => '<div class="r"><span>' + esc(k) + '</span><b>' + rp(v) + '</b></div><div class="pg-bar"><i style="width:' + Math.max(4, Math.round(v / tot * 100)) + '%"></i></div>').join('') + '</div>';
      h += daftar.map((x) => '<div class="pg-baris"><div><b>' + esc(x.kategori) + '</b><small>' + tglPendek(x.waktu) + (x.catatan ? ' &middot; ' + esc(x.catatan) : '') + (x.dariLaci ? ' &middot; dari laci' : '') + '</small></div>' +
        '<div style="text-align:right"><b>' + rp(x.jumlah) + '</b><br><button class="btn kecil bahaya" data-pg-h="' + esc(x.id) + '" type="button" style="margin-top:4px">Hapus</button></div></div>').join('');
    } else {
      h += '<p style="text-align:center;padding:14px 0;opacity:.75">Belum ada pengeluaran di bulan ini.</p>';
    }
    h += '<button class="btn utama penuh" id="pgTambah" type="button" style="margin-top:12px">+ Catat Pengeluaran</button>';
    App.modalUmum('Riwayat Pengeluaran', h);
    document.querySelectorAll('[data-pg-g]').forEach((b) => b.addEventListener('click', () => bukaRiwayat(Number(b.dataset.pgG))));
    $('#pgTambah').addEventListener('click', formCatat);
    document.querySelectorAll('[data-pg-h]').forEach((b) => b.addEventListener('click', async () => {
      const ya = await App.konfirmasi('Hapus catatan pengeluaran ini?');
      if (!ya) return;
      await hapus(b.dataset.pgH);
      bukaRiwayat(geser);
    }));
  }

  /* ---------------- Kartu di Beranda ---------------- */
  function siapkanKartu() {
    if ($('#pgKartu')) return;
    const hal = $('#hal-beranda');
    if (!hal) return;
    const k = document.createElement('div');
    k.id = 'pgKartu';
    k.className = 'kartu';
    k.style.marginBottom = '14px';
    const acuan = $('#pmKartu') || $('#plKartu') || $('#rkBeranda');
    if (acuan && acuan.parentNode) acuan.parentNode.insertBefore(k, acuan.nextSibling);
    else hal.appendChild(k);
  }

  async function gambarKartu() {
    const el = $('#pgKartu');
    if (!el) return;
    await muat();
    const hari = jumlahkan(semua.filter((x) => x.waktu >= awalHari()));
    const bulan = jumlahkan(semua.filter((x) => x.waktu >= awalBulan(0)));
    let laba = null;
    try {
      const daftarTrx = await DB.transaksiRentang(awalBulan(0), Date.now());
      laba = daftarTrx.reduce((s, t) => s + (t.items || []).reduce((a, i) => a + ((Number(i.harga) || 0) - (Number(i.hargaBeli) || 0)) * (Number(i.jumlah) || 0), 0) - (Number(t.diskon) || 0), 0);
    } catch (e) { laba = null; }

    let h = '<div class="kartu-kepala"><h2>&#128184; Pengeluaran Toko</h2></div>' +
      '<div class="pg-grid"><div><small>Hari ini</small><b>' + rp(hari) + '</b></div><div><small>' + esc(namaBulan(0)) + '</small><b>' + rp(bulan) + '</b></div></div>';
    if (laba !== null) {
      const bersih = laba - bulan;
      h += '<div style="font-size:14px;margin:4px 0 8px">Laba bersih bulan ini: <b style="color:' + (bersih >= 0 ? '#16a34a' : '#dc2626') + '">' + rp(bersih) + '</b>' +
        '<small style="display:block;opacity:.7;font-size:12px">Laba penjualan ' + rp(laba) + ' dikurangi pengeluaran ' + rp(bulan) + '</small></div>';
    }
    h += '<div class="pg-aksi"><button class="btn utama" id="pgCatat" type="button">+ Catat Pengeluaran</button><button class="btn" id="pgRiwayat" type="button">Riwayat</button></div>';
    el.innerHTML = h;
    $('#pgCatat').addEventListener('click', formCatat);
    $('#pgRiwayat').addEventListener('click', () => bukaRiwayat(0));
  }

  /* ---------------- Mulai ---------------- */
  let jadwal = null;
  function jadwalkan() { clearTimeout(jadwal); jadwal = setTimeout(gambarKartu, 500); }

  function mulai() {
    pasangGaya();
    siapkanKartu();
    gambarKartu();
    window.addEventListener('db-berubah', (e) => {
      const st = e && e.detail && e.detail.store;
      if (st === 'pengaturan' || st === 'transaksi' || st === 'semua') jadwalkan();
    });
    window.Pengeluaran = { total: total, totalLaci: totalLaci };
  }

  App.siap.then(mulai);
})();