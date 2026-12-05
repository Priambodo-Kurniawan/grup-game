# Siapa Dia? — kuis realtime untuk saling mengenal

Game kuis multiplayer ala Kahoot. Setiap pemain menulis **fakta tentang dirinya** dan **asumsi tentang orang lain**. AI Gemini mengubahnya jadi pertanyaan, lalu semua menebak *"ini tentang siapa?"*.

- **Frontend & API**: Vercel (halaman statis di `public/`, fungsi di `api/`)
- **Database & realtime**: Supabase (Postgres + Realtime)
- **AI**: Gemini API dari Google (opsional; tanpa API key game memakai pertanyaan template)

## Deploy

### 1. Siapkan Supabase

1. Buat proyek di [supabase.com](https://supabase.com).
2. Buka **SQL Editor → New query**, tempel isi [`supabase/schema.sql`](supabase/schema.sql), lalu **Run**. Skrip ini aman dijalankan ulang.
3. Buka **Project Settings → API** (atau **API Keys**) dan catat:
   - **Project URL**
   - **anon / publishable key**: boleh terlihat di browser, karena hanya bisa membaca tabel `rooms`.
   - **service_role / secret key**: rahasia, hanya untuk server.

### 2. Siapkan Gemini API (opsional)

Buat API key gratis di [Google AI Studio](https://aistudio.google.com/apikey) untuk pertanyaan yang disusun AI. Model bawaan `gemini-3.8-flash`; bisa diganti lewat `GEMINI_MODEL`.

### 3. Deploy ke Vercel

1. Di Vercel: **Add New → Project**, lalu pilih repo ini dari GitHub.
2. Framework Preset: **Other**. Tidak perlu mengubah build command; `vercel.json` sudah mengatur semuanya.
3. Isi **Environment Variables**:

   | Nama | Isi |
   |---|---|
   | `SUPABASE_URL` | Project URL |
   | `SUPABASE_ANON_KEY` | anon / publishable key |
   | `SUPABASE_SERVICE_ROLE_KEY` | service_role / secret key |
   | `GEMINI_API_KEY` | API key Gemini (opsional) |
   | `GEMINI_MODEL` | Nama model Gemini (opsional, bawaan `gemini-3.8-flash`) |

4. Klik **Deploy**. Setiap push ke GitHub akan otomatis di-deploy ulang.

Kalau environment variable diubah setelah deploy, lakukan **Redeploy** supaya nilai barunya terpakai.

## Mencoba di komputer sendiri

```bash
npm install
```

```bash
npm run dev
```

Buka `http://localhost:3000`. Tanpa variabel Supabase, mode lokal menyimpan data di memori dan memakai Server-Sent Events untuk realtime. Isi `GEMINI_API_KEY` di environment jika ingin mencoba AI.

## Cara kerja

```
Browser ──POST /api/game──▶ Vercel Function ──▶ Supabase Postgres
   ▲                                               │ (tabel rooms berubah)
   └────────── Supabase Realtime ◀─────────────────┘
```

- Semua aksi (pilih nama, kirim fakta, jawab, lanjut soal) dikirim ke `api/game.js`. Fungsi itu memvalidasi aksi dengan aturan di `lib/game.js`, lalu menyimpan hasilnya.
- **`room_secrets`** menyimpan state lengkap (token pemain, isi fakta, kunci jawaban). Tabel ini hanya bisa diakses server lewat service role.
- **`rooms`** menyimpan state publik tanpa kunci jawaban soal yang sedang berjalan. Browser berlangganan perubahan tabel ini lewat Supabase Realtime.
- Penyimpanan memakai cek versi (`save_room`), sehingga jawaban yang masuk bersamaan tidak saling menimpa.
- Timer: batas waktu disimpan di database. Saat hitung mundur habis, browser memanggil aksi `tick` dan server membuka jawaban. Kalau semua pemain sudah menjawab, jawaban langsung dibuka.
- Room yang lebih tua dari 2 hari otomatis dihapus saat room baru dibuat.

## Bahasa (Indonesia & English)

- Tombol **ID | EN** di pojok kanan atas mengganti bahasa tampilan. Bahasa awal mengikuti bahasa browser, dan pilihan disimpan per perangkat.
- Semua teks tampilan ada di `public/i18n.js`, contoh pertanyaan panduan di `public/hints.js`, dan pesan dari server di `lib/messages.js`.
- Setiap room punya bahasa isi, yaitu bahasa host saat membuat room. Pertanyaan dari AI dan template ditulis dalam bahasa itu, walaupun tiap pemain boleh memakai tampilan bahasa lain.

## Kartu kenangan (share / simpan gambar)

Di layar hasil akhir, setiap pemain bisa menekan **📸 Bikin kartu kenangan** untuk membuat gambar siap bagikan:

1. **Pilih fakta**: maksimal 3 (Feed) atau 4 (Story). Fakta yang paling jarang ditebak benar dipilih otomatis. Matikan **Tampilkan jawaban** untuk membuat kartu teka-teki ("Siapa hayo? 🤔") yang mengundang orang ikut menebak.
2. **Foto grup**: ambil langsung dengan kamera atau unggah dari galeri. Foto bisa digeser langsung di pratinjau dan diperbesar.
3. **Desain**: Pesta, Ceria (polaroid), atau Neon; ukuran Feed 4:5 (1080×1350) atau Story 9:16 (1080×1920); juara bisa ditampilkan.

Hasilnya PNG berisi judul game, foto, fakta pilihan, dan ajakan main berisi alamat situs, jadi sekaligus jadi promosi. Tombol **Simpan gambar** mengunduh PNG; tombol **Bagikan** membuka menu share bawaan HP (muncul jika browser mendukung). Semua diproses di perangkat (`public/share-card.js`): foto tidak pernah dikirim ke server.

## Suara

Semua efek suara dan musik dibuat langsung di browser dengan Web Audio API: orisinal, tanpa file audio. Musik latar hanya diputar di layar host, seperti layar besar di Kahoot. Efek suara (bergabung, soal baru, tik-tik detik terakhir, benar/salah, drumroll, fanfare + konfeti) berbunyi di semua perangkat. Tombol **Suara** di pojok kanan atas untuk menyalakan atau mematikannya. Browser baru mengizinkan suara setelah pengguna mengetuk layar sekali.

## Aturan main

1. Host membuat room dan mengisi daftar nama. Pemain membuka link undangan atau memasukkan kode, lalu memilih namanya (1 orang 1 nama).
2. Setiap pemain menulis n fakta tentang dirinya dan n asumsi tentang pemain lain. Ada panduan pertanyaan agar tidak bingung.
3. **Soal fakta**: semua menebak pemiliknya. Pemilik fakta tidak ikut menjawab.
4. **Soal asumsi**: orang yang dimaksud mengonfirmasi benar/salah, yang lain menebak siapa orangnya.
5. Skor: jawaban benar = 500 + bonus kecepatan sampai 500. Penulis asumsi yang benar mendapat +300.
6. Di akhir ada podium, statistik, dan rekap semua jawaban.

## Struktur

```
api/game.js         Fungsi Vercel: semua aksi game
api/config.js       Konfigurasi publik untuk browser (URL + anon key Supabase)
lib/game.js         Aturan permainan
lib/handler.js      Baca–ubah–simpan dengan cek versi
lib/store.js        Penyimpanan: Supabase (produksi) / memori (lokal)
lib/ai.js           Penyusunan pertanyaan dengan Gemini
public/             Halaman web (sound.js = efek suara & musik)
supabase/schema.sql Tabel, aturan akses, dan fungsi database
dev-server.js       Server untuk mencoba secara lokal
```
