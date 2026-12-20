import JSZip from 'jszip';
import { WorkspaceConfig } from '../types/app';
import { encryptPayloadObject } from './cryptoEngine';

function escapeKotlinString(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\$/g, '\\$')
    .replace(/\n/g, '\\n');
}

function escapeXmlString(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, "\\'");
}

function normalizeKeystorePath(raw: string): string {
  return raw.trim().replace(/^["']+|["']+$/g, '').replace(/\\/g, '/');
}

function escapePropertiesValue(raw: string): string {
  return raw.replace(/\\/g, '\\\\').replace(/\r?\n/g, '');
}

function sanitizePackageId(raw: string): string {
  const cleaned = raw
    .toLowerCase()
    .replace(/[^a-z0-9_.]/g, '')
    .split('.')
    .filter(Boolean)
    .map((seg) => (/^[0-9]/.test(seg) ? `p${seg}` : seg))
    .join('.');
  return cleaned.includes('.') ? cleaned : 'com.xinglian.vaultbrowser';
}

interface ResolvedAsset {
  ext: string;
  bytes: Uint8Array;
}

async function resolveImageToBytes(src: string): Promise<ResolvedAsset | null> {
  try {
    if (src.startsWith('data:image/')) {
      const match = src.match(/^data:image\/([a-zA-Z0-9+.-]+);base64,(.+)$/);
      if (!match) return null;
      const rawExt = match[1].toLowerCase();
      const ext =
        rawExt === 'jpeg' ? 'jpg' : rawExt === 'png' ? 'png' : rawExt === 'webp' ? 'webp' : 'jpg';
      const binary = atob(match[2]);
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) {
        bytes[i] = binary.charCodeAt(i);
      }
      return { ext, bytes };
    }
    const resp = await fetch(src);
    if (!resp.ok) return null;
    const contentType = resp.headers.get('content-type') || '';
    const ext = contentType.includes('png')
      ? 'png'
      : contentType.includes('webp')
      ? 'webp'
      : 'jpg';
    const buf = await resp.arrayBuffer();
    return { ext, bytes: new Uint8Array(buf) };
  } catch {
    return null;
  }
}

export interface ExportProgressInfo {
  stage: string;
  percent: number;
}

/**
 * Packages a COMPLETE, directly openable Android Studio project (.zip) containing:
 * - Real Xray-core (libv2ray.aar) Method 2 in-app-only proxy engine + XrayConfigBuilder (vless/vmess/trojan/ss)
 * - Real proxy connectivity probe (NEVER fakes "Connected", measures true ms latency)
 * - Windows 1-click script to download official libv2ray.aar into app/libs/
 * - Full WebView image/file upload (onShowFileChooser) + image/file download (https/blob/data -> MediaStore Gallery/Downloads)
 * - Multi-layer SecureWebViewActivity (top-left Back, top-right Close Layer Exit, anti-copy, FLAG_SECURE)
 * - Complete 5-tab Compose MainActivity + Offline HMAC-SHA256 License Verifier + AES-256-GCM config.dat
 */
export async function buildAndroidStudioProjectZip(
  config: WorkspaceConfig,
  onProgress?: (info: ExportProgressInfo) => void
): Promise<{ blob: Blob; filename: string; mediaCount: number }> {
  const zip = new JSZip();
  const pkg = sanitizePackageId(config.packageId);
  const pkgPath = pkg.replace(/\./g, '/');
  const appLabel = config.appName.trim() || '星链智盒';
  const rootFolderName = `${pkg.split('.').pop() || 'vault'}-android-studio`;
  const root = zip.folder(rootFolderName)!;

  onProgress?.({ stage: '正在收集封面、教程长图与客服二维码素材...', percent: 15 });

  const mediaCache = new Map<string, string>();
  let mediaSeq = 0;

  async function packImage(src?: string): Promise<string | null> {
    if (!src) return null;
    const cached = mediaCache.get(src);
    if (cached) return cached;
    const resolved = await resolveImageToBytes(src);
    if (!resolved) return null;
    mediaSeq += 1;
    const assetRelPath = `media/m_${String(mediaSeq).padStart(3, '0')}.${resolved.ext}`;
    root.file(`app/src/main/assets/${assetRelPath}`, resolved.bytes);
    mediaCache.set(src, assetRelPath);
    return assetRelPath;
  }

  const packedSites = [];
  for (const site of config.sites) {
    const coverAsset = await packImage(site.coverImage);
    const tutorialAsset = await packImage(site.tutorialImage);
    packedSites.push({
      id: site.id,
      categoryId: site.categoryId,
      title: site.title,
      subtitle: site.subtitle,
      targetUrl: site.hiddenUrl,
      coverAsset,
      coverPreset: site.coverPreset,
      tutorialAsset,
      tutorialCaption: site.tutorialCaption,
      order: site.order,
    });
  }

  const packedQrAsset = await packImage(config.contact.qrImage);

  onProgress?.({ stage: '正在使用 AES-256-GCM 加密网站清单与隐私数据...', percent: 45 });

  const apkPayload = {
    appName: appLabel,
    packageId: pkg,
    security: config.security,
    contact: {
      enabled: config.contact.enabled,
      sectionTitle: config.contact.sectionTitle,
      contactLabel: config.contact.contactLabel,
      contactValue: config.contact.contactValue,
      note: config.contact.note,
      qrAsset: packedQrAsset,
    },
    categories: config.categories,
    sites: packedSites,
  };

  const encryptedEnvelope = await encryptPayloadObject(apkPayload, config.aesPassphrase, {
    siteCount: packedSites.length,
    categoryCount: config.categories.length,
  });

  root.file('app/src/main/assets/config.dat', JSON.stringify(encryptedEnvelope, null, 2));

  onProgress?.({ stage: '正在生成真实代理引擎、上传下载容器与 Gradle 工程...', percent: 72 });

  // ======================== 1. GRADLE & WRAPPER ========================
  root.file(
    'settings.gradle.kts',
    `pluginManagement {
    repositories {
        google()
        mavenCentral()
        gradlePluginPortal()
    }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories {
        google()
        mavenCentral()
    }
}
rootProject.name = "${escapeKotlinString(rootFolderName)}"
include(":app")
`
  );

  root.file(
    'build.gradle.kts',
    `plugins {
    id("com.android.application") version "8.7.2" apply false
    id("org.jetbrains.kotlin.android") version "2.0.21" apply false
    id("org.jetbrains.kotlin.plugin.compose") version "2.0.21" apply false
}
`
  );

  root.file(
    'gradle.properties',
    `org.gradle.jvmargs=-Xmx2048m -Dfile.encoding=UTF-8
android.useAndroidX=true
kotlin.code.style=official
android.nonTransitiveRClass=true
`
  );

  root.file(
    'gradle/wrapper/gradle-wrapper.properties',
    `distributionBase=GRADLE_USER_HOME
distributionPath=wrapper/dists
distributionUrl=https\\://services.gradle.org/distributions/gradle-8.9-bin.zip
zipStoreBase=GRADLE_USER_HOME
zipStorePath=wrapper/dists
`
  );

  // Signing config values (defaults ensure backward compatibility)
  const signingCfg = config.signing || {
    autoSignEnabled: true,
    keystorePath: 'D:/AndroidKey/xinglian-release.jks',
    storePassword: 'XingLian2026!',
    keyAlias: 'xinglian_release',
    keyPassword: 'XingLian2026!',
  };
  const normalizedKsPath =
    normalizeKeystorePath(signingCfg.keystorePath) || 'D:/AndroidKey/xinglian-release.jks';
  const ksAlias = signingCfg.keyAlias.trim() || 'xinglian_release';
  const ksStorePwd = signingCfg.storePassword || 'XingLian2026!';
  const ksKeyPwd = signingCfg.keyPassword || ksStorePwd;

  // .gitignore prevents accidental commit of keystore files or passwords
  root.file(
    '.gitignore',
    `# 本地密钥与本机路径配置（严禁提交到公开代码仓库）
keystore.properties
local.properties
*.jks
*.keystore
*.apk

# Gradle & IDE 缓存
.gradle/
.idea/
build/
app/build/
`
  );

  // Separate keystore.properties file (never hardcode passwords inside app/build.gradle.kts!)
  if (signingCfg.autoSignEnabled) {
    root.file(
      'keystore.properties',
      `# 自动签名配置文件（已被 .gitignore 忽略，不会写入 Git 仓库）
# 修改后重新 Sync Gradle 即可生效；路径请使用正斜杠 /，例如 D:/AndroidKey/xinglian-release.jks
storeFile=${escapePropertiesValue(normalizedKsPath)}
storePassword=${escapePropertiesValue(ksStorePwd)}
keyAlias=${escapePropertiesValue(ksAlias)}
keyPassword=${escapePropertiesValue(ksKeyPwd)}
`
    );
  }

  root.file(
    'app/build.gradle.kts',
    `import java.io.File
import java.io.FileInputStream
import java.util.Properties

plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
}

// =========================================================================
// 自动读取 keystore.properties 或 local.properties（不把密钥密码硬编码进脚本）
// 自动处理正反斜杠、误加引号、以及 Windows 隐藏后缀 (.jks.jks) 等常见坑
// =========================================================================
val signingProps = Properties().apply {
    listOf(rootProject.file("local.properties"), rootProject.file("keystore.properties")).forEach { propFile ->
        if (propFile.exists()) {
            FileInputStream(propFile).use { load(it) }
        }
    }
}

fun readSignProp(vararg keys: String): String {
    for (k in keys) {
        val v = signingProps.getProperty(k)?.trim()
        if (!v.isNullOrEmpty()) return v
    }
    return ""
}

val rawStorePath = readSignProp("storeFile", "store.file")
    .trim('"')
    .trim('\\'')
    .replace("\\\\", "/")
val propStorePassword = readSignProp("storePassword", "store.password")
val propKeyAlias = readSignProp("keyAlias", "key.alias")
val propKeyPassword = readSignProp("keyPassword", "key.password").ifEmpty { propStorePassword }

val resolvedKeystoreFile: File? = if (rawStorePath.isNotEmpty()) {
    val primary = if (File(rawStorePath).isAbsolute) File(rawStorePath) else rootProject.file(rawStorePath)
    when {
        primary.exists() -> primary
        File("\${primary.absolutePath}.jks").exists() -> File("\${primary.absolutePath}.jks")
        else -> primary
    }
} else {
    null
}

val hasValidReleaseSigning =
    resolvedKeystoreFile != null &&
        resolvedKeystoreFile.exists() &&
        propStorePassword.isNotEmpty() &&
        propKeyAlias.isNotEmpty() &&
        propKeyPassword.isNotEmpty()

if (hasValidReleaseSigning) {
    println(">>> [自动签名已就绪] 密钥文件: \${resolvedKeystoreFile!!.absolutePath} (Alias: \$propKeyAlias)")
} else {
    println(">>> [签名提示] 未检测到有效 .jks 密钥文件 (\${resolvedKeystoreFile?.absolutePath ?: "未配置"})。请双击运行「2-双击生成固定签名密钥(只需运行一次).bat」，或在 Android Studio 使用 Generate Signed APK 向导签名。")
}

android {
    namespace = "${pkg}"
    compileSdk = 35

    defaultConfig {
        applicationId = "${pkg}"
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = "1.0.0"
    }

    signingConfigs {
        if (hasValidReleaseSigning) {
            create("release") {
                // 注意：Kotlin DSL 正确写法是 storeFile = File 对象，不要写 file(path = "...")
                storeFile = resolvedKeystoreFile
                storePassword = propStorePassword
                keyAlias = propKeyAlias
                keyPassword = propKeyPassword
                enableV1Signing = true
                enableV2Signing = true
            }
        }
    }

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
            // 关键：把 release 签名配置显式绑定到 release 变体，彻底告别 app-release-unsigned.apk！
            if (hasValidReleaseSigning) {
                signingConfig = signingConfigs.getByName("release")
            }
        }
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    kotlinOptions {
        jvmTarget = "17"
    }

    buildFeatures {
        compose = true
    }

    packaging {
        jniLibs {
            useLegacyPackaging = true
        }
    }
}

dependencies {
    // 自动加载 app/libs/ 下的 Xray 代理内核 libv2ray.aar
    implementation(fileTree(mapOf("dir" to "libs", "include" to listOf("*.jar", "*.aar"))))

    implementation("androidx.core:core-ktx:1.15.0")
    implementation("androidx.appcompat:appcompat:1.7.0")
    implementation("androidx.activity:activity-compose:1.9.3")
    implementation(platform("androidx.compose:compose-bom:2024.10.01"))
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.ui:ui-graphics")
    implementation("androidx.compose.material3:material3")
    implementation("androidx.compose.material:material-icons-extended")
    implementation("androidx.webkit:webkit:1.12.1")
}
`
  );

  root.file(
    'app/proguard-rules.pro',
    `-keep class ${pkg}.security.** { *; }
-keep class ${pkg}.proxy.** { *; }
-keep class ${pkg}.ui.** { *; }
-keep class libv2ray.** { *; }
-keep class go.** { *; }
-dontwarn libv2ray.**
-dontwarn go.**
`
  );

  // Clean Windows 1-click launchers -> UTF-8 BOM PowerShell scripts (avoids all cmd.exe caret/quote/special-char escaping bugs!)
  const UTF8_BOM = '\uFEFF';

  root.file(
    '1-双击自动下载代理内核(libv2ray.aar).bat',
    `@echo off\r\nchcp 65001 >nul\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\download-kernel.ps1"\r\necho.\r\npause\r\n`
  );

  root.file(
    'scripts/download-kernel.ps1',
    `${UTF8_BOM}$ProgressPreference = 'SilentlyContinue'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

Write-Host '================================================================'
Write-Host '  [第1步] 自动下载官方 Xray 安卓代理内核 (libv2ray.aar)'
Write-Host '  来源: github.com/2dust/AndroidLibXrayLite'
Write-Host '================================================================'
Write-Host ''
Write-Host '[提示] 请确保当前电脑已开启代理/梯子，能正常访问 GitHub。'
Write-Host '正在查询最新版 libv2ray.aar 下载地址...'
Write-Host ''

$libsDir = Join-Path $projectRoot 'app\\libs'
if (-not (Test-Path $libsDir)) { New-Item -ItemType Directory -Path $libsDir -Force | Out-Null }

try {
    $rel = Invoke-RestMethod -Uri 'https://api.github.com/repos/2dust/AndroidLibXrayLite/releases/latest' -Headers @{ 'User-Agent' = 'VaultStudio' }
    $asset = $rel.assets | Where-Object { $_.name -like '*libv2ray.aar*' } | Select-Object -First 1
    if (-not $asset) { throw '未在最新 Release 中找到 libv2ray.aar' }
    Write-Host ('找到版本: ' + $rel.tag_name + ' -> ' + $asset.name)
    Write-Host '正在下载（约 25MB，请稍等）...'
    $outFile = Join-Path $libsDir 'libv2ray.aar'
    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $outFile
    Write-Host ''
    Write-Host '[成功] 已下载到 app\\libs\\libv2ray.aar ！' -ForegroundColor Green
    Write-Host '下一步：首次使用请双击「2-双击生成固定签名密钥(只需运行一次).bat」，已有密钥可直接双击第3步出包！' -ForegroundColor Cyan
} catch {
    Write-Host ('[下载失败] ' + $_.Exception.Message) -ForegroundColor Red
    Write-Host '请手动用浏览器打开 https://github.com/2dust/AndroidLibXrayLite/releases 下载 libv2ray.aar 并放到 app\\libs\\ 文件夹内。' -ForegroundColor Yellow
}
`
  );

  root.file(
    '2-双击生成固定签名密钥(只需运行一次).bat',
    `@echo off\r\nchcp 65001 >nul\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\create-keystore.ps1"\r\necho.\r\npause\r\n`
  );

  root.file(
    'scripts/create-keystore.ps1',
    `${UTF8_BOM}$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

Write-Host '================================================================'
Write-Host '  [第2步] 一键生成固定 APK 签名密钥 (.jks) —— 只需运行一次！'
Write-Host '================================================================'
Write-Host ''

$propsPath = Join-Path $projectRoot 'keystore.properties'
$storeFile = '${normalizedKsPath.replace(/'/g, "''")}'
$storePass = '${ksStorePwd.replace(/'/g, "''")}'
$keyAlias  = '${ksAlias.replace(/'/g, "''")}'
$keyPass   = '${ksKeyPwd.replace(/'/g, "''")}'

if (Test-Path $propsPath) {
    Get-Content $propsPath -Encoding UTF8 | ForEach-Object {
        if ($_ -match '^\\s*storeFile\\s*=(.+)$') { $storeFile = $matches[1].Trim() }
        if ($_ -match '^\\s*storePassword\\s*=(.+)$') { $storePass = $matches[1].Trim() }
        if ($_ -match '^\\s*keyAlias\\s*=(.+)$') { $keyAlias = $matches[1].Trim() }
        if ($_ -match '^\\s*keyPassword\\s*=(.+)$') { $keyPass = $matches[1].Trim() }
    }
}

$storeFile = $storeFile.Trim('"').Trim("'")
$storeFileWin = $storeFile -replace '/', '\\'
if (-not [System.IO.Path]::IsPathRooted($storeFileWin)) {
    $storeFileWin = Join-Path $projectRoot $storeFileWin
}

Write-Host ('目标密钥路径: ' + $storeFileWin)
if (Test-Path $storeFileWin) {
    Write-Host ''
    Write-Host '[跳过] 你的固定签名密钥文件已经存在！无需重复生成，可直接运行第3步一键打包正式 APK。' -ForegroundColor Green
    Write-Host '（保留同一个 .jks 可保证以后更新版本时，客户手机可以直接覆盖安装，不丢数据）' -ForegroundColor Cyan
    exit 0
}

$parentDir = Split-Path -Parent $storeFileWin
if ($parentDir -and -not (Test-Path $parentDir)) {
    New-Item -ItemType Directory -Path $parentDir -Force | Out-Null
}

$candidates = @(
    'C:\\Program Files\\Android\\Android Studio\\jbr\\bin\\keytool.exe',
    'C:\\Program Files\\Android\\Android Studio\\jre\\bin\\keytool.exe'
)
if (-not [string]::IsNullOrWhiteSpace($env:JAVA_HOME)) {
    $candidates += (Join-Path $env:JAVA_HOME 'bin\\keytool.exe')
}
$candidates += 'keytool.exe'

$keytool = $null
foreach ($c in $candidates) {
    if (-not [string]::IsNullOrWhiteSpace($c)) {
        if ((Test-Path $c) -or (Get-Command $c -ErrorAction SilentlyContinue)) {
            $keytool = $c
            break
        }
    }
}

if (-not $keytool) {
    Write-Host '[错误] 未找到 keytool.exe，请确认已安装 Android Studio。' -ForegroundColor Red
    exit 1
}

Write-Host ('使用工具: ' + $keytool)
& $keytool -genkeypair -v -keystore $storeFileWin -storetype PKCS12 -keyalg RSA -keysize 2048 -validity 10950 -alias $keyAlias -storepass $storePass -keypass $keyPass -dname 'CN=VaultApp, OU=Studio, O=Vault, L=City, ST=State, C=CN'

if (Test-Path $storeFileWin) {
    Write-Host ''
    Write-Host ('[成功] 签名密钥已生成并永久保存在: ' + $storeFileWin) -ForegroundColor Green
    Write-Host '以后每次重新导出工程包，只要不删这个文件，全部自动签名，不用再折腾向导！' -ForegroundColor Cyan
} else {
    Write-Host '[失败] 密钥生成未成功，请检查磁盘目录权限后重试。' -ForegroundColor Red
}
`
  );

  root.file(
    '3-双击一键打包正式签名APK.bat',
    `@echo off\r\nchcp 65001 >nul\r\npowershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0scripts\\build-release-apk.ps1"\r\necho.\r\npause\r\n`
  );

  root.file(
    'scripts/build-release-apk.ps1',
    `${UTF8_BOM}$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
Set-Location $projectRoot

Write-Host '================================================================'
Write-Host '  [第3步] 一键自动签名打包成品 APK (app-release.apk)'
Write-Host '  无需手动切变体、无需手动填签名向导、绝不输出 unsigned 包！'
Write-Host '================================================================'
Write-Host ''

if (-not (Test-Path (Join-Path $projectRoot 'app\\libs\\libv2ray.aar'))) {
    Write-Host '[提醒] 未检测到 app\\libs\\libv2ray.aar（代理内核）！' -ForegroundColor Yellow
    Write-Host '如果你需要软件内代理节点能真实联网，请先关闭本窗口，双击运行「1-双击自动下载代理内核(libv2ray.aar).bat」。' -ForegroundColor Yellow
    Write-Host ''
}

$propsPath = Join-Path $projectRoot 'keystore.properties'
if (-not (Test-Path $propsPath)) {
    Write-Host '[拦截] 未找到 keystore.properties，请先开启自动签名或运行第2步生成密钥！' -ForegroundColor Red
    exit 1
}

$storeFile = ''
Get-Content $propsPath -Encoding UTF8 | ForEach-Object {
    if ($_ -match '^\\s*storeFile\\s*=(.+)$') { $storeFile = $matches[1].Trim() }
}
$storeFile = $storeFile.Trim('"').Trim("'")
$storeFileWin = $storeFile -replace '/', '\\'
if (-not [System.IO.Path]::IsPathRooted($storeFileWin)) {
    $storeFileWin = Join-Path $projectRoot $storeFileWin
}

if (-not (Test-Path $storeFileWin) -and -not (Test-Path ($storeFileWin + '.jks'))) {
    Write-Host ('[拦截] 找不到签名密钥文件: ' + $storeFileWin) -ForegroundColor Red
    Write-Host '请先双击运行「2-双击生成固定签名密钥(只需运行一次).bat」自动生成，或检查路径是否有 Windows 隐藏后缀！' -ForegroundColor Yellow
    exit 1
}
Write-Host ('[1/4] 签名密钥校验通过: ' + $storeFileWin) -ForegroundColor Green

function Get-JdkMajorVersion([string]$jdkDir) {
    if ([string]::IsNullOrWhiteSpace($jdkDir)) { return 0 }
    if (-not (Test-Path (Join-Path $jdkDir 'bin\\java.exe'))) { return 0 }
    $releaseFile = Join-Path $jdkDir 'release'
    if (Test-Path $releaseFile) {
        $line = Get-Content $releaseFile -ErrorAction SilentlyContinue | Where-Object { $_ -match '^JAVA_VERSION=' } | Select-Object -First 1
        if ($line -match '"(\\d+)') { return [int]$matches[1] }
    }
    return 0
}

$jdkSearchList = New-Object System.Collections.Generic.List[string]
foreach ($baseDir in @(
    (Join-Path $env:USERPROFILE '.jdks'),
    'C:\\Program Files\\Java',
    'C:\\Program Files\\Eclipse Adoptium',
    'C:\\Program Files\\Microsoft',
    'C:\\Program Files\\Zulu',
    'C:\\Program Files\\Amazon Corretto'
)) {
    if (Test-Path $baseDir) {
        Get-ChildItem -Path $baseDir -Directory -ErrorAction SilentlyContinue | ForEach-Object {
            $jdkSearchList.Add($_.FullName)
            Get-ChildItem -Path $_.FullName -Directory -ErrorAction SilentlyContinue | ForEach-Object {
                $jdkSearchList.Add($_.FullName)
            }
        }
    }
}
foreach ($directDir in @(
    $env:JAVA_HOME,
    'C:\\Program Files\\Android\\Android Studio\\jbr',
    'C:\\Program Files\\Android\\Android Studio\\jre'
)) {
    if (-not [string]::IsNullOrWhiteSpace($directDir)) { $jdkSearchList.Add($directDir) }
}

$javaHome = $null
$bestVer = 0
foreach ($dir in ($jdkSearchList | Select-Object -Unique)) {
    $ver = Get-JdkMajorVersion $dir
    if ($ver -ge 17 -and $ver -le 23) {
        if ($ver -eq 21) { $javaHome = $dir; $bestVer = $ver; break }
        if ($ver -eq 17 -and $bestVer -ne 21) { $javaHome = $dir; $bestVer = $ver }
        if (-not $javaHome) { $javaHome = $dir; $bestVer = $ver }
    }
}

if (-not $javaHome) {
    Write-Host '[2/4] 检测到你电脑 Android Studio 自带的是最新 JDK 25，而 Gradle 8.9 需要 JDK 17/21。' -ForegroundColor Yellow
    Write-Host '正在自动下载绿色免安装版 JDK 21 到用户目录（仅需下载一次，以后永久秒用）...' -ForegroundColor Cyan
    $jdksRoot = Join-Path $env:USERPROFILE '.jdks'
    $targetJdkDir = Join-Path $jdksRoot 'temurin-21'
    $zipPath = Join-Path $env:TEMP 'temurin-jdk21-win-x64.zip'
    if (-not (Test-Path $jdksRoot)) { New-Item -ItemType Directory -Path $jdksRoot -Force | Out-Null }
    $ProgressPreference = 'SilentlyContinue'
    Invoke-WebRequest -Uri 'https://api.adoptium.net/v3/binary/latest/21/ga/windows/x64/jdk/hotspot/normal/eclipse' -OutFile $zipPath
    Write-Host '下载完成，正在解压绿色 JDK 21...'
    if (Test-Path $targetJdkDir) { Remove-Item -Recurse -Force $targetJdkDir }
    Expand-Archive -Path $zipPath -DestinationPath $targetJdkDir -Force
    Remove-Item -Force $zipPath -ErrorAction SilentlyContinue
    $inner = Get-ChildItem -Path $targetJdkDir -Directory | Select-Object -First 1
    if ($inner -and (Test-Path (Join-Path $inner.FullName 'bin\\java.exe'))) {
        $javaHome = $inner.FullName
        $bestVer = 21
    } elseif (Test-Path (Join-Path $targetJdkDir 'bin\\java.exe')) {
        $javaHome = $targetJdkDir
        $bestVer = 21
    }
}

if (-not $javaHome) {
    Write-Host '[错误] 未找到可用的 JDK 17/21，请检查网络后重试，或在 Android Studio -> Settings -> Gradle 中下载 JDK 21。' -ForegroundColor Red
    exit 1
}
$env:JAVA_HOME = $javaHome
$env:PATH = (Join-Path $javaHome 'bin') + ';' + $env:PATH
Write-Host ('[2/4] 已匹配兼容 JDK ' + $bestVer + ': ' + $javaHome) -ForegroundColor Green

$localPropsPath = Join-Path $projectRoot 'local.properties'
if (-not (Test-Path $localPropsPath)) {
    $sdkCandidates = @(
        $env:ANDROID_HOME,
        $env:ANDROID_SDK_ROOT,
        (Join-Path $env:LOCALAPPDATA 'Android\\Sdk')
    )
    $sdkDir = $sdkCandidates | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1
    if ($sdkDir) {
        $escapedSdk = $sdkDir.Replace('\\', '\\\\').Replace(':', '\\:')
        Set-Content -Path $localPropsPath -Value ('sdk.dir=' + $escapedSdk) -Encoding ASCII
        Write-Host ('[3/4] 已自动写入 Android SDK 路径: ' + $sdkDir)
    } else {
        Write-Host '[提示] 未自动找到 Android SDK，请先用 Android Studio 打开本文件夹一次（会自动生成 local.properties）。' -ForegroundColor Yellow
        exit 1
    }
} else {
    Write-Host '[3/4] 已存在 local.properties'
}

$gradleCmd = $null
if (Test-Path (Join-Path $projectRoot 'gradlew.bat')) {
    $gradleCmd = Join-Path $projectRoot 'gradlew.bat'
} else {
    $distsDir = Join-Path $env:USERPROFILE '.gradle\\wrapper\\dists'
    if (Test-Path $distsDir) {
        $found = Get-ChildItem -Path $distsDir -Filter 'gradle.bat' -Recurse -ErrorAction SilentlyContinue |
            Where-Object { $_.FullName -like '*gradle-8.*' } |
            Sort-Object FullName -Descending |
            Select-Object -First 1
        if ($found) { $gradleCmd = $found.FullName }
    }
    if (-not $gradleCmd -and (Get-Command 'gradle' -ErrorAction SilentlyContinue)) {
        $gradleCmd = 'gradle'
    }
}

if (-not $gradleCmd) {
    Write-Host ''
    Write-Host '[提示] 电脑上还没缓存 Gradle 8.x 命令行工具。' -ForegroundColor Yellow
    Write-Host '只需用 Android Studio 打开一次本文件夹并等右下角同步完成，之后：' -ForegroundColor Cyan
    Write-Host '  方法A：直接双击本脚本全自动一键出包！' -ForegroundColor Cyan
    Write-Host '  方法B：在 Android Studio 左下角 Build Variants 切成 release，然后点 Build -> Build APK(s) 直接出已签名包！' -ForegroundColor Cyan
    exit 0
}

Write-Host '[4/4] 开始清理并打包正式签名包 (clean assembleRelease)...'
Write-Host ('使用构建器: ' + $gradleCmd)
& $gradleCmd clean assembleRelease
if ($LASTEXITCODE -ne 0) {
    Write-Host '[构建失败] 请查看上方红色报错信息，或用 Android Studio 打开排查。' -ForegroundColor Red
    exit 1
}

$signedApk = Join-Path $projectRoot 'app\\build\\outputs\\apk\\release\\app-release.apk'
if (Test-Path $signedApk) {
    $outCopy = Join-Path $projectRoot '成品-已签名-app-release.apk'
    Copy-Item -Path $signedApk -Destination $outCopy -Force
    Write-Host ''
    Write-Host '================================================================' -ForegroundColor Green
    Write-Host ('  [打包成功!] 正式已签名安装包已输出: ' + $outCopy) -ForegroundColor Green
    Write-Host '  可直接发给安卓手机安装（绝非 unsigned 未签名包）！' -ForegroundColor Green
    Write-Host '================================================================' -ForegroundColor Green
    Start-Process explorer.exe ('/select,"' + $outCopy + '"')
} else {
    Write-Host '[异常] 未生成 app-release.apk，请检查是否输出了 unsigned 包或密钥密码是否正确。' -ForegroundColor Red
}
`
  );

  root.file(
    'app/libs/说明-请确保libv2ray.aar在此目录.txt',
    `【重要：如何让 vless / vmess / trojan / ss 节点在 App 内真正联网】
1. 方式一（最简单）：回到上一级目录，双击运行「1-双击自动下载代理内核(libv2ray.aar).bat」，它会自动把官方 libv2ray.aar 下载到当前目录。
2. 方式二（手动下载）：用浏览器打开 https://github.com/2dust/AndroidLibXrayLite/releases ，下载最新版的 libv2ray.aar，直接粘贴到当前 app/libs/ 文件夹里。
3. 放好 libv2ray.aar 后，双击运行「3-双击一键打包正式签名APK.bat」（或在 Android Studio 打包）即可！
`
  );

  // ======================== 2. MANIFEST & RESOURCES ========================
  root.file(
    'app/src/main/AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
    <uses-permission
        android:name="android.permission.WRITE_EXTERNAL_STORAGE"
        android:maxSdkVersion="28" />

    <application
        android:allowBackup="false"
        android:largeHeap="true"
        android:icon="@mipmap/ic_launcher"
        android:label="@string/app_name"
        android:roundIcon="@mipmap/ic_launcher"
        android:supportsRtl="true"
        android:theme="@style/Theme.VaultBrowser"
        android:usesCleartextTraffic="true">

        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:screenOrientation="portrait">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>

        <activity
            android:name=".ui.SecureWebViewActivity"
            android:exported="false"
            android:configChanges="orientation|screenSize|keyboardHidden" />
    </application>
</manifest>
`
  );

  root.file(
    'app/src/main/res/values/strings.xml',
    `<resources>
    <string name="app_name">${escapeXmlString(appLabel)}</string>
</resources>
`
  );

  root.file(
    'app/src/main/res/values/themes.xml',
    `<resources>
    <style name="Theme.VaultBrowser" parent="Theme.AppCompat.Light.NoActionBar">
        <item name="android:statusBarColor">#FFFFFF</item>
        <item name="android:windowLightStatusBar">true</item>
    </style>
</resources>
`
  );

  root.file(
    'app/src/main/res/drawable/ic_launcher_background.xml',
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path android:fillColor="#0F172A" android:pathData="M0,0h108v108h-108z"/>
</vector>
`
  );

  root.file(
    'app/src/main/res/drawable/ic_launcher_foreground.xml',
    `<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="108dp"
    android:height="108dp"
    android:viewportWidth="108"
    android:viewportHeight="108">
    <path
        android:fillColor="#FFFFFF"
        android:pathData="M54,28 L76,40 L76,68 L54,80 L32,68 L32,40 Z"/>
    <path
        android:fillColor="#1D4ED8"
        android:pathData="M54,38 L67,45 L67,63 L54,70 L41,63 L41,45 Z"/>
</vector>
`
  );

  root.file(
    'app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@drawable/ic_launcher_background" />
    <foreground android:drawable="@drawable/ic_launcher_foreground" />
</adaptive-icon>
`
  );

  // ======================== 3. KOTLIN SOURCE MODULES ========================
  const baseJava = `app/src/main/java/${pkgPath}`;

  // 3.1 ConfigDecryptor.kt
  root.file(
    `${baseJava}/security/ConfigDecryptor.kt`,
    `package ${pkg}.security

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import org.json.JSONObject
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

data class CategoryModel(
    val id: String,
    val bit: Int,
    val dockLabel: String,
    val fullName: String,
    val description: String,
    val icon: String
)

data class SiteModel(
    val id: String,
    val categoryId: String,
    val title: String,
    val subtitle: String,
    val targetUrl: String,
    val coverAsset: String?,
    val coverPreset: String,
    val tutorialAsset: String?,
    val tutorialCaption: String,
    val order: Int
)

data class ContactModel(
    val enabled: Boolean,
    val sectionTitle: String,
    val contactLabel: String,
    val contactValue: String,
    val note: String,
    val qrAsset: String?
)

data class SecurityModel(
    val hideUrlBar: Boolean,
    val blockCopyPaste: Boolean,
    val blockScreenshotFlagSecure: Boolean,
    val blockExternalBrowser: Boolean,
    val inAppProxyOnly: Boolean
)

data class VaultConfig(
    val appName: String,
    val categories: List<CategoryModel>,
    val sites: List<SiteModel>,
    val contact: ContactModel,
    val security: SecurityModel
)

object ConfigDecryptor {

    private const val AES_PASSPHRASE = "${escapeKotlinString(config.aesPassphrase)}"

    @Volatile
    private var cachedConfig: VaultConfig? = null

    fun loadConfig(context: Context): VaultConfig {
        cachedConfig?.let { return it }

        val rawText = context.assets.open("config.dat").bufferedReader().use { it.readText() }
        val envelope = JSONObject(rawText)

        val salt = Base64.decode(envelope.getString("saltB64"), Base64.DEFAULT)
        val iv = Base64.decode(envelope.getString("ivB64"), Base64.DEFAULT)
        val ciphertext = Base64.decode(envelope.getString("ciphertextB64"), Base64.DEFAULT)

        val spec = PBEKeySpec(AES_PASSPHRASE.toCharArray(), salt, 100_000, 256)
        val keyBytes = SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256")
            .generateSecret(spec).encoded

        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, SecretKeySpec(keyBytes, "AES"), GCMParameterSpec(128, iv))
        val plainBytes = cipher.doFinal(ciphertext)
        val root = JSONObject(String(plainBytes, Charsets.UTF_8))

        val categoriesJson = root.getJSONArray("categories")
        val categories = ArrayList<CategoryModel>()
        for (i in 0 until categoriesJson.length()) {
            val c = categoriesJson.getJSONObject(i)
            categories.add(
                CategoryModel(
                    id = c.getString("id"),
                    bit = c.optInt("bit", 1 shl i),
                    dockLabel = c.getString("dockLabel"),
                    fullName = c.getString("fullName"),
                    description = c.optString("description", ""),
                    icon = c.optString("icon", "globe")
                )
            )
        }

        val sitesJson = root.getJSONArray("sites")
        val sites = ArrayList<SiteModel>()
        for (i in 0 until sitesJson.length()) {
            val s = sitesJson.getJSONObject(i)
            sites.add(
                SiteModel(
                    id = s.getString("id"),
                    categoryId = s.getString("categoryId"),
                    title = s.getString("title"),
                    subtitle = s.optString("subtitle", ""),
                    targetUrl = s.getString("targetUrl"),
                    coverAsset = if (s.isNull("coverAsset")) null else s.optString("coverAsset", null),
                    coverPreset = s.optString("coverPreset", "obsidian-cobalt"),
                    tutorialAsset = if (s.isNull("tutorialAsset")) null else s.optString("tutorialAsset", null),
                    tutorialCaption = s.optString("tutorialCaption", ""),
                    order = s.optInt("order", i + 1)
                )
            )
        }

        val ct = root.optJSONObject("contact")
        val contact = ContactModel(
            enabled = ct?.optBoolean("enabled", false) ?: false,
            sectionTitle = ct?.optString("sectionTitle", "联系客服") ?: "联系客服",
            contactLabel = ct?.optString("contactLabel", "联系方式") ?: "联系方式",
            contactValue = ct?.optString("contactValue", "") ?: "",
            note = ct?.optString("note", "") ?: "",
            qrAsset = if (ct == null || ct.isNull("qrAsset")) null else ct.optString("qrAsset", null)
        )

        val sec = root.optJSONObject("security")
        val security = SecurityModel(
            hideUrlBar = sec?.optBoolean("hideUrlBar", true) ?: true,
            blockCopyPaste = sec?.optBoolean("blockCopyPaste", true) ?: true,
            blockScreenshotFlagSecure = sec?.optBoolean("blockScreenshotFlagSecure", true) ?: true,
            blockExternalBrowser = sec?.optBoolean("blockExternalBrowser", true) ?: true,
            inAppProxyOnly = sec?.optBoolean("inAppProxyOnly", true) ?: true
        )

        return VaultConfig(
            appName = root.optString("appName", "${escapeKotlinString(appLabel)}"),
            categories = categories,
            sites = sites.sortedBy { it.order },
            contact = contact,
            security = security
        ).also { cachedConfig = it }
    }

    fun loadAssetBitmap(context: Context, assetPath: String?): Bitmap? {
        if (assetPath.isNullOrBlank()) return null
        return try {
            context.assets.open(assetPath).use { BitmapFactory.decodeStream(it) }
        } catch (_: Exception) {
            null
        }
    }
}
`
  );

  // 3.2 OfflineLicenseVerifier.kt
  root.file(
    `${baseJava}/security/OfflineLicenseVerifier.kt`,
    `package ${pkg}.security

import android.annotation.SuppressLint
import android.content.Context
import android.provider.Settings
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec
import kotlin.random.Random

object OfflineLicenseVerifier {

    private const val PREF_NAME = "vault_offline_license_store"
    private const val BASE32_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    private const val EPOCH_BASE_DAYS = 20089L // 2025-01-01
    private const val MINUTE_DURATION_OFFSET = 65000 // 65001..65535 -> 1..535 minutes (e.g. 65010 = 10 min)
    private const val SIGN_SECRET = "${escapeKotlinString(config.masterSignSecret)}"

    data class VerificationResult(
        val valid: Boolean,
        val unlockedMask: Int = 0,
        val expiryTimestampMs: Long = 0L,
        val isUniversal: Boolean = false,
        val isShortTrial: Boolean = false,
        val durationLabel: String = "",
        val message: String = ""
    )

    @SuppressLint("HardwareIds")
    fun getDeviceSecurityCode(context: Context): String {
        val androidId = Settings.Secure.getString(
            context.contentResolver,
            Settings.Secure.ANDROID_ID
        ) ?: "FALLBACK_DEVICE"
        val digest = MessageDigest.getInstance("SHA-256")
            .digest("$androidId|${pkg}".toByteArray(Charsets.UTF_8))
        val b32 = bytesToBase32(digest.copyOfRange(0, 8)).take(12)
        return "DV\${b32.substring(0, 2)}-\${b32.substring(2, 6)}-\${b32.substring(6, 10)}"
    }

    fun getOrCreateRandomAccount(context: Context): Pair<String, String> {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        var uid = prefs.getString("random_uid", null)
        var nick = prefs.getString("random_nick", null)
        if (uid == null || nick == null) {
            val num = Random.nextInt(100000, 999999)
            val suffix = (1..4).map { BASE32_ALPHABET[Random.nextInt(BASE32_ALPHABET.length)] }.joinToString("")
            uid = "UID-$num"
            nick = "用户_$suffix"
            prefs.edit().putString("random_uid", uid).putString("random_nick", nick).apply()
        }
        return uid to nick
    }

    fun getUnlockedCategoryIds(context: Context): Set<String> {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val now = System.currentTimeMillis()
        val result = HashSet<String>()
        val allIds = listOf("cat_1", "cat_2", "cat_3", "cat_4")
        for (id in allIds) {
            val unlocked = prefs.getBoolean("unlock_$id", false)
            val expiry = prefs.getLong("expiry_$id", 0L)
            if (unlocked && (expiry == 0L || expiry > now)) {
                result.add(id)
            }
        }
        return result
    }

    fun getCategoryExpiryMs(context: Context, catId: String): Long {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val unlocked = prefs.getBoolean("unlock_$catId", false)
        if (!unlocked) return -1L
        val expiry = prefs.getLong("expiry_$catId", 0L)
        if (expiry != 0L && expiry <= System.currentTimeMillis()) return -1L
        return expiry
    }

    fun activateAndSave(context: Context, activationCode: String): VerificationResult {
        val cleanCode = activationCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
        val deviceCode = getDeviceSecurityCode(context)
        val res = verify(cleanCode, deviceCode)
        if (!res.valid) return res

        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val usedTrials = HashSet(prefs.getStringSet("used_trial_codes", emptySet()) ?: emptySet())
        if (res.isShortTrial && usedTrials.contains(cleanCode)) {
            return VerificationResult(false, message = "该体验密钥已在本机使用过，无法重复体验")
        }

        val now = System.currentTimeMillis()
        val editor = prefs.edit()
        val mapping = listOf("cat_1" to 1, "cat_2" to 2, "cat_3" to 4, "cat_4" to 8)
        for ((catId, bit) in mapping) {
            if ((res.unlockedMask and bit) != 0) {
                val alreadyUnlocked = prefs.getBoolean("unlock_$catId", false)
                val existingExpiry = prefs.getLong("expiry_$catId", 0L)
                val keepExisting = alreadyUnlocked && (
                    existingExpiry == 0L ||
                        (existingExpiry > now && res.expiryTimestampMs != 0L && existingExpiry > res.expiryTimestampMs)
                    )
                editor.putBoolean("unlock_$catId", true)
                if (!keepExisting) {
                    editor.putLong("expiry_$catId", res.expiryTimestampMs)
                }
            }
        }
        if (res.isShortTrial) {
            usedTrials.add(cleanCode)
            editor.putStringSet("used_trial_codes", usedTrials)
        }
        editor.apply()
        return res
    }

    fun verify(activationCode: String, deviceCode: String): VerificationResult {
        val clean = activationCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
        if (clean.length != 16) {
            return VerificationResult(false, message = "密钥长度不正确，应为 16 位字符")
        }
        val raw = base32ToBytes(clean)
            ?: return VerificationResult(false, message = "密钥包含无效字符，请检查后重试")
        if (raw.size < 10) {
            return VerificationResult(false, message = "密钥格式损坏")
        }

        val payload = raw.copyOfRange(0, 5)
        val providedMac = raw.copyOfRange(5, 10)
        val version = (payload[0].toInt() ushr 4) and 0x0F
        val bitmask = payload[0].toInt() and 0x0F
        if ((version != 1 && version != 2) || bitmask == 0) {
            return VerificationResult(false, message = "密钥协议版本不匹配或无有效权限")
        }

        val isUniversal = version == 2
        val signPrefix = if (isUniversal) {
            "UNIVERSAL_KEY_V2|"
        } else {
            val cleanDevice = deviceCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
            "$cleanDevice|"
        }

        val mac = Mac.getInstance("HmacSHA256").apply {
            init(SecretKeySpec(SIGN_SECRET.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        }
        mac.update(signPrefix.toByteArray(Charsets.UTF_8))
        val expectedMac = mac.doFinal(payload).copyOfRange(0, 5)

        if (!MessageDigest.isEqual(providedMac, expectedMac)) {
            val errMsg = if (isUniversal) {
                "密钥校验失败：无效或已损坏的授权密钥"
            } else {
                "校验失败：该一机一码密钥与本机设备安全码不匹配"
            }
            return VerificationResult(false, message = errMsg)
        }

        val durationCode = ((payload[3].toInt() and 0xFF) shl 8) or (payload[4].toInt() and 0xFF)
        val now = System.currentTimeMillis()

        val expiryMs: Long
        val isShortTrial: Boolean
        val label: String

        if (durationCode > MINUTE_DURATION_OFFSET) {
            val mins = durationCode - MINUTE_DURATION_OFFSET
            expiryMs = now + mins * 60_000L
            isShortTrial = true
            label = "\${mins}分钟体验"
        } else if (durationCode == 0) {
            expiryMs = 0L
            isShortTrial = false
            label = "永久有效"
        } else {
            isShortTrial = false
            label = when (durationCode) {
                30 -> "1个月"
                90 -> "1季度"
                365 -> "1年"
                else -> "\${durationCode}天"
            }
            if (isUniversal) {
                expiryMs = now + durationCode * 86_400_000L
            } else {
                val issueDay = ((payload[1].toInt() and 0xFF) shl 8) or (payload[2].toInt() and 0xFF)
                val today = (now / 86_400_000L) - EPOCH_BASE_DAYS
                if (today > issueDay + durationCode) {
                    return VerificationResult(false, message = "该激活码已超过有效期，请联系管理员续期")
                }
                expiryMs = (EPOCH_BASE_DAYS + issueDay + durationCode) * 86_400_000L
            }
        }

        return VerificationResult(
            valid = true,
            unlockedMask = bitmask,
            expiryTimestampMs = expiryMs,
            isUniversal = isUniversal,
            isShortTrial = isShortTrial,
            durationLabel = label,
            message = "离线激活成功（$label）"
        )
    }

    private fun bytesToBase32(bytes: ByteArray): String {
        val out = StringBuilder()
        var bits = 0
        var value = 0
        for (b in bytes) {
            value = (value shl 8) or (b.toInt() and 0xFF)
            bits += 8
            while (bits >= 5) {
                out.append(BASE32_ALPHABET[(value ushr (bits - 5)) and 31])
                bits -= 5
            }
        }
        if (bits > 0) {
            out.append(BASE32_ALPHABET[(value shl (5 - bits)) and 31])
        }
        return out.toString()
    }

    private fun base32ToBytes(str: String): ByteArray? {
        var bits = 0
        var value = 0
        val out = ArrayList<Byte>()
        for (ch in str) {
            val idx = BASE32_ALPHABET.indexOf(ch)
            if (idx < 0) return null
            value = (value shl 5) or idx
            bits += 5
            if (bits >= 8) {
                out.add(((value ushr (bits - 8)) and 0xFF).toByte())
                bits -= 8
            }
        }
        return out.toByteArray()
    }
}
`
  );

  // 3.3 XrayConfigBuilder.kt — Real strict URI parser & Xray-core JSON config builder!
  root.file(
    `${baseJava}/proxy/XrayConfigBuilder.kt`,
    `package ${pkg}.proxy

import android.net.Uri
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import java.net.URI

/**
 * 真实节点协议解析与 Xray-core JSON 配置生成器
 * 严格校验节点地址、端口、UUID/密码；非法/假节点直接抛出清晰错误，拒绝入库和假连接！
 * 支持：VLESS (TCP/WS/gRPC + TLS/Reality)、VMess (v2rayN Base64)、Trojan、Shadowsocks (SS)
 */
object XrayConfigBuilder {

    const val LOCAL_HTTP_PORT = 10809

    data class ParsedNodeMeta(
        val name: String,
        val protocol: String,
        val server: String,
        val port: Int,
        val rawUri: String
    )

    fun validateAndParseMeta(rawLine: String): ParsedNodeMeta {
        val line = rawLine.trim()
        return when {
            line.startsWith("vless://", true) -> parseStandardUri(line, "VLESS")
            line.startsWith("trojan://", true) -> parseStandardUri(line, "Trojan")
            line.startsWith("vmess://", true) -> parseVmessMeta(line)
            line.startsWith("ss://", true) -> parseShadowsocksMeta(line)
            line.startsWith("http://", true) || line.startsWith("https://", true) -> parseDirectProxyMeta(line, "HTTP")
            line.startsWith("socks5://", true) -> parseDirectProxyMeta(line, "SOCKS5")
            else -> throw IllegalArgumentException("不支持的节点协议前缀，请粘贴 vless/vmess/trojan/ss/http/socks5 链接")
        }
    }

    private fun parseStandardUri(line: String, protocol: String): ParsedNodeMeta {
        val uri = URI(line)
        val user = uri.userInfo?.trim().orEmpty()
        val host = uri.host?.trim().orEmpty()
        val port = uri.port
        if (user.isEmpty() || host.isEmpty() || port !in 1..65535) {
            throw IllegalArgumentException("$protocol 节点格式错误：缺少服务器地址、端口或鉴权密钥")
        }
        val name = line.substringAfter("#", "").let {
            if (it.isNotBlank()) Uri.decode(it) else "$protocol · $host:$port"
        }
        return ParsedNodeMeta(name.take(30), protocol, host, port, line)
    }

    private fun parseVmessMeta(line: String): ParsedNodeMeta {
        val b64 = line.removePrefix("vmess://").removePrefix("VMESS://").trim()
        val jsonStr = decodeBase64Flexible(b64)
        val obj = JSONObject(jsonStr)
        val host = obj.optString("add").trim()
        val port = obj.optString("port").toIntOrNull() ?: obj.optInt("port", -1)
        val uuid = obj.optString("id").trim()
        if (host.isEmpty() || port !in 1..65535 || uuid.isEmpty()) {
            throw IllegalArgumentException("VMess 节点缺少 add / port / id 字段")
        }
        val name = obj.optString("ps").ifBlank { "VMess · $host:$port" }
        return ParsedNodeMeta(name.take(30), "VMess", host, port, line)
    }

    private fun parseShadowsocksMeta(line: String): ParsedNodeMeta {
        val body = line.substringAfter("://").substringBefore("#")
        val name = line.substringAfter("#", "").let {
            if (it.isNotBlank()) Uri.decode(it) else "Shadowsocks 节点"
        }
        val decodedFull = if (!body.contains("@")) {
            decodeBase64Flexible(body)
        } else {
            val userPart = body.substringBefore("@")
            val hostPart = body.substringAfter("@")
            val decodedUser = if (userPart.contains(":")) userPart else decodeBase64Flexible(userPart)
            "$decodedUser@$hostPart"
        }
        val methodPass = decodedFull.substringBefore("@")
        val hostPort = decodedFull.substringAfter("@", "").substringBefore("?").substringBefore("/")
        val host = hostPort.substringBeforeLast(":")
        val port = hostPort.substringAfterLast(":", "").toIntOrNull() ?: -1
        if (!methodPass.contains(":") || host.isBlank() || port !in 1..65535) {
            throw IllegalArgumentException("Shadowsocks 节点格式无效")
        }
        return ParsedNodeMeta(name.take(30), "Shadowsocks", host, port, line)
    }

    private fun parseDirectProxyMeta(line: String, protocol: String): ParsedNodeMeta {
        val uri = URI(line)
        val host = uri.host?.trim().orEmpty()
        val port = if (uri.port > 0) uri.port else if (line.startsWith("https://", true)) 443 else 80
        if (host.isEmpty() || port !in 1..65535) {
            throw IllegalArgumentException("$protocol 代理缺少有效主机地址或端口")
        }
        val name = line.substringAfter("#", "").let {
            if (it.isNotBlank()) Uri.decode(it) else "$protocol · $host:$port"
        }
        return ParsedNodeMeta(name.take(30), protocol, host, port, line)
    }

    /**
     * Builds a complete Xray-core JSON config listening on 127.0.0.1:10809 (HTTP inbound)
     * and forwarding all WebView traffic out through the parsed node.
     */
    fun buildXrayJson(rawUri: String): String {
        val line = rawUri.trim()
        val outbound = when {
            line.startsWith("vless://", true) -> buildVlessOutbound(line)
            line.startsWith("vmess://", true) -> buildVmessOutbound(line)
            line.startsWith("trojan://", true) -> buildTrojanOutbound(line)
            line.startsWith("ss://", true) -> buildShadowsocksOutbound(line)
            else -> throw IllegalArgumentException("该协议无需 Xray 内核转换")
        }

        val root = JSONObject().apply {
            put("log", JSONObject().put("loglevel", "warning"))
            put(
                "inbounds",
                JSONArray().put(
                    JSONObject().apply {
                        put("tag", "http-in")
                        put("listen", "127.0.0.1")
                        put("port", LOCAL_HTTP_PORT)
                        put("protocol", "http")
                        put("settings", JSONObject().put("allowTransparent", false))
                    }
                )
            )
            put(
                "outbounds",
                JSONArray()
                    .put(outbound)
                    .put(JSONObject().put("protocol", "freedom").put("tag", "direct"))
            )
        }
        return root.toString()
    }

    private fun parseQueryParams(uri: URI): Map<String, String> {
        val map = LinkedHashMap<String, String>()
        val raw = uri.rawQuery ?: return map
        raw.split("&").forEach { pair ->
            if (pair.isBlank()) return@forEach
            val idx = pair.indexOf('=')
            if (idx > 0) {
                map[Uri.decode(pair.substring(0, idx)).lowercase()] = Uri.decode(pair.substring(idx + 1))
            }
        }
        return map
    }

    private fun buildStreamSettings(
        network: String,
        security: String,
        sni: String,
        host: String,
        path: String,
        fp: String,
        pbk: String,
        sid: String,
        serviceName: String,
        alpn: String
    ): JSONObject {
        val stream = JSONObject().apply {
            put("network", network.ifBlank { "tcp" })
            put("security", security.ifBlank { "none" })
        }

        if (security.equals("tls", true)) {
            stream.put(
                "tlsSettings",
                JSONObject().apply {
                    if (sni.isNotBlank()) put("serverName", sni)
                    put("allowInsecure", false)
                    if (fp.isNotBlank()) put("fingerprint", fp)
                    if (alpn.isNotBlank()) {
                        val arr = JSONArray()
                        alpn.split(",").map { it.trim() }.filter { it.isNotEmpty() }.forEach { arr.put(it) }
                        if (arr.length() > 0) put("alpn", arr)
                    }
                }
            )
        } else if (security.equals("reality", true)) {
            stream.put(
                "realitySettings",
                JSONObject().apply {
                    put("serverName", sni)
                    put("fingerprint", fp.ifBlank { "chrome" })
                    put("publicKey", pbk)
                    put("shortId", sid)
                    put("spiderX", "/")
                }
            )
        }

        when (network.lowercase()) {
            "ws" -> {
                stream.put(
                    "wsSettings",
                    JSONObject().apply {
                        put("path", path.ifBlank { "/" })
                        if (host.isNotBlank()) {
                            put("headers", JSONObject().put("Host", host))
                        }
                    }
                )
            }
            "grpc" -> {
                stream.put(
                    "grpcSettings",
                    JSONObject().apply {
                        put("serviceName", serviceName.ifBlank { path })
                    }
                )
            }
        }
        return stream
    }

    private fun buildVlessOutbound(line: String): JSONObject {
        val uri = URI(line)
        val uuid = uri.userInfo ?: throw IllegalArgumentException("VLESS 缺少 UUID")
        val host = uri.host ?: throw IllegalArgumentException("VLESS 缺少服务器地址")
        val port = uri.port
        val q = parseQueryParams(uri)

        val security = q["security"] ?: "none"
        val network = q["type"] ?: "tcp"
        val sni = q["sni"] ?: q["peer"] ?: host
        val wsHost = q["host"] ?: sni
        val path = q["path"] ?: "/"
        val fp = q["fp"] ?: "chrome"
        val pbk = q["pbk"] ?: ""
        val sid = q["sid"] ?: ""
        val flow = q["flow"] ?: ""
        val serviceName = q["servicename"] ?: ""
        val alpn = q["alpn"] ?: ""

        val userObj = JSONObject().apply {
            put("id", uuid)
            put("encryption", q["encryption"] ?: "none")
            if (flow.isNotBlank()) put("flow", flow)
        }

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "vless")
            put(
                "settings",
                JSONObject().put(
                    "vnext",
                    JSONArray().put(
                        JSONObject().apply {
                            put("address", host)
                            put("port", port)
                            put("users", JSONArray().put(userObj))
                        }
                    )
                )
            )
            put(
                "streamSettings",
                buildStreamSettings(network, security, sni, wsHost, path, fp, pbk, sid, serviceName, alpn)
            )
        }
    }

    private fun buildVmessOutbound(line: String): JSONObject {
        val b64 = line.removePrefix("vmess://").removePrefix("VMESS://").trim()
        val obj = JSONObject(decodeBase64Flexible(b64))
        val host = obj.getString("add").trim()
        val port = obj.optString("port").toIntOrNull() ?: obj.getInt("port")
        val uuid = obj.getString("id").trim()
        val aid = obj.optString("aid").toIntOrNull() ?: obj.optInt("aid", 0)
        val scy = obj.optString("scy", "auto").ifBlank { "auto" }
        val network = obj.optString("net", "tcp").ifBlank { "tcp" }
        val tls = obj.optString("tls", "")
        val sni = obj.optString("sni").ifBlank { obj.optString("host").ifBlank { host } }
        val wsHost = obj.optString("host").ifBlank { sni }
        val path = obj.optString("path", "/")
        val fp = obj.optString("fp", "chrome")
        val alpn = obj.optString("alpn", "")

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "vmess")
            put(
                "settings",
                JSONObject().put(
                    "vnext",
                    JSONArray().put(
                        JSONObject().apply {
                            put("address", host)
                            put("port", port)
                            put(
                                "users",
                                JSONArray().put(
                                    JSONObject().apply {
                                        put("id", uuid)
                                        put("alterId", aid)
                                        put("security", scy)
                                    }
                                )
                            )
                        }
                    )
                )
            )
            put(
                "streamSettings",
                buildStreamSettings(
                    network = network,
                    security = if (tls.equals("tls", true)) "tls" else "none",
                    sni = sni,
                    host = wsHost,
                    path = path,
                    fp = fp,
                    pbk = "",
                    sid = "",
                    serviceName = path,
                    alpn = alpn
                )
            )
        }
    }

    private fun buildTrojanOutbound(line: String): JSONObject {
        val uri = URI(line)
        val password = Uri.decode(uri.userInfo ?: throw IllegalArgumentException("Trojan 缺少密码"))
        val host = uri.host ?: throw IllegalArgumentException("Trojan 缺少服务器地址")
        val port = uri.port
        val q = parseQueryParams(uri)

        val security = q["security"] ?: "tls"
        val network = q["type"] ?: "tcp"
        val sni = q["sni"] ?: q["peer"] ?: host
        val wsHost = q["host"] ?: sni
        val path = q["path"] ?: "/"
        val fp = q["fp"] ?: "chrome"
        val pbk = q["pbk"] ?: ""
        val sid = q["sid"] ?: ""
        val serviceName = q["servicename"] ?: ""
        val alpn = q["alpn"] ?: ""

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "trojan")
            put(
                "settings",
                JSONObject().put(
                    "servers",
                    JSONArray().put(
                        JSONObject().apply {
                            put("address", host)
                            put("port", port)
                            put("password", password)
                        }
                    )
                )
            )
            put(
                "streamSettings",
                buildStreamSettings(network, security, sni, wsHost, path, fp, pbk, sid, serviceName, alpn)
            )
        }
    }

    private fun buildShadowsocksOutbound(line: String): JSONObject {
        val body = line.substringAfter("://").substringBefore("#")
        val decodedFull = if (!body.contains("@")) {
            decodeBase64Flexible(body)
        } else {
            val userPart = body.substringBefore("@")
            val hostPart = body.substringAfter("@")
            val decodedUser = if (userPart.contains(":")) userPart else decodeBase64Flexible(userPart)
            "$decodedUser@$hostPart"
        }
        val methodPass = decodedFull.substringBefore("@")
        val method = methodPass.substringBefore(":")
        val password = methodPass.substringAfter(":")
        val hostPort = decodedFull.substringAfter("@").substringBefore("?").substringBefore("/")
        val host = hostPort.substringBeforeLast(":")
        val port = hostPort.substringAfterLast(":").toInt()

        return JSONObject().apply {
            put("tag", "proxy")
            put("protocol", "shadowsocks")
            put(
                "settings",
                JSONObject().put(
                    "servers",
                    JSONArray().put(
                        JSONObject().apply {
                            put("address", host)
                            put("port", port)
                            put("method", method)
                            put("password", password)
                        }
                    )
                )
            )
        }
    }

    fun decodeBase64Flexible(input: String): String {
        val cleaned = input.trim().replace('-', '+').replace('_', '/')
        val padded = when (cleaned.length % 4) {
            2 -> "$cleaned=="
            3 -> "$cleaned="
            else -> cleaned
        }
        return String(Base64.decode(padded, Base64.DEFAULT), Charsets.UTF_8)
    }
}
`
  );

  // 3.4 InAppProxyManager.kt — REAL libv2ray.aar driver + REAL connectivity probe (NEVER fakes connection!)
  root.file(
    `${baseJava}/proxy/InAppProxyManager.kt`,
    `package ${pkg}.proxy

