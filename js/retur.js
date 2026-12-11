/* =========================================================
   VINKI TOKO - js/retur.js   (Update v2 - Tahap 2)
   Retur sebagian: pelanggan mengembalikan SEBAGIAN barang dari satu nota.
   - Pilih barang dan jumlah yang dikembalikan
   - Pilih alasan, pilih barang masuk stok lagi atau tidak (rusak)
   - Total nota otomatis berkurang, jadi omset, laba, rekap, dan laporan
     ikut benar sendiri
   Tombol "Retur Barang" muncul di Riwayat > klik nota.
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const rp = (n) => App.rupiah(n);
  const esc = (t) => App.esc(t);
  const ALASAN = ['Salah ukuran', 'Barang rusak / cacat', 'Salah ambil', 'Pelanggan batal beli', 'Lainnya'];
  let sibuk = false;
  let idTerakhir = null; // ID nota yang terakhir diklik di Riwayat

  function cariNoNota(teks) {
    const m = /TRX-\d{6}-\d{4}/.exec(teks || '');
    return m ? m[0] : null;
  }

  async function ambilByNota(no) {
    const db = await DB.buka();
    return new Promise((ok, gagal) => {
      const r = db.transaction('transaksi').objectStore('transaksi').index('noNota').getAll(no);
      r.onsuccess = () => ok(r.result[0] || null);
      r.onerror = () => gagal(r.error);
    });
  }

  /* ---------- Simpan retur ke database ---------- */
  async function prosesRetur(id, jumlahPerItem, alasan, stokKembali) {
    const db = await DB.buka();
    const tx = db.transaction(['produk', 'transaksi'], 'readwrite');
    const sp = tx.objectStore('produk');
    const st = tx.objectStore('transaksi');
    const minta = (r) => new Promise((ok, gagal) => { r.onsuccess = () => ok(r.result); r.onerror = () => gagal(r.error); });
    const tunggu = new Promise((ok, gagal) => {
      tx.oncomplete = ok;
      tx.onerror = () => gagal(tx.error);
      tx.onabort = () => gagal(tx.error || new Error('Retur dibatalkan'));
    });

    try {
      const t = await minta(st.get(id));
      if (!t) throw new Error('Transaksi tidak ditemukan');
      if (t.status === 'batal') throw new Error('Transaksi ini sudah dibatalkan');

      let refund = 0, rugi = 0;
      const dikembalikan = [];
      for (let i = 0; i < t.items.length; i++) {
        const it = t.items[i];
        const q = Math.min(Math.max(0, Math.floor(Number(jumlahPerItem[i]) || 0)), it.jumlah);
        if (!q) continue;
        const nilai = q * (Number(it.harga) || 0);
        refund += nilai;
        if (stokKembali) {
          if (it.produkId !== null && it.produkId !== undefined) {
            const p = await minta(sp.get(it.produkId));
            if (p) { p.stok = (p.stok || 0) + q; p.diubah = Date.now(); await minta(sp.put(p)); }
          }
        } else {
          rugi += q * (Number(it.hargaBeli) || 0);
        }
        dikembalikan.push({ nama: it.nama, jumlah: q, harga: it.harga, nilai: nilai });
        it.jumlah -= q;
        it.subtotal = it.jumlah * (Number(it.harga) || 0);
      }
      if (!refund) throw new Error('Pilih dulu barang yang dikembalikan');

      const totalLama = Number(t.total) || 0;
      if (t.totalAwal === undefined) t.totalAwal = totalLama;
      t.items = t.items.filter((it) => it.jumlah > 0);
      t.subtotal = t.items.reduce((s, it) => s + it.subtotal, 0);
      t.total = Math.max(0, totalLama - refund);
      if (!t.items.length) {
        t.total = 0;
        t.status = 'batal';
        t.dibatalkan = Date.now();
      }
      t.retur = (t.retur || []).concat([{ waktu: Date.now(), alasan: alasan, stokKembali: !!stokKembali, refund: refund, rugi: rugi, items: dikembalikan }]);
      await minta(st.put(t));
      await tunggu;
      window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'transaksi' } }));
      window.dispatchEvent(new CustomEvent('db-berubah', { detail: { store: 'produk' } }));
      return { refund: refund, rugi: rugi, selesaiSemua: t.status === 'batal' };
    } catch (e) {
      try { tx.abort(); } catch (x) { /* sudah selesai */ }
      tunggu.catch(() => {});
      throw e;
    }
  }

  /* ---------- Formulir retur ---------- */
  async function formRetur(id) {
    const t = await DB.ambilTransaksi(id);
    if (!t || t.status === 'batal') { App.toast('Nota ini tidak bisa diretur', 'gagal'); return; }

    let h = '<p style="font-size:14px;margin-bottom:8px;opacity:.8">Isi jumlah barang yang dikembalikan pelanggan. Yang tidak dikembalikan biarkan 0.</p>';
    h += '<div class="rt-daftar">' + t.items.map((it, i) =>
      '<div class="rt-baris"><div class="rt-nama"><b>' + esc(it.nama) + '</b><small>' + rp(it.harga) + ' &middot; dibeli ' + it.jumlah + '</small></div>' +
      '<input type="number" class="rt-qty" data-i="' + i + '" min="0" max="' + it.jumlah + '" step="1" value="0" inputmode="numeric"></div>').join('') + '</div>';
    h += '<label class="rt-label">Alasan retur</label><select id="rtAlasan" class="rt-isian">' + ALASAN.map((a) => '<option>' + a + '</option>').join('') + '</select>';
    h += '<label class="rt-cek"><input type="checkbox" id="rtStok" checked> Barang masih bagus, masukkan lagi ke stok</label>';
    h += '<div class="rt-ringkas"><span>Uang dikembalikan ke pelanggan</span><b id="rtRefund">Rp 0</b></div>';
    h += '<div style="display:flex;gap:8px;margin-top:12px"><button class="btn utama" style="flex:1" id="rtProses" type="button" disabled>Proses Retur</button>' +
      '<button class="btn" style="flex:1" data-tutup="modalUmum" type="button">Batal</button></div>';
    App.modalUmum('Retur Barang - ' + t.noNota, h);

    const hitung = () => {
      let total = 0, ada = false;
      document.querySelectorAll('#modalUmumIsi .rt-qty').forEach((inp) => {
        const it = t.items[Number(inp.dataset.i)];
        let q = Math.floor(Number(inp.value) || 0);
        if (q < 0) q = 0;
        if (q > it.jumlah) { q = it.jumlah; inp.value = q; }
        if (q > 0) ada = true;
        total += q * (Number(it.harga) || 0);
      });
      $('#rtRefund').textContent = rp(total);
      $('#rtProses').disabled = !ada;
    };
    document.querySelectorAll('#modalUmumIsi .rt-qty').forEach((inp) => inp.addEventListener('input', hitung));
    $('#rtAlasan').addEventListener('change', () => { $('#rtStok').checked = $('#rtAlasan').value !== 'Barang rusak / cacat'; });

    $('#rtProses').addEventListener('click', async () => {
      const jml = [];
      document.querySelectorAll('#modalUmumIsi .rt-qty').forEach((inp) => { jml[Number(inp.dataset.i)] = Number(inp.value) || 0; });
      const alasan = $('#rtAlasan').value;
      const stok = $('#rtStok').checked;
      const ya = await App.konfirmasi('Proses retur nota ' + t.noNota + '? Uang yang dikembalikan: ' + $('#rtRefund').textContent);
      if (!ya) return;
      try {
        const hasil = await prosesRetur(t.id, jml, alasan, stok);
        App.tutupModal('modalUmum');
        App.toast('Retur diproses. Kembalikan uang ' + rp(hasil.refund) + ' ke pelanggan' + (hasil.selesaiSemua ? ' (nota jadi batal)' : ''), 'sukses', 5000);
      } catch (err) {
        App.toast(err.message || 'Gagal memproses retur', 'gagal', 4000);
      }
    });
  }

  /* ---------- Tempel tombol di detail nota (Riwayat) ---------- */
  async function suntik(isi) {
    if (sibuk) return;
    sibuk = true;
    try {
      const bt = $('#dBatal', isi);
      if (!bt || $('#rtTombol', isi)) return;
      const no = cariNoNota(isi.textContent);
      if (!no) return;
      let t = idTerakhir !== null ? await DB.ambilTransaksi(idTerakhir) : null;
      if (!t || t.noNota !== no) t = await ambilByNota(no);
      if (!t || t.status === 'batal') return;
      if (!$('#dBatal', isi) || $('#rtTombol', isi)) return;

      const b = document.createElement('button');
      b.className = 'btn';
      b.id = 'rtTombol';
      b.type = 'button';
      b.style.flex = '1';
      b.textContent = 'Retur Barang';
      bt.parentNode.insertBefore(b, bt);
      b.addEventListener('click', () => formRetur(t.id));

      if (t.retur && t.retur.length) {
        const p = document.createElement('div');
        p.className = 'rt-riwayat';
        p.innerHTML = '<b>Riwayat retur nota ini</b>' + t.retur.map((r) =>
          '<div>' + esc(App.tgl(r.waktu)) + ' &middot; ' + r.items.map((x) => esc(x.nama) + ' x' + x.jumlah).join(', ') + ' &middot; ' + rp(r.refund) + ' (' + esc(r.alasan) + ')</div>').join('');
        bt.parentNode.parentNode.appendChild(p);
      }
    } catch (e) {
      console.error('Retur: gagal menempel tombol', e);
    } finally {
      sibuk = false;
    }
  }

  function pasangGaya() {
    if ($('#rtGaya')) return;
    const s = document.createElement('style');
    s.id = 'rtGaya';
    s.textContent =
      '.rt-daftar{display:grid;gap:8px}' +
      '.rt-baris{display:flex;align-items:center;justify-content:space-between;gap:10px;background:rgba(79,70,229,.07);border-radius:12px;padding:10px 12px}' +
      '.rt-nama{display:flex;flex-direction:column;min-width:0}.rt-nama small{opacity:.7;font-size:12px}' +
      '.rt-qty{width:76px;padding:10px;border-radius:10px;border:1px solid rgba(0,0,0,.2);font-size:17px;text-align:center}' +
      '.rt-label{display:block;font-weight:700;font-size:14px;margin:14px 0 4px}' +
      '.rt-isian{width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit}' +
      '.rt-cek{display:flex;gap:10px;align-items:center;margin-top:12px;font-size:14px}' +
      '.rt-cek input{width:20px;height:20px}' +
      '.rt-ringkas{display:flex;justify-content:space-between;align-items:center;margin-top:14px;padding:12px 14px;border-radius:14px;background:rgba(22,163,74,.1);font-size:14px}' +
      '.rt-ringkas b{font-size:18px;color:#16a34a}' +
      '.rt-riwayat{margin-top:12px;padding:10px 12px;border-radius:12px;background:rgba(245,158,11,.1);font-size:12px;line-height:1.5}' +
      '.rt-riwayat b{display:block;margin-bottom:2px;font-size:13px}';
    document.head.appendChild(s);
  }

  function mulai() {
    pasangGaya();
    document.addEventListener('click', (e) => {
      const li = e.target.closest && e.target.closest('#rDaftar li[data-id]');
      if (li) idTerakhir = Number(li.dataset.id);
    }, true);
    const isi = $('#modalUmumIsi');
    if (!isi) return;
    new MutationObserver(() => suntik(isi)).observe(isi, { childList: true, subtree: true });
  }

  App.siap.then(mulai);
  window.Retur = { proses: prosesRetur };
})();