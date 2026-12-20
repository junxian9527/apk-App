import React, { useState } from 'react';
import { Check, Copy, KeyRound, Send, ShieldCheck, Smartphone, Sparkles, Trash2 } from 'lucide-react';
import { CategoryId, LicenseIssueRecord, LicenseMode, WorkspaceConfig } from '../types/app';
import { formatDurationLabel, generateOfflineActivationCode } from '../utils/cryptoEngine';

interface OfflineKeygenPanelProps {
  config: WorkspaceConfig;
  simulatedDeviceCode: string;
  onIssueRecord: (record: LicenseIssueRecord) => void;
  onDeleteRecord: (id: string) => void;
  onSendCodeToSimulator: (code: string) => void;
}

interface DurationOption {
  id: string;
  label: string;
  subLabel: string;
  days: number;
  minutes: number;
}

const EXPIRY_OPTIONS: DurationOption[] = [
  { id: 'min_10', label: '10 分钟体验', subLabel: '客户试用', days: 0, minutes: 10 },
  { id: 'day_30', label: '1 个月', subLabel: '30 天', days: 30, minutes: 0 },
  { id: 'day_90', label: '1 季度', subLabel: '90 天', days: 90, minutes: 0 },
  { id: 'day_365', label: '1 年', subLabel: '365 天', days: 365, minutes: 0 },
  { id: 'permanent', label: '永久有效', subLabel: '不限时长', days: 0, minutes: 0 },
];

