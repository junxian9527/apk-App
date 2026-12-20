export type CategoryId = 'cat_1' | 'cat_2' | 'cat_3' | 'cat_4';

export type CategoryIconKey = 'sparkles' | 'shopping' | 'globe' | 'video';

export interface CategoryItem {
  id: CategoryId;
  bit: number; // 1, 2, 4, 8 for compact offline license bitmask
  dockLabel: string; // Short 2-4 char label for bottom dock
  fullName: string; // Full category name shown in headers & tutorials
  description: string;
  icon: CategoryIconKey;
}

export type CoverStylePreset =
  | 'obsidian-cobalt'
  | 'slate-amber'
  | 'graphite-emerald'
  | 'midnight-indigo'
  | 'charcoal-rose'
  | 'deep-teal';

export interface SiteEntry {
  id: string;
  categoryId: CategoryId;
  title: string;
  subtitle: string;
  hiddenUrl: string;
  coverImage?: string; // Generated asset path or user-uploaded base64 data URL
  coverPreset: CoverStylePreset;
  tutorialImage?: string; // Uploaded intro image or asset path
  tutorialCaption: string;
  highlights: string[];
  order: number;
}

export type ProxyProtocol =
  | 'VLESS'
  | 'VMess'
  | 'Trojan'
  | 'Shadowsocks'
  | 'Hysteria2'
  | 'Subscription';

export interface ProxyNode {
  id: string;
  name: string;
  protocol: ProxyProtocol;
  server: string;
  port: number;
  region: string;
  latencyMs: number;
  rawUri: string;
}

export interface SecurityPolicy {
  hideUrlBar: boolean;
  blockCopyPaste: boolean;
  blockScreenshotFlagSecure: boolean;
  blockExternalBrowser: boolean;
  antiDebugAndRoot: boolean;
  inAppProxyOnly: boolean;
}

export interface ClientDeviceState {
  accountId: string;
  nickname: string;
  deviceCode: string;
  unlockedCategoryIds: CategoryId[];
  unlockExpiresAt: Record<string, number | null>; // null = permanent, timestamp ms = expiry
  usedActivationCodes?: string[];
  isProxyConnected: boolean;
  activeNodeId: string | null;
  nodes: ProxyNode[];
}

export type LicenseMode = 'universal' | 'device_bound';

export interface LicenseIssueRecord {
  id: string;
  code: string;
  mode?: LicenseMode;
  deviceCode: string;
  categoryIds: CategoryId[];
  expiryDays: number; // 0 = permanent, >0 = days, -1 = minute-based trial
  expiryMinutes?: number; // e.g. 10 for 10-minute trial
  issuedAt: number;
}

export interface ContactSupportConfig {
  enabled: boolean;
  sectionTitle: string;
  contactLabel: string;
  contactValue: string;
  note: string;
  qrImage?: string;
}

export interface ApkSigningConfig {
  autoSignEnabled: boolean;
  keystorePath: string; // Supports fixed absolute path (e.g. D:/AndroidKey/release.jks) or relative path (keystore/release.jks)
  storePassword: string;
  keyAlias: string;
  keyPassword: string;
}

export interface WorkspaceConfig {
  appName: string;
  packageId: string;
  masterSignSecret: string;
  aesPassphrase: string;
  categories: CategoryItem[];
  sites: SiteEntry[];
  security: SecurityPolicy;
  contact: ContactSupportConfig;
  signing: ApkSigningConfig;
  licenseHistory: LicenseIssueRecord[];
}
