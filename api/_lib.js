/* VINKI TOKO - api/_lib.js
   Alat bersama untuk fungsi server (Vercel). File berawalan "_" tidak
   menjadi alamat web, hanya dipakai file lain. */
const crypto = require('crypto');
const { neon } = require('@neondatabase/serverless');

let sql = null;
let siap = null;

function db() {
  if (!sql) {
    if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL belum diisi di Vercel');
    sql = neon(process.env.DATABASE_URL);
  }
  return sql;
}

// Buat tabel otomatis kalau belum ada
function siapkan() {
  if (!siap) {
    siap = (async () => {
      const q = db();
      await q`create table if not exists toko_setelan (
        id text primary key, tujuan text not null default '', aktif boolean not null default false,
        diperbarui timestamptz not null default now())`;
      await q`create table if not exists toko_rekap (
        id text not null, jenis text not null, periode text not null, teks text not null,
        diperbarui timestamptz not null default now(), primary key (id, jenis, periode))`;
      await q`create table if not exists toko_terkirim (
        id text not null, jenis text not null, periode text not null,
        waktu timestamptz not null default now(), primary key (id, jenis, periode))`;
    })();
    siap.catch(() => { siap = null; });
  }
  return siap;
}

function bacaBody(req) {
  let b = req.body;
  if (typeof b === 'string') { try { b = JSON.parse(b); } catch (e) { b = {}; } }
  return b && typeof b === 'object' ? b : {};
}

// Cek kode rahasia toko dari header. Kembalikan id toko (hash) atau null.
function cekKunci(req) {
  const kirim = String(req.headers['x-vinki-kunci'] || '').trim();
  const boleh = String(process.env.VINKI_KUNCI || '').split(',').map((s) => s.trim()).filter(Boolean);
  if (!kirim || !boleh.length) return null;
  const a = Buffer.from(kirim);
  let cocok = false;
  for (const k of boleh) {
    const b = Buffer.from(k);
    if (a.length === b.length && crypto.timingSafeEqual(a, b)) cocok = true;
  }
  if (!cocok) return null;
  return crypto.createHash('sha256').update(kirim).digest('hex').slice(0, 32);
}

function normalNomor(no) {
  no = String(no || '').replace(/\D/g, '');
  if (no.startsWith('0')) no = '62' + no.slice(1);
  else if (no.startsWith('8')) no = '62' + no;
  return no;
}

// Waktu WIB (UTC+7) sebagai objek tanggal yang dibaca pakai getUTC*
function wib(ms) { return new Date((ms === undefined ? Date.now() : ms) + 7 * 3600 * 1000); }
function dua(n) { return String(n).padStart(2, '0'); }
function ymd(d) { return d.getUTCFullYear() + '-' + dua(d.getUTCMonth() + 1) + '-' + dua(d.getUTCDate()); }
function jamWib(ms) { const d = wib(ms); return dua(d.getUTCHours()) + ':' + dua(d.getUTCMinutes()); }

// Periode yang sedang berjalan (WIB)
function periodeSekarang() {
  const d = wib();
  const hari = d.getUTCDay();                       // 0 = Minggu
  const senin = new Date(d.getTime() - ((hari + 6) % 7) * 86400000);
  const besok = new Date(d.getTime() + 86400000);
  return {
    harian: ymd(d),
    mingguan: ymd(senin),
    bulanan: d.getUTCFullYear() + '-' + dua(d.getUTCMonth() + 1) + '-01',
    hariMinggu: hari === 0,
    akhirBulan: besok.getUTCDate() === 1
  };
}

async function kirimFonnte(tujuan, pesan) {
  if (!process.env.FONNTE_TOKEN) throw new Error('FONNTE_TOKEN belum diisi di Vercel');
  const no = normalNomor(tujuan);
  if (no.length < 10) throw new Error('Nomor tujuan WA belum benar');
  const r = await fetch('https://api.fonnte.com/send', {
    method: 'POST',
    headers: { Authorization: process.env.FONNTE_TOKEN, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ target: no, message: pesan, countryCode: '62' }).toString()
  });
  let j = {};
  try { j = await r.json(); } catch (e) { /* abaikan */ }
  if (!r.ok || j.status === false || j.Status === false) throw new Error('Fonnte menolak: ' + (j.reason || j.detail || r.status));
  return j;
}

const JUDUL = { harian: 'REKAP HARIAN', mingguan: 'REKAP MINGGUAN', bulanan: 'REKAP BULANAN' };

// Susun pesan dari data yang tersinkron
async function susunPesan(id, jenis, periode) {
  const q = db();
  const baris = await q`select teks, diperbarui from toko_rekap where id = ${id} and jenis = ${jenis} and periode = ${periode}`;
  if (!baris.length) {
    return '*' + JUDUL[jenis] + '*\n\nData penjualan belum tersinkron dari HP kasir. Buka aplikasi Vinki Toko di HP kasir (harus online), lalu tunggu sebentar.';
  }
  const t = baris[0];
  return t.teks + '\n\n_Data tersinkron dari HP kasir: ' + jamWib(new Date(t.diperbarui).getTime()) + ' WIB_';
}

// Kirim satu rekap. paksa = abaikan catatan "sudah terkirim"
async function kirimRekapToko(id, tujuan, jenis, periode, paksa) {
  const q = db();
  if (!paksa) {
    const kunci = await q`insert into toko_terkirim (id, jenis, periode) values (${id}, ${jenis}, ${periode}) on conflict do nothing returning id`;
    if (!kunci.length) return { jenis: jenis, periode: periode, hasil: 'sudah pernah dikirim' };
  }
  try {
    const pesan = await susunPesan(id, jenis, periode);
    await kirimFonnte(tujuan, pesan);
    return { jenis: jenis, periode: periode, hasil: 'terkirim' };
  } catch (e) {
    if (!paksa) await q`delete from toko_terkirim where id = ${id} and jenis = ${jenis} and periode = ${periode}`;
    return { jenis: jenis, periode: periode, hasil: 'gagal: ' + (e.message || e) };
  }
}

module.exports = { db, siapkan, bacaBody, cekKunci, normalNomor, periodeSekarang, kirimRekapToko, wib, ymd };