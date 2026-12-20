import React, { useEffect, useState } from 'react';
import { FileArchive, RotateCcw } from 'lucide-react';
import {
  ClientDeviceState,
  LicenseIssueRecord,
  WorkspaceConfig,
} from './types/app';
import { DEFAULT_PROXY_NODES, DEFAULT_WORKSPACE_CONFIG } from './data/defaultData';
import { generateRandomDeviceIdentity } from './utils/cryptoEngine';
import { buildAndroidStudioProjectZip } from './utils/androidProjectExporter';
import { AdminSitesManager } from './components/AdminSitesManager';
import { OfflineKeygenPanel } from './components/OfflineKeygenPanel';
import { PackagingExportPanel } from './components/PackagingExportPanel';
import { PhoneSimulator } from './components/PhoneSimulator';

type WorkspaceTab = 'sites' | 'keygen' | 'packaging' | 'preview';

const STORAGE_KEY_CONFIG = 'xinglian_studio_workspace_v1';
const STORAGE_KEY_DEVICE = 'xinglian_studio_device_v1';

function loadInitialConfig(): WorkspaceConfig {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_CONFIG);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<WorkspaceConfig>;
      if (Array.isArray(parsed.categories) && Array.isArray(parsed.sites)) {
        return {
          ...DEFAULT_WORKSPACE_CONFIG,
          ...parsed,
          security: {
            ...DEFAULT_WORKSPACE_CONFIG.security,
            ...(parsed.security || {}),
          },
          contact: {
            ...DEFAULT_WORKSPACE_CONFIG.contact,
            ...(parsed.contact || {}),
          },
          signing: {
            ...DEFAULT_WORKSPACE_CONFIG.signing,
            ...(parsed.signing || {}),
          },
          licenseHistory: Array.isArray(parsed.licenseHistory) ? parsed.licenseHistory : [],
        };
      }
    }
  } catch {
    // Fallback to default
  }
  return DEFAULT_WORKSPACE_CONFIG;
}

function createFreshDeviceState(): ClientDeviceState {
  const identity = generateRandomDeviceIdentity();
  return {
    accountId: identity.accountId,
    nickname: identity.nickname,
    deviceCode: identity.deviceCode,
    // Unlock Category 1 initially so user can immediately inspect the 5-cover layout,
    // while Categories 2, 3, 4 remain locked to demonstrate the offline activation gate!
    unlockedCategoryIds: ['cat_1'],
    unlockExpiresAt: { cat_1: null },
    isProxyConnected: true,
    activeNodeId: DEFAULT_PROXY_NODES[0].id,
    nodes: DEFAULT_PROXY_NODES,
  };
}

function loadInitialDevice(): ClientDeviceState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_DEVICE);
    if (raw) {
      const parsed = JSON.parse(raw) as ClientDeviceState;
      if (parsed.deviceCode && Array.isArray(parsed.unlockedCategoryIds)) {
        return parsed;
      }
    }
  } catch {
    // Fallback
  }
  return createFreshDeviceState();
}

