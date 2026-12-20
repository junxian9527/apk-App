import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Check,
  Code2,
  Copy,
  Download,
  FileArchive,
  FileJson,
  Lock,
  ShieldCheck,
  Terminal,
  Upload,
} from 'lucide-react';
import { SecurityPolicy, WorkspaceConfig } from '../types/app';
import {
  EncryptedConfigEnvelope,
  encryptWorkspaceConfig,
} from '../utils/cryptoEngine';
import { generateAndroidSourceFiles } from '../utils/androidCodeGenerator';
import {
  buildAndroidStudioProjectZip,
  ExportProgressInfo,
} from '../utils/androidProjectExporter';

interface PackagingExportPanelProps {
  config: WorkspaceConfig;
  onUpdateConfig: (updater: (prev: WorkspaceConfig) => WorkspaceConfig) => void;
  onImportWorkspaceJson: (imported: WorkspaceConfig) => void;
}

const SECURITY_TOGGLES: {
  key: keyof SecurityPolicy;
  title: string;
  desc: string;
}[] = [
  {
    key: 'hideUrlBar',
    title: '彻底隐藏真实网址栏与域名',
    desc: 'WebView 全屏原生封装，仅显示自定义标题，不在界面与日志输出任何 URL',
  },
  {
    key: 'blockCopyPaste',
    title: '禁止复制、粘贴与长按菜单',
    desc: '同时拦截安卓长按事件并向网页注入防选择 CSS 与防复制 JS 脚本',
  },
  {
    key: 'blockScreenshotFlagSecure',
    title: '开启系统防截屏与防录屏 (FLAG_SECURE)',
    desc: '阻止客户通过系统截屏或录屏外泄内部学习网页内容',
  },
  {
    key: 'blockExternalBrowser',
    title: '锁死站内跳转，禁止唤起系统浏览器',
    desc: '重写 shouldOverrideUrlLoading，防止外链跳转暴露真实地址',
  },
  {
    key: 'inAppProxyOnly',
    title: '方式二：仅应用内代理 (ProxyController)',
    desc: '内置代理监听本地端口，仅接管本 App 内 WebView，不触发系统 VPN 权限',
  },
  {
    key: 'antiDebugAndRoot',
    title: '基础防抓包代理与 Root 环境检测',
    desc: '启动时检查系统 HTTP 抓包代理及常见逆向框架，提高网址防泄露门槛',
  },
];

