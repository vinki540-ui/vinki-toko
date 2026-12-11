/* =========================================================
   VINKI TOKO - js/pelanggan.js   (Update v2 - Tahap 3)
   1) Data pelanggan / member (poin + level Reguler, Silver, Gold)
   2) Kasbon: belanja dulu, bayar nanti (bisa dicicil)
   3) Pilih pelanggan langsung di layar Transaksi
   Aturan poin: belanja Rp 10.000 = 1 poin, 1 poin = diskon Rp 100.
   Data disimpan di database lokal, ikut backup dan restore.
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const rp = (n) => App.rupiah(n);
  const esc = (t) => App.esc(t);
  const dua = (n) => String(n).padStart(2, '0');
  const PREFIX = 'pelanggan-';
  const POIN_PER = 10000;   // tiap belanja Rp 10.000 dapat 1 poin
  const NILAI_POIN = 100;   // 1 poin = diskon Rp 100
  const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];

  let terpilih = null;      // { id } pelanggan yang dipilih di layar Transaksi
  let pakaiPoin = false;

  /* ---------------- Alat bantu ---------------- */
  function ymd(ms) { const d = new Date(ms); return d.getFullYear() + '-' + dua(d.getMonth() + 1) + '-' + dua(d.getDate()); }
  function tglPendek(ms) { const d = new Date(ms); return d.getDate() + ' ' + BULAN[d.getMonth()] + ' ' + d.getFullYear(); }
  function minta(r) { return new Promise((ok, gagal) => { r.onsuccess = () => ok(r.result); r.onerror = () => gagal(r.error); }); }
  function level(total) {
    if (total >= 5000000) return { n: 'Gold', c: 'gold' };
    if (total >= 1000000) return { n: 'Silver', c: 'silver' };
    return { n: 'Reguler', c: 'reg' };
  }
  function namaToko() { return (App.setelan && App.setelan.namaToko) || 'Vinki Toko'; }
  function normalNomor(no) {
    no = String(no || '').replace(/\D/g, '');
    if (no.startsWith('0')) no = '62' + no.slice(1);
    return no;
  }
  function kirimWa(hp, teks) {
    window.open('https://wa.me/' + normalNomor(hp) + '?text=' + encodeURIComponent(teks), '_blank');
  }
  function sisaTotal(p) { return (p.utang || []).reduce((s, u) => s + (u.sisa || 0), 0); }
  function idBaru() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 5); }

  /* ---------------- Simpan / baca ---------------- */
  async function semuaPelanggan() {
    const db = await DB.buka();
    const baris = await minta(db.transaction('pengaturan').objectStore('pengaturan').getAll(IDBKeyRange.bound(PREFIX, PREFIX + '\uffff')));
    return baris.map((b) => b.nilai).filter(Boolean);
  }
  async function ambil(id) { return DB.ambilSetelan(PREFIX + id, null); }
  async function simpan(p) { await DB.simpanSetelan(PREFIX + p.id, p); }
  async function hapus(id) {
    const db = await DB.buka();
    const tx = db.transaction('pengaturan', 'readwrite');
    tx.objectStore('pengaturan').delete(PREFIX + id);
    await new Promise((ok, gagal) => { tx.oncomplete = ok; tx.onerror = () => gagal(tx.error); });
    window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'pengaturan' } }));
  }

  // Samakan hutang dengan nota aslinya (kalau nota dibatalkan atau diretur)
  async function selaraskan(p) {
    let ubah = false;
    const baru = [];
    for (const u of (p.utang || [])) {
      const t = await DB.ambilTransaksi(u.trxId);
      if (!t || t.status === 'batal') { ubah = true; continue; }
      const total = Number(t.total) || 0;
      const sisa = Math.max(0, total - (u.terbayar || 0));
      if (sisa !== u.sisa || total !== u.total) { ubah = true; u.total = total; u.sisa = sisa; }
      if (sisa > 0) baru.push(u); else ubah = true;
    }
    if (ubah) { p.utang = baru; await simpan(p); }
    return p;
  }

  /* ---------------- Bayar kasbon ---------------- */
  async function bayarKasbon(p, jumlah, metode) {
    jumlah = Math.floor(Number(jumlah) || 0);
    const total = sisaTotal(p);
    if (jumlah <= 0) throw new Error('Isi jumlah pembayaran');
    if (jumlah > total) throw new Error('Jumlah melebihi hutang (' + rp(total) + ')');
    let sisaBayar = jumlah;
    p.utang.sort((a, b) => a.tanggal - b.tanggal);
    for (const u of p.utang) {
      if (sisaBayar <= 0) break;
      const pakai = Math.min(sisaBayar, u.sisa);
      u.terbayar = (u.terbayar || 0) + pakai;
      u.sisa -= pakai;
      sisaBayar -= pakai;
    }
    p.utang = p.utang.filter((u) => u.sisa > 0);
    p.bayar = (p.bayar || []).concat([{ waktu: Date.now(), jumlah: jumlah, metode: metode }]);
    await simpan(p);
    const kunci = 'kasbonBayar-' + ymd(Date.now());
    const hariIni = await DB.ambilSetelan(kunci, []);
    hariIni.push({ waktu: Date.now(), pelangganId: p.id, nama: p.nama, jumlah: jumlah, metode: metode });
    await DB.simpanSetelan(kunci, hariIni);
    return { sisa: sisaTotal(p) };
  }

  // Dipakai Tutup Kasir: uang tunai dari pelunasan kasbon pada hari itu
  async function pelunasanTunaiHari(ms) {
    const daftar = await DB.ambilSetelan('kasbonBayar-' + ymd(ms), []);
    return daftar.filter((x) => x.metode === 'tunai').reduce((s, x) => s + x.jumlah, 0);
  }

  /* ---------------- Tempel pelanggan ke transaksi ---------------- */
  async function tempelPelanggan(t, data) {
    const p = await ambil(terpilih.id);
    if (!p) return;
    const poinDipakai = pakaiPoin ? Math.min(p.poin || 0, Math.ceil((Number(data.diskon) || 0) / NILAI_POIN)) : 0;
    const poinDapat = Math.floor((Number(t.total) || 0) / POIN_PER);

    const db = await DB.buka();
    const tx = db.transaction('transaksi', 'readwrite');
    const st = tx.objectStore('transaksi');
    const selesai = new Promise((ok, gagal) => { tx.oncomplete = ok; tx.onerror = () => gagal(tx.error); });
    const rec = await minta(st.get(t.id));
    rec.pelangganId = p.id;
    rec.pelangganNama = p.nama;
    if (poinDipakai) rec.poinDipakai = poinDipakai;
    await minta(st.put(rec));
    await selesai;
    t.pelangganId = p.id; t.pelangganNama = p.nama;

    p.poin = Math.max(0, (p.poin || 0) - poinDipakai + poinDapat);
    p.totalBelanja = (p.totalBelanja || 0) + (Number(t.total) || 0);
    p.jml = (p.jml || 0) + 1;
    if (t.metode === 'kasbon') {
      p.utang = (p.utang || []).concat([{ trxId: t.id, noNota: t.noNota, tanggal: t.tanggal, total: t.total, terbayar: 0, sisa: t.total }]);
    }
    await simpan(p);
    window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'transaksi' } }));
    App.toast(p.nama + ': +' + poinDapat + ' poin' + (poinDipakai ? ', dipakai ' + poinDipakai : '') + (t.metode === 'kasbon' ? ', dicatat kasbon' : ''), 'sukses', 4000);
  }

  function pasangWrapper() {
    const asli = DB.simpanTransaksi;
    DB.simpanTransaksi = async function (data) {
      if (data && data.metode === 'kasbon' && !terpilih) throw new Error('Pilih pelanggan dulu untuk kasbon');
      const t = await asli.apply(DB, arguments);
      if (terpilih) {
        try { await tempelPelanggan(t, data); } catch (e) { console.error('Pelanggan: gagal mencatat', e); }
        terpilih = null;
        pakaiPoin = false;
        gambarBaris();
      }
      return t;
    };
  }

  /* ---------------- Gaya ---------------- */
  function pasangGaya() {
    if ($('#plGaya')) return;
    const s = document.createElement('style');
    s.id = 'plGaya';
    s.textContent =
      '.pl-isian{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit;margin-bottom:8px}' +
      '.pl-form label{display:block;font-weight:700;font-size:14px;margin:10px 0 4px}' +
      '.pl-daftar{display:grid;gap:8px;max-height:46vh;overflow:auto;margin-top:6px}' +
      '.pl-item{display:flex;justify-content:space-between;align-items:center;gap:10px;text-align:left;width:100%;border:1px solid rgba(0,0,0,.12);background:rgba(79,70,229,.05);border-radius:12px;padding:10px 12px;cursor:pointer;color:inherit;font:inherit}' +
      '.pl-item small{display:block;opacity:.7;font-size:12px}' +
      '.pl-hutang{color:#dc2626;font-weight:800;font-size:13px;white-space:nowrap}' +
      '.pl-lvl{display:inline-block;padding:2px 9px;border-radius:999px;font-size:11px;font-weight:800;margin-left:6px;vertical-align:middle}' +
      '.pl-lvl.reg{background:rgba(0,0,0,.08)}.pl-lvl.silver{background:#e2e8f0;color:#334155}.pl-lvl.gold{background:#fef3c7;color:#b45309}' +
      '.pl-grid{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin:10px 0}' +
      '.pl-grid div{background:rgba(79,70,229,.07);border-radius:12px;padding:10px 12px}' +
      '.pl-grid small{display:block;font-size:12px;opacity:.7}.pl-grid b{font-size:16px}' +
      '.pl-kotak{margin:10px 0;padding:12px;border-radius:14px;background:rgba(220,38,38,.08);border-left:4px solid #dc2626;font-size:14px}' +
      '.pl-kotak .brs{display:flex;justify-content:space-between;gap:8px;margin:4px 0;font-size:13px}' +
      '.pl-terpilih{border:1px solid rgba(79,70,229,.35);background:rgba(79,70,229,.07);border-radius:14px;padding:10px 12px}' +
      '.pl-terpilih small{display:block;opacity:.75;font-size:12px;margin-top:2px}' +
      '.pl-aksi{display:flex;gap:8px;flex-wrap:wrap;margin-top:10px}.pl-aksi .btn{flex:1;white-space:nowrap}' +
      '.pl-riwayat{font-size:12px;opacity:.8;margin-top:10px;line-height:1.6}';
    document.head.appendChild(s);
  }

  /* ---------------- Baris pelanggan di layar Transaksi ---------------- */
  function pasangBaris() {
    const sel = $('#kMetode');
    if (!sel) return false;
    if (!sel.querySelector('option[value="kasbon"]')) {
      const o = document.createElement('option');
      o.value = 'kasbon';
      o.textContent = 'Kasbon (bayar nanti)';
      sel.appendChild(o);
    }
    if ($('#plBaris')) return true;
    const field = sel.closest('.field');
    if (!field) return false;
    const d = document.createElement('div');
    d.id = 'plBaris';
    d.className = 'field';
    field.parentNode.insertBefore(d, field);
    gambarBaris();
    return true;
  }

  async function gambarBaris() {
    const el = $('#plBaris');
    if (!el) return;
    if (!terpilih) {
      el.innerHTML = '<label>Pelanggan (opsional)</label><button type="button" class="btn penuh" id="plPilih">Pilih pelanggan / member</button>';
      $('#plPilih').addEventListener('click', () => bukaDaftar('pilih'));
      return;
    }
    const p = await ambil(terpilih.id);
    if (!p) { terpilih = null; pakaiPoin = false; gambarBaris(); return; }
    const lv = level(p.totalBelanja || 0);
    const hutang = sisaTotal(p);
    el.innerHTML = '<label>Pelanggan</label><div class="pl-terpilih"><b>' + esc(p.nama) + '</b><span class="pl-lvl ' + lv.c + '">' + lv.n + '</span>' +
      '<small>' + (p.poin || 0) + ' poin (bernilai ' + rp((p.poin || 0) * NILAI_POIN) + ')' + (hutang ? ' &middot; <b style="color:#dc2626">punya hutang ' + rp(hutang) + '</b>' : '') + '</small>' +
      '<div class="pl-aksi">' +
      ((p.poin || 0) >= 10 ? '<button type="button" class="btn kecil ' + (pakaiPoin ? 'utama' : '') + '" id="plPoin">' + (pakaiPoin ? 'Poin dipakai (batalkan)' : 'Pakai poin') + '</button>' : '') +
      '<button type="button" class="btn kecil" id="plGanti">Ganti</button><button type="button" class="btn kecil bahaya" id="plLepas">Lepas</button></div></div>';
    $('#plGanti').addEventListener('click', () => bukaDaftar('pilih'));
    $('#plLepas').addEventListener('click', () => {
      if (pakaiPoin) { const kd = $('#kDiskon'); kd.value = ''; kd.dispatchEvent(new Event('input', { bubbles: true })); }
      terpilih = null; pakaiPoin = false; gambarBaris();
    });
    const bp = $('#plPoin');
    if (bp) bp.addEventListener('click', () => {
      const kd = $('#kDiskon');
      if (!pakaiPoin) {
        const sub = Number(($('#kSub').textContent || '').replace(/\D/g, '')) || 0;
        if (!sub) { App.toast('Isi keranjang dulu, baru pakai poin', 'gagal'); return; }
        kd.value = Math.min((p.poin || 0) * NILAI_POIN, sub);
        pakaiPoin = true;
      } else {
        kd.value = '';
        pakaiPoin = false;
      }
      kd.dispatchEvent(new Event('input', { bubbles: true }));
      gambarBaris();
    });
  }

  /* ---------------- Daftar pelanggan (pilih / kelola) ---------------- */
  async function bukaDaftar(mode) {
    App.modalUmum(mode === 'pilih' ? 'Pilih Pelanggan' : 'Pelanggan & Kasbon',
      '<input id="plCari" class="pl-isian" type="search" placeholder="Cari nama atau nomor HP..." autocomplete="off">' +
      '<div id="plDaftar" class="pl-daftar"></div>' +
      '<button class="btn utama penuh" id="plBaru" type="button" style="margin-top:12px">+ Pelanggan Baru</button>');
    let data = await semuaPelanggan();
    for (const p of data) await selaraskan(p);
    data.sort((a, b) => String(a.nama).localeCompare(String(b.nama)));

    const gambar = () => {
      const q = ($('#plCari').value || '').trim().toLowerCase();
      const hasil = data.filter((p) => !q || String(p.nama).toLowerCase().includes(q) || String(p.hp || '').includes(q));
      $('#plDaftar').innerHTML = hasil.length ? hasil.map((p) => {
        const lv = level(p.totalBelanja || 0);
        const h = sisaTotal(p);
        return '<button type="button" class="pl-item" data-id="' + esc(p.id) + '"><span><b>' + esc(p.nama) + '</b><span class="pl-lvl ' + lv.c + '">' + lv.n + '</span>' +
          '<small>' + (p.hp ? esc(p.hp) + ' &middot; ' : '') + (p.poin || 0) + ' poin</small></span>' +
          (h ? '<span class="pl-hutang">Hutang ' + rp(h) + '</span>' : '') + '</button>';
      }).join('') : '<p style="text-align:center;padding:16px 0;opacity:.7">' + (data.length ? 'Tidak ada yang cocok.' : 'Belum ada pelanggan. Tekan "+ Pelanggan Baru".') + '</p>';
      document.querySelectorAll('#plDaftar .pl-item').forEach((b) => b.addEventListener('click', () => {
        if (mode === 'pilih') {
          terpilih = { id: b.dataset.id };
          pakaiPoin = false;
          App.tutupModal('modalUmum');
          gambarBaris();
        } else {
          bukaDetail(b.dataset.id);
        }
      }));
    };
    gambar();
    $('#plCari').addEventListener('input', gambar);
    $('#plBaru').addEventListener('click', () => formPelanggan(null, mode));
  }

  function formPelanggan(p, mode) {
    App.modalUmum(p ? 'Ubah Data Pelanggan' : 'Pelanggan Baru',
      '<div class="pl-form"><label>Nama</label><input id="plNama" class="pl-isian" maxlength="40" value="' + esc(p ? p.nama : '') + '" placeholder="Nama pelanggan">' +
      '<label>Nomor HP / WhatsApp (boleh kosong)</label><input id="plHp" class="pl-isian" type="tel" inputmode="numeric" maxlength="16" value="' + esc(p ? (p.hp || '') : '') + '" placeholder="08xxxxxxxxxx">' +
      '<label>Catatan (boleh kosong)</label><input id="plCat" class="pl-isian" maxlength="80" value="' + esc(p ? (p.catatan || '') : '') + '" placeholder="Misal: langganan, rumah dekat toko">' +
      '<button class="btn utama penuh besar" id="plSimpan" type="button" style="margin-top:8px">Simpan</button></div>');
    $('#plSimpan').addEventListener('click', async () => {
      const nama = $('#plNama').value.trim();
      if (!nama) { App.toast('Nama wajib diisi', 'gagal'); return; }
      const data = p || { id: idBaru(), dibuat: Date.now(), poin: 0, totalBelanja: 0, jml: 0, utang: [], bayar: [] };
      data.nama = nama;
      data.hp = $('#plHp').value.trim();
      data.catatan = $('#plCat').value.trim();
      await simpan(data);
      App.toast('Pelanggan tersimpan', 'sukses');
      if (mode === 'pilih') {
        terpilih = { id: data.id };
        pakaiPoin = false;
        App.tutupModal('modalUmum');
        gambarBaris();
      } else {
        bukaDetail(data.id);
      }
    });
  }

  /* ---------------- Detail pelanggan ---------------- */
  async function bukaDetail(id) {
    let p = await ambil(id);
    if (!p) return;
    p = await selaraskan(p);
    const lv = level(p.totalBelanja || 0);
    const hutang = sisaTotal(p);

    let h = '<div><b style="font-size:18px">' + esc(p.nama) + '</b><span class="pl-lvl ' + lv.c + '">' + lv.n + '</span></div>' +
      '<div style="font-size:13px;opacity:.75;margin-top:2px">' + (p.hp ? esc(p.hp) + ' &middot; ' : '') + 'Sejak ' + tglPendek(p.dibuat) + (p.catatan ? '<br>' + esc(p.catatan) : '') + '</div>' +
      '<div class="pl-grid"><div><small>Poin</small><b>' + (p.poin || 0) + '</b></div><div><small>Total belanja</small><b>' + rp(p.totalBelanja || 0) + '</b></div>' +
      '<div><small>Jumlah transaksi</small><b>' + (p.jml || 0) + '</b></div><div><small>Hutang kasbon</small><b style="color:' + (hutang ? '#dc2626' : '#16a34a') + '">' + (hutang ? rp(hutang) : 'Lunas') + '</b></div></div>';

    if (hutang) {
      h += '<div class="pl-kotak"><b>Rincian hutang</b>' +
        p.utang.slice().sort((a, b) => a.tanggal - b.tanggal).map((u) => '<div class="brs"><span>' + esc(u.noNota) + ' &middot; ' + tglPendek(u.tanggal) + '</span><b>' + rp(u.sisa) + '</b></div>').join('') +
        '<label style="display:block;font-weight:700;margin:12px 0 4px">Jumlah dibayar sekarang (Rp)</label>' +
        '<input id="plJml" class="pl-isian" type="number" inputmode="numeric" min="0" max="' + hutang + '" value="' + hutang + '">' +
        '<select id="plMet" class="pl-isian"><option value="tunai">Tunai</option><option value="qris">QRIS</option><option value="transfer">Transfer</option></select>' +
        '<div class="pl-aksi"><button class="btn hijau" id="plTerima" type="button">Terima Pembayaran</button>' +
        (p.hp ? '<button class="btn" id="plIngat" type="button">Kirim pengingat WA</button>' : '') + '</div></div>';
    }
    h += '<div class="pl-aksi"><button class="btn utama" id="plPakai" type="button">Pakai di Transaksi</button><button class="btn" id="plUbah" type="button">Ubah data</button><button class="btn bahaya" id="plHapus" type="button">Hapus</button></div>';
    if (p.bayar && p.bayar.length) {
      h += '<div class="pl-riwayat"><b>Riwayat pembayaran kasbon</b><br>' + p.bayar.slice(-5).reverse().map((b) => tglPendek(b.waktu) + ' &middot; ' + rp(b.jumlah) + ' (' + esc(b.metode) + ')').join('<br>') + '</div>';
    }
    App.modalUmum('Pelanggan', h);

    const terima = $('#plTerima');
    if (terima) terima.addEventListener('click', async () => {
      try {
        const metode = $('#plMet').value;
        const jumlah = Number($('#plJml').value);
        const hasil = await bayarKasbon(p, jumlah, metode);
        App.toast('Pembayaran ' + rp(jumlah) + ' diterima' + (hasil.sisa ? ', sisa hutang ' + rp(hasil.sisa) : ', hutang LUNAS'), 'sukses', 4500);
        if (p.hp) {
          const teks = 'Halo ' + p.nama + ', pembayaran kasbon sebesar ' + rp(jumlah) + ' sudah kami terima di ' + namaToko() + '. ' +
            (hasil.sisa ? 'Sisa hutang: ' + rp(hasil.sisa) + '.' : 'Hutang sudah lunas.') + ' Terima kasih.';
          App.modalUmum('Pembayaran Diterima',
            '<div class="pl-grid"><div><small>Dibayar</small><b>' + rp(jumlah) + '</b></div><div><small>Sisa hutang</small><b>' + (hasil.sisa ? rp(hasil.sisa) : 'Lunas') + '</b></div></div>' +
            '<div class="pl-aksi"><button class="btn hijau" id="plBukti" type="button">Kirim bukti ke WA pelanggan</button><button class="btn" id="plOk" type="button">Selesai</button></div>');
          $('#plBukti').addEventListener('click', () => kirimWa(p.hp, teks));
          $('#plOk').addEventListener('click', () => App.tutupModal('modalUmum'));
        } else {
          bukaDetail(id);
        }
      } catch (e) {
        App.toast(e.message || 'Gagal menyimpan pembayaran', 'gagal', 4000);
      }
    });
    const ingat = $('#plIngat');
    if (ingat) ingat.addEventListener('click', () => {
      const teks = 'Halo ' + p.nama + ', kami dari ' + namaToko() + ' mengingatkan kasbon Anda sebesar ' + rp(hutang) + ' (' + p.utang.map((u) => u.noNota).join(', ') + '). Mohon dibayar jika sudah ada rezeki. Terima kasih.';
      kirimWa(p.hp, teks);
    });
    $('#plPakai').addEventListener('click', () => {
      terpilih = { id: p.id };
      pakaiPoin = false;
      App.tutupModal('modalUmum');
      App.pindah('transaksi');
      gambarBaris();
    });
    $('#plUbah').addEventListener('click', () => formPelanggan(p, 'kelola'));
    $('#plHapus').addEventListener('click', async () => {
      if (hutang) { App.toast('Tidak bisa dihapus, masih punya hutang ' + rp(hutang), 'gagal', 4000); return; }
      const ya = await App.konfirmasi('Hapus pelanggan ' + p.nama + '? Poinnya ikut hilang.');
      if (!ya) return;
      await hapus(p.id);
      if (terpilih && terpilih.id === p.id) { terpilih = null; pakaiPoin = false; gambarBaris(); }
      App.tutupModal('modalUmum');
      App.toast('Pelanggan dihapus', 'sukses');
    });
  }

  /* ---------------- Kartu di Beranda ---------------- */
  function siapkanKartu() {
    if ($('#plKartu')) return;
    const hal = $('#hal-beranda');
    if (!hal) return;
    const k = document.createElement('div');
    k.id = 'plKartu';
    k.className = 'kartu';
    k.style.marginBottom = '14px';
    const acuan = $('#rkBeranda');
    if (acuan && acuan.parentNode) acuan.parentNode.insertBefore(k, acuan.nextSibling);
    else {
      const sapaan = $('.sapaan', hal);
      if (sapaan && sapaan.nextSibling) hal.insertBefore(k, sapaan.nextSibling); else hal.appendChild(k);
    }
  }

  async function gambarKartu() {
    const el = $('#plKartu');
    if (!el) return;
    const data = await semuaPelanggan();
    for (const p of data) await selaraskan(p);
    const berhutang = data.filter((p) => sisaTotal(p) > 0).sort((a, b) => sisaTotal(b) - sisaTotal(a));
    const total = berhutang.reduce((s, p) => s + sisaTotal(p), 0);
    let h = '<div class="kartu-kepala"><h2>&#128101; Pelanggan &amp; Kasbon</h2></div>';
    if (!data.length) {
      h += '<p style="font-size:14px;margin:0 0 10px;opacity:.85">Belum ada pelanggan. Catat pelanggan supaya mereka dapat poin member dan bisa belanja kasbon.</p>';
    } else {
      h += '<div class="pl-grid"><div><small>Pelanggan</small><b>' + data.length + '</b></div><div><small>Total hutang kasbon</small><b style="color:' + (total ? '#dc2626' : '#16a34a') + '">' + (total ? rp(total) : 'Tidak ada') + '</b></div></div>';
      if (berhutang.length) {
        h += '<div class="pl-kotak">' + berhutang.slice(0, 3).map((p) => '<div class="brs"><span>' + esc(p.nama) + '</span><b>' + rp(sisaTotal(p)) + '</b></div>').join('') +
          (berhutang.length > 3 ? '<div class="brs"><span>dan ' + (berhutang.length - 3) + ' lainnya</span><span></span></div>' : '') + '</div>';
      }
    }
    h += '<div class="pl-aksi"><button class="btn utama" id="plKelola" type="button">Kelola Pelanggan</button><button class="btn" id="plTambah" type="button">+ Baru</button></div>' +
      '<p style="font-size:12px;opacity:.7;margin:10px 0 0">Poin member: belanja Rp 10.000 = 1 poin. 1 poin = diskon Rp 100.</p>';
    el.innerHTML = h;
    $('#plKelola').addEventListener('click', () => bukaDaftar('kelola'));
    $('#plTambah').addEventListener('click', () => { bukaDaftar('kelola'); setTimeout(() => { const b = $('#plBaru'); if (b) b.click(); }, 50); });
  }

  /* ---------------- Mulai ---------------- */
  let jadwal = null;
  function jadwalkan() {
    clearTimeout(jadwal);
    jadwal = setTimeout(() => { gambarKartu(); if ($('#plBaris')) gambarBaris(); }, 600);
  }

  function mulai() {
    pasangGaya();
    pasangWrapper();
    let coba = 0;
    const t = setInterval(() => { coba++; if (pasangBaris() || coba > 30) clearInterval(t); }, 300);
    siapkanKartu();
    gambarKartu();
    window.addEventListener('db-berubah', (e) => {
      const st = e && e.detail && e.detail.store;
      if (st === 'transaksi' || st === 'pengaturan' || st === 'semua') jadwalkan();
    });
  }

  App.siap.then(mulai);
  window.Kasbon = { pelunasanTunaiHari: pelunasanTunaiHari };
})();