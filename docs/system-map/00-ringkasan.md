# Peta sistem — Kampung Inggris Sapen

1. [pasti] Aplikasi menggunakan Next.js App Router; rute halaman berada di `src/app`.
2. [pasti] Layout utama memuat PublicChrome, footer, provider keranjang, dialog, dan toast (`src/app/layout.tsx:4-17,74-82`).
3. [pasti] UI menggunakan React, Tailwind CSS, dan ikon Lucide (`package.json:13-40`).
4. [pasti] Backend data/auth memakai Supabase JS (`src/lib/supabase-server.ts:1-50`).
5. [pasti] Ada penyimpanan lokal JSON/memori selain Supabase (`src/lib/db.ts:25-29,649-704`).
6. [pasti] Katalog kuis dan game live memakai model/tabel berbeda (`src/app/games/page.tsx:1-16`, `supabase/migrations/20261117150000_game_blueprints.sql:1-17`).
7. [pasti] Sesi tatap muka memiliki RPC, presensi, dan API sendiri (`src/app/api/class-sessions/[sessionKey]/route.ts:368-407`).
8. [pasti] Pengiriman email server memakai Nodemailer (`package.json:21`, `src/lib/email.ts:2,25`).
9. [pasti] Payment gateway terhubung lewat modul `src/lib/payment.ts:1` dan API `/api/payments/*`.
10. [pasti] Dokumen migrasi berada di `supabase/migrations/`; skema awal juga ada di `supabase/schema.sql`.
11. [pasti] Fungsi identitas peserta sesi terpusat di `src/lib/class-session-participant.ts:31-61`.
12. [pasti] Admin utama dirender oleh `src/app/admin/page.tsx:1-8` dan `AdminDashboardClient` (`:2,7`).
13. [dugaan] Supabase menjadi sumber data produksi untuk koleksi penting; sebagian API masih memiliki fallback lokal.
14. [pasti] Jalankan lokal dengan `npm run dev`; produksi lokal dengan `npm run build` lalu `npm run start` (`package.json:6-12`).
15. [pasti] URL Supabase, service key, email, dan pembayaran dikonfigurasi melalui environment; hanya nama variabel dicantumkan di peta.

## Indeks dokumen

| File | Cakupan |
|---|---|
| `01-pengguna-akses.md` | identitas, login, otorisasi |
| `02-database.md` | tabel, relasi, kunci |
| `03-fungsi-rls.md` | RPC dan RLS |
| `04-api-halaman.md` | endpoint dan halaman |
| `05-sesi-tatap-muka.md` | pembuatan hingga ekspor sesi |
| `06-kuis-game.md` | kuis, latihan, game live |
| `07-kelas-materi-pembayaran.md` | kelas, materi, cart, transaksi |
| `08-aturan-dan-masalah.md` | aturan, duplikasi, risiko |

## Teknologi dan perintah

| Item | Bukti |
|---|---|
| Next.js 15, React 19, Tailwind 3 | [pasti] `package.json:14,20-21,25,39` |
| Supabase JS, Nodemailer, xlsx | [pasti] `package.json:14,21,27` |
| Dev | [pasti] `npm run dev` |
| Build/start | [pasti] `npm run build`; `npm run start` |
| Typecheck | [dugaan] `npx tsc --noEmit` tersedia bila `tsconfig.json` dan TypeScript terpasang; perintah tidak dijalankan untuk tugas ini |
| Environment | [pasti] Nama yang dirujuk kode meliputi `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM_NAME`, `SMTP_FROM_EMAIL`, `MIDTRANS_SERVER_KEY`, `NEXT_PUBLIC_CONTACT_EMAIL` (`src/lib/supabase-server.ts:6-20`, `src/lib/email.ts:8-20`, `src/app/api/payments/create/route.ts:33-38`, `.env.example:1-31`); nilai sengaja tidak dicantumkan |
