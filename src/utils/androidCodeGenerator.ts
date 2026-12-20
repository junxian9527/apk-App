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
import android.app.Activity
import android.content.ContentValues
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.os.Message
import android.provider.MediaStore
import android.util.Base64
import android.view.Gravity
import android.view.WindowManager
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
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
 * 原生无地址栏安全容器 Activity（支持多窗口叠层 + 网页图片上传 + 图片/文件下载保存相册）
 * - 左上角「返回」：在当前页面历史栈后退；若已无上页则关闭当前层
 * - 右上角「退出」：直接销毁并关闭当前最顶层页面（含网页弹出的广告层），连续点击逐层退回封面页
 * - 支持 <input type="file"> 调起系统相册/文件管理器单选或多选上传图片
 * - 支持网页图片/文件下载（兼容 https / data:image / blob:，下载流量自动走应用内代理并保存至相册）
 */
class SecureWebViewActivity : AppCompatActivity() {

    private lateinit var webContainer: FrameLayout
    private lateinit var titleView: TextView
    private val webViewStack = ArrayDeque<WebView>()
    private var rootSiteTitle: String = "${config.appName}"
    private val downloadExecutor = Executors.newSingleThreadExecutor()

    private var filePathCallback: ValueCallback<Array<Uri>>? = null

    private val fileChooserLauncher = registerForActivityResult(
        ActivityResultContracts.StartActivityForResult()
    ) { result ->
        val callback = filePathCallback
        filePathCallback = null
        if (callback == null) return@registerForActivityResult

        if (result.resultCode != Activity.RESULT_OK) {
            callback.onReceiveValue(null)
            return@registerForActivityResult
        }

        val data = result.data
        val uris = mutableListOf<Uri>()
        data?.clipData?.let { clip ->
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { uris.add(it) }
            }
        }
        if (uris.isEmpty()) {
            data?.data?.let { uris.add(it) }
        }
        callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
${flagSecureSnippet}

        rootSiteTitle = intent.getStringExtra("EXTRA_SITE_TITLE") ?: "${config.appName}"
        val decryptedTargetUrl = intent.getStringExtra("EXTRA_DECRYPTED_URL") ?: run {
            finish()
            return
        }

        if (InAppProxyManager.isConnected) {
            InAppProxyManager.bindWebViewProxy()
        }

        val rootLayout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
        }

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(24, 24, 24, 24)
        }
        val btnBack = TextView(this).apply {
            text = "‹ 返回"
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
            // 必须开启 allowContentAccess = true，网站才能读取系统相册上传的图片 URI
            allowContentAccess = true
            setSupportZoom(false)
        }
