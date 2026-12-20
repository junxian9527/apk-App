import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Eye,
  EyeOff,
  Image as ImageIcon,
  Pencil,
  Plus,
  QrCode,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  CategoryId,
  ContactSupportConfig,
  CoverStylePreset,
  SiteEntry,
  WorkspaceConfig,
} from '../types/app';
import { GENERATED_ASSETS } from '../data/defaultData';

interface AdminSitesManagerProps {
  config: WorkspaceConfig;
  onUpdateConfig: (updater: (prev: WorkspaceConfig) => WorkspaceConfig) => void;
}

const COVER_PRESET_OPTIONS: { value: CoverStylePreset; label: string; swatch: string }[] = [
  { value: 'obsidian-cobalt', label: '深蓝曜石', swatch: 'bg-[#1E3A8A]' },
  { value: 'slate-amber', label: '暖灰琥珀', swatch: 'bg-[#44403C]' },
  { value: 'graphite-emerald', label: '墨绿石墨', swatch: 'bg-[#065F46]' },
  { value: 'midnight-indigo', label: '午夜靛青', swatch: 'bg-[#312E81]' },
  { value: 'charcoal-rose', label: '炭黑绯红', swatch: 'bg-[#4C1D3D]' },
  { value: 'deep-teal', label: '深海青绿', swatch: 'bg-[#115E59]' },
];

const CURATED_COVER_IMAGES: { label: string; path: string }[] = [
  { label: 'AI 极简桌面', path: GENERATED_ASSETS.aiStudio },
  { label: '光学棱镜', path: GENERATED_ASSETS.aiPrompt },
  { label: '电商包装美学', path: GENERATED_ASSETS.ecommerceStudio },
  { label: '国际港口夜景', path: GENERATED_ASSETS.crossborderPort },
  { label: '影视创作台', path: GENERATED_ASSETS.mediaProduction },
];

function maskUrl(url: string): string {
  try {
    const parsed = new URL(url);
    const host = parsed.hostname;
    const maskedHost =
      host.length > 6 ? `${host.slice(0, 3)}••••••${host.slice(-4)}` : '••••••';
    return `${parsed.protocol}//${maskedHost}/•••`;
  } catch {
    return 'https://••••••••/•••';
  }
}

