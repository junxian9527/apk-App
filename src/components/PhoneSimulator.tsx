import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  BookOpen,
  Check,
  ChevronRight,
  Copy,
  Download,
  Globe,
  KeyRound,
  Layers,
  Lock,
  MessageSquare,
  Plus,
  QrCode,
  Shield,
  ShoppingBag,
  Sparkles,
  Trash2,
  Unlock,
  Upload,
  User,
  Video,
  Wifi,
  WifiOff,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  CategoryIconKey,
  CategoryId,
  CategoryItem,
  ClientDeviceState,
  ProxyNode,
  SiteEntry,
  WorkspaceConfig,
} from '../types/app';
import {
  normalizeCodeInput,
  parseProxyNodeInput,
  verifyOfflineActivationCode,
} from '../utils/cryptoEngine';
import { SiteCoverCard } from './SiteCoverCard';

type DockTab = CategoryId | 'profile';

type ProfileSubView =
  | 'home'
  | 'network'
  | 'tutorial_categories'
  | 'tutorial_sites'
  | 'tutorial_detail'
  | 'licenses';

interface WebViewLayer {
  id: string;
  kind: 'site' | 'subpage' | 'ad';
  title: string;
  subtitle: string;
  history: string[];
}

interface PhoneSimulatorProps {
  config: WorkspaceConfig;
  device: ClientDeviceState;
  onUpdateDevice: (updater: (prev: ClientDeviceState) => ClientDeviceState) => void;
  onResetRandomDevice: () => void;
  prefilledCode?: string;
  onConsumePrefilledCode?: () => void;
}

const ICON_MAP: Record<CategoryIconKey, React.FC<{ className?: string }>> = {
  sparkles: Sparkles,
  shopping: ShoppingBag,
  globe: Globe,
  video: Video,
};

/** Clean built-in vector QR graphic shown before admin uploads their own real QR image */
const PlaceholderQrSvg: React.FC<{ className?: string }> = ({ className = 'w-24 h-24' }) => (
  <svg
    viewBox="0 0 100 100"
    className={className}
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-label="默认二维码示例"
  >
    <rect width="100" height="100" rx="8" fill="#FFFFFF" />
    {/* Top-left finder */}
    <rect x="8" y="8" width="24" height="24" rx="3" stroke="#0F172A" strokeWidth="4" />
    <rect x="15" y="15" width="10" height="10" rx="1.5" fill="#0F172A" />
    {/* Top-right finder */}
    <rect x="68" y="8" width="24" height="24" rx="3" stroke="#0F172A" strokeWidth="4" />
    <rect x="75" y="15" width="10" height="10" rx="1.5" fill="#0F172A" />
    {/* Bottom-left finder */}
    <rect x="8" y="68" width="24" height="24" rx="3" stroke="#0F172A" strokeWidth="4" />
    <rect x="15" y="75" width="10" height="10" rx="1.5" fill="#0F172A" />
    {/* Data modules */}
    <rect x="40" y="10" width="6" height="6" fill="#0F172A" />
    <rect x="52" y="10" width="6" height="12" fill="#0F172A" />
    <rect x="40" y="22" width="12" height="6" fill="#0F172A" />
    <rect x="10" y="40" width="12" height="6" fill="#0F172A" />
    <rect x="28" y="40" width="6" height="18" fill="#0F172A" />
    <rect x="40" y="38" width="14" height="14" rx="2" fill="#1D4ED8" />
    <rect x="60" y="40" width="10" height="6" fill="#0F172A" />
    <rect x="76" y="40" width="14" height="6" fill="#0F172A" />
    <rect x="10" y="52" width="12" height="6" fill="#0F172A" />
    <rect x="40" y="58" width="6" height="12" fill="#0F172A" />
    <rect x="52" y="58" width="14" height="6" fill="#0F172A" />
    <rect x="72" y="54" width="6" height="18" fill="#0F172A" />
    <rect x="84" y="54" width="6" height="12" fill="#0F172A" />
    <rect x="40" y="76" width="14" height="6" fill="#0F172A" />
    <rect x="60" y="70" width="6" height="20" fill="#0F172A" />
    <rect x="72" y="78" width="18" height="12" fill="#0F172A" />
    <rect x="46" y="86" width="8" height="4" fill="#0F172A" />
  </svg>
);

