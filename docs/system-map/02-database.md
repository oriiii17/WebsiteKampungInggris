# Peta database

Kolom diringkas dari skema dan migrasi lokal. [dugaan] Kondisi database remote dapat berbeda karena migrasi mungkin belum dijalankan.

## Tabel inti

| Tabel | Tujuan/kolom utama | Relasi, unique, delete |
|---|---|---|
| `profiles` | [pasti] identitas Auth, email, nama, role, origin (`supabase/schema.sql:18-25`) | [pasti] PK `id` → `auth.users`, cascade; email unique. |
| `external_users` | [pasti] akun lama: id, name, email, password hash, avatar (`schema.sql:85-92`) | [pasti] email unique; migrasi Auth cascade ada (`202611300001_auth_user_cascade_cleanup.sql:62`). |
| `rw_codes` | [pasti] kode RW ter-hash/ditampilkan, status aktif, waktu logout (`schema.sql:8-16`) | [pasti] PK id, code_display unique. |
| `rw_access_codes` | [pasti] identitas Kode Akses per RW (`20261121130000_rw_access_code_master.sql:3-7`) | [pasti] PK id; log memakai FK SET NULL. |
| `rw_access_login_events` | [pasti] metrik login per RW/tanggal (`20261121130000_rw_access_code_master.sql:21-25`) | [pasti] FK opsional ke rw_access_codes, ON DELETE SET NULL (`20261121130000_rw_access_code_master.sql:40-41`). |
| `rw_code_settings` | [pasti] prefix Kode Akses (`20261121140000_rw_dynamic_code_prefix.sql:1-12`) | [pasti] konfigurasi singleton id; relasi user tidak ada. |
| `classes` | [pasti] katalog kelas; id/slug/status/harga pada deklarasi `supabase/migration-fix-classes.sql:14-58` | [pasti] slug index unik parsial (`:53`); sesi mereferensikan class dengan RESTRICT (`20261118120000_sessions_from_classes.sql:14`). |
| `modules` | [pasti] bab/materi (id, slug, title, subtitle, kategori, tingkat; `schema.sql:39-62`) | [pasti] slug unique; konten anak cascade. |
| `module_pages` | [pasti] path halaman PDF di Storage (`schema.sql:64-71`) | [pasti] FK modules cascade; unique(module_id,page_number). |
| `quiz_questions` | [pasti] soal latihan (`schema.sql:111-120`) | [pasti] FK modules cascade. |
| `flashcards` | [pasti] kartu kosakata (`schema.sql:122-131`) | [pasti] FK modules cascade. |
| `matching_pairs` | [pasti] pasangan latihan (`schema.sql:133-139`) | [pasti] FK modules cascade. |
| `word_challenges` | [pasti] tantangan kata (`schema.sql:141-150`) | [pasti] FK clue_id bukan FK pada deklarasi yang ditemukan. |
| `enrollments` | [pasti] kepemilikan kelas dan email; skema/unique index (`migration-fix-classes.sql:60-83`, `202611220002_class_ownership_and_checkout.sql:15-17`) | [pasti] uniqueness class + lower(user_email); referensi email berupa teks. |
| `class_checkout_orders` | [pasti] daftar id kelas JSONB, email, jumlah, status order (`202611220002_class_ownership_and_checkout.sql:18-35`) | [pasti] order_id unique; class_ids tidak FK. |
| `subscription_plans` / `subscriptions` | [pasti] paket dan langganan (`schema.sql:27-37,95-109`) | [pasti] subscriptions.plan_id → plans; user_email teks, bukan FK. |
| `games` / `game_soal` | [pasti] game legacy dan item (`schema.sql:165-183`) | [pasti] game_soal.game_id FK cascade ke games (`:176`). |
| `game_blueprints` | [pasti] katalog/editor kuis baru (`20261117150000_game_blueprints.sql:1-17`) | [pasti] `id` primary key; relasi pada game/session disimpan terpisah. |
| `class_games` | [pasti] kuis terhubung kelas (`20261118120000_sessions_from_classes.sql:3-12`) | [pasti] class_id/game_id FK cascade. |
| `class_sessions` | [pasti] sesi, kode, pengajar, status, jadwal (`20261117160000_class_sessions_and_attendance.sql:5-18`) | [pasti] code unique; class_id RESTRICT. |
| `class_session_guests` | [pasti] pendaftar/peserta guest/member (`20261117160000_class_sessions_and_attendance.sql:20-28`) | [pasti] FK session cascade; unique awal sesi+WhatsApp, indeks tambahan per peserta (`20261201090000_class_session_member_participants.sql:12-15`). |
| `class_session_attendance` | [pasti] peserta dan presensi (`20261117160000_class_sessions_and_attendance.sql:30-43`) | [pasti] session cascade; guest_registration_id SET NULL; participant key unik melalui constraint/index. |
| `class_session_games` | [pasti] game terpilih dan PIN/status live (`20261120150000_class_session_games.sql:1-14`) | [pasti] FK session/game cascade. |
| `game_sessions` / `game_session_players` | [pasti] room live, PIN, pemain, status/skor (`20261117130000_live_game_sessions.sql:1-25`) | [pasti] PIN unique; players.session_id cascade; game_id FK cascade lalu blueprint FK ditambahkan. |
| `game_score_history` | [pasti] riwayat kuis per participant id dan waktu (`202611220001_game_score_history.sql:1-12`) | [pasti] participant_id/game_id berupa teks, bukan FK. Retensi 7 hari pada fungsi purge. |
| `leaderboard_entries` | [pasti] skor/papan peringkat (`schema.sql:152-163`) | [pasti] module_id FK SET NULL; participant_key berupa teks. |
| `reviews` | [pasti] rating, isi, status, nama (`202611220001_create_reviews.sql:1-8`) | [pasti] user_id unique FK auth.users cascade. |
| `auth_email_rate_limits` | [pasti] hash email/IP dan jendela limit (`202611220003_auth_email_rate_limits.sql:1-12`) | [pasti] tanpa user FK; hash anonim. |

## Data dengan relasi teks

- [pasti] `enrollments.user_email`, `subscriptions.user_email`, dan `class_checkout_orders.user_email` menunjuk pengguna lewat email, bukan auth FK (`schema.sql:95-109`, migration ownership `:18-35`).
- [pasti] `class_sessions.teacher_id`, `game_score_history.participant_id`, `leaderboard_entries.participant_key`, dan `class_session_attendance.participant_key` adalah identifier teks; FK auth tidak ditemukan pada definisinya.
- [pasti] `class_checkout_orders.class_ids` JSONB berisi daftar id kelas tanpa FK; id kelas yang dihapus bisa menjadi referensi yatim.
- [dugaan] Ada tabel tambahan atau kolom produksi di luar deklarasi yang terlacak; tidak dilakukan introspeksi database remote.