export const AdminSitesManager: React.FC<AdminSitesManagerProps> = ({
  config,
  onUpdateConfig,
}) => {
  const [subMode, setSubMode] = useState<'sites' | 'contact'>('sites');
  const [selectedCatId, setSelectedCatId] = useState<CategoryId>('cat_1');
  const [searchQuery, setSearchQuery] = useState('');
  const [revealedUrlIds, setRevealedUrlIds] = useState<Record<string, boolean>>({});
  const [editingCat, setEditingCat] = useState(false);

  // Site modal / drawer editor state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingSiteId, setEditingSiteId] = useState<string | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formSubtitle, setFormSubtitle] = useState('');
  const [formUrl, setFormUrl] = useState('');
  const [formCoverImage, setFormCoverImage] = useState<string>('');
  const [formCoverPreset, setFormCoverPreset] = useState<CoverStylePreset>('obsidian-cobalt');
  const [formTutorialImage, setFormTutorialImage] = useState<string>(GENERATED_ASSETS.tutorialGuide);
  const [formTutorialCaption, setFormTutorialCaption] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [qrUploadError, setQrUploadError] = useState<string | null>(null);

  const coverFileRef = useRef<HTMLInputElement>(null);
  const tutorialFileRef = useRef<HTMLInputElement>(null);
  const qrFileRef = useRef<HTMLInputElement>(null);

  const activeCategory = useMemo(
    () => config.categories.find((c) => c.id === selectedCatId) || config.categories[0],
    [config.categories, selectedCatId]
  );

  const categorySites = useMemo(() => {
    const base = config.sites
      .filter((s) => s.categoryId === selectedCatId)
      .sort((a, b) => a.order - b.order);
    if (!searchQuery.trim()) return base;
    const q = searchQuery.toLowerCase();
    return base.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.subtitle.toLowerCase().includes(q) ||
        s.hiddenUrl.toLowerCase().includes(q)
    );
  }, [config.sites, selectedCatId, searchQuery]);

  const openCreateForm = () => {
    setEditingSiteId(null);
    setFormTitle('');
    setFormSubtitle('');
    setFormUrl('https://');
    setFormCoverImage('');
    setFormCoverPreset('obsidian-cobalt');
    setFormTutorialImage(GENERATED_ASSETS.tutorialGuide);
    setFormTutorialCaption('');
    setFormError(null);
    setEditorOpen(true);
  };

  const openEditForm = (site: SiteEntry) => {
    setEditingSiteId(site.id);
    setFormTitle(site.title);
    setFormSubtitle(site.subtitle);
    setFormUrl(site.hiddenUrl);
    setFormCoverImage(site.coverImage || '');
    setFormCoverPreset(site.coverPreset);
    setFormTutorialImage(site.tutorialImage || '');
    setFormTutorialCaption(site.tutorialCaption);
    setFormError(null);
    setEditorOpen(true);
  };

  const handleImageFileUpload = (
    e: React.ChangeEvent<HTMLInputElement>,
    setter: (dataUrl: string) => void,
    onError: (msg: string | null) => void
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2.5 * 1024 * 1024) {
      onError('图片文件建议小于 2.5MB，以便控制 APK 打包体积');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setter(reader.result);
        onError(null);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleUpdateContact = <K extends keyof ContactSupportConfig>(
    key: K,
    value: ContactSupportConfig[K]
  ) => {
    onUpdateConfig((prev) => ({
      ...prev,
      contact: {
        ...prev.contact,
        [key]: value,
      },
    }));
  };

  const handleSaveSite = (e: React.FormEvent) => {
    e.preventDefault();
    if (!formTitle.trim()) {
      setFormError('请输入网站封面名称');
      return;
    }
    if (!formUrl.trim() || !/^https?:\/\//i.test(formUrl.trim())) {
      setFormError('请输入有效的 http:// 或 https:// 境外目标网址');
      return;
    }

    onUpdateConfig((prev) => {
      if (editingSiteId) {
        return {
          ...prev,
          sites: prev.sites.map((s) =>
            s.id === editingSiteId
              ? {
                  ...s,
                  title: formTitle.trim(),
                  subtitle: formSubtitle.trim() || '内置学习资源站点',
                  hiddenUrl: formUrl.trim(),
                  coverImage: formCoverImage || undefined,
                  coverPreset: formCoverPreset,
                  tutorialImage: formTutorialImage || undefined,
                  tutorialCaption: formTutorialCaption.trim(),
                }
              : s
          ),
        };
      }

      const maxOrder = prev.sites
        .filter((s) => s.categoryId === selectedCatId)
        .reduce((max, s) => Math.max(max, s.order), 0);

      const newSite: SiteEntry = {
        id: `site_${Date.now()}`,
        categoryId: selectedCatId,
        title: formTitle.trim(),
        subtitle: formSubtitle.trim() || '内置学习资源站点',
        hiddenUrl: formUrl.trim(),
        coverImage: formCoverImage || undefined,
        coverPreset: formCoverPreset,
        tutorialImage: formTutorialImage || undefined,
        tutorialCaption: formTutorialCaption.trim(),
        highlights: ['已隐藏原始域名地址', '应用内独立代理通道加载', '禁止复制与外部跳转'],
        order: maxOrder + 1,
      };

      return {
        ...prev,
        sites: [...prev.sites, newSite],
      };
    });

    setEditorOpen(false);
  };

  const handleDeleteSite = (siteId: string) => {
    onUpdateConfig((prev) => ({
      ...prev,
      sites: prev.sites.filter((s) => s.id !== siteId),
    }));
  };

  const handleMoveSite = (siteId: string, direction: -1 | 1) => {
    onUpdateConfig((prev) => {
      const list = prev.sites
        .filter((s) => s.categoryId === selectedCatId)
        .sort((a, b) => a.order - b.order);
      const idx = list.findIndex((s) => s.id === siteId);
      const targetIdx = idx + direction;
      if (idx < 0 || targetIdx < 0 || targetIdx >= list.length) return prev;

      const swapped = [...list];
      const temp = swapped[idx];
      swapped[idx] = swapped[targetIdx];
      swapped[targetIdx] = temp;

      const orderMap = new Map<string, number>();
      swapped.forEach((item, i) => orderMap.set(item.id, i + 1));

      return {
        ...prev,
        sites: prev.sites.map((s) =>
          orderMap.has(s.id) ? { ...s, order: orderMap.get(s.id)! } : s
        ),
      };
    });
  };

  const handleCategoryFieldChange = (
    field: 'dockLabel' | 'fullName' | 'description',
    value: string
  ) => {
    onUpdateConfig((prev) => ({
      ...prev,
      categories: prev.categories.map((c) =>
        c.id === selectedCatId ? { ...c, [field]: value } : c
      ),
    }));
  };

  return (
    <div className="space-y-6">
      {/* Section Header + Sub-mode Switcher */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-semibold tracking-tight text-slate-900">
            {subMode === 'sites' ? '网站封面与教程图片管理' : '「我的」联系方式与二维码定制'}
          </h2>
          <p className="text-[13.5px] text-slate-500 mt-1">
            {subMode === 'sites'
              ? '可视化维护底部 Dock 前 4 个分类的网站清单、大封面图及教程介绍图片，右侧手机实时同步。'
              : '自定义展示在手机「我的」页面的联系方式名称、账号及二维码图片，修改后立刻同步到右侧预览。'}
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <div className="inline-flex items-center p-1 bg-white border border-slate-200 rounded-xl">
            <button
              type="button"
              onClick={() => setSubMode('sites')}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                subMode === 'sites'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              4 大板块网站
            </button>
            <button
              type="button"
              onClick={() => setSubMode('contact')}
              className={`h-8 px-3 rounded-lg text-[12.5px] font-medium transition-colors whitespace-nowrap ${
                subMode === 'contact'
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              联系方式与二维码
            </button>
          </div>

          {subMode === 'sites' && (
            <button
              type="button"
              onClick={openCreateForm}
              className="h-10 px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13.5px] font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>添加网站</span>
            </button>
          )}
        </div>
      </div>

      {/* ======================== SUB-MODE B: CONTACT & QR CUSTOMIZER ======================== */}
      {subMode === 'contact' ? (
        <div className="bg-white rounded-2xl border border-slate-200/80 p-6 space-y-6">
          <div className="flex items-center justify-between gap-4 pb-4 border-b border-slate-100">
            <div>
              <div className="text-[15px] font-semibold text-slate-900">
                在手机端「我的」页面显示联系方式与二维码
              </div>
              <div className="text-[12.5px] text-slate-500 mt-0.5">
                方便客户复制设备安全码后直接扫码联系你购买激活码或咨询售后
              </div>
            </div>
            <button
              type="button"
              onClick={() => handleUpdateContact('enabled', !config.contact.enabled)}
              className={`w-12 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                config.contact.enabled ? 'bg-blue-700 justify-end' : 'bg-slate-300 justify-start'
              }`}
              aria-label="开关联系方式展示"
            >
              <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                模块主标题（可自由定制）
              </label>
              <input
                type="text"
                value={config.contact.sectionTitle}
                onChange={(e) => handleUpdateContact('sectionTitle', e.target.value)}
                placeholder="例如：联系客服与获取激活码 / 专属顾问"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-[13.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                联系方式名称（如微信 / QQ / Telegram / 售后专线）
              </label>
              <input
                type="text"
                value={config.contact.contactLabel}
                onChange={(e) => handleUpdateContact('contactLabel', e.target.value)}
                placeholder="例如：专属微信客服"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-300 text-[13.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                联系号码 / 微信号（客户端支持一键复制）
              </label>
              <input
                type="text"
                value={config.contact.contactValue}
                onChange={(e) => handleUpdateContact('contactValue', e.target.value)}
                placeholder="例如：XingLian_Service 或手机号"
                className="w-full h-10 px-3.5 rounded-xl border border-slate-300 font-mono text-[13.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div className="sm:col-span-2">
              <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                底部引导说明文案
              </label>
              <textarea
                rows={2}
                value={config.contact.note}
                onChange={(e) => handleUpdateContact('note', e.target.value)}
                placeholder="例如：请先复制上方设备安全码发送给客服，扫码添加即可获取对应板块激活码"
                className="w-full p-3 rounded-xl border border-slate-300 text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600 resize-none"
              />
            </div>
          </div>

          {/* QR Image Upload */}
          <div className="pt-4 border-t border-slate-100 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="text-[13.5px] font-semibold text-slate-900">
                  上传你的二维码图片（微信 / 企业微信 / 个人名片码）
                </div>
                <div className="text-[12px] text-slate-500 mt-0.5">
                  图片会随加密配置一并打包进 APK；客户点击二维码支持全屏放大扫码
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  ref={qrFileRef}
                  type="file"
                  accept="image/*"
                  onChange={(e) =>
                    handleImageFileUpload(
                      e,
                      (dataUrl) => handleUpdateContact('qrImage', dataUrl),
                      setQrUploadError
                    )
                  }
                  className="hidden"
                />
                <button
                  type="button"
                  onClick={() => qrFileRef.current?.click()}
                  className="h-9 px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[12.5px] font-medium flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>上传二维码图片</span>
                </button>
                {config.contact.qrImage && (
                  <button
                    type="button"
                    onClick={() => handleUpdateContact('qrImage', undefined)}
                    className="h-9 px-3 rounded-xl border border-slate-200 text-[12px] text-slate-600 hover:text-red-600"
                  >
                    移除图片
                  </button>
                )}
              </div>
            </div>

            {qrUploadError && (
              <div className="px-3 py-2 rounded-lg bg-red-50 text-red-700 text-[12.5px]">
                {qrUploadError}
              </div>
            )}

            <div className="rounded-xl bg-slate-50 border border-slate-200/80 p-4 flex items-center gap-4">
              <div className="w-24 h-24 rounded-xl bg-white border border-slate-200 p-2 flex items-center justify-center shrink-0 overflow-hidden">
                {config.contact.qrImage ? (
                  <img
                    src={config.contact.qrImage}
                    alt="已上传二维码预览"
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-contain"
                  />
                ) : (
                  <div className="flex flex-col items-center justify-center text-slate-400 gap-1">
                    <QrCode className="w-8 h-8" />
                    <span className="text-[10px]">默认示例码</span>
                  </div>
                )}
              </div>
              <div className="text-[12.5px] text-slate-600 leading-relaxed">
                {config.contact.qrImage
                  ? '已成功加载你的自定义二维码。现在点开右侧手机底部「我的」即可看到最新效果，点击二维码还可放大。'
                  : '当前使用默认示意二维码。点击上方「上传二维码图片」即可替换成你的真实微信或客服二维码，并自动加密写入 config.dat。'}
              </div>
            </div>
          </div>
        </div>
      ) : (
        /* ======================== SUB-MODE A: 4 CATEGORIES & SITES ======================== */
        <>
          {/* Category Segmented Switcher (4 Dock Categories) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-1.5 grid grid-cols-2 sm:grid-cols-4 gap-1.5">
            {config.categories.map((cat, idx) => {
              const isSelected = cat.id === selectedCatId;
              const count = config.sites.filter((s) => s.categoryId === cat.id).length;
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => {
                    setSelectedCatId(cat.id);
                    setEditingCat(false);
                  }}
                  className={`px-3.5 py-2.5 rounded-xl text-left transition-colors ${
                    isSelected
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <div className="text-[13px] font-semibold truncate">
                    {String(idx + 1).padStart(2, '0')}. {cat.dockLabel}
                  </div>
                  <div
                    className={`text-[11.5px] mt-0.5 tabular-nums truncate ${
                      isSelected ? 'text-slate-300' : 'text-slate-500'
                    }`}
                  >
                    {cat.fullName} · {count} 站
                  </div>
                </button>
              );
            })}
          </div>

          {/* Active Category Metadata Bar (Inline Rename) */}
          <div className="bg-white rounded-2xl border border-slate-200/80 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[15px] font-semibold text-slate-900">
                  {activeCategory.fullName}
                  <span className="text-[12.5px] font-normal text-slate-400 ml-2">
                    底部 Dock 显示：{activeCategory.dockLabel}
                  </span>
                </div>
                <p className="text-[12.5px] text-slate-500 mt-0.5">{activeCategory.description}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingCat((v) => !v)}
                className="h-9 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-[12.5px] font-medium text-slate-700 whitespace-nowrap shrink-0"
              >
                {editingCat ? '完成板块设置' : '修改板块名称'}
              </button>
            </div>

            {editingCat && (
              <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[12px] font-medium text-slate-600 mb-1">
                    底部 Dock 短名（2-4字）
                  </label>
                  <input
                    type="text"
                    maxLength={6}
                    value={activeCategory.dockLabel}
                    onChange={(e) => handleCategoryFieldChange('dockLabel', e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-slate-600 mb-1">
                    板块完整标题
                  </label>
                  <input
                    type="text"
                    value={activeCategory.fullName}
                    onChange={(e) => handleCategoryFieldChange('fullName', e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-medium text-slate-600 mb-1">
                    板块简短说明
                  </label>
                  <input
                    type="text"
                    value={activeCategory.description}
                    onChange={(e) => handleCategoryFieldChange('description', e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Search & Sites Table */}
          <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex flex-wrap items-center justify-between gap-3">
              <div className="relative flex-1 min-w-[200px] max-w-sm">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="搜索当前板块网站名称或隐藏网址..."
                  className="w-full h-9 pl-9 pr-3 rounded-lg border border-slate-200 bg-slate-50 text-[13px] text-slate-900 placeholder:text-slate-400 focus:outline-none focus:bg-white focus:ring-2 focus:ring-blue-600"
                />
              </div>
              <div className="text-[12px] text-slate-500 tabular-nums">
                共 {categorySites.length} 个网站 · 手机端正常展示封面，点击进站时校验激活码
              </div>
            </div>

            {categorySites.length === 0 ? (
              <div className="p-12 text-center space-y-3">
                <p className="text-[14px] text-slate-500">当前板块还没有匹配的网站条目</p>
                <button
                  type="button"
                  onClick={openCreateForm}
                  className="h-9 px-4 rounded-lg bg-slate-900 text-white text-[13px] font-medium"
                >
                  添加第一个网站
                </button>
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {categorySites.map((site, idx) => {
                  const isUrlShown = Boolean(revealedUrlIds[site.id]);
                  return (
                    <div
                      key={site.id}
                      className="px-4 py-3.5 flex items-center gap-3.5 hover:bg-slate-50/80 transition-colors"
                    >
                      <div className="w-20 h-12 rounded-lg overflow-hidden bg-slate-900 shrink-0 relative border border-slate-200/60">
                        {site.coverImage ? (
                          <img
                            src={site.coverImage}
                            alt={site.title}
                            referrerPolicy="no-referrer"
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <div className="w-full h-full bg-gradient-to-br from-slate-800 to-blue-950 flex items-center justify-center text-[10px] font-mono text-white/70">
                            {String(idx + 1).padStart(2, '0')}
                          </div>
                        )}
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-[14px] font-semibold text-slate-900 truncate">
                            {site.title}
                          </span>
                          <span className="text-[11.5px] text-slate-400 shrink-0">
                            {site.tutorialImage ? '· 已配教程图' : '· 未配教程图'}
                          </span>
                        </div>
                        <div className="text-[12px] text-slate-500 truncate mt-0.5">
                          {site.subtitle}
                        </div>
                        <div className="mt-1 flex items-center gap-2 text-[11.5px] font-mono text-slate-500">
                          <span className="truncate">
                            {isUrlShown ? site.hiddenUrl : maskUrl(site.hiddenUrl)}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setRevealedUrlIds((prev) => ({
                                ...prev,
                                [site.id]: !prev[site.id],
                              }))
                            }
                            className="text-slate-400 hover:text-slate-700 shrink-0"
                            title={isUrlShown ? '隐藏网址' : '显示真实网址'}
                          >
                            {isUrlShown ? (
                              <EyeOff className="w-3.5 h-3.5" />
                            ) : (
                              <Eye className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => handleMoveSite(site.id, -1)}
                          className="p-2 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30"
                          title="上移"
                        >
                          <ArrowUp className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === categorySites.length - 1}
                          onClick={() => handleMoveSite(site.id, 1)}
                          className="p-2 rounded-lg text-slate-400 hover:text-slate-800 hover:bg-slate-100 disabled:opacity-30"
                          title="下移"
                        >
                          <ArrowDown className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditForm(site)}
                          className="p-2 rounded-lg text-slate-500 hover:text-blue-700 hover:bg-blue-50"
                          title="编辑网站与图片"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDeleteSite(site.id)}
                          className="p-2 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50"
                          title="删除"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}

      {/* Add / Edit Site Modal */}
      {editorOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/45 backdrop-blur-[2px] flex items-center justify-center p-4">
          <div className="w-full max-w-2xl max-h-[90vh] bg-white rounded-2xl border border-slate-200 shadow-2xl flex flex-col overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <h3 className="text-[16px] font-semibold text-slate-900">
                {editingSiteId ? '编辑网站与图文素材' : `新增网站至「${activeCategory.fullName}」`}
              </h3>
              <button
                type="button"
                onClick={() => setEditorOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              onSubmit={handleSaveSite}
              className="flex-1 overflow-y-auto slim-scroll p-6 space-y-5"
            >
              {formError && (
                <div className="px-3.5 py-2.5 rounded-xl bg-red-50 text-red-700 text-[13px]">
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                    网站展示名称（显示在封面上）
                  </label>
                  <input
                    type="text"
                    value={formTitle}
                    onChange={(e) => setFormTitle(e.target.value)}
                    placeholder="例如：DeepLearn AI 提示词学院"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-[13.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                    一句话副标题
                  </label>
                  <input
                    type="text"
                    value={formSubtitle}
                    onChange={(e) => setFormSubtitle(e.target.value)}
                    placeholder="例如：系统化 Prompt 工程实战"
                    className="w-full h-10 px-3 rounded-xl border border-slate-300 text-[13.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12.5px] font-medium text-slate-700 mb-1.5">
                  真实境外网址（打包时自动 AES-256 加密，客户端完全隐藏）
                </label>
                <input
                  type="url"
                  value={formUrl}
                  onChange={(e) => setFormUrl(e.target.value)}
                  placeholder="https://example-overseas-site.com"
                  className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              <div className="pt-2 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-semibold text-slate-900">
                      1. 网站大封面图片（建议 16:9 横图）
                    </div>
                    <div className="text-[12px] text-slate-500">
                      上传自己的横版海报，或直接选用内置摄影封面 / 极简几何配色
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      ref={coverFileRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) => handleImageFileUpload(e, setFormCoverImage, setFormError)}
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => coverFileRef.current?.click()}
                      className="h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-[12.5px] font-medium text-slate-800 flex items-center gap-1.5"
                    >
                      <Upload className="w-3.5 h-3.5" />
                      <span>上传本地封面</span>
                    </button>
                    {formCoverImage && (
                      <button
                        type="button"
                        onClick={() => setFormCoverImage('')}
                        className="h-9 px-2.5 rounded-lg text-[12px] text-slate-500 hover:text-red-600"
                      >
                        改用几何封面
                      </button>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {CURATED_COVER_IMAGES.map((item) => (
                    <button
                      key={item.path}
                      type="button"
                      onClick={() => setFormCoverImage(item.path)}
                      className={`h-8 px-2.5 rounded-lg text-[12px] border transition-colors ${
                        formCoverImage === item.path
                          ? 'border-blue-600 bg-blue-50 text-blue-800 font-medium'
                          : 'border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {!formCoverImage ? (
                  <div className="flex flex-wrap items-center gap-2">
                    {COVER_PRESET_OPTIONS.map((p) => (
                      <button
                        key={p.value}
                        type="button"
                        onClick={() => setFormCoverPreset(p.value)}
                        className={`h-8 px-2.5 rounded-lg border text-[12px] flex items-center gap-1.5 ${
                          formCoverPreset === p.value
                            ? 'border-slate-900 bg-slate-900 text-white'
                            : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <span className={`w-3 h-3 rounded-full ${p.swatch}`} />
                        <span>{p.label}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <div className="h-28 w-full rounded-xl overflow-hidden border border-slate-200 bg-slate-100">
                    <img
                      src={formCoverImage}
                      alt="封面预览"
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  </div>
                )}
              </div>

              <div className="pt-3 border-t border-slate-100 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <div className="text-[13px] font-semibold text-slate-900">
                      2. 学习教程介绍图片（「我的 → 学习教程」点击封面后展示）
                    </div>
                    <div className="text-[12px] text-slate-500">
                      直接上传你做好的网站介绍长图或说明图，客户点开即可全屏缩放查看
                    </div>
                  </div>
                  <div>
                    <input
                      ref={tutorialFileRef}
                      type="file"
                      accept="image/*"
                      onChange={(e) =>
                        handleImageFileUpload(e, setFormTutorialImage, setFormError)
                      }
                      className="hidden"
                    />
                    <button
                      type="button"
                      onClick={() => tutorialFileRef.current?.click()}
                      className="h-9 px-3 rounded-lg border border-slate-300 hover:bg-slate-50 text-[12.5px] font-medium text-slate-800 flex items-center gap-1.5"
                    >
                      <ImageIcon className="w-3.5 h-3.5" />
                      <span>上传介绍长图</span>
                    </button>
                  </div>
                </div>

                {formTutorialImage && (
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-2 flex items-center gap-3">
                    <img
                      src={formTutorialImage}
                      alt="教程介绍图预览"
                      referrerPolicy="no-referrer"
                      className="w-16 h-20 object-cover rounded-lg border border-slate-200 shrink-0"
                    />
                    <div className="min-w-0 flex-1 text-[12px] text-slate-600">
                      已加载教程介绍图片（可在右侧手机「我的 → 学习教程」中实时预览）
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[12px] font-medium text-slate-600 mb-1">
                    图片底部补充文字说明（选填）
                  </label>
                  <input
                    type="text"
                    value={formTutorialCaption}
                    onChange={(e) => setFormTutorialCaption(e.target.value)}
                    placeholder="选填：如注册注意事项或使用提示"
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={() => setEditorOpen(false)}
                  className="h-10 px-4 rounded-xl border border-slate-200 text-[13.5px] font-medium text-slate-700 hover:bg-slate-50"
                >
                  取消
                </button>
                <button
                  type="submit"
                  className="h-10 px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[13.5px] font-medium"
                >
                  保存并同步预览
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
