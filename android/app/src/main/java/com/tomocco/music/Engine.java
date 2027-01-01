package com.tomocco.music;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.content.MutableContextWrapper;
import android.content.pm.PackageInfo;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.graphics.Rect;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebStorage;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import androidx.core.content.FileProvider;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * The two pages the app is made of: the screens you see, and the hidden YouTube Music page the music comes from.
 * They belong to the app, not to its window, so the music and its queue go on when the window is gone.
 * Everything here runs on the main thread.
 */
@SuppressLint("SetJavaScriptEnabled")
final class Engine {
    static final String YTM = "https://music.youtube.com/";
    static final String HOME = "https://appassets.androidplatform.net/web/index.html";
    private static final String ORIGIN = "https://appassets.androidplatform.net";
    private static final String CONTINUE = "https://www.youtube.com/signin?action_handle_signin=true&next=" + Uri.encode(YTM);
    static final String LOGIN = "https://accounts.google.com/ServiceLogin?ltmpl=music&service=youtube&continue=" + Uri.encode(CONTINUE);
    static final String ADD = LOGIN.replace("/ServiceLogin?", "/AddSession?passive=false&");

    @SuppressLint("StaticFieldLeak") // (it only ever holds the app's own context; the window comes and goes)
    private static Engine me;

    static Engine get(Context c) {
        if (me == null) me = new Engine(c.getApplicationContext());
        return me;
    }

    static Engine peek() {
        return me;
    }

    interface Done {
        void with(boolean ok, String json);
    }

    final Context app;
    final Handler main = new Handler(Looper.getMainLooper());
    final Media media;
    final LocalMusic files;
    final Updater updater;
    private final MutableContextWrapper base;
    private MainActivity window;
    private WebView ui;
    private WebView player;
    private JavaScriptReplyProxy uiPort;
    private int top, bottom; // the status bar and the gesture bar, in the page's own pixels

    private Engine(Context c) {
        app = c;
        base = new MutableContextWrapper(c);
        media = new Media(this);
        files = new LocalMusic(c);
        updater = new Updater(this);
        CookieManager.getInstance().setAcceptCookie(true);
        makePlayer();
        makeUi();
    }

    // ---------------- the window ----------------
    void attach(MainActivity a) {
        window = a;
        base.setBaseContext(a);
        place(player, false);
        place(ui, true);
        updater.soon();
    }

    void detach(MainActivity a) {
        if (window != a) return;
        window = null;
        base.setBaseContext(app);
        for (WebView w : new WebView[] {ui, player}) if (w != null && w.getParent() != null) ((ViewGroup) w.getParent()).removeView(w);
    }

