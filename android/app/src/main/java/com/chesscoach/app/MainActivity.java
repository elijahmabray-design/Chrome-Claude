package com.chesscoach.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.window.OnBackInvokedDispatcher;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;

import androidx.annotation.NonNull;
import androidx.webkit.WebViewAssetLoader;
import androidx.webkit.WebViewClientCompat;

import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.io.Reader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Iterator;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Hosts the Chess Coach web app (assets/www) in a WebView.
 *
 * - Assets are served from https://appassets.androidplatform.net/assets/www/ so the
 *   Stockfish WASM worker and fetch() work like on a normal website.
 * - /chesscom/... is proxied natively to api.chess.com with an app User-Agent (chess.com's
 *   Cloudflare challenges requests that look like browsers).
 * - Text shared to the app (chess.com → Share → PGN / link) is handed to the web app.
 */
public class MainActivity extends Activity {
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String START_URL = ORIGIN + "/assets/www/index.html";
    private static final String USER_AGENT = "ChessCoachApp/1.0 (Android; personal coaching app)";

    private WebView webView;
    private boolean pageReady = false;
    private String pendingShare = null;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        webView = new WebView(this);
        setContentView(webView);

        WebSettings s = webView.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setMediaPlaybackRequiresUserGesture(true);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW); // http:// Iron Flag server
        s.setTextZoom(100);

        final WebViewAssetLoader assets = new WebViewAssetLoader.Builder()
                .addPathHandler("/assets/", new WebViewAssetLoader.AssetsPathHandler(this))
                .build();

        webView.setWebChromeClient(new WebChromeClient());
        webView.addJavascriptInterface(new NativeHttp(), "NativeHttp");
        webView.setWebViewClient(new WebViewClientCompat() {
            @Override
            public WebResourceResponse shouldInterceptRequest(@NonNull WebView view, @NonNull WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost()) && u.getPath() != null
                        && u.getPath().startsWith("/chesscom/")) {
                    return proxyChessCom(u);
                }
                WebResourceResponse r = assets.shouldInterceptRequest(u);
                if (r != null && u.getPath() != null && u.getPath().endsWith(".wasm")) {
                    r.setMimeType("application/wasm");
                }
                return r;
            }

            @Override
            public boolean shouldOverrideUrlLoading(@NonNull WebView view, @NonNull WebResourceRequest req) {
                Uri u = req.getUrl();
                if ("appassets.androidplatform.net".equals(u.getHost())) return false;
                try {
                    startActivity(new Intent(Intent.ACTION_VIEW, u));
                } catch (Exception ignored) {
                }
                return true;
            }

            @Override
            public void onPageFinished(WebView view, String url) {
                pageReady = true;
                flushShare();
            }
        });

        handleIntent(getIntent());
        webView.loadUrl(START_URL);

        // Android 13+ (and required for targetSdk 36): route Back through the web app's history.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                    OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::handleBack);
        }
    }

    private void handleBack() {
        webView.evaluateJavascript("window.appBack ? window.appBack() : false", value -> {
            if (!"true".equals(value)) finish();
        });
    }

    // ---- NativeHttp: lets the web app talk to Iron Flag (Ollama) on the local network -------------
    // WebView pages can't reliably reach plain-http LAN addresses (CORS, mixed content, local
    // network rules), so the request runs here and the response streams back in chunks.
    private final ExecutorService httpPool = Executors.newCachedThreadPool();
    private final Map<String, HttpURLConnection> activeHttp = new ConcurrentHashMap<>();
    private final java.util.Set<String> cancelledHttp = ConcurrentHashMap.newKeySet();

    private class NativeHttp {
        @JavascriptInterface
        public void request(String id, String method, String url, String headersJson, String body) {
            httpPool.execute(() -> runHttp(id, method, url, headersJson, body));
        }

        @JavascriptInterface
        public void cancel(String id) {
            cancelledHttp.add(id);
            HttpURLConnection c = activeHttp.remove(id);
            if (c != null) httpPool.execute(c::disconnect);
        }
    }

    private void runHttp(String id, String method, String url, String headersJson, String body) {
        HttpURLConnection c = null;
        try {
            Uri u = Uri.parse(url);
            String scheme = u.getScheme();
            if (!"http".equals(scheme) && !"https".equals(scheme)) throw new IOException("Only http(s) URLs are allowed");
            c = (HttpURLConnection) new URL(url).openConnection();
            activeHttp.put(id, c);
            c.setRequestMethod(method == null ? "GET" : method);
            c.setConnectTimeout(10000);
            c.setReadTimeout(300000); // a home PC can take a while to load a model
            if (headersJson != null && !headersJson.isEmpty()) {
                JSONObject h = new JSONObject(headersJson);
                for (Iterator<String> it = h.keys(); it.hasNext(); ) {
                    String k = it.next();
                    c.setRequestProperty(k, h.getString(k));
                }
            }
            if (body != null) {
                c.setDoOutput(true);
                byte[] b = body.getBytes(StandardCharsets.UTF_8);
                c.setFixedLengthStreamingMode(b.length);
                try (OutputStream os = c.getOutputStream()) {
                    os.write(b);
                }
            }
            int code = c.getResponseCode();
            emit(id, "status", String.valueOf(code));
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            if (in != null) {
                try (Reader r = new InputStreamReader(in, StandardCharsets.UTF_8)) {
                    char[] buf = new char[4096];
                    int n;
                    while ((n = r.read(buf)) > 0) emit(id, "chunk", new String(buf, 0, n));
                }
            }
            emit(id, "end", "");
        } catch (Exception e) {
            if (!cancelledHttp.remove(id)) emit(id, "error", String.valueOf(e.getMessage()));
        } finally {
            activeHttp.remove(id);
            if (c != null) c.disconnect();
        }
    }

    private void emit(String id, String type, String data) {
        String js = "window.__nativeHttp&&window.__nativeHttp(" + JSONObject.quote(id) + "," + JSONObject.quote(type) + ","
                + JSONObject.quote(data) + ")";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private WebResourceResponse proxyChessCom(Uri u) {
        String path = u.getEncodedPath().substring("/chesscom".length());
        String target = "https://api.chess.com" + path + (u.getEncodedQuery() != null ? "?" + u.getEncodedQuery() : "");
        HttpURLConnection c = null;
        try {
            c = (HttpURLConnection) new URL(target).openConnection();
            c.setRequestProperty("User-Agent", USER_AGENT);
            c.setRequestProperty("Accept", "application/json");
            c.setConnectTimeout(15000);
            c.setReadTimeout(30000);
            int code = c.getResponseCode();
            InputStream in = code >= 400 ? c.getErrorStream() : c.getInputStream();
            byte[] body = in != null ? readAll(in) : new byte[0];
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "no-store");
            String reason = c.getResponseMessage();
            if (reason == null || reason.isEmpty()) reason = code >= 400 ? "Error" : "OK";
            return new WebResourceResponse("application/json", "utf-8", code, reason, headers,
                    new java.io.ByteArrayInputStream(body));
        } catch (IOException e) {
            byte[] err = ("{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}").getBytes(StandardCharsets.UTF_8);
            return new WebResourceResponse("application/json", "utf-8", 502, "Bad Gateway",
                    new HashMap<>(), new java.io.ByteArrayInputStream(err));
        } finally {
            if (c != null) c.disconnect();
        }
    }

    private static byte[] readAll(InputStream in) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buf = new byte[16384];
        int n;
        while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        in.close();
        return out.toByteArray();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIntent(intent);
    }

    private void handleIntent(Intent intent) {
        if (intent == null) return;
        String text = null;
        if (Intent.ACTION_SEND.equals(intent.getAction())) {
            CharSequence t = intent.getCharSequenceExtra(Intent.EXTRA_TEXT);
            if (t != null) text = t.toString();
            if (text == null) {
                Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream != null) text = readUri(stream);
            }
        } else if (Intent.ACTION_VIEW.equals(intent.getAction()) && intent.getData() != null) {
            text = readUri(intent.getData());
        }
        if (text != null && !text.trim().isEmpty()) {
            pendingShare = text;
            flushShare();
        }
    }

    private String readUri(Uri uri) {
        try (InputStream in = getContentResolver().openInputStream(uri)) {
            if (in == null) return null;
            byte[] b = readAll(in);
            if (b.length > 2_000_000) return null;
            return new String(b, StandardCharsets.UTF_8);
        } catch (Exception e) {
            return null;
        }
    }

    private void flushShare() {
        if (!pageReady || pendingShare == null) return;
        String js = "(function(t){if(window.onSharedText){window.onSharedText(t);}else{window.__pendingShare=t;}})("
                + JSONObject.quote(pendingShare) + ")";
        pendingShare = null;
        webView.evaluateJavascript(js, null);
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleBack(); // Android 12 and older
    }
}