export const OfflineKeygenPanel: React.FC<OfflineKeygenPanelProps> = ({
  config,
  simulatedDeviceCode,
  onIssueRecord,
  onDeleteRecord,
  onSendCodeToSimulator,
}) => {
  const [mode, setMode] = useState<LicenseMode>('universal');
  const [targetDeviceCode, setTargetDeviceCode] = useState(simulatedDeviceCode);
  const [selectedCatIds, setSelectedCatIds] = useState<CategoryId[]>(
    config.categories.map((c) => c.id)
  );
  const [selectedDurationId, setSelectedDurationId] = useState<string>('day_30');
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [generatedSummary, setGeneratedSummary] = useState<string>('');
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const activeDuration =
    EXPIRY_OPTIONS.find((opt) => opt.id === selectedDurationId) || EXPIRY_OPTIONS[1];

  const toggleCategory = (id: CategoryId) => {
    setSelectedCatIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const selectAllCategories = () => {
    setSelectedCatIds(config.categories.map((c) => c.id));
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorText(null);
    try {
      const code = await generateOfflineActivationCode(
        mode === 'universal' ? '' : targetDeviceCode,
        selectedCatIds,
        activeDuration.days,
        config.masterSignSecret,
        {
          mode,
          expiryMinutes: activeDuration.minutes,
        }
      );
      setGeneratedCode(code);
      setGeneratedSummary(
        `${mode === 'universal' ? '免设备码直发' : `绑定设备 ${targetDeviceCode.trim().toUpperCase()}`} · ${formatDurationLabel(activeDuration.days, activeDuration.minutes)}`
      );
      onIssueRecord({
        id: `lic_${Date.now()}`,
        code,
        mode,
        deviceCode: mode === 'universal' ? '免设备码直发' : targetDeviceCode.trim().toUpperCase(),
        categoryIds: [...selectedCatIds],
        expiryDays: activeDuration.days,
        expiryMinutes: activeDuration.minutes,
        issuedAt: Date.now(),
      });
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '生成密钥失败');
    }
  };

  const handleCopy = (text: string, id: string) => {
    navigator.clipboard?.writeText(text);
    setCopiedId(id);
    window.setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-[22px] font-semibold tracking-tight text-slate-900">
          离线密钥发卡台
        </h2>
        <p className="text-[13.5px] text-slate-500 mt-1">
          默认支持「免设备码直发」：把软件 APK 和生成的 16 位密钥一起发给客户，客户直接输入即可解锁（含 10 分钟体验卡 / 月卡 / 年卡 / 永久）。也保留一机一码防转发模式。
        </p>
      </div>

      {/* Keygen Form Card */}
      <form
        onSubmit={handleGenerate}
        className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-5"
      >
        {/* Step 1: Issuing Mode */}
        <div>
          <span className="block text-[13px] font-semibold text-slate-900 mb-2">
            1. 选择发卡方式
          </span>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setMode('universal');
                setErrorText(null);
              }}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                mode === 'universal'
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-950">
                  <Sparkles className="w-4 h-4 text-blue-700" />
                  <span>免设备码直发（推荐）</span>
                </div>
                <span className="text-[11px] font-medium text-blue-700">最省心</span>
              </div>
              <p className="text-[11.5px] text-slate-500 mt-1 leading-relaxed">
                不用客户复制设备码！软件 + 密钥直接发给客户，输入即用，从激活那一刻开始计时。
              </p>
            </button>

            <button
              type="button"
              onClick={() => {
                setMode('device_bound');
                setErrorText(null);
              }}
              className={`p-3.5 rounded-xl border text-left transition-colors ${
                mode === 'device_bound'
                  ? 'border-blue-600 bg-blue-50/60'
                  : 'border-slate-200 hover:bg-slate-50'
              }`}
            >
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-[13.5px] font-semibold text-slate-950">
                  <ShieldCheck className="w-4 h-4 text-slate-700" />
                  <span>绑定设备码（一机一码）</span>
                </div>
                <span className="text-[11px] font-medium text-slate-500">防转发</span>
              </div>
              <p className="text-[11.5px] text-slate-500 mt-1 leading-relaxed">
                需客户提供手机上的本机设备码，生成的密钥仅限该手机激活，换机自动失效。
              </p>
            </button>
          </div>

          {mode === 'device_bound' && (
            <div className="mt-3.5 pt-3.5 border-t border-slate-100">
              <div className="flex items-center justify-between mb-1.5">
                <label className="text-[12.5px] font-semibold text-slate-800">
                  客户手机设备安全码
                </label>
                <button
                  type="button"
                  onClick={() => setTargetDeviceCode(simulatedDeviceCode)}
                  className="text-[12px] font-medium text-blue-700 hover:text-blue-800 flex items-center gap-1"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  <span>读取右侧手机设备码 ({simulatedDeviceCode})</span>
                </button>
              </div>
              <input
                type="text"
                value={targetDeviceCode}
                onChange={(e) => setTargetDeviceCode(e.target.value.toUpperCase())}
                placeholder="输入客户的 12 位设备安全码，如 DV8K-4M9P-7Q2X"
                className="w-full h-11 px-3.5 rounded-xl border border-slate-300 font-mono text-[14px] tracking-wider text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>
          )}
        </div>

        {/* Step 2: Select Categories to Unlock */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[13px] font-semibold text-slate-900">
              2. 选择本次授权解锁的板块（支持单开或全开）
            </span>
            <button
              type="button"
              onClick={selectAllCategories}
              className="text-[12px] font-medium text-slate-600 hover:text-slate-900"
            >
              全选 4 个板块
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            {config.categories.map((cat) => {
              const checked = selectedCatIds.includes(cat.id);
              return (
                <button
                  key={cat.id}
                  type="button"
                  onClick={() => toggleCategory(cat.id)}
                  className={`p-3 rounded-xl border text-left transition-colors flex items-center justify-between ${
                    checked
                      ? 'border-blue-600 bg-blue-50/60 text-slate-950'
                      : 'border-slate-200 hover:bg-slate-50 text-slate-700'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-semibold truncate">{cat.fullName}</div>
                    <div className="text-[11.5px] text-slate-500 mt-0.5">
                      底部栏位：{cat.dockLabel}
                    </div>
                  </div>
                  <div
                    className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 ${
                      checked
                        ? 'bg-blue-700 border-blue-700 text-white'
                        : 'border-slate-300 bg-white'
                    }`}
                  >
                    {checked && <Check className="w-3.5 h-3.5" />}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Step 3: Validity Duration (including 10-min trial!) */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[13px] font-semibold text-slate-900">
              3. 离线授权有效期
            </span>
            {activeDuration.minutes > 0 && (
              <span className="text-[11.5px] text-amber-700 font-medium">
                体验密钥到期后自动退出网页，同一体验码单机限用 1 次
              </span>
            )}
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
            {EXPIRY_OPTIONS.map((opt) => {
              const active = selectedDurationId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setSelectedDurationId(opt.id)}
                  className={`py-2 px-2.5 rounded-xl border text-center transition-colors ${
                    active
                      ? 'bg-slate-900 text-white border-slate-900'
                      : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="text-[12.5px] font-semibold leading-tight">{opt.label}</div>
                  <div
                    className={`text-[10.5px] mt-0.5 ${
                      active ? 'text-slate-300' : 'text-slate-400'
                    }`}
                  >
                    {opt.subLabel}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {errorText && (
          <div className="px-3.5 py-2.5 rounded-xl bg-red-50 text-red-700 text-[13px]">
            {errorText}
          </div>
        )}

        <button
          type="submit"
          className="w-full h-11 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-[14px] font-medium flex items-center justify-center gap-2 transition-colors"
        >
          <KeyRound className="w-4 h-4" />
          <span>
            {mode === 'universal'
              ? `一键生成免设备码密钥（${activeDuration.label}）`
              : `离线签名生成一机一码密钥（${activeDuration.label}）`}
          </span>
        </button>

        {/* Newly Generated Output Box */}
        {generatedCode && (
          <div className="rounded-xl bg-slate-950 text-white p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-[12px] text-slate-400">
              <span>已生成 16 位授权密钥（HMAC-SHA256 离线签名）</span>
              <span className="font-mono tabular-nums text-emerald-400">{generatedSummary}</span>
            </div>
            <div className="font-mono tabular-nums text-[22px] font-semibold tracking-[0.14em] text-white">
              {generatedCode}
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => handleCopy(generatedCode, 'latest')}
                className="h-9 px-3.5 rounded-lg bg-white text-slate-950 hover:bg-slate-100 text-[12.5px] font-medium flex items-center gap-1.5"
              >
                {copiedId === 'latest' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-600" />
                    <span>已复制</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>复制密钥发给客户</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => onSendCodeToSimulator(generatedCode)}
                className="h-9 px-3.5 rounded-lg bg-blue-600 hover:bg-blue-500 text-white text-[12.5px] font-medium flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>一键填入右侧手机测试激活</span>
              </button>
            </div>
          </div>
        )}
      </form>

      {/* Issued License History Table */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
          <h3 className="text-[14px] font-semibold text-slate-900">本地发卡记录</h3>
          <span className="text-[12px] text-slate-500 tabular-nums">
            共 {config.licenseHistory.length} 条记录（仅保存在本机浏览器）
          </span>
        </div>

        {config.licenseHistory.length === 0 ? (
          <div className="px-6 py-10 text-center text-[13px] text-slate-500">
            暂未签发密钥。点击上方按钮即可直接生成 10 分钟体验卡 / 月卡 / 年卡 / 永久密钥。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[11.5px] font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-4">授权密钥</th>
                  <th className="py-2.5 px-3">模式 / 设备</th>
                  <th className="py-2.5 px-3">开通板块</th>
                  <th className="py-2.5 px-3">有效期</th>
                  <th className="py-2.5 px-4 text-right">操作</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-[12.5px]">
                {config.licenseHistory.map((rec) => {
                  const catNames = rec.categoryIds
                    .map((cid) => config.categories.find((c) => c.id === cid)?.dockLabel || cid)
                    .join(' / ');
                  const isUniversal = rec.mode === 'universal' || rec.deviceCode === '免设备码直发';
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {rec.code}
                      </td>
                      <td className="py-2.5 px-3 whitespace-nowrap">
                        {isUniversal ? (
                          <span className="text-[12px] font-medium text-blue-700">免设备码直发</span>
                        ) : (
                          <span className="font-mono tabular-nums text-slate-600">
                            {rec.deviceCode}
                          </span>
                        )}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{catNames}</td>
                      <td className="py-2.5 px-3 text-slate-600 tabular-nums whitespace-nowrap">
                        {formatDurationLabel(rec.expiryDays, rec.expiryMinutes || 0)}
                      </td>
                      <td className="py-2.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => onSendCodeToSimulator(rec.code)}
                            className="px-2 py-1 rounded text-[11.5px] font-medium text-blue-700 hover:bg-blue-50"
                          >
                            填入测试
                          </button>
                          <button
                            type="button"
                            onClick={() => handleCopy(rec.code, rec.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-slate-700"
                            title="复制"
                          >
                            {copiedId === rec.id ? (
                              <Check className="w-3.5 h-3.5 text-emerald-600" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteRecord(rec.id)}
                            className="p-1.5 rounded text-slate-400 hover:text-red-600"
                            title="删除"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
