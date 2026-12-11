/* =========================================================
   VINKI TOKO - js/backup.js   (Update v3 - Tahap 5)
   1) Backup & Bagikan: kirim file backup ke Google Drive, WhatsApp,
      email, dll lewat menu bagikan di HP (tanpa setup apa pun)
   2) Pengingat backup kalau sudah beberapa hari belum backup
   3) Rekap WA SATU KETUK di jam yang kamu atur (harian; hari Minggu
      ditambah mingguan; akhir bulan ditambah bulanan)
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const esc = (t) => App.esc(t);
  const dua = (n) => String(n).padStart(2, '0');
  const K_INGAT = 'rekapIngat';       // { aktif: bool, jam: 'HH:MM' }
  const BATAS_HARI_BACKUP = 3;

  let ingat = { aktif: false, jam: '21:00' };
  let tundaSampai = 0;
  let popupTampil = false;

  /* ---------------- Alat bantu ---------------- */
  function ymd(ms) { const d = new Date(ms); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); }
  function hariLalu(ms) { return Math.floor((Date.now() - ms) / 86400000); }
  function akhirBulan(d) { return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getDate() === 1; }
  function jamValid(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''); }

  /* ---------------- Backup & Bagikan ---------------- */
  async function backupBagikan() {
    const tombol = $('#bkBagikan');
    if (tombol) tombol.disabled = true;
    try {
      const f = await DB.buatFileBackup();
      const file = new File([f.blob], f.nama, { type: 'application/json' });
      let terkirim = false;

      if (navigator.share && navigator.canShare && navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({ files: [file], title: 'Backup Vinki Toko', text: 'Backup data Vinki Toko (' + f.nama + ')' });
          terkirim = true;
        } catch (e) {
          if (e && e.name === 'AbortError') { App.toast('Dibatalkan, backup belum dikirim', '', 2500); return; }
        }
      }
      if (terkirim) {
        await DB.simpanSetelan('backupTerakhir', Date.now());
        App.toast('Backup terkirim. Simpan juga di Google Drive ya', 'sukses', 3500);
      } else {
        // HP/browser tidak punya menu bagikan: unduh biasa
        await DB.unduhBackup();
        App.toast('Backup diunduh: ' + f.nama + '. Kirim file itu ke Drive/WA dari folder Download', 'sukses', 5000);
      }
      window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'pengaturan' } }));
    } catch (e) {
      App.toast('Gagal backup: ' + (e.message || e), 'gagal', 4000);
    } finally {
      if (tombol) tombol.disabled = false;
    }
  }

  /* ---------------- Rekap WA ---------------- */
  async function kirimRekap(jenis) {
    if (!window.Rekap || !Rekap.kirim) { App.toast('Rekap belum siap, coba sebentar lagi', 'gagal'); return false; }
    const ok = await Rekap.kirim(jenis, 0);
    return ok !== false;
  }

  function jenisHariIni() {
    const d = new Date();
    const j = [{ k: 'harian', t: 'Kirim Rekap Hari Ini' }];
    if (d.getDay() === 0) j.push({ k: 'mingguan', t: 'Kirim Rekap Minggu Ini' });
    if (akhirBulan(d)) j.push({ k: 'bulanan', t: 'Kirim Rekap Bulan Ini' });
    return j;
  }

  async function cekPengingat() {
    if (!ingat.aktif || popupTampil || Date.now() < tundaSampai) return;
    const sekarang = new Date();
    if (dua(sekarang.getHours()) + ':' + dua(sekarang.getMinutes()) < ingat.jam) return;
    const kunci = 'rekapIngatSelesai-' + ymd(Date.now());
    if (await DB.ambilSetelan(kunci, false)) return;
    const terbuka = $('#modalUmum');
    if (terbuka && !terbuka.hidden) return; // jangan menimpa jendela yang sedang dipakai

    popupTampil = true;
    const daftar = jenisHariIni();
    App.modalUmum('Rekap Hari Ini Siap',
      '<p style="font-size:14px;margin:0 0 12px">Toko sudah ' + (ingat.jam) + ' lewat. Kirim rekap penjualan ke WhatsApp pemilik sekarang? Tinggal satu ketuk.</p>' +
      '<div class="bk-aksi" style="flex-direction:column">' +
      daftar.map((x) => '<button class="btn hijau penuh" data-bk-kirim="' + x.k + '" type="button">' + x.t + '</button>').join('') +
      '<button class="btn penuh" id="bkNanti" type="button">Nanti (ingatkan 30 menit lagi)</button>' +
      '<button class="btn penuh" id="bkSkip" type="button">Hari ini tidak usah</button></div>');
    document.querySelectorAll('[data-bk-kirim]').forEach((b) => b.addEventListener('click', async () => {
      const ok = await kirimRekap(b.dataset.bkKirim);
      if (ok) { b.textContent = 'Terkirim: ' + b.textContent.replace('Kirim ', ''); b.disabled = true; await DB.simpanSetelan(kunci, true); }
    }));
    $('#bkNanti').addEventListener('click', () => { tundaSampai = Date.now() + 30 * 60000; popupTampil = false; App.tutupModal('modalUmum'); });
    $('#bkSkip').addEventListener('click', async () => { await DB.simpanSetelan(kunci, true); popupTampil = false; App.tutupModal('modalUmum'); });
    // kalau jendela ditutup dengan tombol X, anggap "nanti"
    const mo = new MutationObserver(() => {
      const m = $('#modalUmum');
      if (m && m.hidden) { popupTampil = false; if (!tundaSampai || tundaSampai < Date.now()) tundaSampai = Date.now() + 30 * 60000; mo.disconnect(); }
    });
    const m = $('#modalUmum');
    if (m) mo.observe(m, { attributes: true, attributeFilter: ['hidden'] });

    // notifikasi HP kalau sudah diizinkan
    try {
      if ('Notification' in window && Notification.permission === 'granted') {
        new Notification('Vinki Toko', { body: 'Rekap penjualan hari ini siap dikirim ke WhatsApp.' });
      }
    } catch (e) { /* abaikan */ }
  }

  /* ---------------- Gaya ---------------- */
  function pasangGaya() {
    if ($('#bkGaya')) return;
    const s = document.createElement('style');
    s.id = 'bkGaya';
    s.textContent =
      '.bk-aksi{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.bk-aksi .btn{flex:1;white-space:nowrap}' +
      '.bk-info{font-size:14px;margin:0 0 8px}.bk-info.telat{color:#dc2626;font-weight:700}' +
      '.bk-sekat{height:1px;background:rgba(0,0,0,.1);margin:14px 0}' +
      '.bk-baris{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 0;font-size:14px}' +
      '.bk-baris input[type=time]{padding:8px 10px;border-radius:10px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit}' +
      '.bk-kecil{font-size:12px;opacity:.7;margin:6px 0 0}';
    document.head.appendChild(s);
  }

  /* ---------------- Kartu di Beranda ---------------- */
  function siapkanKartu() {
    if ($('#bkKartu')) return;
    const hal = $('#hal-beranda');
    if (!hal) return;
    const k = document.createElement('div');
    k.id = 'bkKartu';
    k.className = 'kartu';
    k.style.marginBottom = '14px';
    const acuan = $('#pgKartu') || $('#pmKartu') || $('#plKartu') || $('#rkBeranda');
    if (acuan && acuan.parentNode) acuan.parentNode.insertBefore(k, acuan.nextSibling);
    else hal.appendChild(k);
  }

  async function gambarKartu() {
    const el = $('#bkKartu');
    if (!el) return;
    const t = await DB.ambilSetelan('backupTerakhir', null);
    ingat = Object.assign({ aktif: false, jam: '21:00' }, await DB.ambilSetelan(K_INGAT, {}));
    if (!jamValid(ingat.jam)) ingat.jam = '21:00';

    const telat = !t || hariLalu(t) >= BATAS_HARI_BACKUP;
    let info;
    if (!t) info = 'Belum pernah backup. Data cuma ada di HP ini, jangan sampai hilang.';
    else if (hariLalu(t) >= BATAS_HARI_BACKUP) info = 'Terakhir backup ' + hariLalu(t) + ' hari lalu (' + esc(App.tgl(t)) + '). Saatnya backup lagi.';
    else info = 'Backup terakhir: ' + esc(App.tgl(t));

    const notif = ('Notification' in window) ? Notification.permission : 'denied';
    let h = '<div class="kartu-kepala"><h2>&#9729;&#65039; Backup &amp; Rekap WhatsApp</h2></div>' +
      '<p class="bk-info ' + (telat ? 'telat' : '') + '">' + info + '</p>' +
      '<div class="bk-aksi"><button class="btn utama" id="bkBagikan" type="button">Backup &amp; Bagikan</button></div>' +
      '<p class="bk-kecil">Pilih Google Drive, WhatsApp, atau email dari menu yang muncul.</p>' +
      '<div class="bk-sekat"></div>' +
      '<div class="bk-baris"><b>Pengingat rekap WhatsApp</b><label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="bkAktif" ' + (ingat.aktif ? 'checked' : '') + ' style="width:20px;height:20px"> Aktif</label></div>' +
      '<div class="bk-baris"><span>Jam pengingat</span><input type="time" id="bkJam" value="' + esc(ingat.jam) + '"></div>' +
      '<p class="bk-kecil">Pada jam itu muncul tombol kirim rekap. Hari Minggu ditambah rekap mingguan, akhir bulan ditambah rekap bulanan.</p>' +
      '<div class="bk-aksi"><button class="btn hijau" data-bk-sekarang="harian" type="button">Kirim harian</button>' +
      '<button class="btn" data-bk-sekarang="mingguan" type="button">Mingguan</button>' +
      '<button class="btn" data-bk-sekarang="bulanan" type="button">Bulanan</button></div>' +
      (notif === 'default' ? '<div class="bk-aksi"><button class="btn" id="bkNotif" type="button">Izinkan notifikasi pengingat</button></div>' : '');
    el.innerHTML = h;

    $('#bkBagikan').addEventListener('click', backupBagikan);
    $('#bkAktif').addEventListener('change', async (e) => {
      ingat.aktif = e.target.checked;
      await DB.simpanSetelan(K_INGAT, ingat);
      App.toast(ingat.aktif ? 'Pengingat aktif jam ' + ingat.jam : 'Pengingat dimatikan', 'sukses', 2500);
      if (ingat.aktif) cekPengingat();
    });
    $('#bkJam').addEventListener('change', async (e) => {
      if (!jamValid(e.target.value)) return;
      ingat.jam = e.target.value;
      await DB.simpanSetelan(K_INGAT, ingat);
      App.toast('Jam pengingat: ' + ingat.jam, 'sukses', 2500);
    });
    el.querySelectorAll('[data-bk-sekarang]').forEach((b) => b.addEventListener('click', () => kirimRekap(b.dataset.bkSekarang)));
    const bn = $('#bkNotif');
    if (bn) bn.addEventListener('click', async () => {
      try { await Notification.requestPermission(); } catch (e) { /* abaikan */ }
      gambarKartu();
    });
  }

  /* ---------------- Mulai ---------------- */
  let jadwal = null;
  function jadwalkan() { clearTimeout(jadwal); jadwal = setTimeout(gambarKartu, 500); }

  async function mulai() {
    pasangGaya();
    siapkanKartu();
    await gambarKartu();
    window.addEventListener('db-berubah', (e) => {
      const st = e && e.detail && e.detail.store;
      if (st === 'pengaturan' || st === 'semua') jadwalkan();
    });
    setTimeout(cekPengingat, 4000);
    setInterval(cekPengingat, 60000);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) cekPengingat(); });
    window.Cadangan = { bagikan: backupBagikan };
  }

  App.siap.then(mulai);
})();