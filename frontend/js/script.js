const assetTableBody = document.querySelector('#asset-table-body');
const assetForm = document.querySelector('#asset-form');
const assetDialog = document.querySelector('#asset-dialog');
const assetDetailDialog = document.querySelector('#asset-detail-dialog');
const accountTableBody = document.querySelector('#account-table-body');
const accountForm = document.querySelector('#account-form');
const accountDialog = document.querySelector('#account-dialog');
const acquisitionForm = document.querySelector('#acquisition-journal-form');
const acquisitionAssetSelect = document.querySelector('#acquisition-asset-select');
const allocationForm = document.querySelector('#allocation-form');
const allocationTransactionSelect = document.querySelector('#allocation-transaction-select');
const allocationDateInput = document.querySelector('#allocation-date');
const allocationRows = document.querySelector('#allocation-rows');
const directAcquisitionForm = document.querySelector('#direct-acquisition-form');
const pendingAcquisitionForm = document.querySelector('#pending-acquisition-form');
const advanceAcquisitionForm = document.querySelector('#advance-acquisition-form');
const advanceTransferForm = document.querySelector('#advance-transfer-form');
const acquisitionActionForm = document.querySelector('#acquisition-action-form');
const acquisitionConfigStatus = document.querySelector('#acquisition-config-status');
const formError = document.querySelector('#form-error');
const toast = document.querySelector('#toast');
const searchInput = document.querySelector('#asset-search');
const conditionFilter = document.querySelector('#condition-filter');
const accountSearchInput = document.querySelector('#account-search');
const accountTypeFilter = document.querySelector('#account-type-filter');
const openingBalanceForm = document.querySelector('#opening-balance-form');
const openingBalanceDateInput = document.querySelector('#opening-balance-date');
const openingBalanceBody = document.querySelector('#opening-balance-body');
const reportPeriodInput = document.querySelector('#report-period');
const journalPeriodInput = document.querySelector('#journal-period');
const ledgerPeriodInput = document.querySelector('#ledger-period');
const depreciationExpenseAccountSelect = document.querySelector('#depreciation-expense-account');
const depreciationAccumulatedAccountSelect = document.querySelector('#depreciation-accumulated-account');
const SUPABASE_URL = 'https://xbvashcoltppogofrscm.supabase.co';
const SUPABASE_PUBLISHABLE_KEY = 'sb_publishable_Dq10cBfxlN1Z-cQWYOybzg_sKcvqw_i';
const SUPABASE_REST_URL = `${SUPABASE_URL}/rest/v1`;
const SUPABASE_FUNCTION_URL = `${SUPABASE_URL}/functions/v1/febrina-api`;
const EDGE_SESSION_STORAGE_KEY = 'febrina-edge-session';
const EDGE_ACTIONS_BY_PATH = {
  '/api/aset-penyusutan': 'aset-penyusutan',
  '/api/perolehan-menunggu-alokasi': 'perolehan-menunggu-alokasi',
  '/api/perolehan-menunggu-pemindahan': 'perolehan-menunggu-pemindahan',
  '/api/perolehan-konfigurasi': 'perolehan-konfigurasi',
  '/api/perolehan-riwayat': 'perolehan-riwayat',
  '/api/perolehan/langsung': 'catat_perolehan_langsung',
  '/api/perolehan/tertunda': 'catat_perolehan_tertunda',
  '/api/perolehan/uang-muka': 'catat_uang_muka',
  '/api/perolehan/pindahkan-uang-muka': 'pindahkan_uang_muka_ke_penampung',
  '/api/perolehan/batalkan-koreksi': 'batalkan_atau_koreksi_perolehan',
  '/api/perolehan/selesaikan-alokasi': 'selesaikan_alokasi',
};

function readStoredEdgeSession() {
  try {
    const stored = JSON.parse(sessionStorage.getItem(EDGE_SESSION_STORAGE_KEY) || 'null');
    if (typeof stored?.token === 'string'
        && typeof stored?.expires_at === 'string'
        && Number.isFinite(Date.parse(stored.expires_at))
        && Date.parse(stored.expires_at) > Date.now()) {
      return stored;
    }
    sessionStorage.removeItem(EDGE_SESSION_STORAGE_KEY);
  } catch {
    try {
      sessionStorage.removeItem(EDGE_SESSION_STORAGE_KEY);
    } catch {
      return null;
    }
  }
  return null;
}

let edgeSession = readStoredEdgeSession();

let assets = [];
let accounts = [];
let openingBalanceAccounts = [];
let openingBalanceJournals = [];
let openingBalanceLoadError = '';
let acquisitionAssets = [];
let acquisitionAccounts = [];
let acquisitionJournals = [];
let allocationTransactions = [];
let allocationAssets = [];
let allocationIdempotencyKey = '';
let allocationIdempotencyPayload = '';
let acquisitionTransactions = [];
let acquisitionConfiguration = null;
const acquisitionIdempotency = new Map();
let depreciationAccounts = [];
let postedDepreciationJournals = [];
let depreciationPostingError = '';
let ledgerAccounts = [];
let ledgerDetails = [];
let ledgerLoadError = '';
let references = { kategori: [], lokasi: [], kondisi: [] };
let editingId = null;
let editingAccountId = null;
let toastTimer;
let referenceLoadError = '';

const rupiah = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});
const dateFormatter = new Intl.DateTimeFormat('id-ID', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (character) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[character]);
}

function isValidISODate(value) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3]);
}

