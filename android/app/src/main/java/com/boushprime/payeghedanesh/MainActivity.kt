package com.boushprime.payeghedanesh

import android.app.Activity
import android.app.AlertDialog
import android.app.DownloadManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import android.os.Environment
import android.view.Menu
import android.view.MenuItem
import android.view.View
import android.webkit.CookieManager
import android.webkit.URLUtil
import android.webkit.ValueCallback
import android.webkit.WebChromeClient
import android.webkit.WebResourceError
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebSettings
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.EditText
import android.widget.TextView
import android.widget.Toast

/**
 * پوسته اندروید پایگاه دانش راهبر سیستم — WebView دور اپ وب v2.4.
 * آدرس سرور (Go روی پورت ۳۰۰۰، شبکه محلی) در خود اپ تنظیم می‌شود
 * و در SharedPreferences می‌ماند. بدون بازنویسی فرانت‌اند.
 */
class MainActivity : Activity() {

    private lateinit var webView: WebView
    private lateinit var setupPanel: View
    private lateinit var serverUrlInput: EditText
    private lateinit var errorText: TextView
    private lateinit var retryButton: Button
    private lateinit var connectButton: Button

    private var filePathCallback: ValueCallback<Array<Uri>>? = null
    private var loadFailed = false

    private val prefs by lazy { getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE) }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_main)

        webView = findViewById(R.id.webview)
        setupPanel = findViewById(R.id.setupPanel)
        serverUrlInput = findViewById(R.id.serverUrl)
        errorText = findViewById(R.id.errorText)
        retryButton = findViewById(R.id.retryBtn)
        connectButton = findViewById(R.id.connectBtn)

        CookieManager.getInstance().setAcceptCookie(true)

        val ws = webView.settings
        ws.javaScriptEnabled = true
        ws.domStorageEnabled = true
        ws.allowFileAccess = false
        ws.allowContentAccess = true
        ws.cacheMode = WebSettings.LOAD_DEFAULT
        ws.setSupportZoom(true)
        ws.builtInZoomControls = true
        ws.displayZoomControls = false
        ws.useWideViewPort = true
        ws.loadWithOverviewMode = true

        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val scheme = request.url.scheme ?: return false
                return if (scheme == "http" || scheme == "https") {
                    false // ناوبری وب داخل خود WebView بماند
                } else {
                    try {
                        startActivity(Intent(Intent.ACTION_VIEW, request.url))
                    } catch (_: Exception) {
                    }
                    true
                }
            }

            override fun onPageStarted(view: WebView, url: String?, favicon: android.graphics.Bitmap?) {
                // STABILITY-v2.4.2 (v1.1.1): a fresh navigation resets the
                // failure flag — otherwise a menu refresh after a failed
                // load would leave the setup panel visible even though the
                // page just loaded fine (loadFailed stayed true).
                loadFailed = false
            }

            override fun onReceivedError(view: WebView, request: WebResourceRequest, error: WebResourceError) {
                if (request.isForMainFrame) {
                    loadFailed = true
                    showSetup(getString(R.string.error_unreachable), showRetry = true)
                }
            }

            override fun onReceivedHttpError(
                view: WebView,
                request: WebResourceRequest,
                errorResponse: WebResourceResponse
            ) {
                if (request.isForMainFrame && errorResponse.statusCode >= 400) {
                    loadFailed = true
                    showSetup(getString(R.string.error_unreachable), showRetry = true)
                }
            }

            override fun onPageFinished(view: WebView, url: String?) {
                if (!loadFailed) {
                    setupPanel.visibility = View.GONE
                    webView.visibility = View.VISIBLE
                }
            }
        }

        webView.webChromeClient = object : WebChromeClient() {
            override fun onShowFileChooser(
                view: WebView,
                callback: ValueCallback<Array<Uri>>,
                params: FileChooserParams
            ): Boolean {
                filePathCallback?.onReceiveValue(null)
                filePathCallback = callback
                val intent = Intent(Intent.ACTION_GET_CONTENT)
                intent.addCategory(Intent.CATEGORY_OPENABLE)
                intent.type = "*/*"
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                startActivityForResult(
                    Intent.createChooser(intent, getString(R.string.choose_file)),
                    FILE_CHOOSER_REQ
                )
                return true
            }
        }

        // دانلودها (مثلاً خروجی بکاپ) با DownloadManager سیستم
        webView.setDownloadListener { url, _, contentDisposition, mimeType, _ ->
            try {
                val req = DownloadManager.Request(Uri.parse(url))
                req.setMimeType(mimeType)
                req.addRequestHeader("User-Agent", webView.settings.userAgentString)
                req.setTitle(URLUtil.guessFileName(url, contentDisposition, mimeType))
                req.setDestinationInExternalPublicDir(
                    Environment.DIRECTORY_DOWNLOADS,
                    URLUtil.guessFileName(url, contentDisposition, mimeType)
                )
                req.setNotificationVisibility(
                    DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED
                )
                (getSystemService(Context.DOWNLOAD_SERVICE) as DownloadManager).enqueue(req)
                Toast.makeText(this, getString(R.string.download_started), Toast.LENGTH_SHORT).show()
            } catch (_: Exception) {
                try {
                    startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(url)))
                } catch (_: Exception) {
                }
            }
        }

        connectButton.setOnClickListener { saveAndLoad() }
        retryButton.setOnClickListener { loadSavedUrl() }

        val saved = prefs.getString(KEY_URL, null)
        if (saved.isNullOrBlank()) {
            showSetup(null, showRetry = false)
        } else {
            loadSavedUrl()
        }
    }

    override fun onCreateOptionsMenu(menu: Menu): Boolean {
        menuInflater.inflate(R.menu.main_menu, menu)
        return true
    }

    override fun onOptionsItemSelected(item: MenuItem): Boolean {
        return when (item.itemId) {
            R.id.menu_refresh -> {
                webView.reload()
                true
            }
            R.id.menu_change_server -> {
                showSetup(null, showRetry = false)
                true
            }
            else -> super.onOptionsItemSelected(item)
        }
    }

    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            AlertDialog.Builder(this)
                .setTitle(R.string.exit_title)
                .setMessage(R.string.exit_message)
                .setPositiveButton(R.string.exit_yes) { _, _ -> finish() }
                .setNegativeButton(R.string.exit_no, null)
                .show()
        }
    }

    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        if (requestCode == FILE_CHOOSER_REQ) {
            val callback = filePathCallback
            filePathCallback = null
            if (callback == null) return
            if (resultCode != RESULT_OK || data == null) {
                callback.onReceiveValue(null)
                return
            }
            val uris = ArrayList<Uri>()
            data.data?.let { uris.add(it) }
            data.clipData?.let { clip ->
                for (i in 0 until clip.itemCount) {
                    clip.getItemAt(i).uri?.let { uris.add(it) }
                }
            }
            callback.onReceiveValue(if (uris.isEmpty()) null else uris.toTypedArray())
            return
        }
        super.onActivityResult(requestCode, resultCode, data)
    }

    override fun onDestroy() {
        webView.destroy()
        super.onDestroy()
    }

    private fun normalizeUrl(raw: String): String? {
        var url = raw.trim()
        if (url.isEmpty()) return null
        if (!url.startsWith("http://") && !url.startsWith("https://")) {
            url = "http://$url"
        }
        while (url.endsWith("/")) url = url.dropLast(1)
        if (url == "http://" || url == "https://") return null
        return url
    }

    private fun saveAndLoad() {
        val url = normalizeUrl(serverUrlInput.text.toString())
        if (url == null) {
            errorText.text = getString(R.string.url_empty)
            errorText.visibility = View.VISIBLE
            return
        }
        prefs.edit().putString(KEY_URL, url).apply()
        loadUrl(url)
    }

    private fun loadSavedUrl() {
        val url = prefs.getString(KEY_URL, null)
        if (url.isNullOrBlank()) {
            showSetup(null, showRetry = false)
        } else {
            loadUrl(url)
        }
    }

    private fun loadUrl(url: String) {
        loadFailed = false
        setupPanel.visibility = View.GONE
        webView.visibility = View.VISIBLE
        webView.loadUrl(url)
    }

    private fun showSetup(errorMessage: String?, showRetry: Boolean) {
        val saved = prefs.getString(KEY_URL, null)
        if (serverUrlInput.text.isNullOrBlank() && !saved.isNullOrBlank()) {
            serverUrlInput.setText(saved)
        }
        if (errorMessage != null) {
            errorText.text = errorMessage
            errorText.visibility = View.VISIBLE
        } else {
            errorText.visibility = View.GONE
        }
        retryButton.visibility = if (showRetry) View.VISIBLE else View.GONE
        webView.visibility = View.INVISIBLE
        setupPanel.visibility = View.VISIBLE
    }

    companion object {
        private const val PREFS_NAME = "payegh"
        private const val KEY_URL = "server_url"
        private const val FILE_CHOOSER_REQ = 1001
    }
}
