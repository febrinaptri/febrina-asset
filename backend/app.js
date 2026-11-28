const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const app = express();
const port = Number(process.env.PORT) || 3000;
const supabaseUrl = process.env.SUPABASE_URL;
const supabaseKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!supabaseUrl || !supabaseKey) {
  console.error('Isi SUPABASE_URL dan SUPABASE_SERVICE_ROLE_KEY sebelum menjalankan backend.');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, supabaseKey);
const frontendPath = path.join(__dirname, '..', 'frontend');

app.use(express.json());
app.use(express.static(frontendPath));
app.get('/', (_request, response) => response.sendFile(path.join(frontendPath, 'html', 'index.html')));

function isValidISODate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3]);
}

function validateAsset(body) {
  const namaAset = String(body.nama_aset || '').trim();
  const kategoriId = Number(body.kategori_id);
  const lokasiId = Number(body.lokasi_id);
  const kondisiId = Number(body.kondisi_id);
  const tanggalPembelian = String(body.tanggal_pembelian || '');
  const tanggalSiapDigunakan = body.tanggal_siap_digunakan
    ? String(body.tanggal_siap_digunakan)
    : null;
  const hargaPerolehan = Number(body.harga_perolehan);
  const validDate = isValidISODate(tanggalPembelian);
  const validReadyDate = tanggalSiapDigunakan === null
    || (isValidISODate(tanggalSiapDigunakan)
      && tanggalSiapDigunakan >= tanggalPembelian);

  if (!namaAset || namaAset.length > 120) return { error: 'Nama aset wajib diisi (maksimal 120 karakter).' };
  if (![kategoriId, lokasiId, kondisiId].every((id) => Number.isInteger(id) && id > 0)) {
    return { error: 'Kategori, lokasi, dan kondisi aset wajib dipilih.' };
  }
  if (!validDate) return { error: 'Tanggal pembelian tidak valid.' };
  if (!validReadyDate) return { error: 'Tanggal siap digunakan harus valid dan tidak boleh lebih awal dari tanggal pembelian.' };
  if (!Number.isFinite(hargaPerolehan) || hargaPerolehan <= 0) return { error: 'Harga perolehan harus lebih dari 0.' };

  return {
    data: {
      nama_aset: namaAset,
      kategori_id: kategoriId,
      lokasi_id: lokasiId,
      kondisi_id: kondisiId,
      tanggal_pembelian: tanggalPembelian,
      tanggal_siap_digunakan: tanggalSiapDigunakan,
      harga_perolehan: hargaPerolehan,
    },
  };
}

function isPositiveSafeInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function isValidMoney(value) {
  return typeof value === 'number'
    && Number.isFinite(value)
    && value > 0
    && value <= 9999999999999.99
    && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
}

function validateIdempotentRequest(body, requiredFields, optionalFields = []) {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!body || typeof body !== 'object' || Array.isArray(body)
      || !uuidPattern.test(String(body.p_kunci_idempotensi || ''))
      || Object.keys(body).some((key) => !['p_kunci_idempotensi', 'p_payload'].includes(key))) {
    return { error: 'Permintaan harus memuat kunci idempotensi UUID yang valid dan payload.' };
  }
  const payload = body.p_payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { error: 'Payload transaksi harus berupa objek.' };
  }
  const allowedFields = [...requiredFields, ...optionalFields];
  if (requiredFields.some((field) => !Object.prototype.hasOwnProperty.call(payload, field))
      || Object.keys(payload).some((field) => !allowedFields.includes(field))) {
    return { error: 'Payload transaksi memuat field yang tidak dikenal atau field wajib yang belum diisi.' };
  }
  return { data: { idempotencyKey: body.p_kunci_idempotensi, payload } };
}

function isOptionalText(value) {
  return value == null || typeof value === 'string';
}

