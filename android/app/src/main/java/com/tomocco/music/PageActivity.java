package com.tomocco.music;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.Context;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Bundle;
import android.view.Gravity;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.ImageButton;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import java.util.ArrayList;
import java.util.List;

/**
 * Google's own sign-in page (or a page YouTube wants you to see), in a window of its own. The address is shown at the top.
 * The app sees none of what's typed; it only notices when the page has reached YouTube Music.
 */
public class PageActivity extends Activity {
    private WebView web;
    private boolean add, showing;
    private String back, first;
    private boolean over;
    private final List<String> steps = new ArrayList<>();

    static void open(Context c, String url, boolean add, String back) {
        c.startActivity(new Intent(c, PageActivity.class).putExtra("url", url).putExtra("add", add).putExtra("back", back).addFlags(c instanceof Activity ? 0 : Intent.FLAG_ACTIVITY_NEW_TASK));
    }

    @Override
    @SuppressLint("SetJavaScriptEnabled")
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        first = getIntent().getStringExtra("url");
        add = getIntent().getBooleanExtra("add", false);
        back = getIntent().getStringExtra("back");
        showing = first != null && !first.startsWith("https://accounts.google.com/");
        float d = getResources().getDisplayMetrics().density;

        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        LinearLayout bar = new LinearLayout(this);
        bar.setGravity(Gravity.CENTER_VERTICAL);
        ImageButton x = new ImageButton(this);
        x.setImageResource(R.drawable.ic_close);
        x.setContentDescription("Close");
        x.setBackgroundColor(Color.TRANSPARENT);
        x.setOnClickListener((v) -> finish());
        bar.addView(x, new LinearLayout.LayoutParams((int) (56 * d), (int) (56 * d)));
        TextView t = new TextView(this);
        t.setTextColor(Color.rgb(0xEC, 0xEC, 0xF0));
        t.setTextSize(15);
        t.setSingleLine();
        bar.addView(t, new LinearLayout.LayoutParams(0, ViewGroup.LayoutParams.WRAP_CONTENT, 1));
        l.addView(bar);
        web = new WebView(this);
        l.addView(web, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        FrameLayout root = new FrameLayout(this);
        root.addView(l);
        setContentView(root);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
            androidx.core.graphics.Insets s = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout() | WindowInsetsCompat.Type.ime());
            v.setPadding(s.left, s.top, s.right, s.bottom);
            return WindowInsetsCompat.CONSUMED;
        });

        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(false);
        s.setAllowContentAccess(false);
        CookieManager.getInstance().setAcceptThirdPartyCookies(web, true);
        web.setWebViewClient(new WebViewClient() {
            @Override
            public void onPageStarted(WebView v, String url, Bitmap i) {
                Uri u = Uri.parse(url);
                t.setText(u.getHost());
                note(u.getHost() + String.valueOf(u.getPath()).replaceAll("[^/]{25,}", "…").replaceAll("/[^/]*(@|%40)[^/]*", "/…"));
                reached(url);
            }

            @Override
            public void doUpdateVisitedHistory(WebView v, String url, boolean again) {
                if (url != null && url.matches("https://accounts\\.google\\.com/[^?#]*signin/rejected.*")) say("Google didn’t allow this sign-in", "This happens now and then. Trying again a little later usually helps.");
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
                return !"https".equals(r.getUrl().getScheme());
            }

            @Override
            public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
                if (r.isForMainFrame() && !over) {
                    note("didn't load: " + e.getErrorCode());
                    say("The page didn’t load", "Check your internet connection, then try again.");
                }
            }
        });
        web.loadUrl(first);
    }

    private void note(String s) {
        if (steps.size() < 40 && (steps.isEmpty() || !steps.get(steps.size() - 1).equals(s))) steps.add(s);
    }

    private void reached(String url) {
        if (showing || over || !url.startsWith("https://music.youtube.com")) return;
        if (add && back != null) {
            // signing in makes the new account the default: hand that back, and keep the music playing
            String to = back;
            back = null;
            web.post(() -> web.loadUrl(to));
            web.postDelayed(this::finish, 10000);
            return;
        }
        over = true;
        CookieManager.getInstance().flush();
        Engine e = Engine.get(this);
        if (!add) e.reload(Engine.YTM);
        finish();
    }

    private void say(String title, String text) {
        if (isFinishing() || over) return;
        new AlertDialog.Builder(this).setTitle(title).setMessage(text).setPositiveButton("Try again", (a, b) -> web.loadUrl(first)).setNegativeButton("Close", (a, b) -> finish()).show();
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (web.canGoBack()) web.goBack();
        else super.onBackPressed();
    }

    @Override
    protected void onDestroy() {
        if (!showing) Log.trouble("sign-in window closed", String.join(" > ", steps));
        Engine e = Engine.peek();
        if (e != null && isFinishing()) {
            if (add) e.emit("accounts:changed", "null");
            if (showing) e.reload(Engine.YTM);
        }
        web.stopLoading();
        ((ViewGroup) web.getParent()).removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