async function api(path, options = {}) {
  if (SUPABASE_URL.includes('YOUR-PROJECT-REF') || SUPABASE_PUBLISHABLE_KEY.includes('YOUR_')) {
    throw new Error('Isi Project URL dan Publishable key pada frontend/js/script.js.');
  }
  let response;
  try {
    response = await fetch(`${SUPABASE_REST_URL}${path}`, {
      ...options,
      headers: {
        apikey: SUPABASE_PUBLISHABLE_KEY,
        Authorization: `Bearer ${SUPABASE_PUBLISHABLE_KEY}`,
        'Content-Type': 'application/json',
        Prefer: 'return=representation',
        ...options.headers,
      },
    });
  } catch {
    throw new Error('Supabase tidak terhubung. Periksa Project URL dan Publishable key di frontend/js/script.js.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.message || result.error_description || result.error || 'Permintaan ke Supabase gagal. Periksa konfigurasi key dan policy RLS.');
    error.code = result.code;
    error.details = result.details;
    error.constraint = result.constraint;
    throw error;
  }
  return result;
}

function clearEdgeSession() {
  edgeSession = null;
  try {
    sessionStorage.removeItem(EDGE_SESSION_STORAGE_KEY);
  } catch {
    // The in-memory session is still cleared if browser storage is unavailable.
  }
}

function showDemoLogin(message = '') {
  document.querySelector('#app-shell').hidden = true;
  document.querySelector('#demo-login').hidden = false;
  const errorMessage = document.querySelector('#demo-login-error');
  errorMessage.textContent = message;
  errorMessage.hidden = !message;
  document.querySelector('#demo-password').value = '';
}

async function callEdgeAction(action, body = {}, token = edgeSession?.token) {
  let response;
  try {
    const headers = {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      apikey: SUPABASE_PUBLISHABLE_KEY,
    };
    if (token) headers.Authorization = `Bearer ${token}`;
    response = await fetch(SUPABASE_FUNCTION_URL, {
      method: 'POST',
      headers,
      body: JSON.stringify({ ...body, action }),
    });
  } catch {
    throw new Error('Supabase Edge Function tidak terhubung. Periksa deployment dan konfigurasi function.');
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(result.error || 'Permintaan ke Supabase Edge Function gagal.');
    error.status = response.status;
    throw error;
  }
  return result;
}

async function backendApi(path, options = {}) {
  const action = EDGE_ACTIONS_BY_PATH[path];
  if (!action) throw new Error('Endpoint Edge Function tidak dikenal.');
  if (!edgeSession?.token) throw new Error('Sesi tidak tersedia. Silakan masuk kembali.');

  let body = {};
  if (options.body !== undefined) {
    try {
      body = typeof options.body === 'string' ? JSON.parse(options.body) : options.body;
    } catch {
      throw new Error('Payload Edge Function harus berupa JSON yang valid.');
    }
    if (!body || typeof body !== 'object' || Array.isArray(body)) {
      throw new Error('Payload Edge Function harus berupa objek.');
    }
  }

  try {
    return await callEdgeAction(action, body);
  } catch (error) {
    if (error.status === 401) {
      clearEdgeSession();
      showDemoLogin('Sesi berakhir. Silakan masuk kembali.');
    }
    throw error;
  }
}

function friendlyError(error) {
  const message = error.message || '';
  const journalReference = /jurnal_id_aset_fkey/i.test(message)
    || (error.code === '23503' && /jurnal/i.test([message, error.details, error.constraint].filter(Boolean).join(' ')));
  if (journalReference) {
    return 'Aset tidak dapat dihapus karena sudah memiliki riwayat transaksi jurnal.';
  }
  if (/umur_manfaat_tahun|nilai_residu|tanggal_siap_digunakan/.test(message)) {
    return 'Struktur aset perlu diperbarui. Periksa database.sql dan migration_perolehan_aset.sql sebelum memuat ulang halaman.';
  }
  return message || 'Terjadi kesalahan saat memproses data.';
}

function fillReferenceSelect(name, rows, idKey, labelKey, emptyLabel) {
  const select = assetForm.elements[name];
  const placeholder = rows.length ? select.options[0].textContent : emptyLabel;
  select.innerHTML = `<option value="">${placeholder}</option>${rows.map((row) =>
    `<option value="${row[idKey]}">${escapeHtml(row[labelKey])}</option>`
  ).join('')}`;
  select.disabled = rows.length === 0;
}

async function loadReferences() {
  try {
    const [kategori, lokasi, kondisi] = await Promise.all([
      api('/kategori_aset?select=id_kategori,nama_kategori&order=nama_kategori.asc'),
      api('/lokasi?select=id_lokasi,nama_lokasi&order=nama_lokasi.asc'),
      api('/kondisi_aset?select=id_kondisi,nama_kondisi&order=id_kondisi.asc'),
    ]);
    references = { kategori, lokasi, kondisi };
  } catch (error) {
    referenceLoadError = `${error.message} Pastikan database.sql sudah dijalankan di Supabase.`;
    throw new Error(referenceLoadError);
  }
  fillReferenceSelect('kategori_id', references.kategori, 'id_kategori', 'nama_kategori', 'Kategori belum tersedia');
  fillReferenceSelect('lokasi_id', references.lokasi, 'id_lokasi', 'nama_lokasi', 'Lokasi belum tersedia');
  fillReferenceSelect('kondisi_id', references.kondisi, 'id_kondisi', 'nama_kondisi', 'Kondisi belum tersedia');
  conditionFilter.innerHTML = '<option value="">Semua kondisi</option>' + references.kondisi.map((condition) =>
    `<option value="${condition.id_kondisi}">${escapeHtml(condition.nama_kondisi)}</option>`
  ).join('');

  const missingReferences = [
    ['kategori', references.kategori],
    ['lokasi', references.lokasi],
    ['kondisi aset', references.kondisi],
  ].filter(([, rows]) => !rows.length).map(([label]) => label);
  if (missingReferences.length) {
    referenceLoadError = `Data ${missingReferences.join(', ')} belum tersedia. Jalankan backend/sql/database.sql di Supabase.`;
    throw new Error(referenceLoadError);
  }
  referenceLoadError = '';
}

async function loadAssets() {
  assetTableBody.innerHTML = '<tr><td class="table-message" colspan="10"><span class="loading-mark"></span>Memuat data aset...</td></tr>';
  try {
    assets = await backendApi('/api/aset-penyusutan');
    renderAssets();
    renderDashboard();
    renderReports();
  } catch (error) {
    const message = friendlyError(error);
    assetTableBody.innerHTML = `<tr><td class="table-message" colspan="10">${escapeHtml(message)}</td></tr>`;
    document.querySelector('#result-count').textContent = 'Data gagal dimuat';
    showToast(message, true);
  }
}

async function loadAccounts() {
  accountTableBody.innerHTML = '<tr><td class="table-message" colspan="6"><span class="loading-mark"></span>Memuat akun...</td></tr>';
  try {
    accounts = await api('/akun?select=id_akun,kode_akun,nama_akun,jenis_akun,saldo_normal,is_aktif&order=kode_akun.asc');
    renderAccounts();
  } catch (error) {
    const message = /PGRST205|42P01|schema cache|public\.akun/i.test(error.message || '')
      ? 'Tabel akun belum tersedia. Jalankan backend/sql/database.sql di Supabase SQL Editor.'
      : friendlyError(error);
    accountTableBody.innerHTML = `<tr><td class="table-message" colspan="6">${escapeHtml(message)}</td></tr>`;
    document.querySelector('#account-result-count').textContent = 'Akun gagal dimuat';
  }
}

function getFilteredAccounts() {
  const query = accountSearchInput.value.trim().toLocaleLowerCase('id-ID');
  const selectedType = accountTypeFilter.value;
  return accounts.filter((account) => (!selectedType || account.jenis_akun === selectedType) && [
    account.kode_akun,
    account.nama_akun,
    account.jenis_akun,
    account.saldo_normal,
  ].some((value) => String(value || '').toLocaleLowerCase('id-ID').includes(query)));
}

function renderAccounts() {
  const filteredAccounts = getFilteredAccounts();
  if (!filteredAccounts.length) {
    const message = accounts.length ? 'Tidak ada akun yang sesuai dengan pencarian.' : 'Belum ada data akun.';
    accountTableBody.innerHTML = `<tr><td class="table-message" colspan="6">${escapeHtml(message)}</td></tr>`;
  } else {
    accountTableBody.innerHTML = filteredAccounts.map((account) => `<tr>
      <td class="account-code">${escapeHtml(account.kode_akun)}</td>
      <td><div class="asset-name">${escapeHtml(account.nama_akun)}</div></td>
      <td>${escapeHtml(account.jenis_akun)}</td>
      <td>${escapeHtml(account.saldo_normal)}</td>
      <td><span class="account-status ${account.is_aktif ? 'is-active' : 'is-inactive'}">${account.is_aktif ? 'Aktif' : 'Nonaktif'}</span></td>
      <td><div class="row-actions">
        <button class="row-button" type="button" data-account-action="edit" data-id="${account.id_akun}" aria-label="Edit ${escapeHtml(account.nama_akun)}" title="Edit akun">✎</button>
        <button class="account-toggle-button" type="button" data-account-action="toggle" data-id="${account.id_akun}">${account.is_aktif ? 'Nonaktifkan' : 'Aktifkan'}</button>
      </div></td>
    </tr>`).join('');
  }
  document.querySelector('#account-result-count').textContent = `${filteredAccounts.length} dari ${accounts.length} akun`;
}

function openAccountDialog(account = null) {
  editingAccountId = account?.id_akun ?? null;
  accountForm.reset();
  document.querySelector('#account-form-error').hidden = true;
  document.querySelector('#account-form-error').textContent = '';
  document.querySelector('#account-dialog-kicker').textContent = account ? 'UBAH AKUN' : 'AKUN BARU';
  document.querySelector('#account-dialog-title').textContent = account ? 'Edit akun' : 'Tambah akun';
  document.querySelector('#save-account-label').textContent = account ? 'Simpan perubahan' : 'Simpan akun';
  if (account) {
    accountForm.elements.kode_akun.value = account.kode_akun;
    accountForm.elements.nama_akun.value = account.nama_akun;
    accountForm.elements.jenis_akun.value = account.jenis_akun;
    accountForm.elements.saldo_normal.value = account.saldo_normal;
    accountForm.elements.is_aktif.checked = account.is_aktif;
  }
  accountDialog.showModal();
  accountForm.elements.kode_akun.focus();
}

async function submitAccount(event) {
  event.preventDefault();
  const accountFormError = document.querySelector('#account-form-error');
  if (!accountForm.reportValidity()) return;
  const payload = {
    kode_akun: accountForm.elements.kode_akun.value.trim(),
    nama_akun: accountForm.elements.nama_akun.value.trim(),
    jenis_akun: accountForm.elements.jenis_akun.value,
    saldo_normal: accountForm.elements.saldo_normal.value,
    is_aktif: accountForm.elements.is_aktif.checked,
    updated_at: new Date().toISOString(),
  };
  const saveButton = document.querySelector('#save-account-button');
  saveButton.disabled = true;
  accountFormError.hidden = true;
  try {
    await api(editingAccountId ? `/akun?id_akun=eq.${editingAccountId}` : '/akun', {
      method: editingAccountId ? 'PATCH' : 'POST',
      body: JSON.stringify(payload),
    });
    accountDialog.close();
    showToast(editingAccountId ? 'Perubahan akun berhasil disimpan.' : 'Akun berhasil ditambahkan.');
    await loadAccounts();
  } catch (error) {
    accountFormError.textContent = error.message || 'Gagal menyimpan akun.';
    accountFormError.hidden = false;
  } finally {
    saveButton.disabled = false;
  }
}

async function toggleAccountStatus(id) {
  const account = accounts.find((item) => String(item.id_akun) === String(id));
  if (!account) return;
  const nextStatus = !account.is_aktif;
  const action = nextStatus ? 'Aktifkan' : 'Nonaktifkan';
  if (!window.confirm(`${action} akun ${account.kode_akun} · ${account.nama_akun}?`)) return;
  try {
    await api(`/akun?id_akun=eq.${id}`, {
      method: 'PATCH',
      body: JSON.stringify({ is_aktif: nextStatus, updated_at: new Date().toISOString() }),
    });
    showToast(`Akun ${nextStatus ? 'diaktifkan' : 'dinonaktifkan'}.`);
    await loadAccounts();
  } catch (error) {
    showToast(error.message || 'Gagal mengubah status akun.', true);
  }
}

async function loadOpeningBalancePage() {
  try {
    const [accountRows, journalRows] = await Promise.all([
      api('/akun?select=id_akun,kode_akun,nama_akun,jenis_akun,saldo_normal,is_aktif&order=kode_akun.asc'),
      api('/jurnal?select=id_jurnal,nomor_jurnal,tanggal_jurnal,jenis_jurnal,jurnal_detail(akun_id,posisi,jumlah)&order=tanggal_jurnal.asc'),
    ]);
    openingBalanceAccounts = accountRows;
    openingBalanceJournals = journalRows;
    openingBalanceLoadError = '';
    renderOpeningBalancePage();
  } catch (error) {
    openingBalanceLoadError = /akun|jurnal|schema cache|PGRST205|42P01/i.test(error.message || '')
      ? 'Jalankan backend/sql/database.sql di Supabase sebelum mengisi saldo awal.'
      : error.message || 'Data saldo awal gagal dimuat.';
    renderOpeningBalancePage();
  }
}

function renderOpeningBalancePage() {
  const existingJournal = openingBalanceJournals.find((journal) => journal.jenis_jurnal === 'Saldo Awal');
  if (openingBalanceLoadError) {
    openingBalanceBody.innerHTML = `<tr><td class="table-message" colspan="6">${escapeHtml(openingBalanceLoadError)}</td></tr>`;
    document.querySelector('#opening-balance-account-count').textContent = 'Akun gagal dimuat';
    document.querySelector('#opening-balance-help').textContent = openingBalanceLoadError;
    document.querySelector('#opening-balance-state').textContent = 'Belum tersedia';
    document.querySelector('#opening-balance-state').className = 'journal-balance is-error';
    document.querySelector('#save-opening-balance-button').disabled = true;
    return;
  }

  const existingLines = new Map((existingJournal?.jurnal_detail || []).map((line) => [String(line.akun_id), line]));
  const firstTransaction = openingBalanceJournals
    .filter((journal) => journal.jenis_jurnal !== 'Saldo Awal')
    .sort((left, right) => left.tanggal_jurnal.localeCompare(right.tanggal_jurnal))[0];

  if (existingJournal) {
    openingBalanceDateInput.value = existingJournal.tanggal_jurnal;
    openingBalanceDateInput.disabled = true;
    document.querySelector('#opening-balance-help').textContent = `Saldo awal sudah dicatat sebagai ${existingJournal.nomor_jurnal}. Jurnal ini tidak dapat ditimpa.`;
  } else {
    openingBalanceDateInput.disabled = false;
    if (!openingBalanceDateInput.value) {
      const suggestedDate = firstTransaction
        ? new Date(`${firstTransaction.tanggal_jurnal}T00:00:00`)
        : new Date(new Date().getFullYear(), 0, 1);
      if (firstTransaction) suggestedDate.setDate(suggestedDate.getDate() - 1);
      openingBalanceDateInput.value = `${suggestedDate.getFullYear()}-${String(suggestedDate.getMonth() + 1).padStart(2, '0')}-${String(suggestedDate.getDate()).padStart(2, '0')}`;
    }
  }

  if (!existingJournal && firstTransaction) {
    document.querySelector('#opening-balance-help').textContent = `Tanggal harus sebelum transaksi pertama (${dateFormatter.format(new Date(`${firstTransaction.tanggal_jurnal}T00:00:00`))}). Isi saldo sesuai neraca awal; saldo nol boleh dikosongkan.`;
  }

  if (!openingBalanceAccounts.length) {
    openingBalanceBody.innerHTML = '<tr><td class="table-message" colspan="6">Belum ada akun. Tambahkan akun aktif terlebih dahulu.</td></tr>';
  } else {
    openingBalanceBody.innerHTML = openingBalanceAccounts.map((account) => {
      const existingLine = existingLines.get(String(account.id_akun));
      const inactive = !account.is_aktif && !existingLine;
      return `<tr>
        <td class="account-code">${escapeHtml(account.kode_akun)}</td>
        <td><div class="asset-name">${escapeHtml(account.nama_akun)}</div></td>
        <td>${escapeHtml(account.jenis_akun)}</td>
        <td><span class="account-normal-balance">${escapeHtml(existingLine?.posisi || account.saldo_normal)}</span></td>
        <td><span class="account-status ${account.is_aktif ? 'is-active' : 'is-inactive'}">${account.is_aktif ? 'Aktif' : 'Nonaktif'}</span></td>
        <td class="opening-amount-cell"><span>Rp</span><input class="opening-balance-input" type="number" min="0" step="0.01" inputmode="decimal" data-account-id="${account.id_akun}" data-position="${escapeHtml(existingLine?.posisi || account.saldo_normal)}" value="${existingLine ? Number(existingLine.jumlah) : ''}" placeholder="0,00" aria-label="Saldo awal ${escapeHtml(account.nama_akun)}" ${existingJournal || inactive ? 'disabled' : ''}></td>
      </tr>`;
    }).join('');
  }
  document.querySelector('#opening-balance-account-count').textContent = `${openingBalanceAccounts.length} akun`;
  updateOpeningBalanceTotals(existingJournal);
}

function updateOpeningBalanceTotals(existingJournal = null) {
  const amounts = [...openingBalanceBody.querySelectorAll('.opening-balance-input')].map((input) => ({
    position: input.dataset.position,
    amount: Number(input.value || 0),
  }));
  const debitTotal = Math.round(amounts.reduce((sum, line) => sum + (line.position === 'Debit' ? line.amount : 0), 0) * 100) / 100;
  const creditTotal = Math.round(amounts.reduce((sum, line) => sum + (line.position === 'Kredit' ? line.amount : 0), 0) * 100) / 100;
  const isBalanced = debitTotal > 0 && debitTotal === creditTotal;
  const state = document.querySelector('#opening-balance-state');
  document.querySelector('#opening-debit-total').textContent = rupiah.format(debitTotal);
  document.querySelector('#opening-credit-total').textContent = rupiah.format(creditTotal);
  state.classList.remove('is-error', 'is-balanced', 'is-unbalanced', 'is-posted');

  if (existingJournal) {
    state.textContent = 'Sudah dicatat';
    state.classList.add('is-posted');
  } else if (!debitTotal && !creditTotal) {
    state.textContent = 'Isi saldo akun untuk memeriksa keseimbangan';
    state.classList.add('is-error');
  } else if (isBalanced) {
    state.textContent = 'Seimbang';
    state.classList.add('is-balanced');
  } else {
    state.textContent = 'Total debit dan kredit harus sama';
    state.classList.add('is-unbalanced');
  }
  document.querySelector('#save-opening-balance-button').disabled = Boolean(existingJournal) || !isBalanced;
}

async function submitOpeningBalance(event) {
  event.preventDefault();
  const errorMessage = document.querySelector('#opening-balance-error');
  if (!openingBalanceForm.reportValidity()) return;
  const lines = [...openingBalanceBody.querySelectorAll('.opening-balance-input')]
    .map((input) => ({
      akun_id: Number(input.dataset.accountId),
      posisi: input.dataset.position,
      jumlah: Number(input.value || 0),
    }))
    .filter((line) => line.jumlah > 0);
  if (!lines.length) return;
  if (!window.confirm('Simpan saldo awal? Jurnal saldo awal hanya dapat dicatat satu kali.')) return;

  const button = document.querySelector('#save-opening-balance-button');
  button.disabled = true;
  errorMessage.hidden = true;
  try {
    await api('/rpc/catat_saldo_awal', {
      method: 'POST',
      body: JSON.stringify({ p_tanggal: openingBalanceDateInput.value, p_baris: lines }),
    });
    showToast('Saldo awal berhasil dicatat.');
    await loadOpeningBalancePage();
  } catch (error) {
    errorMessage.textContent = error.message || 'Gagal mencatat saldo awal.';
    errorMessage.hidden = false;
    button.disabled = false;
  }
}

async function loadAcquisitionPage() {
  const tableBody = document.querySelector('#acquisition-journal-table-body');
  tableBody.innerHTML = '<tr><td class="table-message" colspan="6"><span class="loading-mark"></span>Memuat jurnal perolehan...</td></tr>';
  try {
    if (!references.kategori.length || !references.lokasi.length || !references.kondisi.length) {
      await loadReferences();
    }
    const [assetRows, accountRows, journalRows] = await Promise.all([
      api('/aset?select=id_aset,nama_aset,tanggal_pembelian,harga_perolehan&order=tanggal_pembelian.asc'),
      api('/akun?select=id_akun,kode_akun,nama_akun,jenis_akun,saldo_normal,is_aktif&is_aktif=eq.true&order=kode_akun.asc'),
      api('/jurnal?select=id_jurnal,nomor_jurnal,tanggal_jurnal,id_aset,deskripsi,aset(nama_aset),jurnal_detail(posisi,jumlah,keterangan,akun(kode_akun,nama_akun))&jenis_jurnal=eq.Perolehan%20Aset&order=tanggal_jurnal.desc'),
    ]);
    acquisitionAssets = assetRows.filter((asset) => !journalRows.some((journal) => String(journal.id_aset) === String(asset.id_aset)));
    acquisitionAccounts = accountRows;
    acquisitionJournals = journalRows;
    renderAcquisitionPage();
  } catch (error) {
    const message = /akun|jurnal|schema cache|PGRST205|42P01/i.test(error.message || '')
      ? 'Tabel akun atau jurnal belum tersedia. Jalankan backend/sql/database.sql di Supabase SQL Editor.'
      : friendlyError(error);
    tableBody.innerHTML = `<tr><td class="table-message" colspan="6">${escapeHtml(message)}</td></tr>`;
    document.querySelector('#acquisition-journal-result-count').textContent = 'Jurnal gagal dimuat';
    document.querySelector('#post-acquisition-journal-button').disabled = true;
  }
  const [configurationResult, transactionsResult] = await Promise.allSettled([
    backendApi('/api/perolehan-konfigurasi'),
    backendApi('/api/perolehan-riwayat'),
  ]);
  if (configurationResult.status === 'fulfilled') {
    acquisitionConfiguration = configurationResult.value;
    renderAcquisitionRpcForms();
  } else {
    acquisitionConfiguration = null;
    document.querySelector('#acquisition-config-table-body').innerHTML =
      `<tr><td class="table-message" colspan="4">${escapeHtml(configurationResult.reason?.message || 'Konfigurasi gagal dimuat.')}</td></tr>`;
    renderAcquisitionRpcForms();
    acquisitionConfigStatus.textContent =
      `Konfigurasi akun perolehan gagal dimuat: ${configurationResult.reason?.message || 'layanan tidak tersedia'}`;
    acquisitionConfigStatus.classList.add('is-error');
  }
  if (transactionsResult.status === 'fulfilled') {
    acquisitionTransactions = transactionsResult.value;
    renderAcquisitionTransactionHistory();
  } else {
    acquisitionTransactions = [];
    document.querySelector('#acquisition-transaction-history-body').innerHTML =
      `<tr><td class="table-message" colspan="7">${escapeHtml(transactionsResult.reason?.message || 'Riwayat transaksi gagal dimuat.')}</td></tr>`;
    document.querySelector('#acquisition-transaction-history-count').textContent = 'Riwayat gagal dimuat';
  }
  renderAcquisitionProcessActions();
  await Promise.all([loadAllocationPage(), loadAdvanceTransferTransactions()]);
}

function fillAcquisitionSelect(select, rows, idKey, labelBuilder, placeholder) {
  const selected = select.value;
  select.replaceChildren(new Option(placeholder, ''));
  for (const row of rows) {
    select.add(new Option(labelBuilder(row), String(row[idKey])));
  }
  if ([...select.options].some((option) => option.value === selected)) select.value = selected;
  select.disabled = rows.length === 0;
}

function acquisitionSourceAccounts(advanceOnly = false) {
  return acquisitionAccounts.filter((account) => {
    if (account.is_aktif !== true) return false;
    const isCash = account.kode_akun === '1101'
      && account.saldo_normal === 'Debit'
      && account.jenis_akun === 'Aset'
      && account.nama_akun.trim().toLocaleLowerCase('id-ID') === 'kas';
    const isBank = account.kode_akun === '1102'
      && account.saldo_normal === 'Debit'
      && account.jenis_akun === 'Aset'
      && account.nama_akun.trim().toLocaleLowerCase('id-ID') === 'bank';
    const isTradePayable = account.kode_akun === '2101'
      && account.saldo_normal === 'Kredit'
      && account.jenis_akun === 'Liabilitas'
      && account.nama_akun.trim().toLocaleLowerCase('id-ID') === 'utang usaha';
    return advanceOnly ? isCash || isBank : isCash || isBank || isTradePayable;
  });
}

function acquireMappingForCategory(categoryId) {
  return (acquisitionConfiguration?.pemetaan || []).find(
    (mapping) => String(mapping.id_kategori) === String(categoryId),
  );
}

function renderAcquisitionRpcForms() {
  const directForm = directAcquisitionForm;
  const categorySelects = [
    directForm.elements.kategori_id,
    ...document.querySelectorAll('[data-new-asset-category]'),
  ];
  for (const select of categorySelects) {
    fillAcquisitionSelect(
      select,
      references.kategori,
      'id_kategori',
      (row) => row.nama_kategori,
      'Pilih kategori',
    );
  }
  const locationSelects = [
    directForm.elements.lokasi_id,
    ...document.querySelectorAll('[data-new-asset-location]'),
  ];
  for (const select of locationSelects) {
    fillAcquisitionSelect(select, references.lokasi, 'id_lokasi', (row) => row.nama_lokasi, 'Pilih lokasi');
  }
  const conditionSelects = [
    directForm.elements.kondisi_id,
    ...document.querySelectorAll('[data-new-asset-condition]'),
  ];
  for (const select of conditionSelects) {
    fillAcquisitionSelect(select, references.kondisi, 'id_kondisi', (row) => row.nama_kondisi, 'Pilih kondisi');
  }

  const sourceAccounts = acquisitionSourceAccounts();
  const advanceAccounts = acquisitionSourceAccounts(true);
  for (const select of [
    directForm.elements.akun_sumber_id,
    pendingAcquisitionForm.elements.akun_sumber_id,
    advanceAcquisitionForm.elements.akun_sumber_id,
    acquisitionActionForm.elements.akun_sumber_baru_id,
  ]) {
    const rows = select === advanceAcquisitionForm.elements.akun_sumber_id ? advanceAccounts : sourceAccounts;
    fillAcquisitionSelect(
      select,
      rows,
      'id_akun',
      (account) => `${account.kode_akun} · ${account.nama_akun}`,
      'Pilih akun sumber',
    );
  }

  const configurationErrors = [];
  const settings = acquisitionConfiguration?.pengaturan;
  if (!settings) {
    configurationErrors.push('akun penampung dan akun uang muka belum dikonfigurasi');
  } else {
    if (!settings.akun_penampung || settings.akun_penampung.is_aktif !== true
        || settings.akun_penampung.jenis_akun !== 'Aset'
        || settings.akun_penampung.saldo_normal !== 'Debit') {
      configurationErrors.push('akun penampung belum valid atau tidak aktif');
    }
    if (!settings.akun_uang_muka || settings.akun_uang_muka.is_aktif !== true
        || settings.akun_uang_muka.jenis_akun !== 'Aset'
        || settings.akun_uang_muka.saldo_normal !== 'Debit') {
      configurationErrors.push('akun uang muka belum valid atau tidak aktif');
    }
  }
  const missingCategories = acquisitionConfiguration?.kategori_belum_dipetakan || references.kategori;
  if (missingCategories.length) {
    configurationErrors.push(`pemetaan akun aset belum lengkap (${missingCategories.length} kategori)`);
  }
  const invalidMapping = (acquisitionConfiguration?.pemetaan || []).some((mapping) =>
    !mapping.akun || mapping.akun.is_aktif !== true
      || mapping.akun.jenis_akun !== 'Aset'
      || mapping.akun.saldo_normal !== 'Debit',
  );
  if (invalidMapping) configurationErrors.push('ada pemetaan akun aset yang tidak aktif atau bukan akun aset debit');

  acquisitionConfigStatus.textContent = configurationErrors.length
    ? `Konfigurasi perolehan belum lengkap: ${configurationErrors.join('; ')}. Atur tabel pengaturan_perolehan dan pemetaan_akun_aset melalui prosedur administrasi database yang berwenang.`
    : `Konfigurasi siap: penampung ${settings.akun_penampung.kode_akun} · ${settings.akun_penampung.nama_akun}; uang muka ${settings.akun_uang_muka.kode_akun} · ${settings.akun_uang_muka.nama_akun}; pemetaan akun aset tersedia untuk seluruh kategori.`;
  acquisitionConfigStatus.classList.toggle('is-error', configurationErrors.length > 0);
  const configRows = [];
  if (settings) {
    for (const [label, account] of [
      ['Akun penampung', settings.akun_penampung],
      ['Akun uang muka', settings.akun_uang_muka],
    ]) {
      configRows.push(`<tr><td>${label}</td><td>—</td><td>${account ? `${escapeHtml(account.kode_akun)} · ${escapeHtml(account.nama_akun)}` : 'Belum dikonfigurasi'}</td><td>${account?.is_aktif ? 'Aktif' : 'Tidak tersedia / nonaktif'}</td></tr>`);
    }
  } else {
    configRows.push('<tr><td>Akun penampung / uang muka</td><td>—</td><td>Belum dikonfigurasi</td><td>Belum tersedia</td></tr>');
  }
  for (const mapping of acquisitionConfiguration?.pemetaan || []) {
    const account = mapping.akun;
    configRows.push(`<tr><td>Akun aset tetap</td><td>${escapeHtml(mapping.kategori?.nama_kategori || `Kategori #${mapping.id_kategori}`)}</td><td>${account ? `${escapeHtml(account.kode_akun)} · ${escapeHtml(account.nama_akun)}` : 'Akun tidak ditemukan'}</td><td>${account?.is_aktif ? 'Aktif' : 'Tidak tersedia / nonaktif'}</td></tr>`);
  }
  for (const category of acquisitionConfiguration?.kategori_belum_dipetakan || []) {
    configRows.push(`<tr><td>Akun aset tetap</td><td>${escapeHtml(category.nama_kategori)}</td><td>Belum dipetakan</td><td>Perlu konfigurasi</td></tr>`);
  }
  document.querySelector('#acquisition-config-table-body').innerHTML = configRows.length
    ? configRows.join('')
    : '<tr><td class="table-message" colspan="4">Belum ada data konfigurasi.</td></tr>';

  const settingsReady = Boolean(settings
    && settings.akun_penampung?.is_aktif === true
    && settings.akun_penampung.jenis_akun === 'Aset'
    && settings.akun_penampung.saldo_normal === 'Debit'
    && settings.akun_uang_muka?.is_aktif === true
    && settings.akun_uang_muka.jenis_akun === 'Aset'
    && settings.akun_uang_muka.saldo_normal === 'Debit'
    && String(settings.akun_penampung_id) !== String(settings.akun_uang_muka_id)
  );
  pendingAcquisitionForm.querySelector('button[type="submit"]').disabled = !settingsReady || !sourceAccounts.length;
  advanceAcquisitionForm.querySelector('button[type="submit"]').disabled = !settingsReady || !advanceAccounts.length;
  directAcquisitionForm.querySelector('button[type="submit"]').disabled =
    !sourceAccounts.length || !references.kategori.length || !references.lokasi.length || !references.kondisi.length;

  for (const form of [directAcquisitionForm, pendingAcquisitionForm, advanceAcquisitionForm]) {
    for (const field of form.querySelectorAll('input[type="date"]')) {
      if (!field.value && field.required) field.value = localISODate();
    }
  }
  updateAcquisitionActionFields();
}

function renderAcquisitionTransactionHistory() {
  const body = document.querySelector('#acquisition-transaction-history-body');
  const count = document.querySelector('#acquisition-transaction-history-count');
  if (!acquisitionTransactions.length) {
    body.innerHTML = '<tr><td class="table-message" colspan="7">Belum ada transaksi perolehan melalui RPC.</td></tr>';
    count.textContent = '0 transaksi';
    return;
  }
  body.innerHTML = acquisitionTransactions.map((transaction) => {
    const journalText = (transaction.jurnal_terkait || []).map((journal) =>
      `${escapeHtml(journal.nomor_jurnal || `#${journal.id_jurnal}`)} · ${escapeHtml(journal.tanggal_jurnal)} · ${escapeHtml(journal.jenis_jurnal)}`,
    ).join('<br>');
    return `<tr>
      <td>#${escapeHtml(transaction.id_perolehan)}<br><span class="muted-cell">${escapeHtml(transaction.jenis_awal.replace(/_/g, ' '))}</span></td>
      <td>${escapeHtml(transaction.tanggal_transaksi)}</td>
      <td>${escapeHtml(transaction.status.replace(/_/g, ' '))}</td>
      <td class="align-right">${escapeHtml(rupiah.format(Number(transaction.nilai_awal)))}</td>
      <td class="align-right">${escapeHtml(rupiah.format(Number(transaction.nilai_dialokasikan)))}</td>
      <td class="align-right">${escapeHtml(rupiah.format(Number(transaction.saldo_belum_dialokasikan)))}</td>
      <td>${journalText || '—'}</td>
    </tr>`;
  }).join('');
  count.textContent = `${acquisitionTransactions.length} transaksi`;
}

function renderAcquisitionProcessActions() {
  const transferSelect = advanceTransferForm.elements.id_perolehan;
  const actionSelect = acquisitionActionForm.elements.id_perolehan;
  const priorTransferId = transferSelect.value;
  const priorActionId = actionSelect.value;
  const transferRows = acquisitionTransactions.filter((transaction) =>
    transaction.jenis_awal === 'UANG_MUKA'
    && ['MENUNGGU_PENERIMAAN', 'SEBAGIAN_DIPINDAHKAN'].includes(transaction.status)
    && Number(transaction.saldo_uang_muka) > 0,
  );
  const actionRows = acquisitionTransactions.filter((transaction) =>
    ['BARANG_DITERIMA_TERTUNDA', 'UANG_MUKA'].includes(transaction.jenis_awal)
    && !['DIBATALKAN', 'SEBAGIAN_DIBATALKAN'].includes(transaction.status)
    && Number(transaction.saldo_belum_dialokasikan) > 0,
  );
  fillAcquisitionSelect(transferSelect, transferRows, 'id_perolehan', (transaction) =>
    `#${transaction.id_perolehan} · ${transaction.status.replace(/_/g, ' ')} · saldo uang muka ${rupiah.format(Number(transaction.saldo_uang_muka))}`,
  'Tidak ada uang muka yang dapat dipindahkan');
  fillAcquisitionSelect(actionSelect, actionRows, 'id_perolehan', (transaction) =>
    `#${transaction.id_perolehan} · ${transaction.jenis_awal.replace(/_/g, ' ')} · saldo ${rupiah.format(Number(transaction.saldo_belum_dialokasikan))}`,
  'Tidak ada transaksi yang dapat ditindaklanjuti');
  if ([...transferSelect.options].some((option) => option.value === priorTransferId)) transferSelect.value = priorTransferId;
  if ([...actionSelect.options].some((option) => option.value === priorActionId)) actionSelect.value = priorActionId;
  updateAdvanceTransferFields();
  updateAcquisitionActionFields();
}

function selectedWorkflowTransaction(select) {
  return acquisitionTransactions.find(
    (transaction) => String(transaction.id_perolehan) === String(select.value),
  );
}

function updateAdvanceTransferFields() {
  const select = advanceTransferForm.elements.id_perolehan;
  const transaction = selectedWorkflowTransaction(select);
  const dateInput = advanceTransferForm.elements.tanggal_pemindahan;
  const amountInput = advanceTransferForm.elements.nilai_pemindahan;
  dateInput.min = transaction?.tanggal_jurnal_terakhir || '';
  amountInput.max = transaction ? String(Number(transaction.saldo_uang_muka)) : '';
  if (transaction && (!isValidISODate(dateInput.value) || dateInput.value < dateInput.min)) {
    dateInput.value = dateInput.min;
  }
  if (transaction) {
    document.querySelector('#advance-transfer-error').hidden = true;
    document.querySelector('#advance-transfer-summary').textContent =
      `Nilai awal ${rupiah.format(Number(transaction.nilai_awal))} · saldo uang muka tersedia ${rupiah.format(Number(transaction.saldo_uang_muka))} · saldo penampung ${rupiah.format(Number(transaction.saldo_penampung))}. Pemindahan tidak boleh melebihi saldo uang muka.`;
  } else {
    document.querySelector('#advance-transfer-summary').textContent =
      'Pilih transaksi untuk melihat saldo uang muka tersedia.';
  }
}

function updateAcquisitionActionFields() {
  const transaction = selectedWorkflowTransaction(acquisitionActionForm.elements.id_perolehan);
  const correctionFields = document.querySelector('[data-correction-fields]');
  const advanceField = document.querySelector('.acquisition-advance-correction-field');
  const action = acquisitionActionForm.elements.jenis_tindakan.value;
  const isCorrection = action === 'KOREKSI';
  const isAdvance = transaction?.jenis_awal === 'UANG_MUKA';
  if (transaction
      && acquisitionActionForm.dataset.correctionTransaction !== String(transaction.id_perolehan)) {
    acquisitionActionForm.elements.nilai_penampung_baru.value =
      Number(transaction.saldo_penampung).toFixed(2);
    acquisitionActionForm.elements.nilai_uang_muka_baru.value =
      Number(transaction.saldo_uang_muka).toFixed(2);
    acquisitionActionForm.dataset.correctionTransaction = String(transaction.id_perolehan);
  }
  correctionFields.hidden = !isCorrection;
  advanceField.hidden = !isCorrection || !isAdvance;
  acquisitionActionForm.elements.akun_sumber_baru_id.required = isCorrection;
  acquisitionActionForm.elements.nilai_penampung_baru.required = isCorrection;
  acquisitionActionForm.elements.nilai_uang_muka_baru.required = isCorrection && isAdvance;
  const dateInput = acquisitionActionForm.elements.tanggal_tindakan;
  dateInput.min = transaction?.tanggal_jurnal_terakhir || '';
  if (transaction && (!isValidISODate(dateInput.value) || dateInput.value < dateInput.min)) {
    dateInput.value = dateInput.min;
  }
  const summary = document.querySelector('#acquisition-action-summary');
  if (!transaction) {
    summary.textContent = 'Pilih transaksi untuk melihat saldo yang masih dapat ditindaklanjuti. Transaksi langsung tidak dapat diproses RPC6.';
    return;
  }
  summary.textContent = `${transaction.jenis_awal.replace(/_/g, ' ')} · ${transaction.status.replace(/_/g, ' ')} · saldo penampung ${rupiah.format(Number(transaction.saldo_penampung))} · saldo uang muka ${rupiah.format(Number(transaction.saldo_uang_muka))} · total belum dialokasikan ${rupiah.format(Number(transaction.saldo_belum_dialokasikan))}. Koreksi hanya memproses saldo belum dialokasikan; jurnal dan alokasi terdahulu dipertahankan.`;
  if (isCorrection) {
    if (acquisitionActionForm.elements.nilai_penampung_baru.value === '') {
      acquisitionActionForm.elements.nilai_penampung_baru.value = Number(transaction.saldo_penampung).toFixed(2);
    }
    if (isAdvance && acquisitionActionForm.elements.nilai_uang_muka_baru.value === '') {
      acquisitionActionForm.elements.nilai_uang_muka_baru.value = Number(transaction.saldo_uang_muka).toFixed(2);
    }
  }
}

async function loadAdvanceTransferTransactions() {
  try {
    const transactions = await backendApi('/api/perolehan-menunggu-pemindahan');
    const transferSelect = advanceTransferForm.elements.id_perolehan;
    const priorId = transferSelect.value;
    fillAcquisitionSelect(transferSelect, transactions, 'id_perolehan', (transaction) =>
      `#${transaction.id_perolehan} · ${transaction.status.replace(/_/g, ' ')} · ${rupiah.format(Number(transaction.nilai_awal))}`,
    'Tidak ada uang muka yang dapat dipindahkan');
    if ([...transferSelect.options].some((option) => option.value === priorId)) transferSelect.value = priorId;
    updateAdvanceTransferFields();
  } catch (error) {
    advanceTransferForm.elements.id_perolehan.replaceChildren(
      new Option(error.message || 'Uang muka gagal dimuat', ''),
    );
    advanceTransferForm.elements.id_perolehan.disabled = true;
    document.querySelector('#advance-transfer-error').textContent =
      error.message || 'Gagal memuat transaksi uang muka.';
    document.querySelector('#advance-transfer-error').hidden = false;
  }
}

function idempotencyEnvelope(formKey, payload) {
  const fingerprint = JSON.stringify(payload);
  const previous = acquisitionIdempotency.get(formKey);
  const key = previous && previous.fingerprint === fingerprint ? previous.key : createUuid();
  acquisitionIdempotency.set(formKey, { fingerprint, key });
  return { p_kunci_idempotensi: key, p_payload: payload };
}

async function submitAcquisitionRpc(event, form, formKey, endpoint, payloadBuilder, errorId, successMessage) {
  event.preventDefault();
  const errorMessage = document.querySelector(errorId);
  errorMessage.hidden = true;
  if (!form.reportValidity()) return;

  let payload;
  const button = form.querySelector('button[type="submit"]');
  const wasDisabled = button?.disabled || false;
  let succeeded = false;
  try {
    payload = payloadBuilder(form);
    const envelope = idempotencyEnvelope(formKey, payload);
    if (button) button.disabled = true;
    const result = await backendApi(endpoint, {
      method: 'POST',
      body: JSON.stringify(envelope),
    });
    acquisitionIdempotency.delete(formKey);
    succeeded = true;
    form.reset();
    showToast(`${successMessage}${result?.nomor_jurnal ? ` · ${result.nomor_jurnal}` : ''}`);
    await loadAssets();
    await loadAcquisitionPage();
  } catch (error) {
    errorMessage.textContent = error.message || 'Transaksi perolehan gagal disimpan.';
    errorMessage.hidden = false;
  } finally {
    if (button && !succeeded) button.disabled = wasDisabled;
  }
}

function optionalFormText(form, name) {
  return form.elements[name].value.trim() || null;
}

function buildDirectAcquisitionPayload(form) {
  const payload = {
    nama_aset: form.elements.nama_aset.value.trim(),
    kategori_id: Number(form.elements.kategori_id.value),
    lokasi_id: Number(form.elements.lokasi_id.value),
    kondisi_id: Number(form.elements.kondisi_id.value),
    tanggal_pembelian: form.elements.tanggal_pembelian.value,
    harga_perolehan: Number(form.elements.harga_perolehan.value),
    umur_manfaat_tahun: Number(form.elements.umur_manfaat_tahun.value),
    nilai_residu: Number(form.elements.nilai_residu.value),
    akun_sumber_id: Number(form.elements.akun_sumber_id.value),
    tanggal_siap_digunakan: form.elements.tanggal_siap_digunakan.value || null,
    pemasok_referensi: optionalFormText(form, 'pemasok_referensi'),
    nomor_bukti: optionalFormText(form, 'nomor_bukti'),
  };
  const mapping = acquireMappingForCategory(payload.kategori_id);
  if (!mapping?.akun || mapping.akun.is_aktif !== true
      || mapping.akun.jenis_akun !== 'Aset' || mapping.akun.saldo_normal !== 'Debit') {
    throw new Error('Kategori ini belum memiliki pemetaan akun aset tetap yang aktif dan valid.');
  }
  if (!isValidISODate(payload.tanggal_pembelian)
      || (payload.tanggal_siap_digunakan
        && (!isValidISODate(payload.tanggal_siap_digunakan)
          || payload.tanggal_siap_digunakan < payload.tanggal_pembelian))) {
    throw new Error('Tanggal pembelian atau tanggal siap digunakan tidak valid.');
  }
  if (!Number.isInteger(payload.umur_manfaat_tahun)
      || payload.umur_manfaat_tahun < 1 || payload.umur_manfaat_tahun > 100) {
    throw new Error('Umur manfaat harus bilangan bulat antara 1 dan 100 tahun.');
  }
  if (!Number.isFinite(payload.nilai_residu)
      || payload.nilai_residu < 0
      || payload.nilai_residu > payload.harga_perolehan) {
    throw new Error('Nilai residu harus antara nol dan harga perolehan.');
  }
  return payload;
}

function buildPendingAcquisitionPayload(form) {
  const payload = {
    tanggal_transaksi: form.elements.tanggal_transaksi.value,
    nilai_transaksi: Number(form.elements.nilai_transaksi.value),
    akun_sumber_id: Number(form.elements.akun_sumber_id.value),
    pemasok_referensi: optionalFormText(form, 'pemasok_referensi'),
    nomor_bukti: optionalFormText(form, 'nomor_bukti'),
  };
  if (!isValidISODate(payload.tanggal_transaksi)
      || !Number.isSafeInteger(payload.akun_sumber_id)
      || payload.akun_sumber_id <= 0
      || !Number.isFinite(payload.nilai_transaksi)
      || payload.nilai_transaksi <= 0
      || Math.abs(payload.nilai_transaksi * 100 - Math.round(payload.nilai_transaksi * 100)) >= 1e-7) {
    throw new Error('Tanggal, nilai transaksi, atau akun sumber belum valid.');
  }
  return payload;
}

function buildAdvanceAcquisitionPayload(form) {
  const payload = buildPendingAcquisitionPayload(form);
  if (!acquisitionSourceAccounts(true).some((account) => String(account.id_akun) === String(payload.akun_sumber_id))) {
    throw new Error('Akun sumber uang muka harus akun Kas/Bank aktif dengan saldo normal Debit.');
  }
  return payload;
}

function localISODate() {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

function selectedAllocationTransaction() {
  return allocationTransactions.find(
    (transaction) => String(transaction.id_perolehan) === allocationTransactionSelect.value,
  );
}

function hasInitialAllocation(asset) {
  return (asset.komponen_biaya || []).some((component) => component.jenis_komponen === 'AWAL');
}

function populateAllocationAssetSelect(select, selectedValue = select.value) {
  select.replaceChildren(new Option('Pilih aset terdaftar', ''));
  for (const asset of allocationAssets) {
    select.add(new Option(
      `${asset.nama_aset} · AST-${String(asset.id_aset).padStart(4, '0')}`,
      String(asset.id_aset),
    ));
  }
  select.value = allocationAssets.some((asset) => String(asset.id_aset) === selectedValue)
    ? selectedValue
    : '';
  select.disabled = allocationAssets.length === 0;
}

function allocationAccountsFor(classification, transaction) {
  const excludedIds = new Set([
    transaction?.akun_penampung_id,
    transaction?.akun_uang_muka_id,
  ].filter((id) => id != null).map(String));
  return acquisitionAccounts.filter((account) => {
    if (account.saldo_normal !== 'Debit' || excludedIds.has(String(account.id_akun))) return false;
    if (classification === 'BEBAN') return account.jenis_akun === 'Beban';
    if (classification === 'AKUN_LAIN') {
      return account.jenis_akun === 'Aset' || account.jenis_akun === 'Beban';
    }
    return account.jenis_akun === 'Aset';
  });
}

function populateAllocationAccountSelect(select, classification, transaction) {
  const selectedValue = select.value;
  select.replaceChildren(new Option('Pilih akun tujuan', ''));
  for (const account of allocationAccountsFor(classification, transaction)) {
    select.add(new Option(
      `${account.kode_akun} · ${account.nama_akun}`,
      String(account.id_akun),
    ));
  }
  select.value = [...select.options].some((option) => option.value === selectedValue)
    ? selectedValue
    : '';
  select.disabled = select.options.length <= 1;
}

function updateAllocationRows() {
  const transaction = selectedAllocationTransaction();
  const minimumDate = allocationDateInput.value || transaction?.tanggal_transaksi || '';
  const rows = [...allocationRows.querySelectorAll('.allocation-row')];
  const seenAssets = new Set();
  for (const [index, row] of rows.entries()) {
    row.querySelector('.allocation-row-title').textContent = `Item alokasi ${index + 1}`;
    const assetSelect = row.querySelector('[data-allocation-asset]');
    const assetMode = row.querySelector('[data-allocation-asset-mode]');
    const classSelect = row.querySelector('[data-allocation-class]');
    const accountSelect = row.querySelector('[data-allocation-account]');
    const readyInput = row.querySelector('[data-allocation-ready]');
    const readyHint = row.querySelector('[data-allocation-ready-hint]');
    const isFixedAsset = classSelect.value === 'ASET_TETAP';
    if (transaction?.jenis_transaksi === 'BIAYA_TAMBAHAN') {
      const newOption = [...assetMode.options].find((option) => option.value === 'NEW');
      if (newOption) newOption.disabled = true;
      if (assetMode.value === 'NEW') assetMode.value = 'EXISTING';
    } else {
      const newOption = [...assetMode.options].find((option) => option.value === 'NEW');
      if (newOption) newOption.disabled = false;
    }
    const isNewAsset = isFixedAsset && assetMode.value === 'NEW';
    const accountField = row.querySelector('.allocation-account-field');
    const assetField = row.querySelector('.allocation-asset-field');
    const assetModeField = row.querySelector('.allocation-asset-mode-field');
    const newAssetFields = row.querySelector('[data-allocation-new-asset]');
    const readyField = row.querySelector('.allocation-ready-field');
    assetModeField.hidden = !isFixedAsset;
    assetField.hidden = !isFixedAsset || isNewAsset;
    newAssetFields.hidden = !isNewAsset;
    accountField.hidden = isFixedAsset;
    readyField.hidden = !isFixedAsset;
    assetMode.required = isFixedAsset;
    assetSelect.required = isFixedAsset && !isNewAsset;
    accountSelect.required = !isFixedAsset;
    populateAllocationAccountSelect(accountSelect, classSelect.value, transaction);
    const asset = allocationAssets.find(
      (item) => isFixedAsset && !isNewAsset && String(item.id_aset) === assetSelect.value,
    );
    const repeatedAsset = asset && seenAssets.has(String(asset.id_aset));
    const requiresReadyDate = Boolean(
      transaction
      && asset
      && (
        transaction.jenis_transaksi === 'BIAYA_TAMBAHAN'
        || hasInitialAllocation(asset)
        || repeatedAsset
      ),
    );
    readyInput.min = minimumDate;
    readyInput.required = requiresReadyDate;
    readyHint.textContent = requiresReadyDate
      ? 'Wajib diisi untuk komponen tambahan; tanggal tidak boleh sebelum jurnal alokasi.'
      : 'Opsional jika aset atau komponen belum siap digunakan.';
    for (const field of newAssetFields.querySelectorAll('input, select')) {
      field.required = isNewAsset;
    }
    if (asset) seenAssets.add(String(asset.id_aset));
  }
  allocationRows.querySelectorAll('[data-remove-allocation]').forEach((button) => {
    button.hidden = rows.length <= 1;
  });
  const hasMappedCategories = references.kategori.some((category) => {
    const mapping = acquireMappingForCategory(category.id_kategori);
    return mapping?.akun?.is_aktif === true
      && mapping.akun.jenis_akun === 'Aset'
      && mapping.akun.saldo_normal === 'Debit';
  });
  const hasAllocationTarget = (allocationAssets.length > 0 || hasMappedCategories)
    || ['PERSEDIAAN', 'PERLENGKAPAN', 'BEBAN', 'AKUN_LAIN'].some(
      (classification) => allocationAccountsFor(classification, transaction).length > 0,
    );
  document.querySelector('#add-allocation-row').disabled =
    allocationTransactions.length === 0 || !hasAllocationTarget;
  document.querySelector('#submit-allocation').disabled =
    allocationTransactions.length === 0 || !hasAllocationTarget;

  const summary = document.querySelector('#allocation-transaction-summary');
  if (!hasAllocationTarget) {
    summary.textContent = 'Belum ada aset terdaftar atau akun tujuan aktif untuk alokasi.';
    return;
  }
  if (!transaction) {
    summary.textContent = allocationTransactions.length
      ? 'Pilih transaksi yang akan dialokasikan.'
      : 'Tidak ada transaksi yang menunggu alokasi.';
    return;
  }
  const history = acquisitionTransactions.find(
    (item) => String(item.id_perolehan) === String(transaction.id_perolehan),
  );
  const allocated = Number(history?.nilai_dialokasikan || 0);
  const remaining = Number(history?.saldo_belum_dialokasikan ?? transaction.nilai_awal);
  summary.textContent = `${transaction.jenis_awal.replace(/_/g, ' ')} · ${transaction.status.replace(/_/g, ' ')} · nilai awal ${rupiah.format(Number(transaction.nilai_awal))} · dialokasikan ${rupiah.format(allocated)} · saldo belum dialokasikan ${rupiah.format(remaining)}. Saldo dan konfigurasi akun tetap divalidasi oleh RPC5.`;
}

function appendAllocationRow() {
  const template = document.querySelector('#allocation-row-template');
  const row = template.content.firstElementChild.cloneNode(true);
  const assetSelect = row.querySelector('[data-allocation-asset]');
  populateAllocationAssetSelect(assetSelect, '');
  const newAssetFields = row.querySelector('[data-allocation-new-asset]');
  for (const [selector, rows, idKey, labelKey] of [
    ['[data-new-asset-category]', references.kategori, 'id_kategori', 'nama_kategori'],
    ['[data-new-asset-location]', references.lokasi, 'id_lokasi', 'nama_lokasi'],
    ['[data-new-asset-condition]', references.kondisi, 'id_kondisi', 'nama_kondisi'],
  ]) {
    fillAcquisitionSelect(
      newAssetFields.querySelector(selector),
      rows,
      idKey,
      (item) => item[labelKey],
      'Pilih',
    );
  }
  row.querySelector('[data-allocation-class]').addEventListener('change', updateAllocationRows);
  row.querySelector('[data-allocation-asset-mode]').addEventListener('change', updateAllocationRows);
  row.querySelector('[data-allocation-amount]').addEventListener('input', () => {
    const costHint = row.querySelector('.allocation-new-asset-cost-hint');
    costHint.textContent = `Harga perolehan aset baru: ${rupiah.format(Number(row.querySelector('[data-allocation-amount]').value) || 0)} (harus sama dengan nilai alokasi).`;
  });
  row.querySelector('[data-new-asset-category]').addEventListener('change', () => {
    const categoryId = row.querySelector('[data-new-asset-category]').value;
    const mapping = acquireMappingForCategory(categoryId);
    const costHint = row.querySelector('.allocation-new-asset-cost-hint');
    if (!mapping?.akun || mapping.akun.is_aktif !== true) {
      costHint.textContent = 'Kategori ini belum memiliki pemetaan akun aset aktif; alokasi tidak dapat diproses.';
      costHint.classList.add('is-error');
    } else {
      costHint.textContent = `Akun aset tujuan: ${mapping.akun.kode_akun} · ${mapping.akun.nama_akun}. Harga perolehan harus sama dengan nilai alokasi.`;
      costHint.classList.remove('is-error');
    }
  });
  assetSelect.addEventListener('change', () => {
    const asset = allocationAssets.find((item) => String(item.id_aset) === assetSelect.value);
    const dateInput = row.querySelector('[data-allocation-ready]');
    const descriptionInput = row.querySelector('[data-allocation-description]');
    dateInput.value = asset && !hasInitialAllocation(asset)
      ? asset.tanggal_siap_digunakan || ''
      : '';
    if (asset && !descriptionInput.value) descriptionInput.value = asset.nama_aset;
    const mapping = asset ? acquireMappingForCategory(asset.kategori_id) : null;
    const readyHint = row.querySelector('[data-allocation-ready-hint]');
    if (asset && (!mapping?.akun || mapping.akun.is_aktif !== true)) {
      readyHint.textContent = 'Kategori aset ini belum memiliki pemetaan akun aset aktif.';
      readyHint.classList.add('is-error');
    } else {
      readyHint.classList.remove('is-error');
    }
    updateAllocationRows();
  });
  allocationRows.append(row);
  updateAllocationRows();
}

async function loadAllocationPage() {
  const errorMessage = document.querySelector('#allocation-error');
  try {
    const [transactions, assetRows] = await Promise.all([
      backendApi('/api/perolehan-menunggu-alokasi'),
      backendApi('/api/aset-penyusutan'),
    ]);
    allocationTransactions = transactions.filter((transaction) => {
      if (transaction.jenis_awal !== 'UANG_MUKA') return true;
      const history = acquisitionTransactions.find(
        (item) => String(item.id_perolehan) === String(transaction.id_perolehan),
      );
      return Number(history?.saldo_penampung || 0) > 0;
    });
    allocationAssets = assetRows;

    const selectedId = allocationTransactionSelect.value;
    allocationTransactionSelect.replaceChildren(new Option('Pilih transaksi', ''));
    for (const transaction of allocationTransactions) {
      allocationTransactionSelect.add(new Option(
        `#${transaction.id_perolehan} · ${transaction.jenis_awal.replace(/_/g, ' ')} · ${transaction.status.replace(/_/g, ' ')} · ${rupiah.format(Number(transaction.nilai_awal))}`,
        String(transaction.id_perolehan),
      ));
    }
    if (allocationTransactions.some((transaction) => String(transaction.id_perolehan) === selectedId)) {
      allocationTransactionSelect.value = selectedId;
    } else if (allocationTransactions.length) {
      allocationTransactionSelect.value = String(allocationTransactions[0].id_perolehan);
    }
    allocationTransactionSelect.disabled = allocationTransactions.length === 0;

    if (!allocationDateInput.value) allocationDateInput.value = localISODate();
    const transaction = selectedAllocationTransaction();
    const history = transaction && acquisitionTransactions.find(
      (item) => String(item.id_perolehan) === String(transaction.id_perolehan),
    );
    const earliestDate = history?.tanggal_jurnal_terakhir || transaction?.tanggal_transaksi || '';
    if (transaction && allocationDateInput.value < earliestDate) {
      allocationDateInput.value = earliestDate;
    }
    allocationDateInput.min = earliestDate;
    if (!allocationRows.children.length) appendAllocationRow();
    for (const row of allocationRows.querySelectorAll('.allocation-row')) {
      const select = row.querySelector('[data-allocation-asset]');
      populateAllocationAssetSelect(select);
    }
    errorMessage.hidden = true;
    updateAllocationRows();
  } catch (error) {
    allocationTransactions = [];
    allocationAssets = [];
    errorMessage.textContent = error.message || 'Gagal memuat transaksi untuk dialokasikan.';
    errorMessage.hidden = false;
    allocationTransactionSelect.replaceChildren(new Option('Transaksi gagal dimuat', ''));
    allocationTransactionSelect.disabled = true;
    updateAllocationRows();
  }
}

function createUuid() {
  if (!window.crypto?.getRandomValues) {
    throw new Error('Browser tidak menyediakan generator kunci idempotensi yang aman.');
  }
  const bytes = window.crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function allocationPayloadFromForm() {
  const transaction = selectedAllocationTransaction();
  if (!transaction) throw new Error('Pilih transaksi menunggu alokasi.');
  const transactionId = Number(transaction.id_perolehan);
  if (!Number.isSafeInteger(transactionId) || transactionId <= 0) {
    throw new Error('ID transaksi berada di luar rentang yang dapat dikirim dengan aman.');
  }
  const allocationDate = allocationDateInput.value;
  const history = acquisitionTransactions.find(
    (item) => String(item.id_perolehan) === String(transaction.id_perolehan),
  );
  const earliestAllocationDate = history?.tanggal_jurnal_terakhir || transaction.tanggal_transaksi;
  if (!isValidISODate(allocationDate) || allocationDate < earliestAllocationDate) {
    throw new Error('Tanggal jurnal alokasi harus valid dan tidak lebih awal dari jurnal terkait sebelumnya.');
  }

  const seenAssets = new Set();
  const rows = [...allocationRows.querySelectorAll('.allocation-row')];
  if (!rows.length) throw new Error('Tambahkan minimal satu item alokasi.');
  const allocations = rows.map((row, index) => {
    const classification = row.querySelector('[data-allocation-class]').value;
    const assetId = row.querySelector('[data-allocation-asset]').value;
    const asset = allocationAssets.find((item) => String(item.id_aset) === assetId);
    const assetMode = row.querySelector('[data-allocation-asset-mode]').value;
    const accountId = row.querySelector('[data-allocation-account]').value;
    const amount = Number(row.querySelector('[data-allocation-amount]').value);
    const description = row.querySelector('[data-allocation-description]').value.trim();
    if (!Number.isFinite(amount) || amount <= 0
        || Math.abs(amount * 100 - Math.round(amount * 100)) >= 1e-7) {
      throw new Error(`Nilai alokasi item ${index + 1} harus positif dan maksimal dua desimal.`);
    }
    if (!description) throw new Error(`Deskripsi item ${index + 1} wajib diisi.`);

    const item = {
      kunci_item: row.dataset.allocationKey || (row.dataset.allocationKey = createUuid()),
      deskripsi_item: description,
      nilai_alokasi: amount,
      klasifikasi: classification,
    };
    if (classification !== 'ASET_TETAP') {
      if (!Number.isSafeInteger(Number(accountId)) || Number(accountId) <= 0) {
        throw new Error(`Pilih akun tujuan untuk item ${index + 1}.`);
      }
      item.akun_tujuan_id = Number(accountId);
      return item;
    }

    const readyDate = row.querySelector('[data-allocation-ready]').value || null;
    if (assetMode === 'NEW') {
      if (transaction.jenis_transaksi !== 'PEROLEHAN_AWAL') {
        throw new Error(`Item ${index + 1}: aset baru hanya dapat dibuat dari transaksi perolehan awal.`);
      }
      const newFields = row.querySelector('[data-allocation-new-asset]');
      const namaAset = newFields.querySelector('[data-new-asset-name]').value.trim();
      const kategoriId = Number(newFields.querySelector('[data-new-asset-category]').value);
      const lokasiId = Number(newFields.querySelector('[data-new-asset-location]').value);
      const kondisiId = Number(newFields.querySelector('[data-new-asset-condition]').value);
      const tanggalPembelian = newFields.querySelector('[data-new-asset-purchase]').value;
      const umurManfaat = Number(newFields.querySelector('[data-new-asset-life]').value);
      const nilaiResidu = Number(newFields.querySelector('[data-new-asset-residual]').value);
      const mapping = acquireMappingForCategory(kategoriId);
      if (!namaAset || namaAset.length > 120
          || ![kategoriId, lokasiId, kondisiId].every((id) => Number.isSafeInteger(id) && id > 0)
          || !isValidISODate(tanggalPembelian)
          || !Number.isInteger(umurManfaat) || umurManfaat < 1 || umurManfaat > 100
          || !Number.isFinite(nilaiResidu) || nilaiResidu < 0 || nilaiResidu > amount
          || Math.abs(nilaiResidu * 100 - Math.round(nilaiResidu * 100)) >= 1e-7
          || !mapping?.akun || mapping.akun.is_aktif !== true
          || mapping.akun.jenis_akun !== 'Aset' || mapping.akun.saldo_normal !== 'Debit') {
        throw new Error(`Data aset baru item ${index + 1} belum valid atau kategori belum memiliki pemetaan akun aset aktif.`);
      }
      if (readyDate && (!isValidISODate(readyDate)
          || readyDate < allocationDate
          || readyDate < tanggalPembelian)) {
        throw new Error(`Tanggal siap digunakan item ${index + 1} harus valid dan tidak lebih awal dari tanggal pembelian atau jurnal alokasi.`);
      }
      item.nama_aset = namaAset;
      item.kategori_id = kategoriId;
      item.lokasi_id = lokasiId;
      item.kondisi_id = kondisiId;
      item.tanggal_pembelian = tanggalPembelian;
      item.harga_perolehan = amount;
      item.umur_manfaat_tahun = umurManfaat;
      item.nilai_residu = nilaiResidu;
      item.tanggal_siap_digunakan = readyDate;
      return item;
    }

    if (!asset || !Number.isSafeInteger(Number(assetId)) || Number(assetId) <= 0) {
      throw new Error(`Pilih aset terdaftar untuk item ${index + 1}.`);
    }
    const mapping = acquireMappingForCategory(asset.kategori_id);
    if (!mapping?.akun || mapping.akun.is_aktif !== true
        || mapping.akun.jenis_akun !== 'Aset' || mapping.akun.saldo_normal !== 'Debit') {
      throw new Error(`Kategori aset ${asset.nama_aset} belum memiliki pemetaan akun aset aktif.`);
    }
    const hasInitial = hasInitialAllocation(asset) || seenAssets.has(assetId);
    if (transaction.jenis_transaksi === 'BIAYA_TAMBAHAN' && !hasInitial) {
      throw new Error(`Aset pada item ${index + 1} belum memiliki sumber perolehan awal.`);
    }
    if (transaction.jenis_transaksi === 'PEROLEHAN_AWAL' && !hasInitial
        && amount !== Number(asset.harga_perolehan)) {
      throw new Error(`Nilai awal item ${index + 1} harus sama dengan harga perolehan Data Aset.`);
    }
    if ((transaction.jenis_transaksi === 'BIAYA_TAMBAHAN' || hasInitial) && !readyDate) {
      throw new Error(`Tanggal komponen siap digunakan wajib diisi untuk item ${index + 1}.`);
    }
    if (readyDate && (!isValidISODate(readyDate) || readyDate < allocationDate)) {
      throw new Error(`Tanggal komponen item ${index + 1} harus valid dan tidak lebih awal dari jurnal alokasi.`);
    }
    if (!hasInitial && asset.tanggal_siap_digunakan
        && asset.tanggal_siap_digunakan < allocationDate) {
      throw new Error(`Tanggal Data Aset untuk ${asset.nama_aset} lebih awal dari jurnal alokasi; sesuaikan tanggal jurnal atau Data Aset.`);
    }
    if (!hasInitial && readyDate && asset.tanggal_siap_digunakan
        && readyDate !== asset.tanggal_siap_digunakan) {
      throw new Error(`Tanggal komponen awal ${asset.nama_aset} harus sama dengan tanggal siap digunakan di Data Aset.`);
    }
    seenAssets.add(assetId);
    item.id_aset = Number(assetId);
    item.tanggal_siap_digunakan = readyDate;
    return item;
  });

  return {
    id_perolehan: transactionId,
    tanggal_alokasi: allocationDate,
    keterangan: document.querySelector('#allocation-note').value.trim() || null,
    alokasi: allocations,
  };
}

async function submitAllocation(event) {
  event.preventDefault();
  const errorMessage = document.querySelector('#allocation-error');
  errorMessage.hidden = true;

  let payload;
  try {
    if (!allocationForm.reportValidity()) return;
    payload = allocationPayloadFromForm();
    const fingerprint = JSON.stringify(payload);
    if (!allocationIdempotencyKey || allocationIdempotencyPayload !== fingerprint) {
      allocationIdempotencyKey = createUuid();
      allocationIdempotencyPayload = fingerprint;
    }
  } catch (error) {
    errorMessage.textContent = error.message || 'Data alokasi tidak valid.';
    errorMessage.hidden = false;
    return;
  }

  const submitButton = document.querySelector('#submit-allocation');
  submitButton.disabled = true;
  try {
    const result = await backendApi('/api/perolehan/selesaikan-alokasi', {
      method: 'POST',
      body: JSON.stringify({
        p_kunci_idempotensi: allocationIdempotencyKey,
        p_payload: payload,
      }),
    });
    allocationIdempotencyKey = '';
    allocationIdempotencyPayload = '';
    allocationForm.reset();
    allocationRows.replaceChildren();
    showToast(`Alokasi tercatat${result?.nomor_jurnal ? ` · ${result.nomor_jurnal}` : ''}.`);
    await loadAssets();
    await loadAcquisitionPage();
  } catch (error) {
    errorMessage.textContent = error.message || 'Gagal menyimpan alokasi.';
    errorMessage.hidden = false;
  } finally {
    updateAllocationRows();
  }
}

function buildAdvanceTransferPayload(form) {
  const transaction = selectedWorkflowTransaction(form.elements.id_perolehan);
  const payload = {
    id_perolehan: Number(form.elements.id_perolehan.value),
    tanggal_pemindahan: form.elements.tanggal_pemindahan.value,
    nilai_pemindahan: Number(form.elements.nilai_pemindahan.value),
    keterangan: optionalFormText(form, 'keterangan'),
  };
  if (!transaction
      || !Number.isSafeInteger(payload.id_perolehan)
      || !isValidISODate(payload.tanggal_pemindahan)
      || payload.tanggal_pemindahan < transaction.tanggal_jurnal_terakhir
      || !Number.isFinite(payload.nilai_pemindahan)
      || payload.nilai_pemindahan <= 0
      || Math.abs(payload.nilai_pemindahan * 100 - Math.round(payload.nilai_pemindahan * 100)) >= 1e-7
      || payload.nilai_pemindahan > Number(transaction.saldo_uang_muka)) {
    throw new Error('Tanggal dan nilai pemindahan harus valid, tidak mendahului jurnal terkait, serta tidak melebihi saldo uang muka.');
  }
  return payload;
}

function buildAcquisitionActionPayload(form) {
  const transaction = selectedWorkflowTransaction(form.elements.id_perolehan);
  if (!transaction || !['BARANG_DITERIMA_TERTUNDA', 'UANG_MUKA'].includes(transaction.jenis_awal)) {
    throw new Error('Pilih transaksi tertunda atau uang muka yang dapat diproses RPC6.');
  }
  const payload = {
    id_perolehan: Number(form.elements.id_perolehan.value),
    jenis_tindakan: form.elements.jenis_tindakan.value,
    tanggal_tindakan: form.elements.tanggal_tindakan.value,
  };
  if (!Number.isSafeInteger(payload.id_perolehan)
      || !isValidISODate(payload.tanggal_tindakan)
      || payload.tanggal_tindakan < transaction.tanggal_jurnal_terakhir) {
    throw new Error('ID transaksi atau tanggal tindakan tidak valid; tanggal tidak boleh mendahului jurnal sebelumnya.');
  }
  const note = optionalFormText(form, 'keterangan');
  if (note) payload.keterangan = note;
  if (payload.jenis_tindakan === 'KOREKSI') {
    payload.akun_sumber_baru_id = Number(form.elements.akun_sumber_baru_id.value);
    payload.nilai_penampung_baru = Number(form.elements.nilai_penampung_baru.value);
    if (!Number.isSafeInteger(payload.akun_sumber_baru_id)
        || payload.akun_sumber_baru_id <= 0
        || !acquisitionSourceAccounts().some((account) =>
          String(account.id_akun) === String(payload.akun_sumber_baru_id))
        || !Number.isFinite(payload.nilai_penampung_baru)
        || payload.nilai_penampung_baru < 0
        || Math.abs(payload.nilai_penampung_baru * 100 - Math.round(payload.nilai_penampung_baru * 100)) >= 1e-7) {
      throw new Error('Akun sumber baru atau saldo penampung baru tidak valid.');
    }
    if (transaction.jenis_awal === 'UANG_MUKA') {
      payload.nilai_uang_muka_baru = Number(form.elements.nilai_uang_muka_baru.value);
      if (!Number.isFinite(payload.nilai_uang_muka_baru)
          || payload.nilai_uang_muka_baru < 0
          || Math.abs(payload.nilai_uang_muka_baru * 100 - Math.round(payload.nilai_uang_muka_baru * 100)) >= 1e-7) {
        throw new Error('Saldo uang muka baru tidak valid.');
      }
    }
  } else if (payload.jenis_tindakan !== 'PEMBATALAN') {
    throw new Error('Jenis tindakan tidak didukung.');
  }
  return payload;
}

function renderAcquisitionPage() {
  const debitAccounts = acquisitionAccounts.filter((account) =>
    account.jenis_akun === 'Aset'
    && account.saldo_normal === 'Debit'
    && !/kas|bank/i.test(account.nama_akun)
  );
  const creditAccounts = acquisitionAccounts.filter((account) =>
    (account.jenis_akun === 'Aset' && account.saldo_normal === 'Debit' && /kas|bank/i.test(account.nama_akun))
    || (account.jenis_akun === 'Liabilitas' && account.saldo_normal === 'Kredit')
  );
  acquisitionAssetSelect.innerHTML = '<option value="">Pilih aset belum dijurnal</option>' + acquisitionAssets.map((asset) =>
    `<option value="${asset.id_aset}">${escapeHtml(asset.nama_aset)} · AST-${String(asset.id_aset).padStart(4, '0')}</option>`
  ).join('');
  document.querySelector('#acquisition-debit-account').innerHTML = '<option value="">Pilih akun aset</option>' + debitAccounts.map((account) =>
    `<option value="${account.id_akun}">${escapeHtml(account.kode_akun)} · ${escapeHtml(account.nama_akun)}</option>`
  ).join('');
  document.querySelector('#acquisition-credit-account').innerHTML = '<option value="">Pilih akun sumber</option>' + creditAccounts.map((account) =>
    `<option value="${account.id_akun}">${escapeHtml(account.kode_akun)} · ${escapeHtml(account.nama_akun)}</option>`
  ).join('');
  document.querySelector('#post-acquisition-journal-button').disabled = !acquisitionAssets.length || !debitAccounts.length || !creditAccounts.length;
  renderAcquisitionPreview();
  renderAcquisitionHistory();
}

function renderAcquisitionPreview() {
  const asset = acquisitionAssets.find((item) => String(item.id_aset) === acquisitionAssetSelect.value);
  document.querySelector('#acquisition-date-preview').textContent = asset
    ? dateFormatter.format(new Date(`${asset.tanggal_pembelian}T00:00:00`))
    : '—';
  document.querySelector('#acquisition-value-preview').textContent = asset
    ? rupiah.format(Number(asset.harga_perolehan))
    : '—';
}

function renderAcquisitionHistory() {
  const tableBody = document.querySelector('#acquisition-journal-table-body');
  if (!acquisitionJournals.length) {
    tableBody.innerHTML = '<tr><td class="table-message" colspan="6">Belum ada jurnal perolehan aset.</td></tr>';
  } else {
    tableBody.innerHTML = acquisitionJournals.map((journal) => (journal.jurnal_detail || []).map((line) => {
      const accountName = line.akun?.nama_akun || '-';
      const accountCode = line.akun?.kode_akun || '-';
      const amount = escapeHtml(rupiah.format(Number(line.jumlah)));
      const isDebit = line.posisi === 'Debit';
      return `<tr>
        <td>${escapeHtml(journal.nomor_jurnal)}</td>
        <td>${escapeHtml(dateFormatter.format(new Date(`${journal.tanggal_jurnal}T00:00:00`)))}</td>
        <td>${escapeHtml(journal.aset?.nama_aset || journal.deskripsi)}</td>
        <td>${escapeHtml(accountCode)} · ${escapeHtml(accountName)}</td>
        <td class="price-cell">${isDebit ? amount : '—'}</td>
        <td class="price-cell">${isDebit ? '—' : amount}</td>
      </tr>`;
    }).join('')).join('');
  }
  document.querySelector('#acquisition-journal-result-count').textContent = `${acquisitionJournals.length} jurnal perolehan`;
}

async function submitAcquisitionJournal(event) {
  event.preventDefault();
  const errorMessage = document.querySelector('#acquisition-journal-error');
  if (!acquisitionForm.reportValidity()) return;
  const assetId = Number(acquisitionAssetSelect.value);
  const debitAccountId = Number(document.querySelector('#acquisition-debit-account').value);
  const creditAccountId = Number(document.querySelector('#acquisition-credit-account').value);
  if (debitAccountId === creditAccountId) {
    errorMessage.textContent = 'Akun debit dan kredit harus berbeda.';
    errorMessage.hidden = false;
    return;
  }

  const submitButton = document.querySelector('#post-acquisition-journal-button');
  submitButton.disabled = true;
  errorMessage.hidden = true;
  try {
    await api('/rpc/catat_jurnal_perolehan', {
      method: 'POST',
      body: JSON.stringify({
        p_id_aset: assetId,
        p_akun_aset_id: debitAccountId,
        p_akun_sumber_id: creditAccountId,
      }),
    });
    acquisitionForm.reset();
    showToast('Jurnal perolehan berhasil dicatat.');
    await loadAcquisitionPage();
  } catch (error) {
    errorMessage.textContent = error.message || 'Gagal mencatat jurnal perolehan.';
    errorMessage.hidden = false;
  } finally {
    submitButton.disabled = !acquisitionAssets.length;
  }
}

async function loadDepreciationPostingData() {
  const status = document.querySelector('#depreciation-posting-status');
  try {
    const [accountRows, journalRows] = await Promise.all([
      api('/akun?select=id_akun,kode_akun,nama_akun,jenis_akun,saldo_normal,is_aktif&is_aktif=eq.true&order=kode_akun.asc'),
      api('/jurnal?select=id_jurnal,nomor_jurnal,periode&jenis_jurnal=eq.Penyusutan&order=periode.desc'),
    ]);
    depreciationPostingError = '';
    depreciationAccounts = accountRows;
    postedDepreciationJournals = journalRows;
    const expenseAccounts = accountRows.filter((account) =>
      account.jenis_akun === 'Beban' && account.saldo_normal === 'Debit' && /penyusutan/i.test(account.nama_akun)
    );
    const accumulatedAccounts = accountRows.filter((account) =>
      account.jenis_akun === 'Aset'
      && account.saldo_normal === 'Kredit'
      && /akumulasi.*penyusutan|penyusutan.*akumulasi/i.test(account.nama_akun)
    );
    depreciationExpenseAccountSelect.innerHTML = '<option value="">Pilih akun beban</option>' + expenseAccounts.map((account) =>
      `<option value="${account.id_akun}">${escapeHtml(account.kode_akun)} · ${escapeHtml(account.nama_akun)}</option>`
    ).join('');
    depreciationAccumulatedAccountSelect.innerHTML = '<option value="">Pilih akun akumulasi</option>' + accumulatedAccounts.map((account) =>
      `<option value="${account.id_akun}">${escapeHtml(account.kode_akun)} · ${escapeHtml(account.nama_akun)}</option>`
    ).join('');
    depreciationExpenseAccountSelect.value = expenseAccounts.find((account) => account.kode_akun === '5201')?.id_akun || '';
    depreciationAccumulatedAccountSelect.value = accumulatedAccounts.find((account) => account.kode_akun === '1291')?.id_akun || '';
    renderReports();
  } catch (error) {
    depreciationPostingError = /akun|jurnal|schema cache|PGRST205|42P01/i.test(error.message || '')
      ? 'Jalankan backend/sql/database.sql di Supabase sebelum melakukan posting.'
      : error.message || 'Status posting tidak dapat dimuat.';
    renderReports();
  }
}

function updateDepreciationPostingState(journalRows, journalTotal) {
  const period = reportPeriodInput.value;
  const posted = postedDepreciationJournals.find((journal) => journal.periode === `${period}-01`);
  const status = document.querySelector('#depreciation-posting-status');
  const button = document.querySelector('#post-depreciation-button');
  status.classList.remove('is-error', 'is-posted');
  if (depreciationPostingError) {
    status.textContent = depreciationPostingError;
    status.classList.add('is-error');
    button.disabled = true;
    return;
  }
  if (posted) {
    status.textContent = `Sudah diposting sebagai ${posted.nomor_jurnal}.`;
    status.classList.add('is-posted');
  } else if (!journalRows.length || journalTotal <= 0) {
    status.textContent = 'Tidak ada beban penyusutan untuk diposting pada periode ini.';
  } else {
    status.textContent = 'Pratinjau belum diposting ke jurnal tersimpan.';
  }
  button.disabled = Boolean(posted)
    || !journalRows.length
    || journalTotal <= 0
    || !depreciationExpenseAccountSelect.value
    || !depreciationAccumulatedAccountSelect.value;
}

async function postDepreciationJournal() {
  const period = reportPeriodInput.value;
  const errorMessage = document.querySelector('#depreciation-posting-status');
  const button = document.querySelector('#post-depreciation-button');
  if (!period || !depreciationExpenseAccountSelect.value || !depreciationAccumulatedAccountSelect.value) return;
  if (!window.confirm(`Posting jurnal penyusutan periode ${period}? Posting untuk periode yang sama tidak dapat diulang.`)) return;
  button.disabled = true;
  errorMessage.classList.remove('is-error');
  try {
    await api('/rpc/posting_jurnal_penyusutan', {
      method: 'POST',
      body: JSON.stringify({
        p_periode: `${period}-01`,
        p_akun_beban_id: Number(depreciationExpenseAccountSelect.value),
        p_akun_akumulasi_id: Number(depreciationAccumulatedAccountSelect.value),
      }),
    });
    showToast(`Jurnal penyusutan ${period} berhasil diposting.`);
    await loadDepreciationPostingData();
  } catch (error) {
    errorMessage.textContent = error.message || 'Gagal memposting jurnal penyusutan.';
    errorMessage.classList.add('is-error');
    button.disabled = false;
  }
}

async function loadLedgerPage() {
  ledgerLoadError = '';
  try {
    const [accountRows, detailRows] = await Promise.all([
      api('/akun?select=id_akun,kode_akun,nama_akun,jenis_akun,saldo_normal&order=kode_akun.asc'),
      api('/jurnal_detail?select=id_detail_jurnal,posisi,jumlah,keterangan,akun(id_akun,kode_akun,nama_akun,jenis_akun,saldo_normal),jurnal(id_jurnal,nomor_jurnal,tanggal_jurnal,jenis_jurnal,deskripsi)&order=id_detail_jurnal.asc'),
    ]);
    ledgerAccounts = accountRows;
    ledgerDetails = detailRows.filter((line) => line.jurnal?.tanggal_jurnal);
  } catch (error) {
    ledgerLoadError = /akun|jurnal|schema cache|PGRST205|42P01/i.test(error.message || '')
      ? 'Jalankan migrasi akun dan jurnal di Supabase untuk melihat buku besar.'
      : error.message || 'Buku besar gagal dimuat.';
  }
  renderLedger();
}

function renderLedger() {
  const detailBody = document.querySelector('#ledger-detail-body');
  const trialBody = document.querySelector('#trial-balance-body');
  if (ledgerLoadError) {
    detailBody.innerHTML = `<tr><td class="table-message" colspan="6">${escapeHtml(ledgerLoadError)}</td></tr>`;
    trialBody.innerHTML = `<tr><td class="table-message" colspan="5">${escapeHtml(ledgerLoadError)}</td></tr>`;
    document.querySelector('#ledger-as-of').textContent = '';
    document.querySelector('#ledger-period-debit').textContent = '—';
    document.querySelector('#ledger-period-credit').textContent = '—';
    document.querySelector('#ledger-trial-debit').textContent = '—';
    document.querySelector('#ledger-trial-credit').textContent = '—';
    const balanceStatus = document.querySelector('#ledger-balance-status');
    balanceStatus.textContent = 'Belum tersedia';
    balanceStatus.classList.remove('is-balanced', 'is-unbalanced');
    balanceStatus.classList.add('is-error');
    return;
  }
  if (!ledgerPeriodInput.value) return;

  const [year, month] = ledgerPeriodInput.value.split('-').map(Number);
  const periodEnd = new Date(year, month, 0);
  const periodEndDate = `${year}-${String(month).padStart(2, '0')}-${String(periodEnd.getDate()).padStart(2, '0')}`;
  const currentPeriodPrefix = `${year}-${String(month).padStart(2, '0')}-`;
  const periodDetails = ledgerDetails.filter((line) => line.jurnal.tanggal_jurnal.startsWith(currentPeriodPrefix));
  const cumulativeDetails = ledgerDetails.filter((line) => line.jurnal.tanggal_jurnal <= periodEndDate);
  const periodDebit = periodDetails.reduce((sum, line) => sum + (line.posisi === 'Debit' ? Number(line.jumlah) : 0), 0);
  const periodCredit = periodDetails.reduce((sum, line) => sum + (line.posisi === 'Kredit' ? Number(line.jumlah) : 0), 0);
  const balances = ledgerAccounts.map((account) => {
    const accountLines = cumulativeDetails.filter((line) => Number(line.akun?.id_akun) === Number(account.id_akun));
    const debits = accountLines.reduce((sum, line) => sum + (line.posisi === 'Debit' ? Number(line.jumlah) : 0), 0);
    const credits = accountLines.reduce((sum, line) => sum + (line.posisi === 'Kredit' ? Number(line.jumlah) : 0), 0);
    const netBalance = Math.round((debits - credits) * 100) / 100;
    return {
      account,
      debitBalance: Math.max(0, netBalance),
      creditBalance: Math.max(0, -netBalance),
    };
  });
  const totalTrialDebit = balances.reduce((sum, row) => sum + row.debitBalance, 0);
  const totalTrialCredit = balances.reduce((sum, row) => sum + row.creditBalance, 0);
  const balanced = Math.round(totalTrialDebit * 100) === Math.round(totalTrialCredit * 100);
  const periodLabel = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(periodEnd);
  document.querySelector('#ledger-as-of').textContent = `Mutasi: ${periodLabel} · Saldo kumulatif sampai ${dateFormatter.format(periodEnd)}`;
  document.querySelector('#ledger-period-debit').textContent = rupiah.format(periodDebit);
  document.querySelector('#ledger-period-credit').textContent = rupiah.format(periodCredit);
  document.querySelector('#ledger-trial-debit').textContent = rupiah.format(totalTrialDebit);
  document.querySelector('#ledger-trial-credit').textContent = rupiah.format(totalTrialCredit);
  const balanceStatus = document.querySelector('#ledger-balance-status');
  balanceStatus.textContent = balanced ? 'Seimbang' : 'Tidak seimbang';
  balanceStatus.classList.remove('is-error');
  balanceStatus.classList.toggle('is-balanced', balanced);
  balanceStatus.classList.toggle('is-unbalanced', !balanced);

  if (!periodDetails.length) {
    detailBody.innerHTML = '<tr><td class="table-message" colspan="6">Tidak ada mutasi pada periode ini.</td></tr>';
  } else {
    detailBody.innerHTML = periodDetails.map((line) => {
      const isDebit = line.posisi === 'Debit';
      return `<tr>
        <td>${escapeHtml(dateFormatter.format(new Date(`${line.jurnal.tanggal_jurnal}T00:00:00`)))}</td>
        <td>${escapeHtml(line.jurnal.nomor_jurnal)}</td>
        <td>${escapeHtml(line.akun?.kode_akun || '-')} · ${escapeHtml(line.akun?.nama_akun || '-')}</td>
        <td>${escapeHtml(line.keterangan || line.jurnal.deskripsi)}</td>
        <td class="price-cell">${isDebit ? escapeHtml(rupiah.format(Number(line.jumlah))) : '—'}</td>
        <td class="price-cell">${isDebit ? '—' : escapeHtml(rupiah.format(Number(line.jumlah)))}</td>
      </tr>`;
    }).join('');
  }
  if (!balances.length) {
    trialBody.innerHTML = '<tr><td class="table-message" colspan="5">Belum ada data akun.</td></tr>';
  } else {
    trialBody.innerHTML = balances.map(({ account, debitBalance, creditBalance }) => `<tr>
      <td class="account-code">${escapeHtml(account.kode_akun)}</td>
      <td><div class="asset-name">${escapeHtml(account.nama_akun)}</div></td>
      <td>${escapeHtml(account.jenis_akun)}</td>
      <td class="price-cell">${debitBalance ? escapeHtml(rupiah.format(debitBalance)) : '—'}</td>
      <td class="price-cell">${creditBalance ? escapeHtml(rupiah.format(creditBalance)) : '—'}</td>
    </tr>`).join('');
  }
}

function elapsedWholeMonths(asOf, startDate) {
  let months = (asOf.getFullYear() - startDate.getFullYear()) * 12
    + asOf.getMonth() - startDate.getMonth();
  if (asOf.getDate() < startDate.getDate()) months -= 1;
  return months;
}

function calculateDepreciation(asset, asOf) {
  const assetLifeMonths = Number(asset.umur_manfaat_tahun) * 12;
  const assetValue = Number(asset.harga_perolehan);
  if (!Number.isFinite(assetLifeMonths) || assetLifeMonths < 12
      || !Number.isFinite(assetValue) || assetValue < 0) return null;

  const components = Array.isArray(asset.komponen_biaya) && asset.komponen_biaya.length
    ? asset.komponen_biaya
    : [{
      jenis_komponen: 'AWAL',
      nilai_alokasi: assetValue,
      nilai_residu_komponen: Number(asset.nilai_residu || 0),
      umur_manfaat_bulan_komponen: assetLifeMonths,
      tanggal_siap_digunakan_komponen: asset.tanggal_siap_digunakan,
    }];
  let accumulatedDepreciation = 0;
  let monthlyDepreciation = 0;
  let residualValue = 0;

  for (const component of components) {
    const componentValue = Number(component.nilai_alokasi);
    const componentResidual = Number(component.nilai_residu_komponen || 0);
    const readyDateText = component.tanggal_siap_digunakan_komponen
      || (component.jenis_komponen === 'AWAL' ? asset.tanggal_siap_digunakan : null);
    if (!Number.isFinite(componentValue) || componentValue <= 0
        || !Number.isFinite(componentResidual) || componentResidual < 0
        || componentResidual > componentValue
        || typeof readyDateText !== 'string') continue;

    const readyDate = new Date(`${readyDateText}T00:00:00`);
    if (Number.isNaN(readyDate.getTime()) || readyDate > asOf) continue;

    let usefulLifeMonths = component.umur_manfaat_bulan_komponen == null
      ? Number.NaN
      : Number(component.umur_manfaat_bulan_komponen);
    if (!Number.isFinite(usefulLifeMonths) && component.jenis_komponen === 'AWAL') {
      usefulLifeMonths = assetLifeMonths;
    }
    if ((component.jenis_komponen !== 'AWAL' && component.jenis_komponen !== 'TAMBAHAN')
        || !Number.isFinite(usefulLifeMonths)) {
      continue;
    }

    if (usefulLifeMonths <= 0) continue;

    const depreciableAmount = Math.max(0, componentValue - componentResidual);
    const monthlyComponentDepreciation = depreciableAmount / usefulLifeMonths;
    const elapsedMonths = Math.max(
      0,
      Math.min(elapsedWholeMonths(asOf, readyDate), usefulLifeMonths),
    );
    accumulatedDepreciation += Math.round(
      Math.min(depreciableAmount, monthlyComponentDepreciation * elapsedMonths),
    );
    if (elapsedMonths < usefulLifeMonths) {
      monthlyDepreciation += monthlyComponentDepreciation;
    }
    residualValue += componentResidual;
  }

  return {
    monthlyDepreciation,
    accumulatedDepreciation,
    bookValue: Math.max(residualValue, assetValue - accumulatedDepreciation),
  };
}

function getReportPeriod() {
  if (!reportPeriodInput.value) return null;
  const [year, month] = reportPeriodInput.value.split('-').map(Number);
  const periodEnd = new Date(year, month, 0);
  const periodEndDate = `${year}-${String(month).padStart(2, '0')}-${String(periodEnd.getDate()).padStart(2, '0')}`;
  return {
    periodEnd,
    periodEndDate,
    assets: assets.filter((asset) => asset.tanggal_pembelian <= periodEndDate),
  };
}

function renderDashboard() {
  const totalValue = assets.reduce((sum, asset) => sum + Number(asset.harga_perolehan || 0), 0);
  const attentionAssets = assets.filter((asset) => /rusak|perbaikan/i.test(asset.kondisi?.nama_kondisi || ''));
  const reportPeriod = getReportPeriod();
  const valuationAssets = reportPeriod?.assets || [];
  const depreciableAssets = reportPeriod
    ? valuationAssets.map((asset) => ({ asset, depreciation: calculateDepreciation(asset, reportPeriod.periodEnd) }))
      .filter((item) => item.depreciation)
    : [];
  const totalDepreciation = depreciableAssets.reduce((sum, item) => sum + item.depreciation.accumulatedDepreciation, 0);
  document.querySelector('#total-assets').textContent = new Intl.NumberFormat('id-ID').format(assets.length);
  document.querySelector('#total-value').textContent = rupiah.format(totalValue);
  document.querySelector('#attention-assets').textContent = new Intl.NumberFormat('id-ID').format(attentionAssets.length);
  document.querySelector('#total-depreciation').textContent = rupiah.format(totalDepreciation);
  const chart = document.querySelector('#depreciation-chart');
  if (!depreciableAssets.length) {
    chart.innerHTML = valuationAssets.length
      ? '<div class="depreciation-empty">Lengkapi umur manfaat aset melalui tombol Edit di Data aset untuk melihat grafik.</div>'
      : `<div class="depreciation-empty">${assets.length ? 'Belum ada data aset pada periode ini.' : 'Belum ada data aset untuk dihitung.'}</div>`;
  } else {
    const maxBookValue = Math.max(...depreciableAssets.map((item) => item.depreciation.bookValue), 1);
    chart.innerHTML = depreciableAssets.map(({ asset, depreciation }) => {
      const percentage = Math.max(2, (depreciation.bookValue / maxBookValue) * 100);
      return `<div class="depreciation-row">
        <div class="depreciation-asset"><span class="asset-name">${escapeHtml(asset.nama_aset)}</span><span class="asset-id">${asset.umur_manfaat_tahun} th · ${escapeHtml(asset.kondisi?.nama_kondisi || '-')}</span></div>
        <div class="depreciation-track" role="img" aria-label="Nilai buku ${escapeHtml(asset.nama_aset)} ${rupiah.format(depreciation.bookValue)}"><span class="depreciation-bar" style="width:${percentage}%"></span></div>
        <strong class="depreciation-value">${escapeHtml(rupiah.format(depreciation.bookValue))}</strong>
      </div>`;
    }).join('');
  }
  const attentionList = document.querySelector('#attention-list');
  if (!attentionAssets.length) {
    attentionList.innerHTML = '<div class="attention-empty">Semua aset dalam kondisi baik.</div>';
    return;
  }
  attentionList.innerHTML = attentionAssets.map((asset) => {
    const condition = asset.kondisi?.nama_kondisi || '-';
    return `<article class="attention-row">
      <div class="attention-asset">
        <span class="attention-mark" aria-hidden="true">!</span>
        <div><div class="asset-name">${escapeHtml(asset.nama_aset)}</div><div class="asset-id">AST-${String(asset.id_aset).padStart(4, '0')} · ${escapeHtml(asset.lokasi?.nama_lokasi || '-')}</div></div>
      </div>
      <span class="condition-badge ${conditionClass(condition)}">${escapeHtml(condition)}</span>
    </article>`;
  }).join('');
}

function renderReports() {
  const reportPeriod = getReportPeriod();
  if (!reportPeriod) return;
  const { periodEnd, assets: periodAssets } = reportPeriod;
  const [year, month] = reportPeriodInput.value.split('-').map(Number);
  const reportRows = periodAssets.map((asset) => ({ asset, depreciation: calculateDepreciation(asset, periodEnd) }));
  const depreciableRows = reportRows.filter((row) => row.depreciation);
  const priorPeriodEnd = new Date(year, month - 1, 0);
  const journalRows = periodAssets.map((asset) => {
    const currentDepreciation = calculateDepreciation(asset, periodEnd);
    const priorDepreciation = calculateDepreciation(asset, priorPeriodEnd);
    const amount = currentDepreciation
      ? Math.max(0, Math.round(currentDepreciation.accumulatedDepreciation) - Math.round(priorDepreciation?.accumulatedDepreciation || 0))
      : 0;
    return { asset, amount };
  }).filter((row) => row.amount > 0);
  const totalAcquisition = periodAssets.reduce((sum, asset) => sum + Number(asset.harga_perolehan || 0), 0);
  const totalDepreciation = depreciableRows.reduce((sum, row) => sum + row.depreciation.accumulatedDepreciation, 0);
  const totalBookValue = depreciableRows.reduce((sum, row) => sum + row.depreciation.bookValue, 0);
  const journalDebitTotal = journalRows.reduce((sum, row) => sum + row.amount, 0);
  const journalCreditTotal = journalRows.reduce((sum, row) => sum + row.amount, 0);
  const isJournalBalanced = journalDebitTotal === journalCreditTotal;
  const reportMonth = new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' }).format(periodEnd);

  document.querySelector('#report-as-of').textContent = `Periode: ${reportMonth}`;
  document.querySelector('#journal-as-of').textContent = `Periode: ${reportMonth}`;
  document.querySelector('#report-asset-count').textContent = new Intl.NumberFormat('id-ID').format(periodAssets.length);
  document.querySelector('#report-acquisition-total').textContent = rupiah.format(totalAcquisition);
  document.querySelector('#report-depreciation-total').textContent = rupiah.format(totalDepreciation);
  document.querySelector('#report-book-value-total').textContent = rupiah.format(totalBookValue);
  document.querySelector('#report-monthly-total').textContent = rupiah.format(depreciableRows.reduce((sum, row) => sum + row.depreciation.monthlyDepreciation, 0));
  document.querySelector('#journal-debit-total').textContent = rupiah.format(journalDebitTotal);
  document.querySelector('#journal-credit-total').textContent = rupiah.format(journalCreditTotal);
  const journalBalance = document.querySelector('#journal-balance');
  journalBalance.textContent = isJournalBalanced ? 'Seimbang' : 'Tidak seimbang';
  journalBalance.classList.toggle('is-balanced', isJournalBalanced);
  journalBalance.classList.toggle('is-unbalanced', !isJournalBalanced);
  updateDepreciationPostingState(journalRows, journalDebitTotal);

  const assetReportBody = document.querySelector('#asset-report-body');
  const depreciationReportBody = document.querySelector('#depreciation-report-body');
  const depreciationJournalBody = document.querySelector('#depreciation-journal-body');
  if (!reportRows.length) {
    assetReportBody.innerHTML = '<tr><td class="table-message" colspan="7">Belum ada aset pada periode ini.</td></tr>';
  } else {
    assetReportBody.innerHTML = reportRows.map(({ asset, depreciation }) => `<tr>
      <td>${escapeHtml(`AST-${String(asset.id_aset).padStart(4, '0')}`)}</td>
      <td><div class="asset-name">${escapeHtml(asset.nama_aset)}</div></td>
      <td>${escapeHtml(asset.kategori?.nama_kategori || '-')}</td>
      <td>${escapeHtml(asset.lokasi?.nama_lokasi || '-')}</td>
      <td class="price-cell">${escapeHtml(rupiah.format(Number(asset.harga_perolehan)))}</td>
      <td class="price-cell">${depreciation ? escapeHtml(rupiah.format(depreciation.accumulatedDepreciation)) : '<span class="unset-value">Belum diatur</span>'}</td>
      <td class="price-cell">${depreciation ? escapeHtml(rupiah.format(depreciation.bookValue)) : '—'}</td>
    </tr>`).join('');
  }
  if (!depreciableRows.length) {
    depreciationReportBody.innerHTML = '<tr><td class="table-message" colspan="6">Belum ada aset dengan umur manfaat pada periode ini.</td></tr>';
  } else {
    depreciationReportBody.innerHTML = depreciableRows.map(({ asset, depreciation }) => `<tr>
      <td>${escapeHtml(`AST-${String(asset.id_aset).padStart(4, '0')}`)}</td>
      <td><div class="asset-name">${escapeHtml(asset.nama_aset)}</div></td>
      <td>${escapeHtml(asset.umur_manfaat_tahun)} tahun</td>
      <td class="price-cell">${escapeHtml(rupiah.format(depreciation.monthlyDepreciation))}</td>
      <td class="price-cell">${escapeHtml(rupiah.format(depreciation.accumulatedDepreciation))}</td>
      <td class="price-cell">${escapeHtml(rupiah.format(depreciation.bookValue))}</td>
    </tr>`).join('');
  }
  if (!journalRows.length) {
    depreciationJournalBody.innerHTML = '<tr><td class="table-message" colspan="6">Tidak ada beban penyusutan untuk periode ini.</td></tr>';
  } else {
    const journalDate = escapeHtml(dateFormatter.format(periodEnd));
    depreciationJournalBody.innerHTML = journalRows.map(({ asset, amount }) => {
      const assetCode = escapeHtml(`AST-${String(asset.id_aset).padStart(4, '0')}`);
      const assetName = escapeHtml(asset.nama_aset);
      const formattedAmount = escapeHtml(rupiah.format(amount));
      return `<tr class="journal-entry-row">
        <td>${journalDate}</td>
        <td>${assetCode}</td>
        <td>${assetName}</td>
        <td>Beban Penyusutan</td>
        <td class="price-cell">${formattedAmount}</td>
        <td class="price-cell">—</td>
      </tr><tr class="journal-entry-row journal-credit-row">
        <td>${journalDate}</td>
        <td>${assetCode}</td>
        <td>${assetName}</td>
        <td>Akumulasi Penyusutan</td>
        <td class="price-cell">—</td>
        <td class="price-cell">${formattedAmount}</td>
      </tr>`;
    }).join('');
  }
}

function conditionClass(name) {
  if (/rusak/i.test(name)) return 'is-danger';
  if (/perbaikan/i.test(name)) return 'is-warning';
  return '';
}

function getFilteredAssets() {
  const query = searchInput.value.trim().toLocaleLowerCase('id-ID');
  const selectedCondition = conditionFilter.value;
  return assets.filter((asset) => (!selectedCondition || String(asset.kondisi_id) === selectedCondition) && [
    asset.nama_aset,
    asset.kategori?.nama_kategori,
    asset.lokasi?.nama_lokasi,
    asset.kondisi?.nama_kondisi,
    String(asset.id_aset),
  ].some((value) => String(value || '').toLocaleLowerCase('id-ID').includes(query)));
}

function openAssetDetail(id) {
  const asset = assets.find((item) => String(item.id_aset) === String(id));
  const reportPeriod = getReportPeriod();
  if (!asset || !reportPeriod) return;

  const asOf = reportPeriod.periodEnd;
  const depreciation = calculateDepreciation(asset, asOf);
  const purchaseDate = new Date(`${asset.tanggal_pembelian}T00:00:00`);
  const hasValidPurchaseDate = !Number.isNaN(purchaseDate.getTime());
  const componentDates = (asset.komponen_biaya || [])
    .map((component) => component.tanggal_siap_digunakan_komponen
      || (component.jenis_komponen === 'AWAL' ? asset.tanggal_siap_digunakan : null))
    .filter((date) => typeof date === 'string')
    .sort();
  const readyDateText = componentDates[0] || asset.tanggal_siap_digunakan;
  const readyDate = typeof readyDateText === 'string'
    ? new Date(`${readyDateText}T00:00:00`)
    : null;
  const depreciationStart = readyDate && !Number.isNaN(readyDate.getTime())
    ? new Intl.DateTimeFormat('id-ID', { month: 'long', year: 'numeric' })
      .format(new Date(readyDate.getFullYear(), readyDate.getMonth() + 1, 1))
    : '—';
  const condition = asset.kondisi?.nama_kondisi || '-';
  const setDetail = (selector, value) => {
    document.querySelector(selector).textContent = value;
  };

  setDetail('#asset-detail-title', asset.nama_aset);
  setDetail('#detail-asset-code', `AST-${String(asset.id_aset).padStart(4, '0')}`);
  setDetail('#detail-asset-id', `${asset.id_aset}`);
  setDetail('#detail-asset-name', asset.nama_aset);
  setDetail('#detail-category', asset.kategori?.nama_kategori || '-');
  setDetail('#detail-location', asset.lokasi?.nama_lokasi || '-');
  const conditionBadge = document.querySelector('#detail-condition');
  conditionBadge.className = `condition-badge ${conditionClass(condition)}`;
  conditionBadge.textContent = condition;
  setDetail('#detail-purchase-date', hasValidPurchaseDate ? dateFormatter.format(purchaseDate) : '—');
  setDetail('#detail-acquisition-cost', rupiah.format(Number(asset.harga_perolehan)));
  setDetail('#detail-useful-life', asset.umur_manfaat_tahun ? `${asset.umur_manfaat_tahun} tahun` : 'Belum diatur');
  setDetail('#detail-residual-value', rupiah.format(Number(asset.nilai_residu || 0)));
  setDetail(
    '#detail-depreciation-start',
    depreciationStart === '—' ? 'Belum siap digunakan' : depreciationStart,
  );
  setDetail('#detail-monthly-depreciation', depreciation ? rupiah.format(depreciation.monthlyDepreciation) : 'Belum tersedia');
  setDetail('#detail-accumulated-depreciation', depreciation ? rupiah.format(depreciation.accumulatedDepreciation) : 'Belum tersedia');
  setDetail('#detail-book-value', depreciation ? rupiah.format(depreciation.bookValue) : 'Belum tersedia');
  setDetail('#detail-as-of', dateFormatter.format(asOf));
  assetDetailDialog.showModal();
}

function renderAssets() {
  const filteredAssets = getFilteredAssets();
  const reportPeriod = getReportPeriod();

  if (!filteredAssets.length) {
    const message = assets.length ? 'Coba kata kunci lain.' : 'Tambahkan aset pertama untuk memulai pencatatan.';
    assetTableBody.innerHTML = `<tr><td class="table-message" colspan="10"><span class="empty-state"><strong>${assets.length ? 'Aset tidak ditemukan' : 'Belum ada data aset'}</strong>${message}</span></td></tr>`;
  } else {
    assetTableBody.innerHTML = filteredAssets.map((asset) => {
      const assetCode = `AST-${String(asset.id_aset).padStart(4, '0')}`;
      const purchaseDate = dateFormatter.format(new Date(`${asset.tanggal_pembelian}T00:00:00`));
      const condition = asset.kondisi?.nama_kondisi || '-';
      const depreciation = reportPeriod ? calculateDepreciation(asset, reportPeriod.periodEnd) : null;
      return `<tr>
        <td><button class="asset-name asset-detail-link" type="button" data-action="detail" data-id="${asset.id_aset}" aria-label="Lihat detail ${escapeHtml(asset.nama_aset)}">${escapeHtml(asset.nama_aset)}</button><div class="asset-id">${escapeHtml(assetCode)}</div></td>
        <td class="category-name">${escapeHtml(asset.kategori?.nama_kategori || '-')}</td>
        <td>${escapeHtml(asset.lokasi?.nama_lokasi || '-')}</td>
        <td><span class="condition-badge ${conditionClass(condition)}">${escapeHtml(condition)}</span></td>
        <td class="date-cell">${escapeHtml(purchaseDate)}</td>
        <td class="price-cell">${escapeHtml(rupiah.format(Number(asset.harga_perolehan)))}</td>
        <td>${asset.umur_manfaat_tahun ? `${escapeHtml(asset.umur_manfaat_tahun)} tahun` : '<span class="unset-value">Belum diatur</span>'}</td>
        <td class="price-cell">${depreciation ? escapeHtml(rupiah.format(depreciation.monthlyDepreciation)) : '—'}</td>
        <td class="price-cell">${depreciation ? escapeHtml(rupiah.format(depreciation.bookValue)) : '—'}</td>
        <td><div class="row-actions"><button class="row-detail-button" type="button" data-action="detail" data-id="${asset.id_aset}" aria-label="Detail ${escapeHtml(asset.nama_aset)}">Detail</button><button class="row-button" type="button" data-action="edit" data-id="${asset.id_aset}" aria-label="Edit ${escapeHtml(asset.nama_aset)}" title="Edit">✎</button><button class="row-button delete" type="button" data-action="delete" data-id="${asset.id_aset}" aria-label="Hapus ${escapeHtml(asset.nama_aset)}" title="Hapus">⌫</button></div></td>
      </tr>`;
    }).join('');
  }
  document.querySelector('#result-count').textContent = `${filteredAssets.length} dari ${assets.length} aset`;
}

function csvCell(value) {
  let text = String(value ?? '');
  if (/^[\s]*[=+\-@]/.test(text)) text = `'${text}`;
  return `"${text.replace(/"/g, '""')}"`;
}

function exportAssetsCsv() {
  const filteredAssets = getFilteredAssets();
  const reportPeriod = getReportPeriod();
  if (!filteredAssets.length) {
    showToast('Tidak ada data untuk diekspor.', true);
    return;
  }

  const rows = [
    ['ID Aset', 'Nama Aset', 'Kategori Aset', 'Lokasi', 'Kondisi Aset', 'Tanggal Pembelian', 'Harga Perolehan (Rp)', 'Umur Manfaat (Tahun)', 'Nilai Residu (Rp)', 'Penyusutan per Bulan (Rp)', 'Akumulasi Penyusutan (Rp)', 'Nilai Buku (Rp)'],
    ...filteredAssets.map((asset) => {
      const depreciation = reportPeriod ? calculateDepreciation(asset, reportPeriod.periodEnd) : null;
      return [
        `AST-${String(asset.id_aset).padStart(4, '0')}`,
        asset.nama_aset,
        asset.kategori?.nama_kategori || '',
        asset.lokasi?.nama_lokasi || '',
        asset.kondisi?.nama_kondisi || '',
        asset.tanggal_pembelian,
        Number(asset.harga_perolehan),
        asset.umur_manfaat_tahun || '',
        Number(asset.nilai_residu || 0),
        depreciation ? Math.round(depreciation.monthlyDepreciation) : '',
        depreciation ? Math.round(depreciation.accumulatedDepreciation) : '',
        depreciation ? Math.round(depreciation.bookValue) : '',
      ];
    }),
  ];
  const csv = `\uFEFF${rows.map((row) => row.map(csvCell).join(';')).join('\r\n')}`;
  const downloadUrl = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const downloadLink = document.createElement('a');
  downloadLink.href = downloadUrl;
  downloadLink.download = `aset-catering-${new Date().toISOString().slice(0, 10)}.csv`;
  downloadLink.click();
  window.setTimeout(() => URL.revokeObjectURL(downloadUrl), 1000);
  showToast(`${filteredAssets.length} aset diekspor ke CSV.`);
}

function showToast(message, isError = false) {
  window.clearTimeout(toastTimer);
  toast.textContent = message;
  toast.classList.toggle('error', isError);
  toast.classList.add('visible');
  toastTimer = window.setTimeout(() => toast.classList.remove('visible'), 3200);
}

function openDialog(asset = null) {
  editingId = asset?.id_aset ?? null;
  assetForm.reset();
  const readyDateInput = assetForm.elements.tanggal_siap_digunakan;
  const readyDateHint = readyDateInput.parentElement.querySelector('.field-hint');
  readyDateInput.disabled = false;
  readyDateHint.textContent = 'Kosongkan jika aset belum siap digunakan.';
  formError.hidden = true;
  formError.textContent = '';
  document.querySelector('#dialog-kicker').textContent = asset ? 'UBAH DATA ASET' : 'ASET BARU';
  document.querySelector('#dialog-title').textContent = asset ? 'Edit aset' : 'Tambah aset';
  document.querySelector('.save-label').textContent = asset ? 'Simpan perubahan' : 'Simpan aset';
  document.querySelector('#save-button').disabled = Boolean(referenceLoadError);
  if (referenceLoadError) {
    formError.textContent = referenceLoadError;
    formError.hidden = false;
  }
  if (asset) {
    for (const field of ['nama_aset', 'kategori_id', 'lokasi_id', 'kondisi_id', 'tanggal_pembelian', 'tanggal_siap_digunakan', 'harga_perolehan', 'umur_manfaat_tahun', 'nilai_residu']) {
      assetForm.elements[field].value = asset[field] ?? asset[{
        kategori_id: 'kategori_id', lokasi_id: 'lokasi_id', kondisi_id: 'kondisi_id',
      }[field]] ?? '';
    }
    readyDateInput.disabled = (asset.komponen_biaya || []).some(
      (component) => component.jenis_komponen === 'AWAL'
        && component.tanggal_siap_digunakan_komponen,
    );
    if (readyDateInput.disabled) {
      readyDateHint.textContent = 'Tanggal komponen awal sudah tercatat dan tidak dapat diubah di form ini.';
    }
  }
  assetDialog.showModal();
  assetForm.elements.nama_aset.focus();
}

async function submitAsset(event) {
  event.preventDefault();
  if (referenceLoadError) {
    formError.textContent = referenceLoadError;
    formError.hidden = false;
    return;
  }
  const formData = new FormData(assetForm);
  const payload = Object.fromEntries(formData.entries());
  payload.harga_perolehan = Number(payload.harga_perolehan);
  payload.umur_manfaat_tahun = Number(payload.umur_manfaat_tahun);
  payload.nilai_residu = Number(payload.nilai_residu);
  payload.tanggal_siap_digunakan = assetForm.elements.tanggal_siap_digunakan.value || null;
  if (payload.tanggal_siap_digunakan
      && (!isValidISODate(payload.tanggal_siap_digunakan)
        || payload.tanggal_siap_digunakan < payload.tanggal_pembelian)) {
    formError.textContent = 'Tanggal siap digunakan harus valid dan tidak boleh lebih awal dari tanggal pembelian.';
    formError.hidden = false;
    return;
  }
  if (!Number.isInteger(payload.umur_manfaat_tahun) || payload.umur_manfaat_tahun < 1 || payload.umur_manfaat_tahun > 100) {
    formError.textContent = 'Umur manfaat harus antara 1 sampai 100 tahun.';
    formError.hidden = false;
    return;
  }
  if (!Number.isFinite(payload.nilai_residu) || payload.nilai_residu < 0 || payload.nilai_residu > payload.harga_perolehan) {
    formError.textContent = 'Nilai residu harus antara 0 dan harga perolehan.';
    formError.hidden = false;
    return;
  }
  const saveButton = document.querySelector('#save-button');
  saveButton.disabled = true;
  formError.hidden = true;
  try {
    await api(editingId ? `/aset?id_aset=eq.${editingId}` : '/aset', {
      method: editingId ? 'PATCH' : 'POST',
      body: JSON.stringify(payload),
    });
    assetDialog.close();
    showToast(editingId ? 'Perubahan aset berhasil disimpan.' : 'Aset baru berhasil ditambahkan.');
    await loadAssets();
  } catch (error) {
    formError.textContent = friendlyError(error);
    formError.hidden = false;
  } finally {
    saveButton.disabled = false;
  }
}

async function deleteAsset(id) {
  const asset = assets.find((item) => String(item.id_aset) === String(id));
  if (!asset || !window.confirm(`Hapus aset "${asset.nama_aset}"? Tindakan ini tidak dapat dibatalkan.`)) return;
  try {
    await api(`/aset?id_aset=eq.${id}`, { method: 'DELETE' });
    showToast('Aset berhasil dihapus.');
    await loadAssets();
  } catch (error) {
    showToast(friendlyError(error), true);
  }
}

document.querySelector('#today-label').textContent = new Intl.DateTimeFormat('id-ID', {
  weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
}).format(new Date());
function activateAcquisitionTab(name) {
  document.querySelectorAll('[data-acquisition-tab]').forEach((tab) => {
    const active = tab.dataset.acquisitionTab === name;
    tab.classList.toggle('is-active', active);
    tab.setAttribute('aria-selected', String(active));
    tab.tabIndex = active ? 0 : -1;
  });
  document.querySelectorAll('[data-acquisition-panel]').forEach((panel) => {
    panel.hidden = panel.dataset.acquisitionPanel !== name;
  });
}

function activateView() {
  const requestedView = location.hash.slice(1);
  const activeView = ['dashboard', 'data-aset', 'data-akun', 'saldo-awal', 'jurnal-perolehan', 'jurnal-penyusutan', 'buku-besar', 'laporan'].includes(requestedView) ? requestedView : 'dashboard';
  document.querySelectorAll('.page-view').forEach((view) => {
    view.hidden = view.id !== activeView;
  });
  document.querySelectorAll('.primary-nav .nav-link').forEach((link) => {
    link.classList.toggle('active', link.hash === `#${activeView}`);
  });
  if (activeView === 'data-akun') loadAccounts();
  if (activeView === 'saldo-awal') loadOpeningBalancePage();
  if (activeView === 'jurnal-perolehan') loadAcquisitionPage();
  if (activeView === 'jurnal-penyusutan') loadDepreciationPostingData();
  if (activeView === 'buku-besar') loadLedgerPage();
}
window.addEventListener('hashchange', activateView);
activateView();
const currentDate = new Date();
reportPeriodInput.value = `${currentDate.getFullYear()}-${String(currentDate.getMonth() + 1).padStart(2, '0')}`;
journalPeriodInput.value = reportPeriodInput.value;
ledgerPeriodInput.value = reportPeriodInput.value;
document.querySelector('#add-asset-button').addEventListener('click', () => openDialog());
document.querySelector('#add-asset-from-list').addEventListener('click', () => openDialog());
document.querySelector('#add-account-button').addEventListener('click', () => openAccountDialog());
document.querySelector('#close-dialog-button').addEventListener('click', () => assetDialog.close());
document.querySelector('#cancel-dialog-button').addEventListener('click', () => assetDialog.close());
document.querySelector('#close-account-dialog-button').addEventListener('click', () => accountDialog.close());
document.querySelector('#cancel-account-dialog-button').addEventListener('click', () => accountDialog.close());
document.querySelector('#close-asset-detail-button').addEventListener('click', () => assetDetailDialog.close());
document.querySelector('#close-asset-detail-action').addEventListener('click', () => assetDetailDialog.close());
document.querySelector('#refresh-button').addEventListener('click', loadAssets);
document.querySelector('#refresh-accounts-button').addEventListener('click', loadAccounts);
document.querySelector('#export-button').addEventListener('click', exportAssetsCsv);
searchInput.addEventListener('input', renderAssets);
conditionFilter.addEventListener('change', renderAssets);
accountSearchInput.addEventListener('input', renderAccounts);
accountTypeFilter.addEventListener('change', renderAccounts);
openingBalanceBody.addEventListener('input', () => updateOpeningBalanceTotals(
  openingBalanceJournals.find((journal) => journal.jenis_jurnal === 'Saldo Awal'),
));
openingBalanceForm.addEventListener('submit', submitOpeningBalance);
journalPeriodInput.addEventListener('change', () => {
  reportPeriodInput.value = journalPeriodInput.value;
  renderReports();
  renderDashboard();
  renderAssets();
});
reportPeriodInput.addEventListener('change', () => {
  journalPeriodInput.value = reportPeriodInput.value;
  renderReports();
  renderDashboard();
  renderAssets();
});
document.querySelector('#print-report-button').addEventListener('click', () => window.print());
document.querySelector('#print-journal-button').addEventListener('click', () => window.print());
document.querySelector('#print-ledger-button').addEventListener('click', () => window.print());
document.querySelector('#post-depreciation-button').addEventListener('click', postDepreciationJournal);
depreciationExpenseAccountSelect.addEventListener('change', () => renderReports());
depreciationAccumulatedAccountSelect.addEventListener('change', () => renderReports());
ledgerPeriodInput.addEventListener('change', renderLedger);
assetForm.addEventListener('submit', submitAsset);
accountForm.addEventListener('submit', submitAccount);
acquisitionAssetSelect.addEventListener('change', renderAcquisitionPreview);
acquisitionForm.addEventListener('submit', submitAcquisitionJournal);
document.querySelectorAll('[data-acquisition-tab]').forEach((tab) => {
  tab.addEventListener('click', () => activateAcquisitionTab(tab.dataset.acquisitionTab));
});
directAcquisitionForm.addEventListener('submit', (event) => submitAcquisitionRpc(
  event,
  directAcquisitionForm,
  'direct',
  '/api/perolehan/langsung',
  buildDirectAcquisitionPayload,
  '#direct-acquisition-error',
  'Perolehan langsung berhasil dicatat.',
));
pendingAcquisitionForm.addEventListener('submit', (event) => submitAcquisitionRpc(
  event,
  pendingAcquisitionForm,
  'pending',
  '/api/perolehan/tertunda',
  buildPendingAcquisitionPayload,
  '#pending-acquisition-error',
  'Pembelian tertunda berhasil dicatat.',
));
advanceAcquisitionForm.addEventListener('submit', (event) => submitAcquisitionRpc(
  event,
  advanceAcquisitionForm,
  'advance',
  '/api/perolehan/uang-muka',
  buildAdvanceAcquisitionPayload,
  '#advance-acquisition-error',
  'Uang muka berhasil dicatat.',
));
advanceTransferForm.addEventListener('submit', (event) => submitAcquisitionRpc(
  event,
  advanceTransferForm,
  'advance-transfer',
  '/api/perolehan/pindahkan-uang-muka',
  buildAdvanceTransferPayload,
  '#advance-transfer-error',
  'Pemindahan uang muka berhasil dicatat.',
));
acquisitionActionForm.addEventListener('submit', (event) => submitAcquisitionRpc(
  event,
  acquisitionActionForm,
  'action',
  '/api/perolehan/batalkan-koreksi',
  buildAcquisitionActionPayload,
  '#acquisition-action-error',
  'Tindakan perolehan berhasil dicatat.',
));
advanceTransferForm.elements.id_perolehan.addEventListener('change', updateAdvanceTransferFields);
acquisitionActionForm.elements.id_perolehan.addEventListener('change', updateAcquisitionActionFields);
acquisitionActionForm.elements.jenis_tindakan.addEventListener('change', updateAcquisitionActionFields);
document.querySelector('#refresh-acquisition-history').addEventListener('click', loadAcquisitionPage);
allocationTransactionSelect.addEventListener('change', () => {
  const transaction = selectedAllocationTransaction();
  const history = transaction && acquisitionTransactions.find(
    (item) => String(item.id_perolehan) === String(transaction.id_perolehan),
  );
  allocationDateInput.min = history?.tanggal_jurnal_terakhir || transaction?.tanggal_transaksi || '';
  if (transaction
      && (!isValidISODate(allocationDateInput.value)
        || allocationDateInput.value < allocationDateInput.min)) {
    allocationDateInput.value = allocationDateInput.min;
  }
  updateAllocationRows();
});
allocationDateInput.addEventListener('change', updateAllocationRows);
document.querySelector('#add-allocation-row').addEventListener('click', appendAllocationRow);
allocationRows.addEventListener('click', (event) => {
  const removeButton = event.target.closest('[data-remove-allocation]');
  if (!removeButton) return;
  removeButton.closest('.allocation-row').remove();
  allocationRows.querySelectorAll('.allocation-row-title').forEach((title, index) => {
    title.textContent = `Item alokasi ${index + 1}`;
  });
  updateAllocationRows();
});
allocationForm.addEventListener('submit', submitAllocation);
accountTableBody.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-account-action]');
  if (!button) return;
  if (button.dataset.accountAction === 'edit') {
    const account = accounts.find((item) => String(item.id_akun) === button.dataset.id);
    if (account) openAccountDialog(account);
  } else if (button.dataset.accountAction === 'toggle') {
    toggleAccountStatus(button.dataset.id);
  }
});
assetTableBody.addEventListener('click', (event) => {
  const button = event.target.closest('button[data-action]');
  if (!button) return;
  if (button.dataset.action === 'detail') {
    openAssetDetail(button.dataset.id);
  } else if (button.dataset.action === 'edit') {
    const asset = assets.find((item) => String(item.id_aset) === button.dataset.id);
    if (asset) openDialog(asset);
  } else if (button.dataset.action === 'delete') {
    deleteAsset(button.dataset.id);
  }
});
document.addEventListener('keydown', (event) => {
  if (event.key === '/' && !['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) {
    event.preventDefault();
    searchInput.focus();
  }
});

document.querySelector('#demo-login-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const loginForm = event.currentTarget;
  const errorMessage = document.querySelector('#demo-login-error');
  const username = loginForm.elements.username.value.trim();
  const password = loginForm.elements.password.value;
  const submitButton = loginForm.querySelector('button[type="submit"]');
  errorMessage.hidden = true;
  submitButton.disabled = true;

  try {
    const session = await callEdgeAction('login', { username, password }, null);
    if (typeof session.token !== 'string'
        || typeof session.expires_at !== 'string'
        || !Number.isFinite(Date.parse(session.expires_at))
        || Date.parse(session.expires_at) <= Date.now()) {
      throw new Error('Respons sesi dari Edge Function tidak valid.');
    }

    edgeSession = { token: session.token, expires_at: session.expires_at };
    try {
      sessionStorage.setItem(EDGE_SESSION_STORAGE_KEY, JSON.stringify(edgeSession));
    } catch {
      clearEdgeSession();
      throw new Error('Browser tidak dapat menyimpan sesi. Aktifkan penyimpanan sesi lalu coba lagi.');
    }

    errorMessage.hidden = true;
    loginForm.elements.password.value = '';
    document.querySelector('#demo-login').hidden = true;
    document.querySelector('#app-shell').hidden = false;
    document.querySelector('.primary-nav .nav-link.active')?.focus();
    await loadAssets();
  } catch (error) {
    errorMessage.textContent = error.message || 'Login gagal. Periksa koneksi dan coba lagi.';
    errorMessage.hidden = false;
  } finally {
    submitButton.disabled = false;
  }
});

document.querySelector('#demo-logout-button').addEventListener('click', () => {
  clearEdgeSession();
  showDemoLogin();
  document.querySelector('#demo-username').focus();
});

(async function initialize() {
  let referencesLoaded = false;
  try {
    await loadReferences();
    referencesLoaded = true;
  } catch (error) {
    assetTableBody.innerHTML = `<tr><td class="table-message" colspan="10">${escapeHtml(error.message)}</td></tr>`;
    document.querySelector('#result-count').textContent = 'Referensi gagal dimuat';
    showToast(error.message, true);
  }

  if (!referencesLoaded || !edgeSession?.token) return;
  try {
    const session = await callEdgeAction('verify-session', {}, edgeSession.token);
    if (session.authenticated !== true) throw new Error('Sesi tidak valid.');
    document.querySelector('#demo-login').hidden = true;
    document.querySelector('#app-shell').hidden = false;
    await loadAssets();
  } catch (error) {
    clearEdgeSession();
    showDemoLogin(error.status === 401
      ? 'Sesi berakhir. Silakan masuk kembali.'
      : 'Sesi tidak dapat diverifikasi. Silakan masuk kembali.');
  }
})();
