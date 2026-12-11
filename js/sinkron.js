/* =========================================================
   VINKI TOKO - js/sinkron.js   (Update v3 - Tahap 6)
   Rekap WhatsApp OTOMATIS lewat Fonnte (server di Vercel).
   HP kasir mengirim teks rekap (bukan seluruh data) ke server.
   Tiap malam jam 21.00 WIB server mengirim rekap ke WA pemilik,
   walau HP kasir tidak sedang dibuka. Hari Minggu ditambah rekap
   mingguan, akhir bulan ditambah rekap bulanan.
   Kode rahasia disimpan di HP ini saja (tidak ikut file backup).
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (t) => App.esc(t);
  const K_KUNCI = 'vinki-cloud-kunci';
  const K_AKTIF = 'vinki-cloud-aktif';
  const K_STATUS = 'vinki-cloud-status';

  let sedang = false;
  let ulang = false;
  let tunda = null;

  function baca(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } }
  function tulis(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* abaikan */ } }
  function status() { try { return JSON.parse(baca(K_STATUS) || '{}'); } catch (e) { return {}; } }
  function setStatus(o) { tulis(K_STATUS, JSON.stringify(o)); }
  function jamTeks(ms) { return ms ? App.tgl(ms) : '-'; }

  async function nomorPemilik() {
    const no = await DB.ambilSetelan('waPemilik', '');
    return String(no || '').replace(/\D/g, '');
  }

  async function panggil(alamat, badan) {
    const r = await fetch(alamat, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-vinki-kunci': baca(K_KUNCI) },
      body: JSON.stringify(badan)
    });
    let j = {};
    try { j = await r.json(); } catch (e) { /* abaikan */ }
    return { status: r.status, ok: r.ok && j.ok !== false, data: j };
  }

  async function kumpulkan() {
    if (!window.Rekap || !Rekap.teks) throw new Error('Rekap belum siap');
    const daftar = [['harian', 0], ['harian', -1], ['mingguan', 0], ['mingguan', -1], ['bulanan', 0], ['bulanan', -1]];
    const items = [];
    for (const [jenis, g] of daftar) {
      const t = await Rekap.teks(jenis, g);
      items.push({ jenis: jenis, periode: t.periode, teks: t.teks });
    }
    return items;
  }

  async function sinkron(manual) {
    if (!baca(K_KUNCI)) { if (manual) App.toast('Isi kode rahasia toko dulu', 'gagal'); return false; }
    if (sedang) { ulang = true; return false; }
    sedang = true;
    try {
      const tujuan = await nomorPemilik();
      const aktif = baca(K_AKTIF) === '1';
      if (aktif && tujuan.length < 10) {
        setStatus({ ok: false, pesan: 'Nomor WA pemilik belum diisi (di kartu Rekap Otomatis)', waktu: Date.now() });
        if (manual) App.toast('Isi dulu nomor WA pemilik di kartu Rekap Otomatis', 'gagal', 4000);
        return false;
      }
      const items = await kumpulkan();
      const r = await panggil('/api/sinkron', { tujuan: tujuan, aktif: aktif, items: items });
      if (r.ok) {
        setStatus({ ok: true, pesan: 'Tersinkron', waktu: Date.now() });
        if (manual) App.toast('Tersinkron ke server' + (aktif ? '. Rekap WA otomatis aktif' : ''), 'sukses', 3500);
      } else {
        const pesan = r.status === 401 ? 'Kode rahasia salah' : (r.status === 404 ? 'Server belum tersedia (fitur ini jalan di alamat Vercel)' : (r.data.pesan || 'Gagal (' + r.status + ')'));
        setStatus({ ok: false, pesan: pesan, waktu: Date.now() });
        if (manual) App.toast(pesan, 'gagal', 4500);
      }
      return r.ok;
    } catch (e) {
      setStatus({ ok: false, pesan: 'Tidak ada internet, akan dicoba lagi', waktu: Date.now() });
      if (manual) App.toast('Tidak ada internet, coba lagi nanti', 'gagal', 3500);
      return false;
    } finally {
      sedang = false;
      gambarStatus();
      if (ulang) { ulang = false; jadwalkan(); }
    }
  }

  function jadwalkan() {
    clearTimeout(tunda);
    tunda = setTimeout(() => { if (baca(K_KUNCI)) sinkron(false); }, 5000);
  }

  async function tesKirim(jenis) {
    if (!baca(K_KUNCI)) { App.toast('Isi kode rahasia toko dulu', 'gagal'); return; }
    App.toast('Menyiapkan data...', '', 1500);
    const sudah = await sinkron(true);
    if (!sudah) return;
    try {
      const r = await panggil('/api/kirim-sekarang', { jenis: jenis });
      if (r.ok) App.toast('Rekap ' + jenis + ' dikirim ke WhatsApp. Cek HP pemilik', 'sukses', 4500);
      else App.toast(r.data.pesan || r.data.hasil || 'Gagal kirim', 'gagal', 6000);
    } catch (e) {
      App.toast('Tidak ada internet', 'gagal', 3000);
    }
  }

  /* ---------------- Tampilan ---------------- */
  function pasangGaya() {
    if ($('#snGaya')) return;
    const s = document.createElement('style');
    s.id = 'snGaya';
    s.textContent =
      '.sn-isian{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit;margin:4px 0 8px}' +
      '.sn-baris{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 0;font-size:14px}' +
      '.sn-aksi{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.sn-aksi .btn{flex:1;white-space:nowrap}' +
      '.sn-kecil{font-size:12px;opacity:.7;margin:6px 0 0}' +
      '.sn-status{padding:8px 12px;border-radius:12px;font-size:13px;margin:8px 0;background:rgba(0,0,0,.06)}' +
      '.sn-status.ok{background:rgba(22,163,74,.12);color:#15803d}.sn-status.gagal{background:rgba(220,38,38,.1);color:#b91c1c}';
    document.head.appendChild(s);
  }

  function siapkanKartu() {
    if ($('#snKartu')) return;
    const hal = $('#hal-beranda');
    if (!hal) return;
    const k = document.createElement('div');
    k.id = 'snKartu';
    k.className = 'kartu';
    k.style.marginBottom = '14px';
    const acuan = $('#bkKartu') || $('#pgKartu') || $('#rkBeranda');
    if (acuan && acuan.parentNode) acuan.parentNode.insertBefore(k, acuan.nextSibling);
    else hal.appendChild(k);
  }

  function gambarStatus() {
    const el = $('#snStatus');
    if (!el) return;
    const s = status();
    if (!baca(K_KUNCI)) { el.className = 'sn-status'; el.textContent = 'Belum diatur. Isi kode rahasia toko di bawah.'; return; }
    if (!s.waktu) { el.className = 'sn-status'; el.textContent = 'Belum pernah sinkron.'; return; }
    el.className = 'sn-status ' + (s.ok ? 'ok' : 'gagal');
    el.textContent = (s.ok ? 'Tersinkron: ' : 'Gagal: ' + (s.pesan || '') + ' - ') + jamTeks(s.waktu);
  }

  async function gambarKartu() {
    const el = $('#snKartu');
    if (!el) return;
    const no = await nomorPemilik();
    const aktif = baca(K_AKTIF) === '1';
    el.innerHTML =
      '<div class="kartu-kepala"><h2>&#129302; Rekap WA Otomatis</h2></div>' +
      '<p style="font-size:14px;margin:0 0 8px">Rekap penjualan dikirim sendiri ke WhatsApp pemilik tiap malam jam <b>21.00 WIB</b>, tanpa perlu membuka aplikasi.</p>' +
      '<div id="snStatus" class="sn-status"></div>' +
      '<label style="font-weight:700;font-size:14px">Kode rahasia toko</label>' +
      '<input id="snKunci" class="sn-isian" type="password" autocomplete="off" placeholder="Kode yang sama dengan di Vercel" value="' + esc(baca(K_KUNCI)) + '">' +
      '<div class="sn-baris"><span>Dikirim ke nomor: <b id="snNomor">' + (no ? esc(no) : 'belum diisi') + '</b></span></div>' +
      '<div class="sn-baris"><b>Kirim otomatis tiap malam</b><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="snAktif" ' + (aktif ? 'checked' : '') + ' style="width:20px;height:20px"> Aktif</label></div>' +
      '<div class="sn-aksi"><button class="btn utama" id="snSimpan" type="button">Simpan &amp; Sinkron</button></div>' +
      '<div class="sn-aksi"><button class="btn hijau" data-sn-tes="harian" type="button">Tes kirim harian</button><button class="btn" data-sn-tes="mingguan" type="button">Mingguan</button><button class="btn" data-sn-tes="bulanan" type="button">Bulanan</button></div>' +
      '<p class="sn-kecil">Nomor tujuan diambil dari "Atur nomor WA pemilik" di kartu Rekap Otomatis. HP kasir perlu online sebentar setelah transaksi supaya data terkirim ke server.</p>';
    gambarStatus();

    $('#snSimpan').addEventListener('click', async () => {
      tulis(K_KUNCI, $('#snKunci').value.trim());
      tulis(K_AKTIF, $('#snAktif').checked ? '1' : '0');
      await sinkron(true);
    });
    el.querySelectorAll('[data-sn-tes]').forEach((b) => b.addEventListener('click', () => {
      tulis(K_KUNCI, $('#snKunci').value.trim());
      tulis(K_AKTIF, $('#snAktif').checked ? '1' : '0');
      tesKirim(b.dataset.snTes);
    }));
  }

  async function segarkanNomor() {
    const el = $('#snNomor');
    if (!el) return;
    const no = await nomorPemilik();
    el.textContent = no || 'belum diisi';
  }

  /* ---------------- Mulai ---------------- */
  async function mulai() {
    pasangGaya();
    siapkanKartu();
    await gambarKartu();
    window.addEventListener('db-berubah', (e) => {
      const st = e && e.detail && e.detail.store;
      if (st === 'pengaturan' || st === 'semua') segarkanNomor();
      if (st === 'transaksi' || st === 'pengaturan' || st === 'produk' || st === 'semua') jadwalkan();
    });
    window.addEventListener('online', () => jadwalkan());
    setInterval(() => { if (baca(K_KUNCI) && !document.hidden) sinkron(false); }, 10 * 60000);
    setTimeout(() => { if (baca(K_KUNCI)) sinkron(false); }, 6000);
    window.SinkronCloud = { sinkron: sinkron };
  }

  App.siap.then(mulai);
})();