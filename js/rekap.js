/* =========================================================
   VINKI TOKO - js/rekap.js   (Update v2 - Tahap 1)
   1) Rekap otomatis: harian, mingguan, bulanan
   2) Tutup kasir (hitung uang di laci, cari selisih)
   3) Asisten Toko (saran otomatis dari data penjualan)
   Semua jalan offline, datanya dari database di HP.
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const dua = (n) => String(n).padStart(2, '0');
  const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
  const BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
  const BULAN_PENDEK = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const rp = (n) => App.rupiah(n);
  const esc = (t) => App.esc(t);
  const MS_HARI = 86400000;

  let tabAktif = 'harian';   // harian | mingguan | bulanan
  let geser = 0;             // 0 = berjalan, -1 = periode sebelumnya
  let sedangMuat = false;
  let ulang = false;

  /* ---------------- Tanggal ---------------- */
  function awalHari(ms) { const d = new Date(ms); d.setHours(0, 0, 0, 0); return d.getTime(); }
  function tambahHari(ms, n) { const d = new Date(ms); d.setDate(d.getDate() + n); return d.getTime(); }
  function awalMinggu(ms) {
    const d = new Date(awalHari(ms));
    d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); // minggu mulai hari Senin
    return d.getTime();
  }
  function awalBulan(ms, n) { const d = new Date(ms); return new Date(d.getFullYear(), d.getMonth() + (n || 0), 1).getTime(); }
  function ymd(ms) { const d = new Date(ms); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); }
  function jam(ms) { const d = new Date(ms); return dua(d.getHours()) + ':' + dua(d.getMinutes()); }
  function tglPendek(ms) { const d = new Date(ms); return d.getDate() + ' ' + BULAN_PENDEK[d.getMonth()]; }

  // Periode: jenis = harian | mingguan | bulanan, g = 0 (sekarang) atau -1 (sebelumnya)
  function periode(jenis, g) {
    const sekarang = Date.now();
    let dari, sampai, label, nama;
    if (jenis === 'harian') {
      dari = tambahHari(awalHari(sekarang), g);
      sampai = tambahHari(dari, 1) - 1;
      const d = new Date(dari);
      label = HARI[d.getDay()] + ', ' + d.getDate() + ' ' + BULAN[d.getMonth()] + ' ' + d.getFullYear();
      nama = g === 0 ? 'hari ini' : 'kemarin';
    } else if (jenis === 'mingguan') {
      dari = tambahHari(awalMinggu(sekarang), 7 * g);
      sampai = tambahHari(dari, 7) - 1;
      label = tglPendek(dari) + ' - ' + tglPendek(sampai) + ' ' + new Date(sampai).getFullYear();
      nama = g === 0 ? 'minggu ini' : 'minggu lalu';
    } else {
      dari = awalBulan(sekarang, g);
      sampai = awalBulan(sekarang, g + 1) - 1;
      const d = new Date(dari);
      label = BULAN[d.getMonth()] + ' ' + d.getFullYear();
      nama = g === 0 ? 'bulan ini' : 'bulan lalu';
    }
    return { jenis: jenis, geser: g, dari: dari, sampai: sampai, label: label, nama: nama };
  }

  /* ---------------- Hitung ringkasan ---------------- */
  function ringkas(daftar) {
    const r = { omset: 0, laba: 0, jml: daftar.length, pcs: 0, metode: { tunai: 0, qris: 0, transfer: 0, kasbon: 0 }, produk: {}, perHari: {}, perJam: [] };
    for (let i = 0; i < 24; i++) r.perJam.push(0);
    daftar.forEach((t) => {
      const total = Number(t.total) || 0;
      r.omset += total;
      let laba = -(Number(t.diskon) || 0);
      (t.items || []).forEach((it) => {
        const q = Number(it.jumlah) || 0;
        r.pcs += q;
        laba += ((Number(it.harga) || 0) - (Number(it.hargaBeli) || 0)) * q;
        const p = r.produk[it.nama] || (r.produk[it.nama] = { nama: it.nama, qty: 0, omset: 0, id: it.produkId });
        p.qty += q;
        p.omset += Number(it.subtotal) || 0;
      });
      r.laba += laba;
      const m = r.metode[t.metode] === undefined ? 'tunai' : t.metode;
      r.metode[m] += total;
      const k = ymd(t.tanggal);
      r.perHari[k] = (r.perHari[k] || 0) + total;
      r.perJam[new Date(t.tanggal).getHours()] += 1;
    });
    r.terlaris = Object.keys(r.produk).map((k) => r.produk[k]).sort((a, b) => b.qty - a.qty).slice(0, 5);
    return r;
  }

  async function ambilRingkas(p) {
    const daftar = await DB.transaksiRentang(p.dari, p.sampai);
    const rr = ringkas(daftar); rr.keluar = window.Pengeluaran ? await Pengeluaran.total(p.dari, p.sampai) : 0; rr.keluarLaci = window.Pengeluaran ? await Pengeluaran.totalLaci(p.dari, p.sampai) : 0; return rr;
  }

  function banding(a, b, pembanding) {
    if (!b || b <= 0) return a > 0 ? '<span class="rk-naik">Baru mulai ramai</span>' : '';
    const pct = Math.round(((a - b) / b) * 100);
    if (pct === 0) return '<span class="rk-datar">Sama dengan ' + pembanding + '</span>';
    return pct > 0
      ? '<span class="rk-naik">&#9650; ' + pct + '% lebih tinggi dari ' + pembanding + '</span>'
      : '<span class="rk-turun">&#9660; ' + Math.abs(pct) + '% lebih rendah dari ' + pembanding + '</span>';
  }
  function bandingTeks(a, b, pembanding) {
    if (!b || b <= 0) return '';
    const pct = Math.round(((a - b) / b) * 100);
    if (pct === 0) return 'Sama dengan ' + pembanding;
    return (pct > 0 ? 'Naik ' : 'Turun ') + Math.abs(pct) + '% dari ' + pembanding;
  }
  function hariTersibuk(r) {
    let best = null;
    Object.keys(r.perHari).forEach((k) => { if (!best || r.perHari[k] > r.perHari[best]) best = k; });
    if (!best) return null;
    const p = best.split('-');
    const d = new Date(+p[0], +p[1] - 1, +p[2]);
    return { teks: HARI[d.getDay()] + ' ' + d.getDate() + ' ' + BULAN_PENDEK[d.getMonth()], omset: r.perHari[best] };
  }

  /* ---------------- Tutup kasir: baca simpanan ---------------- */
  async function ambilTutup(ms) { return DB.ambilSetelan('tutup-' + ymd(ms), null); }

  /* ---------------- Teks WhatsApp ---------------- */
  function namaToko() { return (App.setelan && App.setelan.namaToko) || 'Vinki Toko'; }

  function teksRekap(p, r, sebelum, tutup) {
    const judul = { harian: 'REKAP HARIAN', mingguan: 'REKAP MINGGUAN', bulanan: 'REKAP BULANAN' }[p.jenis];
    const pembanding = { harian: 'hari sebelumnya', mingguan: 'minggu sebelumnya', bulanan: 'bulan sebelumnya' }[p.jenis];
    let t = '*' + judul + ' - ' + namaToko() + '*\n' + p.label + '\n\n';
    t += 'Omset: ' + rp(r.omset) + '\n';
    t += 'Laba: ' + rp(r.laba) + '\n'; if (r.keluar) t += 'Pengeluaran: ' + rp(r.keluar) + '\nLaba bersih: ' + rp(r.laba - r.keluar) + '\n';
    t += 'Transaksi: ' + r.jml + '\n';
    t += 'Barang terjual: ' + r.pcs + ' pcs\n';
    const b = bandingTeks(r.omset, sebelum ? sebelum.omset : 0, pembanding);
    if (b) t += b + '\n';
    t += '\nTunai: ' + rp(r.metode.tunai) + '\nQRIS: ' + rp(r.metode.qris) + '\nTransfer: ' + rp(r.metode.transfer) + '\n' + (r.metode.kasbon ? 'Kasbon (belum dibayar): ' + rp(r.metode.kasbon) + '\n' : '');
    if (r.terlaris.length) {
      t += '\nTerlaris:\n';
      r.terlaris.slice(0, 3).forEach((x, i) => { t += (i + 1) + '. ' + x.nama + ' (' + x.qty + ' pcs)\n'; });
    }
    if (p.jenis !== 'harian') {
      const h = hariTersibuk(r);
      if (h) t += '\nHari paling ramai: ' + h.teks + ' (' + rp(h.omset) + ')\n';
    }
    if (tutup) {
      t += '\nTutup kasir: uang di laci ' + rp(tutup.fisik) + ', ' + (tutup.selisih === 0 ? 'pas, tidak ada selisih' : 'selisih ' + rp(tutup.selisih)) + '\n';
    }
    t += '\n_Dikirim dari Vinki Toko_';
    return t;
  }

  async function nomorWa() {
    const no = await DB.ambilSetelan('waPemilik', '');
    return String(no || '').replace(/\D/g, '');
  }
  function normalNomor(no) {
    no = String(no || '').replace(/\D/g, '');
    if (no.startsWith('0')) no = '62' + no.slice(1);
    return no;
  }
  async function kirimWa(teks) {
    const no = normalNomor(await nomorWa());
    const url = 'https://wa.me/' + no + '?text=' + encodeURIComponent(teks);
    window.open(url, '_blank');
  }

  async function aturNomorWa() {
    const lama = await DB.ambilSetelan('waPemilik', '');
    App.modalUmum('Nomor WhatsApp Pemilik',
      '<p style="margin-bottom:10px;color:var(--teks-pudar);font-size:14px">Rekap akan dikirim ke nomor ini. Kosongkan kalau mau pilih kontak sendiri tiap kali kirim.</p>' +
      '<input id="rkNoWa" type="tel" inputmode="numeric" placeholder="08xxxxxxxxxx" value="' + esc(lama) + '" style="width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.15);font-size:16px">' +
      '<button class="btn utama penuh" id="rkSimpanWa" style="margin-top:12px">Simpan</button>');
    $('#rkSimpanWa').addEventListener('click', async () => {
      await DB.simpanSetelan('waPemilik', $('#rkNoWa').value.trim());
      App.tutupModal('modalUmum');
      App.toast('Nomor WA pemilik tersimpan', 'sukses');
    });
  }

  /* ---------------- Gaya ---------------- */
  function pasangGaya() {
    if ($('#rkGaya')) return;
    const s = document.createElement('style');
    s.id = 'rkGaya';
    s.textContent =
      '.rk-wadah{display:grid;gap:12px;margin-bottom:14px}' +
      '.rk-tab{display:flex;gap:6px;background:rgba(0,0,0,.06);padding:4px;border-radius:12px;margin-bottom:10px}' +
      '.rk-tab button{flex:1;border:0;background:transparent;padding:9px 6px;border-radius:9px;font-weight:700;font-size:14px;color:inherit;cursor:pointer}' +
      '.rk-tab button.aktif{background:var(--utama,#4f46e5);color:#fff}' +
      '.rk-geser{display:flex;gap:8px;margin:0 0 10px}' +
      '.rk-geser button{border:1px solid rgba(0,0,0,.15);background:transparent;border-radius:999px;padding:5px 12px;font-size:13px;font-weight:600;color:inherit;cursor:pointer}' +
      '.rk-geser button.aktif{background:rgba(79,70,229,.12);border-color:var(--utama,#4f46e5);color:var(--utama,#4f46e5)}' +
      '.rk-judul{font-weight:800;font-size:15px;margin-bottom:8px}' +
      '.rk-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:8px}' +
      '.rk-grid div{background:rgba(79,70,229,.07);border-radius:12px;padding:10px 12px}' +
      '.rk-grid small{display:block;font-size:12px;opacity:.7}' +
      '.rk-grid b{font-size:16px}' +
      '.rk-naik{color:#16a34a;font-weight:700;font-size:13px}.rk-turun{color:#dc2626;font-weight:700;font-size:13px}.rk-datar{opacity:.7;font-size:13px}' +
      '.rk-baris{font-size:13px;margin:6px 0;opacity:.85}' +
      '.rk-list{margin:6px 0 0;padding-left:20px;font-size:14px}' +
      '.rk-aksi{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}' +
      '.rk-aksi .btn{flex:1;white-space:nowrap}' +
      '.rk-link{background:none;border:0;color:var(--utama,#4f46e5);font-size:13px;font-weight:600;padding:8px 0 0;cursor:pointer}' +
      '.rk-tips{list-style:none;margin:0;padding:0;display:grid;gap:8px}' +
      '.rk-tips li{background:rgba(245,158,11,.1);border-left:4px solid #f59e0b;border-radius:10px;padding:10px 12px;font-size:14px;line-height:1.4}' +
      '.rk-tips li.baik{background:rgba(22,163,74,.1);border-left-color:#16a34a}' +
      '.rk-tips li.merah{background:rgba(220,38,38,.09);border-left-color:#dc2626}' +
      '.rk-form label{display:block;font-weight:700;font-size:14px;margin:12px 0 4px}' +
      '.rk-form input{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.15);font-size:16px}' +
      '.rk-hasil{margin-top:12px;border-radius:14px;padding:12px 14px;background:rgba(79,70,229,.07);font-size:14px}' +
      '.rk-hasil div{display:flex;justify-content:space-between;gap:10px;margin:4px 0}' +
      '.rk-hasil .besar{font-size:18px;font-weight:800}' +
      '.rk-pas{color:#16a34a}.rk-kurang{color:#dc2626}.rk-lebih{color:#d97706}';
    document.head.appendChild(s);
  }

  /* ---------------- Kerangka di Beranda ---------------- */
  function siapkanWadah() {
    let w = $('#rkBeranda');
    if (w) return w;
    const hal = $('#hal-beranda');
    if (!hal) return null;
    w = document.createElement('div');
    w.id = 'rkBeranda';
    w.className = 'rk-wadah';
    w.innerHTML = '<div class="kartu" id="rkKartuRekap"></div><div class="kartu" id="rkKartuTutup"></div><div class="kartu" id="rkKartuAsisten"></div>';
    const sapaan = $('.sapaan', hal);
    if (sapaan && sapaan.nextSibling) hal.insertBefore(w, sapaan.nextSibling);
    else hal.appendChild(w);
    return w;
  }

  /* ---------------- Kartu rekap ---------------- */
  async function gambarRekap() {
    const el = $('#rkKartuRekap');
    if (!el) return;
    const p = periode(tabAktif, geser);
    const pb = periode(tabAktif, geser - 1);
    const [r, rb] = await Promise.all([ambilRingkas(p), ambilRingkas(pb)]);
    const pembanding = { harian: 'hari sebelumnya', mingguan: 'minggu sebelumnya', bulanan: 'bulan sebelumnya' }[tabAktif];
    const tutup = tabAktif === 'harian' ? await ambilTutup(p.dari) : null;

    let h = '<div class="kartu-kepala"><h2>&#128202; Rekap Otomatis</h2></div>';
    h += '<div class="rk-tab">' + ['harian', 'mingguan', 'bulanan'].map((j) =>
      '<button data-rk-tab="' + j + '" class="' + (j === tabAktif ? 'aktif' : '') + '">' + { harian: 'Harian', mingguan: 'Mingguan', bulanan: 'Bulanan' }[j] + '</button>').join('') + '</div>';
    h += '<div class="rk-geser"><button data-rk-geser="0" class="' + (geser === 0 ? 'aktif' : '') + '">' + periode(tabAktif, 0).nama + '</button>' +
      '<button data-rk-geser="-1" class="' + (geser === -1 ? 'aktif' : '') + '">' + periode(tabAktif, -1).nama + '</button></div>';
    h += '<div class="rk-judul">' + esc(p.label) + '</div>';
    if (!r.jml) {
      h += '<p class="rk-baris">Belum ada transaksi di periode ini.</p>';
    } else {
      h += '<div class="rk-grid">' +
        '<div><small>Omset</small><b>' + rp(r.omset) + '</b></div>' +
        '<div><small>Laba</small><b>' + rp(r.laba) + '</b></div>' +
        '<div><small>Transaksi</small><b>' + r.jml + '</b></div>' +
        '<div><small>Barang terjual</small><b>' + r.pcs + ' pcs</b></div></div>';
      h += '<div>' + banding(r.omset, rb.omset, pembanding) + '</div>'; if (r.keluar) h += '<div class="rk-baris">Pengeluaran ' + rp(r.keluar) + ' &middot; <b>Laba bersih ' + rp(r.laba - r.keluar) + '</b></div>';
      h += '<div class="rk-baris">Tunai ' + rp(r.metode.tunai) + ' &middot; QRIS ' + rp(r.metode.qris) + ' &middot; Transfer ' + rp(r.metode.transfer) + (r.metode.kasbon ? ' &middot; Kasbon ' + rp(r.metode.kasbon) : '') + '</div>';
      if (tabAktif !== 'harian') {
        const ht = hariTersibuk(r);
        if (ht) h += '<div class="rk-baris">Hari paling ramai: <b>' + esc(ht.teks) + '</b> (' + rp(ht.omset) + ')</div>';
      }
      if (tutup) {
        h += '<div class="rk-baris">Tutup kasir ' + esc(jam(tutup.waktu)) + ': ' +
          (tutup.selisih === 0 ? '<b class="rk-pas">uang pas</b>' : '<b class="' + (tutup.selisih < 0 ? 'rk-kurang' : 'rk-lebih') + '">selisih ' + rp(tutup.selisih) + '</b>') + '</div>';
      }
      if (r.terlaris.length) {
        h += '<ol class="rk-list">' + r.terlaris.slice(0, 3).map((x) => '<li>' + esc(x.nama) + ' <small>(' + x.qty + ' pcs)</small></li>').join('') + '</ol>';
      }
    }
    h += '<div class="rk-aksi"><button class="btn hijau kecil" data-rk="wa"' + (r.jml ? '' : ' disabled') + '>Kirim ke WhatsApp</button>' +
      '<button class="btn kecil" data-rk="lap">Unduh Excel / PDF</button></div>';
    h += '<button class="rk-link" data-rk="nomor">Atur nomor WA pemilik</button>';
    el.innerHTML = h;

    el.querySelectorAll('[data-rk-tab]').forEach((b) => b.addEventListener('click', () => { tabAktif = b.dataset.rkTab; geser = 0; gambarRekap(); }));
    el.querySelectorAll('[data-rk-geser]').forEach((b) => b.addEventListener('click', () => { geser = Number(b.dataset.rkGeser); gambarRekap(); }));
    el.querySelector('[data-rk="wa"]').addEventListener('click', () => kirimWa(teksRekap(p, r, rb, tutup)));
    el.querySelector('[data-rk="lap"]').addEventListener('click', () => App.pindah('laporan'));
    el.querySelector('[data-rk="nomor"]').addEventListener('click', aturNomorWa);
  }

  /* ---------------- Tutup kasir ---------------- */
  async function gambarTutup() {
    const el = $('#rkKartuTutup');
    if (!el) return;
    const t = await ambilTutup(Date.now());
    let info;
    if (t) {
      info = 'Sudah tutup kasir jam ' + esc(jam(t.waktu)) + '. ' +
        (t.selisih === 0 ? '<b class="rk-pas">Uang pas &#10003;</b>' : '<b class="' + (t.selisih < 0 ? 'rk-kurang' : 'rk-lebih') + '">Selisih ' + rp(t.selisih) + '</b>');
    } else {
      info = 'Belum tutup kasir hari ini. Hitung uang di laci untuk cek ada selisih atau tidak.';
    }
    el.innerHTML = '<div class="kartu-kepala"><h2>&#128274; Tutup Kasir</h2></div>' +
      '<p class="rk-baris" style="margin-top:0">' + info + '</p>' +
      '<div class="rk-aksi"><button class="btn utama" data-rk="tutup">' + (t ? 'Hitung Ulang' : 'Tutup Kasir Hari Ini') + '</button>' +
      '<button class="btn" data-rk="riwayatTutup">Riwayat</button></div>';
    el.querySelector('[data-rk="tutup"]').addEventListener('click', bukaFormTutup);
    el.querySelector('[data-rk="riwayatTutup"]').addEventListener('click', bukaRiwayatTutup);
  }

  async function bukaFormTutup() {
    const p = periode('harian', 0);
    const r = await ambilRingkas(p);
    const modalLama = Number(await DB.ambilSetelan('modalLaci', 0)) || 0;
    const tunai = r.metode.tunai - (r.keluarLaci || 0) + (window.Kasbon ? await Kasbon.pelunasanTunaiHari(p.dari) : 0);
    App.modalUmum('Tutup Kasir - ' + p.label,
      '<div class="rk-form">' +
      '<label>Uang modal awal di laci (Rp)</label><input id="rkModal" type="number" inputmode="numeric" min="0" value="' + modalLama + '">' +
      '<label>Uang tunai yang ada di laci sekarang (Rp)</label><input id="rkFisik" type="number" inputmode="numeric" min="0" placeholder="Hitung uang di laci, lalu isi">' +
      '<label>Catatan (boleh kosong)</label><input id="rkCatatan" type="text" maxlength="80" placeholder="Misal: ada kembalian kurang">' +
      '<div class="rk-hasil">' +
      '<div><span>Tunai hari ini (jualan - pengeluaran laci)</span><b>' + rp(tunai) + '</b></div>' +
      '<div><span>Seharusnya ada di laci</span><b id="rkSeharusnya">' + rp(modalLama + tunai) + '</b></div>' +
      '<div class="besar"><span>Selisih</span><b id="rkSelisih">-</b></div>' +
      '</div>' +
      '<button class="btn utama penuh besar" id="rkSimpanTutup" style="margin-top:14px">Simpan Tutup Kasir</button></div>');

    const hitung = () => {
      const modal = Number($('#rkModal').value) || 0;
      const fisik = $('#rkFisik').value === '' ? null : Number($('#rkFisik').value);
      const seharusnya = modal + tunai;
      $('#rkSeharusnya').textContent = rp(seharusnya);
      const out = $('#rkSelisih');
      if (fisik === null) { out.textContent = '-'; out.className = ''; return null; }
      const sel = fisik - seharusnya;
      out.textContent = sel === 0 ? 'Pas, tidak ada selisih' : (sel < 0 ? 'Kurang ' : 'Lebih ') + rp(Math.abs(sel));
      out.className = sel === 0 ? 'rk-pas' : (sel < 0 ? 'rk-kurang' : 'rk-lebih');
      return sel;
    };
    $('#rkModal').addEventListener('input', hitung);
    $('#rkFisik').addEventListener('input', hitung);

    $('#rkSimpanTutup').addEventListener('click', async () => {
      const sel = hitung();
      if (sel === null) { App.toast('Isi dulu uang tunai di laci', 'gagal'); return; }
      const modal = Number($('#rkModal').value) || 0;
      const fisik = Number($('#rkFisik').value) || 0;
      const data = {
        tanggal: ymd(Date.now()), waktu: Date.now(), modal: modal, tunai: tunai, seharusnya: modal + tunai,
        fisik: fisik, selisih: sel, catatan: $('#rkCatatan').value.trim(), omset: r.omset, laba: r.laba, jml: r.jml
      };
      await DB.simpanSetelan('tutup-' + data.tanggal, data);
      await DB.simpanSetelan('modalLaci', modal);
      App.toast('Tutup kasir tersimpan', 'sukses');
      const ringkasTeks = '*TUTUP KASIR - ' + namaToko() + '*\n' + p.label + '\n\n' +
        'Omset: ' + rp(r.omset) + '\nTransaksi: ' + r.jml + '\n' +
        'Modal awal: ' + rp(modal) + '\nTunai masuk: ' + rp(tunai) + '\nSeharusnya di laci: ' + rp(modal + tunai) + '\nUang di laci: ' + rp(fisik) + '\n' +
        (sel === 0 ? 'Hasil: PAS, tidak ada selisih' : 'Hasil: ' + (sel < 0 ? 'KURANG ' : 'LEBIH ') + rp(Math.abs(sel))) +
        (data.catatan ? '\nCatatan: ' + data.catatan : '') + '\n\n_Dikirim dari Vinki Toko_';
      App.modalUmum('Tutup Kasir Tersimpan',
        '<div class="rk-hasil"><div><span>Seharusnya</span><b>' + rp(modal + tunai) + '</b></div><div><span>Uang di laci</span><b>' + rp(fisik) + '</b></div>' +
        '<div class="besar"><span>Selisih</span><b class="' + (sel === 0 ? 'rk-pas' : sel < 0 ? 'rk-kurang' : 'rk-lebih') + '">' + (sel === 0 ? 'Pas' : rp(sel)) + '</b></div></div>' +
        '<div class="rk-aksi"><button class="btn hijau" id="rkKirimTutup">Kirim ke WhatsApp</button><button class="btn" id="rkOkTutup">Selesai</button></div>');
      $('#rkKirimTutup').addEventListener('click', () => kirimWa(ringkasTeks));
      $('#rkOkTutup').addEventListener('click', () => App.tutupModal('modalUmum'));
      segarkan();
    });
  }

  async function bukaRiwayatTutup() {
    const baris = [];
    for (let i = 0; i < 14; i++) {
      const ms = tambahHari(awalHari(Date.now()), -i);
      const t = await ambilTutup(ms);
      if (t) baris.push(t);
    }
    let h;
    if (!baris.length) {
      h = '<p style="text-align:center;padding:18px 0;opacity:.7">Belum ada riwayat tutup kasir.</p>';
    } else {
      h = '<div class="rk-hasil">' + baris.map((t) => {
        const d = t.tanggal.split('-');
        return '<div><span>' + (+d[2]) + ' ' + BULAN_PENDEK[+d[1] - 1] + ' &middot; omset ' + rp(t.omset) + '</span><b class="' + (t.selisih === 0 ? 'rk-pas' : t.selisih < 0 ? 'rk-kurang' : 'rk-lebih') + '">' + (t.selisih === 0 ? 'Pas' : rp(t.selisih)) + '</b></div>';
      }).join('') + '</div>';
    }
    App.modalUmum('Riwayat Tutup Kasir (14 hari)', h);
  }

  /* ---------------- Asisten Toko ---------------- */
  async function gambarAsisten() {
    const el = $('#rkKartuAsisten');
    if (!el) return;
    const sekarang = Date.now();
    const dari30 = tambahHari(awalHari(sekarang), -29);
    const [semua, produk] = await Promise.all([DB.transaksiRentang(dari30, sekarang), DB.semuaProduk()]);
    const tips = [];

    if (semua.length < 5) {
      tips.push({ k: 'baik', t: 'Asisten masih belajar. Makin banyak transaksi masuk, makin pintar saran yang muncul di sini.' });
    } else {
      const dari7 = tambahHari(awalHari(sekarang), -6);
      const sebelum7 = tambahHari(dari7, -7);
      const t7 = semua.filter((t) => t.tanggal >= dari7);
      const tPrev7 = semua.filter((t) => t.tanggal >= sebelum7 && t.tanggal < dari7);
      const laku7 = {};
      t7.forEach((t) => (t.items || []).forEach((it) => { if (it.produkId !== null && it.produkId !== undefined) laku7[it.produkId] = (laku7[it.produkId] || 0) + (Number(it.jumlah) || 0); }));
      const pernahLaku30 = {};
      semua.forEach((t) => (t.items || []).forEach((it) => { pernahLaku30[it.produkId] = true; }));

      // 1) Laris tapi stok mau habis
      const kritis = [];
      produk.forEach((p) => {
        const q = laku7[p.id] || 0;
        if (!q) return;
        const perHari = q / 7;
        const hari = (p.stok || 0) / perHari;
        if (hari <= 5) kritis.push({ p: p, q: q, hari: hari });
      });
      kritis.sort((a, b) => a.hari - b.hari).slice(0, 2).forEach((x) => {
        if ((x.p.stok || 0) <= 0) {
          tips.push({ k: 'merah', t: '<b>' + esc(x.p.nama) + '</b> sudah habis padahal laku ' + x.q + ' ' + esc(x.p.satuan) + ' minggu ini. Segera restock!' });
        } else {
          tips.push({ k: 'merah', t: '<b>' + esc(x.p.nama) + '</b> laku ' + x.q + ' ' + esc(x.p.satuan) + ' minggu ini, stok tinggal ' + x.p.stok + '. Perkiraan habis ' + (x.hari < 1 ? 'hari ini' : Math.round(x.hari) + ' hari lagi') + ', sebaiknya restock.' });
        }
      });

      // 2) Tren omset 7 hari
      const om7 = t7.reduce((s, t) => s + (Number(t.total) || 0), 0);
      const omP = tPrev7.reduce((s, t) => s + (Number(t.total) || 0), 0);
      if (omP > 0) {
        const pct = Math.round(((om7 - omP) / omP) * 100);
        if (pct >= 10) tips.push({ k: 'baik', t: 'Omset 7 hari terakhir <b>naik ' + pct + '%</b> dibanding 7 hari sebelumnya. Pertahankan!' });
        else if (pct <= -10) tips.push({ k: 'merah', t: 'Omset 7 hari terakhir <b>turun ' + Math.abs(pct) + '%</b> dibanding 7 hari sebelumnya. Coba promo atau cek stok yang kosong.' });
      }

      // 3) Jam tersibuk (30 hari)
      const jamHit = []; for (let i = 0; i < 24; i++) jamHit.push(0);
      semua.forEach((t) => { jamHit[new Date(t.tanggal).getHours()] += 1; });
      let jb = 0; jamHit.forEach((v, i) => { if (v > jamHit[jb]) jb = i; });
      if (jamHit[jb] >= 3) tips.push({ k: '', t: 'Jam paling ramai: <b>' + dua(jb) + '.00 - ' + dua((jb + 1) % 24) + '.00</b>. Pastikan kasir dan stok siap di jam ini.' });

      // 4) Hari tersibuk (rata-rata omset per hari-minggu)
      const jmlHari = [0, 0, 0, 0, 0, 0, 0], omHari = [0, 0, 0, 0, 0, 0, 0], tglSet = {};
      semua.forEach((t) => {
        const d = new Date(t.tanggal), k = ymd(t.tanggal);
        omHari[d.getDay()] += Number(t.total) || 0;
        if (!tglSet[k]) { tglSet[k] = true; jmlHari[d.getDay()] += 1; }
      });
      let hb = -1, hbv = 0;
      for (let i = 0; i < 7; i++) { if (jmlHari[i] >= 2 && omHari[i] / jmlHari[i] > hbv) { hbv = omHari[i] / jmlHari[i]; hb = i; } }
      if (hb >= 0) tips.push({ k: '', t: 'Hari paling ramai biasanya <b>' + HARI[hb] + '</b> (rata-rata ' + rp(hbv) + '). Siapkan stok lebih banyak sehari sebelumnya.' });

      // 5) Stok mati
      const mati = produk.filter((p) => (p.stok || 0) > 0 && !pernahLaku30[p.id] && (p.dibuat || 0) < dari30).sort((a, b) => (b.stok * (b.hargaBeli || 0)) - (a.stok * (a.hargaBeli || 0))).slice(0, 2);
      mati.forEach((p) => tips.push({ k: '', t: '<b>' + esc(p.nama) + '</b> belum laku 30 hari (stok ' + p.stok + '). Coba kasih diskon atau taruh di depan.' }));
    }

    const tampil = tips.slice(0, 4);
    el.innerHTML = '<div class="kartu-kepala"><h2>&#128161; Asisten Toko</h2></div><ul class="rk-tips">' +
      tampil.map((x) => '<li class="' + x.k + '">' + x.t + '</li>').join('') + '</ul>';
  }

  /* ---------------- Pop-up otomatis saat periode baru ---------------- */
  async function popupOtomatis() {
    const p = { harian: periode('harian', -1), mingguan: periode('mingguan', -1), bulanan: periode('bulanan', -1) };
    const kunci = { harian: ymd(Date.now()), mingguan: ymd(awalMinggu(Date.now())), bulanan: ymd(awalBulan(Date.now(), 0)) };
    const tersimpan = {};
    for (const j of ['harian', 'mingguan', 'bulanan']) tersimpan[j] = await DB.ambilSetelan('rekapDilihat-' + j, '');

    let pilih = null, ringkasan = null;
    for (const j of ['bulanan', 'mingguan', 'harian']) {
      if (tersimpan[j] === kunci[j]) continue;
      const r = await ambilRingkas(p[j]);
      if (r.jml > 0) { pilih = j; ringkasan = r; break; }
    }
    // tandai semua periode ini sudah "dilihat" supaya tidak muncul berulang
    for (const j of ['harian', 'mingguan', 'bulanan']) {
      if (tersimpan[j] !== kunci[j]) await DB.simpanSetelan('rekapDilihat-' + j, kunci[j]);
    }
    if (!pilih) return;

    const pp = p[pilih];
    const pb = periode(pilih, -2);
    const rb = await ambilRingkas(pb);
    const tutup = pilih === 'harian' ? await ambilTutup(pp.dari) : null;
    const judul = { harian: 'Rekap Kemarin', mingguan: 'Rekap Minggu Lalu', bulanan: 'Rekap Bulan Lalu' }[pilih];
    const pembanding = { harian: 'hari sebelumnya', mingguan: 'minggu sebelumnya', bulanan: 'bulan sebelumnya' }[pilih];
    let h = '<div class="rk-judul">' + esc(pp.label) + '</div>' +
      '<div class="rk-grid"><div><small>Omset</small><b>' + rp(ringkasan.omset) + '</b></div><div><small>Laba</small><b>' + rp(ringkasan.laba) + '</b></div>' +
      '<div><small>Transaksi</small><b>' + ringkasan.jml + '</b></div><div><small>Barang terjual</small><b>' + ringkasan.pcs + ' pcs</b></div></div>' +
      '<div>' + banding(ringkasan.omset, rb.omset, pembanding) + '</div>';
    if (ringkasan.terlaris.length) h += '<ol class="rk-list">' + ringkasan.terlaris.slice(0, 3).map((x) => '<li>' + esc(x.nama) + ' <small>(' + x.qty + ' pcs)</small></li>').join('') + '</ol>';
    h += '<div class="rk-aksi"><button class="btn hijau" id="rkPopWa">Kirim ke WhatsApp</button>' +
      (pilih === 'bulanan' ? '<button class="btn" id="rkPopLap">Unduh Excel / PDF</button>' : '<button class="btn" id="rkPopOk">Tutup</button>') + '</div>';
    App.modalUmum(judul + ' siap', h);
    $('#rkPopWa').addEventListener('click', () => kirimWa(teksRekap(pp, ringkasan, rb, tutup)));
    const ok = $('#rkPopOk');
    if (ok) ok.addEventListener('click', () => App.tutupModal('modalUmum'));
    const lap = $('#rkPopLap');
    if (lap) lap.addEventListener('click', () => { App.tutupModal('modalUmum'); App.pindah('laporan'); });
  }

  /* ---------------- Segarkan ---------------- */
  async function segarkan() {
    if (sedangMuat) { ulang = true; return; }
    sedangMuat = true;
    try {
      siapkanWadah();
      await Promise.all([gambarRekap(), gambarTutup(), gambarAsisten()]);
    } catch (e) {
      console.error('Rekap gagal dimuat', e);
    }
    sedangMuat = false;
    if (ulang) { ulang = false; segarkan(); }
  }

  let jadwal = null;
  function jadwalkan() { clearTimeout(jadwal); jadwal = setTimeout(segarkan, 500); }

  function mulai() {
    pasangGaya();
    segarkan();
    popupOtomatis().catch((e) => console.error('Pop-up rekap gagal', e));
    window.addEventListener('db-berubah', (e) => {
      const st = e && e.detail && e.detail.store;
      if (st === 'transaksi' || st === 'produk' || st === 'semua' || st === 'pengaturan') jadwalkan();
    });
    setInterval(() => { if (App.halaman() === 'beranda') segarkan(); }, 300000);
  }

  App.siap.then(mulai);
  window.Rekap = { segarkan: segarkan, teks: async function (jenis, g) { const p = periode(jenis, g || 0); const pb = periode(jenis, (g || 0) - 1); const [r, rb] = await Promise.all([ambilRingkas(p), ambilRingkas(pb)]); const tutup = jenis === 'harian' ? await ambilTutup(p.dari) : null; return { periode: ymd(p.dari), teks: teksRekap(p, r, rb, tutup), jml: r.jml }; }, kirim: async function (jenis, g) { const p = periode(jenis, g || 0); const pb = periode(jenis, (g || 0) - 1); const [r, rb] = await Promise.all([ambilRingkas(p), ambilRingkas(pb)]); if (!r.jml) { App.toast('Belum ada transaksi di periode ini', 'gagal'); return false; } const tutup = jenis === 'harian' ? await ambilTutup(p.dari) : null; await kirimWa(teksRekap(p, r, rb, tutup)); return true; } };
})();