export const PhoneSimulator: React.FC<PhoneSimulatorProps> = ({
  config,
  device,
  onUpdateDevice,
  onResetRandomDevice,
  prefilledCode,
  onConsumePrefilledCode,
}) => {
  const [activeTab, setActiveTab] = useState<DockTab>('cat_1');
  const [profileView, setProfileView] = useState<ProfileSubView>('home');
  const [selectedTutorialCatId, setSelectedTutorialCatId] = useState<CategoryId>('cat_1');
  const [selectedTutorialSiteId, setSelectedTutorialSiteId] = useState<string | null>(null);
  const [tutorialZoomed, setTutorialZoomed] = useState(false);

  // Secure WebView multi-layer stack (Layer 0 = site, upper layers = subpage/ad popups)
  const [openSite, setOpenSite] = useState<SiteEntry | null>(null);
  const [webViewLayers, setWebViewLayers] = useState<WebViewLayer[]>([]);
  const [webViewNotice, setWebViewNotice] = useState<string | null>(null);
  const [uploadedFileName, setUploadedFileName] = useState<string | null>(null);

  // Modals triggered when clicking a website cover
  const [pendingSiteNeedsActivation, setPendingSiteNeedsActivation] = useState<SiteEntry | null>(
    null
  );
  const [pendingSiteNeedsProxy, setPendingSiteNeedsProxy] = useState<SiteEntry | null>(null);

  // Enlarged QR code modal inside "我的"
  const [qrModalOpen, setQrModalOpen] = useState(false);
  const [copiedContact, setCopiedContact] = useState(false);

  // Activation input states
  const [activationInput, setActivationInput] = useState('');
  const [activationFeedback, setActivationFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  // Node import sheet state
  const [nodeInputText, setNodeInputText] = useState('');
  const [nodeImportFeedback, setNodeImportFeedback] = useState<string | null>(null);
  const [testingLatency, setTestingLatency] = useState(false);
  const [copiedKey, setCopiedKey] = useState(false);
  const [showDeviceCodeInSheet, setShowDeviceCodeInSheet] = useState(false);

  // Sync prefilled activation code from Admin Keygen when clicked
  React.useEffect(() => {
    if (prefilledCode) {
      setActivationInput(prefilledCode);
      setActivationFeedback(null);
      if (onConsumePrefilledCode) {
        onConsumePrefilledCode();
      }
    }
  }, [prefilledCode, onConsumePrefilledCode]);

  const activeCategory: CategoryItem | undefined = useMemo(
    () => config.categories.find((c) => c.id === activeTab),
    [config.categories, activeTab]
  );

  const activeNode: ProxyNode | undefined = useMemo(
    () => device.nodes.find((n) => n.id === device.activeNodeId) || device.nodes[0],
    [device.nodes, device.activeNodeId]
  );

  const sitesInCategory = useMemo(() => {
    if (activeTab === 'profile') return [];
    return config.sites
      .filter((s) => s.categoryId === activeTab)
      .sort((a, b) => a.order - b.order);
  }, [config.sites, activeTab]);

  const tutorialCategory = useMemo(
    () => config.categories.find((c) => c.id === selectedTutorialCatId) || config.categories[0],
    [config.categories, selectedTutorialCatId]
  );

  const tutorialCategorySites = useMemo(
    () =>
      config.sites
        .filter((s) => s.categoryId === selectedTutorialCatId)
        .sort((a, b) => a.order - b.order),
    [config.sites, selectedTutorialCatId]
  );

  const selectedTutorialSite = useMemo(
    () => config.sites.find((s) => s.id === selectedTutorialSiteId) || null,
    [config.sites, selectedTutorialSiteId]
  );

  const currentTopLayer = webViewLayers[webViewLayers.length - 1] || null;

  const showSecurityNotice = (msg: string) => {
    setWebViewNotice(msg);
    window.setTimeout(() => {
      setWebViewNotice((prev) => (prev === msg ? null : prev));
    }, 2400);
  };

  const handleCopyDeviceCode = () => {
    navigator.clipboard?.writeText(device.deviceCode);
    setCopiedKey(true);
    window.setTimeout(() => setCopiedKey(false), 1600);
  };

  const handleCopyContact = () => {
    if (!config.contact.contactValue) return;
    navigator.clipboard?.writeText(config.contact.contactValue);
    setCopiedContact(true);
    window.setTimeout(() => setCopiedContact(false), 1600);
  };

  const launchSiteIntoWebView = (site: SiteEntry) => {
    setOpenSite(site);
    setWebViewLayers([
      {
        id: `layer_root_${Date.now()}`,
        kind: 'site',
        title: site.title,
        subtitle: site.subtitle,
        history: ['站点主页'],
      },
    ]);
    setWebViewNotice(null);
  };

  const isCategoryCurrentlyUnlocked = (catId: CategoryId): boolean => {
    if (!device.unlockedCategoryIds.includes(catId)) return false;
    const exp = device.unlockExpiresAt[catId];
    if (exp && exp > 0 && exp <= Date.now()) return false;
    return true;
  };

  /**
   * Clicking a cover card:
   * 1. First check if this category is activated (and not expired); if NOT, pop up the activation modal!
   * 2. Then check if Method 2 in-app proxy is connected; if NOT, prompt quick connect!
   * 3. Otherwise open the Secure WebView container!
   */
  const handleCoverClick = (site: SiteEntry) => {
    const isUnlocked = isCategoryCurrentlyUnlocked(site.categoryId);
    if (!isUnlocked) {
      setActivationFeedback(null);
      setShowDeviceCodeInSheet(false);
      setPendingSiteNeedsActivation(site);
      return;
    }
    if (!device.isProxyConnected) {
      setPendingSiteNeedsProxy(site);
      return;
    }
    launchSiteIntoWebView(site);
  };

  const handleVerifyActivation = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activationInput.trim()) {
      setActivationFeedback({ type: 'error', text: '请输入 16 位授权密钥' });
      return;
    }

    const cleanCode = normalizeCodeInput(activationInput);
    const result = await verifyOfflineActivationCode(
      cleanCode,
      device.deviceCode,
      config.masterSignSecret
    );

    if (!result.valid) {
      setActivationFeedback({ type: 'error', text: result.reason || '密钥验证失败' });
      return;
    }

    const isShortTrial = result.expiryMinutes > 0;
    const usedCodes = device.usedActivationCodes || [];
    if (isShortTrial && usedCodes.includes(cleanCode)) {
      setActivationFeedback({ type: 'error', text: '该体验密钥已在本机使用过，无法重复体验' });
      return;
    }

    onUpdateDevice((prev) => {
      const merged = Array.from(new Set([...prev.unlockedCategoryIds, ...result.categoryIds]));
      const nextExpiries = { ...prev.unlockExpiresAt };
      result.categoryIds.forEach((cid) => {
        nextExpiries[cid] = result.expiresAt;
      });
      const nextUsed = isShortTrial
        ? Array.from(new Set([...(prev.usedActivationCodes || []), cleanCode]))
        : prev.usedActivationCodes || [];
      return {
        ...prev,
        unlockedCategoryIds: merged,
        unlockExpiresAt: nextExpiries,
        usedActivationCodes: nextUsed,
      };
    });

    const unlockedNames = result.categoryIds
      .map((id) => config.categories.find((c) => c.id === id)?.dockLabel || id)
      .join('、');

    setActivationInput('');

    // If activation was triggered from clicking a specific site cover:
    if (pendingSiteNeedsActivation) {
      const targetSite = pendingSiteNeedsActivation;
      if (result.categoryIds.includes(targetSite.categoryId)) {
        setPendingSiteNeedsActivation(null);
        setActivationFeedback(null);
        if (!device.isProxyConnected) {
          setPendingSiteNeedsProxy(targetSite);
        } else {
          launchSiteIntoWebView(targetSite);
        }
        return;
      } else {
        setActivationFeedback({
          type: 'error',
          text: `已解锁「${unlockedNames}」（${result.durationLabel || '有效'}），但不包含当前点击的板块`,
        });
        return;
      }
    }

    setActivationFeedback({
      type: 'success',
      text: `离线验签通过（${result.durationLabel || '有效'}），已解锁：${unlockedNames}`,
    });
  };

  const handleQuickConnectAndOpen = () => {
    if (!activeNode) {
      setPendingSiteNeedsProxy(null);
      setActiveTab('profile');
      setProfileView('network');
      return;
    }
    const target = pendingSiteNeedsProxy;
    onUpdateDevice((prev) => ({
      ...prev,
      isProxyConnected: true,
      activeNodeId: activeNode.id,
    }));
    setPendingSiteNeedsProxy(null);
    if (target) {
      launchSiteIntoWebView(target);
    }
  };

  /**
   * Top-left button inside Secure WebView: "返回上页"
   * Goes back 1 step in the current layer's page history;
   * if at root of this layer, closes this layer and drops to previous layer (or covers).
   */
  const handleWebViewBack = () => {
    if (webViewLayers.length === 0) {
      setOpenSite(null);
      return;
    }
    const top = webViewLayers[webViewLayers.length - 1];
    if (top.history.length > 1) {
      setWebViewLayers((prev) =>
        prev.map((layer, idx) =>
          idx === prev.length - 1
            ? { ...layer, history: layer.history.slice(0, -1) }
            : layer
        )
      );
      return;
    }
    handleWebViewExitLayer();
  };

  /**
   * Top-right button inside Secure WebView: "退出"
   * Immediately closes the entire current page/ad layer!
   * Repeated taps peel back layer by layer until returning to the original website cover list.
   */
  const handleWebViewExitLayer = () => {
    if (webViewLayers.length > 1) {
      setWebViewLayers((prev) => prev.slice(0, -1));
      setWebViewNotice(null);
    } else {
      setWebViewLayers([]);
      setOpenSite(null);
      setWebViewNotice(null);
    }
  };

  const handlePushInnerHistory = (pageLabel: string) => {
    setWebViewLayers((prev) =>
      prev.map((layer, idx) =>
        idx === prev.length - 1
          ? { ...layer, history: [...layer.history, pageLabel] }
          : layer
      )
    );
  };

  const handleSimulateAdPopup = () => {
    // Upgraded APK behavior: external ad popup is auto-closed silently without touching parent page or VPN!
    showSecurityNotice('已自动拦截并关闭广告跳转，当前网页与代理均不受影响');
  };

  const handleImportNodes = () => {
    if (!nodeInputText.trim()) {
      setNodeImportFeedback('请粘贴完整的 vless://、vmess://、trojan://、ss:// 或订阅链接');
      return;
    }
    const parsed = parseProxyNodeInput(nodeInputText);
    if (parsed.length === 0) {
      setNodeImportFeedback('节点格式无效，已拒绝导入（必须包含合法协议、账号/密钥与服务器地址端口）');
      return;
    }
    onUpdateDevice((prev) => ({
      ...prev,
      nodes: [...parsed, ...prev.nodes],
      activeNodeId: parsed[0].id,
      isProxyConnected: true,
    }));
    setNodeInputText('');
    setNodeImportFeedback(`格式校验通过，已导入 ${parsed.length} 个节点（真机 APK 中将自动测通 204 延迟）`);
    window.setTimeout(() => setNodeImportFeedback(null), 3000);
  };

  const handleTestAllLatency = () => {
    setTestingLatency(true);
    window.setTimeout(() => {
      onUpdateDevice((prev) => {
        const tested = prev.nodes
          .map((n) => ({
            ...n,
            latencyMs: 36 + Math.floor(Math.random() * 240),
          }))
          .sort((a, b) => a.latencyMs - b.latencyMs);
        return {
          ...prev,
          nodes: tested,
        };
      });
      setTestingLatency(false);
      setNodeImportFeedback('连通性测试完成：已按国家延迟从低到高自动排序');
      window.setTimeout(() => setNodeImportFeedback(null), 2800);
    }, 450);
  };

  const handleDeleteNode = (nodeId: string) => {
    onUpdateDevice((prev) => {
      const remaining = prev.nodes.filter((n) => n.id !== nodeId);
      const nextActive =
        prev.activeNodeId === nodeId ? remaining[0]?.id || null : prev.activeNodeId;
      return {
        ...prev,
        nodes: remaining,
        activeNodeId: nextActive,
        isProxyConnected: nextActive ? prev.isProxyConnected : false,
      };
    });
  };

  const handleDockSwitch = (tab: DockTab) => {
    setOpenSite(null);
    setWebViewLayers([]);
    setPendingSiteNeedsProxy(null);
    setPendingSiteNeedsActivation(null);
    setQrModalOpen(false);
    setActiveTab(tab);
    setActivationFeedback(null);
    if (tab === 'profile') {
      setProfileView('home');
    }
  };

  // Block copy/cut/paste/contextmenu inside the Secure WebView Reader
  const handleSecureBlock = (e: React.SyntheticEvent) => {
    if (!config.security.blockCopyPaste) return;
    e.preventDefault();
    showSecurityNotice('安全保护生效：已禁止复制、粘贴与查看真实网址');
  };

  const handleSecureKeyDown = (e: React.KeyboardEvent) => {
    if (!config.security.blockCopyPaste) return;
    if ((e.ctrlKey || e.metaKey) && ['c', 'x', 'v', 'u', 's', 'a'].includes(e.key.toLowerCase())) {
      e.preventDefault();
      showSecurityNotice('安全保护生效：已禁用快捷复制与源码查看');
    }
  };

  const pendingActivationCategory = pendingSiteNeedsActivation
    ? config.categories.find((c) => c.id === pendingSiteNeedsActivation.categoryId)
    : null;

  return (
    <div className="flex flex-col items-center">
      {/* Realistic Android Phone Shell (375px x 736px viewport ratio) */}
      <div className="w-full max-w-[378px] h-[736px] rounded-[38px] bg-[#0B0F19] p-[10px] shadow-[0_24px_60px_-18px_rgba(15,23,42,0.28)] border border-slate-800/80 flex flex-col">
        <div className="relative flex-1 rounded-[29px] bg-[#F6F7F9] overflow-hidden flex flex-col">
          {/* Android Compact Status Strip (No VPN key icon since Method 2 is in-app only!) */}
          <div className="h-7 px-5 bg-white flex items-center justify-between text-[11px] font-medium text-slate-800 select-none shrink-0">
            <span className="font-mono tabular-nums">15:40</span>
            <div className="w-16 h-3.5 rounded-full bg-slate-900" aria-hidden="true" />
            <div className="flex items-center gap-1.5 text-[10px] font-mono tabular-nums text-slate-600">
              <span>5G</span>
              <span>94%</span>
            </div>
          </div>

          {/* ======================== SECURE WEBVIEW OVERLAY (MULTI-LAYER) ======================== */}
          {openSite && currentTopLayer ? (
            <div
              className={`flex-1 flex flex-col bg-white overflow-hidden ${
                config.security.blockCopyPaste ? 'secure-webview-lock' : ''
              }`}
              onCopy={handleSecureBlock}
              onCut={handleSecureBlock}
              onPaste={handleSecureBlock}
              onContextMenu={handleSecureBlock}
              onKeyDown={handleSecureKeyDown}
              tabIndex={0}
            >
              {/* Native Top Bar: Left = 返回上页 | Center = Title | Right = 退出 (closes current layer) */}
              <div className="h-12 px-2 bg-white border-b border-slate-200 flex items-center justify-between gap-1 shrink-0">
                <button
                  type="button"
                  onClick={handleWebViewBack}
                  className="min-h-[44px] px-2 flex items-center gap-1 text-[13px] font-medium text-slate-700 hover:text-slate-950 rounded-xl whitespace-nowrap shrink-0"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>返回</span>
                </button>

                <div className="flex-1 min-w-0 px-1 text-center">
                  <div className="text-[13.5px] font-semibold text-slate-900 truncate">
                    {currentTopLayer.title}
                  </div>
                  <div className="text-[10px] text-slate-500 truncate tabular-nums">
                    {webViewLayers.length > 1
                      ? `第 ${webViewLayers.length} 层弹窗 · 点右上角直接关闭`
                      : `${currentTopLayer.history[currentTopLayer.history.length - 1]} · 网址已隐藏`}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={handleWebViewExitLayer}
                  className="min-h-[44px] px-2.5 flex items-center gap-1 text-[13px] font-semibold text-red-600 hover:text-red-700 hover:bg-red-50 rounded-xl whitespace-nowrap shrink-0 transition-colors"
                >
                  <X className="w-4 h-4" />
                  <span>退出</span>
                </button>
              </div>

              {/* Security toast when user tries copying or long-pressing */}
              {webViewNotice && (
                <div className="mx-3 mt-2 px-3 py-2 rounded-xl bg-slate-900 text-white text-[11.5px] flex items-center gap-2 shrink-0">
                  <Shield className="w-3.5 h-3.5 text-blue-400 shrink-0" />
                  <span>{webViewNotice}</span>
                </div>
              )}

              {/* Layer Content: Either Simulated Ad Popup Layer OR Main Wrapped Website Layer */}
              {currentTopLayer.kind === 'ad' ? (
                <div className="flex-1 overflow-y-auto slim-scroll bg-amber-50/40 p-4 flex flex-col justify-between">
                  <div className="space-y-4">
                    <div className="bg-white rounded-2xl border border-amber-200 p-5 space-y-3">
                      <div className="flex items-center gap-2 text-[12px] font-semibold text-amber-700">
                        <Layers className="w-4 h-4" />
                        <span>当前处于网页新弹出的第 {webViewLayers.length} 层窗口</span>
                      </div>
                      <h3 className="text-[16px] font-semibold text-slate-900">
                        {currentTopLayer.title}
                      </h3>
                      <p className="text-[13px] text-slate-600 leading-relaxed">
                        当境外网站内部触发广告弹窗或跳转新页面时，容器会自动拦截为独立叠层，绝不跳去外部浏览器。
                      </p>
                      <div className="rounded-xl bg-slate-50 border border-slate-200 p-3.5 text-[12.5px] text-slate-700 leading-relaxed">
                        现在你可以点击右上角 <strong className="text-red-600">「退出」</strong>{' '}
                        直接干掉这层广告回到刚才的学习页面；如果继续点击右上角「退出」，就会一层一层退回到最开始的网站大封面列表。
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={handleSimulateAdPopup}
                      className="w-full h-10 rounded-xl border border-slate-300 bg-white hover:bg-slate-50 text-[12.5px] font-medium text-slate-700"
                    >
                      再叠加一层广告弹窗（测试连续点「退出」）
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={handleWebViewExitLayer}
                    className="w-full h-11 rounded-xl bg-red-600 hover:bg-red-700 text-white text-[13.5px] font-medium"
                  >
                    关闭当前弹出层（等同右上角退出）
                  </button>
                </div>
              ) : (
                <div className="flex-1 overflow-y-auto slim-scroll bg-[#FAFBFD]">
                  {/* Hero Banner inside wrapped site */}
                  <div className="relative h-36 w-full overflow-hidden bg-slate-900">
                    {openSite.coverImage ? (
                      <img
                        src={openSite.coverImage}
                        alt={openSite.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover opacity-85"
                      />
                    ) : (
                      <div className="w-full h-full bg-gradient-to-br from-slate-900 via-blue-950 to-slate-800" />
                    )}
                    <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/35 to-transparent" />
                    <div className="absolute bottom-3 left-4 right-4">
                      <div className="text-[11px] text-white/75">
                        独立代理节点 · {activeNode?.name || '内置高速节点'}
                      </div>
                      <h2 className="text-[16.5px] font-semibold text-white mt-0.5 leading-snug">
                        {openSite.title}
                      </h2>
                    </div>
                  </div>

                  {/* Simulated Native-Rendered Overseas Learning Workspace */}
                  <div className="p-4 space-y-4">
                    {/* Breadcrumb trail showing internal history depth */}
                    {currentTopLayer.history.length > 1 && (
                      <div className="rounded-xl bg-blue-50 border border-blue-100 px-3.5 py-2.5 text-[12px] text-blue-900 flex items-center justify-between">
                        <span className="truncate">
                          站内路径：{currentTopLayer.history.join(' / ')}
                        </span>
                        <span className="text-[11px] text-blue-700 shrink-0 ml-2">
                          点左上角返回上页
                        </span>
                      </div>
                    )}

                    <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2">
                      <div className="text-[12px] text-slate-500">
                        原生无网址容器 · 左上返回上页 / 右上逐层退出
                      </div>
                      <p className="text-[13px] text-slate-800 leading-relaxed">
                        {openSite.subtitle}。无任何地址栏暴露，禁止复制粘贴与外跳；右上角「退出」可直接关掉本层或网页弹出的广告层。
                      </p>
                    </div>

                    <div className="space-y-2">
                      <div className="text-[12px] font-medium text-slate-500 px-1">
                        站内学习目录（点击进入下级页面）
                      </div>
                      {openSite.highlights.map((item, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => handlePushInnerHistory(item)}
                          className="w-full bg-white rounded-xl border border-slate-200/80 px-4 py-3 flex items-center justify-between hover:bg-slate-50 active:scale-[0.99] transition-all text-left"
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            <span className="font-mono tabular-nums text-xs text-blue-700 font-semibold">
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="text-[13px] font-medium text-slate-900 truncate">
                              {item}
                            </span>
                          </div>
                          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                        </button>
                      ))}
                    </div>

                    {/* Interactive Image Upload & Download Capability Preview */}
                    <div className="bg-white rounded-xl border border-slate-200/80 p-3.5 space-y-2.5">
                      <div className="text-[12px] font-semibold text-slate-900">
                        网页图片上传 / 下载（APK 内已原生打通）
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <label className="h-9 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-medium flex items-center justify-center gap-1.5 cursor-pointer transition-colors">
                          <Upload className="w-3.5 h-3.5" />
                          <span>测试上传图片</span>
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              if (file) {
                                setUploadedFileName(file.name);
                                showSecurityNotice(`已选择图片「${file.name}」，真机可直接上传至网站`);
                              }
                              e.target.value = '';
                            }}
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            showSecurityNotice('下载已走应用内代理通道，图片将自动保存至手机相册');
                          }}
                          className="h-9 px-3 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-slate-800 text-[12px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                        >
                          <Download className="w-3.5 h-3.5" />
                          <span>测试下载保存</span>
                        </button>
                      </div>
                      {uploadedFileName && (
                        <div className="text-[11px] text-emerald-700 truncate">
                          最近选取：{uploadedFileName}
                        </div>
                      )}
                    </div>

                    {/* Interactive Test Trigger for Ad Auto-Close Shield */}
                    <button
                      type="button"
                      onClick={handleSimulateAdPopup}
                      className="w-full rounded-xl border border-dashed border-emerald-400 bg-emerald-50/70 hover:bg-emerald-50 px-3.5 py-3 text-left transition-colors"
                    >
                      <div className="text-[12.5px] font-semibold text-emerald-900">
                        测试：网页弹出广告自动静默关闭
                      </div>
                      <div className="text-[11.5px] text-emerald-700 mt-0.5">
                        外站广告弹窗会被直接销毁，绝不断开 VPN，也不打断当前网页操作
                      </div>
                    </button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* ======================== MAIN VIEWPORT CONTENT ======================== */}
              <div className="flex-1 overflow-y-auto slim-scroll flex flex-col">
                {/* ---------- CATEGORY TABS (1..4): ALWAYS SHOW LARGE COVERS ---------- */}
                {activeTab !== 'profile' && activeCategory && (
                  <div className="flex-1 flex flex-col">
                    {/* Compact Top App Bar (48px) */}
                    <div className="sticky top-0 z-20 h-12 px-4 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                      <div className="flex items-center gap-2 min-w-0">
                        <h1 className="text-[16px] font-semibold text-slate-900 truncate">
                          {activeCategory.fullName}
                        </h1>
                        {!device.unlockedCategoryIds.includes(activeCategory.id) && (
                          <span className="text-[11px] text-slate-400 shrink-0">· 待激活</span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setActiveTab('profile');
                          setProfileView('network');
                        }}
                        className="min-h-[36px] px-2.5 rounded-lg flex items-center gap-1.5 text-[11.5px] font-medium text-slate-700 hover:bg-slate-100 transition-colors whitespace-nowrap shrink-0"
                      >
                        {device.isProxyConnected ? (
                          <>
                            <Wifi className="w-3.5 h-3.5 text-emerald-600" />
                            <span className="text-emerald-700">节点已连</span>
                          </>
                        ) : (
                          <>
                            <WifiOff className="w-3.5 h-3.5 text-slate-400" />
                            <span className="text-slate-500">未连节点</span>
                          </>
                        )}
                      </button>
                    </div>

                    {/* All 5 Large Cover Banners Always Displayed Normally; Clicking Triggers Activation if Locked */}
                    <div className="px-3.5 py-3 space-y-2.5 flex-1">
                      {sitesInCategory.length === 0 ? (
                        <div className="py-16 text-center text-sm text-slate-500">
                          当前板块暂无网站，请在左侧管理后台添加。
                        </div>
                      ) : (
                        sitesInCategory.map((site, idx) => (
                          <SiteCoverCard
                            key={site.id}
                            site={site}
                            index={idx}
                            onClick={() => handleCoverClick(site)}
                          />
                        ))
                      )}
                    </div>
                  </div>
                )}

                {/* ---------- TAB 5: "我的" (PROFILE HUB) ---------- */}
                {activeTab === 'profile' && (
                  <div className="flex-1 flex flex-col">
                    {/* Sub-view 1: Profile Home */}
                    {profileView === 'home' && (
                      <>
                        <div className="sticky top-0 z-20 h-12 px-4 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                          <h1 className="text-[16px] font-semibold text-slate-900">我的</h1>
                          <button
                            type="button"
                            onClick={onResetRandomDevice}
                            className="text-[11.5px] font-medium text-slate-500 hover:text-slate-900 whitespace-nowrap"
                          >
                            模拟换机
                          </button>
                        </div>

                        <div className="p-3.5 space-y-3">
                          {/* Random Client Account & Device Security Code Card */}
                          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                            <div className="flex items-center gap-3">
                              <div className="w-11 h-11 rounded-2xl bg-slate-900 text-white flex items-center justify-center font-semibold text-[14px] shrink-0">
                                {device.nickname.slice(-2)}
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-[15px] font-semibold text-slate-900 truncate">
                                  {device.nickname}
                                </div>
                                <div className="text-[12px] text-slate-500 font-mono tabular-nums mt-0.5">
                                  随机账号 · {device.accountId}
                                </div>
                              </div>
                            </div>

                            <div className="pt-2.5 border-t border-slate-100 flex items-center justify-between gap-2">
                              <div>
                                <div className="text-[11px] text-slate-500">设备安全码（本机唯一）</div>
                                <div className="font-mono tabular-nums text-[13.5px] font-semibold text-slate-900 mt-0.5">
                                  {device.deviceCode}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={handleCopyDeviceCode}
                                className="min-h-[34px] px-3 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 text-[12px] font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
                              >
                                {copiedKey ? (
                                  <>
                                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    <span>已复制</span>
                                  </>
                                ) : (
                                  <>
                                    <Copy className="w-3.5 h-3.5" />
                                    <span>复制</span>
                                  </>
                                )}
                              </button>
                            </div>
                          </div>

                          {/* In-App Network Connection Quick Control Card (Method 2) */}
                          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="text-[14px] font-semibold text-slate-900">
                                  网络连接
                                </div>
                                <div className="text-[11.5px] text-slate-500 mt-0.5">
                                  应用内独立代理 · 仅本软件生效
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateDevice((prev) => ({
                                    ...prev,
                                    isProxyConnected: !prev.isProxyConnected,
                                    activeNodeId: prev.activeNodeId || prev.nodes[0]?.id || null,
                                  }))
                                }
                                className={`h-9 px-3.5 rounded-xl text-[12.5px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                  device.isProxyConnected
                                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                                    : 'bg-slate-900 hover:bg-slate-800 text-white'
                                }`}
                              >
                                {device.isProxyConnected ? '已连接 · 断开' : '一键连接'}
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => setProfileView('network')}
                              className="w-full pt-2.5 border-t border-slate-100 flex items-center justify-between text-left"
                            >
                              <div className="min-w-0">
                                <div className="text-[12.5px] font-medium text-slate-800 truncate">
                                  {activeNode
                                    ? `${activeNode.name} · ${activeNode.protocol}`
                                    : '尚未导入节点'}
                                </div>
                                <div className="text-[11px] text-slate-500 font-mono tabular-nums mt-0.5">
                                  {activeNode
                                    ? `${activeNode.region} · ${activeNode.latencyMs}ms · 共 ${device.nodes.length} 个节点`
                                    : '点击导入任意节点或订阅链接'}
                                </div>
                              </div>
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            </button>
                          </div>

                          {/* Feature Menu List: 学习教程 + 激活授权 */}
                          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100 overflow-hidden">
                            <button
                              type="button"
                              onClick={() => setProfileView('tutorial_categories')}
                              className="w-full min-h-[58px] px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 transition-colors text-left"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                                  <BookOpen className="w-[18px] h-[18px]" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[14px] font-semibold text-slate-900">
                                    学习教程
                                  </div>
                                  <div className="text-[11.5px] text-slate-500 truncate">
                                    按底部 4 个分类查看各网站图片介绍
                                  </div>
                                </div>
                              </div>
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                setActivationFeedback(null);
                                setProfileView('licenses');
                              }}
                              className="w-full min-h-[58px] px-4 py-2.5 flex items-center justify-between hover:bg-slate-50 transition-colors text-left"
                            >
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-xl bg-slate-100 text-slate-800 flex items-center justify-center shrink-0">
                                  <KeyRound className="w-[18px] h-[18px]" />
                                </div>
                                <div className="min-w-0">
                                  <div className="text-[14px] font-semibold text-slate-900">
                                    板块激活与授权
                                  </div>
                                  <div className="text-[11.5px] text-slate-500 tabular-nums">
                                    已解锁 {device.unlockedCategoryIds.length} / {config.categories.length} 个板块
                                  </div>
                                </div>
                              </div>
                              <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                            </button>
                          </div>

                          {/* Customizable Contact & QR Code Card */}
                          {config.contact.enabled && (
                            <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                              <div className="flex items-center justify-between gap-2">
                                <div className="flex items-center gap-2 min-w-0">
                                  <MessageSquare className="w-4 h-4 text-blue-700 shrink-0" />
                                  <div className="text-[14px] font-semibold text-slate-900 truncate">
                                    {config.contact.sectionTitle || '联系客服'}
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => setQrModalOpen(true)}
                                  className="text-[11.5px] font-medium text-blue-700 hover:text-blue-800 flex items-center gap-1 whitespace-nowrap shrink-0"
                                >
                                  <QrCode className="w-3.5 h-3.5" />
                                  <span>放大二维码</span>
                                </button>
                              </div>

                              <div className="flex items-center gap-3.5">
                                <button
                                  type="button"
                                  onClick={() => setQrModalOpen(true)}
                                  className="w-[82px] h-[82px] rounded-xl border border-slate-200 bg-white p-1.5 flex items-center justify-center shrink-0 overflow-hidden hover:border-blue-500 transition-colors"
                                  aria-label="放大查看联系方式二维码"
                                >
                                  {config.contact.qrImage ? (
                                    <img
                                      src={config.contact.qrImage}
                                      alt={config.contact.contactLabel || '联系二维码'}
                                      referrerPolicy="no-referrer"
                                      className="w-full h-full object-contain rounded"
                                    />
                                  ) : (
                                    <PlaceholderQrSvg className="w-full h-full" />
                                  )}
                                </button>

                                <div className="min-w-0 flex-1 space-y-1.5">
                                  <div>
                                    <div className="text-[11.5px] text-slate-500 truncate">
                                      {config.contact.contactLabel || '联系方式'}
                                    </div>
                                    <div className="flex items-center gap-1.5 mt-0.5">
                                      <span className="text-[13.5px] font-semibold font-mono text-slate-900 truncate">
                                        {config.contact.contactValue || '未填写'}
                                      </span>
                                      {config.contact.contactValue && (
                                        <button
                                          type="button"
                                          onClick={handleCopyContact}
                                          className="text-[11px] font-medium text-blue-700 hover:text-blue-800 shrink-0"
                                        >
                                          {copiedContact ? '已复制' : '复制'}
                                        </button>
                                      )}
                                    </div>
                                  </div>
                                  {config.contact.note && (
                                    <p className="text-[11px] text-slate-500 leading-snug line-clamp-2">
                                      {config.contact.note}
                                    </p>
                                  )}
                                </div>
                              </div>
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {/* Sub-view 2: Network / Proxy Node Manager (Method 2) */}
                    {profileView === 'network' && (
                      <>
                        <div className="sticky top-0 z-20 h-12 px-2 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                          <button
                            type="button"
                            onClick={() => setProfileView('home')}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700"
                            aria-label="返回"
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <h1 className="text-[15px] font-semibold text-slate-900">
                            网络连接 · 测速与节点
                          </h1>
                          <button
                            type="button"
                            onClick={handleTestAllLatency}
                            className="min-h-[36px] px-2.5 text-[12px] font-semibold text-blue-700 hover:text-blue-800 whitespace-nowrap"
                          >
                            {testingLatency ? '测速中...' : '连通性测试'}
                          </button>
                        </div>

                        <div className="p-3.5 space-y-3.5">
                          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3">
                            <div className="flex items-center justify-between">
                              <div>
                                <div className="text-[14px] font-semibold text-slate-900">
                                  {device.isProxyConnected ? '应用内代理已开启' : '应用内代理未开启'}
                                </div>
                                <div className="text-[11.5px] text-slate-500 mt-0.5">
                                  本地端口 127.0.0.1:10809 · 不接管系统网络
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() =>
                                  onUpdateDevice((prev) => ({
                                    ...prev,
                                    isProxyConnected: !prev.isProxyConnected,
                                  }))
                                }
                                className={`w-12 h-7 rounded-full transition-colors p-1 flex items-center ${
                                  device.isProxyConnected
                                    ? 'bg-emerald-600 justify-end'
                                    : 'bg-slate-300 justify-start'
                                }`}
                                aria-label="切换应用内代理"
                              >
                                <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
                              </button>
                            </div>
                            <button
                              type="button"
                              onClick={handleTestAllLatency}
                              disabled={testingLatency}
                              className="w-full h-9 rounded-xl border border-blue-200 bg-blue-50/60 hover:bg-blue-50 text-blue-800 text-[12px] font-medium transition-colors"
                            >
                              {testingLatency
                                ? '正在并发测试各国节点延迟...'
                                : `一键连通性测试 & 按低延迟排序（${device.nodes.length} 个节点）`}
                            </button>
                          </div>

                          <div className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-2.5">
                            <div className="text-[13px] font-semibold text-slate-900">
                              导入外部节点或订阅
                            </div>
                            <textarea
                              rows={3}
                              value={nodeInputText}
                              onChange={(e) => setNodeInputText(e.target.value)}
                              placeholder="粘贴真实有效的 vless:// / vmess:// / trojan:// / ss:// 节点链接或机场订阅 URL（支持多行，无效格式会被直接拒绝）"
                              className="w-full p-2.5 rounded-xl border border-slate-200 bg-slate-50 text-[12px] font-mono text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600 focus:bg-white resize-none"
                            />
                            {nodeImportFeedback && (
                              <div className="text-[11.5px] text-blue-700 bg-blue-50 px-3 py-1.5 rounded-lg">
                                {nodeImportFeedback}
                              </div>
                            )}
                            <button
                              type="button"
                              onClick={handleImportNodes}
                              className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[12.5px] font-medium flex items-center justify-center gap-1.5 transition-colors"
                            >
                              <Plus className="w-4 h-4" />
                              <span>解析并导入节点</span>
                            </button>
                          </div>

                          <div className="space-y-2">
                            <div className="text-[12px] font-medium text-slate-500 px-1">
                              国家节点与实时延迟（{device.nodes.length}）
                            </div>
                            {device.nodes.map((node) => {
                              const isSelected = node.id === activeNode?.id;
                              const latencyClass =
                                node.latencyMs > 0 && node.latencyMs < 150
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : node.latencyMs <= 350
                                  ? 'bg-amber-50 text-amber-700'
                                  : 'bg-red-50 text-red-600';
                              return (
                                <div
                                  key={node.id}
                                  onClick={() =>
                                    onUpdateDevice((prev) => ({
                                      ...prev,
                                      activeNodeId: node.id,
                                      isProxyConnected: true,
                                    }))
                                  }
                                  className={`bg-white rounded-xl border p-3 flex items-center justify-between cursor-pointer transition-colors ${
                                    isSelected
                                      ? 'border-blue-600 bg-blue-50/30'
                                      : 'border-slate-200/80 hover:bg-slate-50'
                                  }`}
                                >
                                  <div className="min-w-0 pr-2">
                                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-blue-700">
                                      <span>{node.region}</span>
                                      {isSelected && device.isProxyConnected && (
                                        <span className="text-emerald-700">· 已连</span>
                                      )}
                                    </div>
                                    <div className="text-[13px] font-semibold text-slate-900 truncate mt-0.5">
                                      {node.name}
                                    </div>
                                    <div className="text-[10.5px] text-slate-500 font-mono tabular-nums mt-0.5">
                                      {node.protocol} · {node.server}:{node.port}
                                    </div>
                                  </div>
                                  <div className="flex items-center gap-1 shrink-0">
                                    <span
                                      className={`px-2 py-0.5 rounded-md font-mono tabular-nums text-[11.5px] font-bold ${latencyClass}`}
                                    >
                                      {node.latencyMs}ms
                                    </span>
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        handleDeleteNode(node.id);
                                      }}
                                      className="p-1.5 text-slate-400 hover:text-red-600 rounded-lg"
                                      aria-label="删除节点"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </>
                    )}

                    {/* Sub-view 3A: Tutorial Step 1 -> Dock Categories */}
                    {profileView === 'tutorial_categories' && (
                      <>
                        <div className="sticky top-0 z-20 h-12 px-2 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                          <button
                            type="button"
                            onClick={() => setProfileView('home')}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700"
                            aria-label="返回"
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <h1 className="text-[15px] font-semibold text-slate-900">
                            学习教程 · 选择分类
                          </h1>
                          <div className="w-11" />
                        </div>

                        <div className="p-3.5 space-y-2.5">
                          <div className="text-[12px] text-slate-500 px-1">
                            与底部 Dock 分类一一对应，点击进入对应网站介绍列表
                          </div>
                          {config.categories.map((cat, idx) => {
                            const IconComp = ICON_MAP[cat.icon] || Globe;
                            const count = config.sites.filter((s) => s.categoryId === cat.id).length;
                            return (
                              <button
                                key={cat.id}
                                type="button"
                                onClick={() => {
                                  setSelectedTutorialCatId(cat.id);
                                  setProfileView('tutorial_sites');
                                }}
                                className="w-full bg-white rounded-2xl border border-slate-200/80 p-4 flex items-center justify-between hover:bg-slate-50 active:scale-[0.99] transition-all text-left"
                              >
                                <div className="flex items-center gap-3.5 min-w-0">
                                  <div className="w-11 h-11 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                                    <IconComp className="w-5 h-5" />
                                  </div>
                                  <div className="min-w-0">
                                    <div className="text-[15px] font-semibold text-slate-900 truncate">
                                      {String(idx + 1).padStart(2, '0')}. {cat.fullName}
                                    </div>
                                    <div className="text-[12px] text-slate-500 truncate mt-0.5">
                                      {cat.description} · {count} 个网站介绍
                                    </div>
                                  </div>
                                </div>
                                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                              </button>
                            );
                          })}
                        </div>
                      </>
                    )}

                    {/* Sub-view 3B: Tutorial Step 2 -> Website Big Covers under Selected Category */}
                    {profileView === 'tutorial_sites' && tutorialCategory && (
                      <>
                        <div className="sticky top-0 z-20 h-12 px-2 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                          <button
                            type="button"
                            onClick={() => setProfileView('tutorial_categories')}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700"
                            aria-label="返回分类"
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <h1 className="text-[15px] font-semibold text-slate-900 truncate">
                            {tutorialCategory.fullName} · 教程
                          </h1>
                          <div className="w-11" />
                        </div>

                        <div className="px-3.5 py-3 space-y-2.5">
                          <div className="text-[12px] text-slate-500 px-1">
                            点击任意网站封面查看图文介绍
                          </div>
                          {tutorialCategorySites.map((site, idx) => (
                            <SiteCoverCard
                              key={site.id}
                              site={site}
                              index={idx}
                              actionLabel="看介绍图"
                              onClick={() => {
                                setSelectedTutorialSiteId(site.id);
                                setTutorialZoomed(false);
                                setProfileView('tutorial_detail');
                              }}
                            />
                          ))}
                        </div>
                      </>
                    )}

                    {/* Sub-view 3C: Tutorial Step 3 -> Website Intro Picture Viewer */}
                    {profileView === 'tutorial_detail' && selectedTutorialSite && (
                      <>
                        <div className="sticky top-0 z-20 h-12 px-2 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                          <button
                            type="button"
                            onClick={() => setProfileView('tutorial_sites')}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700"
                            aria-label="返回列表"
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <h1 className="text-[14.5px] font-semibold text-slate-900 truncate px-1">
                            {selectedTutorialSite.title}
                          </h1>
                          <button
                            type="button"
                            onClick={() => setTutorialZoomed((z) => !z)}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700"
                            aria-label="缩放图片"
                          >
                            {tutorialZoomed ? (
                              <ZoomOut className="w-4 h-4" />
                            ) : (
                              <ZoomIn className="w-4 h-4" />
                            )}
                          </button>
                        </div>

                        <div className="p-3 space-y-3">
                          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
                            {selectedTutorialSite.tutorialImage ? (
                              <div className="overflow-auto slim-scroll">
                                <img
                                  src={selectedTutorialSite.tutorialImage}
                                  alt={`${selectedTutorialSite.title} 介绍图`}
                                  referrerPolicy="no-referrer"
                                  className={`block mx-auto transition-transform duration-200 ${
                                    tutorialZoomed ? 'w-[155%] max-w-none' : 'w-full h-auto'
                                  }`}
                                />
                              </div>
                            ) : (
                              <div className="p-10 text-center text-sm text-slate-500">
                                尚未上传介绍图片，可在左侧管理台上传替换。
                              </div>
                            )}
                          </div>

                          {selectedTutorialSite.tutorialCaption && (
                            <div className="px-2 text-[12px] text-slate-600 leading-relaxed">
                              {selectedTutorialSite.tutorialCaption}
                            </div>
                          )}
                        </div>
                      </>
                    )}

                    {/* Sub-view 4: License / Activation Center */}
                    {profileView === 'licenses' && (
                      <>
                        <div className="sticky top-0 z-20 h-12 px-2 bg-white/95 backdrop-blur-md border-b border-slate-200/70 flex items-center justify-between shrink-0">
                          <button
                            type="button"
                            onClick={() => setProfileView('home')}
                            className="min-w-[44px] min-h-[44px] flex items-center justify-center text-slate-700"
                            aria-label="返回"
                          >
                            <ArrowLeft className="w-5 h-5" />
                          </button>
                          <h1 className="text-[15px] font-semibold text-slate-900">
                            板块激活与授权
                          </h1>
                          <div className="w-11" />
                        </div>

                        <div className="p-3.5 space-y-3.5">
                          <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100">
                            {config.categories.map((cat) => {
                              const unlocked = isCategoryCurrentlyUnlocked(cat.id);
                              const exp = device.unlockExpiresAt[cat.id];
                              const expText = !unlocked
                                ? '未激活'
                                : !exp
                                ? '已永久解锁'
                                : exp - Date.now() < 3600_000
                                ? `体验有效至 ${new Date(exp).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}`
                                : `有效期至 ${new Date(exp).toLocaleDateString('zh-CN')}`;
                              return (
                                <div
                                  key={cat.id}
                                  className="px-4 py-3 flex items-center justify-between"
                                >
                                  <div>
                                    <div className="text-[13.5px] font-semibold text-slate-900">
                                      {cat.fullName}
                                    </div>
                                    <div className="text-[11px] text-slate-500 mt-0.5 tabular-nums">
                                      {expText}
                                    </div>
                                  </div>
                                  <span
                                    className={`text-[12px] font-medium flex items-center gap-1 ${
                                      unlocked ? 'text-emerald-700' : 'text-slate-400'
                                    }`}
                                  >
                                    {unlocked ? (
                                      <>
                                        <Unlock className="w-3.5 h-3.5" />
                                        <span>已激活</span>
                                      </>
                                    ) : (
                                      <>
                                        <Lock className="w-3.5 h-3.5" />
                                        <span>未解锁</span>
                                      </>
                                    )}
                                  </span>
                                </div>
                              );
                            })}
                          </div>

                          <form
                            onSubmit={handleVerifyActivation}
                            className="bg-white rounded-2xl border border-slate-200/80 p-4 space-y-3"
                          >
                            <div className="text-[13px] font-semibold text-slate-900">
                              输入激活码解锁更多板块
                            </div>
                            <input
                              type="text"
                              value={activationInput}
                              onChange={(e) => setActivationInput(e.target.value.toUpperCase())}
                              placeholder="XXXX-XXXX-XXXX-XXXX"
                              className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-[13px] tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                            />
                            {activationFeedback && (
                              <div
                                className={`text-[12px] px-3 py-2 rounded-lg ${
                                  activationFeedback.type === 'success'
                                    ? 'bg-emerald-50 text-emerald-800'
                                    : 'bg-red-50 text-red-700'
                                }`}
                              >
                                {activationFeedback.text}
                              </div>
                            )}
                            <button
                              type="submit"
                              className="w-full h-10 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13px] font-medium transition-colors"
                            >
                              离线验证激活
                            </button>
                          </form>
                        </div>
                      </>
                    )}
                  </div>
                )}
              </div>

              {/* ======================== ACTIVATION SHEET (TRIGGERED ON COVER CLICK) ======================== */}
              {pendingSiteNeedsActivation && (
                <div className="absolute inset-0 z-30 bg-black/50 backdrop-blur-[2px] flex items-end">
                  <div className="w-full bg-white rounded-t-3xl p-5 space-y-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2.5 min-w-0">
                        <div className="w-9 h-9 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
                          <Lock className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <h3 className="text-[14.5px] font-semibold text-slate-900 truncate">
                            激活「{pendingActivationCategory?.fullName}」后进入
                          </h3>
                          <p className="text-[11.5px] text-slate-500 truncate">
                            目标站点：{pendingSiteNeedsActivation.title}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPendingSiteNeedsActivation(null);
                          setActivationFeedback(null);
                        }}
                        className="p-2 text-slate-400 hover:text-slate-700 rounded-lg shrink-0"
                        aria-label="关闭激活弹窗"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <p className="text-[12px] text-slate-500 leading-relaxed">
                      直接输入管理员发给你的 16 位授权密钥即可解锁（支持 10 分钟体验 / 月卡 / 年卡 / 永久）。
                    </p>

                    <form onSubmit={handleVerifyActivation} className="space-y-2.5">
                      <input
                        type="text"
                        value={activationInput}
                        onChange={(e) => setActivationInput(e.target.value.toUpperCase())}
                        placeholder="输入 16 位授权密钥 XXXX-XXXX-XXXX-XXXX"
                        className="w-full h-11 px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-[13px] tracking-wider text-slate-900 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-600"
                      />

                      {activationFeedback && (
                        <div
                          className={`text-[12px] px-3 py-2 rounded-lg ${
                            activationFeedback.type === 'success'
                              ? 'bg-emerald-50 text-emerald-800'
                              : 'bg-red-50 text-red-700'
                          }`}
                        >
                          {activationFeedback.text}
                        </div>
                      )}

                      <button
                        type="submit"
                        className="w-full h-11 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13.5px] font-medium transition-colors"
                      >
                        验证并解锁进入站点
                      </button>
                    </form>

                    {/* Optional Collapsible Device Code (only for V1 device-bound mode) */}
                    <div>
                      <button
                        type="button"
                        onClick={() => setShowDeviceCodeInSheet((v) => !v)}
                        className="text-[11.5px] text-slate-500 hover:text-slate-800"
                      >
                        {showDeviceCodeInSheet
                          ? '收起本机设备码 ▴'
                          : '需要一机一码？点击查看本机设备码 ▾'}
                      </button>
                      {showDeviceCodeInSheet && (
                        <div className="mt-2 rounded-xl bg-slate-50 border border-slate-200/80 p-3 flex items-center justify-between gap-2">
                          <div>
                            <div className="text-[10.5px] text-slate-500">
                              本机设备码（仅一机一码需要）
                            </div>
                            <div className="font-mono tabular-nums text-[13.5px] font-semibold text-slate-950 tracking-wider mt-0.5">
                              {device.deviceCode}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={handleCopyDeviceCode}
                            className="h-8 px-2.5 rounded-lg bg-white border border-slate-200 text-[11.5px] font-medium text-blue-700 hover:bg-blue-50 flex items-center gap-1 shrink-0"
                          >
                            {copiedKey ? (
                              <>
                                <Check className="w-3.5 h-3.5" />
                                <span>已复制</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-3.5 h-3.5" />
                                <span>复制</span>
                              </>
                            )}
                          </button>
                        </div>
                      )}
                    </div>

                    {config.contact.enabled && (
                      <button
                        type="button"
                        onClick={() => {
                          setPendingSiteNeedsActivation(null);
                          setActiveTab('profile');
                          setProfileView('home');
                        }}
                        className="w-full text-center text-[12px] text-slate-500 hover:text-blue-700 py-1"
                      >
                        还没有激活码？前往「我的」查看客服联系方式与二维码 →
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* ======================== PROXY REQUIRED BOTTOM SHEET ======================== */}
              {pendingSiteNeedsProxy && (
                <div className="absolute inset-0 z-30 bg-black/45 backdrop-blur-[2px] flex items-end">
                  <div className="w-full bg-white rounded-t-3xl p-5 space-y-4">
                    <div className="w-10 h-1 rounded-full bg-slate-300 mx-auto" />
                    <div>
                      <h3 className="text-[15.5px] font-semibold text-slate-900">
                        开启应用内节点以访问
                      </h3>
                      <p className="text-[12.5px] text-slate-500 mt-1 leading-relaxed">
                        「{pendingSiteNeedsProxy.title}」为境外学习站点，需开启内置节点。本软件采用仅应用内代理，不影响手机其他软件。
                      </p>
                    </div>
                    <div className="flex flex-col gap-2">
                      <button
                        type="button"
                        onClick={handleQuickConnectAndOpen}
                        className="w-full h-11 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13.5px] font-medium transition-colors"
                      >
                        {activeNode
                          ? `一键连接「${activeNode.name}」并进入`
                          : '前往导入节点'}
                      </button>
                      <button
                        type="button"
                        onClick={() => setPendingSiteNeedsProxy(null)}
                        className="w-full h-10 rounded-xl text-slate-600 hover:bg-slate-100 text-[13px] font-medium transition-colors"
                      >
                        暂不连接
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* ======================== ENLARGED QR CODE MODAL ======================== */}
              {qrModalOpen && (
                <div
                  className="absolute inset-0 z-30 bg-black/55 backdrop-blur-[2px] flex items-center justify-center p-5"
                  onClick={() => setQrModalOpen(false)}
                >
                  <div
                    className="w-full max-w-[290px] bg-white rounded-2xl p-5 space-y-3.5 text-center"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[14px] font-semibold text-slate-900 truncate">
                        {config.contact.sectionTitle || '联系客服'}
                      </span>
                      <button
                        type="button"
                        onClick={() => setQrModalOpen(false)}
                        className="p-1 text-slate-400 hover:text-slate-700"
                        aria-label="关闭二维码"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="w-52 h-52 mx-auto rounded-2xl border border-slate-200 p-2.5 bg-white flex items-center justify-center">
                      {config.contact.qrImage ? (
                        <img
                          src={config.contact.qrImage}
                          alt={config.contact.contactLabel}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-contain rounded-lg"
                        />
                      ) : (
                        <PlaceholderQrSvg className="w-full h-full" />
                      )}
                    </div>

                    <div>
                      <div className="text-[12px] text-slate-500">
                        {config.contact.contactLabel}
                      </div>
                      <div className="text-[15px] font-semibold font-mono text-slate-950 mt-0.5">
                        {config.contact.contactValue}
                      </div>
                      {config.contact.note && (
                        <p className="text-[11.5px] text-slate-500 mt-1.5 leading-relaxed">
                          {config.contact.note}
                        </p>
                      )}
                    </div>

                    {config.contact.contactValue && (
                      <button
                        type="button"
                        onClick={handleCopyContact}
                        className="w-full h-10 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[13px] font-medium"
                      >
                        {copiedContact ? '已复制联系方式' : '复制联系方式'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* ======================== 5-TAB BOTTOM DOCK ======================== */}
              <nav
                aria-label="底部导航栏"
                className="h-[58px] bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 items-center px-1 shrink-0"
              >
                {config.categories.map((cat) => {
                  const IconComp = ICON_MAP[cat.icon] || Globe;
                  const isActive = activeTab === cat.id;
                  const unlocked = device.unlockedCategoryIds.includes(cat.id);
                  return (
                    <button
                      key={cat.id}
                      type="button"
                      onClick={() => handleDockSwitch(cat.id)}
                      className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                        isActive ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <div className="relative">
                        <IconComp className="w-[19px] h-[19px]" />
                        {!unlocked && (
                          <Lock className="w-2.5 h-2.5 text-slate-400 absolute -top-1 -right-1.5" />
                        )}
                      </div>
                      <span className="text-[10px] font-medium tracking-tight truncate max-w-[64px]">
                        {cat.dockLabel}
                      </span>
                    </button>
                  );
                })}

                {/* 5th Tab: 我的 */}
                <button
                  type="button"
                  onClick={() => handleDockSwitch('profile')}
                  className={`min-h-[46px] flex flex-col items-center justify-center gap-0.5 rounded-xl transition-colors ${
                    activeTab === 'profile'
                      ? 'text-blue-700'
                      : 'text-slate-500 hover:text-slate-800'
                  }`}
                >
                  <User className="w-[19px] h-[19px]" />
                  <span className="text-[10px] font-medium tracking-tight">我的</span>
                </button>
              </nav>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
