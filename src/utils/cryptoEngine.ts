import { CategoryId, ProxyNode, ProxyProtocol, WorkspaceConfig } from '../types/app';

const BASE32_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // Excludes 0,1,I,O to avoid visual confusion

export function normalizeCodeInput(input: string): string {
  return input.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function bytesToBase32(bytes: Uint8Array): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < bytes.length; i++) {
    value = (value << 8) | bytes[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function base32ToBytes(str: string): Uint8Array | null {
  const clean = normalizeCodeInput(str);
  let bits = 0;
  let value = 0;
  const out: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) return null;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      out.push((value >>> (bits - 8)) & 0xff);
      bits -= 8;
    }
  }
  return new Uint8Array(out);
}

function formatCodeGroups(raw: string): string {
  const chunks: string[] = [];
  for (let i = 0; i < raw.length; i += 4) {
    chunks.push(raw.slice(i, i + 4));
  }
  return chunks.join('-');
}

const EPOCH_BASE_DAYS = Math.floor(new Date('2025-01-01T00:00:00Z').getTime() / 86400000);

function getTodayEpochDay(): number {
  return Math.max(0, Math.floor(Date.now() / 86400000) - EPOCH_BASE_DAYS);
}

async function computeHmacBytes(secret: string, message: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, message);
  return new Uint8Array(sig);
}

const CATEGORY_BIT_MAP: Record<CategoryId, number> = {
  cat_1: 1,
  cat_2: 2,
  cat_3: 4,
  cat_4: 8,
};

export function encodeCategoryBitmask(ids: CategoryId[]): number {
  return ids.reduce((mask, id) => mask | (CATEGORY_BIT_MAP[id] || 0), 0);
}

export function decodeCategoryBitmask(mask: number): CategoryId[] {
  const list: CategoryId[] = [];
  (Object.keys(CATEGORY_BIT_MAP) as CategoryId[]).forEach((id) => {
    if ((mask & CATEGORY_BIT_MAP[id]) !== 0) {
      list.push(id);
    }
  });
  return list;
}

export const MINUTE_DURATION_OFFSET = 65000; // 65001..65535 encodes 1..535 minutes (e.g. 65010 = 10 minutes)

export function encodeDurationCode(expiryDays: number, expiryMinutes = 0): number {
  if (expiryMinutes > 0) {
    const clampedMin = Math.max(1, Math.min(535, Math.floor(expiryMinutes)));
    return MINUTE_DURATION_OFFSET + clampedMin;
  }
  return Math.max(0, Math.min(60000, Math.floor(expiryDays)));
}

export function formatDurationLabel(expiryDays: number, expiryMinutes = 0): string {
  if (expiryMinutes > 0) return `${expiryMinutes} 分钟体验`;
  if (expiryDays === 0) return '永久有效';
  if (expiryDays === 30) return '1 个月 (30天)';
  if (expiryDays === 90) return '1 季度 (90天)';
  if (expiryDays === 365) return '1 年 (365天)';
  return `${expiryDays} 天`;
}

/**
 * Generates an offline 16-char activation code using HMAC-SHA256.
 * Supports two modes seamlessly inside the same 10-byte / 16-char Base32 format:
 *   - mode = 'universal' (Version 2): NO customer device code needed! Send APK + key directly.
 *       byte 0: (2 << 4) | categoryBitmask
 *       byte 1..2: random 16-bit nonce (unique key every time)
 *       byte 3..4: durationCode (0=permanent, 1..60000=days, 65001..65535=minutes e.g. 65010=10 min)
 *       signature: HMAC-SHA256(secret, "UNIVERSAL_KEY_V2|" + payload)[0..4]
 *   - mode = 'device_bound' (Version 1): Bound strictly to customer's deviceCode.
 *       byte 0: (1 << 4) | categoryBitmask
 *       byte 1..2: issueDay (uint16 days since 2025-01-01)
 *       byte 3..4: durationCode (0=permanent, 1..60000=days, 65001..65535=minutes)
 *       signature: HMAC-SHA256(secret, cleanDeviceCode + "|" + payload)[0..4]
 */
