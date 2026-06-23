# Facebook Group Poster

Chrome extension Manifest V3 yang membantu menyiapkan posting pada beberapa grup
Facebook secara berurutan. Project ini ditulis dari nol dan tidak memakai kode,
server lisensi, cookie reader, endpoint GraphQL internal, atau request-header
modification dari extension lain.

## Prinsip kerja

1. Pengguna memasukkan URL grup dan isi posting di dashboard.
2. Extension membuka grup pertama.
3. Content script mencoba membuka dan mengisi composer Facebook.
4. Pengguna memeriksa isi selama countdown 10 detik.
5. Setelah tombol Post disorot, pengguna menekan **Ctrl+Enter**. Extension
   menekan tombol Post untuk grup tersebut dan menunggu dialog berhasil tertutup.
6. Setelah jeda yang dipilih, extension membuka grup berikutnya.

Jika composer tidak ditemukan, URL tersebut dihapus dan dilewati otomatis.
Setelah posting berhasil atau dikonfirmasi, URL grup juga dihapus dari antrean
dan daftar dashboard.

URL grup juga dapat dikumpulkan dari pencarian Facebook. Masukkan kata kunci,
pilih jumlah hasil, lalu klik **Cari & simpan**. Extension membuka halaman
pencarian Groups, men-scroll hasil secara otomatis, dan mengambil hingga 100 URL
grup unik. Jumlah aktual dapat lebih sedikit jika Facebook tidak menyediakan
cukup hasil untuk kata kunci tersebut.

Dashboard mendukung hingga 4 gambar JPEG, PNG, atau WebP dengan ukuran total
maksimal 6 MB. Gambar dikirim ke input foto pada dialog Create post dan hanya
disimpan selama antrean aktif; draft campaign tidak menyimpan file gambar.

Facebook sering mengubah struktur HTML. Karena itu, deteksi composer dapat
sesekali gagal. Jika gagal, buka dialog **Buat postingan** secara manual lalu
tekan **Coba isi lagi**.

Tombol **Sudah diposting, lanjut** tetap tersedia sebagai fallback jika posting
dilakukan secara manual.

## Instalasi

1. Buka `chrome://extensions`.
2. Aktifkan **Developer mode**.
3. Klik **Load unpacked**.
4. Pilih folder `Facebook Group Poster`.
5. Pin extension lalu klik **Buka Dashboard**.

## Izin

- `storage`: menyimpan draft dan status antrean secara lokal.
- `tabs`: membuka atau memperbarui satu tab grup Facebook.
- `alarms`: melanjutkan antrean setelah jeda meskipun service worker tidur.
- Akses host hanya untuk `www.facebook.com` dan `web.facebook.com`.

Extension tidak membaca cookie Facebook dan tidak mengirim data ke server lain.

## Batasan dan penggunaan

- Gunakan akun testing terlebih dahulu.
- Hasil pencarian dapat mencakup grup yang belum diikuti atau melarang posting.
  Review daftar dan pastikan kamu memiliki izin sebelum menjalankan antrean.
- Jangan gunakan untuk spam atau posting tanpa izin.
- Mulai dari sedikit grup dengan jeda yang wajar.
- Hentikan penggunaan jika Facebook menampilkan checkpoint atau pembatasan.
- UI Facebook dapat berubah kapan saja dan memerlukan pembaruan selector.
- Jeda minimum pada UI adalah 5 detik. Untuk penggunaan nyata, pilih jeda yang
  lebih panjang dan wajar agar akun tidak cepat terkena pembatasan Facebook.
