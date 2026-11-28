import { createClient } from "npm:@supabase/supabase-js@2";

type JsonObject = Record<string, unknown>;

const SESSION_TTL_SECONDS = 20 * 60;
const MAX_BODY_BYTES = 1_000_000;
const encoder = new TextEncoder();

const acquisitionRpcRoutes = {
  catat_perolehan_langsung: {
    required: [
      "nama_aset",
      "kategori_id",
      "lokasi_id",
      "kondisi_id",
      "tanggal_pembelian",
      "harga_perolehan",
      "umur_manfaat_tahun",
      "nilai_residu",
      "akun_sumber_id",
    ],
    optional: ["tanggal_siap_digunakan", "pemasok_referensi", "nomor_bukti"],
  },
  catat_perolehan_tertunda: {
    required: ["tanggal_transaksi", "nilai_transaksi", "akun_sumber_id"],
    optional: ["pemasok_referensi", "nomor_bukti"],
  },
  catat_uang_muka: {
    required: ["tanggal_transaksi", "nilai_transaksi", "akun_sumber_id"],
    optional: ["pemasok_referensi", "nomor_bukti"],
  },
  pindahkan_uang_muka_ke_penampung: {
    required: ["id_perolehan", "tanggal_pemindahan", "nilai_pemindahan"],
    optional: ["keterangan"],
  },
  batalkan_atau_koreksi_perolehan: {
    required: ["id_perolehan", "jenis_tindakan", "tanggal_tindakan"],
    optional: [
      "akun_sumber_baru_id",
      "nilai_penampung_baru",
      "nilai_uang_muka_baru",
      "keterangan",
    ],
  },
} as const;

const allowedActions = new Set([
  "login",
  "verify-session",
  "aset-penyusutan",
  "perolehan-menunggu-alokasi",
  "perolehan-menunggu-pemindahan",
  "perolehan-konfigurasi",
  "perolehan-riwayat",
  ...Object.keys(acquisitionRpcRoutes),
  "selesaikan_alokasi",
]);

function isObject(value: unknown): value is JsonObject {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isValidISODate(value: unknown): value is string {
  if (typeof value !== "string") return false;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  return date.getUTCFullYear() === Number(match[1])
    && date.getUTCMonth() === Number(match[2]) - 1
    && date.getUTCDate() === Number(match[3]);
}

function isPositiveSafeInteger(value: unknown): value is number {
  return Number.isSafeInteger(value) && Number(value) > 0;
}

function isValidMoney(value: unknown): value is number {
  return typeof value === "number"
    && Number.isFinite(value)
    && value > 0
    && value <= 9999999999999.99
    && Math.abs(value * 100 - Math.round(value * 100)) < 1e-7;
}

function isOptionalText(value: unknown): boolean {
  return value == null || typeof value === "string";
}

function jsonResponse(
  body: unknown,
  status: number,
  corsHeaders: HeadersInit,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function getCorsHeaders(request: Request): HeadersInit | null {
  const origins = (Deno.env.get("FEBRINA_ALLOWED_ORIGINS") || "")
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
  const origin = request.headers.get("Origin");
  if (!origin || !origins.includes(origin)) return null;

  return {
    "Access-Control-Allow-Origin": origin,
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Max-Age": "600",
    "Vary": "Origin",
  };
}

function base64UrlEncode(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

function base64UrlDecode(value: string): Uint8Array {
  const normalized = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = normalized + "=".repeat((4 - normalized.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (character) => character.charCodeAt(0));
}

async function importSessionKey(secret: string, usage: KeyUsage[]): Promise<CryptoKey> {
  return await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    usage,
  );
}

async function createSessionToken(username: string, secret: string): Promise<{ token: string; expiresAt: string }> {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    iss: "febrina-api",
    aud: "febrina",
    sub: username,
    iat: now,
    exp: now + SESSION_TTL_SECONDS,
  };
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ alg: "HS256", typ: "JWT" })));
  const payload = base64UrlEncode(encoder.encode(JSON.stringify(claims)));
  const signingInput = `${header}.${payload}`;
  const key = await importSessionKey(secret, ["sign"]);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(signingInput));
  return {
    token: `${signingInput}.${base64UrlEncode(new Uint8Array(signature))}`,
    expiresAt: new Date(claims.exp * 1000).toISOString(),
  };
}