import android.content.Context
import android.os.Handler
import android.os.Looper
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.lang.reflect.Proxy as JavaReflectProxy
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.Socket
import java.net.URI
import java.net.URL
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors

data class ImportedProxyNode(
    val id: String,
    val name: String,
    val protocol: String,
    val server: String,
    val port: Int,
    val rawUri: String,
    val regionLabel: String = "",
    val latencyMs: Int = -1
)

data class ProxyConnectResult(
    val success: Boolean,
    val latencyMs: Int = -1,
    val message: String
)

data class ProxyImportResult(
    val added: List<ImportedProxyNode>,
    val rejectedCount: Int,
    val message: String
)

/**
 * 方式二：真实应用内独立代理引擎（绝不假连接！）
 * - 支持加载 app/libs/libv2ray.aar (AndroidLibXrayLite / Xray-core)，监听本地 127.0.0.1:10809
 * - 支持并发批量测速（TCP 真实握手延迟 + 国家/地区识别 + 自动按低延迟排序）
 * - 支持对当前已连通道执行真实境外 204 连通性测试，绝不断开现有连接
 */
object InAppProxyManager {

    private const val PREF_NAME = "vault_proxy_nodes_store"
    private val worker = Executors.newSingleThreadExecutor()
    private val pingPool = Executors.newFixedThreadPool(6)
    private val mainHandler = Handler(Looper.getMainLooper())

