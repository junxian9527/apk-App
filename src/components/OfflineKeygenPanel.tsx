import React, { useState } from 'react';
import { Check, Copy, KeyRound, Send, Smartphone, Trash2 } from 'lucide-react';
import { CategoryId, LicenseIssueRecord, WorkspaceConfig } from '../types/app';
import { generateOfflineActivationCode } from '../utils/cryptoEngine';

interface OfflineKeygenPanelProps {
  config: WorkspaceConfig;
  simulatedDeviceCode: string;
  onIssueRecord: (record: LicenseIssueRecord) => void;
  onDeleteRecord: (id: string) => void;
  onSendCodeToSimulator: (code: string) => void;
}

const EXPIRY_OPTIONS = [
  { label: '永久有效', days: 0 },
  { label: '30 天体验', days: 30 },
  { label: '90 天季度', days: 90 },
  { label: '365 天年度', days: 365 },
];

export const OfflineKeygenPanel: React.FC<OfflineKeygenPanelProps> = ({
  config,
  simulatedDeviceCode,
  onIssueRecord,
  onDeleteRecord,
  onSendCodeToSimulator,
}) => {
  const [targetDeviceCode, setTargetDeviceCode] = useState(simulatedDeviceCode);
  const [selectedCatIds, setSelectedCatIds] = useState<CategoryId[]>(['cat_1']);
  const [expiryDays, setExpiryDays] = useState<number>(0);
  const [generatedCode, setGeneratedCode] = useState<string | null>(null);
  const [errorText, setErrorText] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
        targetDeviceCode,
        selectedCatIds,
        expiryDays,
        config.masterSignSecret
      );
      setGeneratedCode(code);
      onIssueRecord({
        id: `lic_${Date.now()}`,
        code,
        deviceCode: targetDeviceCode.trim().toUpperCase(),
        categoryIds: [...selectedCatIds],
        expiryDays,
        issuedAt: Date.now(),
      });
    } catch (err) {
      setErrorText(err instanceof Error ? err.message : '生成激活码失败');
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
          离线一机一码发卡器
        </h2>
        <p className="text-[13.5px] text-slate-500 mt-1">
          客户发送手机端「设备安全码」后，在此勾选开通的板块并离线签发 16 位激活码。无需联网与服务器，换一台手机激活码立即失效。
        </p>
      </div>

      {/* Keygen Form Card */}
      <form
        onSubmit={handleGenerate}
        className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-5"
      >
        {/* Step 1: Client Device Security Code */}
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label className="text-[13px] font-semibold text-slate-900">
              1. 客户设备安全码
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

        {/* Step 2: Select Categories to Unlock */}
        <div>
          <div className="flex items-center justify-between mb-2">
            <span className="text-[13px] font-semibold text-slate-900">
              2. 选择本次授权解锁的板块（支持单开或组合开通）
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

        {/* Step 3: Validity Duration */}
        <div>
          <span className="block text-[13px] font-semibold text-slate-900 mb-2">
            3. 离线授权有效期
          </span>
          <div className="grid grid-cols-4 gap-2">
            {EXPIRY_OPTIONS.map((opt) => (
              <button
                key={opt.days}
                type="button"
                onClick={() => setExpiryDays(opt.days)}
                className={`h-9 rounded-lg text-[12.5px] font-medium border transition-colors ${
                  expiryDays === opt.days
                    ? 'bg-slate-900 text-white border-slate-900'
                    : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
                }`}
              >
                {opt.label}
              </button>
            ))}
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
          <span>离线签名生成一机一码激活码</span>
        </button>

        {/* Newly Generated Output Box */}
        {generatedCode && (
          <div className="rounded-xl bg-slate-950 text-white p-4 space-y-3">
            <div className="flex items-center justify-between text-[12px] text-slate-400">
              <span>已生成专属激活码（HMAC-SHA256 离线签名）</span>
              <span className="font-mono tabular-nums">绑定设备：{targetDeviceCode}</span>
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
                    <span>复制发给客户</span>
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
            暂未签发激活码。点击上方「离线签名生成一机一码激活码」即可立刻测试右侧手机解锁。
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-100 text-[11.5px] font-medium text-slate-500 bg-slate-50/70">
                  <th className="py-2.5 px-4">激活码</th>
                  <th className="py-2.5 px-3">绑定设备码</th>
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
                  return (
                    <tr key={rec.id} className="hover:bg-slate-50/70">
                      <td className="py-2.5 px-4 font-mono tabular-nums font-medium text-slate-900 whitespace-nowrap">
                        {rec.code}
                      </td>
                      <td className="py-2.5 px-3 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                        {rec.deviceCode}
                      </td>
                      <td className="py-2.5 px-3 text-slate-700 whitespace-nowrap">{catNames}</td>
                      <td className="py-2.5 px-3 text-slate-500 tabular-nums whitespace-nowrap">
                        {rec.expiryDays === 0 ? '永久' : `${rec.expiryDays} 天`}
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