function validateAcquisitionPayload(operation, payload) {
  const isPositiveId = (value) => isPositiveSafeInteger(value);
  if (operation === 'catat_perolehan_langsung') {
    if (typeof payload.nama_aset !== 'string' || !payload.nama_aset.trim()
        || payload.nama_aset.trim().length > 120
        || ![payload.kategori_id, payload.lokasi_id, payload.kondisi_id, payload.akun_sumber_id].every(isPositiveId)
        || !isValidISODate(payload.tanggal_pembelian)
        || !isValidMoney(payload.harga_perolehan)
        || !Number.isInteger(payload.umur_manfaat_tahun)
        || payload.umur_manfaat_tahun < 1 || payload.umur_manfaat_tahun > 100
        || typeof payload.nilai_residu !== 'number'
        || !Number.isFinite(payload.nilai_residu)
        || payload.nilai_residu < 0 || payload.nilai_residu > payload.harga_perolehan
        || Math.abs(payload.nilai_residu * 100 - Math.round(payload.nilai_residu * 100)) >= 1e-7
        || (payload.tanggal_siap_digunakan != null
          && (!isValidISODate(payload.tanggal_siap_digunakan)
            || payload.tanggal_siap_digunakan < payload.tanggal_pembelian))
        || !isOptionalText(payload.pemasok_referensi)
        || !isOptionalText(payload.nomor_bukti)) {
      return 'Data perolehan langsung tidak valid. Periksa identitas aset, tanggal, nilai, umur manfaat, nilai residu, dan akun sumber.';
    }
    return '';
  }

  if (operation === 'catat_perolehan_tertunda' || operation === 'catat_uang_muka') {
    if (!isValidISODate(payload.tanggal_transaksi)
        || !isValidMoney(payload.nilai_transaksi)
        || !isPositiveId(payload.akun_sumber_id)
        || !isOptionalText(payload.pemasok_referensi)
        || !isOptionalText(payload.nomor_bukti)) {
      return 'Tanggal, nilai, akun sumber, pemasok, atau nomor bukti transaksi tidak valid.';
    }
    return '';
  }

  if (operation === 'pindahkan_uang_muka_ke_penampung') {
    if (!isPositiveId(payload.id_perolehan)
        || !isValidISODate(payload.tanggal_pemindahan)
        || !isValidMoney(payload.nilai_pemindahan)
        || !isOptionalText(payload.keterangan)) {
      return 'ID transaksi, tanggal pemindahan, nilai, atau keterangan tidak valid.';
    }
    return '';
  }

  if (operation === 'batalkan_atau_koreksi_perolehan') {
    if (!isPositiveId(payload.id_perolehan)
        || !['PEMBATALAN', 'KOREKSI'].includes(payload.jenis_tindakan)
        || !isValidISODate(payload.tanggal_tindakan)
        || !isOptionalText(payload.keterangan)) {
      return 'ID transaksi, jenis tindakan, tanggal, atau keterangan tidak valid.';
    }
    if (payload.jenis_tindakan === 'PEMBATALAN') {
      return ['akun_sumber_baru_id', 'nilai_penampung_baru', 'nilai_uang_muka_baru']
        .some((field) => Object.prototype.hasOwnProperty.call(payload, field))
        ? 'Payload pembatalan tidak boleh memuat field koreksi.'
        : '';
    }
    if (!isPositiveId(payload.akun_sumber_baru_id)
        || typeof payload.nilai_penampung_baru !== 'number'
        || !Number.isFinite(payload.nilai_penampung_baru)
        || payload.nilai_penampung_baru < 0
        || payload.nilai_penampung_baru > 9999999999999.99
        || Math.abs(payload.nilai_penampung_baru * 100 - Math.round(payload.nilai_penampung_baru * 100)) >= 1e-7
        || (payload.nilai_uang_muka_baru != null
          && (typeof payload.nilai_uang_muka_baru !== 'number'
            || !Number.isFinite(payload.nilai_uang_muka_baru)
            || payload.nilai_uang_muka_baru < 0
            || payload.nilai_uang_muka_baru > 9999999999999.99
            || Math.abs(payload.nilai_uang_muka_baru * 100 - Math.round(payload.nilai_uang_muka_baru * 100)) >= 1e-7))) {
      return 'Field akun sumber dan saldo baru untuk koreksi tidak valid.';
    }
    return '';
  }
  return 'Operasi perolehan tidak didukung.';
}

function validateRpcOperationRequest(body, operation, requiredFields, optionalFields = []) {
  const validation = validateIdempotentRequest(body, requiredFields, optionalFields);
  if (validation.error) return validation;
  const error = validateAcquisitionPayload(operation, validation.data.payload);
  return error ? { error } : validation;
}

