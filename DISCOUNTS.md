# Diskon checkout PRO

Diskon dikelola dari sidebar Diskon PRO di Ulanganku Admin. Checkout membaca aturan aktif dari `AI_DATABASE_URL` dan menghitung harga di server. Diskon paket memiliki prioritas atas diskon semua paket dan tidak ditumpuk. Harga minimum Rp1.

Sebelum deploy checkout, jalankan `discount-schema.sql` dari repositori admin pada database Neon yang ditunjuk oleh `AI_DATABASE_URL` di kedua aplikasi. Database yang tidak dikonfigurasi tidak memiliki diskon. Jika database dikonfigurasi tetapi migrasi belum dijalankan, checkout menolak permintaan sampai database tersedia.

Uji dengan memilih promo di admin, membuka checkout, dan memastikan total serta pesan WhatsApp sesuai. Perubahan promo saat checkout mengharuskan pengguna memuat harga terbaru.