async function verifySessionToken(
  token: string | null,
  secret: string,
  expectedUsername: string,
): Promise<{ valid: true; expiresAt: string } | { valid: false }> {
  if (!token || token.length > 4096) return { valid: false };
  const parts = token.split(".");
  if (parts.length !== 3) return { valid: false };

  try {
    const header = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[0])));
    const claims = JSON.parse(new TextDecoder().decode(base64UrlDecode(parts[1])));
    if (!isObject(header) || header.alg !== "HS256" || header.typ !== "JWT"
        || !isObject(claims)
        || claims.iss !== "febrina-api"
        || claims.aud !== "febrina"
        || claims.sub !== expectedUsername
        || !Number.isInteger(claims.iat)
        || !Number.isInteger(claims.exp)) {
      return { valid: false };
    }

    const now = Math.floor(Date.now() / 1000);
    if (Number(claims.iat) > now + 60
        || Number(claims.exp) <= now
        || Number(claims.exp) - Number(claims.iat) > SESSION_TTL_SECONDS) {
      return { valid: false };
    }

    const key = await importSessionKey(secret, ["verify"]);
    const signingInput = `${parts[0]}.${parts[1]}`;
    const verified = await crypto.subtle.verify(
      "HMAC",
      key,
      base64UrlDecode(parts[2]),
      encoder.encode(signingInput),
    );
    if (!verified) return { valid: false };

    return {
      valid: true,
      expiresAt: new Date(Number(claims.exp) * 1000).toISOString(),
    };
  } catch {
    return { valid: false };
  }
}

function bearerToken(request: Request): string | null {
  const header = request.headers.get("Authorization") || "";
  const match = /^Bearer\s+(.+)$/i.exec(header);
  return match?.[1] || null;
}

function validateIdempotentRequest(
  body: JsonObject,
  requiredFields: readonly string[],
  optionalFields: readonly string[],
): { error: string } | { idempotencyKey: string; payload: JsonObject } {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(String(body.p_kunci_idempotensi || ""))
      || Object.keys(body).some((key) => !["action", "p_kunci_idempotensi", "p_payload"].includes(key))) {
    return { error: "Permintaan harus memuat kunci idempotensi UUID yang valid dan payload." };
  }
  const payload = body.p_payload;
  if (!isObject(payload)) return { error: "Payload transaksi harus berupa objek." };

  const allowedFields = [...requiredFields, ...optionalFields];
  if (requiredFields.some((field) => !Object.prototype.hasOwnProperty.call(payload, field))
      || Object.keys(payload).some((field) => !allowedFields.includes(field))) {
    return { error: "Payload transaksi memuat field yang tidak dikenal atau field wajib yang belum diisi." };
  }
  return { idempotencyKey: String(body.p_kunci_idempotensi), payload };
}

function validateAcquisitionPayload(operation: string, payload: JsonObject): string {
  if (operation === "catat_perolehan_langsung") {
    if (typeof payload.nama_aset !== "string" || !payload.nama_aset.trim()
        || payload.nama_aset.trim().length > 120
        || ![
          payload.kategori_id,
          payload.lokasi_id,
          payload.kondisi_id,
          payload.akun_sumber_id,
        ].every(isPositiveSafeInteger)
        || !isValidISODate(payload.tanggal_pembelian)
        || !isValidMoney(payload.harga_perolehan)
        || !Number.isInteger(payload.umur_manfaat_tahun)
        || Number(payload.umur_manfaat_tahun) < 1
        || Number(payload.umur_manfaat_tahun) > 100
        || typeof payload.nilai_residu !== "number"
        || !Number.isFinite(payload.nilai_residu)
        || payload.nilai_residu < 0
        || payload.nilai_residu > Number(payload.harga_perolehan)
        || Math.abs(payload.nilai_residu * 100 - Math.round(payload.nilai_residu * 100)) >= 1e-7
        || (payload.tanggal_siap_digunakan != null
          && (!isValidISODate(payload.tanggal_siap_digunakan)
            || payload.tanggal_siap_digunakan < payload.tanggal_pembelian))
        || !isOptionalText(payload.pemasok_referensi)
        || !isOptionalText(payload.nomor_bukti)) {
      return "Data perolehan langsung tidak valid. Periksa identitas aset, tanggal, nilai, umur manfaat, nilai residu, dan akun sumber.";
    }
    return "";
  }

  if (operation === "catat_perolehan_tertunda" || operation === "catat_uang_muka") {
    if (!isValidISODate(payload.tanggal_transaksi)
        || !isValidMoney(payload.nilai_transaksi)
        || !isPositiveSafeInteger(payload.akun_sumber_id)
        || !isOptionalText(payload.pemasok_referensi)
        || !isOptionalText(payload.nomor_bukti)) {
      return "Tanggal, nilai, akun sumber, pemasok, atau nomor bukti transaksi tidak valid.";
    }
    return "";
  }

  if (operation === "pindahkan_uang_muka_ke_penampung") {
    if (!isPositiveSafeInteger(payload.id_perolehan)
        || !isValidISODate(payload.tanggal_pemindahan)
        || !isValidMoney(payload.nilai_pemindahan)
        || !isOptionalText(payload.keterangan)) {
      return "ID transaksi, tanggal pemindahan, nilai, atau keterangan tidak valid.";
    }
    return "";
  }

  if (operation === "batalkan_atau_koreksi_perolehan") {
    if (!isPositiveSafeInteger(payload.id_perolehan)
        || !["PEMBATALAN", "KOREKSI"].includes(String(payload.jenis_tindakan))
        || !isValidISODate(payload.tanggal_tindakan)
        || !isOptionalText(payload.keterangan)) {
      return "ID transaksi, jenis tindakan, tanggal, atau keterangan tidak valid.";
    }
    if (payload.jenis_tindakan === "PEMBATALAN") {
      return [
        "akun_sumber_baru_id",
        "nilai_penampung_baru",
        "nilai_uang_muka_baru",
      ].some((field) => Object.prototype.hasOwnProperty.call(payload, field))
        ? "Payload pembatalan tidak boleh memuat field koreksi."
        : "";
    }

    if (!isPositiveSafeInteger(payload.akun_sumber_baru_id)
        || typeof payload.nilai_penampung_baru !== "number"
        || !Number.isFinite(payload.nilai_penampung_baru)
        || payload.nilai_penampung_baru < 0
        || payload.nilai_penampung_baru > 9999999999999.99
        || Math.abs(payload.nilai_penampung_baru * 100
          - Math.round(payload.nilai_penampung_baru * 100)) >= 1e-7
        || (payload.nilai_uang_muka_baru != null
          && (typeof payload.nilai_uang_muka_baru !== "number"
            || !Number.isFinite(payload.nilai_uang_muka_baru)
            || payload.nilai_uang_muka_baru < 0
            || payload.nilai_uang_muka_baru > 9999999999999.99
            || Math.abs(payload.nilai_uang_muka_baru * 100
              - Math.round(payload.nilai_uang_muka_baru * 100)) >= 1e-7))) {
      return "Field akun sumber dan saldo baru untuk koreksi tidak valid.";
    }
    return "";
  }
  return "Operasi perolehan tidak didukung.";
}