function sendRpcError(response, operation, error) {
  console.error(`RPC ${operation} gagal:`, error.code, error.message);
  const status = error.code === 'P0002'
    ? 404
    : error.code === '23505' || error.code === '55000'
      ? 409
      : /^(22|23)/.test(error.code || '')
        ? 422
        : 502;
  response.status(status).json({
    error: status === 502 ? `Layanan gagal menjalankan ${operation}.` : error.message,
  });
}

async function callAcquisitionRpc(response, operation, request) {
  try {
    const { data, error } = await supabase.rpc(operation, {
      p_kunci_idempotensi: request.idempotencyKey,
      p_payload: request.payload,
    });
    if (error) return sendRpcError(response, operation, error);
    response.json(data);
  } catch (error) {
    console.error(`Permintaan RPC ${operation} gagal:`, error);
    response.status(502).json({ error: `Layanan gagal menjalankan ${operation}.` });
  }
}

function validateAllocationRequest(body) {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!body || typeof body !== 'object' || Array.isArray(body)
      || !uuidPattern.test(String(body.p_kunci_idempotensi || ''))) {
    return { error: 'Kunci idempotensi harus berupa UUID yang valid.' };
  }

  const payload = body.p_payload;
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    return { error: 'Payload alokasi harus berupa objek.' };
  }

  const allowedPayloadFields = ['id_perolehan', 'tanggal_alokasi', 'keterangan', 'alokasi'];
  if (Object.keys(body).some((key) => !['p_kunci_idempotensi', 'p_payload'].includes(key))
      || Object.keys(payload).some((key) => !allowedPayloadFields.includes(key))) {
    return { error: 'Payload memuat field yang tidak dikenal.' };
  }

  if (!isPositiveSafeInteger(payload.id_perolehan)
      || !isValidISODate(payload.tanggal_alokasi)
      || !Array.isArray(payload.alokasi)
      || payload.alokasi.length === 0
      || (payload.keterangan != null && typeof payload.keterangan !== 'string')) {
    return { error: 'ID transaksi, tanggal alokasi, keterangan, atau daftar alokasi tidak valid.' };
  }

  const allowedItemFields = [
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
    'tanggal_siap_digunakan',
  ];
  const classifications = ['ASET_TETAP', 'PERSEDIAAN', 'PERLENGKAPAN', 'BEBAN', 'AKUN_LAIN'];
  const itemKeys = new Set();

  for (const item of payload.alokasi) {
    if (!item || typeof item !== 'object' || Array.isArray(item)
        || Object.keys(item).some((key) => !allowedItemFields.includes(key))) {
      return { error: 'Setiap baris alokasi harus berupa objek dengan field yang dikenal.' };
    }

    const itemKey = typeof item.kunci_item === 'string' ? item.kunci_item.trim() : '';
    const description = typeof item.deskripsi_item === 'string' ? item.deskripsi_item.trim() : '';
    if (!itemKey || !description || itemKeys.has(itemKey)
        || !isValidMoney(item.nilai_alokasi)
        || !classifications.includes(item.klasifikasi)) {
      return { error: 'Kunci, deskripsi, nilai, atau klasifikasi alokasi tidak valid.' };
    }
    itemKeys.add(itemKey);

    if (item.klasifikasi === 'ASET_TETAP') {
      if (item.akun_tujuan_id != null) {
        return { error: 'Alokasi aset tetap tidak boleh memilih akun tujuan secara langsung.' };
      }

      const hasExistingAsset = isPositiveSafeInteger(item.id_aset);
      if (item.id_aset != null && !hasExistingAsset) {
        return { error: 'ID aset harus bilangan bulat positif atau null.' };
      }

      if (hasExistingAsset) {
        if (!Object.prototype.hasOwnProperty.call(item, 'tanggal_siap_digunakan')
            || (item.tanggal_siap_digunakan !== null
              && (!isValidISODate(item.tanggal_siap_digunakan)
                || item.tanggal_siap_digunakan < payload.tanggal_alokasi))
            || ['nama_aset', 'kategori_id', 'lokasi_id', 'kondisi_id', 'tanggal_pembelian',
              'harga_perolehan', 'umur_manfaat_tahun', 'nilai_residu'].some((key) =>
              Object.prototype.hasOwnProperty.call(item, key))) {
          return { error: 'Data alokasi ke aset terdaftar tidak valid.' };
        }
      } else {
        const newAssetFields = [
          'nama_aset',
          'kategori_id',
          'lokasi_id',
          'kondisi_id',
          'tanggal_pembelian',
          'harga_perolehan',
          'umur_manfaat_tahun',
          'nilai_residu',
        ];
        if (!newAssetFields.every((key) => Object.prototype.hasOwnProperty.call(item, key))
            || typeof item.nama_aset !== 'string'
            || !item.nama_aset.trim()
            || item.nama_aset.trim().length > 120
            || ![item.kategori_id, item.lokasi_id, item.kondisi_id].every(isPositiveSafeInteger)
            || !isValidISODate(item.tanggal_pembelian)
            || !isValidMoney(item.harga_perolehan)
            || item.harga_perolehan !== item.nilai_alokasi
            || !Number.isInteger(item.umur_manfaat_tahun)
            || item.umur_manfaat_tahun < 1
            || item.umur_manfaat_tahun > 100
            || typeof item.nilai_residu !== 'number'
            || !Number.isFinite(item.nilai_residu)
            || item.nilai_residu < 0
            || item.nilai_residu > 9999999999999.99
            || Math.abs(item.nilai_residu * 100 - Math.round(item.nilai_residu * 100)) >= 1e-7
            || item.nilai_residu > item.harga_perolehan
            || (item.tanggal_siap_digunakan != null
              && (!isValidISODate(item.tanggal_siap_digunakan)
                || item.tanggal_siap_digunakan < item.tanggal_pembelian
                || item.tanggal_siap_digunakan < payload.tanggal_alokasi))) {
          return { error: 'Data aset baru pada baris alokasi tidak valid.' };
        }
      }
    } else {
      if (!isPositiveSafeInteger(item.akun_tujuan_id)
          || (item.id_aset != null)
          || ['nama_aset', 'kategori_id', 'lokasi_id', 'kondisi_id', 'tanggal_pembelian',
            'harga_perolehan', 'umur_manfaat_tahun', 'nilai_residu', 'tanggal_siap_digunakan']
            .some((key) => Object.prototype.hasOwnProperty.call(item, key))) {
        return { error: 'Alokasi non-aset tetap wajib memiliki akun tujuan yang valid.' };
      }
    }
  }

  return {
    data: {
      idempotencyKey: body.p_kunci_idempotensi,
      payload,
    },
  };
}

