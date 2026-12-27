# Pantau Ekspedisi — Live Sync App (Next.js + Vercel)

Aplikasi web interaktif yang terhubung langsung ke Google Sheets di Google Drive tanpa impor/ekspor manual:
- **Sumber (Read & optional Write-Back):** `BARU - KLAIM ONGKIR KANTOR CABANG` (`Format Baru Klaim`, `Master PIC Cabang`, `Master Mapping Ekspedisi`, `Kode TT`)
- **Output (Live Update, Anti-Duplikat):** `Konversi Pantau Ekspedisi` (`ADA DATA - GU + POTONG`, `NON DATA - GU`, `NON DATA - POTONG`, `REVIEW & FLAG`, `DI-SKIP`, `LOG_SYNC`, `CONFIG`)

## Fitur Utama
- **Anti-Duplikat Berlapis:** Mengecek `SOURCE KEY` (`No|TglTransaksi|Cabang|Vendor|TotalBersih|NoDok`) dan `ID PE` di 4 tab sekaligus.
- **Lookup 3 Lapis NAMA TF:** Prioritas `Kode TT` -> `Master Mapping Ekspedisi` + `Master PIC Cabang` -> Flag `PERLU MAPPING` / `BEDA NAMA TF`.
- **Reverse-Calculation Pajak Otomatis:** Menghitung balik `JUMLAH` bruto dari `Total Bersih Klaim` untuk baris `SUDAH_NET` bertipe `POTONG`, lengkap dengan *Smart Roundness Check* & deteksi kata kunci pengecualian (`support`, `split`, dll.).
- **Review & Approve Inline di Web:** Koreksi nama ekspedisi, `NAMA TF` (ada tombol cepat pilih `Kode TT` vs `Master`), `TAB TARGET`, `JENIS`, dan nominal input langsung di browser lalu klik **Approve**.
- **Manajemen Master Mapping:** Lihat & tambah aturan baru langsung ke tab `Master Mapping Ekspedisi` (otomatis mengisi rumus `Mapping Key` & `NAMA TF Efektif`).
- **Auto-Sync Terjadwal (`vercel.json`):** Endpoint `/api/cron` sudah disiapkan dengan proteksi `CRON_SECRET`.

---

## Langkah Deploy ke Vercel (~5 Menit, Windows 11 + VS Code / Google Antigravity IDE)

### 1. Siapkan Google Service Account (Sekali Saja)
1. Buka **Google Cloud Console** -> buat project baru (atau pakai project yang sudah ada).
2. Buka **APIs & Services -> Library** -> cari **Google Sheets API** -> klik **Enable**.
3. Buka **IAM & Admin -> Service Accounts** -> klik **Create Service Account** -> beri nama misalnya `pantau-ekspedisi-bot` -> klik **Done**.
4. Klik email Service Account yang baru dibuat -> tab **Keys -> Add Key -> Create new key -> JSON** -> download file JSON.
5. Dari file JSON tersebut, catat 2 nilai:
   - `client_email` -> untuk `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `private_key` -> untuk `GOOGLE_PRIVATE_KEY`
6. **Bagikan kedua Google Sheet ke email Service Account sebagai `Editor`:**
   - `BARU - KLAIM ONGKIR KANTOR CABANG`
   - `Konversi Pantau Ekspedisi`

### 2. Ambil Spreadsheet ID
Buka masing-masing Google Sheet di browser, lalu salin teks di antara `/d/` dan `/edit` pada URL address bar:
- `TARGET_SPREADSHEET_ID` = ID dari **`Konversi Pantau Ekspedisi`**
- `SOURCE_SPREADSHEET_ID` = ID dari **`BARU - KLAIM ONGKIR KANTOR CABANG`**

### 3. Uji Lokal (Opsional) & Push ke GitHub
Ekstrak folder ini, buka terminal di dalam folder (`VS Code` / `Google Antigravity IDE`):

```bash
npm install
copy .env.example .env.local
# Isi nilai di .env.local, lalu tes lokal:
npm run dev
```

Push ke repository GitHub pribadi (pastikan `.env.local` **tidak** ikut ter-commit; sudah dilindungi `.gitignore`):

```bash
git init
git add .
git commit -m "Initial Pantau Ekspedisi live sync app"
git branch -M main
git remote add origin https://github.com/USERNAME/pantau-ekspedisi-app.git
git push -u origin main
```

### 4. Deploy di Vercel
1. Buka **Vercel Dashboard -> Add New -> Project** -> import repo `pantau-ekspedisi-app`.
2. Di bagian **Environment Variables**, masukkan:
   - `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `GOOGLE_PRIVATE_KEY` *(paste seluruh teks `-----BEGIN PRIVATE KEY-----...-----END PRIVATE KEY-----\n`)*
   - `TARGET_SPREADSHEET_ID`
   - `SOURCE_SPREADSHEET_ID`
   - `APP_ACCESS_PIN` *(disarankan, misalnya 6 digit)*
   - `CRON_SECRET` *(teks acak panjang untuk mengamankan `/api/cron`)*
3. Klik **Deploy**. Setelah selesai, buka URL Vercel Anda -> masukkan `APP_ACCESS_PIN` -> klik **Sync Sekarang**.

### Catatan Cron Otomatis
`vercel.json` menjadwalkan sync harian pada `0 1 * * *` UTC (= **08:00 WIB**). Anda dapat menyesuaikan jadwalnya di `vercel.json` sesuai paket Vercel yang Anda gunakan.