function triggerDownload(filename: string, content: string, mime = 'application/json') {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const PackagingExportPanel: React.FC<PackagingExportPanelProps> = ({
  config,
  onUpdateConfig,
  onImportWorkspaceJson,
}) => {
  const [encryptedPreview, setEncryptedPreview] = useState<EncryptedConfigEnvelope | null>(null);
  const [activeCodeIndex, setActiveCodeIndex] = useState(0);
  const [copiedCode, setCopiedCode] = useState(false);
  const [importNotice, setImportNotice] = useState<string | null>(null);

  // Full Android Studio ZIP export state
  const [exportingZip, setExportingZip] = useState(false);
  const [exportProgress, setExportProgress] = useState<ExportProgressInfo | null>(null);
  const [exportSuccessText, setExportSuccessText] = useState<string | null>(null);

  const importFileRef = useRef<HTMLInputElement>(null);

  const androidFiles = useMemo(() => generateAndroidSourceFiles(config), [config]);

  useEffect(() => {
    let active = true;
    encryptWorkspaceConfig(config).then((env) => {
      if (active) setEncryptedPreview(env);
    });
    return () => {
      active = false;
    };
  }, [config]);

  const handleToggleSecurity = (key: keyof SecurityPolicy) => {
    onUpdateConfig((prev) => ({
      ...prev,
      security: {
        ...prev.security,
        [key]: !prev.security[key],
      },
    }));
  };

  const handleExportFullAndroidZip = async () => {
    if (exportingZip) return;
    setExportingZip(true);
    setExportSuccessText(null);
    try {
      const result = await buildAndroidStudioProjectZip(config, (progress) => {
        setExportProgress(progress);
      });
      const url = URL.createObjectURL(result.blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = result.filename;
      a.click();
      URL.revokeObjectURL(url);
      setExportSuccessText(
        `已导出完整工程包 ${result.filename}（含 ${config.sites.length} 个加密网站与 ${result.mediaCount} 张本地图片素材），解压后用 Android Studio 打开即可直接打包 APK。`
      );
    } catch (err) {
      setExportSuccessText(
        `导出失败：${err instanceof Error ? err.message : '请检查图片素材后重试'}`
      );
    } finally {
      setExportingZip(false);
    }
  };

  const handleDownloadEncryptedConfig = async () => {
    const env = encryptedPreview || (await encryptWorkspaceConfig(config));
    triggerDownload('config.dat', JSON.stringify(env, null, 2), 'application/octet-stream');
  };

  const handleExportProjectBackup = () => {
    triggerDownload(
      `${config.packageId}-local-workspace.json`,
      JSON.stringify(config, null, 2),
      'application/json'
    );
  };

  const handleImportProjectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as WorkspaceConfig;
        if (!Array.isArray(parsed.categories) || !Array.isArray(parsed.sites)) {
          throw new Error('JSON 结构缺少 categories 或 sites 字段');
        }
        onImportWorkspaceJson(parsed);
        setImportNotice('已成功导入本地工程配置，所有网站、图片与联系方式已恢复');
      } catch {
        setImportNotice('导入失败：请选择本工具导出的本地工程备份 JSON 文件');
      }
      window.setTimeout(() => setImportNotice(null), 3200);
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCopyKotlin = () => {
    const current = androidFiles[activeCodeIndex];
    if (!current) return;
    navigator.clipboard?.writeText(current.code);
    setCopiedCode(true);
    window.setTimeout(() => setCopiedCode(false), 1600);
  };

  const handleDownloadKotlin = () => {
    const current = androidFiles[activeCodeIndex];
    if (!current) return;
    triggerDownload(current.filename, current.code, 'text/plain;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-[22px] font-semibold tracking-tight text-slate-900">
          一键导出 Android Studio 完整工程包
        </h2>
        <p className="text-[13.5px] text-slate-500 mt-1">
          改完网站、封面、教程长图和客服二维码后，直接点击下方一键导出完整 <code className="text-slate-800">.zip</code> 资源工程包；解压后用 Android Studio 打开，点 Build 即可直接生成成品 APK。
        </p>
      </div>

      {/* Primary Hero Card: One-Click Full Android Studio Project ZIP Exporter */}
      <div className="bg-slate-950 text-white rounded-2xl p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <div className="text-[12px] text-blue-300 font-medium">
              开箱即用 · 免手动拼代码 · 已内置加密网址与全部本地图片
            </div>
            <h3 className="text-[19px] font-semibold tracking-tight text-white">
              打包「{config.appName}」完整安卓工程压缩包 (.zip)
            </h3>
            <p className="text-[13px] text-slate-300 leading-relaxed">
              自动打包：Gradle 构建脚本、5 栏完整 Jetpack Compose 界面、点封面弹激活码逻辑、左上返回/右上逐层退出防广告 WebView、AES-256 加密 <code className="text-white">config.dat</code>、全部封面图/教程图/客服二维码，以及《小白打包教程.txt》。
            </p>
          </div>
        </div>

        {/* Summary stats row (clean unboxed tabular text) */}
        <div className="grid grid-cols-3 gap-4 pt-3 border-t border-white/10 text-[12.5px]">
          <div>
            <div className="text-slate-400">内置加密网站</div>
            <div className="text-[16px] font-semibold font-mono tabular-nums text-white mt-0.5">
              {config.categories.length} 板块 · {config.sites.length} 站
            </div>
          </div>
          <div>
            <div className="text-slate-400">Android 包名</div>
            <div className="text-[13.5px] font-mono text-white mt-1 truncate">
              {config.packageId}
            </div>
          </div>
          <div>
            <div className="text-slate-400">离线加密与验签</div>
            <div className="text-[13.5px] font-mono text-emerald-400 mt-1">
              AES-256 + HMAC
            </div>
          </div>
        </div>

        {/* Progress Bar during zip generation */}
        {exportingZip && exportProgress && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[12px] text-slate-300">
              <span>{exportProgress.stage}</span>
              <span className="font-mono tabular-nums">{exportProgress.percent}%</span>
            </div>
            <div className="h-1.5 w-full rounded-full bg-white/15 overflow-hidden">
              <div
                className="h-full bg-blue-500 transition-all duration-200"
                style={{ width: `${exportProgress.percent}%` }}
              />
            </div>
          </div>
        )}

        {exportSuccessText && (
          <div className="rounded-xl bg-white/10 border border-white/15 px-4 py-3 text-[12.5px] text-emerald-200 leading-relaxed">
            {exportSuccessText}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            disabled={exportingZip}
            onClick={handleExportFullAndroidZip}
            className="h-11 px-5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white text-[14px] font-semibold flex items-center gap-2 transition-colors"
          >
            <FileArchive className="w-4 h-4" />
            <span>
              {exportingZip
                ? '正在打包生成工程压缩包...'
                : '一键导出 Android Studio 完整工程包 (.zip)'}
            </span>
          </button>

          <button
            type="button"
            onClick={handleExportProjectBackup}
            className="h-11 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[13px] font-medium flex items-center gap-2 transition-colors"
          >
            <FileJson className="w-4 h-4" />
            <span>备份本系统存档 (.json)</span>
          </button>

          <input
            ref={importFileRef}
            type="file"
            accept="application/json"
            onChange={handleImportProjectFile}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => importFileRef.current?.click()}
            className="h-11 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-white text-[13px] font-medium flex items-center gap-2 transition-colors"
          >
            <Upload className="w-4 h-4" />
            <span>导入历史存档</span>
          </button>
        </div>

        {importNotice && (
          <div className="text-[12.5px] text-blue-200 bg-blue-950/60 px-3.5 py-2 rounded-lg">
            {importNotice}
          </div>
        )}
      </div>

      {/* Beginner 3-Step Local Deployment & APK Packaging Guide */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div className="flex items-center gap-2 text-[14.5px] font-semibold text-slate-900">
          <Terminal className="w-4 h-4 text-blue-700" />
          <span>小白本地部署本系统 & 一键出 APK 流程</span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-[12.5px]">
          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900">01. 本地运行本管理系统</div>
            <p className="text-slate-600 leading-relaxed">
              下载本网页源码到电脑，安装免费软件 <strong>Node.js (LTS)</strong>，在源码目录打开终端运行：
            </p>
            <code className="block bg-slate-900 text-slate-100 rounded-lg px-2.5 py-1.5 font-mono text-[11px]">
              npm install && npm run dev
            </code>
            <p className="text-slate-500">
              浏览器打开本地地址即可永久离线改网站、换图和给客户发激活码。
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900">02. 一键导出并解压</div>
            <p className="text-slate-600 leading-relaxed">
              每次改完内容后，点上方蓝色按钮下载完整 <code className="text-slate-800">.zip</code>，解压到<strong>纯英文路径</strong>（例如 <code className="text-slate-800">D:\AppBuild\vault</code>）。
            </p>
            <p className="text-slate-500">
              如要让 App 内置 sing-box 代理内核，把下载好的 <code className="text-slate-800">libbox.aar</code> 放进解压后的 <code className="text-slate-800">app/libs/</code> 即可。
            </p>
          </div>

          <div className="rounded-xl bg-slate-50 border border-slate-200/70 p-3.5 space-y-1.5">
            <div className="font-semibold text-slate-900">03. Android Studio 出包</div>
            <p className="text-slate-600 leading-relaxed">
              用 <strong>Android Studio</strong> 点 <strong>Open</strong> 打开解压文件夹，等右下角同步完成，然后点顶部菜单：
            </p>
            <div className="font-mono text-[11px] bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-800">
              Build → Generate Signed APK
            </div>
            <p className="text-slate-500">
              选 release 即可生成发给客户的成品 <code className="text-slate-800">app-release.apk</code>。
            </p>
          </div>
        </div>
      </div>

      {/* App Identity & Keys */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-4">
        <div className="text-[14px] font-semibold text-slate-900">
          应用标识与离线密钥（打包前设定好，后续给旧 APK 发卡请保持密钥不变）
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label className="block text-[12px] font-medium text-slate-600 mb-1">
              安卓应用名称
            </label>
            <input
              type="text"
              value={config.appName}
              onChange={(e) =>
                onUpdateConfig((prev) => ({ ...prev, appName: e.target.value }))
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-300 text-[13.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-slate-600 mb-1">
              Android 包名 (applicationId)
            </label>
            <input
              type="text"
              value={config.packageId}
              onChange={(e) =>
                onUpdateConfig((prev) => ({ ...prev, packageId: e.target.value }))
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-[13px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-slate-600 mb-1">
              离线发卡签名主密钥 (HMAC-SHA256)
            </label>
            <input
              type="text"
              value={config.masterSignSecret}
              onChange={(e) =>
                onUpdateConfig((prev) => ({ ...prev, masterSignSecret: e.target.value }))
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-[12.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
          <div>
            <label className="block text-[12px] font-medium text-slate-600 mb-1">
              网址清单加密口令 (AES-256-GCM)
            </label>
            <input
              type="text"
              value={config.aesPassphrase}
              onChange={(e) =>
                onUpdateConfig((prev) => ({ ...prev, aesPassphrase: e.target.value }))
              }
              className="w-full h-10 px-3 rounded-xl border border-slate-300 font-mono text-[12.5px] text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>
      </div>

      {/* Security Policy Matrix */}
      <div className="bg-white rounded-2xl border border-slate-200/80 divide-y divide-slate-100">
        <div className="px-5 py-3.5 flex items-center gap-2 text-[14px] font-semibold text-slate-900">
          <ShieldCheck className="w-4 h-4 text-blue-700" />
          <span>防网址泄露与交互安全策略</span>
        </div>
        {SECURITY_TOGGLES.map((item) => {
          const enabled = config.security[item.key];
          return (
            <div
              key={item.key}
              className="px-5 py-3.5 flex items-center justify-between gap-4"
            >
              <div>
                <div className="text-[13.5px] font-medium text-slate-900">{item.title}</div>
                <div className="text-[12px] text-slate-500 mt-0.5">{item.desc}</div>
              </div>
              <button
                type="button"
                onClick={() => handleToggleSecurity(item.key)}
                className={`w-11 h-6 rounded-full p-0.5 transition-colors flex items-center shrink-0 ${
                  enabled ? 'bg-blue-700 justify-end' : 'bg-slate-300 justify-start'
                }`}
                aria-label={item.title}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-sm block" />
              </button>
            </div>
          );
        })}
      </div>

      {/* Single config.dat quick download & ciphertext inspection */}
      <div className="bg-white rounded-2xl border border-slate-200/80 p-5 space-y-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Lock className="w-4 h-4 text-slate-800" />
            <span className="text-[14px] font-semibold text-slate-900">
              AES-256-GCM 密文预览（零明文网址）
            </span>
          </div>
          <button
            type="button"
            onClick={handleDownloadEncryptedConfig}
            className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-slate-700 text-[12px] font-medium flex items-center gap-1.5"
          >
            <Download className="w-3.5 h-3.5" />
            <span>仅单独下载 config.dat</span>
          </button>
        </div>

        <pre className="p-3.5 rounded-xl bg-slate-950 text-slate-300 font-mono text-[11.5px] leading-relaxed overflow-x-auto max-h-32 slim-scroll">
          {encryptedPreview
            ? JSON.stringify(
                {
                  ...encryptedPreview,
                  ciphertextB64: `${encryptedPreview.ciphertextB64.slice(0, 128)}...（共 ${encryptedPreview.ciphertextB64.length} 字符密文）`,
                },
                null,
                2
              )
            : '正在加密...'}
        </pre>
      </div>

      {/* Inspect Core Kotlin Source Files */}
      <div className="bg-white rounded-2xl border border-slate-200/80 overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Code2 className="w-4 h-4 text-slate-800" />
            <span className="text-[14px] font-semibold text-slate-900">
              核心 Kotlin 源码预览（已全部自动打包进上方 .zip 工程包）
            </span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleCopyKotlin}
              className="h-8 px-3 rounded-lg border border-slate-200 hover:bg-slate-50 text-[12px] font-medium text-slate-700 flex items-center gap-1.5"
            >
              {copiedCode ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  <span>已复制</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>复制代码</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={handleDownloadKotlin}
              className="h-8 px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-medium flex items-center gap-1.5"
            >
              <Download className="w-3.5 h-3.5" />
              <span>下载此 .kt</span>
            </button>
          </div>
        </div>

        <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-100 flex items-center gap-1.5 overflow-x-auto">
          {androidFiles.map((file, idx) => (
            <button
              key={file.filename}
              type="button"
              onClick={() => setActiveCodeIndex(idx)}
              className={`px-3 py-1.5 rounded-lg text-[12px] font-mono whitespace-nowrap shrink-0 transition-colors ${
                activeCodeIndex === idx
                  ? 'bg-slate-900 text-white'
                  : 'text-slate-600 hover:bg-slate-200/70'
              }`}
            >
              {file.filename}
            </button>
          ))}
        </div>

        {androidFiles[activeCodeIndex] && (
          <div>
            <div className="px-5 py-2.5 bg-white border-b border-slate-100 text-[12px] text-slate-500 flex flex-wrap items-center justify-between gap-2">
              <span>{androidFiles[activeCodeIndex].summary}</span>
              <span className="font-mono text-[11px] text-slate-400">
                {androidFiles[activeCodeIndex].path}
              </span>
            </div>
            <pre className="p-4 bg-[#0B1120] text-slate-200 font-mono text-[12px] leading-relaxed overflow-x-auto max-h-[340px] slim-scroll">
              {androidFiles[activeCodeIndex].code}
            </pre>
          </div>
        )}
      </div>
    </div>
  );
};