    @Volatile
    var isConnected: Boolean = false
        private set

    @Volatile
    var lastLatencyMs: Int = -1
        private set

    @Volatile
    private var activeProxyHost: String = "127.0.0.1"

    @Volatile
    private var activeProxyPort: Int = XrayConfigBuilder.LOCAL_HTTP_PORT

    @Volatile
    private var activeProxyScheme: String = "http"

    @Volatile
    private var xrayController: Any? = null

    fun hasXrayKernel(): Boolean {
        return try {
            Class.forName("libv2ray.Libv2ray")
            true
        } catch (_: Throwable) {
            false
        }
    }

    fun detectRegionLabel(name: String, server: String): String {
        val text = "$name $server".uppercase()
        return when {
            text.contains("香港") || text.contains("HONG") || text.contains("HK") || text.contains("🇭🇰") -> "🇭🇰 中国香港"
            text.contains("台湾") || text.contains("TAIPEI") || text.contains("TAIWAN") || text.contains("TW") || text.contains("🇹🇼") -> "🇹🇼 中国台湾"
            text.contains("日本") || text.contains("TOKYO") || text.contains("OSAKA") || text.contains("JAPAN") || text.contains("JP") || text.contains("🇯🇵") -> "🇯🇵 日本"
            text.contains("新加坡") || text.contains("SINGAPORE") || text.contains("SG") || text.contains("🇸🇬") -> "🇸🇬 新加坡"
            text.contains("韩国") || text.contains("SEOUL") || text.contains("KOREA") || text.contains("KR") || text.contains("🇰🇷") -> "🇰🇷 韩国"
            text.contains("美国") || text.contains("USA") || text.contains("LOS") || text.contains("SAN") || text.contains("SEATTLE") || text.contains("NEWYORK") || text.contains("SILICON") || text.contains("US") || text.contains("🇺🇸") -> "🇺🇸 美国"
            text.contains("英国") || text.contains("LONDON") || text.contains("UK") || text.contains("GB") || text.contains("🇬🇧") -> "🇬🇧 英国"
            text.contains("德国") || text.contains("FRANKFURT") || text.contains("GERMANY") || text.contains("DE") || text.contains("🇩🇪") -> "🇩🇪 德国"
            text.contains("法国") || text.contains("PARIS") || text.contains("FRANCE") || text.contains("FR") || text.contains("🇫🇷") -> "🇫🇷 法国"
            text.contains("荷兰") || text.contains("AMSTERDAM") || text.contains("NL") || text.contains("🇳🇱") -> "🇳🇱 荷兰"
            text.contains("加拿大") || text.contains("CANADA") || text.contains("TORONTO") || text.contains("CA") || text.contains("🇨🇦") -> "🇨🇦 加拿大"
            text.contains("澳洲") || text.contains("澳大利亚") || text.contains("SYDNEY") || text.contains("AU") || text.contains("🇦🇺") -> "🇦🇺 澳大利亚"
            text.contains("印度") || text.contains("INDIA") || text.contains("MUMBAI") || text.contains("🇮🇳") -> "🇮🇳 印度"
            text.contains("土耳其") || text.contains("TURKEY") || text.contains("TR") || text.contains("🇹🇷") -> "🇹🇷 土耳其"
            text.contains("马来西亚") || text.contains("MALAYSIA") || text.contains("MY") || text.contains("🇲🇾") -> "🇲🇾 马来西亚"
            text.contains("菲律宾") || text.contains("PHILIPPINES") || text.contains("PH") || text.contains("🇵🇭") -> "🇵🇭 菲律宾"
            text.contains("泰国") || text.contains("THAILAND") || text.contains("TH") || text.contains("🇹🇭") -> "🇹🇭 泰国"
            else -> "🌐 海外节点"
        }
    }

