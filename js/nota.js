/* =========================================================
   VINKI TOKO - js/nota.js   (Update v3 - Tahap 1)
   Struk nota ke WhatsApp yang rapi:
   - Nomor WA pelanggan terisi otomatis (kalau pelanggan dipilih saat transaksi)
   - Kalau belum ada nomor, bisa ketik nomor atau pilih kontak di WhatsApp
   - Isi struk lengkap: barang, diskon, retur, kasbon (sisa hutang), poin member
   - Tombol WhatsApp juga muncul di Riwayat > klik nota
   ========================================================= */
(function () {
  'use strict';

  const $ = (s, r) => (r || document).querySelector(s);
  const rp = (n) => App.rupiah(n);
  const fmt = (n) => Math.round(Number(n) || 0).toLocaleString('id-ID');
  const NAMA_METODE = { tunai: 'Tunai', qris: 'QRIS', transfer: 'Transfer', kasbon: 'Kasbon (belum dibayar)' };
  let sibuk = false;
  let idTerakhir = null; // nota yang terakhir diklik di Riwayat

  function normalNomor(no) {
    no = String(no || '').replace(/\D/g, '');
    if (no.startsWith('0')) no = '62' + no.slice(1);
    else if (no.startsWith('8')) no = '62' + no;
    return no;
  }
  function nomorValid(no) { return no.length >= 10 && no.length <= 15 && no.startsWith('62'); }

  function cariNoNota(teks) {
    const m = /TRX-\d{6}-\d{4}/.exec(teks || '');
    return m ? m[0] : null;
  }

  async function ambilByNota(no) {
    const db = await DB.buka();
    return new Promise((ok, gagal) => {
      const r = db.transaction('transaksi').objectStore('transaksi').index('noNota').getAll(no);
      r.onsuccess = () => ok(r.result.length ? r.result[r.result.length - 1] : null);
      r.onerror = () => gagal(r.error);
    });
  }

  async function ambilTrx(wadah) {
    if (idTerakhir) {
      const t = await DB.ambilTransaksi(idTerakhir);
      const no = cariNoNota(wadah.textContent);
      if (t && (!no || t.noNota === no)) return t;
    }
    const no = cariNoNota(wadah.textContent);
    return no ? ambilByNota(no) : null;
  }

  /* ---------- Susun teks struk ---------- */
  async function susunTeks(t) {
    const s = App.setelan || {};
    let pel = null;
    if (t.pelangganId) pel = await DB.ambilSetelan('pelanggan-' + t.pelangganId, null);

    const L = [];
    L.push('*' + (s.namaToko || 'Vinki Toko') + '*');
    if (s.alamatToko) L.push(s.alamatToko);
    L.push('------------------------');
    L.push('No: ' + t.noNota);
    L.push(App.tgl(t.tanggal));
    if (t.kasir) L.push('Kasir: ' + t.kasir);
    if (pel) L.push('Pelanggan: ' + pel.nama);
    L.push('------------------------');
    t.items.forEach((i) => {
      L.push(i.nama);
      L.push('  ' + i.jumlah + ' x ' + fmt(i.harga) + ' = ' + fmt(i.subtotal));
    });
    L.push('------------------------');
    if (t.retur && t.retur.length) {
      L.push('Total awal: Rp ' + fmt(t.totalAwal || (Number(t.total) + t.retur.reduce((a, r) => a + (r.refund || 0), 0))));
      t.retur.forEach((r) => L.push('Retur: -Rp ' + fmt(r.refund)));
    } else if (t.diskon > 0) {
      L.push('Subtotal: Rp ' + fmt(t.subtotal));
      L.push('Diskon: -Rp ' + fmt(t.diskon));
    }
    L.push('*TOTAL: Rp ' + fmt(t.total) + '*');
    if (t.metode === 'tunai') {
      L.push('Bayar: Rp ' + fmt(t.bayar));
      L.push('Kembali: Rp ' + fmt(t.kembalian));
    } else if (t.metode === 'kasbon') {
      let sisa = Number(t.total) || 0;
      if (pel) {
        const u = (pel.utang || []).find((x) => x.trxId === t.id);
        sisa = u ? u.sisa : 0;
      }
      L.push('Pembayaran: Kasbon');
      L.push(sisa > 0 ? '*BELUM LUNAS - sisa Rp ' + fmt(sisa) + '*' : '*LUNAS*');
    } else {
      L.push('Bayar: ' + (NAMA_METODE[t.metode] || t.metode));
    }
    if (t.status === 'batal') L.push('*** NOTA DIBATALKAN ***');
    if (pel) {
      L.push('------------------------');
      L.push('Poin kamu: ' + (pel.poin || 0) + ' poin');
    }
    L.push('------------------------');
    L.push(s.footerNota || 'Terima kasih sudah belanja!');
    return { teks: L.join('\n'), hp: pel ? pel.hp : '' };
  }

  function bukaWa(hp, teks) {
    const no = normalNomor(hp);
    const url = (no ? 'https://wa.me/' + no : 'https://wa.me/') + '?text=' + encodeURIComponent(teks);
    window.open(url, '_blank');
  }

  /* ---------- Tombol WhatsApp ---------- */
  async function kirimNota(t) {
    const { teks, hp } = await susunTeks(t);
    const no = normalNomor(hp);
    if (nomorValid(no)) { bukaWa(no, teks); return; }

    // Nomor belum ada: tanya dulu
    App.modalUmum('Kirim Nota ke WhatsApp',
      '<div class="nt-form"><label for="ntNomor" style="display:block;font-weight:700;font-size:14px;margin-bottom:4px">Nomor WA pelanggan</label>' +
      '<input id="ntNomor" type="tel" inputmode="numeric" maxlength="16" placeholder="08xxxxxxxxxx" ' +
      'style="width:100%;padding:12px;border-radius:12px;border:1px solid rgba(0,0,0,.2);font-size:16px;background:#fff;color:inherit;margin-bottom:10px">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap">' +
      '<button class="btn hijau" id="ntKirim" type="button" style="flex:1;white-space:nowrap">Kirim ke nomor ini</button>' +
      '<button class="btn" id="ntKontak" type="button" style="flex:1;white-space:nowrap">Pilih kontak di WA</button></div>' +
      '<p style="font-size:12px;opacity:.7;margin:10px 0 0">Tips: catat pelanggan di menu Pelanggan, lalu pilih dia saat transaksi, supaya nomornya terisi sendiri.</p></div>');
    $('#ntKirim').addEventListener('click', () => {
      const n = normalNomor($('#ntNomor').value);
      if (!nomorValid(n)) { App.toast('Nomor WA belum benar', 'gagal'); return; }
      bukaWa(n, teks);
    });
    $('#ntKontak').addEventListener('click', () => bukaWa('', teks));
  }

  /* ---------- Pasang ke nota yang tampil di modal ---------- */
  async function pasangDiModal() {
    if (sibuk) return;
    const wadah = $('#modalUmumIsi');
    const kertas = wadah && wadah.querySelector('#notaCetak');
    if (!kertas || kertas.dataset.nt === '1') return;
    sibuk = true;
    try {
      const t = await ambilTrx(wadah);
      if (!t) return;
      kertas.dataset.nt = '1';

      // rapikan tulisan "kasbon" mentah di nota
      wadah.querySelectorAll('.nota .baris span').forEach((sp) => {
        if (sp.textContent.trim().toLowerCase() === 'kasbon') sp.textContent = 'Kasbon (belum dibayar)';
      });

      // 1) nota baru selesai bayar: ganti tombol WhatsApp lama
      const lama = $('#nWa', wadah);
      if (lama) {
        const baru = lama.cloneNode(true);
        baru.textContent = 'WhatsApp';
        lama.parentNode.replaceChild(baru, lama);
        baru.addEventListener('click', () => kirimNota(t));
        return;
      }
      // 2) detail dari Riwayat: tambah tombol WhatsApp
      if (!$('#ntWa', wadah)) {
        const cetak = $('#dCetak', wadah);
        if (cetak) {
          const b = document.createElement('button');
          b.className = 'btn hijau';
          b.style.flex = '1';
          b.id = 'ntWa';
          b.type = 'button';
          b.textContent = 'WhatsApp';
          b.addEventListener('click', () => kirimNota(t));
          cetak.parentNode.insertBefore(b, cetak.nextSibling);
        }
      }
    } catch (e) {
      console.error('Nota: gagal memasang tombol WA', e);
    } finally {
      sibuk = false;
    }
  }

  function mulai() {
    document.addEventListener('click', (e) => {
      const li = e.target.closest && e.target.closest('#rDaftar li[data-id]');
      if (li) idTerakhir = Number(li.dataset.id) || li.dataset.id;
    }, true);
    const wadah = $('#modalUmumIsi');
    if (!wadah) return;
    new MutationObserver(() => { pasangDiModal(); }).observe(wadah, { childList: true });
    window.Nota = { kirim: kirimNota, teks: susunTeks };
  }

  App.siap.then(mulai);
})();