function validateAllocationRequest(body: JsonObject):
  | { error: string }
  | { idempotencyKey: string; payload: JsonObject } {
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (!uuidPattern.test(String(body.p_kunci_idempotensi || ""))) {
    return { error: "Kunci idempotensi harus berupa UUID yang valid." };
  }
  const payload = body.p_payload;
  if (!isObject(payload)) return { error: "Payload alokasi harus berupa objek." };

  const allowedPayloadFields = ["id_perolehan", "tanggal_alokasi", "keterangan", "alokasi"];
  if (Object.keys(body).some((key) =>
    !["action", "p_kunci_idempotensi", "p_payload"].includes(key))
      || Object.keys(payload).some((key) => !allowedPayloadFields.includes(key))) {
    return { error: "Payload memuat field yang tidak dikenal." };
  }
  if (!isPositiveSafeInteger(payload.id_perolehan)
      || !isValidISODate(payload.tanggal_alokasi)
      || !Array.isArray(payload.alokasi)
      || payload.alokasi.length === 0
      || (payload.keterangan != null && typeof payload.keterangan !== "string")) {
    return { error: "ID transaksi, tanggal alokasi, keterangan, atau daftar alokasi tidak valid." };
  }

  const allowedItemFields = [
    "kunci_item",
    "deskripsi_item",
    "nilai_alokasi",
    "klasifikasi",
    "akun_tujuan_id",
    "id_aset",
    "nama_aset",
    "kategori_id",
    "lokasi_id",
    "kondisi_id",
    "tanggal_pembelian",
    "harga_perolehan",
    "umur_manfaat_tahun",
    "nilai_residu",
    "tanggal_siap_digunakan",
  ];
  const classifications = ["ASET_TETAP", "PERSEDIAAN", "PERLENGKAPAN", "BEBAN", "AKUN_LAIN"];
  const itemKeys = new Set<string>();

  for (const rawItem of payload.alokasi) {
    if (!isObject(rawItem)
        || Object.keys(rawItem).some((key) => !allowedItemFields.includes(key))) {
      return { error: "Setiap baris alokasi harus berupa objek dengan field yang dikenal." };
    }
    const item = rawItem;
    const itemKey = typeof item.kunci_item === "string" ? item.kunci_item.trim() : "";
    const description = typeof item.deskripsi_item === "string" ? item.deskripsi_item.trim() : "";
    if (!itemKey || !description || itemKeys.has(itemKey)
        || !isValidMoney(item.nilai_alokasi)
        || !classifications.includes(String(item.klasifikasi))) {
      return { error: "Kunci, deskripsi, nilai, atau klasifikasi alokasi tidak valid." };
    }
    itemKeys.add(itemKey);

    if (item.klasifikasi === "ASET_TETAP") {
      if (item.akun_tujuan_id != null) {
        return { error: "Alokasi aset tetap tidak boleh memilih akun tujuan secara langsung." };
      }
      const hasExistingAsset = isPositiveSafeInteger(item.id_aset);
      if (item.id_aset != null && !hasExistingAsset) {
        return { error: "ID aset harus bilangan bulat positif atau null." };
      }

      if (hasExistingAsset) {
        if (!Object.prototype.hasOwnProperty.call(item, "tanggal_siap_digunakan")
            || (item.tanggal_siap_digunakan !== null
              && (!isValidISODate(item.tanggal_siap_digunakan)
                || item.tanggal_siap_digunakan < payload.tanggal_alokasi))
            || [
              "nama_aset",
              "kategori_id",
              "lokasi_id",
              "kondisi_id",
              "tanggal_pembelian",
              "harga_perolehan",
              "umur_manfaat_tahun",
              "nilai_residu",
            ].some((key) => Object.prototype.hasOwnProperty.call(item, key))) {
          return { error: "Data alokasi ke aset terdaftar tidak valid." };
        }
      } else {
        const newAssetFields = [
          "nama_aset",
          "kategori_id",
          "lokasi_id",
          "kondisi_id",
          "tanggal_pembelian",
          "harga_perolehan",
          "umur_manfaat_tahun",
          "nilai_residu",
        ];
        if (!newAssetFields.every((key) => Object.prototype.hasOwnProperty.call(item, key))
            || typeof item.nama_aset !== "string"
            || !item.nama_aset.trim()
            || item.nama_aset.trim().length > 120
            || ![item.kategori_id, item.lokasi_id, item.kondisi_id].every(isPositiveSafeInteger)
            || !isValidISODate(item.tanggal_pembelian)
            || !isValidMoney(item.harga_perolehan)
            || item.harga_perolehan !== item.nilai_alokasi
            || !Number.isInteger(item.umur_manfaat_tahun)
            || Number(item.umur_manfaat_tahun) < 1
            || Number(item.umur_manfaat_tahun) > 100
            || typeof item.nilai_residu !== "number"
            || !Number.isFinite(item.nilai_residu)
            || item.nilai_residu < 0
            || item.nilai_residu > 9999999999999.99
            || Math.abs(item.nilai_residu * 100 - Math.round(item.nilai_residu * 100)) >= 1e-7
            || item.nilai_residu > Number(item.harga_perolehan)
            || (item.tanggal_siap_digunakan != null
              && (!isValidISODate(item.tanggal_siap_digunakan)
                || item.tanggal_siap_digunakan < item.tanggal_pembelian
                || item.tanggal_siap_digunakan < payload.tanggal_alokasi))) {
          return { error: "Data aset baru pada baris alokasi tidak valid." };
        }
      }
    } else if (!isPositiveSafeInteger(item.akun_tujuan_id)
        || item.id_aset != null
        || [
          "nama_aset",
          "kategori_id",
          "lokasi_id",
          "kondisi_id",
          "tanggal_pembelian",
          "harga_perolehan",
          "umur_manfaat_tahun",
          "nilai_residu",
          "tanggal_siap_digunakan",
        ].some((key) => Object.prototype.hasOwnProperty.call(item, key))) {
      return { error: "Alokasi non-aset tetap wajib memiliki akun tujuan yang valid." };
    }
  }

  return {
    idempotencyKey: String(body.p_kunci_idempotensi),
    payload,
  };
}