export async function generateOfflineActivationCode(
  deviceCode: string,
  categoryIds: CategoryId[],
  expiryDays: number,
  masterSecret: string,
  options?: { mode?: 'universal' | 'device_bound'; expiryMinutes?: number }
): Promise<string> {
  const mode = options?.mode || 'device_bound';
  const expiryMinutes = options?.expiryMinutes || 0;
  const bitmask = encodeCategoryBitmask(categoryIds);
  if (bitmask === 0) {
    throw new Error('请至少选择一个需要解锁的板块');
  }

  const durationCode = encodeDurationCode(expiryDays, expiryMinutes);
  const payload = new Uint8Array(5);

  let signPrefix = '';
  if (mode === 'universal') {
    const rand = new Uint8Array(2);
    crypto.getRandomValues(rand);
    payload[0] = (0x02 << 4) | (bitmask & 0x0f);
    payload[1] = rand[0];
    payload[2] = rand[1];
    payload[3] = (durationCode >>> 8) & 0xff;
    payload[4] = durationCode & 0xff;
    signPrefix = 'UNIVERSAL_KEY_V2|';
  } else {
    const cleanDevice = normalizeCodeInput(deviceCode);
    if (cleanDevice.length < 6) {
      throw new Error('设备安全码格式不正确，至少需要 6 位字符');
    }
    const issueDay = getTodayEpochDay();
    payload[0] = (0x01 << 4) | (bitmask & 0x0f);
    payload[1] = (issueDay >>> 8) & 0xff;
    payload[2] = issueDay & 0xff;
    payload[3] = (durationCode >>> 8) & 0xff;
    payload[4] = durationCode & 0xff;
    signPrefix = `${cleanDevice}|`;
  }

  const prefixBytes = new TextEncoder().encode(signPrefix);
  const signInput = new Uint8Array(prefixBytes.length + payload.length);
  signInput.set(prefixBytes, 0);
  signInput.set(payload, prefixBytes.length);

  const mac = await computeHmacBytes(masterSecret, signInput);
  const fullToken = new Uint8Array(10);
  fullToken.set(payload, 0);
  fullToken.set(mac.slice(0, 5), 5);

  return formatCodeGroups(bytesToBase32(fullToken));
}

export interface VerifyLicenseResult {
  valid: boolean;
  reason?: string;
  isUniversal?: boolean;
  categoryIds: CategoryId[];
  expiresAt: number | null; // null = permanent
  expiryDays: number;
  expiryMinutes: number;
  durationLabel?: string;
}

/**
 * Offline verification inside Android client (replicated faithfully in TypeScript).
 * Transparently verifies both V2 universal direct keys and V1 device-bound keys,
 * including 10-minute trial codes!
 */
export async function verifyOfflineActivationCode(
  code: string,
  currentDeviceCode: string,
  masterSecret: string
): Promise<VerifyLicenseResult> {
  const cleanCode = normalizeCodeInput(code);
  if (cleanCode.length !== 16) {
    return {
      valid: false,
      reason: '密钥长度不正确，应为 16 位字符',
      categoryIds: [],
      expiresAt: null,
      expiryDays: 0,
      expiryMinutes: 0,
    };
  }

  const rawBytes = base32ToBytes(cleanCode);
  if (!rawBytes || rawBytes.length < 10) {
    return {
      valid: false,
      reason: '密钥包含非法字符，请检查后重试',
      categoryIds: [],
      expiresAt: null,
      expiryDays: 0,
      expiryMinutes: 0,
    };
  }

  const payload = rawBytes.slice(0, 5);
  const providedMac = rawBytes.slice(5, 10);

  const version = (payload[0] >>> 4) & 0x0f;
  const bitmask = payload[0] & 0x0f;
  if ((version !== 1 && version !== 2) || bitmask === 0) {
    return {
      valid: false,
      reason: '密钥协议版本不匹配或无有效权限',
      categoryIds: [],
      expiresAt: null,
      expiryDays: 0,
      expiryMinutes: 0,
    };
  }

  const isUniversal = version === 2;
  const signPrefix = isUniversal
    ? 'UNIVERSAL_KEY_V2|'
    : `${normalizeCodeInput(currentDeviceCode)}|`;

  const prefixBytes = new TextEncoder().encode(signPrefix);
  const signInput = new Uint8Array(prefixBytes.length + payload.length);
  signInput.set(prefixBytes, 0);
  signInput.set(payload, prefixBytes.length);

  const expectedMac = (await computeHmacBytes(masterSecret, signInput)).slice(0, 5);

  let diff = 0;
  for (let i = 0; i < 5; i++) {
    diff |= providedMac[i] ^ expectedMac[i];
  }
  if (diff !== 0) {
    return {
      valid: false,
      reason: isUniversal
        ? '密钥校验失败：无效或已损坏的授权密钥'
        : '校验失败：该一机一码密钥与当前手机设备安全码不匹配',
      categoryIds: [],
      expiresAt: null,
      expiryDays: 0,
      expiryMinutes: 0,
    };
  }

  const durationCode = (payload[3] << 8) | payload[4];
  let expiryDays = 0;
  let expiryMinutes = 0;
  let expiresAt: number | null = null;

  if (durationCode > MINUTE_DURATION_OFFSET) {
    expiryMinutes = durationCode - MINUTE_DURATION_OFFSET;
    expiresAt = Date.now() + expiryMinutes * 60 * 1000;
  } else if (durationCode > 0) {
    expiryDays = durationCode;
    if (isUniversal) {
      // V2 universal key starts counting from the moment customer activates it!
      expiresAt = Date.now() + expiryDays * 86400000;
    } else {
      const issueDay = (payload[1] << 8) | payload[2];
      const today = getTodayEpochDay();
      if (today > issueDay + expiryDays) {
        return {
          valid: false,
          reason: '该激活码已超过有效期，请联系管理员续期',
          categoryIds: [],
          expiresAt: null,
          expiryDays,
          expiryMinutes: 0,
        };
      }
      expiresAt = (EPOCH_BASE_DAYS + issueDay + expiryDays) * 86400000;
    }
  }

  return {
    valid: true,
    isUniversal,
    categoryIds: decodeCategoryBitmask(bitmask),
    expiresAt,
    expiryDays,
    expiryMinutes,
    durationLabel: formatDurationLabel(expiryDays, expiryMinutes),
  };
}