function sendDatabaseError(response, error) {
  console.error('Supabase error:', error.message);
  const errorContext = [error.message, error.details, error.constraint].filter(Boolean).join(' ');
  if (error.code === '23503' && /jurnal_id_aset_fkey|foreign key constraint.*jurnal/i.test(errorContext)) {
    return response.status(409).json({ error: 'Aset tidak dapat dihapus karena sudah memiliki riwayat transaksi jurnal.' });
  }
  const status = error.code === 'PGRST116' ? 404 : 400;
  response.status(status).json({ error: status === 404 ? 'Data aset tidak ditemukan.' : 'Data tidak valid atau gagal disimpan.' });
}

app.get('/api/referensi', async (_request, response) => {
  const [kategoriResult, lokasiResult, kondisiResult] = await Promise.all([
    supabase.from('kategori_aset').select('id_kategori, nama_kategori').order('nama_kategori'),
    supabase.from('lokasi').select('id_lokasi, nama_lokasi').order('nama_lokasi'),
    supabase.from('kondisi_aset').select('id_kondisi, nama_kondisi').order('id_kondisi'),
  ]);
  const error = kategoriResult.error || lokasiResult.error || kondisiResult.error;
  if (error) return sendDatabaseError(response, error);
  response.json({ kategori: kategoriResult.data, lokasi: lokasiResult.data, kondisi: kondisiResult.data });
});