function rpcHttpStatus(error: { code?: string }): number {
  if (error.code === "P0002") return 404;
  if (error.code === "23505" || error.code === "55000") return 409;
  if (/^(22|23)/.test(error.code || "")) return 422;
  return 502;
}

function rpcClientErrorMessage(operation: string, status: number): string {
  if (status === 404) return "Transaksi atau data terkait tidak ditemukan.";
  if (status === 409) return "Transaksi tidak dapat diproses karena bertentangan dengan data atau riwayat yang ada.";
  if (status === 422) return "Data transaksi tidak valid atau tidak memenuhi aturan pencatatan.";
  return operation === "selesaikan_alokasi"
    ? "Layanan gagal mencatat alokasi."
    : `Layanan gagal menjalankan ${operation}.`;
}

function databaseErrorResponse(error: { code?: string; message?: string; details?: string }) {
  console.error("Supabase query gagal:", error.code, error.message);
  if (error.code === "23503"
      && /jurnal_id_aset_fkey|foreign key constraint.*jurnal/i.test(
        [error.message, error.details].filter(Boolean).join(" "),
      )) {
    return { status: 409, body: { error: "Aset tidak dapat dihapus karena sudah memiliki riwayat transaksi jurnal." } };
  }
  return error.code === "PGRST116"
    ? { status: 404, body: { error: "Data aset tidak ditemukan." } }
    : { status: 400, body: { error: "Data tidak valid atau gagal disimpan." } };
}