    fun getActiveJavaProxy(): Proxy {
        if (!isConnected) return Proxy.NO_PROXY
        val type = if (activeProxyScheme.equals("socks5", true)) Proxy.Type.SOCKS else Proxy.Type.HTTP
        return Proxy(type, InetSocketAddress(activeProxyHost, activeProxyPort))
    }

    fun loadNodes(context: Context): List<ImportedProxyNode> {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString("nodes_json", "[]") ?: "[]"
        val arr = JSONArray(raw)
        val list = ArrayList<ImportedProxyNode>()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            val name = o.getString("name")
            val server = o.optString("server", "")
            val savedRegion = o.optString("regionLabel", "")
            list.add(
                ImportedProxyNode(
                    id = o.getString("id"),
                    name = name,
                    protocol = o.getString("protocol"),
                    server = server,
                    port = o.optInt("port", 443),
                    rawUri = o.getString("rawUri"),
                    regionLabel = if (savedRegion.isNotBlank()) savedRegion else detectRegionLabel(name, server),
                    latencyMs = o.optInt("latencyMs", -1)
                )
            )
        }
        return list
    }

    fun getActiveNodeId(context: Context): String? {
        return context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .getString("active_node_id", null)
    }

    fun setActiveNodeId(context: Context, nodeId: String?) {
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit().putString("active_node_id", nodeId).apply()
    }

    /**
     * Strictly parses node URIs (and fetches subscription URLs asynchronously if https:// subscription link is given).
     * Garbage strings are rejected cleanly instead of added as fake nodes!
     */
    fun importNodesAsync(
        context: Context,
        rawText: String,
        onDone: (ProxyImportResult) -> Unit
    ) {
        worker.execute {
            val trimmed = rawText.trim()
            val candidateLines = ArrayList<String>()

            if (
                (trimmed.startsWith("http://", true) || trimmed.startsWith("https://", true)) &&
                !trimmed.contains('\\n') &&
                (trimmed.contains("sub", true) || trimmed.contains("token", true) || trimmed.contains("link", true) || trimmed.substringAfter("://").contains("/"))
            ) {
                try {
                    val conn = (URL(trimmed).openConnection() as HttpURLConnection).apply {
                        connectTimeout = 8000
                        readTimeout = 8000
                        setRequestProperty("User-Agent", "v2rayNG/1.9.0")
                    }
                    val body = conn.inputStream.bufferedReader().use { it.readText() }.trim()
                    conn.disconnect()
                    val decoded = try {
                        XrayConfigBuilder.decodeBase64Flexible(body)
                    } catch (_: Exception) {
                        body
                    }
                    decoded.lines().map { it.trim() }.filter { it.isNotEmpty() }.forEach {
                        candidateLines.add(it)
                    }
                } catch (e: Exception) {
                    mainHandler.post {
                        onDone(ProxyImportResult(emptyList(), 1, "订阅拉取失败：\${e.message ?: "请检查网络或改用单条节点链接"}"))
                    }
                    return@execute
                }
            } else {
                trimmed.lines().map { it.trim() }.filter { it.isNotEmpty() }.forEach {
                    candidateLines.add(it)
                }
            }

            val existing = loadNodes(context).toMutableList()
            val added = ArrayList<ImportedProxyNode>()
            var rejected = 0
            var lastErr = ""

            candidateLines.forEachIndexed { idx, line ->
                try {
                    val meta = XrayConfigBuilder.validateAndParseMeta(line)
                    added.add(
                        ImportedProxyNode(
                            id = "node_\${System.currentTimeMillis()}_$idx",
                            name = meta.name,
                            protocol = meta.protocol,
                            server = meta.server,
                            port = meta.port,
                            rawUri = meta.rawUri,
                            regionLabel = detectRegionLabel(meta.name, meta.server),
                            latencyMs = -1
                        )
                    )
                } catch (e: Exception) {
                    rejected++
                    lastErr = e.message ?: "格式错误"
                }
            }

            if (added.isNotEmpty()) {
                saveNodes(context, added + existing)
                setActiveNodeId(context, added.first().id)
            }

            val msg = when {
                added.isNotEmpty() && rejected == 0 -> "成功校验并导入 \${added.size} 个有效节点"
                added.isNotEmpty() -> "已导入 \${added.size} 个有效节点，拦截 \${rejected} 条无效链接"
                else -> "导入失败：$lastErr"
            }

            mainHandler.post {
                onDone(ProxyImportResult(added, rejected, msg))
            }
        }
    }

    fun deleteNode(context: Context, nodeId: String) {
        val remaining = loadNodes(context).filter { it.id != nodeId }
        saveNodes(context, remaining)
        if (getActiveNodeId(context) == nodeId) {
            setActiveNodeId(context, remaining.firstOrNull()?.id)
        }
    }

    /**
     * Real concurrent connectivity & latency test for ALL imported nodes (does NOT interrupt active tunnel!).
     * - Measures real TCP handshake latency (ms) to each node's server:port (3.5s timeout -> 0 = 超时).
     * - If currently connected, also runs a real HTTPS 204 probe through the active proxy tunnel.
     * - Sorts reachable nodes from lowest latency to highest so the user immediately sees the fastest country!
     */
    fun testAllNodesLatencyAsync(
        context: Context,
        onDone: (List<ImportedProxyNode>, Int, String) -> Unit
    ) {
        val nodes = loadNodes(context)
        if (nodes.isEmpty()) {
            mainHandler.post {
                onDone(emptyList(), -1, "请先导入节点后再进行连通性测试")
            }
            return
        }

        pingPool.execute {
            val activeId = getActiveNodeId(context)
            val resultsMap = ConcurrentHashMap<String, Int>()
            val latch = CountDownLatch(nodes.size)

            for (node in nodes) {
                pingPool.execute {
                    val ms = measureTcpLatency(node.server, node.port)
                    resultsMap[node.id] = ms
                    latch.countDown()
                }
            }

            var activeTunnelMs = -1
            if (isConnected) {
                activeTunnelMs = probeProxyConnectivity(activeProxyHost, activeProxyPort, activeProxyScheme)
                if (activeTunnelMs > 0) {
                    lastLatencyMs = activeTunnelMs
                }
            }

            try {
                latch.await()
            } catch (_: InterruptedException) {
            }

            val updated = nodes.map { n ->
                val measured = if (isConnected && n.id == activeId && activeTunnelMs > 0) {
                    activeTunnelMs
                } else {
                    resultsMap[n.id] ?: 0
                }
                n.copy(
                    regionLabel = n.regionLabel.ifBlank { detectRegionLabel(n.name, n.server) },
                    latencyMs = measured
                )
            }.sortedWith(
                compareBy<ImportedProxyNode> { if (it.latencyMs > 0) 0 else 1 }
                    .thenBy { if (it.latencyMs > 0) it.latencyMs else Int.MAX_VALUE }
            )

            saveNodes(context, updated)

            val reachable = updated.filter { it.latencyMs > 0 }
            val fastest = reachable.firstOrNull()
            val tunnelInfo = if (isConnected) {
                if (activeTunnelMs > 0) " · 当前已连通道实测 \${activeTunnelMs}ms"
                else " · 警告：当前已连通道海外握手超时"
            } else {
                ""
            }
            val summary = if (fastest != null) {
                "测速完成：\${reachable.size}/\${updated.size} 个节点可用，最快 \${fastest.regionLabel} (\${fastest.latencyMs}ms)$tunnelInfo"
            } else {
                "测速完成：全部 \${updated.size} 个节点均超时不可达，请检查节点或本机网络"
            }

            mainHandler.post {
                onDone(updated, activeTunnelMs, summary)
            }
        }
    }

    private fun measureTcpLatency(host: String, port: Int): Int {
        if (host.isBlank() || port !in 1..65535) return 0
        val socket = Socket()
        return try {
            val start = System.currentTimeMillis()
            socket.connect(InetSocketAddress(host, port), 3500)
            (System.currentTimeMillis() - start).toInt().coerceAtLeast(1)
        } catch (_: Throwable) {
            0
        } finally {
            try {
                socket.close()
            } catch (_: Throwable) {
            }
        }
    }

    private fun saveNodes(context: Context, nodes: List<ImportedProxyNode>) {
        val arr = JSONArray()
        for (n in nodes) {
            arr.put(
                JSONObject().apply {
                    put("id", n.id)
                    put("name", n.name)
                    put("protocol", n.protocol)
                    put("server", n.server)
                    put("port", n.port)
                    put("rawUri", n.rawUri)
                    put("regionLabel", n.regionLabel)
                    put("latencyMs", n.latencyMs)
                }
            )
        }
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit().putString("nodes_json", arr.toString()).apply()
    }

    /**
     * Real connection flow (runs off main thread):
     * 1. Stops any previous tunnel
     * 2. Starts real Xray-core (libv2ray.aar) on 127.0.0.1:10809 for vless/vmess/trojan/ss
     *    OR prepares direct HTTP/SOCKS5 proxy
     * 3. Performs a REAL HTTPS reachability probe through the proxy
     * 4. ONLY marks connected + binds WebView ProxyController if the probe succeeds!
     */
    fun connectAsync(
        context: Context,
        node: ImportedProxyNode?,
        onResult: (ProxyConnectResult) -> Unit
    ) {
        worker.execute {
            stopXrayCoreInternal()
            clearWebViewProxyInternal()
            isConnected = false
            lastLatencyMs = -1

            if (node == null) {
                mainHandler.post {
                    onResult(ProxyConnectResult(false, -1, "请先导入至少一个有效节点"))
                }
                return@execute
            }

            try {
                val isDirectHttpOrSocks =
                    node.protocol.equals("HTTP", true) || node.protocol.equals("SOCKS5", true)

                val probeHost: String
                val probePort: Int
                val webViewProxyRule: String

                if (isDirectHttpOrSocks) {
                    val uri = URI(node.rawUri.substringBefore("#"))
                    probeHost = uri.host ?: throw IllegalArgumentException("代理主机无效")
                    probePort = if (uri.port > 0) uri.port else 8080
                    activeProxyScheme = if (node.protocol.equals("SOCKS5", true)) "socks5" else "http"
                    webViewProxyRule = node.rawUri.substringBefore("#")
                } else {
                    if (!hasXrayKernel()) {
                        mainHandler.post {
                            onResult(
                                ProxyConnectResult(
                                    false,
                                    -1,
                                    "当前 APK 未内置 Xray 代理内核 (libv2ray.aar)，无法连接 \${node.protocol} 节点。请在电脑工程目录双击运行「1-双击自动下载代理内核(libv2ray.aar).bat」后重新打包 APK！"
                                )
                            )
                        }
                        return@execute
                    }

                    val xrayJson = XrayConfigBuilder.buildXrayJson(node.rawUri)
                    startXrayCoreInternal(context, xrayJson)
                    // Give local 127.0.0.1:10809 listener a short moment to bind
                    Thread.sleep(550)

                    probeHost = "127.0.0.1"
                    probePort = XrayConfigBuilder.LOCAL_HTTP_PORT
                    activeProxyScheme = "http"
                    webViewProxyRule = "http://127.0.0.1:\${XrayConfigBuilder.LOCAL_HTTP_PORT}"
                }

                // REAL end-to-end connectivity probe through the proxy!
                val latency = probeProxyConnectivity(probeHost, probePort, activeProxyScheme)
                if (latency < 0) {
                    stopXrayCoreInternal()
                    mainHandler.post {
                        onResult(
                            ProxyConnectResult(
                                false,
                                -1,
                                "连接失败：节点无响应或已失效（真实握手超时），请检查节点是否可用后重试"
                            )
                        )
                    }
                    return@execute
                }

                activeProxyHost = probeHost
                activeProxyPort = probePort
                isConnected = true
                lastLatencyMs = latency
                bindWebViewProxy(webViewProxyRule)

                mainHandler.post {
                    onResult(
                        ProxyConnectResult(
                            true,
                            latency,
                            "真连接成功 · 实测延迟 \${latency}ms（仅本应用内生效）"
                        )
                    )
                }
            } catch (e: Throwable) {
                stopXrayCoreInternal()
                isConnected = false
                lastLatencyMs = -1
                mainHandler.post {
                    onResult(
                        ProxyConnectResult(
                            false,
                            -1,
                            "连接异常：\${e.message ?: e.javaClass.simpleName}"
                        )
                    )
                }
            }
        }
    }

    fun disconnect(onDone: (() -> Unit)? = null) {
        worker.execute {
            stopXrayCoreInternal()
            clearWebViewProxyInternal()
            isConnected = false
            lastLatencyMs = -1
            if (onDone != null) {
                mainHandler.post(onDone)
            }
        }
    }

    private fun startXrayCoreInternal(context: Context, xrayJson: String) {
        val libClass = Class.forName("libv2ray.Libv2ray")
        val callbackClass = Class.forName("libv2ray.CoreCallbackHandler")

        val assetDir = File(context.filesDir, "xray_assets").apply { mkdirs() }.absolutePath
        try {
            val initMethod = libClass.getMethod("initCoreEnv", String::class.java, String::class.java)
            initMethod.invoke(null, assetDir, "")
        } catch (_: Throwable) {
            // Optional on some libv2ray builds
        }

        val callbackProxy = JavaReflectProxy.newProxyInstance(
            callbackClass.classLoader,
            arrayOf(callbackClass)
        ) { _, method, _ ->
            when (method.returnType) {
                Long::class.javaPrimitiveType, Long::class.java -> 0L
                Int::class.javaPrimitiveType, Int::class.java -> 0
                Boolean::class.javaPrimitiveType, Boolean::class.java -> false
                else -> null
            }
        }

        val newControllerMethod = libClass.getMethod("newCoreController", callbackClass)
        val controller = newControllerMethod.invoke(null, callbackProxy)
            ?: throw IllegalStateException("无法初始化 Xray CoreController")
        xrayController = controller

        // Support startLoop(String, Int), startLoop(String, Long) (gomobile int), and startLoop(String)
        val start2 = controller.javaClass.methods.firstOrNull {
            it.name == "startLoop" && it.parameterTypes.size == 2
        }
        if (start2 != null) {
            val secondParam = start2.parameterTypes[1]
            val tunFdArg: Any = if (secondParam == Long::class.javaPrimitiveType || secondParam == Long::class.java) 0L else 0
            // tunFd = 0 -> pure local HTTP proxy mode (Method 2, no VpnService!)
            start2.invoke(controller, xrayJson, tunFdArg)
        } else {
            val start1 = controller.javaClass.getMethod("startLoop", String::class.java)
            start1.invoke(controller, xrayJson)
        }
    }

    private fun stopXrayCoreInternal() {
        val controller = xrayController ?: return
        try {
            val stopMethod = controller.javaClass.methods.firstOrNull { it.name == "stopLoop" }
            stopMethod?.invoke(controller)
        } catch (_: Throwable) {
        } finally {
            xrayController = null
        }
    }

    private fun probeProxyConnectivity(host: String, port: Int, scheme: String): Int {
        val proxyType = if (scheme.equals("socks5", true)) Proxy.Type.SOCKS else Proxy.Type.HTTP
        val proxy = Proxy(proxyType, InetSocketAddress(host, port))
        val endpoints = listOf(
            "https://www.gstatic.com/generate_204",
            "https://cp.cloudflare.com/generate_204"
        )
        for (urlStr in endpoints) {
            var conn: HttpURLConnection? = null
            try {
                val start = System.currentTimeMillis()
                conn = (URL(urlStr).openConnection(proxy) as HttpURLConnection).apply {
                    connectTimeout = 6500
                    readTimeout = 6500
                    instanceFollowRedirects = false
                    requestMethod = "GET"
                }
                val code = conn.responseCode
                val elapsed = (System.currentTimeMillis() - start).toInt().coerceAtLeast(1)
                if (code in 200..399) {
                    return elapsed
                }
            } catch (_: Throwable) {
                // Try next probe endpoint
            } finally {
                conn?.disconnect()
            }
        }
        return -1
    }

    fun bindWebViewProxy(proxyUrl: String = "http://127.0.0.1:\${XrayConfigBuilder.LOCAL_HTTP_PORT}") {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        try {
            val proxyConfig = ProxyConfig.Builder()
                .addProxyRule(proxyUrl)
                .build()
            ProxyController.getInstance().setProxyOverride(proxyConfig, worker) {}
        } catch (_: Exception) {
        }
    }

    private fun clearWebViewProxyInternal() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        try {
            ProxyController.getInstance().clearProxyOverride(worker) {}
        } catch (_: Exception) {
        }
    }
}
`
  );

  // 3.5 SecureWebViewActivity.kt — Full Image/File UPLOAD + Image/File DOWNLOAD (https/blob/data -> MediaStore) + Stacked Layers!
  const flagSecureBlock = config.security.blockScreenshotFlagSecure
    ? `        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )`
    : `        // FLAG_SECURE disabled by admin config`;

  const antiCopyBlock = config.security.blockCopyPaste
    ? `        // 文本禁止长按复制；若长按的是网页图片，则弹出原生「保存图片到相册」菜单（全程不展示网址）
        webView.setOnLongClickListener { view ->
            val hit = (view as? WebView)?.hitTestResult
            val imgUrl = hit?.extra
            val isImg = hit?.type == WebView.HitTestResult.IMAGE_TYPE ||
                hit?.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
            if (isImg && !imgUrl.isNullOrBlank()) {
                android.app.AlertDialog.Builder(this)
                    .setTitle("图片操作")
                    .setItems(arrayOf("保存图片到手机相册")) { _, _ ->
                        handleWebViewDownload(
                            view,
                            imgUrl,
                            view.settings.userAgentString ?: "Mozilla/5.0",
                            null,
                            "image/png"
                        )
                    }
                    .setNegativeButton("取消", null)
                    .show()
            }
            true
        }
        webView.isHapticFeedbackEnabled = false`
    : `        // 允许长按图片保存到手机相册（不展示网址）
        webView.setOnLongClickListener { view ->
            val hit = (view as? WebView)?.hitTestResult
            val imgUrl = hit?.extra
            val isImg = hit?.type == WebView.HitTestResult.IMAGE_TYPE ||
                hit?.type == WebView.HitTestResult.SRC_IMAGE_ANCHOR_TYPE
            if (isImg && !imgUrl.isNullOrBlank()) {
                android.app.AlertDialog.Builder(this)
                    .setTitle("图片操作")
                    .setItems(arrayOf("保存图片到手机相册")) { _, _ ->
                        handleWebViewDownload(
                            view,
                            imgUrl,
                            view.settings.userAgentString ?: "Mozilla/5.0",
                            null,
                            "image/png"
                        )
                    }
                    .setNegativeButton("取消", null)
                    .show()
                true
            } else {
                false
            }
        }`;

  root.file(
    `${baseJava}/ui/SecureWebViewActivity.kt`,
    `package ${pkg}.ui

import android.annotation.SuppressLint
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Handler
import android.os.Looper
import android.os.Message
import android.provider.MediaStore
import android.text.TextUtils
import android.util.Base64
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.RenderProcessGoneDetail
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.activity.OnBackPressedCallback
import androidx.activity.result.contract.ActivityResultContracts
import androidx.appcompat.app.AppCompatActivity
import ${pkg}.proxy.InAppProxyManager
import java.io.File
import java.io.FileOutputStream
import java.net.HttpURLConnection
import java.net.URL
import java.util.ArrayDeque
import java.util.concurrent.Executors

/**
 * 原生无地址栏安全容器（广告弹窗自动静默关闭 + 渲染崩溃隔离保护 VPN + 体验到期自动退出 + 图片上传下载）
 * - 左上角「‹ 返回」：返回当前页上一页；若已是首页则关闭本层
 * - 右上角「退出」：直接关闭当前最顶层页面，连点逐层退回封面页
 * - 广告防踢保护：外链广告新窗口直接自动拦截销毁，绝不影响父网页操作，绝不断开应用内代理！
 * - 渲染崩溃隔离：实现 onRenderProcessGone 返回 true，广告页面内存溢出绝不会拖垮整个 App 和 VPN 通道！
 */
class SecureWebViewActivity : AppCompatActivity() {

    private lateinit var webContainer: FrameLayout
    private lateinit var titleView: TextView
    private val webViewStack = ArrayDeque<WebView>()
    private var rootSiteTitle: String = "${escapeKotlinString(appLabel)}"
    private var rootSiteUrl: String = ""
    private var rootSiteBaseDomain: String = ""
    private var licenseExpireAtMs: Long = 0L
    private val uiHandler = Handler(Looper.getMainLooper())
    private var expiryRunnable: Runnable? = null
    private val downloadExecutor = Executors.newSingleThreadExecutor()

    // File / Image upload callback for WebChromeClient.onShowFileChooser
    private var pendingFileCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val uris: Array<Uri>? = if (result.resultCode == Activity.RESULT_OK) {
            val data = result.data
            when {
                data?.clipData != null -> {
                    val clip = data.clipData!!
                    Array(clip.itemCount) { i -> clip.getItemAt(i).uri }
                }
                data?.data != null -> arrayOf(data.data!!)
                else -> null
            }
        } else {
            null
        }
        pendingFileCallback?.onReceiveValue(uris)
        pendingFileCallback = null
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
${flagSecureBlock}

        rootSiteTitle = intent.getStringExtra("EXTRA_SITE_TITLE") ?: "${escapeKotlinString(appLabel)}"
        val targetUrl = intent.getStringExtra("EXTRA_TARGET_URL") ?: run {
            finish()
            return
        }
        rootSiteUrl = targetUrl
        rootSiteBaseDomain = extractBaseDomain(targetUrl)
        licenseExpireAtMs = intent.getLongExtra("EXTRA_EXPIRE_AT_MS", 0L)

        if (licenseExpireAtMs > 0L) {
            val remainMs = licenseExpireAtMs - System.currentTimeMillis()
            if (remainMs <= 0L) {
                Toast.makeText(this, "当前体验授权已到期，请联系管理员续期", Toast.LENGTH_LONG).show()
                finish()
                return
            }
            if (remainMs <= 24L * 3600_000L) {
                val r = Runnable {
                    if (!isFinishing && !isDestroyed) {
                        Toast.makeText(this, "体验时长已到期，已自动退出网页", Toast.LENGTH_LONG).show()
                        finish()
                    }
                }
                expiryRunnable = r
                uiHandler.postDelayed(r, remainMs)
            }
        }

        if (InAppProxyManager.isConnected) {
            InAppProxyManager.bindWebViewProxy()
        }

        val dp = resources.displayMetrics.density
        val rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.WHITE)
            fitsSystemWindows = true
        }

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.WHITE)
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (52 * dp).toInt()
            )
            setPadding((10 * dp).toInt(), 0, (10 * dp).toInt(), 0)
        }

        val btnBack = TextView(this).apply {
            text = "‹ 返回"
            textSize = 14f
            setTextColor(Color.parseColor("#334155"))
            setPadding((10 * dp).toInt(), (10 * dp).toInt(), (10 * dp).toInt(), (10 * dp).toInt())
            setOnClickListener { handleBackOneStep() }
        }

        titleView = TextView(this).apply {
            text = rootSiteTitle
            textSize = 15f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#0F172A"))
            gravity = Gravity.CENTER
            maxLines = 1
            ellipsize = TextUtils.TruncateAt.END
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }

        val btnExit = TextView(this).apply {
            text = "退出"
            textSize = 14f
            typeface = Typeface.DEFAULT_BOLD
            setTextColor(Color.parseColor("#DC2626"))
            setPadding((12 * dp).toInt(), (10 * dp).toInt(), (12 * dp).toInt(), (10 * dp).toInt())
            setOnClickListener { closeTopLayer() }
        }

        topBar.addView(btnBack)
        topBar.addView(titleView)
        topBar.addView(btnExit)

        val divider = View(this).apply {
            setBackgroundColor(Color.parseColor("#E2E8F0"))
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                (1 * dp).toInt().coerceAtLeast(1)
            )
        }

        webContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }

        rootLayout.addView(topBar)
        rootLayout.addView(divider)
        rootLayout.addView(webContainer)
        setContentView(rootLayout)

        onBackPressedDispatcher.addCallback(this, object : OnBackPressedCallback(true) {
            override fun handleOnBackPressed() {
                handleBackOneStep()
            }
        })

        val primary = createHardenedWebView()
        pushWebViewLayer(primary)
        primary.loadUrl(targetUrl)
    }

    private fun extractBaseDomain(urlStr: String?): String {
        if (urlStr.isNullOrBlank()) return ""
        return try {
            val host = Uri.parse(urlStr).host?.lowercase()?.removePrefix("www.") ?: return ""
            val parts = host.split(".").filter { it.isNotBlank() }
            if (parts.size <= 2) return host
            val lastTwo = parts.takeLast(2).joinToString(".")
            val compoundTlds = setOf("co.uk", "com.cn", "com.hk", "com.tw", "co.jp", "com.au", "com.sg")
            if (compoundTlds.contains(lastTwo) && parts.size >= 3) {
                parts.takeLast(3).joinToString(".")
            } else {
                lastTwo
            }
        } catch (_: Exception) {
            ""
        }
    }

    private fun isKnownAdHost(host: String): Boolean {
        val h = host.lowercase()
        val adKeywords = listOf(
            "doubleclick.net", "googlesyndication.com", "googleadservices.com",
            "popads.net", "popcash.net", "exoclick.com", "propellerads.",
            "adsterra.", "juicyads.", "trafficjunky.", "hilltopads.",
            "admaven.", "onclickalgo.", "clickadu.", "monetag.", "a-ads.com",
            "taboola.com", "outbrain.com", "mgid.com", "adskeeper."
        )
        return adKeywords.any { h.contains(it) }
    }

    private fun isAllowedPopupUrl(urlStr: String?): Boolean {
        if (urlStr.isNullOrBlank()) return false
        val uri = try { Uri.parse(urlStr) } catch (_: Exception) { return false }
        val scheme = uri.scheme?.lowercase() ?: return false
        if (scheme != "http" && scheme != "https") return false
        val host = uri.host?.lowercase() ?: return false
        if (isKnownAdHost(host)) return false

        val candidateBase = extractBaseDomain(urlStr)
        if (rootSiteBaseDomain.isEmpty() || candidateBase == rootSiteBaseDomain) return true

        // Allow essential OAuth login / CAPTCHA / checkout popups only
        val trustedAuthHosts = listOf(
            "accounts.google.com", "appleid.apple.com", "github.com",
            "discord.com", "login.microsoftonline.com", "challenges.cloudflare.com",
            "hcaptcha.com", "recaptcha.net", "checkout.stripe.com", "paypal.com"
        )
        return trustedAuthHosts.any { host == it || host.endsWith(".$it") }
    }

    @SuppressLint("SetJavaScriptEnabled")
    private fun createHardenedWebView(): WebView {
        val webView = WebView(this)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            databaseEnabled = true
            setSupportMultipleWindows(true)
            // 禁止网页脚本未经用户点击自动弹出新窗口（直接阻断后台自动弹广告）
            javaScriptCanOpenWindowsAutomatically = false
            cacheMode = WebSettings.LOAD_DEFAULT
            // 允许读取相册 content:// URI 以支持网页上传图片，同时禁止 file:// 越权访问
            allowContentAccess = true
            allowFileAccess = false
            mixedContentMode = WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE
            setSupportZoom(false)
        }
${antiCopyBlock}

        // JS 桥接：支持现代网页通过 blob: URL 下载 AI 生成图或文件
        webView.addJavascriptInterface(DownloadJsBridge(), "VaultDownloadBridge")

        // 完整下载监听：自动处理 https://、data:image/...、blob:... 图片与文件
        webView.setDownloadListener { url, userAgent, contentDisposition, mimeType, _ ->
            handleWebViewDownload(webView, url, userAgent, contentDisposition, mimeType)
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                filePathCallback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                pendingFileCallback?.onReceiveValue(null)
                pendingFileCallback = filePathCallback

                val acceptTypes = fileChooserParams?.acceptTypes
                    ?.map { it.trim() }
                    ?.filter { it.isNotEmpty() }
                    ?: emptyList()

                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    type = when {
                        acceptTypes.size == 1 && acceptTypes[0].contains("/") -> acceptTypes[0]
                        acceptTypes.any {
                            it.startsWith("image/", true) ||
                                it.equals(".jpg", true) ||
                                it.equals(".jpeg", true) ||
                                it.equals(".png", true) ||
                                it.equals(".webp", true)
                        } -> "image/*"
                        else -> "*/*"
                    }
                    if (acceptTypes.size > 1 && acceptTypes.all { it.contains("/") }) {
                        putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
                    }
                    if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }

                return try {
                    fileChooserLauncher.launch(Intent.createChooser(intent, "选择要上传的图片或文件"))
                    true
                } catch (_: Exception) {
                    pendingFileCallback?.onReceiveValue(null)
                    pendingFileCallback = null
                    Toast.makeText(this@SecureWebViewActivity, "无法打开文件选择器", Toast.LENGTH_SHORT).show()
                    false
                }
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                // 1) 非用户主动点击触发的广告弹窗：直接静音拦截，绝不影响原网页与 VPN！
                if (!isUserGesture) {
                    Toast.makeText(this@SecureWebViewActivity, "已拦截自动弹窗广告", Toast.LENGTH_SHORT).show()
                    return false
                }
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false

                // 2) 使用不可见的轻量探测 WebView 先行捕获弹窗目标域名：
                //    若跳往外站广告页 -> 直接销毁探测窗口，完全不覆盖、不打断父网页，也不影响代理！
                //    若属于同站正常页面或登录授权页 -> 再安全压入叠层显示！
                val probe = WebView(this@SecureWebViewActivity)
                var resolved = false
                val cleanupTimeout = Runnable {
                    if (!resolved) {
                        resolved = true
                        try {
                            probe.stopLoading()
                            probe.destroy()
                        } catch (_: Throwable) {
                        }
                    }
                }
                uiHandler.postDelayed(cleanupTimeout, 4000L)

                fun decidePopupUrl(popupUrl: String?) {
                    if (resolved) return
                    if (popupUrl.isNullOrBlank() || popupUrl == "about:blank") return
                    resolved = true
                    uiHandler.removeCallbacks(cleanupTimeout)
                    try {
                        probe.stopLoading()
                        probe.destroy()
                    } catch (_: Throwable) {
                    }

                    if (isAllowedPopupUrl(popupUrl)) {
                        val popup = createHardenedWebView()
                        pushWebViewLayer(popup)
                        popup.loadUrl(popupUrl)
                    } else {
                        Toast.makeText(
                            this@SecureWebViewActivity,
                            "已自动关闭外部广告页，不影响当前浏览",
                            Toast.LENGTH_SHORT
                        ).show()
                    }
                }

                probe.webViewClient = object : WebViewClient() {
                    override fun shouldOverrideUrlLoading(
                        v: WebView,
                        request: WebResourceRequest
                    ): Boolean {
                        decidePopupUrl(request.url?.toString())
                        return true
                    }

                    override fun onPageStarted(
                        v: WebView,
                        url: String?,
                        favicon: android.graphics.Bitmap?
                    ) {
                        decidePopupUrl(url)
                    }

                    override fun onRenderProcessGone(
                        v: WebView,
                        detail: RenderProcessGoneDetail
                    ): Boolean {
                        resolved = true
                        uiHandler.removeCallbacks(cleanupTimeout)
                        try { v.destroy() } catch (_: Throwable) {}
                        return true
                    }
                }

                transport.webView = probe
                resultMsg.sendToTarget()
                return true
            }

            override fun onCloseWindow(window: WebView?) {
                // 仅允许关闭子弹窗层；绝不允许网页脚本关闭主页面或退回封面！
                if (window != null && webViewStack.size > 1 && webViewStack.contains(window)) {
                    removeSpecificLayer(window)
                }
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val uri = request.url ?: return true
                val scheme = uri.scheme?.lowercase() ?: return true
                if (scheme != "http" && scheme != "https") {
                    // 静默阻断广告唤起外部 App (intent://, market://, tbopen:// 等)
                    return true
                }
                val host = uri.host?.lowercase() ?: ""
                if (request.isForMainFrame && isKnownAdHost(host)) {
                    Toast.makeText(
                        this@SecureWebViewActivity,
                        "已自动拦截广告页面跳转",
                        Toast.LENGTH_SHORT
                    ).show()
                    return true
                }
                if (request.isForMainFrame) {
                    view.loadUrl(uri.toString())
                    return true
                }
                return false
            }

            override fun onRenderProcessGone(
                view: WebView,
                detail: RenderProcessGoneDetail
            ): Boolean {
                // 关键修复：返回 true 防止渲染进程崩溃导致整个 App 进程被系统杀掉（从而断开 VPN 并退回首页）！
                if (webViewStack.size > 1 && webViewStack.contains(view)) {
                    removeSpecificLayer(view)
                    Toast.makeText(
                        this@SecureWebViewActivity,
                        "已自动关闭异常广告层，代理保持连接",
                        Toast.LENGTH_SHORT
                    ).show()
                    return true
                }

                val resumeUrl = view.url?.takeIf { it.startsWith("http", true) } ?: rootSiteUrl
                webViewStack.remove(view)
                webContainer.removeView(view)
                try { view.destroy() } catch (_: Throwable) {}

                val recovered = createHardenedWebView()
                pushWebViewLayer(recovered)
                recovered.loadUrl(resumeUrl)
                Toast.makeText(
                    this@SecureWebViewActivity,
                    "页面已自动防崩溃恢复，代理保持连接",
                    Toast.LENGTH_SHORT
                ).show()
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                val hardenJs = """
                    (function() {
                      var style = document.createElement('style');
                      style.innerHTML = 'body, p, span, div, a, h1, h2, h3 { -webkit-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; } input, textarea { -webkit-user-select: text !important; user-select: text !important; }';
                      document.head.appendChild(style);
                      ['copy', 'cut', 'contextmenu'].forEach(function(evt) {
                        document.addEventListener(evt, function(e) { e.preventDefault(); return false; }, true);
                      });
                    })();
                """.trimIndent()
                view.evaluateJavascript(hardenJs, null)
            }
        }
        return webView
    }

    private fun handleWebViewDownload(
        webView: WebView,
        url: String,
        userAgent: String,
        contentDisposition: String?,
        mimeType: String?
    ) {
        val guessedName = URLUtil.guessFileName(url, contentDisposition, mimeType)
            .ifBlank { "download_\${System.currentTimeMillis()}.png" }

        when {
            url.startsWith("blob:", true) -> {
                Toast.makeText(this, "正在保存图片/文件...", Toast.LENGTH_SHORT).show()
                val safeUrl = url.replace("\\\\", "\\\\\\\\").replace("'", "\\\\'")
                val safeName = guessedName.replace("\\\\", "\\\\\\\\").replace("'", "\\\\'")
                val js = """
                    (function() {
                      fetch('$safeUrl')
                        .then(function(r) { return r.blob(); })
                        .then(function(b) {
                          var reader = new FileReader();
                          reader.onloadend = function() {
                            VaultDownloadBridge.saveDataUri(reader.result, '$safeName', b.type || 'image/png');
                          };
                          reader.readAsDataURL(b);
                        })
                        .catch(function() {
                          VaultDownloadBridge.onDownloadError('无法读取网页缓存图片');
                        });
                    })();
                """.trimIndent()
                webView.evaluateJavascript(js, null)
            }

            url.startsWith("data:", true) -> {
                Toast.makeText(this, "正在保存图片...", Toast.LENGTH_SHORT).show()
                downloadExecutor.execute {
                    saveDataUriToDevice(url, guessedName, mimeType ?: "image/png")
                }
            }

            url.startsWith("http://", true) || url.startsWith("https://", true) -> {
                Toast.makeText(this, "正在通过安全通道下载：$guessedName", Toast.LENGTH_SHORT).show()
                val cookie = CookieManager.getInstance().getCookie(url)
                downloadExecutor.execute {
                    var conn: HttpURLConnection? = null
                    try {
                        val proxy = InAppProxyManager.getActiveJavaProxy()
                        conn = (URL(url).openConnection(proxy) as HttpURLConnection).apply {
                            connectTimeout = 15000
                            readTimeout = 30000
                            setRequestProperty("User-Agent", userAgent)
                            if (!cookie.isNullOrBlank()) setRequestProperty("Cookie", cookie)
                        }
                        val resolvedMime = conn.contentType?.substringBefore(";") ?: mimeType ?: "application/octet-stream"
                        val bytes = conn.inputStream.use { it.readBytes() }
                        saveBytesToDevice(bytes, guessedName, resolvedMime)
                    } catch (e: Exception) {
                        runOnUiThread {
                            Toast.makeText(this, "下载失败：\${e.message}", Toast.LENGTH_LONG).show()
                        }
                    } finally {
                        conn?.disconnect()
                    }
                }
            }
        }
    }

    inner class DownloadJsBridge {
        @JavascriptInterface
        fun saveDataUri(dataUri: String, filename: String, mimeType: String) {
            downloadExecutor.execute {
                saveDataUriToDevice(dataUri, filename, mimeType)
            }
        }

        @JavascriptInterface
        fun onDownloadError(msg: String) {
            runOnUiThread {
                Toast.makeText(this@SecureWebViewActivity, "下载失败：$msg", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun saveDataUriToDevice(dataUri: String, filename: String, fallbackMime: String) {
        try {
            val commaIdx = dataUri.indexOf(',')
            if (commaIdx <= 0) throw IllegalArgumentException("无效图片数据")
            val header = dataUri.substring(0, commaIdx)
            val mime = Regex("data:([^;]+)").find(header)?.groupValues?.getOrNull(1) ?: fallbackMime
            val b64 = dataUri.substring(commaIdx + 1)
            val bytes = Base64.decode(b64, Base64.DEFAULT)
            saveBytesToDevice(bytes, filename, mime)
        } catch (e: Exception) {
            runOnUiThread {
                Toast.makeText(this, "保存失败：\${e.message}", Toast.LENGTH_SHORT).show()
            }
        }
    }

    private fun saveBytesToDevice(bytes: ByteArray, rawFilename: String, mimeType: String) {
        val isImage = mimeType.startsWith("image/", true)
        val extFromMime = when {
            mimeType.contains("png", true) -> "png"
            mimeType.contains("webp", true) -> "webp"
            mimeType.contains("gif", true) -> "gif"
            mimeType.contains("jpeg", true) || mimeType.contains("jpg", true) -> "jpg"
            else -> ""
        }
        val finalName = if (rawFilename.contains(".")) {
            rawFilename
        } else if (extFromMime.isNotEmpty()) {
            "$rawFilename.$extFromMime"
        } else {
            rawFilename
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                val values = ContentValues().apply {
                    put(MediaStore.MediaColumns.DISPLAY_NAME, finalName)
                    put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                    put(
                        MediaStore.MediaColumns.RELATIVE_PATH,
                        if (isImage) Environment.DIRECTORY_PICTURES + "/${escapeKotlinString(appLabel)}"
                        else Environment.DIRECTORY_DOWNLOADS + "/${escapeKotlinString(appLabel)}"
                    )
                }
                val collection = if (isImage) {
                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI
                } else {
                    MediaStore.Downloads.EXTERNAL_CONTENT_URI
                }
                val itemUri = contentResolver.insert(collection, values)
                    ?: throw IllegalStateException("无法创建系统媒体文件")
                contentResolver.openOutputStream(itemUri)?.use { it.write(bytes) }
            } else {
                val dir = Environment.getExternalStoragePublicDirectory(
                    if (isImage) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_DOWNLOADS
                )
                if (!dir.exists()) dir.mkdirs()
                FileOutputStream(File(dir, finalName)).use { it.write(bytes) }
            }

            runOnUiThread {
                val destLabel = if (isImage) "手机相册" else "下载目录"
                Toast.makeText(this, "已保存到$destLabel：$finalName", Toast.LENGTH_LONG).show()
            }
        } catch (e: Exception) {
            runOnUiThread {
                Toast.makeText(this, "写入手机存储失败：\${e.message}", Toast.LENGTH_LONG).show()
            }
        }
    }

    private fun pushWebViewLayer(webView: WebView) {
        webViewStack.push(webView)
        webContainer.addView(
            webView,
            FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT
            )
        )
        updateHeaderTitle()
    }

    private fun handleBackOneStep() {
        val top = webViewStack.peek()
        if (top != null && top.canGoBack()) {
            top.goBack()
        } else {
            closeTopLayer()
        }
    }

    private fun removeSpecificLayer(target: WebView) {
        if (webViewStack.remove(target)) {
            webContainer.removeView(target)
            try {
                target.stopLoading()
                target.destroy()
            } catch (_: Throwable) {
            }
            updateHeaderTitle()
        }
    }

    private fun closeTopLayer() {
        if (webViewStack.size > 1) {
            val top = webViewStack.pop()
            webContainer.removeView(top)
            try {
                top.stopLoading()
                top.destroy()
            } catch (_: Throwable) {
            }
            updateHeaderTitle()
        } else {
            finish()
        }
    }

    private fun updateHeaderTitle() {
        titleView.text = if (webViewStack.size > 1) {
            "$rootSiteTitle（第\${webViewStack.size}层）"
        } else {
            rootSiteTitle
        }
    }

    override fun onDestroy() {
        expiryRunnable?.let { uiHandler.removeCallbacks(it) }
        expiryRunnable = null
        pendingFileCallback?.onReceiveValue(null)
        pendingFileCallback = null
        while (webViewStack.isNotEmpty()) {
            val wv = webViewStack.pop()
            webContainer.removeView(wv)
            try { wv.destroy() } catch (_: Throwable) {}
        }
        super.onDestroy()
    }
}
`
  );

  // 3.6 Complete Jetpack Compose MainActivity.kt with REAL async proxy connection feedback, kernel detection & real error reporting!
  root.file(
    `${baseJava}/MainActivity.kt`,
    `package ${pkg}

import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Image
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.automirrored.filled.KeyboardArrowRight
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.asImageBitmap
import androidx.compose.ui.graphics.vector.ImageVector
import androidx.compose.ui.layout.ContentScale
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import ${pkg}.proxy.ImportedProxyNode
import ${pkg}.proxy.InAppProxyManager
import ${pkg}.security.*
import ${pkg}.ui.SecureWebViewActivity

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val vaultConfig = ConfigDecryptor.loadConfig(applicationContext)
        setContent {
            MaterialTheme(
                colorScheme = lightColorScheme(
                    primary = Color(0xFF1D4ED8),
                    background = Color(0xFFF6F7F9),
                    surface = Color.White
                )
            ) {
                VaultAppRoot(vaultConfig)
            }
        }
    }
}

private fun iconForKey(key: String): ImageVector = when (key) {
    "sparkles" -> Icons.Filled.AutoAwesome
    "shopping" -> Icons.Filled.ShoppingBag
    "globe" -> Icons.Filled.Public
    "video" -> Icons.Filled.PlayCircle
    else -> Icons.Filled.Apps
}

private fun presetGradient(preset: String): List<Color> = when (preset) {
    "slate-amber" -> listOf(Color(0xFF1C1917), Color(0xFF44403C))
    "graphite-emerald" -> listOf(Color(0xFF0F172A), Color(0xFF065F46))
    "midnight-indigo" -> listOf(Color(0xFF111827), Color(0xFF312E81))
    "charcoal-rose" -> listOf(Color(0xFF18181B), Color(0xFF4C1D3D))
    "deep-teal" -> listOf(Color(0xFF0F172A), Color(0xFF115E59))
    else -> listOf(Color(0xFF0F172A), Color(0xFF1E3A8A))
}

private fun copyToClipboard(context: Context, label: String, text: String) {
    val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    cm.setPrimaryClip(ClipData.newPlainText(label, text))
    Toast.makeText(context, "已复制：$label", Toast.LENGTH_SHORT).show()
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun VaultAppRoot(config: VaultConfig) {
    val context = LocalContext.current
    val deviceCode = remember { OfflineLicenseVerifier.getDeviceSecurityCode(context) }
    val accountPair = remember { OfflineLicenseVerifier.getOrCreateRandomAccount(context) }
    val hasKernel = remember { InAppProxyManager.hasXrayKernel() }

    var activeTab by remember { mutableStateOf(config.categories.firstOrNull()?.id ?: "profile") }
    var unlockedIds by remember { mutableStateOf(OfflineLicenseVerifier.getUnlockedCategoryIds(context)) }
    var proxyNodes by remember { mutableStateOf(InAppProxyManager.loadNodes(context)) }
    var activeNodeId by remember { mutableStateOf(InAppProxyManager.getActiveNodeId(context)) }
    var isProxyConnected by remember { mutableStateOf(InAppProxyManager.isConnected) }
    var isProxyConnecting by remember { mutableStateOf(false) }
    var isTestingNodes by remember { mutableStateOf(false) }
    var proxyLatencyMs by remember { mutableStateOf(InAppProxyManager.lastLatencyMs) }
    var proxyStatusNotice by remember { mutableStateOf<String?>(null) }

    var pendingActivationSite by remember { mutableStateOf<SiteModel?>(null) }
    var showQuickActivateDialog by remember { mutableStateOf(false) }
    var activationInput by remember { mutableStateOf("") }
    var activationError by remember { mutableStateOf<String?>(null) }
    var showDeviceCodeInDialog by remember { mutableStateOf(false) }

    var profileView by remember { mutableStateOf("home") }
    var selectedTutCatId by remember { mutableStateOf(config.categories.firstOrNull()?.id ?: "cat_1") }
    var selectedTutSite by remember { mutableStateOf<SiteModel?>(null) }
    var showQrDialog by remember { mutableStateOf(false) }

    // Refresh unlock states periodically so 10-minute trials expire accurately
    LaunchedEffect(Unit) {
        while (true) {
            kotlinx.coroutines.delay(15_000L)
            unlockedIds = OfflineLicenseVerifier.getUnlockedCategoryIds(context)
        }
    }

    fun launchSite(site: SiteModel) {
        val freshUnlocked = OfflineLicenseVerifier.getUnlockedCategoryIds(context)
        unlockedIds = freshUnlocked
        if (!freshUnlocked.contains(site.categoryId)) {
            activationInput = ""
            activationError = null
            showDeviceCodeInDialog = false
            pendingActivationSite = site
            return
        }
        val expireAtMs = OfflineLicenseVerifier.getCategoryExpiryMs(context, site.categoryId)
        val intent = Intent(context, SecureWebViewActivity::class.java).apply {
            putExtra("EXTRA_SITE_TITLE", site.title)
            putExtra("EXTRA_TARGET_URL", site.targetUrl)
            putExtra("EXTRA_EXPIRE_AT_MS", expireAtMs)
        }
        context.startActivity(intent)
    }

    fun startRealConnect(targetNode: ImportedProxyNode?) {
        if (isProxyConnecting) return
        isProxyConnecting = true
        proxyStatusNotice = "正在建立隧道并实测海外连通性..."
        InAppProxyManager.connectAsync(context, targetNode) { res ->
            isProxyConnecting = false
            isProxyConnected = res.success
            proxyLatencyMs = res.latencyMs
            proxyStatusNotice = res.message
            Toast.makeText(context, res.message, Toast.LENGTH_LONG).show()
        }
    }

    fun runConnectivityTest() {
        if (isTestingNodes) return
        isTestingNodes = true
        proxyStatusNotice = "正在并发测试所有节点与当前通道延迟..."
        InAppProxyManager.testAllNodesLatencyAsync(context) { updatedNodes, activeMs, summary ->
            isTestingNodes = false
            proxyNodes = updatedNodes
            if (activeMs > 0) {
                proxyLatencyMs = activeMs
            }
            proxyStatusNotice = summary
            Toast.makeText(context, summary, Toast.LENGTH_LONG).show()
        }
    }

    Scaffold(
        containerColor = Color(0xFFF6F7F9),
        bottomBar = {
            NavigationBar(containerColor = Color.White, tonalElevation = 0.dp) {
                config.categories.take(4).forEach { cat ->
                    NavigationBarItem(
                        selected = activeTab == cat.id,
                        onClick = { activeTab = cat.id },
                        icon = { Icon(iconForKey(cat.icon), contentDescription = cat.dockLabel) },
                        label = {
                            Text(
                                text = cat.dockLabel,
                                fontSize = 11.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                    )
                }
                NavigationBarItem(
                    selected = activeTab == "profile",
                    onClick = {
                        activeTab = "profile"
                        profileView = "home"
                    },
                    icon = { Icon(Icons.Filled.Person, contentDescription = "我的") },
                    label = { Text("我的", fontSize = 11.sp, maxLines = 1) }
                )
            }
        }
    ) { innerPadding ->
        Box(modifier = Modifier.fillMaxSize().padding(innerPadding)) {
            if (activeTab != "profile") {
                val category = config.categories.find { it.id == activeTab }
                val sites = remember(config.sites, activeTab) {
                    config.sites.filter { it.categoryId == activeTab }.sortedBy { it.order }
                }

                Column(modifier = Modifier.fillMaxSize()) {
                    TopAppBar(
                        colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
                        title = {
                            Text(
                                text = category?.fullName ?: config.appName,
                                fontSize = 17.sp,
                                fontWeight = FontWeight.SemiBold,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        },
                        actions = {
                            TextButton(onClick = {
                                activeTab = "profile"
                                profileView = "network"
                            }) {
                                Text(
                                    text = when {
                                        isProxyConnecting -> "测速连接中..."
                                        isProxyConnected && proxyLatencyMs > 0 -> "已连 \${proxyLatencyMs}ms"
                                        isProxyConnected -> "节点已连"
                                        else -> "未连节点"
                                    },
                                    color = if (isProxyConnected) Color(0xFF047857) else Color(0xFF64748B),
                                    fontSize = 12.sp
                                )
                            }
                        }
                    )

                    LazyColumn(
                        modifier = Modifier.fillMaxSize(),
                        contentPadding = PaddingValues(horizontal = 14.dp, vertical = 12.dp),
                        verticalArrangement = Arrangement.spacedBy(10.dp)
                    ) {
                        itemsIndexed(sites) { idx, site ->
                            LargeSiteCoverBanner(
                                site = site,
                                index = idx,
                                onClick = {
                                    launchSite(site)
                                }
                            )
                        }
                    }
                }
            } else {
                when (profileView) {
                    "home" -> ProfileHomeScreen(
                        config = config,
                        accountId = accountPair.first,
                        nickname = accountPair.second,
                        deviceCode = deviceCode,
                        isProxyConnected = isProxyConnected,
                        isProxyConnecting = isProxyConnecting,
                        proxyLatencyMs = proxyLatencyMs,
                        nodeCount = proxyNodes.size,
                        unlockedCount = unlockedIds.size,
                        onToggleProxy = {
                            if (isProxyConnected) {
                                InAppProxyManager.disconnect {
                                    isProxyConnected = false
                                    proxyLatencyMs = -1
                                    proxyStatusNotice = "已断开应用内代理"
                                }
                            } else {
                                val current = proxyNodes.find { it.id == activeNodeId } ?: proxyNodes.firstOrNull()
                                startRealConnect(current)
                            }
                        },
                        onOpenNetwork = { profileView = "network" },
                        onOpenTutorials = { profileView = "tut_cats" },
                        onOpenActivate = {
                            activationInput = ""
                            activationError = null
                            showDeviceCodeInDialog = false
                            showQuickActivateDialog = true
                        },
                        onOpenQr = { showQrDialog = true }
                    )

                    "network" -> NetworkNodesScreen(
                        nodes = proxyNodes,
                        activeNodeId = activeNodeId,
                        isConnected = isProxyConnected,
                        isConnecting = isProxyConnecting,
                        isTestingNodes = isTestingNodes,
                        latencyMs = proxyLatencyMs,
                        hasXrayKernel = hasKernel,
                        statusNotice = proxyStatusNotice,
                        onBack = { profileView = "home" },
                        onTestConnectivity = { runConnectivityTest() },
                        onImport = { raw ->
                            proxyStatusNotice = "正在校验节点链接..."
                            InAppProxyManager.importNodesAsync(context, raw) { res ->
                                proxyNodes = InAppProxyManager.loadNodes(context)
                                activeNodeId = InAppProxyManager.getActiveNodeId(context)
                                proxyStatusNotice = res.message
                                Toast.makeText(context, res.message, Toast.LENGTH_LONG).show()
                            }
                        },
                        onSelectNode = { node ->
                            InAppProxyManager.setActiveNodeId(context, node.id)
                            activeNodeId = node.id
                            startRealConnect(node)
                        },
                        onDeleteNode = { node ->
                            InAppProxyManager.deleteNode(context, node.id)
                            proxyNodes = InAppProxyManager.loadNodes(context)
                            activeNodeId = InAppProxyManager.getActiveNodeId(context)
                        },
                        onToggleConnect = {
                            if (isProxyConnected) {
                                InAppProxyManager.disconnect {
                                    isProxyConnected = false
                                    proxyLatencyMs = -1
                                    proxyStatusNotice = "已断开应用内代理"
                                }
                            } else {
                                val cur = proxyNodes.find { it.id == activeNodeId } ?: proxyNodes.firstOrNull()
                                startRealConnect(cur)
                            }
                        }
                    )

                    "tut_cats" -> TutorialCategoriesScreen(
                        categories = config.categories,
                        sites = config.sites,
                        onBack = { profileView = "home" },
                        onSelectCategory = { catId ->
                            selectedTutCatId = catId
                            profileView = "tut_sites"
                        }
                    )

                    "tut_sites" -> TutorialSitesScreen(
                        category = config.categories.find { it.id == selectedTutCatId },
                        sites = config.sites.filter { it.categoryId == selectedTutCatId }.sortedBy { it.order },
                        onBack = { profileView = "tut_cats" },
                        onSelectSite = { site ->
                            selectedTutSite = site
                            profileView = "tut_detail"
                        }
                    )

                    "tut_detail" -> TutorialImageViewerScreen(
                        site = selectedTutSite,
                        onBack = { profileView = "tut_sites" }
                    )
                }
            }
        }
    }

    if (pendingActivationSite != null || showQuickActivateDialog) {
        val targetSite = pendingActivationSite
        val catName = targetSite?.let { s -> config.categories.find { it.id == s.categoryId }?.fullName } ?: "软件板块"
        AlertDialog(
            onDismissRequest = {
                pendingActivationSite = null
                showQuickActivateDialog = false
            },
            title = {
                Text(
                    if (targetSite != null) "输入密钥解锁「$catName」" else "输入授权密钥",
                    fontSize = 16.sp,
                    fontWeight = FontWeight.SemiBold
                )
            },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    if (targetSite != null) {
                        Text("目标网站：\${targetSite.title}", fontSize = 13.sp, color = Color(0xFF475569))
                    }
                    Text(
                        "直接输入管理员发给你的 16 位授权密钥即可解锁（支持 10 分钟体验 / 月卡 / 年卡 / 永久）。",
                        fontSize = 12.sp,
                        color = Color(0xFF64748B)
                    )

                    OutlinedTextField(
                        value = activationInput,
                        onValueChange = { activationInput = it.uppercase() },
                        label = { Text("输入 16 位授权密钥") },
                        placeholder = { Text("例如 XXXX-XXXX-XXXX-XXXX", fontSize = 12.sp) },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    activationError?.let { err ->
                        Text(err, color = Color(0xFFDC2626), fontSize = 12.sp)
                    }

                    TextButton(
                        onClick = { showDeviceCodeInDialog = !showDeviceCodeInDialog },
                        contentPadding = PaddingValues(0.dp)
                    ) {
                        Text(
                            if (showDeviceCodeInDialog) "收起本机设备码 ▴" else "需要一机一码？查看本机设备码 ▾",
                            fontSize = 12.sp,
                            color = Color(0xFF64748B)
                        )
                    }

                    if (showDeviceCodeInDialog) {
                        Surface(
                            shape = RoundedCornerShape(10.dp),
                            color = Color(0xFFF1F5F9),
                            modifier = Modifier.fillMaxWidth()
                        ) {
                            Row(
                                modifier = Modifier.padding(10.dp),
                                horizontalArrangement = Arrangement.SpaceBetween,
                                verticalAlignment = Alignment.CenterVertically
                            ) {
                                Column {
                                    Text("本机设备码（仅一机一码需要）", fontSize = 10.5.sp, color = Color(0xFF64748B))
                                    Text(
                                        deviceCode,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold,
                                        fontSize = 13.sp
                                    )
                                }
                                TextButton(onClick = { copyToClipboard(context, "设备安全码", deviceCode) }) {
                                    Text("复制", fontSize = 12.sp)
                                }
                            }
                        }
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val res = OfflineLicenseVerifier.activateAndSave(context, activationInput)
                    if (res.valid) {
                        unlockedIds = OfflineLicenseVerifier.getUnlockedCategoryIds(context)
                        Toast.makeText(context, res.message, Toast.LENGTH_LONG).show()
                        if (targetSite != null) {
                            if (unlockedIds.contains(targetSite.categoryId)) {
                                pendingActivationSite = null
                                showQuickActivateDialog = false
                                launchSite(targetSite)
                            } else {
                                activationError = "密钥已激活（\${res.durationLabel}），但不包含当前点击的板块权限"
                            }
                        } else {
                            showQuickActivateDialog = false
                        }
                    } else {
                        activationError = res.message
                    }
                }) {
                    Text(if (targetSite != null) "验证并进入" else "立即激活")
                }
            },
            dismissButton = {
                TextButton(onClick = {
                    pendingActivationSite = null
                    showQuickActivateDialog = false
                }) { Text("取消") }
            }
        )
    }

    if (showQrDialog && config.contact.enabled) {
        val qrBitmap = remember(config.contact.qrAsset) {
            ConfigDecryptor.loadAssetBitmap(context, config.contact.qrAsset)
        }
        AlertDialog(
            onDismissRequest = { showQrDialog = false },
            title = { Text(config.contact.sectionTitle, fontSize = 16.sp, fontWeight = FontWeight.SemiBold) },
            text = {
                Column(
                    horizontalAlignment = Alignment.CenterHorizontally,
                    verticalArrangement = Arrangement.spacedBy(10.dp),
                    modifier = Modifier.fillMaxWidth()
                ) {
                    if (qrBitmap != null) {
                        Image(
                            bitmap = qrBitmap.asImageBitmap(),
                            contentDescription = "联系二维码",
                            contentScale = ContentScale.Fit,
                            modifier = Modifier.size(210.dp).clip(RoundedCornerShape(12.dp))
                        )
                    } else {
                        Text("未上传二维码图片", color = Color(0xFF64748B), fontSize = 13.sp)
                    }
                    Text(config.contact.contactLabel, fontSize = 12.sp, color = Color(0xFF64748B))
                    Text(
                        config.contact.contactValue,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        fontSize = 15.sp
                    )
                    if (config.contact.note.isNotBlank()) {
                        Text(config.contact.note, fontSize = 12.sp, color = Color(0xFF475569))
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    copyToClipboard(context, config.contact.contactLabel, config.contact.contactValue)
                }) { Text("复制联系方式") }
            },
            dismissButton = {
                TextButton(onClick = { showQrDialog = false }) { Text("关闭") }
            }
        )
    }
}

@Composable
fun LargeSiteCoverBanner(
    site: SiteModel,
    index: Int,
    actionHint: String? = null,
    onClick: () -> Unit
) {
    val context = LocalContext.current
    val bitmap = remember(site.coverAsset) { ConfigDecryptor.loadAssetBitmap(context, site.coverAsset) }

    Box(
        modifier = Modifier
            .fillMaxWidth()
            .height(106.dp)
            .clip(RoundedCornerShape(16.dp))
            .background(Brush.linearGradient(presetGradient(site.coverPreset)))
            .clickable(onClick = onClick)
    ) {
        if (bitmap != null) {
            Image(
                bitmap = bitmap.asImageBitmap(),
                contentDescription = site.title,
                contentScale = ContentScale.Crop,
                modifier = Modifier.fillMaxSize()
            )
        }
        Box(
            modifier = Modifier
                .fillMaxSize()
                .background(
                    Brush.verticalGradient(
                        listOf(Color(0x28000000), Color(0x88000000), Color(0xD6000000))
                    )
                )
        )
        Column(
            modifier = Modifier.fillMaxSize().padding(horizontal = 16.dp, vertical = 12.dp),
            verticalArrangement = Arrangement.SpaceBetween
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically
            ) {
                Text(
                    text = (index + 1).toString().padStart(2, '0'),
                    color = Color.White.copy(alpha = 0.72f),
                    fontFamily = FontFamily.Monospace,
                    fontSize = 11.sp
                )
                if (actionHint != null) {
                    Text(actionHint, color = Color.White.copy(alpha = 0.85f), fontSize = 11.sp)
                } else {
                    Icon(
                        Icons.AutoMirrored.Filled.KeyboardArrowRight,
                        contentDescription = null,
                        tint = Color.White.copy(alpha = 0.7f),
                        modifier = Modifier.size(18.dp)
                    )
                }
            }
            Column {
                Text(
                    text = site.title,
                    color = Color.White,
                    fontSize = 15.sp,
                    fontWeight = FontWeight.SemiBold,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
                Text(
                    text = site.subtitle,
                    color = Color.White.copy(alpha = 0.78f),
                    fontSize = 12.sp,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun ProfileHomeScreen(
    config: VaultConfig,
    accountId: String,
    nickname: String,
    deviceCode: String,
    isProxyConnected: Boolean,
    isProxyConnecting: Boolean,
    proxyLatencyMs: Int,
    nodeCount: Int,
    unlockedCount: Int,
    onToggleProxy: () -> Unit,
    onOpenNetwork: () -> Unit,
    onOpenTutorials: () -> Unit,
    onOpenActivate: () -> Unit,
    onOpenQr: () -> Unit
) {
    val context = LocalContext.current
    var showDevCode by remember { mutableStateOf(false) }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
            title = { Text("我的", fontSize = 17.sp, fontWeight = FontWeight.SemiBold) }
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .verticalScroll(rememberScrollState())
                .padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Box(
                                modifier = Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFF0F172A)),
                                contentAlignment = Alignment.Center
                            ) {
                                Text(nickname.takeLast(2), color = Color.White, fontWeight = FontWeight.Bold)
                            }
                            Column {
                                Text(nickname, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                                Text("已解锁 $unlockedCount / \${config.categories.size} 板块 · $accountId", fontSize = 12.sp, color = Color(0xFF64748B))
                            }
                        }
                        Button(
                            onClick = onOpenActivate,
                            contentPadding = PaddingValues(horizontal = 12.dp, vertical = 6.dp)
                        ) {
                            Text("输入密钥", fontSize = 12.sp)
                        }
                    }
                    HorizontalDivider(color = Color(0xFFF1F5F9))
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable { showDevCode = !showDevCode },
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text(
                            if (showDevCode) "收起本机设备码" else "查看本机设备码（通用密钥无需复制）",
                            fontSize = 12.sp,
                            color = Color(0xFF64748B)
                        )
                        Text(if (showDevCode) "▴" else "▾", fontSize = 12.sp, color = Color(0xFF94A3B8))
                    }
                    if (showDevCode) {
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(Color(0xFFF8FAFC))
                                .padding(horizontal = 12.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(deviceCode, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 13.sp)
                            TextButton(onClick = { copyToClipboard(context, "设备安全码", deviceCode) }) {
                                Text("复制", fontSize = 12.sp)
                            }
                        }
                    }
                }
            }

            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("网络连接", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text(
                                text = when {
                                    isProxyConnecting -> "正在实测节点连通性..."
                                    isProxyConnected && proxyLatencyMs > 0 -> "已真连接 · 实测 \${proxyLatencyMs}ms"
                                    else -> "仅应用内代理（共 $nodeCount 个节点）"
                                },
                                fontSize = 12.sp,
                                color = if (isProxyConnected) Color(0xFF047857) else Color(0xFF64748B)
                            )
                        }
                        Button(
                            enabled = !isProxyConnecting,
                            onClick = onToggleProxy,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (isProxyConnected) Color(0xFF059669) else Color(0xFF0F172A)
                            )
                        ) {
                            Text(
                                when {
                                    isProxyConnecting -> "连接中"
                                    isProxyConnected -> "断开"
                                    else -> "连接"
                                },
                                fontSize = 12.sp
                            )
                        }
                    }
                    HorizontalDivider(color = Color(0xFFF1F5F9))
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable(onClick = onOpenNetwork).padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("导入节点、国家测速与连通性测试", fontSize = 13.sp, color = Color(0xFF334155))
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8))
                    }
                }
            }

            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.fillMaxWidth().clickable(onClick = onOpenTutorials).padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text("学习教程", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                        Text("按 4 大分类查看各网站图片介绍 · 已解锁 $unlockedCount / \${config.categories.size} 板块", fontSize = 12.sp, color = Color(0xFF64748B))
                    }
                    Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8))
                }
            }

            if (config.contact.enabled) {
                val qrBmp = remember(config.contact.qrAsset) {
                    ConfigDecryptor.loadAssetBitmap(context, config.contact.qrAsset)
                }
                Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                    Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Text(config.contact.sectionTitle, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            TextButton(onClick = onOpenQr) { Text("放大二维码", fontSize = 12.sp) }
                        }
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                            Box(
                                modifier = Modifier
                                    .size(76.dp)
                                    .clip(RoundedCornerShape(10.dp))
                                    .border(1.dp, Color(0xFFE2E8F0), RoundedCornerShape(10.dp))
                                    .clickable(onClick = onOpenQr),
                                contentAlignment = Alignment.Center
                            ) {
                                if (qrBmp != null) {
                                    Image(bitmap = qrBmp.asImageBitmap(), contentDescription = "二维码", modifier = Modifier.fillMaxSize().padding(4.dp))
                                } else {
                                    Icon(Icons.Filled.QrCode2, contentDescription = null, modifier = Modifier.size(40.dp), tint = Color(0xFF475569))
                                }
                            }
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                                Text(config.contact.contactLabel, fontSize = 12.sp, color = Color(0xFF64748B))
                                Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                                    Text(config.contact.contactValue, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                                    Text(
                                        "复制",
                                        color = Color(0xFF1D4ED8),
                                        fontSize = 12.sp,
                                        modifier = Modifier.clickable {
                                            copyToClipboard(context, config.contact.contactLabel, config.contact.contactValue)
                                        }
                                    )
                                }
                                if (config.contact.note.isNotBlank()) {
                                    Text(config.contact.note, fontSize = 11.sp, color = Color(0xFF64748B), lineHeight = 16.sp)
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun NetworkNodesScreen(
    nodes: List<ImportedProxyNode>,
    activeNodeId: String?,
    isConnected: Boolean,
    isConnecting: Boolean,
    isTestingNodes: Boolean,
    latencyMs: Int,
    hasXrayKernel: Boolean,
    statusNotice: String?,
    onBack: () -> Unit,
    onTestConnectivity: () -> Unit,
    onImport: (String) -> Unit,
    onSelectNode: (ImportedProxyNode) -> Unit,
    onDeleteNode: (ImportedProxyNode) -> Unit,
    onToggleConnect: () -> Unit
) {
    var inputUri by remember { mutableStateOf("") }
    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") } },
            title = { Text("网络连接 · 测速与节点", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) },
            actions = {
                TextButton(
                    enabled = !isTestingNodes && nodes.isNotEmpty(),
                    onClick = onTestConnectivity
                ) {
                    Text(
                        if (isTestingNodes) "测速中..." else "连通性测试",
                        fontSize = 13.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = if (isTestingNodes) Color(0xFF94A3B8) else Color(0xFF1D4ED8)
                    )
                }
            }
        )
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            // Honest Xray kernel detection banner
            Surface(
                shape = RoundedCornerShape(14.dp),
                color = if (hasXrayKernel) Color(0xFFECFDF5) else Color(0xFFFFFBEB),
                modifier = Modifier.fillMaxWidth()
            ) {
                Column(modifier = Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = if (hasXrayKernel) "Xray 底层代理内核已就绪 (libv2ray.aar)" else "未检测到 Xray 内核 (libv2ray.aar)",
                        fontWeight = FontWeight.SemiBold,
                        fontSize = 13.sp,
                        color = if (hasXrayKernel) Color(0xFF065F46) else Color(0xFF92400E)
                    )
                    Text(
                        text = if (hasXrayKernel) {
                            "支持真连 vless / vmess / trojan / ss / http / socks5 节点，仅对本应用内网页生效。"
                        } else {
                            "当前仅支持 http:// 与 socks5:// 代理。如需连接 vless/vmess/trojan/ss，请在电脑打包前运行「1-双击自动下载代理内核(libv2ray.aar).bat」并重新打包 APK。"
                        },
                        fontSize = 11.5.sp,
                        color = if (hasXrayKernel) Color(0xFF047857) else Color(0xFFB45309)
                    )
                }
            }

            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(
                                when {
                                    isConnecting -> "正在握手并实测连通性..."
                                    isConnected && latencyMs > 0 -> "已真连接 · 延迟 \${latencyMs}ms"
                                    isConnected -> "应用内代理已连接"
                                    else -> "应用内代理未连接"
                                },
                                fontWeight = FontWeight.SemiBold
                            )
                            Text("仅本软件内生效，测通海外才显示已连接", fontSize = 12.sp, color = Color(0xFF64748B))
                        }
                        if (isConnecting) {
                            CircularProgressIndicator(modifier = Modifier.size(24.dp), strokeWidth = 2.5.dp)
                        } else {
                            Switch(checked = isConnected, onCheckedChange = { onToggleConnect() })
                        }
                    }

                    HorizontalDivider(color = Color(0xFFF1F5F9))

                    OutlinedButton(
                        enabled = !isTestingNodes && nodes.isNotEmpty(),
                        onClick = onTestConnectivity,
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        if (isTestingNodes) {
                            CircularProgressIndicator(modifier = Modifier.size(16.dp), strokeWidth = 2.dp)
                            Spacer(modifier = Modifier.width(8.dp))
                            Text("正在并发测试所有国家节点延迟...", fontSize = 13.sp)
                        } else {
                            Icon(Icons.Filled.Speed, contentDescription = null, modifier = Modifier.size(17.dp))
                            Spacer(modifier = Modifier.width(6.dp))
                            Text("一键连通性测试 & 国家延迟排序（共 \${nodes.size} 个节点）", fontSize = 13.sp)
                        }
                    }
                }
            }

            if (!statusNotice.isNullOrBlank()) {
                Surface(shape = RoundedCornerShape(12.dp), color = Color(0xFFEFF6FF), modifier = Modifier.fillMaxWidth()) {
                    Text(statusNotice, modifier = Modifier.padding(12.dp), fontSize = 12.sp, color = Color(0xFF1E3A8A))
                }
            }

            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("导入有效节点或订阅链接", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    OutlinedTextField(
                        value = inputUri,
                        onValueChange = { inputUri = it },
                        placeholder = { Text("粘贴 vless:// / vmess:// / trojan:// / ss:// / http:// 或订阅地址", fontSize = 12.sp) },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            onImport(inputUri)
                            inputUri = ""
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("严格校验并导入节点") }
                }
            }

            if (nodes.isNotEmpty()) {
                Text(
                    "国家节点列表（点击任意节点立即连接 · 绿色为低延迟）",
                    fontSize = 12.sp,
                    color = Color(0xFF64748B),
                    modifier = Modifier.padding(horizontal = 4.dp)
                )
            }

            nodes.forEach { node ->
                val selected = node.id == activeNodeId
                val latencyBg = when {
                    node.latencyMs in 1..150 -> Color(0xFFECFDF5)
                    node.latencyMs in 151..350 -> Color(0xFFFFFBEB)
                    node.latencyMs == 0 || node.latencyMs > 350 -> Color(0xFFFEF2F2)
                    else -> Color(0xFFF1F5F9)
                }
                val latencyColor = when {
                    node.latencyMs in 1..150 -> Color(0xFF047857)
                    node.latencyMs in 151..350 -> Color(0xFFB45309)
                    node.latencyMs == 0 || node.latencyMs > 350 -> Color(0xFFDC2626)
                    else -> Color(0xFF64748B)
                }
                val latencyText = when {
                    node.latencyMs > 0 -> "\${node.latencyMs}ms"
                    node.latencyMs == 0 -> "超时"
                    else -> "未测速"
                }

                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = if (selected) Color(0xFFEFF6FF) else Color.White,
                    modifier = Modifier
                        .fillMaxWidth()
                        .border(
                            width = if (selected) 1.5.dp else 0.5.dp,
                            color = if (selected) Color(0xFF3B82F6) else Color(0xFFE2E8F0),
                            shape = RoundedCornerShape(14.dp)
                        )
                        .clickable { onSelectNode(node) }
                ) {
                    Row(
                        modifier = Modifier.padding(horizontal = 14.dp, vertical = 12.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(3.dp)) {
                            Row(
                                verticalAlignment = Alignment.CenterVertically,
                                horizontalArrangement = Arrangement.spacedBy(6.dp)
                            ) {
                                Text(
                                    node.regionLabel.ifBlank { "🌐 海外节点" },
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.SemiBold,
                                    color = Color(0xFF1E40AF)
                                )
                                if (selected && isConnected) {
                                    Text(
                                        "· 已连接",
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = Color(0xFF047857)
                                    )
                                }
                            }
                            Text(
                                node.name,
                                fontWeight = FontWeight.SemiBold,
                                fontSize = 14.sp,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                            Text(
                                "\${node.protocol} · \${node.server}:\${node.port}",
                                fontSize = 11.sp,
                                color = Color(0xFF64748B),
                                fontFamily = FontFamily.Monospace,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis
                            )
                        }
                        Spacer(modifier = Modifier.width(8.dp))
                        Surface(
                            shape = RoundedCornerShape(8.dp),
                            color = latencyBg
                        ) {
                            Text(
                                text = latencyText,
                                color = latencyColor,
                                fontSize = 12.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                modifier = Modifier.padding(horizontal = 8.dp, vertical = 4.dp)
                            )
                        }
                        IconButton(onClick = { onDeleteNode(node) }) {
                            Icon(Icons.Filled.Delete, contentDescription = "删除", tint = Color(0xFF94A3B8))
                        }
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TutorialCategoriesScreen(
    categories: List<CategoryModel>,
    sites: List<SiteModel>,
    onBack: () -> Unit,
    onSelectCategory: (String) -> Unit
) {
    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") } },
            title = { Text("学习教程 · 选择分类", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
        )
        LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(categories) { idx, cat ->
                val count = sites.count { it.categoryId == cat.id }
                Surface(
                    shape = RoundedCornerShape(16.dp),
                    color = Color.White,
                    modifier = Modifier.fillMaxWidth().clickable { onSelectCategory(cat.id) }
                ) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text("\${(idx + 1).toString().padStart(2, '0')}. \${cat.fullName}", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text("\${cat.description} · $count 个网站介绍", fontSize = 12.sp, color = Color(0xFF64748B))
                        }
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8))
                    }
                }
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TutorialSitesScreen(
    category: CategoryModel?,
    sites: List<SiteModel>,
    onBack: () -> Unit,
    onSelectSite: (SiteModel) -> Unit
) {
    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") } },
            title = { Text("\${category?.fullName ?: "教程"} · 网站列表", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
        )
        LazyColumn(contentPadding = PaddingValues(14.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            itemsIndexed(sites) { idx, site ->
                LargeSiteCoverBanner(
                    site = site,
                    index = idx,
                    actionHint = "看介绍图 ›",
                    onClick = { onSelectSite(site) }
                )
            }
        }
    }
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TutorialImageViewerScreen(
    site: SiteModel?,
    onBack: () -> Unit
) {
    val context = LocalContext.current
    val bmp = remember(site?.tutorialAsset) { ConfigDecryptor.loadAssetBitmap(context, site?.tutorialAsset) }

    Column(modifier = Modifier.fillMaxSize()) {
        TopAppBar(
            colors = TopAppBarDefaults.topAppBarColors(containerColor = Color.White),
            navigationIcon = { IconButton(onClick = onBack) { Icon(Icons.AutoMirrored.Filled.ArrowBack, contentDescription = "返回") } },
            title = { Text(site?.title ?: "网站介绍", fontSize = 15.sp, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis) }
        )
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(12.dp),
            verticalArrangement = Arrangement.spacedBy(10.dp)
        ) {
            if (bmp != null) {
                Image(
                    bitmap = bmp.asImageBitmap(),
                    contentDescription = "网站介绍图片",
                    contentScale = ContentScale.FillWidth,
                    modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(14.dp))
                )
            } else {
                Surface(shape = RoundedCornerShape(14.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                    Text(
                        "该网站暂未上传介绍图片，可在电脑管理台补充后重新导出工程包。",
                        modifier = Modifier.padding(24.dp),
                        color = Color(0xFF64748B),
                        fontSize = 13.sp
                    )
                }
            }
            if (!site?.tutorialCaption.isNullOrBlank()) {
                Text(site!!.tutorialCaption, fontSize = 13.sp, color = Color(0xFF475569), modifier = Modifier.padding(horizontal = 4.dp))
            }
        }
    }
}
`
  );

  // ======================== 4. BEGINNER CHINESE README ========================
  root.file(
    'README-小白打包教程.txt',
    `============================================================
  ${appLabel} — 全自动签名一键出 APK 教程（告别 unsigned 坑）
============================================================

一、最省心的 3 步双击出包法（全程不用改任何代码、不用点签名向导！）：
  0. 把压缩包解压到纯英文路径（例如 D:\\AppBuild\\${rootFolderName}）。
  1. 先开电脑梯子，双击【1-双击自动下载代理内核(libv2ray.aar).bat】，
     等它把 Xray 真代理内核下载到 app\\libs\\libv2ray.aar。
  2. 第一次打包双击【2-双击生成固定签名密钥(只需运行一次).bat】，
     它会自动把你的固定签名证书生成到：${normalizedKsPath}
     （以后每次重新导出工程包，因为这个固定路径的文件还在，这步都不用再点！）
  3. 双击【3-双击一键打包正式签名APK.bat】，
     自动清理并编译签好名的 release 包，完成后会自动弹出文件夹并选中：
     「成品-已签名-app-release.apk」（直接发手机安装，绝不是 unsigned 包！）。

二、如果你习惯在 Android Studio 里打包（也已帮你配好自动签名）：
  1. 用 Android Studio 点 Open 打开本文件夹，等右下角 Gradle Sync 完成。
  2. 在左下角打开「Build Variants」，把 Active Build Variant 从 debug 切成 release。
  3. 点顶部菜单 Build -> Clean Project，再点 Build -> Build APK(s)，
     就能直接打出已签名的 app\\build\\outputs\\apk\\release\\app-release.apk！
  （同时也保留了 Build -> Generate Signed App Bundle / APK 向导作为兜底方案）

三、安全与防踩坑说明（已自动内置）：
  - 签名密码统一放在 keystore.properties（已加入 .gitignore，不硬编码进 build.gradle.kts）。
  - app/build.gradle.kts 已正确绑定 signingConfig = signingConfigs.getByName("release")，
    且自动兼容路径斜杠与 Windows 隐藏后缀 (.jks.jks) 检测，根治 Keystore not found 与 unsigned 问题。
  - 共打包 ${packedSites.length} 个 AES-256-GCM 加密网站 + ${mediaSeq} 张本地图片素材。
`
  );

  onProgress?.({ stage: '正在压缩生成 .zip 工程包...', percent: 90 });

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  onProgress?.({ stage: '打包完成！', percent: 100 });

  return {
    blob,
    filename: `${rootFolderName}.zip`,
    mediaCount: mediaSeq,
  };
}