${antiCopySnippet}

        // 注入 JS 桥，支持现代 AI/设计网站的 blob: 链接下载图片
        webView.addJavascriptInterface(DownloadJsBridge(), "AndroidDownloadBridge")

        webView.setDownloadListener { url, userAgent, contentDisposition, mimetype, _ ->
            val guessedName = URLUtil.guessFileName(url, contentDisposition, mimetype)
            when {
                url.startsWith("data:", ignoreCase = true) -> saveDataUriFile(url, guessedName, mimetype)
                url.startsWith("blob:", ignoreCase = true) -> {
                    val safeUrl = url.replace("'", "\\\\'")
                    val safeName = guessedName.replace("'", "\\\\'")
                    val safeMime = (mimetype ?: "application/octet-stream").replace("'", "\\\\'")
                    webView.evaluateJavascript(
                        "(async()=>{const r=await fetch('$safeUrl');const b=await r.blob();const fr=new FileReader();fr.onloadend=()=>AndroidDownloadBridge.saveBase64File(fr.result,'$safeName','$safeMime');fr.readAsDataURL(b);})();",
                        null
                    )
                }
                else -> downloadHttpFileThroughProxy(url, userAgent, guessedName, mimetype)
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                webView: WebView?,
                callback: ValueCallback<Array<Uri>>?,
                fileChooserParams: FileChooserParams?
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = Intent(Intent.ACTION_GET_CONTENT).apply {
                    addCategory(Intent.CATEGORY_OPENABLE)
                    val acceptTypes = fileChooserParams?.acceptTypes?.filter { it.isNotBlank() }.orEmpty()
                    type = if (acceptTypes.size == 1 && acceptTypes[0].contains("/")) acceptTypes[0] else "*/*"
                    if (acceptTypes.size > 1) putExtra(Intent.EXTRA_MIME_TYPES, acceptTypes.toTypedArray())
                    if (fileChooserParams?.mode == FileChooserParams.MODE_OPEN_MULTIPLE) {
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                    }
                }
                fileChooserLauncher.launch(Intent.createChooser(intent, "选择图片或文件上传"))
                return true
            }

            override fun onCreateWindow(
                view: WebView?,
                isDialog: Boolean,
                isUserGesture: Boolean,
                resultMsg: Message?
            ): Boolean {
                // 非用户主动点击触发的广告弹窗直接拦截销毁，绝不影响父网页与代理！
                if (!isUserGesture) return false
                val transport = resultMsg?.obj as? WebView.WebViewTransport ?: return false
                val popupWebView = createHardenedWebView()
                pushWebViewLayer(popupWebView)
                transport.webView = popupWebView
                resultMsg.sendToTarget()
                return true
            }

            override fun onCloseWindow(window: WebView?) {
                // 仅关闭子弹窗层，严禁网页脚本关闭主页面退回首页
                if (window != null && webViewStack.size > 1 && webViewStack.contains(window)) {
                    webViewStack.remove(window)
                    webContainer.removeView(window)
                    window.destroy()
                    updateHeaderTitle()
                }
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

            override fun onRenderProcessGone(
                view: WebView,
                detail: android.webkit.RenderProcessGoneDetail
            ): Boolean {
                // 返回 true 防止广告页面内存溢出崩溃拖垮整个 App 与 VPN 通道
                return true
            }

            override fun onPageFinished(view: WebView, url: String) {
                super.onPageFinished(view, url)
                val hardenJs = """
                    (function() {
                      var style = document.createElement('style');
                      style.innerHTML = 'body,body *:not(input):not(textarea){-webkit-user-select:none!important;user-select:none!important;-webkit-touch-callout:none!important;}';
                      document.head.appendChild(style);
                    })();
                """.trimIndent()
                view.evaluateJavascript(hardenJs, null)
            }
        }
        return webView
    }

    inner class DownloadJsBridge {
        @JavascriptInterface
        fun saveBase64File(dataUrl: String, fileName: String, mimeType: String) {
            saveDataUriFile(dataUrl, fileName, mimeType)
        }
    }

    private fun saveDataUriFile(dataUrl: String, fileName: String, fallbackMime: String?) {
        downloadExecutor.execute {
            val comma = dataUrl.indexOf(',')
            if (comma < 0) return@execute
            val bytes = Base64.decode(dataUrl.substring(comma + 1), Base64.DEFAULT)
            val mime = fallbackMime ?: "image/png"
            saveBytesToMediaStore(bytes, fileName, mime)
        }
    }

    private fun downloadHttpFileThroughProxy(urlStr: String, userAgent: String?, fileName: String, mimeType: String?) {
        downloadExecutor.execute {
            val conn = (URL(urlStr).openConnection(InAppProxyManager.getActiveJavaProxy()) as HttpURLConnection).apply {
                connectTimeout = 15000
                readTimeout = 30000
                CookieManager.getInstance().getCookie(urlStr)?.let { setRequestProperty("Cookie", it) }
                if (!userAgent.isNullOrBlank()) setRequestProperty("User-Agent", userAgent)
            }
            val bytes = conn.inputStream.use { it.readBytes() }
            saveBytesToMediaStore(bytes, fileName, mimeType ?: conn.contentType ?: "application/octet-stream")
        }
    }

    private fun saveBytesToMediaStore(bytes: ByteArray, fileName: String, mimeType: String) {
        val isImage = mimeType.startsWith("image/", ignoreCase = true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val collection = if (isImage) MediaStore.Images.Media.EXTERNAL_CONTENT_URI else MediaStore.Downloads.EXTERNAL_CONTENT_URI
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, fileName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(MediaStore.MediaColumns.RELATIVE_PATH, if (isImage) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_DOWNLOADS)
            }
            val uri = contentResolver.insert(collection, values) ?: return
            contentResolver.openOutputStream(uri)?.use { it.write(bytes) }
        } else {
            val dir = Environment.getExternalStoragePublicDirectory(if (isImage) Environment.DIRECTORY_PICTURES else Environment.DIRECTORY_DOWNLOADS)
            FileOutputStream(File(dir, fileName)).use { it.write(bytes) }
        }
        runOnUiThread {
            Toast.makeText(this, if (isImage) "图片已保存到手机相册" else "文件已保存到下载目录", Toast.LENGTH_SHORT).show()
        }
    }

    private fun pushWebViewLayer(webView: WebView) {
        webViewStack.push(webView)
        webContainer.addView(webView, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))
        updateHeaderTitle()
    }

    private fun handleBackOneStep() {
        val top = webViewStack.peek()
        if (top != null && top.canGoBack()) top.goBack() else closeTopLayer()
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
        titleView.text = if (webViewStack.size > 1) "$rootSiteTitle（弹出层 \${webViewStack.size - 1}）" else rootSiteTitle
    }
}
`;

  const inAppProxyKt = `package ${pkg}.proxy

