# Sesi tatap muka

## Alur ujung-ke-ujung

| Tahap | Alur dan bukti |
|---|---|
| Buat | [pasti] Pengelola memilih kelas/jadwal/persetujuan pada `/sesi/kelola`; API `POST /api/class-sessions` menulis sesi (`src/app/sesi/kelola/page.tsx:5`, `src/app/api/class-sessions/route.ts:39`). |
| Kode | [pasti] `class_sessions.code` unik, 6 karakter uppercase alfanumerik (`20261117160000_class_sessions_and_attendance.sql:5-18`). |
| Join guest | [pasti] `/sesi/[code]` mengirim nama/WhatsApp ke `register_class_session_guest`; status awal pending atau approved mengikuti pengaturan sesi (`src/app/api/class-sessions/[sessionKey]/route.ts:273-350`; migration function). |
| Join akun | [pasti] anggota lewat `register_class_session_member`; reguler memakai client JWT agar `auth.uid()` cocok, warga kode memakai identitas sesi resident (`src/app/api/class-sessions/[sessionKey]/route.ts:180-205`; `20261205150000_reconcile_permanent_warga_session_identity.sql:26-38`). |
| Identitas | [pasti] `resolveParticipant` membedakan guest, regular, warga kode, warga akun permanen, staff; kode sementara memakai nama + token perangkat (`src/lib/class-session-participant.ts:31-61`). |
| Approval | [pasti] pengurus/tutor berwenang memproses status lewat endpoint sesi dan RPC `approve_class_session_guest`; status peserta disimpan pada data pendaftaran/presensi (`src/app/api/class-sessions/[sessionKey]/route.ts:220`, `20261205120000_session_member_auth_rpc_errors.sql:88-115`). |
| Presensi | [pasti] key peserta dicatat pada `class_session_attendance`; guest registration FK dapat di-null-kan saat pendaftaran dihapus (`20261117160000_class_sessions_and_attendance.sql:30-43`). |
| Game sesi | [pasti] pemilihan game tertaut melalui `class_session_games`; host membuat PIN live melalui `/api/game/live/create` (`20261120150000_class_session_games.sql:1-14`; `src/app/api/game/live/create/route.ts:58-137`). |
| Tutup | [pasti] status `class_sessions` open/closed; operasi close/auto-close ada pada API/service sesi (`src/app/api/class-sessions/[sessionKey]/route.ts:402-407`, `src/lib/close-expired-class-sessions.ts:1`). |
| Hapus | [pasti] sesi memiliki attendance/guests/game links cascade dari session; class FK ke session RESTRICT (`20261117160000_class_sessions_and_attendance.sql:22,32`; `20261118120000_sessions_from_classes.sql:14`). |
| Ekspor | [pasti] export membaca metadata sesi dan daftar attendance (`src/app/api/class-sessions/[sessionKey]/export/route.ts:18-23`). |

## Per jenis peserta

| Jenis | Hasil saat join |
|---|---|
| Tamu | [pasti] pendaftaran tamu bernama; approval dapat menahan masuk; guest id jadi referensi presensi. |
| Reguler | [pasti] memakai user id dan nama profil; jika persetujuan dibutuhkan menunggu approval; key origin+auth id. |
| Warga kode | [pasti] sesi sementara; nama peserta bisa ditentukan pada join; key nama+token perangkat supaya akun RW bersama tidak menyatukan orang. |
| Warga akun permanen | [pasti] key auth id; key lama dapat direkonsiliasi pada RPC terbaru (`supabase/migrations/20261205150000_reconcile_permanent_warga_session_identity.sql:1`). |
| Tutor/pengurus | [pasti] otorisasi manajemen dari role; bukan pendaftaran peserta lewat resolver. |

## Status dan batas

- [pasti] Status SQL pendaftaran utama meliputi pending/approved; migrasi rejection menambahkan status penolakan (`supabase/migrations/20261118160000_class_session_guest_rejection.sql:1`).
- [pasti] Exception RPC mencakup sesi tidak ditemukan/ditutup/belum dimulai/penuh, peserta tidak valid, unauthorized, dan pendaftaran yang sudah diproses (`20261205120000_session_member_auth_rpc_errors.sql:26-49,102-115`).
- [dugaan] Apakah production sudah menerapkan semua migrasi hingga 20261205150000 tidak dapat dipastikan dari repo; verifikasi di dashboard Supabase.
- [pasti] Export yang ditemukan mencakup CSV/response berbasis route; format dan audit privasi lebih rinci tidak diverifikasi.
