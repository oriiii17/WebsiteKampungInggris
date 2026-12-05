# Kelas, materi, pembayaran, Kode RW

## Kelas dan isi

- [pasti] Katalog memakai `classes` dari `getPublicClasses` dan page `/kelas`; list client mengatur filter/sort/paginasi (`src/app/kelas/page.tsx:1-113`, `src/lib/public-data-cache.ts:5-11`).
- [pasti] Detail kelas memakai slug dan memberi tahu client status enrollment/sesi aktif (`src/app/kelas/[slug]/page.tsx:35-55`).
- [pasti] Admin API `/api/admin/classes` membaca/menulis kelas; `delete_class_with_enrollments` menangani operasi delete dengan status bisnis (`src/app/api/admin/classes/route.ts:167-250`, `supabase/migrations/202611240003_delete_class_dependencies.sql:1`).
- [pasti] Isi materi utama berada di `modules`; halaman PDF di `module_pages` punya FK cascade (`supabase/schema.sql:39-71`).
- [pasti] Latihan modul terdiri dari `quiz_questions`, `flashcards`, `matching_pairs`, `word_challenges`, dengan relasi module_id cascade pada tiga tabel pertama yang didefinisikan (`schema.sql:111-150`).
- [pasti] Viewer module detail adalah `ModuleViewClient`; file dibaca melalui reader/secure-page/secure-class-file routes (`src/app/kelas/[slug]/modul/[moduleId]/page.tsx:1-36`).
- [pasti] PDF pages berada pada Supabase Storage, direferensikan `module_pages.storage_path` (`schema.sql:64-71`).

## Akses kelas

| Sumber hak | Perilaku yang tampak di kode |
|---|---|
| Enrollment | [pasti] `enrollments` class/user email unique case-insensitive; operasi dikelola via checkout/admin (`202611220002_class_ownership_and_checkout.sql:15-17`). |
| Pembelian | [pasti] `class_checkout_orders` menyimpan kelas dalam JSONB, nilai/order/payment status; email sebagai teks, tanpa FK kelas (`202611220002_class_ownership_and_checkout.sql:18-35`). |
| Sesi aktif | [pasti] `getApprovedActiveClassSession` memberi akses terbatas pada sesi dan kelas terikat (`src/lib/active-class-session.ts:8`). |
| Langganan lama | [pasti] data `subscriptions` dan plans masih ada pada schema; aturan akses disatukan di reader (`schema.sql:27-37,95-109`; `src/app/api/reader/[slug]/route.ts:34`). |

## Keranjang dan pembayaran

- [pasti] `ClassCartProvider` membagikan state cart di layout, snapshot awal memakai cookie (`src/app/layout.tsx:16-17`, `src/components/ClassCartProvider.tsx:1`, `src/lib/class-cart-snapshot.ts:1-22`).
- [pasti] Endpoint cart adalah `/api/cart/classes`; UI ada di `/keranjang` dan checkout (`src/app/api/cart/classes/route.ts:4`, `src/app/keranjang/page.tsx:1-4`, `src/app/checkout/page.tsx:1-8`).
- [pasti] Aktivasi setelah checkout menggunakan order/pembayaran dan enrollment; payment endpoints `/api/payments/create` dan `/api/payments/confirm` (`src/app/api/checkout/enroll/route.ts:12`, `src/app/api/payments/create/route.ts:7`, `src/app/api/payments/confirm/route.ts:17`).
- [pasti] Kode mendefinisikan flag `PAYMENT_ENABLED` dengan default nonaktif (`src/lib/payment.ts:1-5`), sedangkan mode aktivasi/payment gateway memakai environment (`.env.example:28-31`, `src/app/api/payments/create/route.ts:33-38`). [dugaan] Nilai deployment aktif tidak diketahui tanpa membaca environment.

## Kode warga

- [pasti] Ada model legacy `rw_codes` berisi code_hash/code_display/status (`supabase/schema.sql:8-16`) dan model Kode Akses baru `rw_access_codes` (`20261121130000_rw_access_code_master.sql:3-7`).
- [pasti] Route login warga memanggil `verify_access_code`; event login dicatat pada `rw_access_login_events` (`src/app/api/auth/warga-rw/route.ts:36-54`).
- [pasti] Prefix kode dinamis disimpan di `rw_code_settings` (`20261121140000_rw_dynamic_code_prefix.sql:1-12`).
- [pasti] Kode per rumah tangga/individu juga tercatat di `access_codes` dengan `rt_rw`, holder type, expiry, active state (`supabase/schema.sql:73-83`).
- [dugaan] Penggunaan seluruh tabel kode secara bersamaan mencerminkan migrasi bertahap; authoritative table untuk tiap lingkungan harus dipastikan dari route deployment/config aktual.
