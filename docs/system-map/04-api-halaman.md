# API dan halaman

## Route API

`[dugaan]` akses berarti route tidak dibaca mendalam pada tugas peta ini; endpoint admin umumnya guard sesi admin. Tabel dicantumkan hanya saat dapat dilacak dari operasi Supabase pada route; lainnya “tidak ditemukan” daripada diasumsikan.

| Metode/path | Akses | Sumber data yang terlacak |
|---|---|---|
| POST `/api/cart/classes` | [dugaan] sesi pengguna | [dugaan] keranjang/session, `readLocalDb` bila fallback (`src/app/api/cart/classes/route.ts:4`) |
| GET `/api/classes/[classId]/practice-count` | [dugaan] publik | [pasti] practice counts/DB helper; tabel tepat tidak ditemukan (`src/app/api/classes/[classId]/practice-count/route.ts:4`) |
| GET/POST `/api/class-sessions` | [dugaan] baca pengguna; tulis pengelola | [pasti] `class_sessions`, `class_session_attendance` (`src/app/api/class-sessions/route.ts:23-28`) |
| GET/POST/PATCH/DELETE `/api/class-sessions/[sessionKey]` | [pasti] peserta/guest untuk status/bergabung; manager untuk mutasi | [pasti] RPC sesi, `class_sessions`, `class_session_guests`, `class_session_attendance`, `classes`, `class_session_games` (`src/app/api/class-sessions/[sessionKey]/route.ts:25-350`) |
| GET `/api/class-sessions/[sessionKey]/export` | [dugaan] pengelola sesi | [pasti] `class_sessions`, `class_session_attendance` (`src/app/api/class-sessions/[sessionKey]/export/route.ts:18-23`) |
| GET `/api/class-sessions/classes` | [dugaan] publik/auth | [pasti] kuis pilihan untuk kelas/sesi (`src/app/api/class-sessions/classes/route.ts:5`) |
| GET `/api/class-sessions/current` | [pasti] peserta dalam sesi | [pasti] `class_sessions`, `class_session_games`, `game_blueprints` (`src/app/api/class-sessions/current/route.ts:11-42`) |
| GET `/api/class-sessions/games` | [dugaan] peserta sesi | [pasti] `game_blueprints` berstatus session (`src/app/api/class-sessions/games/route.ts:12`) |
| POST `/api/checkout/enroll` | [pasti] akun yang checkout | [pasti] `class_checkout_orders`; activation memakai data kelas/enrollment (`src/app/api/checkout/enroll/route.ts:51-77`) |
| GET/POST `/api/games` | [pasti] publik; bergantung konteks kelas/sesi | [pasti] `game_blueprints`, `class_games`, `class_session_games` (`src/app/api/games/route.ts:34-71`) |
| POST `/api/games/[id]/play` | [pasti] publik/anggota sesuai konteks | [pasti] `game_blueprints`, relasi kelas/sesi, RPC play count (`src/app/api/games/[id]/play/route.ts:7`) |
| GET/POST `/api/game/score` | [pasti] baca/rekam skor akun | [pasti] `game_score_history` (`src/app/api/game/score/route.ts:38,73`) |
| POST `/api/game/live/create` | [pasti] host/admin | [pasti] `game_blueprints`, `class_sessions`, `class_session_games`, `game_sessions` (`src/app/api/game/live/create/route.ts:58-137`) |
| POST `/api/game/live/[pin]/join` | [pasti] peserta PIN | [pasti] RPC `join_game_session` (`src/app/api/game/live/[pin]/join/route.ts:41-47`) |
| GET `/api/game/live/[pin]/stream` | [dugaan] host/pemain | [dugaan] store atau Supabase; tabel pasti tidak ditemukan (`src/app/api/game/live/[pin]/stream/route.ts:4`) |
| POST `/api/game/live/[pin]/answer` | [dugaan] pemain live | [dugaan] data sesi/pemain live; tabel pasti tidak ditemukan (`src/app/api/game/live/[pin]/answer/route.ts:5`) |
| POST `/api/game/live/[pin]/action` | [pasti] host | [pasti] `class_session_games` saat tutup status (`src/app/api/game/live/[pin]/action/route.ts:86`) dan store game live |
| POST `/api/auth/warga-rw` | [pasti] publik, kode akses | [pasti] RPC `verify_access_code`, `rw_access_codes`, `rw_access_login_events` (`src/app/api/auth/warga-rw/route.ts:36-54`) |
| POST `/api/auth/warga-permanent` | [pasti] warga kode yang membuat akun | [pasti] Auth Admin + `profiles` (`src/app/api/auth/warga-permanent/route.ts:23-63`) |
| POST `/api/auth/warga` | [dugaan] alur warga lama | [dugaan] tabel spesifik tidak ditelusuri (`src/app/api/auth/warga/route.ts:1`) |
| GET/PATCH/DELETE `/api/auth/session` | [pasti] sesi aktif | [pasti] auth/profile, storage foto, cart state (`src/app/api/auth/session/route.ts:27-201`) |
| POST `/api/auth/member` | [pasti] email/kata sandi | [pasti] Supabase Auth + `profiles` (`src/app/api/auth/member/route.ts:42-141`) |
| POST `/api/auth/admin` | [pasti] admin | [pasti] Auth/profile (`src/app/api/auth/admin/route.ts:51-70`) |
| POST `/api/auth/register` | [pasti] pendaftar umum | [pasti] Auth, `profiles`, `external_users`, `enrollments` (`src/app/api/auth/register/route.ts:18-61,137-171`) |
| POST `/api/auth/forgot-password` | [pasti] publik, respons netral | [pasti] Auth Admin/email rate-limit (`src/app/api/auth/forgot-password/route.ts:12`) |
| POST `/api/auth/resend-verification` | [pasti] akun | [pasti] Auth Admin/rate limit (`src/app/api/auth/resend-verification/route.ts:12`) |
| POST `/api/rw-code-requests` | [dugaan] publik/pemohon | [dugaan] tidak ditemukan tabel route dari scan ringkas |
| GET `/api/rw-code-settings` | [pasti] publik | [pasti] `rw_code_settings` (`src/app/api/rw-code-settings/route.ts:4`) |
| POST `/api/pertanyaan` | [pasti] publik + rate limit | [pasti] kirim email; tidak menulis tabel bisnis (`src/app/api/pertanyaan/route.ts:16`) |
| GET `/api/reader/[slug]` | [pasti] pengguna dengan hak materi | [pasti] materi, enrollment/subscription/sesi via helper (`src/app/api/reader/[slug]/route.ts:34-49`) |
| GET `/api/secure-page/[moduleId]/[pageNumber]` | [pasti] hak akses materi | [pasti] signed page dari Storage (`src/app/api/secure-page/[moduleId]/[pageNumber]/route.ts:12`) |
| GET `/api/secure-class-file/[classId]/[moduleId]` | [dugaan] hak akses kelas/sesi | [pasti] handler memverifikasi kelas dan berkas; tabel detail tidak ditemukan (`src/app/api/secure-class-file/[classId]/[moduleId]/route.ts:7`) |
| POST `/api/payments/create` | [pasti] pengguna checkout | [pasti] Midtrans, order (`src/app/api/payments/create/route.ts:7`) |
| POST `/api/payments/confirm` | [pasti] webhook/konfirmasi pembayaran | [pasti] transaksi/order dan aktivasi kelas (`src/app/api/payments/confirm/route.ts:17`) |
| GET/POST `/api/leaderboard` | [dugaan] publik/peserta | [pasti] tabel `leaderboard_entries` didefinisikan; akses route belum ditelusuri rinci (`src/app/api/leaderboard/route.ts:9-14`) |
| GET/POST/PATCH/DELETE `/api/admin/classes` | [pasti] admin | [pasti] `classes`, `class_games`, `class_sessions`, attendance (`src/app/api/admin/classes/route.ts:13-64,167-250`) |
| POST/PUT `/api/admin/classes/upload-module-file` | [pasti] admin | [pasti] Storage dan modul/kelas; upload materi (`src/app/api/admin/classes/upload-module-file/route.ts:43,85`) |
| GET/POST/DELETE `/api/admin/modules` | [pasti] admin | [pasti] modules/material records (`src/app/api/admin/modules/route.ts:13`) |
| POST `/api/admin/modules/upload-page` | [pasti] admin | [pasti] Storage halaman PDF (`src/app/api/admin/modules/upload-page/route.ts:5`) |
| GET/POST/DELETE `/api/admin/game-builder` | [pasti] admin | [pasti] `game_blueprints`; fallback lokal; Storage cleanup (`src/app/api/admin/game-builder/route.ts:49-140`) |
| POST `/api/admin/game-images` | [pasti] admin | [pasti] bucket `quiz-images` (`src/app/api/admin/game-images/route.ts:9-22`) |
| GET/POST/PATCH/DELETE `/api/admin/rw-codes` | [pasti] admin | [pasti] `access_codes` (`src/app/api/admin/rw-codes/route.ts:15-116`) |
| GET/PATCH `/api/admin/rw-code-settings` | [pasti] admin | [pasti] `rw_code_settings` (`src/app/api/admin/rw-code-settings/route.ts:9-25`) |
| GET `/api/admin/registered-warga` | [pasti] admin | [pasti] registered residents/profiles (`src/app/api/admin/registered-warga/route.ts:5`) |
| GET/DELETE `/api/admin/session-guests` | [pasti] admin | [pasti] sessions, guests, attendance (`src/app/api/admin/session-guests/route.ts:14-88`) |
| GET/POST/DELETE/PATCH `/api/admin/enrollments` | [pasti] admin | [pasti] enrollment/ownership table (`src/app/api/admin/enrollments/route.ts:12-75`) |
| GET/POST/PATCH `/api/admin/codes` | [pasti] admin | [pasti] access codes/legacy DB helper (`src/app/api/admin/codes/route.ts:10-66`) |
| POST/PATCH/DELETE `/api/admin/subscriptions` | [pasti] admin | [pasti] plans/subscriptions via DB helper (`src/app/api/admin/subscriptions/route.ts:6-96`) |
| GET/POST `/api/admin/overview` | [pasti] admin | [pasti] local DB + login events, sessions, profiles (`src/app/api/admin/overview/route.ts:12-63,114`) |
| GET `/api/admin/export` | [pasti] admin | [pasti] local DB + login events (`src/app/api/admin/export/route.ts:12,59`) |
| GET/PATCH/DELETE `/api/admin/warga` | [pasti] admin | [pasti] user/warga account records (`src/app/api/admin/warga/route.ts:5-34`) |
| GET/POST/PATCH/DELETE `/api/admin/testimoni` | [pasti] disabled response | [pasti] `unavailable` handler (`src/app/api/admin/testimoni/route.ts:7-10`) |