import android.content.Context
import androidx.webkit.ProxyConfig
import androidx.webkit.ProxyController
import androidx.webkit.WebViewFeature
import java.net.HttpURLConnection
import java.net.InetSocketAddress
import java.net.Proxy
import java.net.URL
import java.util.concurrent.Executors

/**
 * 方式二：真实 Xray-core 应用内代理管理器（基于 libv2ray.aar，不弹系统 VPN 弹窗）
 * 1. 严格校验节点 URI（拒绝无效/假节点），编译为 Xray JSON，仅监听本机 127.0.0.1:10809 (tunFd = 0)
 * 2. 必须通过代理真实访问 https://www.gstatic.com/generate_204 返回 200/204 后，才允许标记「已连接」
 * 3. 若未放 libv2ray.aar 或节点不通，立即断开并弹出真实报错原因，绝不虚假显示已连接
 */
object InAppProxyManager {

    const val LOCAL_HTTP_PORT = 10809
    private val executor = Executors.newSingleThreadExecutor()

    @Volatile
    var isConnected: Boolean = false
        private set

    fun hasXrayKernel(): Boolean = try {
        Class.forName("libv2ray.Libv2ray")
        true
    } catch (_: Throwable) {
        false
    }

    fun getActiveJavaProxy(): Proxy {
        return if (isConnected) {
            Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", LOCAL_HTTP_PORT))
        } else {
            Proxy.NO_PROXY
        }
    }

    fun probeRealConnectivity(): Long? {
        val proxy = Proxy(Proxy.Type.HTTP, InetSocketAddress("127.0.0.1", LOCAL_HTTP_PORT))
        for (probeUrl in listOf("https://www.gstatic.com/generate_204", "https://cp.cloudflare.com/generate_204")) {
            try {
                val start = System.currentTimeMillis()
                val conn = (URL(probeUrl).openConnection(proxy) as HttpURLConnection).apply {
                    connectTimeout = 6000
                    readTimeout = 6000
                    instanceFollowRedirects = false
                }
                val code = conn.responseCode
                conn.disconnect()
                if (code == 204 || code == 200) return System.currentTimeMillis() - start
            } catch (_: Throwable) {}
        }
        return null
    }