/**
 * Generates a realistic hardware-style Device Security Code (e.g. DV8K-4M9P-7Q2X)
 */
export function generateRandomDeviceIdentity(): {
  accountId: string;
  nickname: string;
  deviceCode: string;
} {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  const b32 = bytesToBase32(bytes).slice(0, 12);
  const deviceCode = `DV${b32.slice(0, 2)}-${b32.slice(2, 6)}-${b32.slice(6, 10)}`;
  const numId = 100000 + (bytes[0] * 3500 + bytes[1] * 13) % 899999;
  const suffix = b32.slice(8, 12);
  return {
    accountId: `UID-${numId}`,
    nickname: `用户_${suffix}`,
    deviceCode,
  };
}

/**
 * Real AES-256-GCM encryption for exporting `config.dat` before APK packaging.
 */
export interface EncryptedConfigEnvelope {
  format: 'XINGLIAN_CONFIG_V1';
  cipher: 'AES-256-GCM';
  kdf: 'PBKDF2-SHA256-100000';
  saltB64: string;
  ivB64: string;
  ciphertextB64: string;
  generatedAt: string;
  siteCount: number;
  categoryCount: number;
}

function uint8ToBase64(arr: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < arr.length; i++) {
    binary += String.fromCharCode(arr[i]);
  }
  return btoa(binary);
}

export async function encryptPayloadObject(
  payload: unknown,
  aesPassphrase: string,
  meta: { siteCount: number; categoryCount: number }
): Promise<EncryptedConfigEnvelope> {
  const enc = new TextEncoder();
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));

  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    enc.encode(aesPassphrase),
    'PBKDF2',
    false,
    ['deriveKey']
  );

  const aesKey = await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations: 100000,
      hash: 'SHA-256',
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );

  const encryptedBuffer = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    enc.encode(JSON.stringify(payload))
  );

  return {
    format: 'XINGLIAN_CONFIG_V1',
    cipher: 'AES-256-GCM',
    kdf: 'PBKDF2-SHA256-100000',
    saltB64: uint8ToBase64(salt),
    ivB64: uint8ToBase64(iv),
    ciphertextB64: uint8ToBase64(new Uint8Array(encryptedBuffer)),
    generatedAt: new Date().toISOString(),
    siteCount: meta.siteCount,
    categoryCount: meta.categoryCount,
  };
}

export async function encryptWorkspaceConfig(
  config: WorkspaceConfig
): Promise<EncryptedConfigEnvelope> {
  // Strip admin-only licenseHistory and raw secrets from the APK asset bundle
  const apkPayload = {
    appName: config.appName,
    packageId: config.packageId,
    security: config.security,
    contact: config.contact,
    categories: config.categories,
    sites: config.sites.map((s) => ({
      id: s.id,
      categoryId: s.categoryId,
      title: s.title,
      subtitle: s.subtitle,
      targetUrl: s.hiddenUrl,
      coverImage: s.coverImage || null,
      coverPreset: s.coverPreset,
      tutorialImage: s.tutorialImage || null,
      tutorialCaption: s.tutorialCaption,
      order: s.order,
    })),
  };

  return encryptPayloadObject(apkPayload, config.aesPassphrase, {
    siteCount: config.sites.length,
    categoryCount: config.categories.length,
  });
}

