# Kuis dan game

## Tiga mode

| Mode | Data dan alur |
|---|---|
| Kuis publik | [pasti] Katalog `/games` memakai `game_blueprints`; detail `/games/[gameId]` memainkan blueprint tanpa room host (`src/app/games/page.tsx:12-16`, `src/app/games/[gameId]/page.tsx:1-31`). Riwayat hanya disimpan bila `canSavePersonalGameHistory` membolehkan. |
| Latihan mandiri kelas | [pasti] Relasi `class_games` mengikat game blueprint ke kelas; API memeriksa akses kelas dan membatasi game terhubung (`src/app/api/games/route.ts:34-56`, `src/app/api/games/[id]/play/route.ts:20-33`). |
| Game live | [pasti] Host membuat sesi PIN, status lobby/question/reveal/podium/closed; peserta masuk melalui join RPC (`20261117130000_live_game_sessions.sql:1-25,38`). Game sesi dipilih melalui `class_session_games` (`20261120150000_class_session_games.sql:1-14`). |

## Builder dan isi kuis

- [pasti] Builder memakai `game_blueprints` dan tipe tujuh template dalam constraint: multiple-choice-quiz, drag-and-sort, listen-and-choose, sentence-builder, matching, word-bank, word-search (`20261117150000_game_blueprints.sql:1-17`; `src/app/api/admin/game-builder/route.ts:49-140`).
- [pasti] Data blueprint menyimpan konten item dalam field JSON; `game_soal` milik model legacy terpisah (`src/app/api/admin/game-builder/route.ts:96-104`; `supabase/schema.sql:165-183`).
- [pasti] Gambar kuis manual di-upload ke Storage bucket `quiz-images`; URL direferensikan item builder (`src/app/api/admin/game-images/route.ts:9-22`, `202611240002_quiz_images_storage.sql:1-6`).
- [pasti] Daftar game sesi mengambil blueprint dengan tujuan/status sesi (`src/app/api/class-sessions/current/route.ts:11-14`, `src/app/api/class-sessions/games/route.ts:12`).
- [dugaan] Jawaban/soal live yang sudah berjalan mengikuti definisi blueprint pada saat sesi dimulai; snapshot versi per room tidak ditemukan pada skema yang diperiksa.

## PIN, lobi, skor, waktu

- [pasti] PIN live tersimpan unik pada `game_sessions.pin` (enam digit pada definisi awal) (`20261117130000_live_game_sessions.sql:1-8`).
- [pasti] Data pemain live menyimpan player id, nama, skor, joined_at; session_id FK cascade (`20261117130000_live_game_sessions.sql:15-22`).
- [pasti] API live terpisah untuk create, join, answer, action host, dan stream (`src/app/api/game/live/`).
- [pasti] Durasi soal disimpan pada item/JSON blueprint dan pilihan yang didukung berada pada editor/helper; `waktu_detik` ditemukan di definisi game dan migrasi terkait.
- [dugaan] Ketepatan deadline server dan sinkron waktu klien perlu diperiksa per handler; ringkasan ini tidak melakukan tes runtime.
- [pasti] Riwayat kuis akun disimpan pada `game_score_history`; participant id bukan FK dan purge >7 hari didefinisikan pada SQL (`202611220001_game_score_history.sql:1-12`, `202611220002_game_score_history_retention.sql:6`).
- [pasti] Skor live tersimpan pada player room dan tidak sama dengan history kuis personal.

## Layar utama

| Route | Komponen |
|---|---|
| `/games` | [pasti] `GameCatalogClient` |
| `/games/[gameId]` | [pasti] `BlueprintGameClient` |
| `/game/host/[pin]` | [pasti] `HostLiveSessionClient` |
| `/game/play/[pin]` | [pasti] `PlayerLiveGameClient` |
| `/game/join` | [pasti] `JoinGameClient` |
| Admin builder | [pasti] `GameBuilderClient` dan `/api/admin/game-builder` |