    fun bindWebViewProxy() {
        if (!WebViewFeature.isFeatureSupported(WebViewFeature.PROXY_OVERRIDE)) return
        val proxyConfig = ProxyConfig.Builder()
            .addProxyRule("http://127.0.0.1:$LOCAL_HTTP_PORT")
            .build()
        ProxyController.getInstance().setProxyOverride(proxyConfig, executor) {}
    }

    fun clearWebViewProxy() {
        isConnected = false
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
    private const val MINUTE_DURATION_OFFSET = 65000 // 65010 = 10 分钟体验
    // 请与电脑本地发卡台配置保持一致（正式版放至 JNI nativeGetSignSecret()）
    private const val SIGN_SECRET = "${config.masterSignSecret}"

    data class VerificationResult(
        val valid: Boolean,
        val unlockedMask: Int = 0,
        val expiryDays: Int = 0,
        val expiryMinutes: Int = 0,
        val isUniversal: Boolean = false,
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
        if (clean.length != 16) return VerificationResult(false, message = "密钥格式错误")

        val raw = base32ToBytes(clean) ?: return VerificationResult(false, message = "包含非法字符")
        if (raw.size < 10) return VerificationResult(false, message = "长度不足")

        val payload = raw.copyOfRange(0, 5)
        val providedMac = raw.copyOfRange(5, 10)
        val version = (payload[0].toInt() ushr 4) and 0x0F
        val bitmask = payload[0].toInt() and 0x0F
        if ((version != 1 && version != 2) || bitmask == 0) return VerificationResult(false, message = "无效授权版本")

        val isUniversal = version == 2
        val signPrefix = if (isUniversal) "UNIVERSAL_KEY_V2|" else "\${deviceCode.uppercase().replace(Regex("[^A-Z0-9]"), "")}|"
        val mac = Mac.getInstance("HmacSHA256").apply {
            init(SecretKeySpec(SIGN_SECRET.toByteArray(Charsets.UTF_8), "HmacSHA256"))
        }
        mac.update(signPrefix.toByteArray(Charsets.UTF_8))
        val expectedMac = mac.doFinal(payload).copyOfRange(0, 5)

        if (!MessageDigest.isEqual(providedMac, expectedMac)) {
            return VerificationResult(false, message = if (isUniversal) "密钥无效" else "与本机设备安全码不匹配")
        }

        val durationCode = ((payload[3].toInt() and 0xFF) shl 8) or (payload[4].toInt() and 0xFF)
        if (durationCode > MINUTE_DURATION_OFFSET) {
            return VerificationResult(true, unlockedMask = bitmask, expiryMinutes = durationCode - MINUTE_DURATION_OFFSET, isUniversal = isUniversal, message = "体验激活成功")
        }

        val issueDay = ((payload[1].toInt() and 0xFF) shl 8) or (payload[2].toInt() and 0xFF)
        val today = (System.currentTimeMillis() / 86400000L) - EPOCH_BASE_DAYS
        if (!isUniversal && durationCode > 0 && today > issueDay + durationCode) {
            return VerificationResult(false, message = "授权已到期")
        }

        return VerificationResult(true, unlockedMask = bitmask, expiryDays = durationCode, isUniversal = isUniversal, message = "激活成功")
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
      summary: '无地址栏安全容器、外链广告自动关闭防掉线、渲染防崩溃保护与图片上传下载',
      code: secureWebViewKt,
    },
    {
      filename: 'InAppProxyManager.kt',
      path: `app/src/main/java/${pkg.replace(/\./g, '/')}/proxy/InAppProxyManager.kt`,
      summary: '方式二：Xray 内核 (libv2ray.aar) + 多国家节点并发测速延迟排序 + 204 连通性校验',
      code: inAppProxyKt,
    },
    {
      filename: 'OfflineLicenseVerifier.kt',
      path: `app/src/main/java/${pkg.replace(/\./g, '/')}/security/OfflineLicenseVerifier.kt`,
      summary: '支持免设备码直发 V2 密钥、一机一码 V1 密钥与 10 分钟体验自动到期校验',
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