async function getAssetDepreciationData(supabase: ReturnType<typeof createClient>) {
  const [assetResult, componentResult] = await Promise.all([
    supabase
      .from("aset")
      .select("id_aset, nama_aset, kategori_id, lokasi_id, kondisi_id, tanggal_pembelian, tanggal_siap_digunakan, harga_perolehan, umur_manfaat_tahun, nilai_residu, kategori:kategori_aset(id_kategori, nama_kategori), lokasi:lokasi(id_lokasi, nama_lokasi), kondisi:kondisi_aset(id_kondisi, nama_kondisi)")
      .order("id_aset", { ascending: false }),
    supabase
      .from("perolehan_alokasi")
      .select("id_aset, jenis_komponen, nilai_alokasi, nilai_residu_komponen, umur_manfaat_bulan_komponen, tanggal_siap_digunakan_komponen")
      .not("id_aset", "is", null),
  ]);
  const error = assetResult.error || componentResult.error;
  if (error) return databaseErrorResponse(error);

  const componentsByAsset = new Map<string, unknown[]>();
  for (const component of componentResult.data || []) {
    const key = String(component.id_aset);
    const components = componentsByAsset.get(key) || [];
    components.push(component);
    componentsByAsset.set(key, components);
  }
  return {
    status: 200,
    body: (assetResult.data || []).map((asset) => ({
      ...asset,
      komponen_biaya: componentsByAsset.get(String(asset.id_aset)) || [],
    })),
  };
}

async function getPendingAllocationData(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase
    .from("perolehan_transaksi")
    .select("id_perolehan, jenis_awal, jenis_transaksi, status, tanggal_transaksi, nilai_awal, akun_penampung_id, akun_uang_muka_id")
    .in("jenis_awal", ["BARANG_DITERIMA_TERTUNDA", "UANG_MUKA"])
    .in("status", ["MENUNGGU_IDENTIFIKASI", "SEBAGIAN_DIPINDAHKAN", "SEBAGIAN_SELESAI"])
    .order("tanggal_transaksi", { ascending: true })
    .order("id_perolehan", { ascending: true });
  if (error) return databaseErrorResponse(error);
  return { status: 200, body: data };
}

async function getPendingTransferData(supabase: ReturnType<typeof createClient>) {
  const { data, error } = await supabase
    .from("perolehan_transaksi")
    .select("id_perolehan, jenis_awal, jenis_transaksi, status, tanggal_transaksi, nilai_awal, akun_penampung_id, akun_uang_muka_id")
    .eq("jenis_awal", "UANG_MUKA")
    .in("status", ["MENUNGGU_PENERIMAAN", "SEBAGIAN_DIPINDAHKAN"])
    .order("tanggal_transaksi", { ascending: true })
    .order("id_perolehan", { ascending: true });
  if (error) return databaseErrorResponse(error);
  return { status: 200, body: data };
}

async function getAcquisitionConfiguration(supabase: ReturnType<typeof createClient>) {
  const [settingsResult, mappingResult, categoryResult] = await Promise.all([
    supabase.from("pengaturan_perolehan")
      .select("id, akun_penampung_id, akun_uang_muka_id")
      .eq("id", 1)
      .maybeSingle(),
    supabase.from("pemetaan_akun_aset").select("id_kategori, akun_aset_id"),
    supabase.from("kategori_aset").select("id_kategori, nama_kategori").order("nama_kategori"),
  ]);
  const error = settingsResult.error || mappingResult.error || categoryResult.error;
  if (error) return databaseErrorResponse(error);

  const accountIds = new Set<number>();
  if (settingsResult.data) {
    accountIds.add(settingsResult.data.akun_penampung_id);
    accountIds.add(settingsResult.data.akun_uang_muka_id);
  }
  for (const mapping of mappingResult.data || []) accountIds.add(mapping.akun_aset_id);

  const accountResult = accountIds.size
    ? await supabase.from("akun")
      .select("id_akun, kode_akun, nama_akun, jenis_akun, saldo_normal, is_aktif")
      .in("id_akun", [...accountIds])
    : { data: [], error: null };
  if (accountResult.error) return databaseErrorResponse(accountResult.error);

  const categories = categoryResult.data || [];
  const mappings = mappingResult.data || [];
  const accounts = accountResult.data || [];
  const accountsById = new Map(accounts.map((account) => [String(account.id_akun), account]));
  return {
    status: 200,
    body: {
      pengaturan: settingsResult.data ? {
        ...settingsResult.data,
        akun_penampung: accountsById.get(String(settingsResult.data.akun_penampung_id)) || null,
        akun_uang_muka: accountsById.get(String(settingsResult.data.akun_uang_muka_id)) || null,
      } : null,
      pemetaan: mappings.map((mapping) => ({
        ...mapping,
        kategori: categories.find((category) =>
          String(category.id_kategori) === String(mapping.id_kategori)) || null,
        akun: accountsById.get(String(mapping.akun_aset_id)) || null,
      })),
      kategori_belum_dipetakan: categories.filter((category) =>
        !mappings.some((mapping) =>
          String(mapping.id_kategori) === String(category.id_kategori))),
      akun: accounts,
    },
  };
}

