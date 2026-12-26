package com.tomocco.music;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.Settings;
import android.view.Gravity;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;

/** The window. Everything in it belongs to Engine, which lives on without it. */
public class MainActivity extends Activity {
    FrameLayout root;
    private Engine engine;
    private Runnable afterMusic;

    @Override
    protected void onCreate(Bundle b) {
        super.onCreate(b);
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        root = new FrameLayout(this);
        setContentView(root);
        if (!Engine.supported(this)) {
            tooOld();
            return;
        }
        engine = Engine.get(this);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, in) -> {
            float d = getResources().getDisplayMetrics().density;
            androidx.core.graphics.Insets bars = in.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
            int keys = in.getInsets(WindowInsetsCompat.Type.ime()).bottom;
            v.setPadding(bars.left, 0, bars.right, keys); // the page gets shorter for the keyboard
            engine.insets(Math.round(bars.top / d), keys > 0 ? 0 : Math.round(bars.bottom / d));
            return WindowInsetsCompat.CONSUMED;
        });
        engine.attach(this);
        opened(getIntent());
    }

    private void tooOld() {
        LinearLayout l = new LinearLayout(this);
        l.setOrientation(LinearLayout.VERTICAL);
        l.setGravity(Gravity.CENTER);
        int p = (int) (28 * getResources().getDisplayMetrics().density);
        l.setPadding(p, p, p, p);
        TextView t = new TextView(this);
        t.setGravity(Gravity.CENTER);
        t.setTextSize(17);
        t.setText("Tomocco Music needs a newer “Android System WebView”. Update it in the Play Store (it’s free), then open the app again.");
        Button u = new Button(this);
        u.setText("Update WebView");
        u.setOnClickListener((v) -> {
            try {
                startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("https://play.google.com/store/apps/details?id=com.google.android.webview")));
            } catch (Exception ignored) {
            }
        });
        l.addView(t);
        l.addView(u);
        root.addView(l);
    }

    @Override
    protected void onNewIntent(Intent i) {
        super.onNewIntent(i);
        opened(i);
    }

    private void opened(Intent i) {
        if (engine != null && i != null && i.getBooleanExtra("player", false)) {
            i.removeExtra("player");
            engine.openPlayer();
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        if (engine == null) super.onBackPressed();
        else engine.back(this);
    }

    @Override
    protected void onDestroy() {
        if (engine != null) engine.detach(this);
        super.onDestroy();
    }

    // ---------------- your own files ----------------
    static String musicPermission() {
        return Build.VERSION.SDK_INT >= 33 ? Manifest.permission.READ_MEDIA_AUDIO : Manifest.permission.READ_EXTERNAL_STORAGE;
    }

    void askMusic(Runnable then) {
        if (checkSelfPermission(musicPermission()) == PackageManager.PERMISSION_GRANTED) {
            then.run();
            return;
        }
        afterMusic = then;
        asked = System.currentTimeMillis();
        requestPermissions(new String[] {musicPermission()}, 1);
    }

    private long asked;

    @Override
    public void onRequestPermissionsResult(int code, String[] p, int[] r) {
        Runnable then = afterMusic;
        afterMusic = null;
        if (then != null) then.run();
        boolean no = r.length == 0 || r[0] != PackageManager.PERMISSION_GRANTED;
        // said no for good earlier: Android doesn't even ask any more, so go where it can be changed
        if (code == 1 && no && System.currentTimeMillis() - asked < 400) startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:" + getPackageName())));
    }
}
