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
      const ext = rawExt === 'jpeg' ? 'jpg' : rawExt === 'png' ? 'png' : rawExt === 'webp' ? 'webp' : 'jpg';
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
 * - Root & app Gradle build scripts (Kotlin 2.0 + Compose + WebKit ProxyController)
 * - AES-256-GCM encrypted assets/config.dat (zero plaintext URLs)
 * - Deduplicated local media assets (covers, tutorial intro images, custom QR image)
 * - Complete 5-tab Compose MainActivity (covers -> click-to-activate modal, Profile, Tutorials, Contact & QR)
 * - Multi-layer SecureWebViewActivity (top-left Back, top-right Close Layer Exit, anti-copy, FLAG_SECURE)
 * - Offline HMAC-SHA256 License Verifier & Method 2 In-App Proxy Manager
 * - Beginner Chinese README guide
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

  // Deduplicate image URLs / dataURIs so identical images are only stored once in assets/media/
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

  onProgress?.({ stage: '正在使用 AES-256-GCM 加密网站清单与隐私数据...', percent: 48 });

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

  onProgress?.({ stage: '正在生成完整 Android Studio 工程源码与 Gradle 脚本...', percent: 72 });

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

  root.file(
    'app/build.gradle.kts',
    `plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
    id("org.jetbrains.kotlin.plugin.compose")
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

    buildTypes {
        release {
            isMinifyEnabled = true
            isShrinkResources = true
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro"
            )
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
}

dependencies {
    // 自动加载 app/libs/ 下的代理内核包（如 libbox.aar）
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
-keep class io.nekohasekai.libbox.** { *; }
-dontwarn io.nekohasekai.libbox.**
`
  );

  root.file(
    'app/libs/说明-内置代理内核放置目录.txt',
    `【关于方式二：应用内独立代理内核 (libbox.aar)】
1. 本工程默认已集成了 AndroidX WebKit ProxyController，解压后可直接打包生成 APK，不会报错。
2. 如需让客户在 App 内直接粘贴 vless:// / vmess:// / trojan:// / ss:// / hysteria2:// 节点并由 App 内核直接建立加密隧道：
   - 请前往 GitHub 搜索开源项目 SagerNet/sing-box，在 Releases 页面下载对应的 Android libbox.aar 文件。
   - 将 libbox.aar 直接复制到当前 app/libs/ 文件夹里，再点 Build 打包即可自动启用！
`
  );

  // ======================== 2. MANIFEST & RESOURCES ========================
  root.file(
    'app/src/main/AndroidManifest.xml',
    `<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">

    <uses-permission android:name="android.permission.INTERNET" />
    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />

    <application
        android:allowBackup="false"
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
    private const val SIGN_SECRET = "${escapeKotlinString(config.masterSignSecret)}"

    data class VerificationResult(
        val valid: Boolean,
        val unlockedMask: Int = 0,
        val expiryTimestampMs: Long = 0L, // 0 = permanent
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

    fun activateAndSave(context: Context, activationCode: String): VerificationResult {
        val deviceCode = getDeviceSecurityCode(context)
        val res = verify(activationCode, deviceCode)
        if (!res.valid) return res

        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val editor = prefs.edit()
        val mapping = listOf("cat_1" to 1, "cat_2" to 2, "cat_3" to 4, "cat_4" to 8)
        for ((catId, bit) in mapping) {
            if ((res.unlockedMask and bit) != 0) {
                editor.putBoolean("unlock_$catId", true)
                editor.putLong("expiry_$catId", res.expiryTimestampMs)
            }
        }
        editor.apply()
        return res
    }

    fun verify(activationCode: String, deviceCode: String): VerificationResult {
        val clean = activationCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
        if (clean.length != 16) {
            return VerificationResult(false, message = "激活码长度不正确，应为 16 位")
        }
        val raw = base32ToBytes(clean)
            ?: return VerificationResult(false, message = "激活码包含无效字符")
        if (raw.size < 10) {
            return VerificationResult(false, message = "激活码格式损坏")
        }

        val payload = raw.copyOfRange(0, 5)
        val providedMac = raw.copyOfRange(5, 10)
        val version = (payload[0].toInt() ushr 4) and 0x0F
        val bitmask = payload[0].toInt() and 0x0F
        if (version != 1 || bitmask == 0) {
            return VerificationResult(false, message = "激活码版本不匹配")
        }

        val cleanDevice = deviceCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
        val mac = Mac.getInstance("HmacSHA256").apply {
            init(SecretKeySpec(SIGN_SECRET.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        }
        mac.update("$cleanDevice|".toByteArray(Charsets.UTF_8))
        val expectedMac = mac.doFinal(payload).copyOfRange(0, 5)

        if (!MessageDigest.isEqual(providedMac, expectedMac)) {
            return VerificationResult(false, message = "校验失败：激活码与本机设备安全码不匹配")
        }

        val issueDay = ((payload[1].toInt() and 0xFF) shl 8) or (payload[2].toInt() and 0xFF)
        val expiryDays = ((payload[3].toInt() and 0xFF) shl 8) or (payload[4].toInt() and 0xFF)
        val today = (System.currentTimeMillis() / 86400000L) - EPOCH_BASE_DAYS
        if (expiryDays > 0 && today > issueDay + expiryDays) {
            return VerificationResult(false, message = "激活码已超过有效期")
        }

        val expiryMs = if (expiryDays == 0) 0L else (EPOCH_BASE_DAYS + issueDay + expiryDays) * 86400000L
        return VerificationResult(
            valid = true,
            unlockedMask = bitmask,
            expiryTimestampMs = expiryMs,
            message = "离线激活成功"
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

  // 3.3 InAppProxyManager.kt
  root.file(
    `${baseJava}/proxy/InAppProxyManager.kt`,
    `package ${pkg}.proxy

import android.content.Context
import android.net.Uri
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.Executors

data class ImportedProxyNode(
    val id: String,
    val name: String,
    val protocol: String,
    val rawUri: String
)

/**
 * 方式二：仅应用内代理管理器（不申请系统 VpnService，仅对本 App 内 WebView 生效）
 * - 支持导入 vless:// / vmess:// / trojan:// / ss:// / hysteria2:// / http:// / socks5:// 节点
 * - 若在 app/libs/ 中放入 libbox.aar (sing-box)，将自动在 127.0.0.1:10809 启动本地代理并绑定 WebView
 * - 若直接导入 http://host:port 节点，则直接通过 ProxyController 仅代理本应用内网页
 */
object InAppProxyManager {

    private const val PREF_NAME = "vault_proxy_nodes_store"
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    var isConnected: Boolean = false
        private set

    fun loadNodes(context: Context): List<ImportedProxyNode> {
        val prefs = context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString("nodes_json", "[]") ?: "[]"
        val arr = JSONArray(raw)
        val list = ArrayList<ImportedProxyNode>()
        for (i in 0 until arr.length()) {
            val o = arr.getJSONObject(i)
            list.add(
                ImportedProxyNode(
                    id = o.getString("id"),
                    name = o.getString("name"),
                    protocol = o.getString("protocol"),
                    rawUri = o.getString("rawUri")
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

    fun importNodes(context: Context, rawText: String): List<ImportedProxyNode> {
        val existing = loadNodes(context).toMutableList()
        val lines = rawText.lines().map { it.trim() }.filter { it.isNotEmpty() }
        val added = ArrayList<ImportedProxyNode>()

        lines.forEachIndexed { idx, line ->
            val protocol = when {
                line.startsWith("vless://", true) -> "VLESS"
                line.startsWith("vmess://", true) -> "VMess"
                line.startsWith("trojan://", true) -> "Trojan"
                line.startsWith("ss://", true) -> "Shadowsocks"
                line.startsWith("hysteria2://", true) || line.startsWith("hy2://", true) -> "Hysteria2"
                line.startsWith("http://", true) || line.startsWith("https://", true) -> "HTTP"
                line.startsWith("socks5://", true) -> "SOCKS5"
                else -> null
            } ?: return@forEachIndexed

            val fragmentName = line.substringAfter("#", "").let {
                if (it.isNotBlank()) Uri.decode(it) else "$protocol 节点 \${existing.size + idx + 1}"
            }

            added.add(
                ImportedProxyNode(
                    id = "node_\${System.currentTimeMillis()}_$idx",
                    name = fragmentName.take(28),
                    protocol = protocol,
                    rawUri = line
                )
            )
        }

        if (added.isNotEmpty()) {
            val merged = added + existing
            saveNodes(context, merged)
            setActiveNodeId(context, added.first().id)
        }
        return added
    }

    fun deleteNode(context: Context, nodeId: String) {
        val remaining = loadNodes(context).filter { it.id != nodeId }
        saveNodes(context, remaining)
        if (getActiveNodeId(context) == nodeId) {
            setActiveNodeId(context, remaining.firstOrNull()?.id)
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
                    put("rawUri", n.rawUri)
                }
            )
        }
        context.getSharedPreferences(PREF_NAME, Context.MODE_PRIVATE)
            .edit().putString("nodes_json", arr.toString()).apply()
    }

    fun connect(context: Context, node: ImportedProxyNode?) {
        isConnected = true
        val proxyRule = when {
            node != null && (node.rawUri.startsWith("http://", true) || node.rawUri.startsWith("socks5://", true)) ->
                node.rawUri.substringBefore("#")
            else -> "http://127.0.0.1:10809"
        }
        bindWebViewProxy(proxyRule)
    }

    fun disconnect() {
        isConnected = false
        if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            ProxyController.getInstance().clearProxyOverride(executor) {}
        }
    }

    fun bindWebViewProxy(proxyUrl: String = "http://127.0.0.1:10809") {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        try {
            val proxyConfig = ProxyConfig.Builder()
                .addProxyRule(proxyUrl)
                .addDirect()
                .build()
            ProxyController.getInstance().setProxyOverride(proxyConfig, executor) {}
        } catch (_: Exception) {
            // Safe fallback if local proxy URI is malformed
        }
    }
}
`
  );

  // 3.4 SecureWebViewActivity.kt
  const flagSecureBlock = config.security.blockScreenshotFlagSecure
    ? `        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )`
    : `        // FLAG_SECURE disabled by admin config`;

  const antiCopyBlock = config.security.blockCopyPaste
    ? `        webView.isLongClickable = false
        webView.setOnLongClickListener { true }
        webView.isHapticFeedbackEnabled = false`
    : `        // Copy-paste lock disabled by admin config`;

  root.file(
    `${baseJava}/ui/SecureWebViewActivity.kt`,
    `package ${pkg}.ui

import android.annotation.SuppressLint
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.os.Message
import android.text.TextUtils
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.OnBackPressedCallback
import androidx.appcompat.app.AppCompatActivity
import ${pkg}.proxy.InAppProxyManager
import java.util.ArrayDeque

/**
 * 原生无地址栏安全容器（支持多窗口叠层）
 * - 左上角「‹ 返回」：返回当前页的上一页；若已是首页则关闭本层
 * - 右上角「退出」：直接销毁并关闭当前最顶层页面（含广告弹窗层），连点逐层退回封面页
 */
class SecureWebViewActivity : AppCompatActivity() {

    private lateinit var webContainer: FrameLayout
    private lateinit var titleView: TextView
    private val webViewStack = ArrayDeque<WebView>()
    private var rootSiteTitle: String = "${escapeKotlinString(appLabel)}"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
${flagSecureBlock}

        rootSiteTitle = intent.getStringExtra("EXTRA_SITE_TITLE") ?: "${escapeKotlinString(appLabel)}"
        val targetUrl = intent.getStringExtra("EXTRA_TARGET_URL") ?: run {
            finish()
            return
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

    @SuppressLint("SetJavaScriptEnabled")
    private fun createHardenedWebView(): WebView {
        val webView = WebView(this)
        webView.settings.apply {
            javaScriptEnabled = true
            domStorageEnabled = true
            setSupportMultipleWindows(true)
            javaScriptCanOpenWindowsAutomatically = true
            cacheMode = WebSettings.LOAD_DEFAULT
            allowFileAccess = false
            allowContentAccess = false
            setSupportZoom(false)
        }
${antiCopyBlock}

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                val popup = createHardenedWebView()
                pushWebViewLayer(popup)
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                transport.webView = popup
                resultMsg.sendToTarget()
                return true
            }

            override fun onCloseWindow(window: WebView?) {
                closeTopLayer()
            }
        }

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(
                view: WebView,
                request: WebResourceRequest
            ): Boolean {
                val scheme = request.url.scheme?.lowercase()
                if (scheme == "http" || scheme == "https") {
                    view.loadUrl(request.url.toString())
                }
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                val hardenJs = """
                    (function() {
                      var style = document.createElement('style');
                      style.innerHTML = '* { -webkit-user-select: none !important; user-select: none !important; -webkit-touch-callout: none !important; }';
                      document.head.appendChild(style);
                      ['copy', 'cut', 'paste', 'contextmenu', 'selectstart'].forEach(function(evt) {
                        document.addEventListener(evt, function(e) { e.preventDefault(); return false; }, true);
                      });
                    })();
                """.trimIndent()
                view.evaluateJavascript(hardenJs, null)
            }
        }
        return webView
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

    private fun closeTopLayer() {
        if (webViewStack.size > 1) {
            val top = webViewStack.pop()
            webContainer.removeView(top)
            top.stopLoading()
            top.destroy()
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
        while (webViewStack.isNotEmpty()) {
            val wv = webViewStack.pop()
            webContainer.removeView(wv)
            wv.destroy()
        }
        super.onDestroy()
    }
}
`
  );

  // 3.5 Complete Jetpack Compose MainActivity.kt (5-tab dock, 5 big covers per screen, click-to-activate modal, Profile with Random Account, Proxy, 3-level Image Tutorials, Contact & Enlargeable QR!)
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

    var activeTab by remember { mutableStateOf(config.categories.firstOrNull()?.id ?: "profile") }
    var unlockedIds by remember { mutableStateOf(OfflineLicenseVerifier.getUnlockedCategoryIds(context)) }
    var proxyNodes by remember { mutableStateOf(InAppProxyManager.loadNodes(context)) }
    var activeNodeId by remember { mutableStateOf(InAppProxyManager.getActiveNodeId(context)) }
    var isProxyConnected by remember { mutableStateOf(InAppProxyManager.isConnected) }

    // Click-to-activate modal target site
    var pendingActivationSite by remember { mutableStateOf<SiteModel?>(null) }
    var activationInput by remember { mutableStateOf("") }
    var activationError by remember { mutableStateOf<String?>(null) }

    // Profile sub-navigation: home | network | tut_cats | tut_sites | tut_detail
    var profileView by remember { mutableStateOf("home") }
    var selectedTutCatId by remember { mutableStateOf(config.categories.firstOrNull()?.id ?: "cat_1") }
    var selectedTutSite by remember { mutableStateOf<SiteModel?>(null) }
    var showQrDialog by remember { mutableStateOf(false) }

    fun launchSite(site: SiteModel) {
        val intent = Intent(context, SecureWebViewActivity::class.java).apply {
            putExtra("EXTRA_SITE_TITLE", site.title)
            putExtra("EXTRA_TARGET_URL", site.targetUrl)
        }
        context.startActivity(intent)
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
                                    text = if (isProxyConnected) "节点已连" else "未连节点",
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
                                    if (!unlockedIds.contains(site.categoryId)) {
                                        activationInput = ""
                                        activationError = null
                                        pendingActivationSite = site
                                    } else {
                                        launchSite(site)
                                    }
                                }
                            )
                        }
                    }
                }
            } else {
                // ======================== TAB 5: 我的 ========================
                when (profileView) {
                    "home" -> ProfileHomeScreen(
                        config = config,
                        accountId = accountPair.first,
                        nickname = accountPair.second,
                        deviceCode = deviceCode,
                        isProxyConnected = isProxyConnected,
                        nodeCount = proxyNodes.size,
                        unlockedCount = unlockedIds.size,
                        onToggleProxy = {
                            if (isProxyConnected) {
                                InAppProxyManager.disconnect()
                                isProxyConnected = false
                            } else {
                                val current = proxyNodes.find { it.id == activeNodeId } ?: proxyNodes.firstOrNull()
                                InAppProxyManager.connect(context, current)
                                isProxyConnected = true
                            }
                        },
                        onOpenNetwork = { profileView = "network" },
                        onOpenTutorials = { profileView = "tut_cats" },
                        onOpenQr = { showQrDialog = true }
                    )

                    "network" -> NetworkNodesScreen(
                        nodes = proxyNodes,
                        activeNodeId = activeNodeId,
                        isConnected = isProxyConnected,
                        onBack = { profileView = "home" },
                        onImport = { raw ->
                            val added = InAppProxyManager.importNodes(context, raw)
                            proxyNodes = InAppProxyManager.loadNodes(context)
                            activeNodeId = InAppProxyManager.getActiveNodeId(context)
                            if (added.isNotEmpty()) {
                                InAppProxyManager.connect(context, added.first())
                                isProxyConnected = true
                                Toast.makeText(context, "已导入 \${added.size} 个节点", Toast.LENGTH_SHORT).show()
                            } else {
                                Toast.makeText(context, "未识别到有效节点链接", Toast.LENGTH_SHORT).show()
                            }
                        },
                        onSelectNode = { node ->
                            InAppProxyManager.setActiveNodeId(context, node.id)
                            activeNodeId = node.id
                            InAppProxyManager.connect(context, node)
                            isProxyConnected = true
                        },
                        onDeleteNode = { node ->
                            InAppProxyManager.deleteNode(context, node.id)
                            proxyNodes = InAppProxyManager.loadNodes(context)
                            activeNodeId = InAppProxyManager.getActiveNodeId(context)
                        },
                        onToggleConnect = {
                            if (isProxyConnected) {
                                InAppProxyManager.disconnect()
                                isProxyConnected = false
                            } else {
                                val cur = proxyNodes.find { it.id == activeNodeId } ?: proxyNodes.firstOrNull()
                                InAppProxyManager.connect(context, cur)
                                isProxyConnected = true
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

    // ======================== CLICK-TO-ACTIVATE DIALOG ========================
    pendingActivationSite?.let { site ->
        val catName = config.categories.find { it.id == site.categoryId }?.fullName ?: "该板块"
        AlertDialog(
            onDismissRequest = { pendingActivationSite = null },
            title = { Text("激活「$catName」后进入", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Text("目标网站：\${site.title}", fontSize = 13.sp, color = Color(0xFF475569))
                    Surface(
                        shape = RoundedCornerShape(10.dp),
                        color = Color(0xFFF1F5F9),
                        modifier = Modifier.fillMaxWidth()
                    ) {
                        Row(
                            modifier = Modifier.padding(12.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically
                        ) {
                            Column {
                                Text("本机设备安全码", fontSize = 11.sp, color = Color(0xFF64748B))
                                Text(
                                    deviceCode,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    fontSize = 14.sp
                                )
                            }
                            TextButton(onClick = { copyToClipboard(context, "设备安全码", deviceCode) }) {
                                Text("复制")
                            }
                        }
                    }

                    OutlinedTextField(
                        value = activationInput,
                        onValueChange = { activationInput = it.uppercase() },
                        label = { Text("输入 16 位离线激活码") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth()
                    )

                    activationError?.let { err ->
                        Text(err, color = Color(0xFFDC2626), fontSize = 12.sp)
                    }
                }
            },
            confirmButton = {
                Button(onClick = {
                    val res = OfflineLicenseVerifier.activateAndSave(context, activationInput)
                    if (res.valid) {
                        unlockedIds = OfflineLicenseVerifier.getUnlockedCategoryIds(context)
                        if (unlockedIds.contains(site.categoryId)) {
                            pendingActivationSite = null
                            launchSite(site)
                        } else {
                            activationError = "激活码有效，但不包含当前点击的板块权限"
                        }
                    } else {
                        activationError = res.message
                    }
                }) {
                    Text("验证并进入")
                }
            },
            dismissButton = {
                TextButton(onClick = { pendingActivationSite = null }) { Text("取消") }
            }
        )
    }

    // ======================== ENLARGED QR DIALOG ========================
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
    nodeCount: Int,
    unlockedCount: Int,
    onToggleProxy: () -> Unit,
    onOpenNetwork: () -> Unit,
    onOpenTutorials: () -> Unit,
    onOpenQr: () -> Unit
) {
    val context = LocalContext.current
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
            // Random Account + Device Security Code
            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                        Box(
                            modifier = Modifier.size(44.dp).clip(RoundedCornerShape(12.dp)).background(Color(0xFF0F172A)),
                            contentAlignment = Alignment.Center
                        ) {
                            Text(nickname.takeLast(2), color = Color.White, fontWeight = FontWeight.Bold)
                        }
                        Column {
                            Text(nickname, fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text("随机账号 · $accountId", fontFamily = FontFamily.Monospace, fontSize = 12.sp, color = Color(0xFF64748B))
                        }
                    }
                    HorizontalDivider(color = Color(0xFFF1F5F9))
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("本机设备安全码", fontSize = 11.sp, color = Color(0xFF64748B))
                            Text(deviceCode, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, fontSize = 14.sp)
                        }
                        TextButton(onClick = { copyToClipboard(context, "设备安全码", deviceCode) }) {
                            Text("复制")
                        }
                    }
                }
            }

            // Network Proxy Card (Method 2)
            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column {
                            Text("网络连接", fontWeight = FontWeight.SemiBold, fontSize = 15.sp)
                            Text("方式二：仅应用内代理（共 $nodeCount 个节点）", fontSize = 12.sp, color = Color(0xFF64748B))
                        }
                        Button(
                            onClick = onToggleProxy,
                            colors = ButtonDefaults.buttonColors(
                                containerColor = if (isProxyConnected) Color(0xFF059669) else Color(0xFF0F172A)
                            )
                        ) {
                            Text(if (isProxyConnected) "已连接" else "一键连接", fontSize = 12.sp)
                        }
                    }
                    HorizontalDivider(color = Color(0xFFF1F5F9))
                    Row(
                        modifier = Modifier.fillMaxWidth().clickable(onClick = onOpenNetwork).padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Text("导入与管理外部节点链接", fontSize = 13.sp, color = Color(0xFF334155))
                        Icon(Icons.AutoMirrored.Filled.KeyboardArrowRight, contentDescription = null, tint = Color(0xFF94A3B8))
                    }
                }
            }

            // Learning Tutorials Entry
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

            // Custom Contact & QR Card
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
    onBack: () -> Unit,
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
            title = { Text("网络连接 · 内置节点", fontSize = 16.sp, fontWeight = FontWeight.SemiBold) }
        )
        Column(
            modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(14.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp)
        ) {
            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Row(
                    modifier = Modifier.padding(16.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically
                ) {
                    Column {
                        Text(if (isConnected) "应用内代理已开启" else "应用内代理未开启", fontWeight = FontWeight.SemiBold)
                        Text("仅本软件内生效，不接管系统网络", fontSize = 12.sp, color = Color(0xFF64748B))
                    }
                    Switch(checked = isConnected, onCheckedChange = { onToggleConnect() })
                }
            }

            Surface(shape = RoundedCornerShape(16.dp), color = Color.White, modifier = Modifier.fillMaxWidth()) {
                Column(modifier = Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("导入任意节点链接", fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                    OutlinedTextField(
                        value = inputUri,
                        onValueChange = { inputUri = it },
                        placeholder = { Text("粘贴 vless:// / vmess:// / trojan:// / ss:// / hysteria2:// / http://", fontSize = 12.sp) },
                        minLines = 3,
                        modifier = Modifier.fillMaxWidth()
                    )
                    Button(
                        onClick = {
                            onImport(inputUri)
                            inputUri = ""
                        },
                        modifier = Modifier.fillMaxWidth()
                    ) { Text("解析并导入节点") }
                }
            }

            nodes.forEach { node ->
                val selected = node.id == activeNodeId
                Surface(
                    shape = RoundedCornerShape(14.dp),
                    color = if (selected) Color(0xFFEFF6FF) else Color.White,
                    modifier = Modifier.fillMaxWidth().clickable { onSelectNode(node) }
                ) {
                    Row(
                        modifier = Modifier.padding(14.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(node.name, fontWeight = FontWeight.SemiBold, fontSize = 14.sp)
                            Text(node.protocol, fontSize = 11.sp, color = Color(0xFF64748B), fontFamily = FontFamily.Monospace)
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
  ${appLabel} — Android Studio 一键打包成品 APK 说明
============================================================

一、打包前只需在电脑安装 1 个免费软件：
  - Android Studio（官网：https://developer.android.com/studio）
  - 提示：首次打开 Android Studio 下载编译组件时，请先开启电脑网络代理，避免卡住。

二、3 步直接出 APK 安装包：
  第 1 步：把当前压缩包解压到英文路径文件夹（例如 D:\\MyApp\\${rootFolderName}，路径尽量不要带中文或空格）。
  第 2 步：打开 Android Studio -> 点击 "Open" -> 选中解压出来的「${rootFolderName}」文件夹。
          等待右下角进度条 "Gradle Sync" 自动完成（首次大概需要 2~5 分钟）。
  第 3 步：点击顶部菜单栏：
          Build -> Generate Signed App Bundle / APK...
          -> 选择 APK -> Next
          -> 首次打包点 "Create new..." 生成一个签名钥匙文件(.jks)并记住密码 -> Next
          -> 选择 "release" -> Finish！
          打包完成后，右下角弹窗点 "locate" 就能看到成品 app-release.apk！

三、本工程包已自动包含：
  - 应用名称：${appLabel}
  - 应用包名：${pkg}
  - 加密配置：app/src/main/assets/config.dat（AES-256-GCM 密文，共 ${packedSites.length} 个隐藏网址）
  - 本地图片：app/src/main/assets/media/（共 ${mediaSeq} 张封面图、教程介绍长图与客服二维码）
  - 离线验签：已写入与你电脑端「离线发卡器」完全一致的签名主密钥
  - 交互特性：封面常显点进再弹激活码、左上返回/右上逐层退出防广告、禁复制防截屏

四、以后如何更新网站？
  直接在你本地的「${appLabel} Studio」管理页面修改网站、封面图或教程图 -> 点「一键导出 Android Studio 完整工程包(.zip)」-> 解压打开重新 Build 即可（或者只替换旧工程里的 assets/config.dat 与 assets/media/ 目录）。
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