## Halaman App Router

| Path | Akses | Komponen utama / catatan |
|---|---|---|
| `/` | [pasti] publik | `src/app/page.tsx:1-10`, `ClassListingCard`, `FaqAccordion`, `QuestionForm` |
| `/kelas`, `/kelas/[slug]` | [pasti] publik + keadaan sesi/akun | `ClassCatalogClient` (`src/components/ClassCatalogClient.tsx:1`), `ClassDetailClient` (`src/app/kelas/[slug]/ClassDetailClient.tsx:1`) |
| `/kelas/[slug]/modul/[moduleId]` | [pasti] guard materi/kelas | `ModuleViewClient` (`src/app/kelas/[slug]/modul/[moduleId]/ModuleViewClient.tsx:1`) |
| `/kelas-saya`, `/keranjang`, `/checkout` | [pasti] akun untuk kepemilikan/checkout; cart UI | `MyClassesPage` (`src/app/kelas-saya/page.tsx:11`), `ClassCartClient` (`src/components/ClassCartClient.tsx:1`), `ClassCheckoutClient` (`src/components/ClassCheckoutClient.tsx:1`) |
| `/games`, `/games/[gameId]` | [pasti] katalog/kuis publik; konteks kelas atau sesi opsional | `GameCatalogClient` (`src/components/games/GameCatalogClient.tsx:1`), `BlueprintGameClient` (`src/components/games/BlueprintGameClient.tsx:1`) |
| `/game/host/[pin]`, `/game/play/[pin]`, `/game/join` | [pasti] host/peserta PIN | `HostLiveSessionClient` (`src/components/game/HostLiveSessionClient.tsx:1`), `PlayerLiveGameClient` (`src/components/game/PlayerLiveGameClient.tsx:1`), `JoinGameClient` (`src/components/game/JoinGameClient.tsx:1`) |
| `/sesi`, `/sesi/[code]`, `/sesi/kelola` | [pasti] publik untuk join; pengelola untuk manajemen | `ClassSessionCodeClient` (`src/components/ClassSessionCodeClient.tsx:1`), `ClassSessionJoinClient` (`src/components/ClassSessionJoinClient.tsx:1`), `ClassSessionManager` (`src/components/admin/ClassSessionManager.tsx:1`) |
| `/masuk`, `/daftar`, `/lupa-password`, `/reset-password` | [pasti] publik | `AuthShell`/`PasswordInput` (`src/app/masuk/page.tsx:7-10`, `src/app/daftar/page.tsx:7-8`); form lupa/reset lokal (`src/app/lupa-password/page.tsx:6-9`, `src/app/reset-password/page.tsx:3-8`) |
| `/akun` | [pasti] akun; warga sementara punya jalur upgrade/logout | `AccountClient` (`src/app/akun/page.tsx:5-18`) |
| `/admin`, `/admin/masuk` | [pasti] admin/auth publik | `AdminDashboardClient` (`src/app/admin/page.tsx:2-7`); login admin (`src/app/admin/masuk/page.tsx:9`) |
| `/tentang`, `/faq`, `/verifikasi-email` | [pasti] publik | About page (`src/app/tentang/page.tsx:13`), `FaqAccordion`/`QuestionForm` (`src/app/faq/page.tsx:4-5`), status page (`src/app/verifikasi-email/page.tsx:3`) |
| `/auth/callback` | [pasti] callback Supabase Auth | `AuthCallbackPage` (`src/app/auth/callback/page.tsx:8`) |
| `/paket`, `/berlangganan`, `/leaderboard`, `/belajar/[slug]` | [pasti] `/paket` dan `/berlangganan` redirect; leaderboard membaca skor; belajar route redirect | `LeaderboardPage` (`src/app/leaderboard/page.tsx:4,8`); redirect pages (`src/app/paket/page.tsx:1,4`, `src/app/berlangganan/page.tsx:1,3`, `src/app/belajar/[slug]/page.tsx:1,5`) |
| `/game`, `/game/[gameId]`, `/game/host`, `/login`, `/modul`, `/modul/[slug]`, `/materi`, `/materi/[slug]` | [pasti] rute legacy/redirect atau not-found | halaman legacy menunjukkan kompatibilitas/redirect; kebijakan detail perlu lihat page terkait |
