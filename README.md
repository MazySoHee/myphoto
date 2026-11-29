# myphoto. — Analog Web Photobooth

Photobooth web bergaya studio analog modern yang berjalan langsung di browser tanpa login. Pengguna dapat berfoto sendiri maupun bersama teman jarak jauh secara *real-time*, menghias photostrip dengan berbagai tema dan stiker, mengunggah frame PNG kustom, hingga membagikan hasilnya melalui link dan QR Code yang aktif selama 24 jam.

**Live Demo:** [https://myphoto-navy.vercel.app](https://myphoto-navy.vercel.app)

---

## Fitur Utama

### 1. Dua Mode Pemotretan
* **Solo Booth (`/solo`):** Sesi foto mandiri dengan pilihan 3 atau 4 pose, timer fleksibel (3s / 5s), kontrol tombol *Ready* per pose, fitur *retake* individual, serta efek suara *shutter* dan *developing* berbasis Web Audio API.
* **Duo Room / LDR Mode (`/room/[code]`):** Buat room instan dengan kode unik, undang 1 teman via link atau QR Code, lalu jepret serentak menggunakan **Supabase Realtime** (Presence & Broadcast). Foto dari kamera masing-masing otomatis digabung (*split-screen* kiri-kanan) menjadi satu frame utuh.

### 2. Filter Kamera Real-Time
* Original, Warm Kodak, Classic B&W, Faded 90s, dan Soft Fuji.
* Pada mode Duo Room, setiap peserta bebas memilih filternya masing-masing.

### 3. Editor Photostrip Interaktif
* **Animasi Developing:** Strip foto keluar dari celah mesin cetak dengan efek warna yang muncul perlahan.
* **13 Tema Frame Bawaan:** Cloud Cream, Midnight Noir, Coquette Blush, Matcha Oat, Cyber Silver, Cobalt Pop, Aesthetic Grid, 35mm Cinema, Burgundy Stamp, Memory Ticket, Pastel Gingham, Archive Memory, dan Espresso Lace.
* **Frame PNG Kustom (100% Lokal):** Unggah desain frame PNG transparan buatan sendiri (Canva/Figma) lengkap dengan tombol unduh *Template Panduan PNG* sesuai dimensi kanvas.
* **Stiker Ilustrasi Vector:** 8 stiker (Y2K Chrome Star, Washi Tape, Ribbon Bow, Pixel Heart, Daisy, Doodle Smile, Studio Badge '26, Sparkles) yang dapat digeser (*drag-and-drop*), diperbesar/diperkecil, diputar, serta dikontrol lewat keyboard.
* **Kustomisasi Detail:** Caption editorial (Serif, Sans, Mono), *toggle* nomor & tanggal foto, footer editorial, serta tekstur *film grain* halus.

### 4. Multi-Format Export & Share 24 Jam
* **Photostrip PNG:** Resolusi tinggi (`1200px` lebar), bersih tanpa garis seleksi.
* **IG Story (9:16):** Format `1080 × 1920 px` siap unggah ke Instagram Story dan TikTok.
* **Video Motion (Loop):** Video *stop-motion* bergaya Polaroid langsung dari browser menggunakan `MediaRecorder` + `canvas.captureStream()`.
* **Link & QR Code (`/share/[id]`):** Unggah hasil strip ke Supabase Storage dan bagikan lewat QR Code. Demi privasi, akses halaman share otomatis kedaluwarsa setelah 24 jam.

---

## Tech Stack

* **Framework:** Next.js 16 (App Router, Turbopack)
* **Bahasa:** TypeScript
* **Styling:** Tailwind CSS
* **Backend & Cloud:** Supabase (Storage, PostgreSQL Database, Realtime Presence & Broadcast)
* **Utilitas Browser:** HTML5 Canvas 2D API, MediaDevices (`getUserMedia`), MediaRecorder API, Web Audio API
* **Library Tambahan:** `@supabase/supabase-js`, `qrcode.react`
* **Deployment:** Vercel

---

## Struktur Proyek

```text
src/
├── app/
│   ├── layout.tsx              # Metadata, OpenGraph, dan RootLayout
│   ├── icon.tsx                # Dynamic favicon generator
│   ├── opengraph-image.tsx     # Dynamic OG image untuk preview link
│   ├── page.tsx                # Halaman beranda (pilih Solo / Duo Room)
│   ├── solo/
│   │   └── page.tsx            # Booth mode foto sendiri
│   ├── room/
│   │   └── [code]/
│   │       └── page.tsx        # Booth mode Duo Room real-time
│   └── share/
│       └── [id]/
│           └── page.tsx        # Halaman penerima share link (aktif 24 jam)
├── components/
│   └── PhotostripEditor.tsx    # Kanvas editor, tema, stiker, frame kustom & export
├── lib/
│   └── supabase.ts             # Inisialisasi Supabase client
└── utils/
    ├── duoMerge.ts             # Penggabung foto split-screen kiri-kanan (800x600)
    ├── shareStrip.ts           # Upload PNG ke Storage & simpan metadata 24 jam
    ├── sound.ts                # Efek suara beep, shutter, dan developing
    └── videoExport.ts          # Generator video stop-motion via MediaRecorder
```

---

## Cara Menjalankan Secara Lokal

### 1. Clone Repository & Install Dependensi
```bash
git clone [https://github.com/MazySoHee/myphoto.git](https://github.com/MazySoHee/myphoto.git)
cd myphoto
npm install
```

### 2. Setup Supabase
1. Buat proyek baru di [Supabase](https://supabase.com).
2. Buka menu **Storage** → buat bucket baru bernama **`photostrips`** dan aktifkan opsi **Public bucket**.
3. Buka menu **SQL Editor** → jalankan query berikut untuk membuat tabel `shared_strips` beserta izin akses publiknya:

```sql
-- 1. Tabel metadata share link dengan batas waktu 24 jam
create table public.shared_strips (
  id uuid default gen_random_uuid() primary key,
  image_url text not null,
  caption text,
  created_at timestamptz default now() not null,
  expires_at timestamptz default (now() + interval '24 hours') not null
);

-- 2. Izin dasar role publik (anon)
grant usage on schema public to anon, authenticated;
grant select, insert on table public.shared_strips to anon, authenticated;

-- 3. Row Level Security (RLS) untuk tabel
alter table public.shared_strips enable row level security;

create policy "Publik bisa buat share link"
  on public.shared_strips for insert
  with check (true);

create policy "Publik bisa membaca metadata share link"
  on public.shared_strips for select
  using (true);

-- 4. Policy untuk Storage bucket 'photostrips'
create policy "Publik bisa upload ke photostrips"
  on storage.objects for insert
  with check (bucket_id = 'photostrips');

create policy "Publik bisa melihat gambar di photostrips"
  on storage.objects for select
  using (bucket_id = 'photostrips');
```

### 3. Konfigurasi Environment Variables
Buat file `.env.local` di root proyek:

```env
NEXT_PUBLIC_SUPABASE_URL=[https://your-project-id.supabase.co](https://your-project-id.supabase.co)
NEXT_PUBLIC_SUPABASE_ANON_KEY=your-publishable-or-anon-key
```

### 4. Jalankan Server Development
```bash
npm run dev
```
Buka [http://localhost:3000](http://localhost:3000) di browser.

---

## Deployment (Vercel)

1. Push repository ke GitHub (pastikan `.env.local` tidak ikut ter-commit).
2. Import proyek di [Vercel](https://vercel.com).
3. Tambahkan `NEXT_PUBLIC_SUPABASE_URL` dan `NEXT_PUBLIC_SUPABASE_ANON_KEY` pada menu **Environment Variables**.
4. Klik **Deploy**.

> **Catatan:** Akses kamera di perangkat mobile (`getUserMedia`) mewajibkan koneksi **HTTPS**, yang otomatis disediakan oleh Vercel.

---

## Author

**Muhammad Adam Yazid Bustami** ([@MazySoHee](https://github.com/MazySoHee))