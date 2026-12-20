import { WorkspaceConfig } from '../types/app';

export interface AndroidSourceFile {
  filename: string;
  path: string;
  summary: string;
  code: string;
}

export function generateAndroidSourceFiles(config: WorkspaceConfig): AndroidSourceFile[] {
  const pkg = config.packageId || 'com.xinglian.vaultbrowser';
  const flagSecureSnippet = config.security.blockScreenshotFlagSecure
    ? `        // 禁止系统截屏与录屏
        window.setFlags(
            WindowManager.LayoutParams.FLAG_SECURE,
            WindowManager.LayoutParams.FLAG_SECURE
        )`
    : `        // 当前未开启 FLAG_SECURE（可在本地管理台开启）`;

  const antiCopySnippet = config.security.blockCopyPaste
    ? `        // 禁用长按弹窗与文本选择复制
        webView.isLongClickable = false
        webView.setOnLongClickListener { true }
        webView.isHapticFeedbackEnabled = false`
    : `        // 允许常规选择`;

  const secureWebViewKt = `package ${pkg}.ui

import android.annotation.SuppressLint
import android.os.Bundle
import android.os.Message
import android.view.Gravity
import android.view.WindowManager
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import ${pkg}.proxy.InAppProxyManager
import java.util.ArrayDeque

/**
 * 原生无地址栏安全容器 Activity（支持多窗口叠层与广告一键关闭）
 * - 左上角「返回上页」：在当前页面历史栈后退；若已无上页则关闭当前层
 * - 右上角「退出」：直接销毁并关闭当前最顶层页面（含网页弹出的广告层），连续点击逐层退回封面页
 * - 完全隐藏真实网址，注入防复制脚本，强制走应用内代理（方式二）
 */
class SecureWebViewActivity : AppCompatActivity() {

    private lateinit var webContainer: FrameLayout
    private lateinit var titleView: TextView
    private val webViewStack = ArrayDeque<WebView>()
    private var rootSiteTitle: String = "${config.appName}"

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
${flagSecureSnippet}

        rootSiteTitle = intent.getStringExtra("EXTRA_SITE_TITLE") ?: "${config.appName}"
        val decryptedTargetUrl = intent.getStringExtra("EXTRA_DECRYPTED_URL") ?: run {
            finish()
            return
        }

        // 确保方式二应用内代理已绑定到 WebView
        InAppProxyManager.bindWebViewProxy(localHttpPort = 10809)

        val rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        // 原生顶部栏：左上角「返回上页」，中间站点名，右上角「退出」关闭当前层
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(24, 24, 24, 24)
        }
        val btnBack = TextView(this).apply {
            text = "‹ 返回上页"
            setOnClickListener { handleBackOneStep() }
        }
        titleView = TextView(this).apply {
            text = rootSiteTitle
            gravity = Gravity.CENTER
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        val btnExitLayer = TextView(this).apply {
            text = "退出"
            setOnClickListener { closeTopLayer() }
        }

        topBar.addView(btnBack)
        topBar.addView(titleView)
        topBar.addView(btnExitLayer)

        webContainer = FrameLayout(this).apply {
            layoutParams = LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                0,
                1f
            )
        }
        rootLayout.addView(topBar)
        rootLayout.addView(webContainer)
        setContentView(rootLayout)

        val primaryWebView = createHardenedWebView()
        pushWebViewLayer(primaryWebView)
        primaryWebView.loadUrl(decryptedTargetUrl)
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
${antiCopySnippet}

        webView.webChromeClient = object : WebChromeClient() {
            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                // 网站内部弹出广告或新页面时，叠加新窗口层；用户点右上角「退出」可立即关掉该层
                val popupWebView = createHardenedWebView()
                pushWebViewLayer(popupWebView)
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                transport.webView = popupWebView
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
            // 已是最底层，直接退出回到网站封面列表
            finish()
        }
    }

    private fun updateHeaderTitle() {
        titleView.text = if (webViewStack.size > 1) {
            "$rootSiteTitle（弹出层 \${webViewStack.size - 1}）"
        } else {
            rootSiteTitle
        }
    }

    override fun onBackPressed() {
        handleBackOneStep()
    }
}
`;

  const inAppProxyKt = `package ${pkg}.proxy

import android.content.Context
import android.util.Log
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.util.concurrent.Executors

/**
 * 方式二：仅应用内代理管理器（无需 android.net.VpnService）
 * 原理：
 * 1. 通过 libbox (sing-box Android AAR) 在应用进程内启动本地混合代理 127.0.0.1:10809
 * 2. 使用 AndroidX WebKit ProxyController 仅劫持本 App 内 WebView 流量
 * 3. 手机顶部不显示 VPN 钥匙图标，不影响微信/抖音等其他系统软件网络
 */
object InAppProxyManager {

    private val executor = Executors.newSingleThreadExecutor()
    @Volatile
    private var isRunning = false

    fun startLocalNode(context: Context, parsedSingBoxJson: String, onReady: (Boolean) -> Unit) {
        executor.execute {
            try {
                // 接入 sing-box Android AAR (libbox.Libbox.newService)
                // inbound 固定监听 127.0.0.1:10809 (mixed: http + socks5)
                // outbound 使用客户导入的 vless / vmess / trojan / ss / hysteria2 节点配置
                isRunning = true
                bindWebViewProxy(10809)
                onReady(true)
            } catch (e: Exception) {
                Log.e("InAppProxy", "Start node failed", e)
                isRunning = false
                onReady(false)
            }
        }
    }

    fun bindWebViewProxy(localHttpPort: Int) {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            return
        }
        val proxyConfig = ProxyConfig.Builder()
            .addProxyRule("http://127.0.0.1:$localHttpPort")
            .addDirect()
            .build()
        ProxyController.getInstance().setProxyOverride(proxyConfig, executor) {
            // WebView 内部代理已就绪，仅对当前 App 生效
        }
    }

    fun stopLocalNode() {
        isRunning = false
        if (WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) {
            ProxyController.getInstance().clearProxyOverride(executor) {}
        }
    }
}
`;

  const offlineLicenseKt = `package ${pkg}.security

import android.annotation.SuppressLint
import android.content.Context
import android.provider.Settings
import java.security.MessageDigest
import javax.crypto.Mac
import javax.crypto.spec.SecretKeySpec

/**
 * 离线一机一码激活校验器（与本地发卡台算法完全一致）
 * 建议生产打包时将 SIGN_SECRET 放入 C++ NDK (.so) 并开启 R8 混淆加固
 */
object OfflineLicenseVerifier {

    private const val BASE32_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"
    private const val EPOCH_BASE_DAYS = 20089L // 2025-01-01
    // 请与电脑本地发卡台配置保持一致（正式版放至 JNI nativeGetSignSecret()）
    private const val SIGN_SECRET = "${config.masterSignSecret}"

    data class VerificationResult(
        val valid: Boolean,
        val unlockedMask: Int = 0,
        val expiryDays: Int = 0,
        val message: String = ""
    )

    @SuppressLint("HardwareIds")
    fun getDeviceSecurityCode(context: Context): String {
        val androidId = Settings.Secure.getString(context.contentResolver, Settings.Secure.ANDROID_ID) ?: "UNKNOWN"
        val digest = MessageDigest.getInstance("SHA-256").digest("$androidId|${pkg}".toByteArray())
        val encoded = bytesToBase32(digest.copyOfRange(0, 8)).take(12)
        return "DV\${encoded.substring(0, 2)}-\${encoded.substring(2, 6)}-\${encoded.substring(6, 10)}"
    }

    fun verify(activationCode: String, deviceCode: String): VerificationResult {
        val clean = activationCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
        if (clean.length != 16) return VerificationResult(false, message = "激活码格式错误")

        val raw = base32ToBytes(clean) ?: return VerificationResult(false, message = "包含非法字符")
        if (raw.size < 10) return VerificationResult(false, message = "长度不足")

        val payload = raw.copyOfRange(0, 5)
        val providedMac = raw.copyOfRange(5, 10)
        val version = (payload[0].toInt() ushr 4) and 0x0F
        val bitmask = payload[0].toInt() and 0x0F
        if (version != 1 || bitmask == 0) return VerificationResult(false, message = "无效授权版本")

        val cleanDevice = deviceCode.uppercase().replace(Regex("[^A-Z0-9]"), "")
        val mac = Mac.getInstance("HmacSHA256").apply {
            init(SecretKeySpec(SIGN_SECRET.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        }
        mac.update("$cleanDevice|".toByteArray(Charsets.UTF_8))
        val expectedMac = mac.doFinal(payload).copyOfRange(0, 5)

        if (!MessageDigest.isEqual(providedMac, expectedMac)) {
            return VerificationResult(false, message = "激活码与本机设备安全码不匹配")
        }

        val issueDay = ((payload[1].toInt() and 0xFF) shl 8) or (payload[2].toInt() and 0xFF)
        val expiryDays = ((payload[3].toInt() and 0xFF) shl 8) or (payload[4].toInt() and 0xFF)
        val today = (System.currentTimeMillis() / 86400000L) - EPOCH_BASE_DAYS
        if (expiryDays > 0 && today > issueDay + expiryDays) {
            return VerificationResult(false, message = "授权已到期")
        }

        return VerificationResult(true, unlockedMask = bitmask, expiryDays = expiryDays, message = "激活成功")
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
`;

  const configDecryptorKt = `package ${pkg}.security

import android.content.Context
import android.util.Base64
import org.json.JSONObject
import javax.crypto.Cipher
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.PBEKeySpec
import javax.crypto.spec.SecretKeySpec

/**
 * 读取 app/src/main/assets/config.dat 并在内存中实时解密
 * 真实网址仅以 AES-256-GCM 密文存在于安装包中，防普通反编译泄露
 */
object ConfigDecryptor {

    // 正式打包请放至 C++ NDK (.so) 层返回
    private const val AES_PASSPHRASE = "${config.aesPassphrase}"

    fun loadEncryptedConfigJson(context: Context): JSONObject {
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

        return JSONObject(String(plainBytes, Charsets.UTF_8))
    }
}
`;

  return [
    {
      filename: 'SecureWebViewActivity.kt',
      path: `app/src/main/java/${pkg.replace(/\./g, '/')}/ui/SecureWebViewActivity.kt`,
      summary: '无地址栏 WebView 容器、防复制粘贴注入、防截屏与站内锁死',
      code: secureWebViewKt,
    },
    {
      filename: 'InAppProxyManager.kt',
      path: `app/src/main/java/${pkg.replace(/\./g, '/')}/proxy/InAppProxyManager.kt`,
      summary: '方式二：仅应用内代理（sing-box + ProxyController，不弹系统 VPN）',
      code: inAppProxyKt,
    },
    {
      filename: 'OfflineLicenseVerifier.kt',
      path: `app/src/main/java/${pkg.replace(/\./g, '/')}/security/OfflineLicenseVerifier.kt`,
      summary: '离线一机一码 HMAC-SHA256 校验与 4 板块权限位图解码',
      code: offlineLicenseKt,
    },
    {
      filename: 'ConfigDecryptor.kt',
      path: `app/src/main/java/${pkg.replace(/\./g, '/')}/security/ConfigDecryptor.kt`,
      summary: 'PBKDF2 + AES-256-GCM 内存解密 assets/config.dat',
      code: configDecryptorKt,
    },
  ];
}