app.get('/api/aset', async (_request, response) => {
  const { data, error } = await supabase
    .from('aset')
    .select('id_aset, nama_aset, kategori_id, lokasi_id, kondisi_id, tanggal_pembelian, tanggal_siap_digunakan, harga_perolehan, kategori:kategori_aset(id_kategori, nama_kategori), lokasi:lokasi(id_lokasi, nama_lokasi), kondisi:kondisi_aset(id_kondisi, nama_kondisi)')
    .order('id_aset', { ascending: false });
  if (error) return sendDatabaseError(response, error);
  response.json(data);
});

app.get('/api/aset-penyusutan', async (_request, response) => {
  const [assetResult, componentResult] = await Promise.all([
    supabase
      .from('aset')
      .select('id_aset, nama_aset, kategori_id, lokasi_id, kondisi_id, tanggal_pembelian, tanggal_siap_digunakan, harga_perolehan, umur_manfaat_tahun, nilai_residu, kategori:kategori_aset(id_kategori, nama_kategori), lokasi:lokasi(id_lokasi, nama_lokasi), kondisi:kondisi_aset(id_kondisi, nama_kondisi)')
      .order('id_aset', { ascending: false }),
    supabase
      .from('perolehan_alokasi')
      .select('id_aset, jenis_komponen, nilai_alokasi, nilai_residu_komponen, umur_manfaat_bulan_komponen, tanggal_siap_digunakan_komponen')
      .not('id_aset', 'is', null),
  ]);
  const error = assetResult.error || componentResult.error;
  if (error) return sendDatabaseError(response, error);

  const componentsByAsset = new Map();
  for (const component of componentResult.data) {
    const key = String(component.id_aset);
    const components = componentsByAsset.get(key) || [];
    components.push(component);
    componentsByAsset.set(key, components);
  }

  response.json(assetResult.data.map((asset) => ({
    ...asset,
    komponen_biaya: componentsByAsset.get(String(asset.id_aset)) || [],
  })));
});

app.get('/api/perolehan-menunggu-alokasi', async (_request, response) => {
  try {
    const { data, error } = await supabase
      .from('perolehan_transaksi')
      .select('id_perolehan, jenis_awal, jenis_transaksi, status, tanggal_transaksi, nilai_awal, akun_penampung_id, akun_uang_muka_id')
      .in('jenis_awal', ['BARANG_DITERIMA_TERTUNDA', 'UANG_MUKA'])
      .in('status', ['MENUNGGU_IDENTIFIKASI', 'SEBAGIAN_DIPINDAHKAN', 'SEBAGIAN_SELESAI'])
      .order('tanggal_transaksi', { ascending: true })
      .order('id_perolehan', { ascending: true });
    if (error) return sendDatabaseError(response, error);
    response.json(data);
  } catch (error) {
    console.error('Gagal memuat transaksi yang menunggu alokasi:', error);
    response.status(502).json({ error: 'Layanan transaksi alokasi tidak tersedia.' });
  }
});

app.get('/api/perolehan-menunggu-pemindahan', async (_request, response) => {
  try {
    const { data, error } = await supabase
      .from('perolehan_transaksi')
      .select('id_perolehan, jenis_awal, jenis_transaksi, status, tanggal_transaksi, nilai_awal, akun_penampung_id, akun_uang_muka_id')
      .eq('jenis_awal', 'UANG_MUKA')
      .in('status', ['MENUNGGU_PENERIMAAN', 'SEBAGIAN_DIPINDAHKAN'])
      .order('tanggal_transaksi', { ascending: true })
      .order('id_perolehan', { ascending: true });
    if (error) return sendDatabaseError(response, error);
    response.json(data);
  } catch (error) {
    console.error('Gagal memuat uang muka yang menunggu pemindahan:', error);
    response.status(502).json({ error: 'Layanan transaksi uang muka tidak tersedia.' });
  }
});