async function getAcquisitionHistory(supabase: ReturnType<typeof createClient>) {
  const transactionResult = await supabase
    .from("perolehan_transaksi")
    .select("id_perolehan, id_jurnal_awal, jenis_awal, jenis_transaksi, status, tanggal_transaksi, nilai_awal, pemasok_referensi, nomor_bukti, akun_penampung_id, akun_uang_muka_id")
    .order("tanggal_transaksi", { ascending: false })
    .order("id_perolehan", { ascending: false });
  if (transactionResult.error) return databaseErrorResponse(transactionResult.error);
  const transactions = transactionResult.data || [];
  if (!transactions.length) return { status: 200, body: [] };

  const transactionIds = transactions.map((transaction) => transaction.id_perolehan);
  const [allocationResult, reclassificationResult] = await Promise.all([
    supabase.from("perolehan_alokasi")
      .select("id_perolehan, nilai_alokasi")
      .in("id_perolehan", transactionIds),
    supabase.from("perolehan_reklasifikasi")
      .select("id_reklasifikasi, id_perolehan, id_jurnal, jenis_reklasifikasi, nilai_reklasifikasi")
      .in("id_perolehan", transactionIds),
  ]);
  const relatedError = allocationResult.error || reclassificationResult.error;
  if (relatedError) return databaseErrorResponse(relatedError);

  const reclassificationsByTransaction = new Map<string, typeof reclassificationResult.data>();
  for (const item of reclassificationResult.data || []) {
    const key = String(item.id_perolehan);
    const items = reclassificationsByTransaction.get(key) || [];
    items.push(item);
    reclassificationsByTransaction.set(key, items);
  }

  const reclassifications = reclassificationResult.data || [];
  const journalIds = [...new Set([
    ...transactions.map((transaction) => String(transaction.id_jurnal_awal)),
    ...reclassifications.map((item) => String(item.id_jurnal)),
  ])];
  const journalResult = await supabase
    .from("jurnal")
    .select("id_jurnal, nomor_jurnal, tanggal_jurnal, jenis_jurnal, deskripsi, jurnal_detail(akun_id, posisi, jumlah)")
    .in("id_jurnal", journalIds);
  if (journalResult.error) return databaseErrorResponse(journalResult.error);

  const journalsById = new Map((journalResult.data || []).map((journal) =>
    [String(journal.id_jurnal), journal]));
  const allocationsByTransaction = new Map<string, number>();
  for (const allocation of allocationResult.data || []) {
    const key = String(allocation.id_perolehan);
    allocationsByTransaction.set(
      key,
      (allocationsByTransaction.get(key) || 0) + Number(allocation.nilai_alokasi),
    );
  }

  const roundMoney = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100;
  const body = transactions.map((transaction) => {
    const related = reclassificationsByTransaction.get(String(transaction.id_perolehan)) || [];
    const ids = [
      String(transaction.id_jurnal_awal),
      ...related.map((item) => String(item.id_jurnal)),
    ];
    let saldoPenampung = 0;
    let saldoUangMuka = 0;
    const journals = ids.map((id) => journalsById.get(id)).filter(Boolean)
      .sort((left, right) => left.tanggal_jurnal.localeCompare(right.tanggal_jurnal)
        || String(left.id_jurnal).localeCompare(
          String(right.id_jurnal),
          undefined,
          { numeric: true },
        ));
    const lastJournal = journals.reduce<typeof journals[number] | null>(
      (latest, journal) =>
        !latest || journal.tanggal_jurnal > latest.tanggal_jurnal ? journal : latest,
      null,
    );

    for (const journal of journals) {
      for (const detail of journal.jurnal_detail || []) {
        const sign = detail.posisi === "Debit" ? 1 : detail.posisi === "Kredit" ? -1 : 0;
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
  return { status: 200, body };
}

function getDatabaseClient() {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Konfigurasi layanan database belum tersedia.");
  }
  return createClient(supabaseUrl, serviceRoleKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}

function getSessionConfiguration() {
  const username = Deno.env.get("FEBRINA_DEMO_USERNAME");
  const passphrase = Deno.env.get("FEBRINA_SHARED_PASSPHRASE");
  const signingSecret = Deno.env.get("FEBRINA_SESSION_SIGNING_SECRET");
  if (!username || !passphrase || passphrase.length < 16
      || !signingSecret || signingSecret.length < 32) {
    throw new Error("Konfigurasi sesi belum tersedia atau secret tidak memenuhi panjang minimum.");
  }
  return { username, passphrase, signingSecret };
}

async function constantTimeStringMatch(left: string, right: string): Promise<boolean> {
  const [leftDigest, rightDigest] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(left)),
    crypto.subtle.digest("SHA-256", encoder.encode(right)),
  ]);
  const leftBytes = new Uint8Array(leftDigest);
  const rightBytes = new Uint8Array(rightDigest);
  let difference = 0;
  for (let index = 0; index < leftBytes.length; index += 1) {
    difference |= leftBytes[index] ^ rightBytes[index];
  }
  return difference === 0;
}

async function handleLogin(body: JsonObject, corsHeaders: HeadersInit): Promise<Response> {
  let sessionConfig;
  try {
    sessionConfig = getSessionConfiguration();
  } catch (error) {
    console.error("Konfigurasi sesi tidak siap:", error);
    return jsonResponse({ error: "Layanan login belum dikonfigurasi." }, 503, corsHeaders);
  }

  if (Object.keys(body).some((key) => !["action", "username", "password"].includes(key))
      || typeof body.username !== "string"
      || typeof body.password !== "string"
      || body.username.length > 120
      || body.password.length > 1024) {
    return jsonResponse({ error: "Username atau passphrase tidak sesuai." }, 401, corsHeaders);
  }
  const usernameMatches = await constantTimeStringMatch(body.username, sessionConfig.username);
  const passphraseMatches = await constantTimeStringMatch(body.password, sessionConfig.passphrase);
  if (!usernameMatches || !passphraseMatches) {
    return jsonResponse({ error: "Username atau passphrase tidak sesuai." }, 401, corsHeaders);
  }

  const session = await createSessionToken(sessionConfig.username, sessionConfig.signingSecret);
  return jsonResponse({
    token: session.token,
    expires_at: session.expiresAt,
  }, 200, corsHeaders);
}

async function validateProtectedSession(request: Request) {
  const config = getSessionConfiguration();
  const session = await verifySessionToken(
    bearerToken(request),
    config.signingSecret,
    config.username,
  );
  return session.valid ? { ...session, username: config.username } : null;
}

async function handleRpc(
  action: string,
  body: JsonObject,
  supabase: ReturnType<typeof createClient>,
  corsHeaders: HeadersInit,
): Promise<Response> {
  let operation = action;
  let validation: { error: string } | { idempotencyKey: string; payload: JsonObject };

  if (action === "selesaikan_alokasi") {
    validation = validateAllocationRequest(body);
  } else {
    const route = acquisitionRpcRoutes[action as keyof typeof acquisitionRpcRoutes];
    if (!route) return jsonResponse({ error: "Operasi perolehan tidak didukung." }, 404, corsHeaders);
    validation = validateIdempotentRequest(body, route.required, route.optional);
    if (!("error" in validation)) {
      const validationError = validateAcquisitionPayload(operation, validation.payload);
      if (validationError) validation = { error: validationError };
    }
  }
  if ("error" in validation) {
    return jsonResponse({ error: validation.error }, 400, corsHeaders);
  }

  if (operation === "batalkan_atau_koreksi_perolehan"
      && validation.payload.jenis_tindakan === "KOREKSI") {
    const { data: transaction, error } = await supabase
      .from("perolehan_transaksi")
      .select("id_perolehan, jenis_awal")
      .eq("id_perolehan", validation.payload.id_perolehan)
      .maybeSingle();
    if (error) {
      const result = databaseErrorResponse(error);
      return jsonResponse(result.body, result.status, corsHeaders);
    }
    if (!transaction) {
      return jsonResponse({ error: "Transaksi perolehan tidak ditemukan." }, 404, corsHeaders);
    }
    const hasAdvanceBalance = Object.prototype.hasOwnProperty.call(
      validation.payload,
      "nilai_uang_muka_baru",
    );
    if (transaction.jenis_awal === "UANG_MUKA"
        && typeof validation.payload.nilai_uang_muka_baru !== "number") {
      return jsonResponse({
        error: "Koreksi transaksi uang muka wajib memuat nilai_uang_muka_baru berupa angka.",
      }, 400, corsHeaders);
    }
    if (transaction.jenis_awal !== "UANG_MUKA"
        && hasAdvanceBalance
        && validation.payload.nilai_uang_muka_baru !== null) {
      return jsonResponse({
        error: "Koreksi transaksi tertunda tidak boleh mengubah saldo uang muka.",
      }, 400, corsHeaders);
    }
  }

  try {
    const { data, error } = await supabase.rpc(operation, {
      p_kunci_idempotensi: validation.idempotencyKey,
      p_payload: validation.payload,
    });
    if (error) {
      console.error(`RPC ${operation} gagal:`, error.code, error.message);
      const status = rpcHttpStatus(error);
      return jsonResponse({
        error: rpcClientErrorMessage(operation, status),
      }, status, corsHeaders);
    }
    return jsonResponse(data, 200, corsHeaders);
  } catch (error) {
    console.error(`Permintaan RPC ${operation} gagal:`, error);
    return jsonResponse({
      error: operation === "selesaikan_alokasi"
        ? "Layanan gagal mencatat alokasi."
        : `Layanan gagal menjalankan ${operation}.`,
    }, 502, corsHeaders);
  }
}

Deno.serve(async (request: Request): Promise<Response> => {
  const corsHeaders = getCorsHeaders(request);
  if (!corsHeaders) {
    return jsonResponse({ error: "Origin tidak diizinkan." }, 403, {});
  }
  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  if (request.method !== "POST") {
    return jsonResponse({ error: "Metode tidak diizinkan." }, 405, corsHeaders);
  }

  const contentLength = Number(request.headers.get("Content-Length") || 0);
  if (contentLength > MAX_BODY_BYTES) {
    return jsonResponse({ error: "Ukuran permintaan terlalu besar." }, 413, corsHeaders);
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ error: "Body permintaan harus berupa JSON yang valid." }, 400, corsHeaders);
  }
  if (!isObject(body) || typeof body.action !== "string") {
    return jsonResponse({ error: "Action tidak valid atau tidak didukung." }, 400, corsHeaders);
  }

  if (body.action === "login") return await handleLogin(body, corsHeaders);

  let session: Awaited<ReturnType<typeof validateProtectedSession>>;
  try {
    session = await validateProtectedSession(request);
  } catch (error) {
    console.error("Konfigurasi verifikasi sesi gagal:", error);
    return jsonResponse({ error: "Layanan autentikasi belum dikonfigurasi." }, 503, corsHeaders);
  }
  if (!session) {
    return jsonResponse({ error: "Sesi tidak valid atau kedaluwarsa. Silakan masuk kembali." }, 401, corsHeaders);
  }

  if (!allowedActions.has(body.action)) {
    return jsonResponse({ error: "Action tidak valid atau tidak didukung." }, 404, corsHeaders);
  }

  if (body.action === "verify-session") {
    return jsonResponse({
      authenticated: true,
      expires_at: session.expiresAt,
    }, 200, corsHeaders);
  }

  try {
    const supabase = getDatabaseClient();
    if (body.action === "aset-penyusutan") {
      const result = await getAssetDepreciationData(supabase);
      return jsonResponse(result.body, result.status, corsHeaders);
    }
    if (body.action === "perolehan-menunggu-alokasi") {
      const result = await getPendingAllocationData(supabase);
      return jsonResponse(result.body, result.status, corsHeaders);
    }
    if (body.action === "perolehan-menunggu-pemindahan") {
      const result = await getPendingTransferData(supabase);
      return jsonResponse(result.body, result.status, corsHeaders);
    }
    if (body.action === "perolehan-konfigurasi") {
      const result = await getAcquisitionConfiguration(supabase);
      return jsonResponse(result.body, result.status, corsHeaders);
    }
    if (body.action === "perolehan-riwayat") {
      const result = await getAcquisitionHistory(supabase);
      return jsonResponse(result.body, result.status, corsHeaders);
    }
    return await handleRpc(body.action, body, supabase, corsHeaders);
  } catch (error) {
    console.error(`Action ${body.action} gagal:`, error);
    const message = body.action === "perolehan-menunggu-alokasi"
      ? "Layanan transaksi alokasi tidak tersedia."
      : body.action === "perolehan-menunggu-pemindahan"
        ? "Layanan transaksi uang muka tidak tersedia."
        : body.action === "perolehan-konfigurasi"
          ? "Layanan konfigurasi perolehan tidak tersedia."
          : body.action === "perolehan-riwayat"
            ? "Layanan riwayat perolehan tidak tersedia."
            : body.action === "selesaikan_alokasi"
              ? "Layanan gagal mencatat alokasi."
              : body.action === "aset-penyusutan"
                ? "Layanan gagal memuat data komponen penyusutan."
                : `Layanan gagal menjalankan ${body.action}.`;
    return jsonResponse({ error: message }, 502, corsHeaders);
  }
});
