# Aturan tertanam, duplikasi, dan risiko regresi

## Aturan yang terbukti

| Aturan | Lokasi |
|---|---|
| [pasti] Kelas/enrollment dibaca Supabase langsung setelah sumber tunggal ditetapkan; koleksi lain masih memiliki jalur lokal/merge. | `src/lib/db.ts:25-29,119,341,649-704` |
| [pasti] Data lokal disimpan di `.data/db.json` lokal atau `/tmp/.data/db.json` pada Vercel; ada penyimpanan file/memory untuk aset/data tambahan. | `src/lib/db.ts:25-29` |
| [pasti] Jenis role mengendalikan admin, tutor, akses protected routes, dan sesi idle. | `src/lib/auth.ts:34-49,100-197` |
| [pasti] Member RPC memverifikasi JWT dan `auth.uid()` untuk peserta umum; warga kode memakai service-role path dan resident type. | `20261205120000_session_member_auth_rpc_errors.sql:26-38`, `src/app/api/class-sessions/[sessionKey]/route.ts:180-205` |
| [pasti] Data kelas yang memiliki sesi tatap muka terbuka tidak boleh dihapus; sesi closed/history tetap berelasi dengan kelas lewat RESTRICT FK. | `src/app/api/admin/classes/route.ts:167-171`, `20261118120000_sessions_from_classes.sql:14` |
| [pasti] Pembelian/ownership memakai beberapa jejak data: enrollment, JSON class_ids pada order, dan subscriptions lama. | `supabase/schema.sql:95-109`, `202611220002_class_ownership_and_checkout.sql:15-35` |
| [pasti] Review UI/API nonaktif, tetapi tabel/migrasi tetap ada. | `src/app/api/admin/testimoni/route.ts:7-10`, `supabase/migrations/202611220001_create_reviews.sql:1-55` |
| [pasti] Legacy quiz tables `games/game_soal` tetap ada berdampingan dengan `game_blueprints`; `live-game` memakai `game_sessions` terpisah. | `supabase/schema.sql:165-183`, `20261117150000_game_blueprints.sql:1-17`, `20261117130000_live_game_sessions.sql:1-25` |

## Duplikasi / ketidakselarasan

- [pasti] Dokumen skema awal dan banyak migration berdekatan mendefinisikan ulang RPC; definisi guest/member berkembang dari waktu ke waktu (`supabase/migrations/20261117160000_class_sessions_and_attendance.sql:65`, `supabase/migrations/20261118120000_sessions_from_classes.sql:28`, `supabase/migrations/20261205120000_session_member_auth_rpc_errors.sql:3`, `supabase/migrations/20261205150000_reconcile_permanent_warga_session_identity.sql:1`).
- [pasti] Tabel kelas/ownership dan game mengandung referensi berbasis teks/email/JSON selain FK; penghapusan atau pergantian email perlu sinkronisasi eksplisit (`supabase/schema.sql:95-109,152-163`, `supabase/migrations/202611220002_class_ownership_and_checkout.sql:18-35`).
- [pasti] Akses kode warga punya tabel/flow legacy dan flow Kode Akses baru (`rw_codes`, `access_codes`, `rw_access_codes`, `rw_code_settings`).
- [dugaan] Kolom legacy tertentu (misalnya fields lama di game settings atau avatar/team pada live players) mungkin masih ada tanpa UI aktif; pemakaian runtime seluruh kolom tidak dipastikan dengan scan deklarasi.
- [pasti] `verify_access_code` dipanggil dari app tetapi deklarasi fungsi tidak ditemukan pada SQL lokal yang diperiksa (`src/app/api/auth/warga-rw/route.ts:36`; `rg` migrations tidak menemukan definisinya).

## Dugaan risiko regresi

| Risiko | Kenapa |
|---|---|
| [pasti] Perubahan resolver peserta sesi dapat memecah guest, reguler, warga kode, warga akun, atau staff karena jalur menggunakan key dan role berbeda. | Resolver dipakai pada API sesi, active-class-session, akses materi, score, dan navbar. |
| [pasti] Perubahan kunci peserta dapat membuat presensi terlihat ganda/yatim. | Attendance participant key adalah teks, sementara relasi akun tidak selalu FK. |
| [pasti] Hapus kelas dapat gagal atau menyisakan order yatim. | Class sessions memakai RESTRICT; order class_ids JSONB tanpa FK. |
| [pasti] Perubahan penyimpanan `readLocalDb/writeLocalDb` berisiko menghidupkan kembali atau menghilangkan entri koleksi fallback. | Fungsi sinkronisasi dan merge ada pada `src/lib/db.ts:119,341,649-704`. |
| [dugaan] Perubahan cache/invalidasi publik dapat membuat katalog dan admin berbeda sementara. | Public page memakai cache helper; admin memakai endpoint berbeda. |
| [pasti] Mengubah status/tujuan blueprint dapat menghilangkan kuis dari katalog, latihan kelas, atau host sesi karena filter destination/status berbeda. | `src/app/api/games/route.ts:34-71`, `src/app/api/game/live/create/route.ts:58-83`. |
| [pasti] Perubahan aturan idle/logout dapat menghapus sebagian cookie atau storage tetapi meninggalkan token Auth paralel. | Auth sesi aplikasi dan Supabase client punya sumber storage yang berbeda (`src/lib/auth.ts:6-11`, `src/lib/session-sync.ts:1`, `src/lib/supabase-server.ts:1-20`). |
| [dugaan] Policy remote dapat berbeda dari migration repository, terutama jika migration belum diaplikasikan berurutan. | Database remote tidak diinspeksi. |

## Tidak diketahui tanpa akses runtime/remote

- [pasti] Status migrasi yang benar-benar diterapkan, policy remote, bucket/storage settings, mode pembayaran aktif, nilai environment, dan data nyata tidak diperiksa.
- [pasti] Skema aktual/constraint live tidak dapat dijamin hanya dari file SQL; verifikasi Supabase diperlukan sebelum operasi data atau diagnosis insiden produksi.