app.get('/api/perolehan-konfigurasi', async (_request, response) => {
  try {
    const [settingsResult, mappingResult, categoryResult] = await Promise.all([
      supabase.from('pengaturan_perolehan')
        .select('id, akun_penampung_id, akun_uang_muka_id')
        .eq('id', 1)
        .maybeSingle(),
      supabase.from('pemetaan_akun_aset').select('id_kategori, akun_aset_id'),
      supabase.from('kategori_aset').select('id_kategori, nama_kategori').order('nama_kategori'),
    ]);
    const error = settingsResult.error || mappingResult.error || categoryResult.error;
    if (error) return sendDatabaseError(response, error);

    const accountIds = new Set();
    if (settingsResult.data) {
      accountIds.add(settingsResult.data.akun_penampung_id);
      accountIds.add(settingsResult.data.akun_uang_muka_id);
    }
    for (const mapping of mappingResult.data) accountIds.add(mapping.akun_aset_id);
    const accountResult = accountIds.size
      ? await supabase.from('akun')
        .select('id_akun, kode_akun, nama_akun, jenis_akun, saldo_normal, is_aktif')
        .in('id_akun', [...accountIds])
      : { data: [], error: null };
    if (accountResult.error) return sendDatabaseError(response, accountResult.error);

    const accountsById = new Map(accountResult.data.map((account) => [String(account.id_akun), account]));
    const mappings = mappingResult.data.map((mapping) => ({
      ...mapping,
      kategori: categoryResult.data.find((category) => String(category.id_kategori) === String(mapping.id_kategori)) || null,
      akun: accountsById.get(String(mapping.akun_aset_id)) || null,
    }));
    response.json({
      pengaturan: settingsResult.data ? {
        ...settingsResult.data,
        akun_penampung: accountsById.get(String(settingsResult.data.akun_penampung_id)) || null,
        akun_uang_muka: accountsById.get(String(settingsResult.data.akun_uang_muka_id)) || null,
      } : null,
      pemetaan: mappings,
      kategori_belum_dipetakan: categoryResult.data.filter((category) =>
        !mappingResult.data.some((mapping) => String(mapping.id_kategori) === String(category.id_kategori)),
      ),
      akun: accountResult.data,
    });
  } catch (error) {
    console.error('Gagal memuat konfigurasi perolehan:', error);
    response.status(502).json({ error: 'Layanan konfigurasi perolehan tidak tersedia.' });
  }
});