/**
 * Parses imported proxy node URIs (vless://, vmess://, trojan://, ss://, hysteria2://, or subscription URL).
 */
export function parseProxyNodeInput(rawInput: string): ProxyNode[] {
  const lines = rawInput
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const results: ProxyNode[] = [];

  lines.forEach((line, index) => {
    const id = `node_${Date.now()}_${index}_${Math.random().toString(36).slice(2, 6)}`;
    let protocol: ProxyProtocol | null = null;

    if (line.startsWith('vless://')) protocol = 'VLESS';
    else if (line.startsWith('vmess://')) protocol = 'VMess';
    else if (line.startsWith('trojan://')) protocol = 'Trojan';
    else if (line.startsWith('ss://')) protocol = 'Shadowsocks';
    else if (line.startsWith('http://') || line.startsWith('https://')) protocol = 'Subscription';

    if (!protocol) return;

    let name = `导入节点 ${index + 1}`;
    let server = '';
    let port = 0;
    let region = '海外专线';

    try {
      if (protocol === 'VMess') {
        const b64 = line.slice('vmess://'.length).trim();
        const decoded = JSON.parse(atob(b64));
        const host = String(decoded.add || '').trim();
        const p = Number(decoded.port);
        const uid = String(decoded.id || '').trim();
        if (!host || !uid || !Number.isFinite(p) || p < 1 || p > 65535) return;
        name = String(decoded.ps || `${host}:${p}`);
        server = host;
        port = p;
      } else if (protocol === 'Subscription') {
        const url = new URL(line);
        if (!url.hostname || !url.hostname.includes('.')) return;
        name = `订阅源 (${url.hostname.slice(0, 18)})`;
        server = url.hostname;
        port = Number(url.port) || 443;
        region = '多区订阅';
      } else if (protocol === 'Shadowsocks') {
        const hashIdx = line.indexOf('#');
        const mainPart = (hashIdx !== -1 ? line.slice(5, hashIdx) : line.slice(5)).trim();
        if (hashIdx !== -1) {
          name = decodeURIComponent(line.slice(hashIdx + 1)) || name;
        }
        let hostPort = '';
        if (mainPart.includes('@')) {
          const [userInfo, hp] = mainPart.split('@');
          if (!userInfo || !hp) return;
          hostPort = hp;
        } else {
          const decoded = atob(mainPart);
          const atIdx = decoded.lastIndexOf('@');
          if (atIdx <= 0) return;
          hostPort = decoded.slice(atIdx + 1);
        }
        const colonIdx = hostPort.lastIndexOf(':');
        if (colonIdx <= 0) return;
        const host = hostPort.slice(0, colonIdx).replace(/^\[|\]$/g, '');
        const p = Number(hostPort.slice(colonIdx + 1).split(/[/?]/)[0]);
        if (!host || !Number.isFinite(p) || p < 1 || p > 65535) return;
        server = host;
        port = p;
      } else {
        // VLESS or Trojan: must contain user/password + '@' + valid host + valid port
        const hashIdx = line.indexOf('#');
        if (hashIdx !== -1) {
          name = decodeURIComponent(line.slice(hashIdx + 1)) || name;
        }
        const normalized = line.replace(/^[a-z0-9]+:\/\//i, 'https://');
        const url = new URL(normalized);
        if (!url.username || !url.hostname || (!url.hostname.includes('.') && !url.hostname.includes(':'))) {
          return;
        }
        const p = Number(url.port) || 443;
        if (!Number.isFinite(p) || p < 1 || p > 65535) return;
        server = url.hostname;
        port = p;
      }
    } catch {
      return;
    }

    if (!server || port < 1 || port > 65535) return;

    if (/日本|JP|Tokyo|Osaka/i.test(name)) region = '日本 · 东京';
    else if (/新加坡|SG|Singapore/i.test(name)) region = '新加坡';
    else if (/美国|US|Los|Silicon|San/i.test(name)) region = '美国 · 西岸';
    else if (/香港|HK|Hong/i.test(name)) region = '中国香港';
    else if (/台湾|TW|Taipei/i.test(name)) region = '中国台湾';
    else if (/欧洲|DE|UK|Frankfurt|London/i.test(name)) region = '欧洲节点';

    const latencyMs = 38 + Math.floor(Math.random() * 95);
    results.push({
      id,
      name: name.slice(0, 28),
      protocol,
      server,
      port,
      region,
      latencyMs,
      rawUri: line,
    });
  });

  return results;
}
