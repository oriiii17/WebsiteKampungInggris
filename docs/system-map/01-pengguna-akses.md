# Pengguna dan akses

Semua keterangan berikut berbasis pemeriksaan kode lokal; status produksi Supabase tidak diperiksa.

## Jenis identitas

| Jenis | Masuk / identitas | Kunci peserta sesi |
|---|---|---|
| Tamu | [pasti] Identitas guest disimpan pada sesi aplikasi dan registration id (`src/lib/auth.ts:100`, `src/lib/class-session-participant.ts:35-38`). | [pasti] `guest:<registration_id>`; sebelum registrasi memakai kunci sementara. |
| Reguler | [pasti] Email/kata sandi Supabase Auth; profil memuat role/origin (`src/app/api/auth/member/route.ts:42-141`). | [pasti] origin + auth user id (`src/lib/class-session-participant.ts:60-61`). |
| Warga kode | [pasti] Kode RW diverifikasi lewat `verify_access_code`; sesi sementara (`src/app/api/auth/warga-rw/route.ts:21-70`). | [pasti] nama tampil + token perangkat, bukan id akun bersama (`src/lib/class-session-participant.ts:52-57`). |
| Warga akun permanen | [pasti] Akun dibuat dari akses warga; login tetap lewat Supabase Auth (`src/app/api/auth/warga-permanent/route.ts:8`, `src/app/api/auth/member/route.ts:108-141`). | [pasti] auth user id; key lama dapat dibawa untuk rekonsiliasi (`src/lib/class-session-participant.ts:46-51`). |
| Pengurus | [pasti] Login admin, role `admin`/`pengurus`/`developer` (`src/lib/auth.ts:188-190`, `src/app/api/auth/admin/route.ts:11`). | [pasti] bukan peserta pada resolver; memiliki identitas staff terpisah (`src/lib/class-session-participant.ts:40-42`). |
| Tutor | [pasti] Akun Auth dengan role tutor; otorisasi per sesi dibuat melalui policy (`src/lib/auth.ts:193-197`, migration `20261117160000_class_sessions_and_attendance.sql:52-63`). | [pasti] resolver menggolongkan sebagai staff/pengelola; bukan pendaftar peserta (`src/lib/class-session-participant.ts:40-42`). |
| Developer | [pasti] Role database yang dapat mengakses fungsi admin (`src/lib/auth.ts:188-190`). | [pasti] diperlakukan sebagai staff. |

## Matriks kapabilitas

`Ya` berarti jalur di kode tersedia, bukan jaminan konfigurasi database produksi.

| Kapabilitas | Tamu | Reguler | Warga kode | Warga akun | Pengurus/tutor |
|---|---:|---:|---:|---:|---:|
| Lihat katalog/detail kelas | [pasti] Ya, konten publik (`src/app/kelas/page.tsx:113`, `src/app/kelas/[slug]/page.tsx:35`) | [pasti] Ya | [pasti] Ya | [pasti] Ya | [pasti] Ya |
| Materi kelas berbayar | [pasti] Tidak tanpa akses (`src/app/api/reader/[slug]/route.ts:34`) | [pasti] bergantung enrollment/subscription | [pasti] akses warga/kelas menurut guard | [pasti] bergantung entitlement | [pasti] admin/tutor dikecualikan guard |
| Kuis publik | [pasti] Ya; tidak simpan riwayat personal (`src/app/games/page.tsx:12-16`) | [pasti] Ya; riwayat dapat disimpan | [pasti] Ya; bukan akun permanen | [pasti] Ya | [pasti] Ya |
| Latihan mandiri | [pasti] Akses bergantung hak kelas (`src/app/games/[gameId]/page.tsx:6-31`) | [pasti] kelas tertaut/diakses | [pasti] kelas/sesi yang berhak | [pasti] kelas/sesi yang berhak | [pasti] akses pengelola |
| Sesi tatap muka | [pasti] daftar sebagai tamu, perlu approval bila sesi mengharuskan | [pasti] bergabung sebagai anggota | [pasti] bergabung sebagai warga | [pasti] bergabung sebagai anggota | [pasti] buat/kelola sesuai role |
| Game live | [pasti] Bergabung dengan PIN | [pasti] Bergabung dengan PIN | [pasti] Bergabung dengan PIN | [pasti] Bergabung dengan PIN | [pasti] host bila role berwenang |
| Admin | [pasti] Tidak | [pasti] Tidak kecuali role admin | [pasti] Tidak | [pasti] Tidak kecuali role admin | [pasti] pengurus/developer; tutor terbatas |

## Sesi dan otorisasi

- [pasti] Cookie sesi aplikasi dibaca server oleh `src/lib/auth.ts`; idle timeout diterapkan pada sesi yang sudah ada (`src/lib/auth.ts:100-160`).
- [pasti] Cookie Supabase Auth pengguna diteruskan untuk RPC anggota; Kode Akses memakai klien server/service-role sesuai jalurnya (`src/app/api/class-sessions/[sessionKey]/route.ts:180-205`).
- [pasti] Role guard: `isAdminSession`, `isTutorSession`, `canManageClassSessions` (`src/lib/auth.ts:178-197`).
- [dugaan] Pengguna role umum dapat memiliki batasan tambahan dari row-level security aktual; database remote tidak diperiksa.
