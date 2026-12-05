# Fungsi database dan RLS

Sumber: deklarasi SQL yang terlacak di `supabase/schema.sql:1` dan migration, misalnya `supabase/migrations/20261117160000_class_sessions_and_attendance.sql:5`. Fungsi dengan beberapa migrasi ditulis sekali sebagai versi evolusi; versi remote aktif tidak diverifikasi.

## Fungsi (RPC/trigger-like routines)

| Fungsi | Parameter → hasil / error penting | `auth.uid()` |
|---|---|---|
| `register_class_session_guest` | [pasti] code/name/WhatsApp → data registration/session/status; melempar `SESSION_CLOSED`, pada versi berkapasitas `SESSION_FULL` (`20261117160000_class_sessions_and_attendance.sql:65-95`; versi terbaru menambah WhatsApp opsional). | [pasti] tidak dipakai pada fungsi pendaftaran tamu. |
| `approve_class_session_guest` | [pasti] registration/session UUID → boolean atau exception `SESSION_CLOSED`, `NOT_AUTHORIZED`, `REGISTRATION_ALREADY_PROCESSED`, `SESSION_FULL` (`20261205120000_session_member_auth_rpc_errors.sql:88-115`). | [pasti] ya, cek role pengurus/developer/tutor. |
| `get_class_session_info` | [pasti] kode → detail sesi dan hitungan hadir (`20261118120000_sessions_from_classes.sql:63-73`). | [pasti] tidak tampak pada definisi SQL terpilih. |
| `get_guest_class_session` | [pasti] kode + registration id → sesi/status peserta/detail kelas (`20261118120000_sessions_from_classes.sql:75-84`). | [pasti] tidak tampak pada definisi SQL terpilih. |
| `mark_member_class_attendance` | [pasti] kode + participant key/name → session/attendance ids; kondisi sesi tertutup/penuh (`20261118120000_sessions_from_classes.sql:86-98`). | [pasti] tidak tampak pada versi deklarasi ini. |
| `get_member_class_session` | [pasti] kode + participant key → detail sesi/kelas (`20261118120000_sessions_from_classes.sql:99-110`; signature berkembang). | [pasti] tidak tampak pada definisi yang ditemukan. |
| `register_class_session_member` | [pasti] code, auth user id, type, key, name → registration/session/title/status; exception `UNAUTHORIZED`, `INVALID_PARTICIPANT`, `SESSION_NOT_FOUND/CLOSED/NOT_STARTED/FULL` (`20261205150000_reconcile_permanent_warga_session_identity.sql:1-51`). | [pasti] ya untuk akun reguler; resident ditangani jalur service-role. |
| `join_game_session` | [pasti] PIN, player id/name (signature berevolusi) → JSONB; membuat/mengambil player (`20261117130000_live_game_sessions.sql:38`). | [dugaan] tidak ditemukan pemanggilan `auth.uid()` pada definisi yang ditelusuri. |
| `set_class_session_games` | [pasti] session UUID + game id array → void, mengganti relasi game sesi (`20261120150000_class_session_games.sql:40`). | [dugaan] policy manager menjadi batas akses; tubuh fungsi perlu dirujuk untuk kondisi rinci. |
| `record_game_blueprint_play` | [pasti] game id → integer hitungan bermain (`20261120150000_game_blueprint_session_status.sql:8`). | [dugaan] tidak ditemukan penggunaan `auth.uid()` pada deklarasi terpilih. |
| `delete_class_with_enrollments` | [pasti] class id → boolean; menghapus turunan sesuai migration (`202611240003_delete_class_dependencies.sql:1`). | [pasti] security invoker; hak mengikuti caller/RLS (`202611240003_delete_class_dependencies.sql:4`). |
| `consume_auth_email_rate_limit` | [pasti] hash email/IP, limit, detik jendela → hasil rate-limit (`202611220003_auth_email_rate_limits.sql:14`). | [pasti] tidak tercantum pada signature; tubuh menggunakan hash. |
| `purge_expired_game_score_history` | [pasti] tanpa argumen → void, menghapus riwayat lama (`202611220002_game_score_history_retention.sql:6`). | [pasti] tidak tampak pada definisi terindeks. |
| `verify_access_code` | [pasti] dipanggil dengan `p_code` dari route (`src/app/api/auth/warga-rw/route.ts:36`). [pasti] definisi tidak ditemukan pada SQL yang discan. | tidak ditemukan. |

## Ringkasan policy RLS

| Tabel | Policy yang terbukti dari file lokal |
|---|---|
| `classes` | [pasti] select publik dan admin/service all pada `migration-fix-classes.sql:173-189`; migrasi lain membatasi published/admin (`20261117120000_published_content_rls.sql:4-10`). |
| `enrollments` | [pasti] policy publik lama kemudian diganti admin-only (`migration-fix-classes.sql:191-207`, `20261117120000_published_content_rls.sql:12-17`). |
| `profiles` | [pasti] read-own (`supabase/migration-admin-auth-role.sql:30-35`); FK auth cascade tercatat (`supabase/migration-admin-auth-role.sql:4`). |
| `subscription_plans` | [pasti] publik baca aktif; authenticated read; pengurus insert/update/delete (`20261117090000_subscription_plans_rls.sql:25-87`). |
| `module_pages` | [pasti] policy published (`20261117120000_published_content_rls.sql:19`). Policy tabel materi lainnya tidak ditemukan pada hasil pencarian policy. |
| `games`, `game_soal` | [pasti] baca publik, tulis service/admin (`supabase/schema.sql:209-226`). |
| `game_blueprints` | [pasti] public/independent read; admin write; session-linked read berkembang (`20261117150000_game_blueprints.sql:17-32`, `20261120190000_game_blueprint_destinations.sql:27-30`, `20261120150000_class_session_games.sql:34-38`). |
| `class_sessions`, `class_session_guests`, `class_session_attendance` | [pasti] policy akses pengurus/developer/tutor, attendance read per manager (`20261117160000_class_sessions_and_attendance.sql:45-63`; diperbaiki pada `20261119160000_fix_class_session_manager_rls.sql:8`). |
| `game_sessions`, `game_session_players` | [pasti] tabel mengaktifkan RLS dan policy admin-all (`20261117130000_live_game_sessions.sql:27-38`). |
| `class_games`, `class_session_games` | [pasti] RLS aktif; policy manager pada tabel relasi sesi (`20261118120000_sessions_from_classes.sql:20-26`, `20261120150000_class_session_games.sql:16-38`). |
| `game_score_history` | [pasti] baca/tulis riwayat milik participant (`202611220001_game_score_history.sql:14-27`). |
| `reviews` | [pasti] public published, author own/edit pending, admin manage (`202611220001_create_reviews.sql:16-55`); pemakaian UI/API publik dinonaktifkan kemudian. |
| `rw_access_codes`, `rw_access_login_events`, `rw_code_settings` | [pasti] RLS aktif dan policy baca/pengelolaan tercantum pada `20261121130000_rw_access_code_master.sql:54-55`, `20261121140000_rw_dynamic_code_prefix.sql:12,16-19`; rincian per policy di SQL tersebut. |
| `class_checkout_orders`, `auth_email_rate_limits`, `external_users`, `subscriptions`, `leaderboard_entries`, tabel latihan | [dugaan] policy akhir tidak dapat dipastikan hanya dari deklarasi hasil scan; policy spesifik tidak ditemukan untuk semua tabel. Jangan menganggap policy remote sama dengan file lokal. |