export default function App() {
  const [activeWorkspace, setActiveWorkspace] = useState<WorkspaceTab>('sites');
  const [config, setConfig] = useState<WorkspaceConfig>(loadInitialConfig);
  const [device, setDevice] = useState<ClientDeviceState>(loadInitialDevice);
  const [prefilledCode, setPrefilledCode] = useState<string>('');
  const [exportToast, setExportToast] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState(false);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_CONFIG, JSON.stringify(config));
    } catch {
      // Ignore quota exceeded if user uploads huge images
    }
  }, [config]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY_DEVICE, JSON.stringify(device));
    } catch {
      // Ignore
    }
  }, [device]);

  const handleIssueRecord = (record: LicenseIssueRecord) => {
    setConfig((prev) => ({
      ...prev,
      licenseHistory: [record, ...prev.licenseHistory].slice(0, 50),
    }));
  };

  const handleDeleteRecord = (id: string) => {
    setConfig((prev) => ({
      ...prev,
      licenseHistory: prev.licenseHistory.filter((r) => r.id !== id),
    }));
  };

  const handleResetRandomDevice = () => {
    const fresh = createFreshDeviceState();
    // On simulated new device, lock all 4 categories so user can test offline device binding
    setDevice({
      ...fresh,
      unlockedCategoryIds: [],
      unlockExpiresAt: {},
    });
  };

  const handleQuickExportAndroidZip = async () => {
    if (isExportingZip) return;
    setIsExportingZip(true);
    setExportToast('正在打包 Android Studio 完整工程与加密素材...');
    try {
      const result = await buildAndroidStudioProjectZip(config);
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
      setExportToast(
        `已导出 ${result.filename}（含 ${result.mediaCount} 张图片与加密网址），解压后用 Android Studio 打开即可打包 APK`
      );
    } catch {
      setExportToast('导出工程包失败，请前往「加密与打包」页面重试');
    } finally {
      setIsExportingZip(false);
      window.setTimeout(() => setExportToast(null), 4500);
    }
  };

  const handleRestoreDefaults = () => {
    setConfig(DEFAULT_WORKSPACE_CONFIG);
    setDevice(createFreshDeviceState());
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#F6F7F9] text-slate-900">
      {/* Strict 3-Zone Top Bar Contract: [Brand] — [4 Single-Line Nav Links] — [1 Primary Action] */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-slate-200/80">
        <div className="max-w-[1440px] mx-auto px-6 h-16 flex items-center justify-between gap-8">
          {/* Zone 1: Single text element wordmark */}
          <button
            type="button"
            onClick={() => setActiveWorkspace('sites')}
            className="text-[18px] font-bold tracking-tight text-slate-950 whitespace-nowrap shrink-0"
          >
            {config.appName} Studio
          </button>

          {/* Zone 2: 4 concise single-line navigation links */}
          <nav
            aria-label="主工作区导航"
            className="flex items-center gap-6 overflow-x-auto slim-scroll"
          >
            {[
              { id: 'sites' as const, label: '网站与教程' },
              { id: 'keygen' as const, label: '离线发卡器' },
              { id: 'packaging' as const, label: '一键打包导出' },
              { id: 'preview' as const, label: '客户端预览' },
            ].map((item) => {
              const active = activeWorkspace === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveWorkspace(item.id)}
                  className={`py-2 text-[14px] font-medium whitespace-nowrap shrink-0 border-b-2 transition-colors ${
                    active
                      ? 'border-blue-700 text-slate-950'
                      : 'border-transparent text-slate-500 hover:text-slate-900'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </nav>

          {/* Zone 3: 1 Primary CTA */}
          <div className="shrink-0 hidden sm:block">
            <button
              type="button"
              disabled={isExportingZip}
              onClick={handleQuickExportAndroidZip}
              className="h-9 px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-60 text-white text-[13px] font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <FileArchive className="w-3.5 h-3.5" />
              <span>{isExportingZip ? '打包中...' : '一键导出工程包'}</span>
            </button>
          </div>
        </div>
      </header>

      {/* Export feedback toast */}
      {exportToast && (
        <div className="fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl bg-slate-950 text-white text-[13px] shadow-xl">
          {exportToast}
        </div>
      )}

      {/* Main Responsive Workspace Canvas */}
      <main className="flex-1 max-w-[1440px] w-full mx-auto px-4 sm:px-6 py-6">
        {activeWorkspace === 'preview' ? (
          /* Focused Android App Preview Mode */
          <div className="max-w-5xl mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <div className="lg:col-span-5 space-y-5 lg:pt-6">
              <div>
                <h1 className="text-[26px] font-semibold tracking-tight text-slate-950 leading-tight">
                  安卓客户端全流程交互原型
                </h1>
                <p className="text-[14px] text-slate-600 mt-2 leading-relaxed">
                  完全按你的结构设计：底部 5 栏（4 个网址分类 +「我的」）、每页 5 张大封面卡片、未解锁板块拦截验签、应用内独立代理节点导入，以及「我的 → 学习教程 → 分类 → 封面 → 图片介绍」三级穿透体验。
                </p>
              </div>

              <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3.5">
                <div className="text-[13.5px] font-semibold text-slate-900">快速体验指南</div>
                <ol className="space-y-2.5 text-[13px] text-slate-600 list-decimal list-inside leading-relaxed">
                  <li>
                    所有板块大封面均正常展示；已解锁的 <strong className="text-slate-900">AI学习</strong> 可直接进站，站内左上角为「返回」上页、右上角为「退出」（直接关闭当前广告或页面层，连续点可逐层退回封面）。
                  </li>
                  <li>
                    点击未激活板块（如电商/跨境/社媒）的任意网站封面，会立即弹出离线激活码窗口，切到「离线发卡器」即可为本机签发激活码并验证进站。
                  </li>
                  <li>
                    点击右下角 <strong className="text-slate-900">我的</strong>，查看随机账号、方式二应用内节点、图片版学习教程，以及可自定义的客服联系方式与放大二维码。
                  </li>
                </ol>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setActiveWorkspace('keygen')}
                  className="h-10 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13px] font-medium"
                >
                  前往离线发卡器解锁其他板块
                </button>
                <button
                  type="button"
                  onClick={handleRestoreDefaults}
                  className="h-10 px-3.5 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 text-[13px] font-medium flex items-center gap-1.5"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重置演示数据</span>
                </button>
              </div>
            </div>

            <div className="lg:col-span-7 flex justify-center">
              <PhoneSimulator
                config={config}
                device={device}
                onUpdateDevice={setDevice}
                onResetRandomDevice={handleResetRandomDevice}
                prefilledCode={prefilledCode}
                onConsumePrefilledCode={() => setPrefilledCode('')}
              />
            </div>
          </div>
        ) : (
          /* Desktop 2-Column Split: Left Local Admin Studio + Right Live Android Preview */
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
            <section className="lg:col-span-7 xl:col-span-8 min-w-0">
              {activeWorkspace === 'sites' && (
                <AdminSitesManager config={config} onUpdateConfig={setConfig} />
              )}
              {activeWorkspace === 'keygen' && (
                <OfflineKeygenPanel
                  config={config}
                  simulatedDeviceCode={device.deviceCode}
                  onIssueRecord={handleIssueRecord}
                  onDeleteRecord={handleDeleteRecord}
                  onSendCodeToSimulator={(code) => setPrefilledCode(code)}
                />
              )}
              {activeWorkspace === 'packaging' && (
                <PackagingExportPanel
                  config={config}
                  onUpdateConfig={setConfig}
                  onImportWorkspaceJson={(imported) =>
                    setConfig({
                      ...DEFAULT_WORKSPACE_CONFIG,
                      ...imported,
                      security: {
                        ...DEFAULT_WORKSPACE_CONFIG.security,
                        ...(imported.security || {}),
                      },
                      contact: {
                        ...DEFAULT_WORKSPACE_CONFIG.contact,
                        ...(imported.contact || {}),
                      },
                      signing: {
                        ...DEFAULT_WORKSPACE_CONFIG.signing,
                        ...(imported.signing || {}),
                      },
                      licenseHistory: Array.isArray(imported.licenseHistory)
                        ? imported.licenseHistory
                        : [],
                    })
                  }
                />
              )}
            </section>

            {/* Right Column: Live Synchronized Android Client Simulator */}
            <aside className="lg:col-span-5 xl:col-span-4 lg:sticky lg:top-22 flex flex-col items-center space-y-3">
              <div className="w-full max-w-[378px] flex items-center justify-between px-1">
                <div>
                  <div className="text-[13.5px] font-semibold text-slate-900">
                    实时安卓端效果预览
                  </div>
                  <div className="text-[11.5px] text-slate-500">
                    底部 5 栏 · 左侧修改与发卡即时同步
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleRestoreDefaults}
                  className="text-[12px] text-slate-500 hover:text-slate-900 flex items-center gap-1"
                  title="重置默认演示数据"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>重置</span>
                </button>
              </div>

              <PhoneSimulator
                config={config}
                device={device}
                onUpdateDevice={setDevice}
                onResetRandomDevice={handleResetRandomDevice}
                prefilledCode={prefilledCode}
                onConsumePrefilledCode={() => setPrefilledCode('')}
              />
            </aside>
          </div>
        )}
      </main>
    </div>
  );
}