app.get('/api/perolehan-riwayat', async (_request, response) => {
  try {
    const transactionResult = await supabase
      .from('perolehan_transaksi')
      .select('id_perolehan, id_jurnal_awal, jenis_awal, jenis_transaksi, status, tanggal_transaksi, nilai_awal, pemasok_referensi, nomor_bukti, akun_penampung_id, akun_uang_muka_id')
      .order('tanggal_transaksi', { ascending: false })
      .order('id_perolehan', { ascending: false });
    if (transactionResult.error) return sendDatabaseError(response, transactionResult.error);
    const transactions = transactionResult.data;
    if (!transactions.length) return response.json([]);

    const transactionIds = transactions.map((transaction) => transaction.id_perolehan);
    const [allocationResult, reclassificationResult] = await Promise.all([
      supabase.from('perolehan_alokasi')
        .select('id_perolehan, nilai_alokasi')
        .in('id_perolehan', transactionIds),
      supabase.from('perolehan_reklasifikasi')
        .select('id_reklasifikasi, id_perolehan, id_jurnal, jenis_reklasifikasi, nilai_reklasifikasi')
        .in('id_perolehan', transactionIds),
    ]);
    const relatedError = allocationResult.error || reclassificationResult.error;
    if (relatedError) return sendDatabaseError(response, relatedError);

    const reclassificationsByTransaction = new Map();
    for (const item of reclassificationResult.data) {
      const key = String(item.id_perolehan);
      const items = reclassificationsByTransaction.get(key) || [];
      items.push(item);
      reclassificationsByTransaction.set(key, items);
    }
    const journalIds = [...new Set([
      ...transactions.map((transaction) => String(transaction.id_jurnal_awal)),
      ...reclassificationResult.data.map((item) => String(item.id_jurnal)),
    ])];
    const journalResult = await supabase
      .from('jurnal')
      .select('id_jurnal, nomor_jurnal, tanggal_jurnal, jenis_jurnal, deskripsi, jurnal_detail(akun_id, posisi, jumlah)')
      .in('id_jurnal', journalIds);
    if (journalResult.error) return sendDatabaseError(response, journalResult.error);

    const journalsById = new Map(journalResult.data.map((journal) => [String(journal.id_jurnal), journal]));
    const allocationsByTransaction = new Map();
    for (const allocation of allocationResult.data) {
      const key = String(allocation.id_perolehan);
      allocationsByTransaction.set(
        key,
        (allocationsByTransaction.get(key) || 0) + Number(allocation.nilai_alokasi),
      );
    }

    const result = transactions.map((transaction) => {
      const related = reclassificationsByTransaction.get(String(transaction.id_perolehan)) || [];
      const transactionJournalIds = [
        String(transaction.id_jurnal_awal),
        ...related.map((item) => String(item.id_jurnal)),
      ];
      let saldoPenampung = 0;
      let saldoUangMuka = 0;
      const journals = transactionJournalIds.map((id) => journalsById.get(id)).filter(Boolean)
        .sort((left, right) => left.tanggal_jurnal.localeCompare(right.tanggal_jurnal)
          || String(left.id_jurnal).localeCompare(String(right.id_jurnal), undefined, { numeric: true }));
      const lastJournal = journals.reduce((latest, journal) =>
        !latest || journal.tanggal_jurnal > latest.tanggal_jurnal ? journal : latest, null);
      for (const journal of journals) {
        for (const detail of journal.jurnal_detail || []) {
          const sign = detail.posisi === 'Debit' ? 1 : detail.posisi === 'Kredit' ? -1 : 0;
          if (transaction.akun_penampung_id != null
              && String(detail.akun_id) === String(transaction.akun_penampung_id)) {
            saldoPenampung += sign * Number(detail.jumlah);
          }
          if (transaction.akun_uang_muka_id != null
              && String(detail.akun_id) === String(transaction.akun_uang_muka_id)) {
            saldoUangMuka += sign * Number(detail.jumlah);
          }
        }
      }
      const allocated = allocationsByTransaction.get(String(transaction.id_perolehan)) || 0;
      const roundMoney = (value) => Math.round((value + Number.EPSILON) * 100) / 100;
      return {
        ...transaction,
        nilai_dialokasikan: roundMoney(allocated),
        saldo_penampung: roundMoney(saldoPenampung),
        saldo_uang_muka: roundMoney(saldoUangMuka),
        saldo_belum_dialokasikan: roundMoney(saldoPenampung + saldoUangMuka),
        tanggal_jurnal_terakhir: lastJournal?.tanggal_jurnal || transaction.tanggal_transaksi,
        jurnal_terkait: journals.map((journal) => ({
          id_jurnal: journal.id_jurnal,
          nomor_jurnal: journal.nomor_jurnal,
          tanggal_jurnal: journal.tanggal_jurnal,
          jenis_jurnal: journal.jenis_jurnal,
          deskripsi: journal.deskripsi,
        })),
      };
    });
    response.json(result);
  } catch (error) {
    console.error('Gagal memuat riwayat perolehan:', error);
    response.status(502).json({ error: 'Layanan riwayat perolehan tidak tersedia.' });
  }
});

const acquisitionRpcRoutes = [
  {
    path: '/api/perolehan/langsung',
    operation: 'catat_perolehan_langsung',
    required: ['nama_aset', 'kategori_id', 'lokasi_id', 'kondisi_id', 'tanggal_pembelian', 'harga_perolehan', 'umur_manfaat_tahun', 'nilai_residu', 'akun_sumber_id'],
    optional: ['tanggal_siap_digunakan', 'pemasok_referensi', 'nomor_bukti'],
  },
  {
    path: '/api/perolehan/tertunda',
    operation: 'catat_perolehan_tertunda',
    required: ['tanggal_transaksi', 'nilai_transaksi', 'akun_sumber_id'],
    optional: ['pemasok_referensi', 'nomor_bukti'],
  },
  {
    path: '/api/perolehan/uang-muka',
    operation: 'catat_uang_muka',
    required: ['tanggal_transaksi', 'nilai_transaksi', 'akun_sumber_id'],
    optional: ['pemasok_referensi', 'nomor_bukti'],
  },
  {
    path: '/api/perolehan/pindahkan-uang-muka',
    operation: 'pindahkan_uang_muka_ke_penampung',
    required: ['id_perolehan', 'tanggal_pemindahan', 'nilai_pemindahan'],
    optional: ['keterangan'],
  },
  {
    path: '/api/perolehan/batalkan-koreksi',
    operation: 'batalkan_atau_koreksi_perolehan',
    required: ['id_perolehan', 'jenis_tindakan', 'tanggal_tindakan'],
    optional: ['akun_sumber_baru_id', 'nilai_penampung_baru', 'nilai_uang_muka_baru', 'keterangan'],
  },
];

