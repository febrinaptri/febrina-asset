-- Pemulihan draft RPC FEBRINA-ASSET dari riwayat percakapan lokal.
-- Ini bukan migration siap eksekusi; tidak pernah dijalankan atau diuji runtime.
-- RPC1-RPC5 adalah draft historis dengan revisi yang tersedia di percakapan.
-- Periksa catatan kompatibilitas di depan RPC5 sebelum penggunaan.
-- RPC1: versi lengkap terakhir turn 21; source alokasi diselaraskan dengan migration terbaru.
CREATE OR REPLACE FUNCTION public.catat_perolehan_langsung(
  p_kunci_idempotensi uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_idempotensi public.perolehan_idempotensi%ROWTYPE;
  v_akun_sumber public.akun%ROWTYPE;
  v_akun_aset public.akun%ROWTYPE;

  v_nama_aset text;
  v_tanggal_text text;
  v_tanggal_pembelian date;
  v_tanggal_siap_digunakan date;
  v_pemasok text;
  v_nomor_bukti text;

  v_kategori_num numeric;
  v_lokasi_num numeric;
  v_kondisi_num numeric;
  v_akun_sumber_num numeric;
  v_harga numeric;
  v_nilai_residu numeric;
  v_umur_num numeric;

  v_kategori_id bigint;
  v_lokasi_id bigint;
  v_kondisi_id bigint;
  v_akun_sumber_id bigint;
  v_umur_manfaat integer;

  v_id_aset bigint;
  v_id_jurnal bigint;
  v_id_detail_debit bigint;
  v_id_detail_kredit bigint;
  v_id_perolehan bigint;

  v_nomor_jurnal text;
  v_payload_normal jsonb;
  v_hasil jsonb;

  v_jumlah_detail bigint;
  v_total_debit numeric;
  v_total_kredit numeric;
  v_maks_bigint constant numeric := 9223372036854775807::numeric;
BEGIN
  IF p_kunci_idempotensi IS NULL THEN
    RAISE EXCEPTION 'Kunci idempotency wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Payload harus berupa objek JSON.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_payload ?& ARRAY[
      'nama_aset',
      'kategori_id',
      'lokasi_id',
      'kondisi_id',
      'tanggal_pembelian',
      'harga_perolehan',
      'umur_manfaat_tahun',
      'nilai_residu',
      'akun_sumber_id'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'Payload belum memuat seluruh field wajib.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key <> ALL (
      ARRAY[
        'nama_aset',
        'kategori_id',
        'lokasi_id',
        'kondisi_id',
        'tanggal_pembelian',
        'harga_perolehan',
        'umur_manfaat_tahun',
        'nilai_residu',
        'akun_sumber_id',
        'tanggal_siap_digunakan',
        'pemasok_referensi',
        'nomor_bukti'
      ]::text[]
    )
  ) THEN
    RAISE EXCEPTION 'Payload memuat field yang tidak dikenal.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'nama_aset') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'kategori_id') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'lokasi_id') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'kondisi_id') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'tanggal_pembelian') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'harga_perolehan') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'umur_manfaat_tahun') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'nilai_residu') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'akun_sumber_id') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Tipe data payload tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_nama_aset := pg_catalog.btrim(p_payload ->> 'nama_aset');

  IF v_nama_aset = '' OR pg_catalog.length(v_nama_aset) > 120 THEN
    RAISE EXCEPTION 'Nama aset wajib diisi dan maksimal 120 karakter.'
      USING ERRCODE = '22023';
  END IF;

  v_kategori_num := (p_payload ->> 'kategori_id')::numeric;
  v_lokasi_num := (p_payload ->> 'lokasi_id')::numeric;
  v_kondisi_num := (p_payload ->> 'kondisi_id')::numeric;
  v_akun_sumber_num := (p_payload ->> 'akun_sumber_id')::numeric;
  v_umur_num := (p_payload ->> 'umur_manfaat_tahun')::numeric;

  IF v_kategori_num < 1 OR v_kategori_num > v_maks_bigint
     OR v_kategori_num <> pg_catalog.trunc(v_kategori_num)
     OR v_lokasi_num < 1 OR v_lokasi_num > v_maks_bigint
     OR v_lokasi_num <> pg_catalog.trunc(v_lokasi_num)
     OR v_kondisi_num < 1 OR v_kondisi_num > v_maks_bigint
     OR v_kondisi_num <> pg_catalog.trunc(v_kondisi_num)
     OR v_akun_sumber_num < 1 OR v_akun_sumber_num > v_maks_bigint
     OR v_akun_sumber_num <> pg_catalog.trunc(v_akun_sumber_num) THEN
    RAISE EXCEPTION 'ID kategori, lokasi, kondisi, dan akun sumber harus bilangan bulat positif.'
      USING ERRCODE = '22023';
  END IF;

  IF v_umur_num <> pg_catalog.trunc(v_umur_num)
     OR v_umur_num < 1
     OR v_umur_num > 100 THEN
    RAISE EXCEPTION 'Umur manfaat harus bilangan bulat antara 1 dan 100 tahun.'
      USING ERRCODE = '22023';
  END IF;

  v_kategori_id := v_kategori_num::bigint;
  v_lokasi_id := v_lokasi_num::bigint;
  v_kondisi_id := v_kondisi_num::bigint;
  v_akun_sumber_id := v_akun_sumber_num::bigint;
  v_umur_manfaat := v_umur_num::integer;

  v_harga := (p_payload ->> 'harga_perolehan')::numeric;
  v_nilai_residu := (p_payload ->> 'nilai_residu')::numeric;

  IF v_harga <= 0
     OR v_harga > 9999999999999.99
     OR v_harga <> pg_catalog.round(v_harga, 2) THEN
    RAISE EXCEPTION 'Harga perolehan harus positif dan paling banyak dua angka desimal.'
      USING ERRCODE = '22023';
  END IF;

  IF v_nilai_residu < 0
     OR v_nilai_residu > v_harga
     OR v_nilai_residu <> pg_catalog.round(v_nilai_residu, 2) THEN
    RAISE EXCEPTION 'Nilai residu harus antara nol dan harga perolehan, maksimal dua angka desimal.'
      USING ERRCODE = '22023';
  END IF;

  v_tanggal_text := p_payload ->> 'tanggal_pembelian';

  IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Tanggal pembelian harus berformat YYYY-MM-DD.'
      USING ERRCODE = '22007';
  END IF;

  BEGIN
    v_tanggal_pembelian := v_tanggal_text::date;
  EXCEPTION
    WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
      RAISE EXCEPTION 'Tanggal pembelian tidak valid.'
        USING ERRCODE = '22007';
  END;

  IF pg_catalog.to_char(v_tanggal_pembelian, 'YYYY-MM-DD') <> v_tanggal_text THEN
    RAISE EXCEPTION 'Tanggal pembelian tidak valid.'
      USING ERRCODE = '22007';
  END IF;

  IF p_payload ? 'tanggal_siap_digunakan' THEN
    IF pg_catalog.jsonb_typeof(p_payload -> 'tanggal_siap_digunakan') = 'null' THEN
      v_tanggal_siap_digunakan := NULL;
    ELSIF pg_catalog.jsonb_typeof(p_payload -> 'tanggal_siap_digunakan') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Tanggal siap digunakan harus berupa tanggal atau null.'
        USING ERRCODE = '22023';
    ELSE
      v_tanggal_text := p_payload ->> 'tanggal_siap_digunakan';

      IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
        RAISE EXCEPTION 'Tanggal siap digunakan harus berformat YYYY-MM-DD.'
          USING ERRCODE = '22007';
      END IF;

      BEGIN
        v_tanggal_siap_digunakan := v_tanggal_text::date;
      EXCEPTION
        WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
          RAISE EXCEPTION 'Tanggal siap digunakan tidak valid.'
            USING ERRCODE = '22007';
      END;

      IF pg_catalog.to_char(v_tanggal_siap_digunakan, 'YYYY-MM-DD') <> v_tanggal_text THEN
        RAISE EXCEPTION 'Tanggal siap digunakan tidak valid.'
          USING ERRCODE = '22007';
      END IF;
    END IF;
  END IF;

  IF v_tanggal_siap_digunakan IS NOT NULL
     AND v_tanggal_siap_digunakan < v_tanggal_pembelian THEN
    RAISE EXCEPTION 'Tanggal siap digunakan tidak boleh lebih awal dari tanggal pembelian.'
      USING ERRCODE = '23514';
  END IF;

  IF p_payload ? 'pemasok_referensi'
     AND pg_catalog.jsonb_typeof(p_payload -> 'pemasok_referensi')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Referensi pemasok harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'nomor_bukti'
     AND pg_catalog.jsonb_typeof(p_payload -> 'nomor_bukti')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Nomor bukti harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  v_pemasok := NULLIF(
    pg_catalog.btrim(p_payload ->> 'pemasok_referensi'),
    ''
  );

  v_nomor_bukti := NULLIF(
    pg_catalog.btrim(p_payload ->> 'nomor_bukti'),
    ''
  );

  v_payload_normal := pg_catalog.jsonb_build_object(
    'operasi', 'catat_perolehan_langsung',
    'nama_aset', v_nama_aset,
    'kategori_id', v_kategori_id,
    'lokasi_id', v_lokasi_id,
    'kondisi_id', v_kondisi_id,
    'tanggal_pembelian', pg_catalog.to_char(v_tanggal_pembelian, 'YYYY-MM-DD'),
    'harga_perolehan', v_harga,
    'umur_manfaat_tahun', v_umur_manfaat,
    'nilai_residu', v_nilai_residu,
    'akun_sumber_id', v_akun_sumber_id,
    'tanggal_siap_digunakan',
      pg_catalog.to_char(v_tanggal_siap_digunakan, 'YYYY-MM-DD'),
    'pemasok_referensi', v_pemasok,
    'nomor_bukti', v_nomor_bukti
  );

  -- Semua RPC perolehan harus memakai namespace dan derivasi hash yang sama.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    741029,
    pg_catalog.hashtext(p_kunci_idempotensi::text)
  );

  SELECT *
    INTO v_idempotensi
  FROM public.perolehan_idempotensi
  WHERE kunci_idempotensi = p_kunci_idempotensi
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotensi.operasi <> 'catat_perolehan_langsung'
       OR v_idempotensi.payload_normal <> v_payload_normal THEN
      RAISE EXCEPTION 'Kunci idempotency sudah digunakan untuk operasi atau payload berbeda.'
        USING ERRCODE = '23505';
    END IF;

    IF v_idempotensi.status = 'SELESAI'
       AND v_idempotensi.hasil IS NOT NULL THEN
      RETURN v_idempotensi.hasil;
    END IF;

    RAISE EXCEPTION 'Kunci idempotency memiliki proses yang belum selesai; coba ulangi.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.perolehan_idempotensi (
    kunci_idempotensi,
    operasi,
    payload_normal,
    status
  )
  VALUES (
    p_kunci_idempotensi,
    'catat_perolehan_langsung',
    v_payload_normal,
    'DIPROSES'
  );

  PERFORM 1
  FROM public.kategori_aset
  WHERE id_kategori = v_kategori_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kategori aset tidak ditemukan.'
      USING ERRCODE = '23503';
  END IF;

  PERFORM 1
  FROM public.lokasi
  WHERE id_lokasi = v_lokasi_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Lokasi aset tidak ditemukan.'
      USING ERRCODE = '23503';
  END IF;

  PERFORM 1
  FROM public.kondisi_aset
  WHERE id_kondisi = v_kondisi_id
  FOR KEY SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kondisi aset tidak ditemukan.'
      USING ERRCODE = '23503';
  END IF;

  SELECT a.*
    INTO v_akun_aset
  FROM public.pemetaan_akun_aset AS m
  JOIN public.akun AS a
    ON a.id_akun = m.akun_aset_id
  WHERE m.id_kategori = v_kategori_id
  FOR SHARE OF m, a;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Mapping akun aset untuk kategori ini belum tersedia.'
      USING ERRCODE = '23514';
  END IF;

  IF v_akun_aset.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_aset.jenis_akun <> 'Aset'
     OR v_akun_aset.saldo_normal <> 'Debit'
     OR v_akun_aset.kode_akun <> '1201'
     OR pg_catalog.lower(pg_catalog.btrim(v_akun_aset.nama_akun)) <> 'aset tetap' THEN
    RAISE EXCEPTION 'Mapping kategori harus menunjuk akun Aset Tetap aktif dengan saldo normal Debit.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_sumber
  FROM public.akun
  WHERE id_akun = v_akun_sumber_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_sumber.is_aktif IS DISTINCT FROM TRUE
     OR NOT (
       (
         v_akun_sumber.kode_akun = '1101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'kas'
         AND v_akun_sumber.jenis_akun = 'Aset'
         AND v_akun_sumber.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber.kode_akun = '1102'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'bank'
         AND v_akun_sumber.jenis_akun = 'Aset'
         AND v_akun_sumber.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber.kode_akun = '2101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'utang usaha'
         AND v_akun_sumber.jenis_akun = 'Liabilitas'
         AND v_akun_sumber.saldo_normal = 'Kredit'
       )
     ) THEN
    RAISE EXCEPTION 'Akun sumber harus akun seed Kas, Bank, atau Utang Usaha yang aktif dan valid.'
      USING ERRCODE = '23514';
  END IF;

  IF v_akun_sumber.id_akun = v_akun_aset.id_akun THEN
    RAISE EXCEPTION 'Akun aset dan akun sumber harus berbeda.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.aset (
    nama_aset,
    kategori_id,
    lokasi_id,
    kondisi_id,
    tanggal_pembelian,
    harga_perolehan,
    umur_manfaat_tahun,
    nilai_residu,
    tanggal_siap_digunakan
  )
  VALUES (
    v_nama_aset,
    v_kategori_id,
    v_lokasi_id,
    v_kondisi_id,
    v_tanggal_pembelian,
    v_harga,
    v_umur_manfaat,
    v_nilai_residu,
    v_tanggal_siap_digunakan
  )
  RETURNING id_aset INTO v_id_aset;

  -- Prefix JPA2 memisahkan nomor baru dari format JPA lama.
  v_nomor_jurnal :=
    'JPA2-'
    || pg_catalog.to_char(v_tanggal_pembelian, 'YYYYMMDD')
    || '-'
    || v_id_aset::text;

  INSERT INTO public.jurnal (
    nomor_jurnal,
    tanggal_jurnal,
    jenis_jurnal,
    id_aset,
    deskripsi
  )
  VALUES (
    v_nomor_jurnal,
    v_tanggal_pembelian,
    'Perolehan Aset',
    v_id_aset,
    'Perolehan aset ' || v_nama_aset
  )
  RETURNING id_jurnal INTO v_id_jurnal;

  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES (
    v_id_jurnal,
    v_akun_aset.id_akun,
    'Debit',
    v_harga,
    v_nama_aset
  )
  RETURNING id_detail_jurnal INTO v_id_detail_debit;

  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES (
    v_id_jurnal,
    v_akun_sumber.id_akun,
    'Kredit',
    v_harga,
    v_nama_aset
  )
  RETURNING id_detail_jurnal INTO v_id_detail_kredit;

  SELECT
    pg_catalog.count(*),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Debit'),
      0
    ),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Kredit'),
      0
    )
  INTO
    v_jumlah_detail,
    v_total_debit,
    v_total_kredit
  FROM public.jurnal_detail
  WHERE id_jurnal = v_id_jurnal;

  IF v_jumlah_detail <> 2
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_total_kredit, 2)
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_harga, 2) THEN
    RAISE EXCEPTION 'Jurnal perolehan tidak seimbang.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.perolehan_transaksi (
    id_jurnal_awal,
    jenis_awal,
    jenis_transaksi,
    status,
    tanggal_transaksi,
    nilai_awal,
    pemasok_referensi,
    nomor_bukti,
    akun_penampung_id,
    akun_uang_muka_id
  )
  VALUES (
    v_id_jurnal,
    'LANGSUNG',
    'PEROLEHAN_AWAL',
    'SELESAI',
    v_tanggal_pembelian,
    v_harga,
    v_pemasok,
    v_nomor_bukti,
    NULL,
    NULL
  )
  RETURNING id_perolehan INTO v_id_perolehan;

  INSERT INTO public.aset_perolehan_awal (
    id_aset,
    id_perolehan
  )
  VALUES (
    v_id_aset,
    v_id_perolehan
  );

  INSERT INTO public.perolehan_alokasi (
    id_perolehan,
    id_jurnal,
    id_reklasifikasi,
    jenis_transaksi,
    kunci_item,
    deskripsi_item,
    nilai_alokasi,
    klasifikasi,
    id_aset,
    jenis_komponen,
    nilai_residu_komponen,
    umur_manfaat_bulan_komponen,
    tanggal_siap_digunakan_komponen,
    akun_tujuan_id
  )
  VALUES (
    v_id_perolehan,
    v_id_jurnal,
    NULL,
    'PEROLEHAN_AWAL',
    '1',
    v_nama_aset,
    v_harga,
    'ASET_TETAP',
    v_id_aset,
    'AWAL',
    v_nilai_residu,
    v_umur_manfaat * 12,
    v_tanggal_siap_digunakan,
    v_akun_aset.id_akun
  );

  INSERT INTO public.perolehan_alokasi_jurnal_detail (
    id_alokasi,
    id_detail_jurnal,
    nilai_terkait,
    peran
  )
  SELECT
    a.id_alokasi,
    d.id_detail_jurnal,
    v_harga,
    CASE d.posisi
      WHEN 'Debit' THEN 'JURNAL_AWAL_DEBIT'
      WHEN 'Kredit' THEN 'JURNAL_AWAL_KREDIT'
    END
  FROM public.perolehan_alokasi AS a
  JOIN public.jurnal_detail AS d
    ON d.id_jurnal = v_id_jurnal
  WHERE a.id_perolehan = v_id_perolehan;

  IF (
    SELECT pg_catalog.count(*)
    FROM public.perolehan_alokasi_jurnal_detail AS l
    JOIN public.perolehan_alokasi AS a
      ON a.id_alokasi = l.id_alokasi
    WHERE a.id_perolehan = v_id_perolehan
  ) <> 2 THEN
    RAISE EXCEPTION 'Detail jurnal awal gagal ditautkan ke alokasi.'
      USING ERRCODE = '23514';
  END IF;

  v_hasil := pg_catalog.jsonb_build_object(
    'id_aset', v_id_aset,
    'id_jurnal', v_id_jurnal,
    'id_perolehan', v_id_perolehan,
    'nomor_jurnal', v_nomor_jurnal,
    'tanggal_pembelian',
      pg_catalog.to_char(v_tanggal_pembelian, 'YYYY-MM-DD'),
    'harga_perolehan', v_harga,
    'akun_aset_id', v_akun_aset.id_akun,
    'akun_sumber_id', v_akun_sumber.id_akun
  );

  UPDATE public.perolehan_idempotensi
  SET status = 'SELESAI',
      hasil = v_hasil,
      selesai_pada = pg_catalog.now()
  WHERE kunci_idempotensi = p_kunci_idempotensi
    AND operasi = 'catat_perolehan_langsung'
    AND status = 'DIPROSES';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan idempotency gagal diselesaikan.'
      USING ERRCODE = '55000';
  END IF;

  RETURN v_hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.catat_perolehan_langsung(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.catat_perolehan_langsung(uuid, jsonb)
  TO service_role;

-- RPC2: turn 22 dengan revisi konfigurasi akun turn 23.
-- Catatan: migration tetap mewajibkan akun_uang_muka_id NOT NULL pada
-- pengaturan_perolehan; revisi RPC ini tidak membuat nilai NULL dapat disimpan.
CREATE OR REPLACE FUNCTION public.catat_perolehan_tertunda(
  p_kunci_idempotensi uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_idempotensi public.perolehan_idempotensi%ROWTYPE;
  v_pengaturan public.pengaturan_perolehan%ROWTYPE;
  v_akun_penampung public.akun%ROWTYPE;
  v_akun_sumber public.akun%ROWTYPE;

  v_tanggal_text text;
  v_tanggal_transaksi date;
  v_pemasok text;
  v_nomor_bukti text;

  v_akun_sumber_num numeric;
  v_nilai_transaksi numeric;
  v_akun_sumber_id bigint;

  v_id_jurnal bigint;
  v_id_detail_debit bigint;
  v_id_detail_kredit bigint;
  v_id_perolehan bigint;

  v_nomor_jurnal text;
  v_payload_normal jsonb;
  v_hasil jsonb;

  v_jumlah_detail bigint;
  v_total_debit numeric;
  v_total_kredit numeric;
  v_maks_bigint constant numeric := 9223372036854775807::numeric;
BEGIN
  IF p_kunci_idempotensi IS NULL THEN
    RAISE EXCEPTION 'Kunci idempotency wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Payload harus berupa objek JSON.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_payload ?& ARRAY[
      'tanggal_transaksi',
      'nilai_transaksi',
      'akun_sumber_id'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'Payload belum memuat seluruh field wajib.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key <> ALL (
      ARRAY[
        'tanggal_transaksi',
        'nilai_transaksi',
        'akun_sumber_id',
        'pemasok_referensi',
        'nomor_bukti'
      ]::text[]
    )
  ) THEN
    RAISE EXCEPTION 'Payload memuat field yang tidak dikenal.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'tanggal_transaksi') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'nilai_transaksi') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'akun_sumber_id') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Tipe data payload tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_tanggal_text := p_payload ->> 'tanggal_transaksi';

  IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Tanggal transaksi harus berformat YYYY-MM-DD.'
      USING ERRCODE = '22007';
  END IF;

  BEGIN
    v_tanggal_transaksi := v_tanggal_text::date;
  EXCEPTION
    WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
      RAISE EXCEPTION 'Tanggal transaksi tidak valid.'
        USING ERRCODE = '22007';
  END;

  IF pg_catalog.to_char(v_tanggal_transaksi, 'YYYY-MM-DD') <> v_tanggal_text THEN
    RAISE EXCEPTION 'Tanggal transaksi tidak valid.'
      USING ERRCODE = '22007';
  END IF;

  v_nilai_transaksi := (p_payload ->> 'nilai_transaksi')::numeric;

  IF v_nilai_transaksi <= 0
     OR v_nilai_transaksi > 9999999999999.99
     OR v_nilai_transaksi <> pg_catalog.round(v_nilai_transaksi, 2) THEN
    RAISE EXCEPTION 'Nilai transaksi harus positif dan paling banyak dua angka desimal.'
      USING ERRCODE = '22023';
  END IF;

  v_akun_sumber_num := (p_payload ->> 'akun_sumber_id')::numeric;

  IF v_akun_sumber_num < 1
     OR v_akun_sumber_num > v_maks_bigint
     OR v_akun_sumber_num <> pg_catalog.trunc(v_akun_sumber_num) THEN
    RAISE EXCEPTION 'ID akun sumber harus bilangan bulat positif.'
      USING ERRCODE = '22023';
  END IF;

  v_akun_sumber_id := v_akun_sumber_num::bigint;

  IF p_payload ? 'pemasok_referensi'
     AND pg_catalog.jsonb_typeof(p_payload -> 'pemasok_referensi')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Referensi pemasok harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'nomor_bukti'
     AND pg_catalog.jsonb_typeof(p_payload -> 'nomor_bukti')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Nomor bukti harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  v_pemasok := NULLIF(
    pg_catalog.btrim(p_payload ->> 'pemasok_referensi'),
    ''
  );

  v_nomor_bukti := NULLIF(
    pg_catalog.btrim(p_payload ->> 'nomor_bukti'),
    ''
  );

  v_payload_normal := pg_catalog.jsonb_build_object(
    'operasi', 'catat_perolehan_tertunda',
    'tanggal_transaksi',
      pg_catalog.to_char(v_tanggal_transaksi, 'YYYY-MM-DD'),
    'nilai_transaksi', v_nilai_transaksi,
    'akun_sumber_id', v_akun_sumber_id,
    'pemasok_referensi', v_pemasok,
    'nomor_bukti', v_nomor_bukti
  );

  -- Namespace dan derivasi hash harus sama pada seluruh RPC perolehan.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    741029,
    pg_catalog.hashtext(p_kunci_idempotensi::text)
  );

  SELECT *
    INTO v_idempotensi
  FROM public.perolehan_idempotensi
  WHERE kunci_idempotensi = p_kunci_idempotensi
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotensi.operasi <> 'catat_perolehan_tertunda'
       OR v_idempotensi.payload_normal <> v_payload_normal THEN
      RAISE EXCEPTION 'Kunci idempotency sudah digunakan untuk operasi atau payload berbeda.'
        USING ERRCODE = '23505';
    END IF;

    IF v_idempotensi.status = 'SELESAI'
       AND v_idempotensi.hasil IS NOT NULL THEN
      RETURN v_idempotensi.hasil;
    END IF;

    RAISE EXCEPTION 'Kunci idempotency memiliki proses yang belum selesai; coba ulangi.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.perolehan_idempotensi (
    kunci_idempotensi,
    operasi,
    payload_normal,
    status
  )
  VALUES (
    p_kunci_idempotensi,
    'catat_perolehan_tertunda',
    v_payload_normal,
    'DIPROSES'
  );

  SELECT *
    INTO v_pengaturan
  FROM public.pengaturan_perolehan
  WHERE id = 1
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengaturan perolehan belum dikonfigurasi.'
      USING ERRCODE = '23514';
  END IF;

  IF v_pengaturan.akun_penampung_id IS NULL
     OR (
       v_pengaturan.akun_uang_muka_id IS NOT NULL
       AND v_pengaturan.akun_uang_muka_id = v_pengaturan.akun_penampung_id
     ) THEN
    RAISE EXCEPTION 'Konfigurasi akun penampung tidak valid.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_penampung
  FROM public.akun
  WHERE id_akun = v_pengaturan.akun_penampung_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_penampung.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_penampung.jenis_akun <> 'Aset'
     OR v_akun_penampung.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Akun penampung harus ada, aktif, bertipe Aset, dan bersaldo normal Debit.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_sumber
  FROM public.akun
  WHERE id_akun = v_akun_sumber_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_sumber.is_aktif IS DISTINCT FROM TRUE
     OR NOT (
       (
         v_akun_sumber.kode_akun = '1101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'kas'
         AND v_akun_sumber.jenis_akun = 'Aset'
         AND v_akun_sumber.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber.kode_akun = '1102'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'bank'
         AND v_akun_sumber.jenis_akun = 'Aset'
         AND v_akun_sumber.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber.kode_akun = '2101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'utang usaha'
         AND v_akun_sumber.jenis_akun = 'Liabilitas'
         AND v_akun_sumber.saldo_normal = 'Kredit'
       )
     ) THEN
    RAISE EXCEPTION 'Akun sumber harus akun seed Kas, Bank, atau Utang Usaha yang aktif dan valid.'
      USING ERRCODE = '23514';
  END IF;

  IF v_akun_penampung.id_akun = v_akun_sumber.id_akun THEN
    RAISE EXCEPTION 'Akun penampung dan akun sumber harus berbeda.'
      USING ERRCODE = '23514';
  END IF;

  v_nomor_jurnal :=
    'JPT-'
    || pg_catalog.to_char(v_tanggal_transaksi, 'YYYYMMDD')
    || '-'
    || p_kunci_idempotensi::text;

  INSERT INTO public.jurnal (
    nomor_jurnal,
    tanggal_jurnal,
    jenis_jurnal,
    deskripsi
  )
  VALUES (
    v_nomor_jurnal,
    v_tanggal_transaksi,
    'Perolehan Tertunda',
    'Barang diterima belum diidentifikasi'
  )
  RETURNING id_jurnal INTO v_id_jurnal;

  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES (
    v_id_jurnal,
    v_akun_penampung.id_akun,
    'Debit',
    v_nilai_transaksi,
    'Barang diterima belum diklasifikasikan'
  )
  RETURNING id_detail_jurnal INTO v_id_detail_debit;

  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES (
    v_id_jurnal,
    v_akun_sumber.id_akun,
    'Kredit',
    v_nilai_transaksi,
    'Pembayaran atau utang pembelian'
  )
  RETURNING id_detail_jurnal INTO v_id_detail_kredit;

  SELECT
    pg_catalog.count(*),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Debit'),
      0
    ),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Kredit'),
      0
    )
  INTO
    v_jumlah_detail,
    v_total_debit,
    v_total_kredit
  FROM public.jurnal_detail
  WHERE id_jurnal = v_id_jurnal;

  IF v_jumlah_detail <> 2
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_total_kredit, 2)
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_nilai_transaksi, 2) THEN
    RAISE EXCEPTION 'Jurnal perolehan tertunda tidak seimbang.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.perolehan_transaksi (
    id_jurnal_awal,
    jenis_awal,
    jenis_transaksi,
    status,
    tanggal_transaksi,
    nilai_awal,
    pemasok_referensi,
    nomor_bukti,
    akun_penampung_id,
    akun_uang_muka_id
  )
  VALUES (
    v_id_jurnal,
    'BARANG_DITERIMA_TERTUNDA',
    'PEROLEHAN_AWAL',
    'MENUNGGU_IDENTIFIKASI',
    v_tanggal_transaksi,
    v_nilai_transaksi,
    v_pemasok,
    v_nomor_bukti,
    v_akun_penampung.id_akun,
    NULL
  )
  RETURNING id_perolehan INTO v_id_perolehan;

  v_hasil := pg_catalog.jsonb_build_object(
    'id_jurnal', v_id_jurnal,
    'id_perolehan', v_id_perolehan,
    'nomor_jurnal', v_nomor_jurnal,
    'jenis_jurnal', 'Perolehan Tertunda',
    'status', 'MENUNGGU_IDENTIFIKASI',
    'tanggal_transaksi',
      pg_catalog.to_char(v_tanggal_transaksi, 'YYYY-MM-DD'),
    'nilai_transaksi', v_nilai_transaksi,
    'akun_penampung_id', v_akun_penampung.id_akun,
    'akun_sumber_id', v_akun_sumber.id_akun
  );

  UPDATE public.perolehan_idempotensi
  SET status = 'SELESAI',
      hasil = v_hasil,
      selesai_pada = pg_catalog.now()
  WHERE kunci_idempotensi = p_kunci_idempotensi
    AND operasi = 'catat_perolehan_tertunda'
    AND status = 'DIPROSES';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan idempotency gagal diselesaikan.'
      USING ERRCODE = '55000';
  END IF;

  RETURN v_hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.catat_perolehan_tertunda(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.catat_perolehan_tertunda(uuid, jsonb)
  TO service_role;

-- RPC3: versi lengkap turn 25 setelah keputusan mempertahankan CHECK snapshot awal.
CREATE OR REPLACE FUNCTION public.catat_uang_muka(
  p_kunci_idempotensi uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_idempotensi public.perolehan_idempotensi%ROWTYPE;
  v_pengaturan public.pengaturan_perolehan%ROWTYPE;
  v_akun_penampung public.akun%ROWTYPE;
  v_akun_uang_muka public.akun%ROWTYPE;
  v_akun_sumber public.akun%ROWTYPE;

  v_tanggal_text text;
  v_tanggal_transaksi date;
  v_pemasok text;
  v_nomor_bukti text;

  v_akun_sumber_num numeric;
  v_nilai_transaksi numeric;
  v_akun_sumber_id bigint;

  v_id_jurnal bigint;
  v_id_perolehan bigint;

  v_nomor_jurnal text;
  v_payload_normal jsonb;
  v_hasil jsonb;

  v_jumlah_detail bigint;
  v_total_debit numeric;
  v_total_kredit numeric;
  v_maks_bigint constant numeric := 9223372036854775807::numeric;
BEGIN
  IF p_kunci_idempotensi IS NULL THEN
    RAISE EXCEPTION 'Kunci idempotency wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Payload harus berupa objek JSON.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_payload ?& ARRAY[
      'tanggal_transaksi',
      'nilai_transaksi',
      'akun_sumber_id'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'Payload belum memuat seluruh field wajib.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key <> ALL (
      ARRAY[
        'tanggal_transaksi',
        'nilai_transaksi',
        'akun_sumber_id',
        'pemasok_referensi',
        'nomor_bukti'
      ]::text[]
    )
  ) THEN
    RAISE EXCEPTION 'Payload memuat field yang tidak dikenal.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'tanggal_transaksi') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'nilai_transaksi') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'akun_sumber_id') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Tipe data payload tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_tanggal_text := p_payload ->> 'tanggal_transaksi';

  IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Tanggal transaksi harus berformat YYYY-MM-DD.'
      USING ERRCODE = '22007';
  END IF;

  BEGIN
    v_tanggal_transaksi := v_tanggal_text::date;
  EXCEPTION
    WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
      RAISE EXCEPTION 'Tanggal transaksi tidak valid.'
        USING ERRCODE = '22007';
  END;

  IF pg_catalog.to_char(v_tanggal_transaksi, 'YYYY-MM-DD') <> v_tanggal_text THEN
    RAISE EXCEPTION 'Tanggal transaksi tidak valid.'
      USING ERRCODE = '22007';
  END IF;

  v_nilai_transaksi := (p_payload ->> 'nilai_transaksi')::numeric;

  IF v_nilai_transaksi <= 0
     OR v_nilai_transaksi > 9999999999999.99
     OR v_nilai_transaksi <> pg_catalog.round(v_nilai_transaksi, 2) THEN
    RAISE EXCEPTION 'Nilai transaksi harus positif dan paling banyak dua angka desimal.'
      USING ERRCODE = '22023';
  END IF;

  v_akun_sumber_num := (p_payload ->> 'akun_sumber_id')::numeric;

  IF v_akun_sumber_num < 1
     OR v_akun_sumber_num > v_maks_bigint
     OR v_akun_sumber_num <> pg_catalog.trunc(v_akun_sumber_num) THEN
    RAISE EXCEPTION 'ID akun sumber harus bilangan bulat positif.'
      USING ERRCODE = '22023';
  END IF;

  v_akun_sumber_id := v_akun_sumber_num::bigint;

  IF p_payload ? 'pemasok_referensi'
     AND pg_catalog.jsonb_typeof(p_payload -> 'pemasok_referensi')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Referensi pemasok harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'nomor_bukti'
     AND pg_catalog.jsonb_typeof(p_payload -> 'nomor_bukti')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Nomor bukti harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  v_pemasok := NULLIF(
    pg_catalog.btrim(p_payload ->> 'pemasok_referensi'),
    ''
  );

  v_nomor_bukti := NULLIF(
    pg_catalog.btrim(p_payload ->> 'nomor_bukti'),
    ''
  );

  v_payload_normal := pg_catalog.jsonb_build_object(
    'operasi', 'catat_uang_muka',
    'tanggal_transaksi',
      pg_catalog.to_char(v_tanggal_transaksi, 'YYYY-MM-DD'),
    'nilai_transaksi', v_nilai_transaksi,
    'akun_sumber_id', v_akun_sumber_id,
    'pemasok_referensi', v_pemasok,
    'nomor_bukti', v_nomor_bukti
  );

  -- Semua RPC perolehan memakai namespace dan derivasi hash yang sama.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    741029,
    pg_catalog.hashtext(p_kunci_idempotensi::text)
  );

  SELECT *
    INTO v_idempotensi
  FROM public.perolehan_idempotensi
  WHERE kunci_idempotensi = p_kunci_idempotensi
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotensi.operasi <> 'catat_uang_muka'
       OR v_idempotensi.payload_normal <> v_payload_normal THEN
      RAISE EXCEPTION 'Kunci idempotency sudah digunakan untuk operasi atau payload berbeda.'
        USING ERRCODE = '23505';
    END IF;

    IF v_idempotensi.status = 'SELESAI'
       AND v_idempotensi.hasil IS NOT NULL THEN
      RETURN v_idempotensi.hasil;
    END IF;

    RAISE EXCEPTION 'Kunci idempotency memiliki proses yang belum selesai; coba ulangi.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.perolehan_idempotensi (
    kunci_idempotensi,
    operasi,
    payload_normal,
    status
  )
  VALUES (
    p_kunci_idempotensi,
    'catat_uang_muka',
    v_payload_normal,
    'DIPROSES'
  );

  SELECT *
    INTO v_pengaturan
  FROM public.pengaturan_perolehan
  WHERE id = 1
  FOR SHARE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Pengaturan perolehan belum dikonfigurasi.'
      USING ERRCODE = '23514';
  END IF;

  IF v_pengaturan.akun_penampung_id IS NULL
     OR v_pengaturan.akun_uang_muka_id IS NULL
     OR v_pengaturan.akun_penampung_id = v_pengaturan.akun_uang_muka_id THEN
    RAISE EXCEPTION 'Konfigurasi akun penampung dan uang muka tidak valid.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_penampung
  FROM public.akun
  WHERE id_akun = v_pengaturan.akun_penampung_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_penampung.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_penampung.jenis_akun <> 'Aset'
     OR v_akun_penampung.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Akun penampung harus tersedia, aktif, bertipe Aset, dan bersaldo normal Debit.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_uang_muka
  FROM public.akun
  WHERE id_akun = v_pengaturan.akun_uang_muka_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_uang_muka.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_uang_muka.jenis_akun <> 'Aset'
     OR v_akun_uang_muka.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Akun uang muka harus tersedia, aktif, bertipe Aset, dan bersaldo normal Debit.'
      USING ERRCODE = '23514';
  END IF;

  IF v_akun_penampung.id_akun = v_akun_uang_muka.id_akun THEN
    RAISE EXCEPTION 'Akun penampung dan akun uang muka harus berbeda.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_sumber
  FROM public.akun
  WHERE id_akun = v_akun_sumber_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_sumber.is_aktif IS DISTINCT FROM TRUE
     OR NOT (
       (
         v_akun_sumber.kode_akun = '1101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'kas'
         AND v_akun_sumber.jenis_akun = 'Aset'
         AND v_akun_sumber.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber.kode_akun = '1102'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber.nama_akun)) = 'bank'
         AND v_akun_sumber.jenis_akun = 'Aset'
         AND v_akun_sumber.saldo_normal = 'Debit'
       )
     ) THEN
    RAISE EXCEPTION 'Akun sumber pembayaran uang muka harus akun Kas atau Bank seed yang aktif dan valid.'
      USING ERRCODE = '23514';
  END IF;

  IF v_akun_uang_muka.id_akun = v_akun_sumber.id_akun
     OR v_akun_penampung.id_akun = v_akun_sumber.id_akun THEN
    RAISE EXCEPTION 'Akun penampung/uang muka tidak boleh sama dengan akun sumber.'
      USING ERRCODE = '23514';
  END IF;

  v_nomor_jurnal :=
    'JPT-'
    || pg_catalog.to_char(v_tanggal_transaksi, 'YYYYMMDD')
    || '-'
    || p_kunci_idempotensi::text;

  INSERT INTO public.jurnal (
    nomor_jurnal,
    tanggal_jurnal,
    jenis_jurnal,
    deskripsi
  )
  VALUES (
    v_nomor_jurnal,
    v_tanggal_transaksi,
    'Perolehan Tertunda',
    'Uang muka pembelian sebelum barang diterima'
  )
  RETURNING id_jurnal INTO v_id_jurnal;

  -- Jurnal awal hanya memakai akun uang muka dan akun Kas/Bank.
  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES
    (
      v_id_jurnal,
      v_akun_uang_muka.id_akun,
      'Debit',
      v_nilai_transaksi,
      'Uang muka pembelian'
    ),
    (
      v_id_jurnal,
      v_akun_sumber.id_akun,
      'Kredit',
      v_nilai_transaksi,
      'Pembayaran uang muka'
    );

  SELECT
    pg_catalog.count(*),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Debit'),
      0
    ),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Kredit'),
      0
    )
  INTO
    v_jumlah_detail,
    v_total_debit,
    v_total_kredit
  FROM public.jurnal_detail
  WHERE id_jurnal = v_id_jurnal;

  IF v_jumlah_detail <> 2
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_total_kredit, 2)
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_nilai_transaksi, 2) THEN
    RAISE EXCEPTION 'Jurnal uang muka tidak seimbang.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.perolehan_transaksi (
    id_jurnal_awal,
    jenis_awal,
    jenis_transaksi,
    status,
    tanggal_transaksi,
    nilai_awal,
    pemasok_referensi,
    nomor_bukti,
    akun_penampung_id,
    akun_uang_muka_id
  )
  VALUES (
    v_id_jurnal,
    'UANG_MUKA',
    'PEROLEHAN_AWAL',
    'MENUNGGU_PENERIMAAN',
    v_tanggal_transaksi,
    v_nilai_transaksi,
    v_pemasok,
    v_nomor_bukti,
    v_akun_penampung.id_akun,
    v_akun_uang_muka.id_akun
  )
  RETURNING id_perolehan INTO v_id_perolehan;

  v_hasil := pg_catalog.jsonb_build_object(
    'id_jurnal', v_id_jurnal,
    'id_perolehan', v_id_perolehan,
    'nomor_jurnal', v_nomor_jurnal,
    'jenis_jurnal', 'Perolehan Tertunda',
    'status', 'MENUNGGU_PENERIMAAN',
    'tanggal_transaksi',
      pg_catalog.to_char(v_tanggal_transaksi, 'YYYY-MM-DD'),
    'nilai_transaksi', v_nilai_transaksi,
    'akun_penampung_id', v_akun_penampung.id_akun,
    'akun_uang_muka_id', v_akun_uang_muka.id_akun,
    'akun_sumber_id', v_akun_sumber.id_akun
  );

  UPDATE public.perolehan_idempotensi
  SET status = 'SELESAI',
      hasil = v_hasil,
      selesai_pada = pg_catalog.now()
  WHERE kunci_idempotensi = p_kunci_idempotensi
    AND operasi = 'catat_uang_muka'
    AND status = 'DIPROSES';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan idempotency gagal diselesaikan.'
      USING ERRCODE = '55000';
  END IF;

  RETURN v_hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.catat_uang_muka(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.catat_uang_muka(uuid, jsonb)
  TO service_role;

-- RPC4: turn 26 dengan revisi kronologi tanggal turn 27.
CREATE OR REPLACE FUNCTION public.pindahkan_uang_muka_ke_penampung(
  p_kunci_idempotensi uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_idempotensi public.perolehan_idempotensi%ROWTYPE;
  v_perolehan public.perolehan_transaksi%ROWTYPE;
  v_akun_penampung public.akun%ROWTYPE;
  v_akun_uang_muka public.akun%ROWTYPE;

  v_id_perolehan_num numeric;
  v_id_perolehan bigint;
  v_tanggal_text text;
  v_tanggal_pemindahan date;
  v_tanggal_pemindahan_terakhir date;
  v_nilai_pemindahan numeric;
  v_keterangan text;
  v_status_baru text;

  v_saldo_uang_muka numeric;
  v_saldo_setelah numeric;

  v_id_jurnal bigint;
  v_id_reklasifikasi bigint;
  v_nomor_jurnal text;
  v_payload_normal jsonb;
  v_hasil jsonb;

  v_jumlah_detail bigint;
  v_total_debit numeric;
  v_total_kredit numeric;
  v_maks_bigint constant numeric := 9223372036854775807::numeric;
BEGIN
  IF p_kunci_idempotensi IS NULL THEN
    RAISE EXCEPTION 'Kunci idempotency wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Payload harus berupa objek JSON.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_payload ?& ARRAY[
      'id_perolehan',
      'tanggal_pemindahan',
      'nilai_pemindahan'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'Payload belum memuat seluruh field wajib.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key <> ALL (
      ARRAY[
        'id_perolehan',
        'tanggal_pemindahan',
        'nilai_pemindahan',
        'keterangan'
      ]::text[]
    )
  ) THEN
    RAISE EXCEPTION 'Payload memuat field yang tidak dikenal.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'id_perolehan') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'tanggal_pemindahan') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'nilai_pemindahan') IS DISTINCT FROM 'number' THEN
    RAISE EXCEPTION 'Tipe data payload tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_id_perolehan_num := (p_payload ->> 'id_perolehan')::numeric;

  IF v_id_perolehan_num < 1
     OR v_id_perolehan_num > v_maks_bigint
     OR v_id_perolehan_num <> pg_catalog.trunc(v_id_perolehan_num) THEN
    RAISE EXCEPTION 'ID transaksi harus berupa bilangan bulat positif.'
      USING ERRCODE = '22023';
  END IF;

  v_id_perolehan := v_id_perolehan_num::bigint;
  v_tanggal_text := p_payload ->> 'tanggal_pemindahan';

  IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Tanggal pemindahan harus berformat YYYY-MM-DD.'
      USING ERRCODE = '22007';
  END IF;

  BEGIN
    v_tanggal_pemindahan := v_tanggal_text::date;
  EXCEPTION
    WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
      RAISE EXCEPTION 'Tanggal pemindahan tidak valid.'
        USING ERRCODE = '22007';
  END;

  IF pg_catalog.to_char(v_tanggal_pemindahan, 'YYYY-MM-DD') <> v_tanggal_text THEN
    RAISE EXCEPTION 'Tanggal pemindahan tidak valid.'
      USING ERRCODE = '22007';
  END IF;

  v_nilai_pemindahan := (p_payload ->> 'nilai_pemindahan')::numeric;

  IF v_nilai_pemindahan <= 0
     OR v_nilai_pemindahan > 9999999999999.99
     OR v_nilai_pemindahan <> pg_catalog.round(v_nilai_pemindahan, 2) THEN
    RAISE EXCEPTION 'Nilai pemindahan harus positif dan paling banyak dua angka desimal.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'keterangan'
     AND pg_catalog.jsonb_typeof(p_payload -> 'keterangan')
       NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Keterangan harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  v_keterangan := NULLIF(
    pg_catalog.btrim(p_payload ->> 'keterangan'),
    ''
  );

  v_payload_normal := pg_catalog.jsonb_build_object(
    'operasi', 'pindahkan_uang_muka_ke_penampung',
    'id_perolehan', v_id_perolehan,
    'tanggal_pemindahan',
      pg_catalog.to_char(v_tanggal_pemindahan, 'YYYY-MM-DD'),
    'nilai_pemindahan', v_nilai_pemindahan,
    'keterangan', v_keterangan
  );

  -- Gunakan namespace dan derivasi hash yang sama dengan RPC perolehan lain.
  PERFORM pg_catalog.pg_advisory_xact_lock(
    741029,
    pg_catalog.hashtext(p_kunci_idempotensi::text)
  );

  SELECT *
    INTO v_idempotensi
  FROM public.perolehan_idempotensi
  WHERE kunci_idempotensi = p_kunci_idempotensi
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotensi.operasi <> 'pindahkan_uang_muka_ke_penampung'
       OR v_idempotensi.payload_normal <> v_payload_normal THEN
      RAISE EXCEPTION 'Kunci idempotency sudah digunakan untuk operasi atau payload berbeda.'
        USING ERRCODE = '23505';
    END IF;

    IF v_idempotensi.status = 'SELESAI'
       AND v_idempotensi.hasil IS NOT NULL THEN
      RETURN v_idempotensi.hasil;
    END IF;

    RAISE EXCEPTION 'Kunci idempotency memiliki proses yang belum selesai; coba ulangi.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.perolehan_idempotensi (
    kunci_idempotensi,
    operasi,
    payload_normal,
    status
  )
  VALUES (
    p_kunci_idempotensi,
    'pindahkan_uang_muka_ke_penampung',
    v_payload_normal,
    'DIPROSES'
  );

  -- Kunci header transaksi agar pemindahan dengan key berbeda tidak
  -- menggunakan saldo yang sama secara bersamaan.
  SELECT *
    INTO v_perolehan
  FROM public.perolehan_transaksi
  WHERE id_perolehan = v_id_perolehan
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi perolehan tidak ditemukan.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_perolehan.jenis_awal <> 'UANG_MUKA'
     OR v_perolehan.jenis_transaksi <> 'PEROLEHAN_AWAL' THEN
    RAISE EXCEPTION 'Transaksi bukan transaksi uang muka perolehan awal.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.status NOT IN (
       'MENUNGGU_PENERIMAAN',
       'SEBAGIAN_DIPINDAHKAN'
     ) THEN
    RAISE EXCEPTION 'Status transaksi tidak memungkinkan pemindahan uang muka.'
      USING ERRCODE = '23514';
  END IF;

  IF v_tanggal_pemindahan < v_perolehan.tanggal_transaksi THEN
    RAISE EXCEPTION
      'Tanggal pemindahan tidak boleh lebih awal dari tanggal transaksi uang muka.'
      USING ERRCODE = '23514';
  END IF;

  SELECT pg_catalog.max(j.tanggal_jurnal)
    INTO v_tanggal_pemindahan_terakhir
  FROM public.perolehan_reklasifikasi AS r
  JOIN public.jurnal AS j
    ON j.id_jurnal = r.id_jurnal
  WHERE r.id_perolehan = v_perolehan.id_perolehan;

  IF v_tanggal_pemindahan_terakhir IS NOT NULL
     AND v_tanggal_pemindahan < v_tanggal_pemindahan_terakhir THEN
    RAISE EXCEPTION
      'Tanggal pemindahan tidak boleh lebih awal dari pemindahan sebelumnya.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.akun_penampung_id IS NULL
     OR v_perolehan.akun_uang_muka_id IS NULL
     OR v_perolehan.akun_penampung_id = v_perolehan.akun_uang_muka_id THEN
    RAISE EXCEPTION 'Snapshot akun penampung atau uang muka tidak valid.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_penampung
  FROM public.akun
  WHERE id_akun = v_perolehan.akun_penampung_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_penampung.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_penampung.jenis_akun <> 'Aset'
     OR v_akun_penampung.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Akun penampung snapshot harus tersedia, aktif, bertipe Aset, dan bersaldo normal Debit.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_uang_muka
  FROM public.akun
  WHERE id_akun = v_perolehan.akun_uang_muka_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_uang_muka.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_uang_muka.jenis_akun <> 'Aset'
     OR v_akun_uang_muka.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Akun uang muka snapshot harus tersedia, aktif, bertipe Aset, dan bersaldo normal Debit.'
      USING ERRCODE = '23514';
  END IF;

  -- Saldo dihitung hanya dari jurnal awal dan jurnal lanjutan milik
  -- transaksi ini; transaksi lain pada akun yang sama tidak ikut dihitung.
  SELECT COALESCE(
           pg_catalog.sum(
             CASE
               WHEN jd.posisi = 'Debit' THEN jd.jumlah
               WHEN jd.posisi = 'Kredit' THEN -jd.jumlah
               ELSE 0
             END
           ),
           0
         )
    INTO v_saldo_uang_muka
  FROM public.jurnal_detail AS jd
  WHERE jd.akun_id = v_akun_uang_muka.id_akun
    AND (
      jd.id_jurnal = v_perolehan.id_jurnal_awal
      OR EXISTS (
        SELECT 1
        FROM public.perolehan_reklasifikasi AS r
        WHERE r.id_perolehan = v_perolehan.id_perolehan
          AND r.id_jurnal = jd.id_jurnal
      )
    );

  IF v_saldo_uang_muka <= 0 THEN
    RAISE EXCEPTION 'Saldo uang muka transaksi ini sudah habis atau tidak valid.'
      USING ERRCODE = '23514';
  END IF;

  IF v_nilai_pemindahan > v_saldo_uang_muka THEN
    RAISE EXCEPTION 'Nilai pemindahan melebihi saldo uang muka transaksi yang tersisa.'
      USING ERRCODE = '23514';
  END IF;

  v_saldo_setelah := v_saldo_uang_muka - v_nilai_pemindahan;

  v_nomor_jurnal :=
    'JPT-'
    || pg_catalog.to_char(v_tanggal_pemindahan, 'YYYYMMDD')
    || '-'
    || p_kunci_idempotensi::text;

  INSERT INTO public.jurnal (
    nomor_jurnal,
    tanggal_jurnal,
    jenis_jurnal,
    deskripsi
  )
  VALUES (
    v_nomor_jurnal,
    v_tanggal_pemindahan,
    'Perolehan Tertunda',
    'Pemindahan uang muka ke akun penampung'
  )
  RETURNING id_jurnal INTO v_id_jurnal;

  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES
    (
      v_id_jurnal,
      v_akun_penampung.id_akun,
      'Debit',
      v_nilai_pemindahan,
      'Barang diterima belum diidentifikasi'
    ),
    (
      v_id_jurnal,
      v_akun_uang_muka.id_akun,
      'Kredit',
      v_nilai_pemindahan,
      'Pemindahan saldo uang muka'
    );

  SELECT
    pg_catalog.count(*),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Debit'),
      0
    ),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Kredit'),
      0
    )
  INTO
    v_jumlah_detail,
    v_total_debit,
    v_total_kredit
  FROM public.jurnal_detail
  WHERE id_jurnal = v_id_jurnal;

  IF v_jumlah_detail <> 2
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_total_kredit, 2)
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_nilai_pemindahan, 2) THEN
    RAISE EXCEPTION 'Jurnal pemindahan uang muka tidak seimbang.'
      USING ERRCODE = '23514';
  END IF;

  INSERT INTO public.perolehan_reklasifikasi (
    id_perolehan,
    id_jurnal,
    jenis_reklasifikasi,
    nilai_reklasifikasi,
    id_reklasifikasi_rujukan,
    keterangan
  )
  VALUES (
    v_perolehan.id_perolehan,
    v_id_jurnal,
    'PINDAH_UANG_MUKA',
    v_nilai_pemindahan,
    NULL,
    v_keterangan
  )
  RETURNING id_reklasifikasi INTO v_id_reklasifikasi;

  v_status_baru := CASE
    WHEN v_saldo_setelah > 0 THEN 'SEBAGIAN_DIPINDAHKAN'
    WHEN EXISTS (
      SELECT 1
      FROM public.perolehan_alokasi AS a
      WHERE a.id_perolehan = v_perolehan.id_perolehan
    ) THEN 'SEBAGIAN_SELESAI'
    ELSE 'MENUNGGU_IDENTIFIKASI'
  END;

  UPDATE public.perolehan_transaksi
  SET status = v_status_baru
  WHERE id_perolehan = v_perolehan.id_perolehan
    AND status IN (
      'MENUNGGU_PENERIMAAN',
      'SEBAGIAN_DIPINDAHKAN'
    );

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Status transaksi gagal diperbarui.'
      USING ERRCODE = '23514';
  END IF;

  v_hasil := pg_catalog.jsonb_build_object(
    'id_perolehan', v_perolehan.id_perolehan,
    'id_reklasifikasi', v_id_reklasifikasi,
    'id_jurnal', v_id_jurnal,
    'nomor_jurnal', v_nomor_jurnal,
    'jenis_reklasifikasi', 'PINDAH_UANG_MUKA',
    'nilai_pemindahan', v_nilai_pemindahan,
    'saldo_uang_muka_sebelum', v_saldo_uang_muka,
    'saldo_uang_muka_sesudah', v_saldo_setelah,
    'status', v_status_baru
  );

  UPDATE public.perolehan_idempotensi
  SET status = 'SELESAI',
      hasil = v_hasil,
      selesai_pada = pg_catalog.now()
  WHERE kunci_idempotensi = p_kunci_idempotensi
    AND operasi = 'pindahkan_uang_muka_ke_penampung'
    AND status = 'DIPROSES';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan idempotency gagal diselesaikan.'
      USING ERRCODE = '55000';
  END IF;

  RETURN v_hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.pindahkan_uang_muka_ke_penampung(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.pindahkan_uang_muka_ke_penampung(uuid, jsonb)
  TO service_role;

-- RPC5: versi lengkap terakhir turn 35; source allocation diselaraskan dengan kolom migration.
-- Komponen aset disimpan per alokasi; aset yang sama dapat menerima alokasi ulang
-- dari transaksi perolehan awal yang sama tanpa mengubah tanggal komponen awal.
CREATE OR REPLACE FUNCTION public.selesaikan_alokasi(
  p_kunci_idempotensi uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_idempotensi public.perolehan_idempotensi%ROWTYPE;
  v_perolehan public.perolehan_transaksi%ROWTYPE;
  v_akun_penampung public.akun%ROWTYPE;
  v_akun_uang_muka public.akun%ROWTYPE;
  v_akun_tujuan public.akun%ROWTYPE;
  v_akun_aset public.akun%ROWTYPE;
  v_aset public.aset%ROWTYPE;
  v_sumber_awal public.aset_perolehan_awal%ROWTYPE;
  v_alokasi record;
  v_elem record;
  v_detail record;

  v_id_perolehan bigint;
  v_id_jurnal bigint;
  v_id_reklasifikasi bigint;
  v_id_alokasi bigint;
  v_id_aset bigint;
  v_id_detail_debit bigint;
  v_id_detail_kredit bigint;
  v_id_perolehan_awal bigint;

  v_tanggal_text text;
  v_tanggal_alokasi date;
  v_tanggal_komponen date;
  v_tanggal_reklasifikasi_terakhir date;
  v_jenis_komponen text;
  v_nilai_residu_komponen numeric;
  v_umur_manfaat_bulan integer;
  v_bulan_dipakai integer;
  v_keterangan text;
  v_nomor_jurnal text;

  v_payload_normal jsonb;
  v_alokasi_normal jsonb := '[]'::jsonb;
  v_hasil jsonb;

  v_saldo_penampung numeric := 0;
  v_saldo_uang_muka numeric := 0;
  v_sisa_penampung numeric := 0;
  v_total_alokasi numeric := 0;
  v_total_debit numeric := 0;
  v_total_kredit numeric := 0;
  v_jumlah_detail bigint := 0;
  v_jumlah_alokasi bigint := 0;

  v_maks_numeric constant numeric := 9999999999999.99;
  v_maks_bigint constant numeric := 9223372036854775807::numeric;
BEGIN
  IF p_kunci_idempotensi IS NULL THEN
    RAISE EXCEPTION 'Kunci idempotency wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Payload harus berupa objek JSON.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_payload ?& ARRAY[
      'id_perolehan',
      'tanggal_alokasi',
      'alokasi'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'Payload belum memuat seluruh field wajib.'
      USING ERRCODE = '22023';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key <> ALL (
      ARRAY[
        'id_perolehan',
        'tanggal_alokasi',
        'keterangan',
        'alokasi'
      ]::text[]
    )
  ) THEN
    RAISE EXCEPTION 'Payload memuat field yang tidak dikenal.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'id_perolehan') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'tanggal_alokasi') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'alokasi') IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Tipe field utama tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'keterangan'
     AND pg_catalog.jsonb_typeof(p_payload -> 'keterangan') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Keterangan harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  v_keterangan := NULLIF(
    pg_catalog.btrim(p_payload ->> 'keterangan'),
    ''
  );

  IF (p_payload ->> 'id_perolehan')::numeric < 1
     OR (p_payload ->> 'id_perolehan')::numeric > v_maks_bigint
     OR (p_payload ->> 'id_perolehan')::numeric
       <> pg_catalog.trunc((p_payload ->> 'id_perolehan')::numeric) THEN
    RAISE EXCEPTION 'ID transaksi harus bilangan bulat positif.'
      USING ERRCODE = '22023';
  END IF;

  v_id_perolehan :=
    (p_payload ->> 'id_perolehan')::numeric::bigint;

  v_tanggal_text := p_payload ->> 'tanggal_alokasi';

  IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Tanggal alokasi harus berformat YYYY-MM-DD.'
      USING ERRCODE = '22007';
  END IF;

  BEGIN
    v_tanggal_alokasi := v_tanggal_text::date;
  EXCEPTION
    WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
      RAISE EXCEPTION 'Tanggal alokasi tidak valid secara kalender.'
        USING ERRCODE = '22007';
  END;

  IF pg_catalog.to_char(v_tanggal_alokasi, 'YYYY-MM-DD') <> v_tanggal_text THEN
    RAISE EXCEPTION 'Tanggal alokasi tidak valid.'
      USING ERRCODE = '22007';
  END IF;

  IF pg_catalog.jsonb_array_length(p_payload -> 'alokasi') = 0 THEN
    RAISE EXCEPTION 'Daftar alokasi wajib berisi sedikitnya satu baris.'
      USING ERRCODE = '22023';
  END IF;

  FOR v_elem IN
    SELECT elem
    FROM pg_catalog.jsonb_array_elements(p_payload -> 'alokasi') AS elem
  LOOP
    IF pg_catalog.jsonb_typeof(v_elem.elem) IS DISTINCT FROM 'object' THEN
      RAISE EXCEPTION 'Setiap elemen alokasi harus berupa objek JSON.'
        USING ERRCODE = '22023';
    END IF;

    IF EXISTS (
      SELECT 1
      FROM pg_catalog.jsonb_object_keys(v_elem.elem) AS k(key)
      WHERE k.key <> ALL (
        ARRAY[
          'kunci_item',
          'deskripsi_item',
          'nilai_alokasi',
          'klasifikasi',
          'akun_tujuan_id',
          'id_aset',
          'nama_aset',
          'kategori_id',
          'lokasi_id',
          'kondisi_id',
          'tanggal_pembelian',
          'harga_perolehan',
          'umur_manfaat_tahun',
          'nilai_residu',
          'tanggal_siap_digunakan'
        ]::text[]
      )
    ) THEN
      RAISE EXCEPTION 'Elemen alokasi memuat field yang tidak dikenal.'
        USING ERRCODE = '22023';
    END IF;

    IF NOT (
      v_elem.elem ?& ARRAY[
        'kunci_item',
        'deskripsi_item',
        'nilai_alokasi',
        'klasifikasi'
      ]::text[]
    ) THEN
      RAISE EXCEPTION 'Elemen alokasi belum memuat field wajib umum.'
        USING ERRCODE = '22023';
    END IF;

    IF pg_catalog.jsonb_typeof(v_elem.elem -> 'kunci_item') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_elem.elem -> 'deskripsi_item') IS DISTINCT FROM 'string'
       OR pg_catalog.jsonb_typeof(v_elem.elem -> 'nilai_alokasi') IS DISTINCT FROM 'number'
       OR pg_catalog.jsonb_typeof(v_elem.elem -> 'klasifikasi') IS DISTINCT FROM 'string' THEN
      RAISE EXCEPTION 'Tipe field alokasi umum tidak valid.'
        USING ERRCODE = '22023';
    END IF;

    IF pg_catalog.btrim(v_elem.elem ->> 'kunci_item') = ''
       OR pg_catalog.btrim(v_elem.elem ->> 'deskripsi_item') = '' THEN
      RAISE EXCEPTION 'Kunci dan deskripsi item alokasi wajib diisi.'
        USING ERRCODE = '22023';
    END IF;

    IF (v_elem.elem ->> 'nilai_alokasi')::numeric <= 0
       OR (v_elem.elem ->> 'nilai_alokasi')::numeric > v_maks_numeric
       OR (v_elem.elem ->> 'nilai_alokasi')::numeric
         <> pg_catalog.round((v_elem.elem ->> 'nilai_alokasi')::numeric, 2) THEN
      RAISE EXCEPTION 'Nilai alokasi harus positif, dua desimal, dan maksimal numeric(15,2).'
        USING ERRCODE = '22023';
    END IF;

    IF (v_elem.elem ->> 'klasifikasi') IS NULL THEN
      RAISE EXCEPTION 'Klasifikasi alokasi tidak boleh NULL.'
        USING ERRCODE = '23514';
    END IF;

    IF (v_elem.elem ->> 'klasifikasi') NOT IN (
      'ASET_TETAP',
      'PERSEDIAAN',
      'PERLENGKAPAN',
      'BEBAN',
      'AKUN_LAIN'
    ) THEN
      RAISE EXCEPTION 'Klasifikasi alokasi tidak dikenal.'
        USING ERRCODE = '23514';
    END IF;

    IF (v_elem.elem ->> 'klasifikasi') = 'ASET_TETAP' THEN
      IF v_elem.elem ? 'akun_tujuan_id'
         AND pg_catalog.jsonb_typeof(v_elem.elem -> 'akun_tujuan_id') IS DISTINCT FROM 'null' THEN
        RAISE EXCEPTION 'ASET_TETAP tidak boleh memuat akun_tujuan_id.'
          USING ERRCODE = '23514';
      END IF;

      IF v_elem.elem ? 'id_aset'
         AND pg_catalog.jsonb_typeof(v_elem.elem -> 'id_aset') NOT IN ('number', 'null') THEN
        RAISE EXCEPTION 'id_aset harus berupa bilangan bulat atau null.'
          USING ERRCODE = '22023';
      END IF;

      IF v_elem.elem ? 'id_aset'
         AND pg_catalog.jsonb_typeof(v_elem.elem -> 'id_aset') = 'number'
         AND (
           (v_elem.elem ->> 'id_aset')::numeric <= 0
           OR (v_elem.elem ->> 'id_aset')::numeric
             <> pg_catalog.trunc((v_elem.elem ->> 'id_aset')::numeric)
           OR (v_elem.elem ->> 'id_aset')::numeric > v_maks_bigint
         ) THEN
        RAISE EXCEPTION 'ID aset harus bilangan bulat bigint positif.'
          USING ERRCODE = '22023';
      END IF;

      IF v_elem.elem ? 'id_aset'
         AND pg_catalog.jsonb_typeof(v_elem.elem -> 'id_aset') = 'number' THEN
        IF EXISTS (
          SELECT 1
          FROM pg_catalog.jsonb_object_keys(v_elem.elem) AS k(key)
          WHERE k.key IN (
            'nama_aset',
            'kategori_id',
            'lokasi_id',
            'kondisi_id',
            'tanggal_pembelian',
            'harga_perolehan',
            'umur_manfaat_tahun',
            'nilai_residu'
          )
        ) THEN
          RAISE EXCEPTION 'Aset lama tidak boleh memuat data aset baru.'
            USING ERRCODE = '23514';
        END IF;

        IF NOT (v_elem.elem ? 'tanggal_siap_digunakan')
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'tanggal_siap_digunakan')
             NOT IN ('string', 'null') THEN
          RAISE EXCEPTION
            'Alokasi ke aset yang sudah ada wajib memuat tanggal_siap_digunakan atau null.'
            USING ERRCODE = '22023';
        END IF;
      ELSE
        IF NOT (
          v_elem.elem ?& ARRAY[
            'nama_aset',
            'kategori_id',
            'lokasi_id',
            'kondisi_id',
            'tanggal_pembelian',
            'harga_perolehan',
            'umur_manfaat_tahun',
            'nilai_residu'
          ]::text[]
        ) THEN
          RAISE EXCEPTION 'Aset baru belum memuat seluruh field wajib.'
            USING ERRCODE = '22023';
        END IF;

        IF pg_catalog.jsonb_typeof(v_elem.elem -> 'nama_aset') IS DISTINCT FROM 'string'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'kategori_id') IS DISTINCT FROM 'number'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'lokasi_id') IS DISTINCT FROM 'number'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'kondisi_id') IS DISTINCT FROM 'number'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'tanggal_pembelian') IS DISTINCT FROM 'string'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'harga_perolehan') IS DISTINCT FROM 'number'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'umur_manfaat_tahun') IS DISTINCT FROM 'number'
           OR pg_catalog.jsonb_typeof(v_elem.elem -> 'nilai_residu') IS DISTINCT FROM 'number' THEN
          RAISE EXCEPTION 'Tipe field aset baru tidak valid.'
            USING ERRCODE = '22023';
        END IF;

        IF v_elem.elem ? 'tanggal_siap_digunakan'
           AND pg_catalog.jsonb_typeof(v_elem.elem -> 'tanggal_siap_digunakan')
             NOT IN ('string', 'null') THEN
          RAISE EXCEPTION 'tanggal_siap_digunakan harus berupa teks atau null.'
            USING ERRCODE = '22023';
        END IF;

        IF pg_catalog.btrim(v_elem.elem ->> 'nama_aset') = ''
           OR pg_catalog.length(pg_catalog.btrim(v_elem.elem ->> 'nama_aset')) > 120 THEN
          RAISE EXCEPTION 'Nama aset harus diisi dan maksimal 120 karakter.'
            USING ERRCODE = '22023';
        END IF;

        IF (v_elem.elem ->> 'kategori_id')::numeric <= 0
           OR (v_elem.elem ->> 'kategori_id')::numeric
             <> pg_catalog.trunc((v_elem.elem ->> 'kategori_id')::numeric)
           OR (v_elem.elem ->> 'kategori_id')::numeric > v_maks_bigint
           OR (v_elem.elem ->> 'lokasi_id')::numeric <= 0
           OR (v_elem.elem ->> 'lokasi_id')::numeric
             <> pg_catalog.trunc((v_elem.elem ->> 'lokasi_id')::numeric)
           OR (v_elem.elem ->> 'lokasi_id')::numeric > v_maks_bigint
           OR (v_elem.elem ->> 'kondisi_id')::numeric <= 0
           OR (v_elem.elem ->> 'kondisi_id')::numeric
             <> pg_catalog.trunc((v_elem.elem ->> 'kondisi_id')::numeric)
           OR (v_elem.elem ->> 'kondisi_id')::numeric > v_maks_bigint THEN
          RAISE EXCEPTION 'Kategori, lokasi, dan kondisi harus bilangan bulat bigint positif.'
            USING ERRCODE = '22023';
        END IF;

        IF (v_elem.elem ->> 'umur_manfaat_tahun')::numeric
             <> pg_catalog.trunc((v_elem.elem ->> 'umur_manfaat_tahun')::numeric)
           OR (v_elem.elem ->> 'umur_manfaat_tahun')::numeric NOT BETWEEN 1 AND 100 THEN
          RAISE EXCEPTION 'Umur manfaat harus bilangan bulat antara 1 dan 100.'
            USING ERRCODE = '22023';
        END IF;

        IF (v_elem.elem ->> 'harga_perolehan')::numeric <= 0
           OR (v_elem.elem ->> 'harga_perolehan')::numeric > v_maks_numeric
           OR (v_elem.elem ->> 'harga_perolehan')::numeric
             <> pg_catalog.round((v_elem.elem ->> 'harga_perolehan')::numeric, 2)
           OR (v_elem.elem ->> 'harga_perolehan')::numeric
             <> (v_elem.elem ->> 'nilai_alokasi')::numeric THEN
          RAISE EXCEPTION 'Harga perolehan aset baru harus positif, dua desimal, dalam batas numeric(15,2), dan sama dengan nilai alokasi.'
            USING ERRCODE = '22023';
        END IF;

        IF (v_elem.elem ->> 'nilai_residu')::numeric < 0
           OR (v_elem.elem ->> 'nilai_residu')::numeric > v_maks_numeric
           OR (v_elem.elem ->> 'nilai_residu')::numeric
             > (v_elem.elem ->> 'harga_perolehan')::numeric
           OR (v_elem.elem ->> 'nilai_residu')::numeric
             <> pg_catalog.round((v_elem.elem ->> 'nilai_residu')::numeric, 2) THEN
          RAISE EXCEPTION 'Nilai residu tidak valid atau melampaui batas numeric(15,2).'
            USING ERRCODE = '22023';
        END IF;

        IF (v_elem.elem ->> 'tanggal_pembelian') !~
           '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Tanggal pembelian aset harus berformat YYYY-MM-DD.'
            USING ERRCODE = '22007';
        END IF;

        BEGIN
          PERFORM (v_elem.elem ->> 'tanggal_pembelian')::date;
        EXCEPTION
          WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
            RAISE EXCEPTION 'Tanggal pembelian aset tidak valid secara kalender.'
              USING ERRCODE = '22007';
        END;

        IF pg_catalog.to_char(
             (v_elem.elem ->> 'tanggal_pembelian')::date,
             'YYYY-MM-DD'
           ) <> (v_elem.elem ->> 'tanggal_pembelian') THEN
          RAISE EXCEPTION 'Tanggal pembelian aset tidak valid.'
            USING ERRCODE = '22007';
        END IF;

        IF v_elem.elem ? 'tanggal_siap_digunakan'
           AND pg_catalog.jsonb_typeof(v_elem.elem -> 'tanggal_siap_digunakan') = 'string' THEN
          IF (v_elem.elem ->> 'tanggal_siap_digunakan') !~
             '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
            RAISE EXCEPTION 'Tanggal siap digunakan harus berformat YYYY-MM-DD.'
              USING ERRCODE = '22007';
          END IF;

          BEGIN
            PERFORM (v_elem.elem ->> 'tanggal_siap_digunakan')::date;
          EXCEPTION
            WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
              RAISE EXCEPTION 'Tanggal siap digunakan tidak valid secara kalender.'
                USING ERRCODE = '22007';
          END;

          IF pg_catalog.to_char(
               (v_elem.elem ->> 'tanggal_siap_digunakan')::date,
               'YYYY-MM-DD'
             ) <> (v_elem.elem ->> 'tanggal_siap_digunakan') THEN
            RAISE EXCEPTION 'Tanggal siap digunakan tidak valid.'
              USING ERRCODE = '22007';
          END IF;

          IF (v_elem.elem ->> 'tanggal_siap_digunakan')::date
             < (v_elem.elem ->> 'tanggal_pembelian')::date THEN
            RAISE EXCEPTION 'Tanggal siap digunakan tidak boleh mendahului tanggal pembelian.'
              USING ERRCODE = '23514';
          END IF;

          IF (v_elem.elem ->> 'tanggal_siap_digunakan')::date < v_tanggal_alokasi THEN
            RAISE EXCEPTION 'Tanggal siap digunakan komponen tidak boleh mendahului tanggal alokasi.'
              USING ERRCODE = '23514';
          END IF;
        END IF;
      END IF;

      IF pg_catalog.jsonb_typeof(v_elem.elem -> 'tanggal_siap_digunakan') = 'string' THEN
        IF (v_elem.elem ->> 'tanggal_siap_digunakan') !~
           '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
          RAISE EXCEPTION 'Tanggal siap digunakan komponen harus berformat YYYY-MM-DD.'
            USING ERRCODE = '22007';
        END IF;

        BEGIN
          v_tanggal_komponen := (v_elem.elem ->> 'tanggal_siap_digunakan')::date;
        EXCEPTION
          WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
            RAISE EXCEPTION 'Tanggal siap digunakan komponen tidak valid.'
              USING ERRCODE = '22007';
        END;

        IF pg_catalog.to_char(v_tanggal_komponen, 'YYYY-MM-DD')
             <> (v_elem.elem ->> 'tanggal_siap_digunakan')
           OR v_tanggal_komponen < v_tanggal_alokasi THEN
          RAISE EXCEPTION
            'Tanggal siap digunakan komponen tidak valid atau mendahului tanggal alokasi.'
            USING ERRCODE = '23514';
        END IF;
      END IF;
    ELSE
      IF v_elem.elem ? 'id_aset'
         AND pg_catalog.jsonb_typeof(v_elem.elem -> 'id_aset') IS DISTINCT FROM 'null' THEN
        RAISE EXCEPTION 'Alokasi non-aset tetap tidak boleh memuat id_aset.'
          USING ERRCODE = '23514';
      END IF;

      IF EXISTS (
        SELECT 1
        FROM pg_catalog.jsonb_object_keys(v_elem.elem) AS k(key)
        WHERE k.key IN (
          'nama_aset',
          'kategori_id',
          'lokasi_id',
          'kondisi_id',
          'tanggal_pembelian',
          'harga_perolehan',
          'umur_manfaat_tahun',
          'nilai_residu',
          'tanggal_siap_digunakan'
        )
      ) THEN
        RAISE EXCEPTION 'Alokasi non-aset tetap tidak boleh memuat field aset.'
          USING ERRCODE = '23514';
      END IF;

      IF NOT (v_elem.elem ? 'akun_tujuan_id')
         OR pg_catalog.jsonb_typeof(v_elem.elem -> 'akun_tujuan_id') IS DISTINCT FROM 'number' THEN
        RAISE EXCEPTION 'Alokasi non-aset tetap wajib memuat akun_tujuan_id.'
          USING ERRCODE = '22023';
      END IF;

      IF (v_elem.elem ->> 'akun_tujuan_id')::numeric <= 0
         OR (v_elem.elem ->> 'akun_tujuan_id')::numeric
           <> pg_catalog.trunc((v_elem.elem ->> 'akun_tujuan_id')::numeric)
         OR (v_elem.elem ->> 'akun_tujuan_id')::numeric > v_maks_bigint THEN
        RAISE EXCEPTION 'ID akun tujuan harus bilangan bulat bigint positif.'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_to_recordset(p_payload -> 'alokasi') AS a(
      kunci_item text
    )
    GROUP BY pg_catalog.btrim(a.kunci_item)
    HAVING pg_catalog.count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Kunci item alokasi tidak boleh duplikat.'
      USING ERRCODE = '23514';
  END IF;

  FOR v_alokasi IN
    SELECT *
    FROM pg_catalog.jsonb_to_recordset(p_payload -> 'alokasi') AS a(
      kunci_item text,
      deskripsi_item text,
      nilai_alokasi numeric,
      klasifikasi text,
      akun_tujuan_id bigint,
      id_aset bigint,
      nama_aset text,
      kategori_id bigint,
      lokasi_id bigint,
      kondisi_id bigint,
      tanggal_pembelian date,
      harga_perolehan numeric,
      umur_manfaat_tahun integer,
      nilai_residu numeric,
      tanggal_siap_digunakan date
    )
  LOOP
    v_total_alokasi :=
      pg_catalog.round(v_total_alokasi + v_alokasi.nilai_alokasi, 2);

    IF v_alokasi.nilai_alokasi > v_maks_numeric
       OR v_total_alokasi > v_maks_numeric THEN
      RAISE EXCEPTION 'Nilai alokasi atau total alokasi melampaui batas numeric(15,2).'
        USING ERRCODE = '22003';
    END IF;

    v_jumlah_alokasi := v_jumlah_alokasi + 1;

    v_alokasi_normal :=
      v_alokasi_normal
      || pg_catalog.jsonb_build_array(
        pg_catalog.jsonb_build_object(
          'kunci_item', pg_catalog.btrim(v_alokasi.kunci_item),
          'deskripsi_item', pg_catalog.btrim(v_alokasi.deskripsi_item),
          'nilai_alokasi', v_alokasi.nilai_alokasi,
          'klasifikasi', v_alokasi.klasifikasi,
          'akun_tujuan_id', v_alokasi.akun_tujuan_id,
          'id_aset', v_alokasi.id_aset,
          'nama_aset', NULLIF(pg_catalog.btrim(v_alokasi.nama_aset), ''),
          'kategori_id', v_alokasi.kategori_id,
          'lokasi_id', v_alokasi.lokasi_id,
          'kondisi_id', v_alokasi.kondisi_id,
          'tanggal_pembelian', v_alokasi.tanggal_pembelian,
          'harga_perolehan', v_alokasi.harga_perolehan,
          'umur_manfaat_tahun', v_alokasi.umur_manfaat_tahun,
          'nilai_residu', v_alokasi.nilai_residu,
          'tanggal_siap_digunakan', v_alokasi.tanggal_siap_digunakan
        )
      );
  END LOOP;

  IF v_jumlah_alokasi
     <> pg_catalog.jsonb_array_length(p_payload -> 'alokasi') THEN
    RAISE EXCEPTION 'Jumlah baris alokasi tidak konsisten.'
      USING ERRCODE = '23514';
  END IF;

  v_payload_normal := pg_catalog.jsonb_build_object(
    'operasi', 'selesaikan_alokasi',
    'id_perolehan', v_id_perolehan,
    'tanggal_alokasi',
      pg_catalog.to_char(v_tanggal_alokasi, 'YYYY-MM-DD'),
    'keterangan', v_keterangan,
    'alokasi', v_alokasi_normal
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    741029,
    pg_catalog.hashtext(p_kunci_idempotensi::text)
  );

  SELECT *
    INTO v_idempotensi
  FROM public.perolehan_idempotensi
  WHERE kunci_idempotensi = p_kunci_idempotensi
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotensi.operasi <> 'selesaikan_alokasi'
       OR v_idempotensi.payload_normal <> v_payload_normal THEN
      RAISE EXCEPTION 'Kunci idempotency digunakan untuk operasi atau payload berbeda.'
        USING ERRCODE = '23505';
    END IF;

    IF v_idempotensi.status = 'SELESAI'
       AND v_idempotensi.hasil IS NOT NULL THEN
      RETURN v_idempotensi.hasil;
    END IF;

    RAISE EXCEPTION 'Kunci idempotency memiliki proses yang belum selesai.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.perolehan_idempotensi (
    kunci_idempotensi,
    operasi,
    payload_normal,
    status
  )
  VALUES (
    p_kunci_idempotensi,
    'selesaikan_alokasi',
    v_payload_normal,
    'DIPROSES'
  );

  SELECT *
    INTO v_perolehan
  FROM public.perolehan_transaksi
  WHERE id_perolehan = v_id_perolehan
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi perolehan tidak ditemukan.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_perolehan.jenis_awal NOT IN (
    'BARANG_DITERIMA_TERTUNDA',
    'UANG_MUKA'
  ) THEN
    RAISE EXCEPTION 'Jenis awal transaksi tidak mendukung penyelesaian alokasi.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.status NOT IN (
    'MENUNGGU_IDENTIFIKASI',
    'SEBAGIAN_DIPINDAHKAN',
    'SEBAGIAN_SELESAI'
  ) THEN
    RAISE EXCEPTION 'Status transaksi tidak memungkinkan alokasi.'
      USING ERRCODE = '23514';
  END IF;

  IF v_tanggal_alokasi < v_perolehan.tanggal_transaksi THEN
    RAISE EXCEPTION 'Tanggal alokasi tidak boleh lebih awal dari tanggal transaksi awal.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.akun_penampung_id IS NULL THEN
    RAISE EXCEPTION 'Transaksi tidak memiliki snapshot akun penampung.'
      USING ERRCODE = '23514';
  END IF;

  SELECT pg_catalog.max(j.tanggal_jurnal)
    INTO v_tanggal_reklasifikasi_terakhir
  FROM public.perolehan_reklasifikasi AS r
  JOIN public.jurnal AS j
    ON j.id_jurnal = r.id_jurnal
  WHERE r.id_perolehan = v_perolehan.id_perolehan;

  IF v_tanggal_reklasifikasi_terakhir IS NOT NULL
     AND v_tanggal_alokasi < v_tanggal_reklasifikasi_terakhir THEN
    RAISE EXCEPTION 'Tanggal alokasi tidak boleh lebih awal dari jurnal lanjutan sebelumnya.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_penampung
  FROM public.akun
  WHERE id_akun = v_perolehan.akun_penampung_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_penampung.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_penampung.jenis_akun <> 'Aset'
     OR v_akun_penampung.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Akun penampung snapshot tidak tersedia atau tidak valid.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(
           pg_catalog.sum(
             CASE
               WHEN jd.posisi = 'Debit' THEN jd.jumlah
               WHEN jd.posisi = 'Kredit' THEN -jd.jumlah
               ELSE 0
             END
           ),
           0
         )
    INTO v_saldo_penampung
  FROM public.jurnal_detail AS jd
  WHERE jd.akun_id = v_akun_penampung.id_akun
    AND (
      jd.id_jurnal = v_perolehan.id_jurnal_awal
      OR EXISTS (
        SELECT 1
        FROM public.perolehan_reklasifikasi AS r
        WHERE r.id_perolehan = v_perolehan.id_perolehan
          AND r.id_jurnal = jd.id_jurnal
      )
    );

  IF v_saldo_penampung < 0 THEN
    RAISE EXCEPTION 'Saldo penampung transaksi tidak boleh negatif.'
      USING ERRCODE = '23514';
  END IF;

  IF v_saldo_penampung = 0 THEN
    RAISE EXCEPTION 'Saldo penampung transaksi sudah habis.'
      USING ERRCODE = '23514';
  END IF;

  IF v_total_alokasi > v_saldo_penampung THEN
    RAISE EXCEPTION 'Jumlah alokasi melebihi saldo penampung tersisa.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.jenis_awal = 'UANG_MUKA' THEN
    IF v_perolehan.akun_uang_muka_id IS NULL THEN
      RAISE EXCEPTION 'Snapshot akun uang muka tidak tersedia.'
        USING ERRCODE = '23514';
    END IF;

    SELECT *
      INTO v_akun_uang_muka
    FROM public.akun
    WHERE id_akun = v_perolehan.akun_uang_muka_id
    FOR SHARE;

    IF NOT FOUND
       OR v_akun_uang_muka.is_aktif IS DISTINCT FROM TRUE
       OR v_akun_uang_muka.jenis_akun <> 'Aset'
       OR v_akun_uang_muka.saldo_normal <> 'Debit'
       OR v_akun_uang_muka.id_akun = v_akun_penampung.id_akun THEN
      RAISE EXCEPTION 'Snapshot akun uang muka tidak valid.'
        USING ERRCODE = '23514';
    END IF;

    SELECT COALESCE(
             pg_catalog.sum(
               CASE
                 WHEN jd.posisi = 'Debit' THEN jd.jumlah
                 WHEN jd.posisi = 'Kredit' THEN -jd.jumlah
                 ELSE 0
               END
             ),
             0
           )
      INTO v_saldo_uang_muka
    FROM public.jurnal_detail AS jd
    WHERE jd.akun_id = v_akun_uang_muka.id_akun
      AND (
        jd.id_jurnal = v_perolehan.id_jurnal_awal
        OR EXISTS (
          SELECT 1
          FROM public.perolehan_reklasifikasi AS r
          WHERE r.id_perolehan = v_perolehan.id_perolehan
            AND r.id_jurnal = jd.id_jurnal
        )
      );

    IF v_saldo_uang_muka < 0 THEN
      RAISE EXCEPTION 'Saldo uang muka transaksi tidak boleh negatif.'
        USING ERRCODE = '23514';
    END IF;

    IF v_perolehan.status = 'MENUNGGU_PENERIMAAN'
       OR v_saldo_penampung <= 0 THEN
      RAISE EXCEPTION 'Uang muka belum dipindahkan ke akun penampung.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  v_sisa_penampung :=
    pg_catalog.round(v_saldo_penampung - v_total_alokasi, 2);

  v_nomor_jurnal :=
    'JPT-'
    || pg_catalog.to_char(v_tanggal_alokasi, 'YYYYMMDD')
    || '-'
    || p_kunci_idempotensi::text;

  INSERT INTO public.jurnal (
    nomor_jurnal,
    tanggal_jurnal,
    jenis_jurnal,
    deskripsi
  )
  VALUES (
    v_nomor_jurnal,
    v_tanggal_alokasi,
    'Perolehan Tertunda',
    COALESCE(v_keterangan, 'Alokasi perolehan tertunda')
  )
  RETURNING id_jurnal INTO v_id_jurnal;

  INSERT INTO public.perolehan_reklasifikasi (
    id_perolehan,
    id_jurnal,
    jenis_reklasifikasi,
    nilai_reklasifikasi,
    keterangan
  )
  VALUES (
    v_perolehan.id_perolehan,
    v_id_jurnal,
    'ALOKASI',
    v_total_alokasi,
    v_keterangan
  )
  RETURNING id_reklasifikasi INTO v_id_reklasifikasi;

  INSERT INTO public.jurnal_detail (
    id_jurnal,
    akun_id,
    posisi,
    jumlah,
    keterangan
  )
  VALUES (
    v_id_jurnal,
    v_akun_penampung.id_akun,
    'Kredit',
    v_total_alokasi,
    'Alokasi dari akun penampung'
  )
  RETURNING id_detail_jurnal INTO v_id_detail_kredit;

  FOR v_alokasi IN
    SELECT *
    FROM pg_catalog.jsonb_to_recordset(v_alokasi_normal) AS a(
      kunci_item text,
      deskripsi_item text,
      nilai_alokasi numeric,
      klasifikasi text,
      akun_tujuan_id bigint,
      id_aset bigint,
      nama_aset text,
      kategori_id bigint,
      lokasi_id bigint,
      kondisi_id bigint,
      tanggal_pembelian date,
      harga_perolehan numeric,
      umur_manfaat_tahun integer,
      nilai_residu numeric,
      tanggal_siap_digunakan date
    )
  LOOP
    v_id_aset := v_alokasi.id_aset;
    v_jenis_komponen := NULL;
    v_nilai_residu_komponen := NULL;
    v_umur_manfaat_bulan := NULL;
    v_tanggal_komponen := NULL;

    IF v_alokasi.klasifikasi = 'ASET_TETAP' THEN
      IF v_perolehan.jenis_transaksi = 'BIAYA_TAMBAHAN'
         AND v_id_aset IS NULL THEN
        RAISE EXCEPTION 'BIAYA_TAMBAHAN aset tetap wajib mengacu aset yang sudah ada.'
          USING ERRCODE = '23514';
      END IF;

      IF v_id_aset IS NULL THEN
        PERFORM 1
        FROM public.kategori_aset
        WHERE id_kategori = v_alokasi.kategori_id
        FOR KEY SHARE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Kategori aset tidak ditemukan.'
            USING ERRCODE = '23503';
        END IF;

        PERFORM 1
        FROM public.lokasi
        WHERE id_lokasi = v_alokasi.lokasi_id
        FOR KEY SHARE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Lokasi aset tidak ditemukan.'
            USING ERRCODE = '23503';
        END IF;

        PERFORM 1
        FROM public.kondisi_aset
        WHERE id_kondisi = v_alokasi.kondisi_id
        FOR KEY SHARE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Kondisi aset tidak ditemukan.'
            USING ERRCODE = '23503';
        END IF;

        SELECT a.*
          INTO v_akun_aset
        FROM public.pemetaan_akun_aset AS m
        JOIN public.akun AS a
          ON a.id_akun = m.akun_aset_id
        WHERE m.id_kategori = v_alokasi.kategori_id
        FOR SHARE OF m, a;

        IF NOT FOUND
           OR v_akun_aset.is_aktif IS DISTINCT FROM TRUE
           OR v_akun_aset.jenis_akun <> 'Aset'
           OR v_akun_aset.saldo_normal <> 'Debit'
           OR v_akun_aset.kode_akun <> '1201'
           OR pg_catalog.lower(pg_catalog.btrim(v_akun_aset.nama_akun)) <> 'aset tetap' THEN
          RAISE EXCEPTION 'Mapping aset kategori tidak valid.'
            USING ERRCODE = '23514';
        END IF;

        IF v_alokasi.tanggal_pembelian > v_perolehan.tanggal_transaksi THEN
          RAISE EXCEPTION
            'Tanggal pembelian aset tidak boleh melewati tanggal transaksi awal.'
            USING ERRCODE = '23514';
        END IF;

        IF v_alokasi.tanggal_pembelian > v_tanggal_alokasi THEN
          RAISE EXCEPTION
            'Tanggal pembelian aset tidak boleh melewati tanggal alokasi.'
            USING ERRCODE = '23514';
        END IF;

        INSERT INTO public.aset (
          nama_aset,
          kategori_id,
          lokasi_id,
          kondisi_id,
          tanggal_pembelian,
          harga_perolehan,
          umur_manfaat_tahun,
          nilai_residu,
          tanggal_siap_digunakan
        )
        VALUES (
          pg_catalog.btrim(v_alokasi.nama_aset),
          v_alokasi.kategori_id,
          v_alokasi.lokasi_id,
          v_alokasi.kondisi_id,
          v_alokasi.tanggal_pembelian,
          v_alokasi.nilai_alokasi,
          v_alokasi.umur_manfaat_tahun,
          v_alokasi.nilai_residu,
          v_alokasi.tanggal_siap_digunakan
        )
        RETURNING id_aset INTO v_id_aset;

        INSERT INTO public.aset_perolehan_awal (
          id_aset,
          id_perolehan
        )
        VALUES (
          v_id_aset,
          v_perolehan.id_perolehan
        );

        v_jenis_komponen := 'AWAL';
        v_nilai_residu_komponen := v_alokasi.nilai_residu;
        v_umur_manfaat_bulan := v_alokasi.umur_manfaat_tahun * 12;
        v_tanggal_komponen := v_alokasi.tanggal_siap_digunakan;
        v_akun_tujuan := v_akun_aset;
      ELSE
        SELECT *
          INTO v_aset
        FROM public.aset
        WHERE id_aset = v_id_aset
        FOR UPDATE;

        IF NOT FOUND THEN
          RAISE EXCEPTION 'Aset pada alokasi aset tetap tidak ditemukan.'
            USING ERRCODE = 'P0002';
        END IF;

        SELECT *
          INTO v_sumber_awal
        FROM public.aset_perolehan_awal
        WHERE id_aset = v_id_aset
        FOR UPDATE;

        IF FOUND THEN
          IF v_perolehan.jenis_transaksi = 'PEROLEHAN_AWAL'
             AND v_sumber_awal.id_perolehan IS DISTINCT FROM v_perolehan.id_perolehan THEN
            RAISE EXCEPTION
              'Aset sudah memiliki sumber perolehan awal dari transaksi yang berbeda.'
              USING ERRCODE = '23505';
          END IF;

          v_jenis_komponen := 'TAMBAHAN';
          v_nilai_residu_komponen := 0;
          v_tanggal_komponen := v_alokasi.tanggal_siap_digunakan;

          IF v_tanggal_komponen IS NULL THEN
            RAISE EXCEPTION
              'Komponen tambahan wajib memiliki tanggal siap digunakan untuk menetapkan sisa umur manfaat.'
              USING ERRCODE = '23514';
          END IF;

          IF v_aset.tanggal_siap_digunakan IS NULL
             OR v_aset.umur_manfaat_tahun IS NULL THEN
            RAISE EXCEPTION
              'Tanggal siap digunakan dan umur manfaat komponen awal diperlukan untuk menghitung sisa umur manfaat.'
              USING ERRCODE = '23514';
          END IF;

          IF v_tanggal_komponen < v_aset.tanggal_pembelian
             OR v_tanggal_komponen < v_perolehan.tanggal_transaksi THEN
            RAISE EXCEPTION
              'Tanggal siap digunakan komponen tidak boleh mendahului tanggal pembelian atau transaksi.'
              USING ERRCODE = '23514';
          END IF;

          v_umur_manfaat_bulan := v_aset.umur_manfaat_tahun * 12;
          v_bulan_dipakai :=
            (
              (extract(year FROM v_tanggal_komponen)::integer
                - extract(year FROM v_aset.tanggal_siap_digunakan)::integer) * 12
              + extract(month FROM v_tanggal_komponen)::integer
              - extract(month FROM v_aset.tanggal_siap_digunakan)::integer
            );

          IF extract(day FROM v_tanggal_komponen)
               < extract(day FROM v_aset.tanggal_siap_digunakan) THEN
            v_bulan_dipakai := v_bulan_dipakai - 1;
          END IF;

          v_bulan_dipakai :=
            GREATEST(0, LEAST(v_bulan_dipakai, v_umur_manfaat_bulan));
          v_umur_manfaat_bulan := v_umur_manfaat_bulan - v_bulan_dipakai;

          IF v_umur_manfaat_bulan <= 0 THEN
            RAISE EXCEPTION
              'Komponen tambahan tidak memiliki sisa umur manfaat untuk disusutkan.'
              USING ERRCODE = '23514';
          END IF;

          IF v_aset.harga_perolehan + v_alokasi.nilai_alokasi > v_maks_numeric THEN
            RAISE EXCEPTION 'Total harga perolehan aset melampaui batas numeric(15,2).'
              USING ERRCODE = '22003';
          END IF;

          UPDATE public.aset
          SET harga_perolehan = harga_perolehan + v_alokasi.nilai_alokasi
          WHERE id_aset = v_id_aset
          RETURNING * INTO v_aset;
        ELSE
          IF v_perolehan.jenis_transaksi <> 'PEROLEHAN_AWAL' THEN
            RAISE EXCEPTION
              'Biaya tambahan hanya boleh mengacu aset yang memiliki sumber perolehan awal.'
              USING ERRCODE = '23514';
          END IF;

          IF EXISTS (
            SELECT 1
            FROM public.perolehan_alokasi AS pa
            WHERE pa.id_aset = v_id_aset
          ) THEN
            RAISE EXCEPTION
              'Sumber perolehan awal aset belum dapat dibuktikan dari relasi yang tersimpan.'
              USING ERRCODE = '23514';
          END IF;

          IF v_aset.harga_perolehan IS DISTINCT FROM v_alokasi.nilai_alokasi THEN
            RAISE EXCEPTION
              'Aset yang sudah terdaftar tanpa sumber perolehan hanya dapat dikaitkan jika harga perolehan sama dengan alokasi awal.'
              USING ERRCODE = '23514';
          END IF;

          v_jenis_komponen := 'AWAL';
          v_nilai_residu_komponen := v_aset.nilai_residu;
          v_umur_manfaat_bulan :=
            CASE
              WHEN v_aset.umur_manfaat_tahun IS NULL THEN NULL
              ELSE v_aset.umur_manfaat_tahun * 12
            END;
          v_tanggal_komponen :=
            COALESCE(v_alokasi.tanggal_siap_digunakan, v_aset.tanggal_siap_digunakan);

          IF v_nilai_residu_komponen > v_alokasi.nilai_alokasi THEN
            RAISE EXCEPTION 'Nilai residu komponen awal melebihi nilai alokasi.'
              USING ERRCODE = '23514';
          END IF;

          IF v_tanggal_komponen IS NOT NULL
             AND (
               v_tanggal_komponen < v_perolehan.tanggal_transaksi
               OR v_tanggal_komponen < v_tanggal_alokasi
             ) THEN
            RAISE EXCEPTION
              'Tanggal siap digunakan komponen awal tidak boleh mendahului tanggal transaksi atau alokasi.'
              USING ERRCODE = '23514';
          END IF;

          INSERT INTO public.aset_perolehan_awal (
            id_aset,
            id_perolehan
          )
          VALUES (
            v_id_aset,
            v_perolehan.id_perolehan
          );

          IF v_aset.tanggal_siap_digunakan IS NULL
             AND v_tanggal_komponen IS NOT NULL THEN
            UPDATE public.aset
            SET tanggal_siap_digunakan = v_tanggal_komponen
            WHERE id_aset = v_id_aset;
          ELSIF v_alokasi.tanggal_siap_digunakan IS NOT NULL
                AND v_aset.tanggal_siap_digunakan
                  IS DISTINCT FROM v_alokasi.tanggal_siap_digunakan THEN
            RAISE EXCEPTION
              'Tanggal komponen awal harus sama dengan tanggal siap digunakan pada Data Aset.'
              USING ERRCODE = '23514';
          END IF;
        END IF;

        SELECT a.*
          INTO v_akun_aset
        FROM public.pemetaan_akun_aset AS m
        JOIN public.akun AS a
          ON a.id_akun = m.akun_aset_id
        WHERE m.id_kategori = v_aset.kategori_id
        FOR SHARE OF m, a;

        IF NOT FOUND
           OR v_akun_aset.is_aktif IS DISTINCT FROM TRUE
           OR v_akun_aset.jenis_akun <> 'Aset'
           OR v_akun_aset.saldo_normal <> 'Debit'
           OR v_akun_aset.kode_akun <> '1201'
           OR pg_catalog.lower(pg_catalog.btrim(v_akun_aset.nama_akun)) <> 'aset tetap' THEN
          RAISE EXCEPTION 'Aset tidak memiliki mapping aset tetap yang valid.'
            USING ERRCODE = '23514';
        END IF;

        v_akun_tujuan := v_akun_aset;
      END IF;
    ELSE
      SELECT *
        INTO v_akun_tujuan
      FROM public.akun
      WHERE id_akun = v_alokasi.akun_tujuan_id
      FOR SHARE;

      IF NOT FOUND
         OR v_akun_tujuan.is_aktif IS DISTINCT FROM TRUE THEN
        RAISE EXCEPTION 'Akun tujuan non-aset harus tersedia dan aktif.'
          USING ERRCODE = '23514';
      END IF;

      IF v_alokasi.klasifikasi IN ('PERSEDIAAN', 'PERLENGKAPAN') THEN
        IF v_akun_tujuan.jenis_akun <> 'Aset'
           OR v_akun_tujuan.saldo_normal <> 'Debit' THEN
          RAISE EXCEPTION 'Persediaan/perlengkapan harus menggunakan akun Aset bersaldo normal Debit.'
            USING ERRCODE = '23514';
        END IF;
      ELSIF v_alokasi.klasifikasi = 'BEBAN' THEN
        IF v_akun_tujuan.jenis_akun <> 'Beban'
           OR v_akun_tujuan.saldo_normal <> 'Debit' THEN
          RAISE EXCEPTION 'Beban harus menggunakan akun Beban bersaldo normal Debit.'
            USING ERRCODE = '23514';
        END IF;
      ELSE
        IF v_akun_tujuan.jenis_akun NOT IN ('Aset', 'Beban')
           OR v_akun_tujuan.saldo_normal <> 'Debit' THEN
          RAISE EXCEPTION 'AKUN_LAIN dibatasi pada akun Aset atau Beban bersaldo normal Debit.'
            USING ERRCODE = '23514';
        END IF;
      END IF;
    END IF;

    IF v_akun_tujuan.id_akun = v_perolehan.akun_penampung_id
       OR (
         v_perolehan.akun_uang_muka_id IS NOT NULL
         AND v_akun_tujuan.id_akun = v_perolehan.akun_uang_muka_id
       ) THEN
      RAISE EXCEPTION
        'Akun tujuan tidak boleh menggunakan akun penampung atau akun uang muka transaksi.'
        USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.perolehan_alokasi (
      id_perolehan,
      id_jurnal,
      id_reklasifikasi,
      jenis_transaksi,
      kunci_item,
      deskripsi_item,
      nilai_alokasi,
      klasifikasi,
      id_aset,
      jenis_komponen,
      nilai_residu_komponen,
      umur_manfaat_bulan_komponen,
      tanggal_siap_digunakan_komponen,
      akun_tujuan_id
    )
    VALUES (
      v_perolehan.id_perolehan,
      v_id_jurnal,
      v_id_reklasifikasi,
      v_perolehan.jenis_transaksi,
      v_alokasi.kunci_item,
      v_alokasi.deskripsi_item,
      v_alokasi.nilai_alokasi,
      v_alokasi.klasifikasi,
      CASE
        WHEN v_alokasi.klasifikasi = 'ASET_TETAP' THEN v_id_aset
        ELSE NULL
      END,
      v_jenis_komponen,
      v_nilai_residu_komponen,
      v_umur_manfaat_bulan,
      v_tanggal_komponen,
      v_akun_tujuan.id_akun
    )
    RETURNING id_alokasi INTO v_id_alokasi;

    INSERT INTO public.jurnal_detail (
      id_jurnal,
      akun_id,
      posisi,
      jumlah,
      keterangan
    )
    VALUES (
      v_id_jurnal,
      v_akun_tujuan.id_akun,
      'Debit',
      v_alokasi.nilai_alokasi,
      v_alokasi.deskripsi_item
    )
    RETURNING id_detail_jurnal INTO v_id_detail_debit;

    INSERT INTO public.perolehan_alokasi_jurnal_detail (
      id_alokasi,
      id_detail_jurnal,
      nilai_terkait,
      peran
    )
    VALUES (
      v_id_alokasi,
      v_id_detail_debit,
      v_alokasi.nilai_alokasi,
      'REKLASIFIKASI_DEBIT'
    );

    INSERT INTO public.perolehan_alokasi_jurnal_detail (
      id_alokasi,
      id_detail_jurnal,
      nilai_terkait,
      peran
    )
    VALUES (
      v_id_alokasi,
      v_id_detail_kredit,
      v_alokasi.nilai_alokasi,
      'REKLASIFIKASI_KREDIT'
    );
  END LOOP;

  SELECT
    pg_catalog.count(*),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Debit'),
      0
    ),
    COALESCE(
      pg_catalog.sum(jumlah) FILTER (WHERE posisi = 'Kredit'),
      0
    )
  INTO
    v_jumlah_detail,
    v_total_debit,
    v_total_kredit
  FROM public.jurnal_detail
  WHERE id_jurnal = v_id_jurnal;

  IF pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_total_kredit, 2)
     OR pg_catalog.round(v_total_debit, 2)
       <> pg_catalog.round(v_total_alokasi, 2) THEN
    RAISE EXCEPTION 'Jurnal reklasifikasi tidak seimbang.'
      USING ERRCODE = '23514';
  END IF;

  FOR v_detail IN
    SELECT jd.id_detail_jurnal, jd.posisi, jd.jumlah
    FROM public.jurnal_detail AS jd
    WHERE jd.id_jurnal = v_id_jurnal
  LOOP
    IF COALESCE(
         (
           SELECT pg_catalog.sum(l.nilai_terkait)
           FROM public.perolehan_alokasi_jurnal_detail AS l
           WHERE l.id_detail_jurnal = v_detail.id_detail_jurnal
         ),
         0
       ) > v_detail.jumlah THEN
      RAISE EXCEPTION 'Nilai bridge melebihi nilai detail jurnal.'
        USING ERRCODE = '23514';
    END IF;
  END LOOP;

  IF EXISTS (
    SELECT 1
    FROM public.perolehan_alokasi_jurnal_detail AS l
    JOIN public.jurnal_detail AS jd
      ON jd.id_detail_jurnal = l.id_detail_jurnal
    WHERE jd.id_jurnal = v_id_jurnal
      AND l.peran = 'REKLASIFIKASI_DEBIT'
      AND jd.posisi <> 'Debit'
  ) THEN
    RAISE EXCEPTION 'Bridge debit terhubung ke detail yang bukan Debit.'
      USING ERRCODE = '23514';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM public.perolehan_alokasi_jurnal_detail AS l
    JOIN public.jurnal_detail AS jd
      ON jd.id_detail_jurnal = l.id_detail_jurnal
    WHERE jd.id_jurnal = v_id_jurnal
      AND l.peran = 'REKLASIFIKASI_KREDIT'
      AND jd.posisi <> 'Kredit'
  ) THEN
    RAISE EXCEPTION 'Bridge kredit terhubung ke detail yang bukan Kredit.'
      USING ERRCODE = '23514';
  END IF;

  IF (
    SELECT COALESCE(pg_catalog.sum(l.nilai_terkait), 0)
    FROM public.perolehan_alokasi_jurnal_detail AS l
    JOIN public.jurnal_detail AS jd
      ON jd.id_detail_jurnal = l.id_detail_jurnal
    WHERE jd.id_jurnal = v_id_jurnal
      AND jd.posisi = 'Debit'
      AND l.peran = 'REKLASIFIKASI_DEBIT'
  ) <> v_total_alokasi THEN
    RAISE EXCEPTION 'Bridge debit tidak merekonsiliasi detail debit jurnal saat ini.'
      USING ERRCODE = '23514';
  END IF;

  IF (
    SELECT COALESCE(pg_catalog.sum(l.nilai_terkait), 0)
    FROM public.perolehan_alokasi_jurnal_detail AS l
    JOIN public.jurnal_detail AS jd
      ON jd.id_detail_jurnal = l.id_detail_jurnal
    WHERE jd.id_jurnal = v_id_jurnal
      AND jd.posisi = 'Kredit'
      AND l.peran = 'REKLASIFIKASI_KREDIT'
  ) <> v_total_alokasi THEN
    RAISE EXCEPTION 'Bridge kredit tidak merekonsiliasi detail kredit jurnal saat ini.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.jenis_awal = 'UANG_MUKA' THEN
    IF v_saldo_uang_muka > 0 THEN
      UPDATE public.perolehan_transaksi
      SET status = 'SEBAGIAN_DIPINDAHKAN'
      WHERE id_perolehan = v_perolehan.id_perolehan;
    ELSIF v_sisa_penampung > 0 THEN
      UPDATE public.perolehan_transaksi
      SET status = 'SEBAGIAN_SELESAI'
      WHERE id_perolehan = v_perolehan.id_perolehan;
    ELSE
      UPDATE public.perolehan_transaksi
      SET status = 'SELESAI'
      WHERE id_perolehan = v_perolehan.id_perolehan;
    END IF;
  ELSE
    UPDATE public.perolehan_transaksi
    SET status =
      CASE
        WHEN v_sisa_penampung > 0 THEN 'SEBAGIAN_SELESAI'
        ELSE 'SELESAI'
      END
    WHERE id_perolehan = v_perolehan.id_perolehan;
  END IF;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Status transaksi alokasi gagal diperbarui.'
      USING ERRCODE = '23514';
  END IF;

  v_hasil := pg_catalog.jsonb_build_object(
    'id_perolehan', v_perolehan.id_perolehan,
    'id_reklasifikasi', v_id_reklasifikasi,
    'id_jurnal', v_id_jurnal,
    'nomor_jurnal', v_nomor_jurnal,
    'jenis_reklasifikasi', 'ALOKASI',
    'total_alokasi', v_total_alokasi,
    'saldo_penampung_sebelum', v_saldo_penampung,
    'saldo_penampung_sesudah', v_sisa_penampung,
    'saldo_uang_muka_sesudah', v_saldo_uang_muka,
    'status',
      CASE
        WHEN v_perolehan.jenis_awal = 'UANG_MUKA'
          AND v_saldo_uang_muka > 0 THEN 'SEBAGIAN_DIPINDAHKAN'
        WHEN v_perolehan.jenis_awal = 'UANG_MUKA'
          AND v_sisa_penampung > 0 THEN 'SEBAGIAN_SELESAI'
        WHEN v_perolehan.jenis_awal = 'UANG_MUKA' THEN 'SELESAI'
        WHEN v_sisa_penampung > 0 THEN 'SEBAGIAN_SELESAI'
        ELSE 'SELESAI'
      END
  );

  UPDATE public.perolehan_idempotensi
  SET status = 'SELESAI',
      hasil = v_hasil,
      selesai_pada = pg_catalog.now()
  WHERE kunci_idempotensi = p_kunci_idempotensi
    AND operasi = 'selesaikan_alokasi'
    AND status = 'DIPROSES';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan idempotency gagal diselesaikan.'
      USING ERRCODE = '55000';
  END IF;

  RETURN v_hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.selesaikan_alokasi(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.selesaikan_alokasi(uuid, jsonb)
  TO service_role;

-- RPC6 menangani hanya saldo belum dialokasikan.
-- Akun lawan pembalikan ditelusuri dari kredit jurnal awal, atau dari kredit
-- jurnal repost KOREKSI terakhir jika transaksi pernah dikoreksi.
-- Payload KOREKSI memerlukan akun_sumber_baru_id dan saldo baru per bucket;
-- akun snapshot penampung/uang muka tidak diubah oleh RPC ini.
CREATE OR REPLACE FUNCTION public.batalkan_atau_koreksi_perolehan(
  p_kunci_idempotensi uuid,
  p_payload jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  v_idempotensi public.perolehan_idempotensi%ROWTYPE;
  v_perolehan public.perolehan_transaksi%ROWTYPE;
  v_akun_penampung public.akun%ROWTYPE;
  v_akun_uang_muka public.akun%ROWTYPE;
  v_akun_sumber_pembalik public.akun%ROWTYPE;
  v_akun_sumber_baru public.akun%ROWTYPE;

  v_allowed_fields text[];
  v_id_perolehan_num numeric;
  v_id_perolehan bigint;
  v_akun_sumber_baru_num numeric;
  v_akun_sumber_baru_id bigint;

  v_jenis_tindakan text;
  v_tanggal_text text;
  v_tanggal_tindakan date;
  v_tanggal_jurnal_awal date;
  v_tanggal_reklasifikasi_terakhir date;
  v_id_jurnal_sumber_pembalik bigint;
  v_id_reklasifikasi_sumber_pembalik bigint;
  v_id_akun_bucket_awal bigint;
  v_id_reklasifikasi_rujukan bigint;
  v_id_reklasifikasi_pembalik bigint;
  v_id_reklasifikasi_posting bigint;
  v_nilai_event_sumber_pembalik numeric;

  v_keterangan text;
  v_nilai_penampung_baru numeric;
  v_nilai_uang_muka_baru numeric;
  v_total_repost numeric;
  v_saldo_penampung numeric := 0;
  v_saldo_uang_muka numeric := 0;
  v_total_saldo_tersisa numeric := 0;
  v_total_alokasi numeric := 0;
  v_total_debit numeric := 0;
  v_total_kredit numeric := 0;
  v_jumlah_detail bigint := 0;
  v_jumlah_detail_sumber bigint := 0;
  v_jumlah_debit_sumber bigint := 0;
  v_jumlah_kredit_sumber bigint := 0;
  v_jumlah_debit_bucket_sumber bigint := 0;
  v_jumlah_debit_nonbucket_sumber bigint := 0;
  v_jumlah_kredit_bucket_sumber bigint := 0;
  v_jumlah_kredit_nonbucket_sumber bigint := 0;
  v_id_akun_sumber_pembalik bigint;
  v_total_debit_sumber numeric := 0;
  v_total_kredit_sumber numeric := 0;
  v_status_baru text;

  v_id_jurnal_pembalik bigint;
  v_id_jurnal_posting bigint;
  v_nomor_jurnal text;
  v_payload_normal jsonb;
  v_hasil jsonb;

  v_maks_numeric constant numeric := 9999999999999.99;
  v_maks_bigint constant numeric := 9223372036854775807::numeric;
BEGIN
  IF p_kunci_idempotensi IS NULL THEN
    RAISE EXCEPTION 'Kunci idempotency wajib diisi.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload IS NULL
     OR pg_catalog.jsonb_typeof(p_payload) IS DISTINCT FROM 'object' THEN
    RAISE EXCEPTION 'Payload harus berupa objek JSON.'
      USING ERRCODE = '22023';
  END IF;

  IF NOT (
    p_payload ?& ARRAY[
      'id_perolehan',
      'jenis_tindakan',
      'tanggal_tindakan'
    ]::text[]
  ) THEN
    RAISE EXCEPTION 'Payload belum memuat field wajib.'
      USING ERRCODE = '22023';
  END IF;

  IF pg_catalog.jsonb_typeof(p_payload -> 'id_perolehan') IS DISTINCT FROM 'number'
     OR pg_catalog.jsonb_typeof(p_payload -> 'jenis_tindakan') IS DISTINCT FROM 'string'
     OR pg_catalog.jsonb_typeof(p_payload -> 'tanggal_tindakan') IS DISTINCT FROM 'string' THEN
    RAISE EXCEPTION 'Tipe field utama tidak valid.'
      USING ERRCODE = '22023';
  END IF;

  v_jenis_tindakan := p_payload ->> 'jenis_tindakan';

  IF v_jenis_tindakan NOT IN ('PEMBATALAN', 'KOREKSI') THEN
    RAISE EXCEPTION 'jenis_tindakan harus PEMBATALAN atau KOREKSI.'
      USING ERRCODE = '22023';
  END IF;

  IF p_payload ? 'keterangan'
     AND pg_catalog.jsonb_typeof(p_payload -> 'keterangan') NOT IN ('string', 'null') THEN
    RAISE EXCEPTION 'Keterangan harus berupa teks atau null.'
      USING ERRCODE = '22023';
  END IF;

  v_keterangan := NULLIF(
    pg_catalog.btrim(p_payload ->> 'keterangan'),
    ''
  );

  IF (p_payload ->> 'id_perolehan')::numeric < 1
     OR (p_payload ->> 'id_perolehan')::numeric > v_maks_bigint
     OR (p_payload ->> 'id_perolehan')::numeric
       <> pg_catalog.trunc((p_payload ->> 'id_perolehan')::numeric) THEN
    RAISE EXCEPTION 'ID transaksi harus bilangan bulat bigint positif.'
      USING ERRCODE = '22023';
  END IF;

  v_id_perolehan_num := (p_payload ->> 'id_perolehan')::numeric;
  v_id_perolehan := v_id_perolehan_num::bigint;

  v_tanggal_text := p_payload ->> 'tanggal_tindakan';
  IF v_tanggal_text !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' THEN
    RAISE EXCEPTION 'Tanggal tindakan harus berformat YYYY-MM-DD.'
      USING ERRCODE = '22007';
  END IF;

  BEGIN
    v_tanggal_tindakan := v_tanggal_text::date;
  EXCEPTION
    WHEN SQLSTATE '22007' OR SQLSTATE '22008' THEN
      RAISE EXCEPTION 'Tanggal tindakan tidak valid secara kalender.'
        USING ERRCODE = '22007';
  END;

  IF pg_catalog.to_char(v_tanggal_tindakan, 'YYYY-MM-DD') <> v_tanggal_text THEN
    RAISE EXCEPTION 'Tanggal tindakan tidak valid.'
      USING ERRCODE = '22007';
  END IF;

  IF v_jenis_tindakan = 'PEMBATALAN' THEN
    v_allowed_fields := ARRAY[
      'id_perolehan',
      'jenis_tindakan',
      'tanggal_tindakan',
      'keterangan'
    ]::text[];

    IF p_payload ? 'akun_sumber_baru_id'
       OR p_payload ? 'nilai_penampung_baru'
       OR p_payload ? 'nilai_uang_muka_baru' THEN
      RAISE EXCEPTION 'Payload PEMBATALAN tidak boleh memuat field KOREKSI.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    v_allowed_fields := ARRAY[
      'id_perolehan',
      'jenis_tindakan',
      'tanggal_tindakan',
      'akun_sumber_baru_id',
      'nilai_penampung_baru',
      'nilai_uang_muka_baru',
      'keterangan'
    ]::text[];

    IF NOT (
      p_payload ?& ARRAY[
        'akun_sumber_baru_id',
        'nilai_penampung_baru'
      ]::text[]
    ) THEN
      RAISE EXCEPTION 'Payload KOREKSI belum memuat akun dan nilai penampung baru.'
        USING ERRCODE = '22023';
    END IF;

    IF pg_catalog.jsonb_typeof(p_payload -> 'akun_sumber_baru_id') IS DISTINCT FROM 'number'
       OR pg_catalog.jsonb_typeof(p_payload -> 'nilai_penampung_baru') IS DISTINCT FROM 'number' THEN
      RAISE EXCEPTION 'Tipe akun atau nilai baru tidak valid.'
        USING ERRCODE = '22023';
    END IF;

    v_akun_sumber_baru_num := (p_payload ->> 'akun_sumber_baru_id')::numeric;
    IF v_akun_sumber_baru_num < 1
       OR v_akun_sumber_baru_num > v_maks_bigint
       OR v_akun_sumber_baru_num <> pg_catalog.trunc(v_akun_sumber_baru_num) THEN
      RAISE EXCEPTION 'akun_sumber_baru_id harus bilangan bulat bigint positif.'
        USING ERRCODE = '22023';
    END IF;
    v_akun_sumber_baru_id := v_akun_sumber_baru_num::bigint;

    v_nilai_penampung_baru := (p_payload ->> 'nilai_penampung_baru')::numeric;
    IF v_nilai_penampung_baru < 0
       OR v_nilai_penampung_baru > v_maks_numeric
       OR v_nilai_penampung_baru
         <> pg_catalog.round(v_nilai_penampung_baru, 2) THEN
      RAISE EXCEPTION 'nilai_penampung_baru harus nonnegatif, dua desimal, dan dalam batas numeric(15,2).'
        USING ERRCODE = '22023';
    END IF;

    IF p_payload ? 'nilai_uang_muka_baru'
       AND pg_catalog.jsonb_typeof(p_payload -> 'nilai_uang_muka_baru') NOT IN ('number', 'null') THEN
      RAISE EXCEPTION 'nilai_uang_muka_baru harus berupa angka atau null.'
        USING ERRCODE = '22023';
    END IF;

    IF p_payload ? 'nilai_uang_muka_baru'
       AND pg_catalog.jsonb_typeof(p_payload -> 'nilai_uang_muka_baru') = 'number' THEN
      v_nilai_uang_muka_baru := (p_payload ->> 'nilai_uang_muka_baru')::numeric;

      IF v_nilai_uang_muka_baru < 0
         OR v_nilai_uang_muka_baru > v_maks_numeric
         OR v_nilai_uang_muka_baru
           <> pg_catalog.round(v_nilai_uang_muka_baru, 2) THEN
        RAISE EXCEPTION 'nilai_uang_muka_baru harus nonnegatif, dua desimal, dan dalam batas numeric(15,2).'
          USING ERRCODE = '22023';
      END IF;
    END IF;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM pg_catalog.jsonb_object_keys(p_payload) AS k(key)
    WHERE k.key <> ALL (v_allowed_fields)
  ) THEN
    RAISE EXCEPTION 'Payload memuat field yang tidak dikenal.'
      USING ERRCODE = '22023';
  END IF;

  v_payload_normal := pg_catalog.jsonb_build_object(
    'operasi', 'batalkan_atau_koreksi_perolehan',
    'id_perolehan', v_id_perolehan,
    'jenis_tindakan', v_jenis_tindakan,
    'tanggal_tindakan',
      pg_catalog.to_char(v_tanggal_tindakan, 'YYYY-MM-DD'),
    'akun_sumber_baru_id', v_akun_sumber_baru_id,
    'nilai_penampung_baru', v_nilai_penampung_baru,
    'nilai_uang_muka_baru', v_nilai_uang_muka_baru,
    'keterangan', v_keterangan
  );

  PERFORM pg_catalog.pg_advisory_xact_lock(
    741029,
    pg_catalog.hashtext(p_kunci_idempotensi::text)
  );

  SELECT *
    INTO v_idempotensi
  FROM public.perolehan_idempotensi
  WHERE kunci_idempotensi = p_kunci_idempotensi
  FOR UPDATE;

  IF FOUND THEN
    IF v_idempotensi.operasi <> 'batalkan_atau_koreksi_perolehan'
       OR v_idempotensi.payload_normal <> v_payload_normal THEN
      RAISE EXCEPTION 'Kunci idempotency sudah digunakan untuk operasi atau payload berbeda.'
        USING ERRCODE = '23505';
    END IF;

    IF v_idempotensi.status = 'SELESAI'
       AND v_idempotensi.hasil IS NOT NULL THEN
      RETURN v_idempotensi.hasil;
    END IF;

    RAISE EXCEPTION 'Kunci idempotency memiliki proses yang belum selesai; coba ulangi.'
      USING ERRCODE = '55000';
  END IF;

  INSERT INTO public.perolehan_idempotensi (
    kunci_idempotensi,
    operasi,
    payload_normal,
    status
  )
  VALUES (
    p_kunci_idempotensi,
    'batalkan_atau_koreksi_perolehan',
    v_payload_normal,
    'DIPROSES'
  );

  SELECT *
    INTO v_perolehan
  FROM public.perolehan_transaksi
  WHERE id_perolehan = v_id_perolehan
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Transaksi perolehan tidak ditemukan.'
      USING ERRCODE = 'P0002';
  END IF;

  IF v_perolehan.jenis_awal = 'LANGSUNG' THEN
    RAISE EXCEPTION
      'RPC6 tidak menangani transaksi langsung karena nilainya sudah dialokasikan ke aset.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.jenis_awal NOT IN (
       'BARANG_DITERIMA_TERTUNDA',
       'UANG_MUKA'
     ) THEN
    RAISE EXCEPTION 'Jenis awal transaksi tidak didukung RPC6.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.status IN ('DIBATALKAN', 'SEBAGIAN_DIBATALKAN') THEN
    RAISE EXCEPTION 'Transaksi sudah dibatalkan atau ditutup setelah pembatalan sebagian.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.akun_penampung_id IS NULL THEN
    RAISE EXCEPTION 'Snapshot akun penampung tidak tersedia.'
      USING ERRCODE = '23514';
  END IF;

  SELECT *
    INTO v_akun_penampung
  FROM public.akun
  WHERE id_akun = v_perolehan.akun_penampung_id
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_penampung.is_aktif IS DISTINCT FROM TRUE
     OR v_akun_penampung.jenis_akun <> 'Aset'
     OR v_akun_penampung.saldo_normal <> 'Debit' THEN
    RAISE EXCEPTION 'Snapshot akun penampung tidak aktif atau tidak valid.'
      USING ERRCODE = '23514';
  END IF;

  IF v_perolehan.jenis_awal = 'UANG_MUKA' THEN
    IF v_perolehan.akun_uang_muka_id IS NULL THEN
      RAISE EXCEPTION 'Snapshot akun uang muka tidak tersedia.'
        USING ERRCODE = '23514';
    END IF;

    SELECT *
      INTO v_akun_uang_muka
    FROM public.akun
    WHERE id_akun = v_perolehan.akun_uang_muka_id
    FOR SHARE;

    IF NOT FOUND
       OR v_akun_uang_muka.is_aktif IS DISTINCT FROM TRUE
       OR v_akun_uang_muka.jenis_akun <> 'Aset'
       OR v_akun_uang_muka.saldo_normal <> 'Debit'
       OR v_akun_uang_muka.id_akun = v_akun_penampung.id_akun THEN
      RAISE EXCEPTION 'Snapshot akun uang muka tidak aktif atau tidak valid.'
        USING ERRCODE = '23514';
    END IF;

    IF v_jenis_tindakan = 'KOREKSI'
       AND (
         NOT (p_payload ? 'nilai_uang_muka_baru')
         OR pg_catalog.jsonb_typeof(p_payload -> 'nilai_uang_muka_baru')
           IS DISTINCT FROM 'number'
       ) THEN
      RAISE EXCEPTION 'KOREKSI UANG_MUKA harus memuat nilai_uang_muka_baru.'
        USING ERRCODE = '22023';
    END IF;
  ELSE
    IF v_perolehan.akun_uang_muka_id IS NOT NULL THEN
      RAISE EXCEPTION
        'Transaksi BARANG_DITERIMA_TERTUNDA tidak boleh memiliki snapshot akun uang muka.'
        USING ERRCODE = '23514';
    END IF;

    IF p_payload ? 'nilai_uang_muka_baru'
       AND pg_catalog.jsonb_typeof(p_payload -> 'nilai_uang_muka_baru')
         IS DISTINCT FROM 'null' THEN
      RAISE EXCEPTION
        'KOREKSI BARANG_DITERIMA_TERTUNDA tidak boleh memuat nilai_uang_muka_baru.'
        USING ERRCODE = '22023';
    END IF;
    v_nilai_uang_muka_baru := 0;
  END IF;

  SELECT
    r.id_reklasifikasi,
    r.id_jurnal,
    r.nilai_reklasifikasi
  INTO
    v_id_reklasifikasi_sumber_pembalik,
    v_id_jurnal_sumber_pembalik,
    v_nilai_event_sumber_pembalik
  FROM public.perolehan_reklasifikasi AS r
  WHERE r.id_perolehan = v_perolehan.id_perolehan
    AND r.jenis_reklasifikasi = 'KOREKSI'
  ORDER BY r.id_reklasifikasi DESC
  LIMIT 1;

  IF FOUND THEN
    -- RPC6 membuat event KOREKSI pembalik lebih dahulu dan event repost
    -- sesudahnya. Event KOREKSI terakhir harus memiliki debit bucket dan
    -- tepat satu kredit akun sumber.
    SELECT
      COUNT(*),
      COUNT(*) FILTER (WHERE jd.posisi = 'Debit'),
      COUNT(*) FILTER (WHERE jd.posisi = 'Kredit'),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Debit'
          AND (
            jd.akun_id = v_akun_penampung.id_akun
            OR (
              v_perolehan.akun_uang_muka_id IS NOT NULL
              AND jd.akun_id = v_perolehan.akun_uang_muka_id
            )
          )
      ),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Debit'
          AND jd.akun_id <> v_akun_penampung.id_akun
          AND (
            v_perolehan.akun_uang_muka_id IS NULL
            OR jd.akun_id <> v_perolehan.akun_uang_muka_id
          )
      ),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Kredit'
          AND (
            jd.akun_id = v_akun_penampung.id_akun
            OR (
              v_perolehan.akun_uang_muka_id IS NOT NULL
              AND jd.akun_id = v_perolehan.akun_uang_muka_id
            )
          )
      ),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Kredit'
          AND jd.akun_id <> v_akun_penampung.id_akun
          AND (
            v_perolehan.akun_uang_muka_id IS NULL
            OR jd.akun_id <> v_perolehan.akun_uang_muka_id
          )
      ),
      MAX(jd.akun_id) FILTER (
        WHERE jd.posisi = 'Kredit'
          AND jd.akun_id <> v_akun_penampung.id_akun
          AND (
            v_perolehan.akun_uang_muka_id IS NULL
            OR jd.akun_id <> v_perolehan.akun_uang_muka_id
          )
      ),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Debit'), 0),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Kredit'), 0)
    INTO
      v_jumlah_detail_sumber,
      v_jumlah_debit_sumber,
      v_jumlah_kredit_sumber,
      v_jumlah_debit_bucket_sumber,
      v_jumlah_debit_nonbucket_sumber,
      v_jumlah_kredit_bucket_sumber,
      v_jumlah_kredit_nonbucket_sumber,
      v_id_akun_sumber_pembalik,
      v_total_debit_sumber,
      v_total_kredit_sumber
    FROM public.jurnal_detail AS jd
    WHERE jd.id_jurnal = v_id_jurnal_sumber_pembalik;

    IF v_jumlah_detail_sumber < 2
       OR v_jumlah_debit_sumber < 1
       OR v_jumlah_kredit_sumber <> 1
       OR v_jumlah_debit_bucket_sumber <> v_jumlah_debit_sumber
       OR v_jumlah_debit_nonbucket_sumber <> 0
       OR v_jumlah_kredit_bucket_sumber <> 0
       OR v_jumlah_kredit_nonbucket_sumber <> 1
       OR v_total_debit_sumber <> v_total_kredit_sumber
       OR v_total_kredit_sumber <> v_nilai_event_sumber_pembalik
       OR v_id_akun_sumber_pembalik IS NULL THEN
      RAISE EXCEPTION
        'Akun sumber pembalik tidak dapat ditentukan unik dari jurnal repost KOREKSI terakhir.'
        USING ERRCODE = '23514';
    END IF;
  ELSE
    v_id_jurnal_sumber_pembalik := v_perolehan.id_jurnal_awal;
    v_id_akun_bucket_awal := CASE
      WHEN v_perolehan.jenis_awal = 'UANG_MUKA'
        THEN v_akun_uang_muka.id_akun
      ELSE v_akun_penampung.id_akun
    END;

    SELECT
      COUNT(*),
      COUNT(*) FILTER (WHERE jd.posisi = 'Debit'),
      COUNT(*) FILTER (WHERE jd.posisi = 'Kredit'),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Debit'
          AND jd.akun_id = v_id_akun_bucket_awal
      ),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Debit'
          AND jd.akun_id <> v_id_akun_bucket_awal
      ),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Kredit'
          AND (
            jd.akun_id = v_akun_penampung.id_akun
            OR (
              v_perolehan.akun_uang_muka_id IS NOT NULL
              AND jd.akun_id = v_perolehan.akun_uang_muka_id
            )
          )
      ),
      COUNT(*) FILTER (
        WHERE jd.posisi = 'Kredit'
          AND jd.akun_id <> v_akun_penampung.id_akun
          AND (
            v_perolehan.akun_uang_muka_id IS NULL
            OR jd.akun_id <> v_perolehan.akun_uang_muka_id
          )
      ),
      MAX(jd.akun_id) FILTER (
        WHERE jd.posisi = 'Kredit'
          AND jd.akun_id <> v_akun_penampung.id_akun
          AND (
            v_perolehan.akun_uang_muka_id IS NULL
            OR jd.akun_id <> v_perolehan.akun_uang_muka_id
          )
      ),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Debit'), 0),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Kredit'), 0)
    INTO
      v_jumlah_detail_sumber,
      v_jumlah_debit_sumber,
      v_jumlah_kredit_sumber,
      v_jumlah_debit_bucket_sumber,
      v_jumlah_debit_nonbucket_sumber,
      v_jumlah_kredit_bucket_sumber,
      v_jumlah_kredit_nonbucket_sumber,
      v_id_akun_sumber_pembalik,
      v_total_debit_sumber,
      v_total_kredit_sumber
    FROM public.jurnal_detail AS jd
    WHERE jd.id_jurnal = v_id_jurnal_sumber_pembalik;

    IF v_jumlah_detail_sumber <> 2
       OR v_jumlah_debit_sumber <> 1
       OR v_jumlah_kredit_sumber <> 1
       OR v_jumlah_debit_bucket_sumber <> 1
       OR v_jumlah_debit_nonbucket_sumber <> 0
       OR v_jumlah_kredit_bucket_sumber <> 0
       OR v_jumlah_kredit_nonbucket_sumber <> 1
       OR v_total_debit_sumber <> v_total_kredit_sumber
       OR v_total_kredit_sumber <> v_perolehan.nilai_awal
       OR v_id_akun_sumber_pembalik IS NULL THEN
      RAISE EXCEPTION
        'Akun sumber pembalik tidak dapat ditentukan unik dari jurnal awal.'
        USING ERRCODE = '23514';
    END IF;
  END IF;

  SELECT *
    INTO v_akun_sumber_pembalik
  FROM public.akun
  WHERE id_akun = v_id_akun_sumber_pembalik
  FOR SHARE;

  IF NOT FOUND
     OR v_akun_sumber_pembalik.is_aktif IS DISTINCT FROM TRUE
     OR NOT (
       (
         v_akun_sumber_pembalik.kode_akun = '1101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber_pembalik.nama_akun)) = 'kas'
         AND v_akun_sumber_pembalik.jenis_akun = 'Aset'
         AND v_akun_sumber_pembalik.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber_pembalik.kode_akun = '1102'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber_pembalik.nama_akun)) = 'bank'
         AND v_akun_sumber_pembalik.jenis_akun = 'Aset'
         AND v_akun_sumber_pembalik.saldo_normal = 'Debit'
       )
       OR
       (
         v_akun_sumber_pembalik.kode_akun = '2101'
         AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber_pembalik.nama_akun)) = 'utang usaha'
         AND v_akun_sumber_pembalik.jenis_akun = 'Liabilitas'
         AND v_akun_sumber_pembalik.saldo_normal = 'Kredit'
       )
     ) THEN
    RAISE EXCEPTION
      'Akun sumber pembalik historis tidak lagi dapat divalidasi sebagai akun sumber transaksi.'
      USING ERRCODE = '23514';
  END IF;

  IF v_jenis_tindakan = 'KOREKSI' THEN
    IF v_akun_sumber_baru_id = v_akun_penampung.id_akun
       OR (
         v_perolehan.akun_uang_muka_id IS NOT NULL
         AND v_akun_sumber_baru_id = v_perolehan.akun_uang_muka_id
       ) THEN
      RAISE EXCEPTION 'Akun sumber baru tidak boleh sama dengan akun penampung atau uang muka.'
        USING ERRCODE = '23514';
    END IF;

    SELECT *
      INTO v_akun_sumber_baru
    FROM public.akun
    WHERE id_akun = v_akun_sumber_baru_id
    FOR SHARE;

    IF NOT FOUND
       OR v_akun_sumber_baru.is_aktif IS DISTINCT FROM TRUE
       OR NOT (
         (
           v_akun_sumber_baru.kode_akun = '1101'
           AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber_baru.nama_akun)) = 'kas'
           AND v_akun_sumber_baru.jenis_akun = 'Aset'
           AND v_akun_sumber_baru.saldo_normal = 'Debit'
         )
         OR
         (
           v_akun_sumber_baru.kode_akun = '1102'
           AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber_baru.nama_akun)) = 'bank'
           AND v_akun_sumber_baru.jenis_akun = 'Aset'
           AND v_akun_sumber_baru.saldo_normal = 'Debit'
         )
         OR
         (
           v_akun_sumber_baru.kode_akun = '2101'
           AND pg_catalog.lower(pg_catalog.btrim(v_akun_sumber_baru.nama_akun)) = 'utang usaha'
           AND v_akun_sumber_baru.jenis_akun = 'Liabilitas'
           AND v_akun_sumber_baru.saldo_normal = 'Kredit'
         )
       ) THEN
      RAISE EXCEPTION 'Akun sumber baru harus akun sumber seed yang aktif dan valid.'
        USING ERRCODE = '23514';
    END IF;

    v_total_repost := v_nilai_penampung_baru + v_nilai_uang_muka_baru;
    IF v_total_repost <= 0 OR v_total_repost > v_maks_numeric THEN
      RAISE EXCEPTION 'Total saldo baru KOREKSI harus positif dan dalam batas numeric(15,2).'
        USING ERRCODE = '22023';
    END IF;
  END IF;

  SELECT j.tanggal_jurnal
    INTO v_tanggal_jurnal_awal
  FROM public.jurnal AS j
  WHERE j.id_jurnal = v_perolehan.id_jurnal_awal;

  SELECT r.id_reklasifikasi, j.tanggal_jurnal
    INTO v_id_reklasifikasi_rujukan, v_tanggal_reklasifikasi_terakhir
  FROM public.perolehan_reklasifikasi AS r
  JOIN public.jurnal AS j
    ON j.id_jurnal = r.id_jurnal
  WHERE r.id_perolehan = v_perolehan.id_perolehan
  ORDER BY j.tanggal_jurnal DESC, r.id_reklasifikasi DESC
  LIMIT 1;

  IF v_tanggal_tindakan < v_perolehan.tanggal_transaksi
     OR v_tanggal_tindakan < v_tanggal_jurnal_awal
     OR (
       v_tanggal_reklasifikasi_terakhir IS NOT NULL
       AND v_tanggal_tindakan < v_tanggal_reklasifikasi_terakhir
     ) THEN
    RAISE EXCEPTION
      'Tanggal tindakan tidak boleh lebih awal dari transaksi atau jurnal terkait sebelumnya.'
      USING ERRCODE = '23514';
  END IF;

  SELECT COALESCE(pg_catalog.sum(a.nilai_alokasi), 0)
    INTO v_total_alokasi
  FROM public.perolehan_alokasi AS a
  WHERE a.id_perolehan = v_perolehan.id_perolehan;

  SELECT COALESCE(
           pg_catalog.sum(
             CASE
               WHEN jd.posisi = 'Debit' THEN jd.jumlah
               WHEN jd.posisi = 'Kredit' THEN -jd.jumlah
               ELSE 0
             END
           ),
           0
         )
    INTO v_saldo_penampung
  FROM public.jurnal_detail AS jd
  WHERE jd.akun_id = v_akun_penampung.id_akun
    AND (
      jd.id_jurnal = v_perolehan.id_jurnal_awal
      OR EXISTS (
        SELECT 1
        FROM public.perolehan_reklasifikasi AS r
        WHERE r.id_perolehan = v_perolehan.id_perolehan
          AND r.id_jurnal = jd.id_jurnal
      )
    );

  IF v_perolehan.jenis_awal = 'UANG_MUKA' THEN
    SELECT COALESCE(
             pg_catalog.sum(
               CASE
                 WHEN jd.posisi = 'Debit' THEN jd.jumlah
                 WHEN jd.posisi = 'Kredit' THEN -jd.jumlah
                 ELSE 0
               END
             ),
             0
           )
      INTO v_saldo_uang_muka
    FROM public.jurnal_detail AS jd
    WHERE jd.akun_id = v_akun_uang_muka.id_akun
      AND (
        jd.id_jurnal = v_perolehan.id_jurnal_awal
        OR EXISTS (
          SELECT 1
          FROM public.perolehan_reklasifikasi AS r
          WHERE r.id_perolehan = v_perolehan.id_perolehan
            AND r.id_jurnal = jd.id_jurnal
        )
      );
  END IF;

  IF v_saldo_penampung < 0 OR v_saldo_uang_muka < 0 THEN
    RAISE EXCEPTION 'Saldo bucket transaksi tidak boleh negatif.'
      USING ERRCODE = '23514';
  END IF;

  v_total_saldo_tersisa := v_saldo_penampung + v_saldo_uang_muka;
  IF v_total_saldo_tersisa <= 0
     OR v_total_saldo_tersisa > v_maks_numeric THEN
    RAISE EXCEPTION 'Tidak ada saldo belum dialokasikan yang dapat diproses.'
      USING ERRCODE = '23514';
  END IF;

  -- The ledger balances above are the unallocated residual; allocations
  -- remain untouched and are never included in the reversal journal.
  IF v_jenis_tindakan = 'PEMBATALAN' THEN
    v_nomor_jurnal :=
      'JPT-'
      || pg_catalog.to_char(v_tanggal_tindakan, 'YYYYMMDD')
      || '-'
      || p_kunci_idempotensi::text
      || '-BATAL';

    INSERT INTO public.jurnal (
      nomor_jurnal,
      tanggal_jurnal,
      jenis_jurnal,
      deskripsi
    )
    VALUES (
      v_nomor_jurnal,
      v_tanggal_tindakan,
      'Perolehan Tertunda',
      COALESCE(v_keterangan, 'Pembatalan saldo perolehan belum dialokasikan')
    )
    RETURNING id_jurnal INTO v_id_jurnal_pembalik;

    INSERT INTO public.jurnal_detail (
      id_jurnal,
      akun_id,
      posisi,
      jumlah,
      keterangan
    )
    VALUES (
      v_id_jurnal_pembalik,
      v_akun_sumber_pembalik.id_akun,
      'Debit',
      v_total_saldo_tersisa,
      'Pembalikan sumber saldo perolehan belum dialokasikan'
    );

    IF v_saldo_penampung > 0 THEN
      INSERT INTO public.jurnal_detail (
        id_jurnal,
        akun_id,
        posisi,
        jumlah,
        keterangan
      )
      VALUES (
        v_id_jurnal_pembalik,
        v_akun_penampung.id_akun,
        'Kredit',
        v_saldo_penampung,
        'Pembalikan saldo penampung belum dialokasikan'
      );
    END IF;

    IF v_saldo_uang_muka > 0 THEN
      INSERT INTO public.jurnal_detail (
        id_jurnal,
        akun_id,
        posisi,
        jumlah,
        keterangan
      )
      VALUES (
        v_id_jurnal_pembalik,
        v_akun_uang_muka.id_akun,
        'Kredit',
        v_saldo_uang_muka,
        'Pembalikan saldo uang muka belum dialokasikan'
      );
    END IF;

    SELECT
      COUNT(*),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Debit'), 0),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Kredit'), 0)
    INTO v_jumlah_detail, v_total_debit, v_total_kredit
    FROM public.jurnal_detail AS jd
    WHERE jd.id_jurnal = v_id_jurnal_pembalik;

    IF v_jumlah_detail < 2
       OR v_total_debit <> v_total_kredit
       OR v_total_debit <> v_total_saldo_tersisa THEN
      RAISE EXCEPTION 'Jurnal pembatalan tidak seimbang.'
        USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.perolehan_reklasifikasi (
      id_perolehan,
      id_jurnal,
      jenis_reklasifikasi,
      nilai_reklasifikasi,
      id_reklasifikasi_rujukan,
      keterangan
    )
    VALUES (
      v_perolehan.id_perolehan,
      v_id_jurnal_pembalik,
      'PEMBATALAN',
      v_total_saldo_tersisa,
      v_id_reklasifikasi_rujukan,
      v_keterangan
    )
    RETURNING id_reklasifikasi INTO v_id_reklasifikasi_pembalik;

    v_status_baru := CASE
      WHEN v_total_alokasi > 0 THEN 'SEBAGIAN_DIBATALKAN'
      ELSE 'DIBATALKAN'
    END;

    UPDATE public.perolehan_transaksi
    SET status = v_status_baru
    WHERE id_perolehan = v_perolehan.id_perolehan
      AND status <> 'DIBATALKAN';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Status transaksi gagal diperbarui setelah pembatalan.'
        USING ERRCODE = '23514';
    END IF;

    v_hasil := pg_catalog.jsonb_build_object(
      'id_perolehan', v_perolehan.id_perolehan,
      'jenis_tindakan', 'PEMBATALAN',
      'id_jurnal_pembalik', v_id_jurnal_pembalik,
      'id_reklasifikasi', v_id_reklasifikasi_pembalik,
      'nilai_dibatalkan', v_total_saldo_tersisa,
      'nilai_alokasi_dipertahankan', v_total_alokasi,
      'id_jurnal_sumber_pembalik', v_id_jurnal_sumber_pembalik,
      'id_reklasifikasi_sumber_pembalik', v_id_reklasifikasi_sumber_pembalik,
      'akun_sumber_pembalik_id', v_akun_sumber_pembalik.id_akun,
      'status', v_status_baru
    );
  ELSE
    v_nomor_jurnal :=
      'JPT-'
      || pg_catalog.to_char(v_tanggal_tindakan, 'YYYYMMDD')
      || '-'
      || p_kunci_idempotensi::text
      || '-KOR-REV';

    INSERT INTO public.jurnal (
      nomor_jurnal,
      tanggal_jurnal,
      jenis_jurnal,
      deskripsi
    )
    VALUES (
      v_nomor_jurnal,
      v_tanggal_tindakan,
      'Perolehan Tertunda',
      COALESCE(v_keterangan, 'Pembalikan saldo sebelum koreksi perolehan')
    )
    RETURNING id_jurnal INTO v_id_jurnal_pembalik;

    INSERT INTO public.jurnal_detail (
      id_jurnal,
      akun_id,
      posisi,
      jumlah,
      keterangan
    )
    VALUES (
      v_id_jurnal_pembalik,
      v_akun_sumber_pembalik.id_akun,
      'Debit',
      v_total_saldo_tersisa,
      'Pembalikan saldo perolehan sebelum repost'
    );

    IF v_saldo_penampung > 0 THEN
      INSERT INTO public.jurnal_detail (
        id_jurnal,
        akun_id,
        posisi,
        jumlah,
        keterangan
      )
      VALUES (
        v_id_jurnal_pembalik,
        v_akun_penampung.id_akun,
        'Kredit',
        v_saldo_penampung,
        'Pembalikan saldo penampung sebelum repost'
      );
    END IF;

    IF v_saldo_uang_muka > 0 THEN
      INSERT INTO public.jurnal_detail (
        id_jurnal,
        akun_id,
        posisi,
        jumlah,
        keterangan
      )
      VALUES (
        v_id_jurnal_pembalik,
        v_akun_uang_muka.id_akun,
        'Kredit',
        v_saldo_uang_muka,
        'Pembalikan saldo uang muka sebelum repost'
      );
    END IF;

    SELECT
      COUNT(*),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Debit'), 0),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Kredit'), 0)
    INTO v_jumlah_detail, v_total_debit, v_total_kredit
    FROM public.jurnal_detail AS jd
    WHERE jd.id_jurnal = v_id_jurnal_pembalik;

    IF v_jumlah_detail < 2
       OR v_total_debit <> v_total_kredit
       OR v_total_debit <> v_total_saldo_tersisa THEN
      RAISE EXCEPTION 'Jurnal pembalik KOREKSI tidak seimbang.'
        USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.perolehan_reklasifikasi (
      id_perolehan,
      id_jurnal,
      jenis_reklasifikasi,
      nilai_reklasifikasi,
      id_reklasifikasi_rujukan,
      keterangan
    )
    VALUES (
      v_perolehan.id_perolehan,
      v_id_jurnal_pembalik,
      'KOREKSI',
      v_total_saldo_tersisa,
      v_id_reklasifikasi_rujukan,
      COALESCE(v_keterangan, 'Pembalikan saldo sebelum repost koreksi')
    )
    RETURNING id_reklasifikasi INTO v_id_reklasifikasi_pembalik;

    v_nomor_jurnal :=
      'JPT-'
      || pg_catalog.to_char(v_tanggal_tindakan, 'YYYYMMDD')
      || '-'
      || p_kunci_idempotensi::text
      || '-KOR-POST';

    INSERT INTO public.jurnal (
      nomor_jurnal,
      tanggal_jurnal,
      jenis_jurnal,
      deskripsi
    )
    VALUES (
      v_nomor_jurnal,
      v_tanggal_tindakan,
      'Perolehan Tertunda',
      COALESCE(v_keterangan, 'Repost saldo koreksi perolehan')
    )
    RETURNING id_jurnal INTO v_id_jurnal_posting;

    IF v_nilai_penampung_baru > 0 THEN
      INSERT INTO public.jurnal_detail (
        id_jurnal,
        akun_id,
        posisi,
        jumlah,
        keterangan
      )
      VALUES (
        v_id_jurnal_posting,
        v_akun_penampung.id_akun,
        'Debit',
        v_nilai_penampung_baru,
        'Saldo penampung setelah koreksi'
      );
    END IF;

    IF v_nilai_uang_muka_baru > 0 THEN
      INSERT INTO public.jurnal_detail (
        id_jurnal,
        akun_id,
        posisi,
        jumlah,
        keterangan
      )
      VALUES (
        v_id_jurnal_posting,
        v_akun_uang_muka.id_akun,
        'Debit',
        v_nilai_uang_muka_baru,
        'Saldo uang muka setelah koreksi'
      );
    END IF;

    INSERT INTO public.jurnal_detail (
      id_jurnal,
      akun_id,
      posisi,
      jumlah,
      keterangan
    )
    VALUES (
      v_id_jurnal_posting,
      v_akun_sumber_baru.id_akun,
      'Kredit',
      v_total_repost,
      'Sumber pembayaran setelah koreksi'
    );

    SELECT
      COUNT(*),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Debit'), 0),
      COALESCE(pg_catalog.sum(jd.jumlah) FILTER (WHERE jd.posisi = 'Kredit'), 0)
    INTO v_jumlah_detail, v_total_debit, v_total_kredit
    FROM public.jurnal_detail AS jd
    WHERE jd.id_jurnal = v_id_jurnal_posting;

    IF v_jumlah_detail < 2
       OR v_total_debit <> v_total_kredit
       OR v_total_debit <> v_total_repost THEN
      RAISE EXCEPTION 'Jurnal repost KOREKSI tidak seimbang.'
        USING ERRCODE = '23514';
    END IF;

    INSERT INTO public.perolehan_reklasifikasi (
      id_perolehan,
      id_jurnal,
      jenis_reklasifikasi,
      nilai_reklasifikasi,
      id_reklasifikasi_rujukan,
      keterangan
    )
    VALUES (
      v_perolehan.id_perolehan,
      v_id_jurnal_posting,
      'KOREKSI',
      v_total_repost,
      v_id_reklasifikasi_pembalik,
      v_keterangan
    )
    RETURNING id_reklasifikasi INTO v_id_reklasifikasi_posting;

    IF v_perolehan.jenis_awal = 'BARANG_DITERIMA_TERTUNDA' THEN
      IF v_total_alokasi > 0 THEN
        v_status_baru := 'SEBAGIAN_SELESAI';
      ELSE
        v_status_baru := 'MENUNGGU_IDENTIFIKASI';
      END IF;
    ELSIF v_nilai_uang_muka_baru > 0
          AND (
            v_nilai_penampung_baru > 0
            OR v_total_alokasi > 0
          ) THEN
      v_status_baru := 'SEBAGIAN_DIPINDAHKAN';
    ELSIF v_nilai_uang_muka_baru > 0 THEN
      v_status_baru := 'MENUNGGU_PENERIMAAN';
    ELSIF v_total_alokasi > 0 THEN
      v_status_baru := 'SEBAGIAN_SELESAI';
    ELSE
      v_status_baru := 'MENUNGGU_IDENTIFIKASI';
    END IF;

    UPDATE public.perolehan_transaksi
    SET status = v_status_baru
    WHERE id_perolehan = v_perolehan.id_perolehan
      AND status <> 'DIBATALKAN';

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Status transaksi gagal diperbarui setelah koreksi.'
        USING ERRCODE = '23514';
    END IF;

    v_hasil := pg_catalog.jsonb_build_object(
      'id_perolehan', v_perolehan.id_perolehan,
      'jenis_tindakan', 'KOREKSI',
      'id_jurnal_pembalik', v_id_jurnal_pembalik,
      'id_reklasifikasi_pembalik', v_id_reklasifikasi_pembalik,
      'id_jurnal_sumber_pembalik', v_id_jurnal_sumber_pembalik,
      'id_reklasifikasi_sumber_pembalik', v_id_reklasifikasi_sumber_pembalik,
      'akun_sumber_pembalik_id', v_akun_sumber_pembalik.id_akun,
      'id_jurnal_posting', v_id_jurnal_posting,
      'id_reklasifikasi_posting', v_id_reklasifikasi_posting,
      'saldo_penampung_baru', v_nilai_penampung_baru,
      'saldo_uang_muka_baru', v_nilai_uang_muka_baru,
      'nilai_alokasi_dipertahankan', v_total_alokasi,
      'status', v_status_baru
    );
  END IF;

  UPDATE public.perolehan_idempotensi
  SET status = 'SELESAI',
      hasil = v_hasil,
      selesai_pada = pg_catalog.now()
  WHERE kunci_idempotensi = p_kunci_idempotensi
    AND operasi = 'batalkan_atau_koreksi_perolehan'
    AND status = 'DIPROSES';

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Catatan idempotency gagal diselesaikan.'
      USING ERRCODE = '55000';
  END IF;

  RETURN v_hasil;
END;
$$;

REVOKE ALL ON FUNCTION public.batalkan_atau_koreksi_perolehan(uuid, jsonb)
  FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.batalkan_atau_koreksi_perolehan(uuid, jsonb)
  TO service_role;