    /** The hidden page keeps its size, but only a sliver of it is under the screens, so it costs next to nothing to draw. */
    private void place(WebView w, boolean front) {
        if (window == null || w == null) return;
        if (w.getParent() != null) ((ViewGroup) w.getParent()).removeView(w);
        FrameLayout.LayoutParams p = new FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT);
        if (front) window.root.addView(w, p);
        else {
            w.setTranslationX(window.getResources().getDisplayMetrics().widthPixels - 2);
            window.root.addView(w, 0, p);
        }
    }

    void insets(int t, int b) {
        top = t;
        bottom = b;
        ui.evaluateJavascript("(s=>{if(!s)return;s.setProperty('--sat','" + t + "px');s.setProperty('--sab','" + b + "px')})(document.documentElement?.style)", null);
    }

    void back(Activity a) {
        ui.evaluateJavascript("window.__back ? window.__back() : false", (r) -> {
            if (!"true".equals(r)) a.moveTaskToBack(true);
        });
    }

    void openPlayer() {
        ui.evaluateJavascript("window.__openPlayer && window.__openPlayer()", null);
    }

    // ---------------- pages ----------------
    /** Android stops a page when its window is gone from the screen. Ours has to go on: it runs the queue. */
    private static class Page extends WebView {
        Page(Context c) {
            super(c);
        }

        @Override
        protected void onWindowVisibilityChanged(int v) {
            super.onWindowVisibilityChanged(View.VISIBLE);
        }
    }

    private WebView makePage() {
        WebView w = new Page(base);
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        s.setTextZoom(100);
        s.setSupportZoom(false);
        w.setBackgroundColor(Color.rgb(0x18, 0x18, 0x1B));
        w.setOverScrollMode(View.OVER_SCROLL_NEVER);
        w.setVerticalScrollBarEnabled(false);
        w.setHorizontalScrollBarEnabled(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(w, true);
        return w;
    }

    private String asset(String name) {
        try (InputStream in = app.getAssets().open(name)) {
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            byte[] b = new byte[16384];
            for (int k; (k = in.read(b)) > 0; ) o.write(b, 0, k);
            return new String(o.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    /** The app is drawn by Android's own browser part, which updates through the Play Store. A very old one can't do it. */
    static boolean supported(Context c) {
        PackageInfo p = WebViewCompat.getCurrentWebViewPackage(c);
        try {
            if (p != null && Integer.parseInt(p.versionName.split("\\.")[0]) < 111) return false;
        } catch (NumberFormatException ignored) {
        }
        return WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT);
    }

    String webView() {
        PackageInfo p = WebViewCompat.getCurrentWebViewPackage(app);
        return p == null ? "?" : p.packageName + " " + p.versionName;
    }

    // ---------------- the screens ----------------
    private void makeUi() {
        ui = makePage();
        WebViewCompat.addWebMessageListener(ui, "__tmPort", Collections.singleton(ORIGIN), (v, m, origin, isMain, reply) -> {
            if (v != ui || !isMain || m.getData() == null) return;
            uiPort = reply;
            String s = m.getData();
            int a = s.indexOf('|'), b = s.indexOf('|', a + 1);
            String id = s.substring(0, a);
            try {
                handle(s.substring(a + 1, b), new JSONArray(s.substring(b + 1)), (ok, json) -> {
                    if (!id.equals("0")) post(reply, "r|" + id + "|" + (ok ? "1" : "0") + json);
                });
            } catch (Exception e) {
                Log.trouble("bridge", e.toString());
                if (!id.equals("0")) post(reply, "r|" + id + "|0" + JSONObject.quote(String.valueOf(e.getMessage())));
            }
        });
        WebViewCompat.addDocumentStartJavaScript(ui, asset("bridge-ui.js"), Collections.singleton(ORIGIN));
        ui.setWebChromeClient(new WebChromeClient());
        ui.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
                return serve(r);
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                if (r.getUrl().toString().startsWith(ORIGIN + "/")) return false;
                open(r.getUrl().toString());
                return true;
            }

            @Override
            public void onPageStarted(WebView v, String url, Bitmap i) {
                insets(top, bottom);
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                insets(top, bottom);
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (v == ui) gone(d);
                return true;
            }
        });
        ui.loadUrl(HOME);
    }

    /** The app's own files and your music. Nothing else is reachable from the screens' address. */
    private WebResourceResponse serve(WebResourceRequest r) {
        Uri u = r.getUrl();
        if (!"appassets.androidplatform.net".equals(u.getHost())) return null;
        String p = u.getPath() == null ? "" : u.getPath();
        try {
            if (p.startsWith("/local/")) return files.serve(p.substring(7), r.getRequestHeaders());
            if (p.startsWith("/web/") && !p.contains("..")) {
                String type = p.endsWith(".html") ? "text/html" : p.endsWith(".js") ? "text/javascript" : p.endsWith(".css") ? "text/css" : p.endsWith(".woff2") ? "font/woff2" : p.endsWith(".png") ? "image/png" : "application/octet-stream";
                return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, app.getAssets().open(p.substring(1)));
            }
        } catch (IOException ignored) {
        }
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", Collections.emptyMap(), new java.io.ByteArrayInputStream(new byte[0]));
    }

    private void post(JavaScriptReplyProxy p, String s) {
        try {
            p.postMessage(s);
        } catch (Exception ignored) { // that page is gone
        }
    }

    void emit(String channel, String json) {
        if (uiPort != null) post(uiPort, "e|" + channel + "|" + json);
    }

    void command(String cmd, Object arg) {
        try {
            emit("mini:cmd", new JSONObject().put("cmd", cmd).putOpt("arg", arg).toString());
        } catch (JSONException ignored) {
        }
    }

    // ---------------- the hidden player ----------------
    private int visit; // which page load we're in
    private int done; // the last one that got connected
    private int retries;
    private boolean ready, offline, wasIn;
    private String authNow = "{\"loggedIn\":null}";
    private int calls;
    private final Map<Integer, Done> waiting = new HashMap<>();
    private final List<Runnable> queue = new ArrayList<>(); // what was asked before the page was there

    private void makePlayer() {
        player = makePage();
        // the picture is never seen
        WebViewCompat.addWebMessageListener(player, "__tmPort", Collections.singleton("https://music.youtube.com"), (v, m, origin, isMain, reply) -> {
            if (v != player || !isMain || m.getData() == null) return;
            String s = m.getData();
            int a = s.indexOf('|', 2);
            if (a < 0) return;
            String key = s.substring(2, a);
            if (s.charAt(0) == 'e') event(key, s.substring(a + 1));
            else {
                Done d = waiting.remove(Integer.parseInt(key));
                if (d != null) d.with(s.charAt(a + 1) == '1', s.substring(a + 2));
            }
        });
        WebViewCompat.addDocumentStartJavaScript(player, asset("bridge-ytm.js"), Collections.singleton("https://music.youtube.com"));
        String inject = asset("ytm-inject.js").replaceFirst("/\\*EARS[^*]*\\*/", java.util.regex.Matcher.quoteReplacement(asset("ears.js").replace("export function", "function")));
        player.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onJsBeforeUnload(WebView v, String url, String msg, JsResult r) {
                r.confirm(); // ("leave this page?" while a song plays: yes)
                return true;
            }

            @Override
            public boolean onJsAlert(WebView v, String url, String msg, JsResult r) {
                r.cancel();
                return true;
            }
        });
        player.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView v, String url, Bitmap i) {
                if (v != player) return;
                int n = ++visit;
                main.removeCallbacksAndMessages("visit");
                later(20000, () -> connect(n, inject)); // one file that hangs must never leave the app on "Connecting…"
                later(32000, () -> {
                    if (ready || offline || retries >= 3) return;
                    retries++;
                    player.loadUrl(YTM);
                });
            }

            @Override
            public void onPageFinished(WebView v, String url) {
                if (v == player) connect(visit, inject);
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (v != player || !r.isForMainFrame() || e.getErrorCode() == ERROR_UNKNOWN) return;
                done = visit;
                goOffline();
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                // (YouTube likes to hand a phone over to its own app: stay here)
                String h = r.getUrl().getHost();
                return !"https".equals(r.getUrl().getScheme()) || h == null || !(h.equals("youtube.com") || h.endsWith(".youtube.com") || h.endsWith(".google.com") && !h.equals("play.google.com"));
            }

            @Override
            public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) {
                if (v == player) gone(d);
                return true;
            }
        });
        player.loadUrl(YTM);
    }

    private void later(long ms, Runnable r) {
        main.postAtTime(r, "visit", SystemClock.uptimeMillis() + ms);
    }

    private void auth(JSONObject o) {
        authNow = o.toString();
        emit("ytm:auth", authNow);
    }

    private void goOffline() {
        offline = true;
        main.removeCallbacksAndMessages("visit");
        try {
            auth(new JSONObject().put("loggedIn", false).put("offline", true));
        } catch (JSONException ignored) {
        }
    }

    /** The page is there: is there really internet, and who is signed in? */
    private void connect(int n, String inject) {
        if (n != visit || done == n) return;
        String url = String.valueOf(player.getUrl());
        if (!url.startsWith("http")) return;
        done = n;
        if (!url.startsWith("https://music.youtube.com")) {
            main.removeCallbacksAndMessages("visit");
            try {
                auth(new JSONObject().put("loggedIn", false).put("url", url));
            } catch (JSONException ignored) {
            }
            return;
        }
        // YouTube Music keeps a copy of its page and shows it even without internet, so ask the network itself
        raw("online", "[]", 5000, (ok, v) -> {
            if (n != visit) return;
            if (ok && "false".equals(v)) {
                goOffline();
                return;
            }
            offline = false;
            player.evaluateJavascript(inject, (x) -> raw("cmd", "[\"loggedIn\"]", 9000, (ok2, in) -> {
                if (n != visit || !ok2) return; // (the watch loads it again)
                main.removeCallbacksAndMessages("visit");
                retries = 0;
                ready = true;
                boolean logged = "true".equals(in);
                if (wasIn && !logged) Log.trouble("signed out", "YouTube Music no longer knows this account");
                wasIn = logged;
                CookieManager.getInstance().flush();
                List<Runnable> q = new ArrayList<>(queue);
                queue.clear();
                try {
                    auth(new JSONObject().put("loggedIn", logged).put("url", url));
                } catch (JSONException ignored) {
                }
                for (Runnable r : q) r.run();
            }));
        });
    }

    /** Runs a function of the player page. */
    private void raw(String f, String args, long limit, Done d) {
        int id = ++calls;
        waiting.put(id, d);
        player.evaluateJavascript("window.__tmCall&&(__tmCall(" + id + "," + JSONObject.quote(f) + "," + args + "),1)", (r) -> {
            if (!"1".equals(r)) fail(id, "YouTube Music did not load");
        });
        main.postDelayed(() -> fail(id, "YouTube Music did not answer"), limit);
    }

    private void fail(int id, String why) {
        Done d = waiting.remove(id);
        if (d != null) d.with(false, JSONObject.quote(why));
    }

    private void page(String f, String args, Done d) {
        if (ready) {
            raw(f, args, 40000, d);
            return;
        }
        boolean[] over = {false};
        Runnable go = () -> {
            if (over[0]) return;
            over[0] = true;
            raw(f, args, 40000, d);
        };
        queue.add(go);
        main.postDelayed(() -> {
            if (over[0]) return;
            over[0] = true;
            queue.remove(go);
            d.with(false, JSONObject.quote("YouTube Music did not load"));
        }, 30000);
    }

    private void event(String type, String json) {
        switch (type) {
            case "af":
                emit("audio:features", json);
                return;
            case "message":
                Log.trouble("YouTube says", json);
                return;
            case "error":
            case "stalled":
                Log.trouble(type.equals("error") ? "song error" : "song stuck", json);
                break;
            case "status":
            case "ended":
            case "ready":
            case "remote":
            case "eq":
            case "asking":
            case "paused":
                break;
            default:
                return;
        }
        emit("ytm:event", "{\"type\":\"" + type + "\",\"data\":" + json + "}");
    }

    void reload(String url) {
        ready = false;
        retries = 0;
        offline = false;
        authNow = "{\"loggedIn\":null}";
        player.loadUrl(url);
    }

    /** YouTube's own "switch to this account" link, made to land on YouTube Music. */
    static String signin(String link) {
        if (link == null || !link.startsWith("/signin?")) return null;
        Uri u = Uri.parse("https://www.youtube.com" + link);
        Uri.Builder b = u.buildUpon().clearQuery();
        for (String k : u.getQueryParameterNames()) if (!k.equals("next")) b.appendQueryParameter(k, u.getQueryParameter(k));
        return b.appendQueryParameter("next", YTM).build().toString();
    }

    private long goneAt;
    private int goneCount;

    /** Android took a page's memory away, or it crashed: both come back, on the same song. */
    private void gone(RenderProcessGoneDetail d) {
        long now = SystemClock.elapsedRealtime();
        Log.trouble("page gone", d.didCrash() ? "crashed" : "taken by Android");
        goneCount = now - goneAt < 60000 ? goneCount + 1 : 1;
        goneAt = now;
        fresh();
        if (goneCount > 4) Log.trouble("page gone", "again and again");
    }

    private void fresh() {
        WebView a = ui, b = player;
        ui = null;
        player = null;
        uiPort = null;
        ready = false;
        offline = false;
        retries = 0;
        visit++;
        authNow = "{\"loggedIn\":null}";
        waiting.clear();
        queue.clear();
        main.removeCallbacksAndMessages("visit");
        for (WebView w : new WebView[] {a, b}) {
            if (w == null) continue;
            if (w.getParent() != null) ((ViewGroup) w.getParent()).removeView(w);
            w.destroy();
        }
        makePlayer();
        makeUi();
        place(player, false);
        place(ui, true);
    }

    // ---------------- what the screens ask for ----------------
    private void handle(String name, JSONArray a, Done d) throws JSONException {
        switch (name) {
            case "hello":
                updater.tell();
                return;
            case "page":
                page(a.getString(0), a.getJSONArray(1).toString(), d);
                return;
            case "online":
                if (!ready) d.with(true, String.valueOf(!offline));
                else raw("online", "[]", 5000, (ok, v) -> d.with(true, ok && "true".equals(v) ? "true" : "false"));
                return;
            case "auth":
                d.with(true, authNow);
                return;
            case "state":
                media.update(a.getJSONObject(0));
                return;
            case "edge":
                // the seek bar reaches the screen's edges, where Android would take the finger for its "back" swipe
                if (Build.VERSION.SDK_INT >= 29) {
                    float k = app.getResources().getDisplayMetrics().density;
                    ui.setSystemGestureExclusionRects(a.isNull(0) ? Collections.emptyList() : Collections.singletonList(new Rect(0, Math.round(a.getInt(0) * k), ui.getWidth(), Math.round(a.getInt(1) * k))));
                }
                return;
            case "haptic":
                ui.performHapticFeedback(HapticFeedbackConstants.VIRTUAL_KEY);
                return;
            case "login":
                PageActivity.open(front(), a.getBoolean(0) ? ADD : LOGIN, a.getBoolean(0), a.isNull(1) ? null : signin(a.getString(1)));
                break;
            case "showPage":
                PageActivity.open(front(), player.getUrl() == null ? YTM : player.getUrl(), false, null);
                break;
            case "switch":
                String to = signin(a.getString(0));
                if (to != null) {
                    reload(to);
                    int n = visit;
                    main.postDelayed(() -> {
                        if (!ready && visit <= n + 2) player.loadUrl(YTM);
                    }, 15000);
                }
                break;
            case "logout":
                wasIn = false;
                CookieManager.getInstance().removeAllCookies((x) -> {
                    WebStorage.getInstance().deleteOrigin("https://music.youtube.com");
                    WebStorage.getInstance().deleteOrigin("https://www.youtube.com");
                    WebStorage.getInstance().deleteOrigin("https://accounts.google.com");
                    CookieManager.getInstance().flush();
                    reload(YTM);
                });
                break;
            case "reload":
                reload(YTM);
                break;
            case "refresh":
                fresh();
                return;
            case "localList":
                files.list((j) -> d.with(true, j));
                return;
            case "localAdd":
                if (window == null) break;
                window.askMusic(() -> files.list((j) -> d.with(true, j)));
                return;
            case "copy":
                ((ClipboardManager) app.getSystemService(Context.CLIPBOARD_SERVICE)).setPrimaryClip(ClipData.newPlainText("Tomocco Music", a.getString(0)));
                break;
            case "open":
                open(a.getString(0));
                break;
            case "info":
                d.with(true, new JSONObject().put("version", BuildConfig.VERSION_NAME).put("platform", "android").toString());
                return;
            case "trouble":
                Log.trouble(a.optString(0), a.optString(1));
                return;
            case "log":
                sendLog();
                break;
            case "updateCheck":
                updater.check(true);
                break;
            case "updateInstall":
                updater.install();
                break;
            default:
                d.with(false, "\"unknown\"");
                return;
        }
        d.with(true, "null");
    }

    Context front() {
        return window != null ? window : app;
    }

    private void open(String url) {
        if (!url.startsWith("https://")) return;
        try {
            front().startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) {
            Log.trouble("open", e.toString());
        }
    }

    private void sendLog() {
        try {
            File f = new File(app.getCacheDir(), "out/Tomocco Music log.txt");
            f.getParentFile().mkdirs();
            Files.write(f.toPath(), Log.text(webView()).getBytes(StandardCharsets.UTF_8));
            Uri u = FileProvider.getUriForFile(app, app.getPackageName() + ".files", f);
            Intent i = new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_STREAM, u).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            i.setClipData(ClipData.newRawUri("", u));
            front().startActivity(Intent.createChooser(i, "Send log file").addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION));
        } catch (Exception e) {
            Log.trouble("log", e.toString());
        }
    }
}