for (const route of acquisitionRpcRoutes) {
  app.post(route.path, async (request, response) => {
    const validation = validateRpcOperationRequest(
      request.body,
      route.operation,
      route.required,
      route.optional,
    );
    if (validation.error) return response.status(400).json({ error: validation.error });
    if (route.operation === 'batalkan_atau_koreksi_perolehan'
        && validation.data.payload.jenis_tindakan === 'KOREKSI') {
      const { data: transaction, error } = await supabase
        .from('perolehan_transaksi')
        .select('id_perolehan, jenis_awal')
        .eq('id_perolehan', validation.data.payload.id_perolehan)
        .maybeSingle();
      if (error) return sendDatabaseError(response, error);
      if (!transaction) return response.status(404).json({ error: 'Transaksi perolehan tidak ditemukan.' });
      const hasAdvanceBalance = Object.prototype.hasOwnProperty.call(
        validation.data.payload,
        'nilai_uang_muka_baru',
      );
      if (transaction.jenis_awal === 'UANG_MUKA'
          && typeof validation.data.payload.nilai_uang_muka_baru !== 'number') {
        return response.status(400).json({ error: 'Koreksi transaksi uang muka wajib memuat nilai_uang_muka_baru berupa angka.' });
      }
      if (transaction.jenis_awal !== 'UANG_MUKA'
          && hasAdvanceBalance
          && validation.data.payload.nilai_uang_muka_baru !== null) {
        return response.status(400).json({ error: 'Koreksi transaksi tertunda tidak boleh mengubah saldo uang muka.' });
      }
    }
    await callAcquisitionRpc(response, route.operation, validation.data);
  });
}

app.post('/api/perolehan/selesaikan-alokasi', async (request, response) => {
  const validation = validateAllocationRequest(request.body);
  if (validation.error) return response.status(400).json({ error: validation.error });

  try {
    const { data, error } = await supabase.rpc('selesaikan_alokasi', {
      p_kunci_idempotensi: validation.data.idempotencyKey,
      p_payload: validation.data.payload,
    });
    if (error) {
      console.error('RPC selesaikan_alokasi gagal:', error.code, error.message);
      const status = error.code === 'P0002'
        ? 404
        : error.code === '23505' || error.code === '55000'
          ? 409
          : /^(22|23)/.test(error.code || '')
            ? 422
            : 502;
      return response.status(status).json({
        error: status === 502 ? 'Layanan gagal mencatat alokasi.' : error.message,
      });
    }
    response.json(data);
  } catch (error) {
    console.error('Permintaan RPC selesaikan_alokasi gagal:', error);
    response.status(502).json({ error: 'Layanan gagal mencatat alokasi.' });
  }
});

app.post('/api/aset', async (request, response) => {
  const validation = validateAsset(request.body);
  if (validation.error) return response.status(400).json({ error: validation.error });
  const { data, error } = await supabase.from('aset').insert(validation.data).select().single();
  if (error) return sendDatabaseError(response, error);
  response.status(201).json(data);
});

app.patch('/api/aset/:id', async (request, response) => {
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id < 1) return response.status(400).json({ error: 'ID aset tidak valid.' });
  const validation = validateAsset(request.body);
  if (validation.error) return response.status(400).json({ error: validation.error });
  const { data, error } = await supabase.from('aset').update(validation.data).eq('id_aset', id).select().single();
  if (error) return sendDatabaseError(response, error);
  response.json(data);
});

app.delete('/api/aset/:id', async (request, response) => {
  const id = Number(request.params.id);
  if (!Number.isInteger(id) || id < 1) return response.status(400).json({ error: 'ID aset tidak valid.' });
  const { data, error } = await supabase.from('aset').delete().eq('id_aset', id).select('id_aset').maybeSingle();
  if (error) return sendDatabaseError(response, error);
  if (!data) return response.status(404).json({ error: 'Data aset tidak ditemukan.' });
  response.json({ message: 'Aset berhasil dihapus.' });
});

app.listen(port, () => console.log(`FEBRINA-ASSET berjalan di http://localhost:${port}`));
