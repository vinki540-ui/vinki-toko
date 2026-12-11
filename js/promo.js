/* =========================================================
   VINKI TOKO - js/promo.js   (Update v3 - Tahap 2)
   Promo dan diskon OTOMATIS di layar Transaksi:
   - Beli minimal sekian pcs, diskon
   - Belanja minimal sekian rupiah, diskon
   - Diskon untuk produk tertentu
   - Diskon member (Silver, Gold, atau semua member)
   - Bisa diatur tanggal mulai dan berakhir
   Kasir tidak perlu hitung diskon sendiri: promo terbaik dipasang otomatis.
   Kalau kasir mengetik diskon sendiri, promo tidak menimpa.
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const rp = (n) => App.rupiah(n);
  const esc = (t) => App.esc(t);
  const dua = (n) => String(n).padStart(2, '0');
  const PREFIX = 'promo-';
  const KUNCI_KERANJANG = 'vinki-keranjang';

  let daftar = [];        // semua promo
  let terapan = null;     // { nama, jumlah } promo yang sedang terpasang
  let lastAuto = 0;       // nilai diskon yang dipasang otomatis
  let dimatikan = false;  // kasir menekan "Lepas" untuk transaksi ini
  let jalan = false;

  /* ---------------- Alat bantu ---------------- */
  function hariIni() { const d = new Date(); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); }
  function minta(r) { return new Promise((ok, gagal) => { r.onsuccess = () => ok(r.result); r.onerror = () => gagal(r.error); }); }
  function idBaru() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }
  function tglIndo(s) {
    if (!s) return '';
    const b = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
    const p = s.split('-');
    return Number(p[2]) + ' ' + b[Number(p[1]) - 1] + ' ' + p[0];
  }
  function bacaKeranjang() {
    try {
      const a = JSON.parse(localStorage.getItem(KUNCI_KERANJANG) || '[]');
      return Array.isArray(a) ? a : [];
    } catch (e) { return []; }
  }
  function levelPelanggan() {
    const el = $('#plBaris .pl-lvl');
    return el ? el.textContent.trim() : '';   // '', Reguler, Silver, Gold
  }
  function sedangBerlaku(p) {
    if (!p.aktif) return false;
    const h = hariIni();
    if (p.mulai && h < p.mulai) return false;
    if (p.akhir && h > p.akhir) return false;
    return true;
  }
  function nilaiTeks(p) { return p.tipe === 'rp' ? rp(p.nilai) : p.nilai + '%'; }
  function deskripsi(p) {
    if (p.jenis === 'qty') return 'Beli min ' + p.min + ' pcs, diskon ' + nilaiTeks(p);
    if (p.jenis === 'belanja') return 'Belanja min ' + rp(p.min) + ', diskon ' + nilaiTeks(p);
    if (p.jenis === 'produk') return (p.produkNama || 'Produk') + (p.min > 1 ? ' min ' + p.min + ' pcs' : '') + ', diskon ' + nilaiTeks(p);
    if (p.jenis === 'member') return 'Member ' + (p.level === 'Semua' ? '(semua)' : p.level + ' ke atas') + ', diskon ' + nilaiTeks(p);
    return '';
  }
  function periodeTeks(p) {
    if (!p.mulai && !p.akhir) return 'Tanpa batas waktu';
    return (p.mulai ? tglIndo(p.mulai) : 'sekarang') + ' s/d ' + (p.akhir ? tglIndo(p.akhir) : 'tanpa batas');
  }

  /* ---------------- Simpan / baca ---------------- */
  async function muatDaftar() {
    const db = await DB.buka();
    const baris = await minta(db.transaction('pengaturan').objectStore('pengaturan').getAll(IDBKeyRange.bound(PREFIX, PREFIX + '\uffff')));
    daftar = baris.map((b) => b.nilai).filter(Boolean).sort((a, b) => (a.dibuat || 0) - (b.dibuat || 0));
  }
  async function simpan(p) { await DB.simpanSetelan(PREFIX + p.id, p); }
  async function hapus(id) {
    const db = await DB.buka();
    const tx = db.transaction('pengaturan', 'readwrite');
    tx.objectStore('pengaturan').delete(PREFIX + id);
    await new Promise((ok, gagal) => { tx.oncomplete = ok; tx.onerror = () => gagal(tx.error); });
    window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'pengaturan' } }));
  }

  /* ---------------- Hitung promo ---------------- */
  function hitungDiskon(p, keranjang, sub, pcs, level) {
    let dasar = 0;
    if (p.jenis === 'qty') {
      if (pcs < p.min) return 0;
      dasar = sub;
    } else if (p.jenis === 'belanja') {
      if (sub < p.min) return 0;
      dasar = sub;
    } else if (p.jenis === 'produk') {
      const item = keranjang.find((i) => i.produkId === p.produkId);
      if (!item || item.jumlah < (p.min || 1)) return 0;
      dasar = item.harga * item.jumlah;
    } else if (p.jenis === 'member') {
      if (!level) return 0;
      if (p.level === 'Silver' && !(level === 'Silver' || level === 'Gold')) return 0;
      if (p.level === 'Gold' && level !== 'Gold') return 0;
      dasar = sub;
    } else {
      return 0;
    }
    const d = p.tipe === 'rp' ? p.nilai : Math.round(dasar * p.nilai / 100);
    return Math.max(0, Math.min(d, sub));
  }

  // Cari promo yang hampir tercapai (untuk bisikan ke kasir)
  function petunjuk(keranjang, sub, pcs) {
    let terbaik = null;
    daftar.filter(sedangBerlaku).forEach((p) => {
      let teks = null, selisih = Infinity;
      if (p.jenis === 'qty' && pcs < p.min && p.min - pcs <= 2) {
        selisih = p.min - pcs;
        teks = 'Tambah ' + selisih + ' pcs lagi, dapat diskon ' + nilaiTeks(p);
      } else if (p.jenis === 'belanja' && sub < p.min && sub >= p.min * 0.6) {
        selisih = (p.min - sub) / 1000;
        teks = 'Tambah belanja ' + rp(p.min - sub) + ' lagi, dapat diskon ' + nilaiTeks(p);
      } else if (p.jenis === 'produk') {
        const item = keranjang.find((i) => i.produkId === p.produkId);
        const min = p.min || 1;
        if (item && item.jumlah < min && min - item.jumlah <= 2) {
          selisih = min - item.jumlah;
          teks = 'Tambah ' + selisih + ' pcs ' + (p.produkNama || '') + ' lagi, dapat diskon ' + nilaiTeks(p);
        }
      }
      if (teks && selisih < (terbaik ? terbaik.selisih : Infinity)) terbaik = { teks: teks, selisih: selisih };
    });
    return terbaik ? terbaik.teks : '';
  }

  /* ---------------- Terapkan di layar Transaksi ---------------- */
  function gambarBaris(info, petunjukTeks) {
    let el = $('#pmBaris');
    const baris = $('#kDiskon') && $('#kDiskon').closest('.k-baris');
    if (!el) {
      if (!baris) return;
      el = document.createElement('div');
      el.id = 'pmBaris';
      baris.parentNode.insertBefore(el, baris.nextSibling);
    }
    if (info) {
      el.innerHTML = '<div class="pm-aktif"><div><b>&#127991;&#65039; Promo: ' + esc(info.nama) + '</b><small>Hemat ' + rp(info.jumlah) + ' (otomatis)</small></div>' +
        '<button type="button" class="btn kecil" id="pmLepas">Lepas</button></div>';
      $('#pmLepas').addEventListener('click', () => {
        dimatikan = true;
        const kd = $('#kDiskon');
        kd.value = '';
        lastAuto = 0;
        terapan = null;
        kd.dispatchEvent(new Event('input', { bubbles: true }));
      });
    } else if (petunjukTeks) {
      el.innerHTML = '<div class="pm-petunjuk">&#128161; ' + esc(petunjukTeks) + '</div>';
    } else {
      el.innerHTML = '';
    }
  }

  function hitungUlang() {
    if (jalan) return;
    const kd = $('#kDiskon');
    if (!kd) return;
    jalan = true;
    try {
      const keranjang = bacaKeranjang();
      if (!keranjang.length) {
        dimatikan = false;
        if (lastAuto && Number(kd.value) === lastAuto) kd.value = '';
        lastAuto = 0; terapan = null;
        gambarBaris(null, '');
        return;
      }
      const sub = keranjang.reduce((s, i) => s + i.harga * i.jumlah, 0);
      const pcs = keranjang.reduce((s, i) => s + i.jumlah, 0);
      const level = levelPelanggan();

      let terbaik = null;
      daftar.filter(sedangBerlaku).forEach((p) => {
        const d = hitungDiskon(p, keranjang, sub, pcs, level);
        if (d > 0 && (!terbaik || d > terbaik.jumlah)) terbaik = { nama: p.nama, jumlah: d };
      });

      const sekarang = Number(kd.value) || 0;
      const manual = sekarang !== 0 && sekarang !== lastAuto;
      if (manual) {
        terapan = null;
        gambarBaris(null, '');
        return;
      }
      if (dimatikan || !terbaik) {
        if (lastAuto && sekarang === lastAuto) {
          kd.value = '';
          kd.dispatchEvent(new Event('input', { bubbles: true }));
        }
        lastAuto = 0; terapan = null;
        gambarBaris(null, dimatikan ? '' : petunjuk(keranjang, sub, pcs));
        return;
      }
      if (sekarang !== terbaik.jumlah) {
        kd.value = terbaik.jumlah;
        kd.dispatchEvent(new Event('input', { bubbles: true }));
      }
      lastAuto = terbaik.jumlah;
      terapan = terbaik;
      gambarBaris(terbaik, '');
    } finally {
      setTimeout(() => { jalan = false; }, 0);
    }
  }

  // Catat nama promo di nota yang tersimpan
  function pasangWrapper() {
    const asli = DB.simpanTransaksi;
    DB.simpanTransaksi = async function (data) {
      const promo = terapan && Number(data && data.diskon) === terapan.jumlah ? terapan : null;
      const t = await asli.apply(DB, arguments);
      if (promo && t && t.id !== undefined) {
        try {
          const db = await DB.buka();
          const tx = db.transaction('transaksi', 'readwrite');
          const st = tx.objectStore('transaksi');
          const selesai = new Promise((ok, gagal) => { tx.oncomplete = ok; tx.onerror = () => gagal(tx.error); });
          const rec = await minta(st.get(t.id));
          if (rec) { rec.promoNama = promo.nama; await minta(st.put(rec)); }
          await selesai;
          t.promoNama = promo.nama;
        } catch (e) { console.error('Promo: gagal mencatat nama promo', e); }
        terapan = null; lastAuto = 0;
      }
      return t;
    };
  }

  /* ---------------- Gaya ---------------- */
  function pasangGaya() {
    if ($('#pmGaya')) return;
    const s = document.createElement('style');
    s.id = 'pmGaya';
    s.textContent =
      '.pm-aktif{display:flex;justify-content:space-between;align-items:center;gap:10px;margin:8px 0;padding:10px 12px;border-radius:12px;background:rgba(22,163,74,.12);border-left:4px solid #16a34a;font-size:14px}' +
      '.pm-aktif small{display:block;opacity:.8;font-size:12px;margin-top:2px}' +
      '.pm-petunjuk{margin:8px 0;padding:10px 12px;border-radius:12px;background:rgba(245,158,11,.14);border-left:4px solid #f59e0b;font-size:13px}' +
      '.pm-isian{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit;margin-bottom:8px}' +
      '.pm-form label{display:block;font-weight:700;font-size:14px;margin:10px 0 4px}' +
      '.pm-item{border:1px solid rgba(0,0,0,.12);border-radius:12px;padding:10px 12px;margin-bottom:8px;background:rgba(79,70,229,.05)}' +
      '.pm-item.mati{opacity:.55}' +
      '.pm-item small{display:block;opacity:.75;font-size:12px;margin-top:2px}' +
      '.pm-tag{display:inline-block;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;margin-left:6px;vertical-align:middle;background:rgba(22,163,74,.15);color:#15803d}' +
      '.pm-tag.off{background:rgba(0,0,0,.08);color:inherit}' +
      '.pm-aksi{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.pm-aksi .btn{flex:1;white-space:nowrap}' +
      '.pm-dua{display:grid;grid-template-columns:1fr 1fr;gap:8px}';
    document.head.appendChild(s);
  }

  /* ---------------- Kelola promo ---------------- */
  async function bukaKelola() {
    await muatDaftar();
    let h = '';
    if (!daftar.length) {
      h += '<p style="text-align:center;padding:14px 0;opacity:.75">Belum ada promo. Buat promo pertama, nanti diskon terpasang otomatis di kasir.</p>';
    } else {
      h += daftar.map((p) => {
        const berlaku = sedangBerlaku(p);
        return '<div class="pm-item ' + (p.aktif ? '' : 'mati') + '"><div><b>' + esc(p.nama) + '</b><span class="pm-tag ' + (berlaku ? '' : 'off') + '">' + (berlaku ? 'Berlaku' : (p.aktif ? 'Di luar jadwal' : 'Mati')) + '</span></div>' +
          '<small>' + esc(deskripsi(p)) + '</small><small>' + esc(periodeTeks(p)) + '</small>' +
          '<div class="pm-aksi"><button class="btn kecil" data-pm="toggle" data-id="' + esc(p.id) + '" type="button">' + (p.aktif ? 'Matikan' : 'Aktifkan') + '</button>' +
          '<button class="btn kecil" data-pm="ubah" data-id="' + esc(p.id) + '" type="button">Ubah</button>' +
          '<button class="btn kecil bahaya" data-pm="hapus" data-id="' + esc(p.id) + '" type="button">Hapus</button></div></div>';
      }).join('');
    }
    h += '<button class="btn utama penuh" id="pmBaru" type="button" style="margin-top:8px">+ Promo Baru</button>';
    App.modalUmum('Kelola Promo', h);
    $('#pmBaru').addEventListener('click', () => formPromo(null));
    document.querySelectorAll('[data-pm]').forEach((b) => b.addEventListener('click', async () => {
      const p = daftar.find((x) => x.id === b.dataset.id);
      if (!p) return;
      if (b.dataset.pm === 'toggle') { p.aktif = !p.aktif; await simpan(p); bukaKelola(); }
      else if (b.dataset.pm === 'ubah') formPromo(p);
      else if (b.dataset.pm === 'hapus') {
        const ya = await App.konfirmasi('Hapus promo "' + p.nama + '"?');
        if (!ya) return;
        await hapus(p.id);
        bukaKelola();
      }
    }));
  }

  async function formPromo(p) {
    const produk = (await DB.semuaProduk()).sort((a, b) => String(a.nama).localeCompare(String(b.nama)));
    const v = p || { jenis: 'qty', tipe: 'persen', nilai: '', min: '', level: 'Semua', aktif: true, mulai: '', akhir: '' };
    const sel = (a, b) => (a === b ? ' selected' : '');
    App.modalUmum(p ? 'Ubah Promo' : 'Promo Baru',
      '<div class="pm-form">' +
      '<label>Jenis promo</label><select id="pmJenis" class="pm-isian">' +
      '<option value="qty"' + sel(v.jenis, 'qty') + '>Beli sekian pcs, diskon</option>' +
      '<option value="belanja"' + sel(v.jenis, 'belanja') + '>Belanja sekian rupiah, diskon</option>' +
      '<option value="produk"' + sel(v.jenis, 'produk') + '>Diskon produk tertentu</option>' +
      '<option value="member"' + sel(v.jenis, 'member') + '>Diskon member</option></select>' +
      '<div id="pmBagMin"><label id="pmMinLabel">Minimal</label><input id="pmMin" class="pm-isian" type="number" inputmode="numeric" min="1" value="' + esc(v.min) + '"></div>' +
      '<div id="pmBagProduk"><label>Produk</label><select id="pmProduk" class="pm-isian">' +
      produk.map((x) => '<option value="' + esc(x.id) + '"' + (v.produkId === x.id ? ' selected' : '') + '>' + esc(x.nama) + '</option>').join('') + '</select></div>' +
      '<div id="pmBagLevel"><label>Untuk member</label><select id="pmLevel" class="pm-isian">' +
      '<option value="Semua"' + sel(v.level, 'Semua') + '>Semua member</option><option value="Silver"' + sel(v.level, 'Silver') + '>Silver ke atas</option><option value="Gold"' + sel(v.level, 'Gold') + '>Gold saja</option></select></div>' +
      '<div class="pm-dua"><div><label>Besar diskon</label><input id="pmNilai" class="pm-isian" type="number" inputmode="numeric" min="1" value="' + esc(v.nilai) + '"></div>' +
      '<div><label>Satuan</label><select id="pmTipe" class="pm-isian"><option value="persen"' + sel(v.tipe, 'persen') + '>Persen (%)</option><option value="rp"' + sel(v.tipe, 'rp') + '>Rupiah (Rp)</option></select></div></div>' +
      '<div class="pm-dua"><div><label>Mulai (boleh kosong)</label><input id="pmMulai" class="pm-isian" type="date" value="' + esc(v.mulai) + '"></div>' +
      '<div><label>Berakhir (boleh kosong)</label><input id="pmAkhir" class="pm-isian" type="date" value="' + esc(v.akhir) + '"></div></div>' +
      '<label>Nama promo (boleh kosong, nanti dibuat otomatis)</label><input id="pmNama" class="pm-isian" maxlength="40" value="' + esc(p ? p.nama : '') + '" placeholder="Misal: Promo Gajian">' +
      '<button class="btn utama penuh besar" id="pmSimpan" type="button" style="margin-top:8px">Simpan Promo</button></div>');

    const atur = () => {
      const j = $('#pmJenis').value;
      $('#pmBagMin').hidden = j === 'member';
      $('#pmBagProduk').hidden = j !== 'produk';
      $('#pmBagLevel').hidden = j !== 'member';
      $('#pmMinLabel').textContent = j === 'belanja' ? 'Belanja minimal (Rp)' : (j === 'produk' ? 'Minimal beli produk ini (pcs)' : 'Minimal beli (pcs, semua barang)');
      if (j === 'produk' || j === 'member') { $('#pmTipe').value = 'persen'; $('#pmTipe').disabled = true; } else { $('#pmTipe').disabled = false; }
    };
    $('#pmJenis').addEventListener('change', atur);
    atur();
    if (p && (p.jenis === 'qty' || p.jenis === 'belanja')) $('#pmTipe').value = p.tipe;

    $('#pmSimpan').addEventListener('click', async () => {
      const jenis = $('#pmJenis').value;
      const tipe = (jenis === 'produk' || jenis === 'member') ? 'persen' : $('#pmTipe').value;
      const nilai = Math.floor(Number($('#pmNilai').value) || 0);
      let min = Math.floor(Number($('#pmMin').value) || 0);
      if (nilai <= 0) { App.toast('Isi besar diskon', 'gagal'); return; }
      if (tipe === 'persen' && nilai > 100) { App.toast('Persen maksimal 100', 'gagal'); return; }
      if ((jenis === 'qty' || jenis === 'belanja') && min <= 0) { App.toast('Isi nilai minimal', 'gagal'); return; }
      if (jenis === 'produk' && min <= 0) min = 1;
      const mulai = $('#pmMulai').value, akhir = $('#pmAkhir').value;
      if (mulai && akhir && akhir < mulai) { App.toast('Tanggal berakhir sebelum tanggal mulai', 'gagal'); return; }
      const data = p || { id: idBaru(), dibuat: Date.now(), aktif: true };
      data.jenis = jenis; data.tipe = tipe; data.nilai = nilai; data.min = jenis === 'member' ? 0 : min;
      data.mulai = mulai; data.akhir = akhir;
      if (jenis === 'produk') {
        const id = $('#pmProduk').value;
        const pr = produk.find((x) => String(x.id) === String(id));
        if (!pr) { App.toast('Pilih produknya dulu', 'gagal'); return; }
        data.produkId = pr.id; data.produkNama = pr.nama;
      }
      if (jenis === 'member') data.level = $('#pmLevel').value;
      data.nama = $('#pmNama').value.trim() || deskripsi(data);
      await simpan(data);
      App.toast('Promo tersimpan', 'sukses');
      bukaKelola();
    });
  }

  /* ---------------- Kartu di Beranda ---------------- */
  function siapkanKartu() {
    if ($('#pmKartu')) return;
    const hal = $('#hal-beranda');
    if (!hal) return;
    const k = document.createElement('div');
    k.id = 'pmKartu';
    k.className = 'kartu';
    k.style.marginBottom = '14px';
    const acuan = $('#plKartu') || $('#rkBeranda');
    if (acuan && acuan.parentNode) acuan.parentNode.insertBefore(k, acuan.nextSibling);
    else hal.appendChild(k);
  }

  function gambarKartu() {
    const el = $('#pmKartu');
    if (!el) return;
    const berlaku = daftar.filter(sedangBerlaku);
    let h = '<div class="kartu-kepala"><h2>&#127991;&#65039; Promo &amp; Diskon Otomatis</h2></div>';
    if (!daftar.length) {
      h += '<p style="font-size:14px;margin:0 0 10px;opacity:.85">Belum ada promo. Buat promo (misal beli 3 diskon 10%), nanti diskonnya terpasang sendiri di kasir.</p>';
    } else {
      h += '<p style="font-size:14px;margin:0 0 10px"><b>' + berlaku.length + '</b> promo sedang berlaku dari ' + daftar.length + ' promo.</p>';
      if (berlaku.length) {
        h += '<div style="font-size:13px;opacity:.85;margin-bottom:10px">' + berlaku.slice(0, 3).map((p) => '&bull; ' + esc(p.nama)).join('<br>') + (berlaku.length > 3 ? '<br>dan ' + (berlaku.length - 3) + ' lainnya' : '') + '</div>';
      }
    }
    h += '<div class="pm-aksi"><button class="btn utama" id="pmKelola" type="button">Kelola Promo</button></div>';
    el.innerHTML = h;
    $('#pmKelola').addEventListener('click', bukaKelola);
  }

  /* ---------------- Mulai ---------------- */
  let jadwal = null;
  function jadwalkan() {
    clearTimeout(jadwal);
    jadwal = setTimeout(async () => { await muatDaftar(); gambarKartu(); hitungUlang(); }, 400);
  }

  function pasangPengamat() {
    let coba = 0;
    const t = setInterval(() => {
      coba++;
      const sub = $('#kSub');
      if (sub && !sub.dataset.pm) {
        sub.dataset.pm = '1';
        new MutationObserver(() => hitungUlang()).observe(sub, { childList: true, characterData: true, subtree: true });
        hitungUlang();
      }
      const pl = $('#plBaris');
      if (pl && !pl.dataset.pm) {
        pl.dataset.pm = '1';
        new MutationObserver(() => hitungUlang()).observe(pl, { childList: true, subtree: true });
      }
      if ((sub && pl) || coba > 40) clearInterval(t);
    }, 300);
  }

  async function mulai() {
    pasangGaya();
    await muatDaftar();
    pasangWrapper();
    pasangPengamat();
    siapkanKartu();
    gambarKartu();
    window.addEventListener('db-berubah', (e) => {
      const st = e && e.detail && e.detail.store;
      if (st === 'pengaturan' || st === 'semua') jadwalkan();
    });
    window.Promo = { hitungUlang: hitungUlang };
  }

  App.siap.then(mulai);
})();