package com.tomocco.music;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/**
 * Looks on GitHub for a newer version, gets it, and hands it to Android, which asks you and installs it.
 * Android itself refuses anything that isn't signed with the same key as the app you have.
 */
final class Updater {
    private static final String FROM = "https://github.com/Tomo4t/tomocco-music/releases/download/android/";
    private static final long EVERY = 4 * 3600 * 1000L;
    private final Engine engine;
    private final ExecutorService work = Executors.newSingleThreadExecutor();
    private long lastCheck;
    private boolean busy;
    private File file;
    private JSONObject state = new JSONObject();
    private int fails;

    Updater(Engine e) {
        engine = e;
    }

    /** Every time the window opens, but not more than every few hours. */
    void soon() {
        engine.main.postDelayed(() -> {
            if (System.currentTimeMillis() - lastCheck > EVERY) check(false);
        }, 6000);
    }

    void tell() {
        if (state.length() > 0) engine.emit("update:state", state.toString());
    }

    private void set(String status, String latest, double progress, String extra) {
        engine.main.post(() -> {
            try {
                state = new JSONObject().put("status", status).putOpt("latest", latest).put("progress", progress).put("fails", fails);
                if (status.equals("error")) state.put("error", extra);
                else if (extra != null) state.put("note", extra);
            } catch (Exception ignored) {
            }
            tell();
        });
    }

    void check(boolean asked) {
        if (busy) return;
        busy = true;
        lastCheck = System.currentTimeMillis();
        work.execute(() -> {
            try {
                if (asked) set("checking", null, 0, null);
                JSONObject j = new JSONObject(new String(get(FROM + "android.json?" + System.currentTimeMillis() / 60000, null, 0, null), "UTF-8"));
                String v = j.getString("version");
                if (j.getInt("code") <= BuildConfig.VERSION_CODE) {
                    fails = 0;
                    set("none", v, 0, "you have the newest version");
                    return;
                }
                File out = new File(engine.app.getCacheDir(), "out/TomoccoMusic-" + v.replaceAll("[^0-9.]", "") + ".apk");
                if (!out.exists() || !sha(out).equalsIgnoreCase(j.getString("sha256"))) {
                    File[] old = out.getParentFile().listFiles((d, n) -> n.endsWith(".apk") || n.endsWith(".part"));
                    if (old != null) for (File f : old) f.delete();
                    out.getParentFile().mkdirs();
                    File part = new File(out.getPath() + ".part");
                    set("downloading", v, 0, null);
                    get(FROM + j.getString("file") + "?" + v, part, j.optLong("size"), v);
                    if (!sha(part).equalsIgnoreCase(j.getString("sha256"))) throw new IOException("the download was damaged");
                    if (!part.renameTo(out)) throw new IOException("no space to keep it");
                }
                file = out;
                fails = 0;
                set("ready", v, 1, null);
            } catch (Exception e) {
                fails++;
                Log.trouble("update", e.toString());
                String m = e instanceof java.net.UnknownHostException ? "no internet" : String.valueOf(e.getMessage());
                if (asked || fails > 1) set("error", null, 0, m);
            } finally {
                engine.main.post(() -> busy = false);
            }
        });
    }

    private byte[] get(String url, File to, long size, String v) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(15000);
        c.setReadTimeout(20000);
        c.setRequestProperty("User-Agent", "TomoccoMusic/" + BuildConfig.VERSION_NAME);
        if (c.getResponseCode() != 200) throw new IOException("GitHub answered " + c.getResponseCode());
        try (InputStream in = c.getInputStream()) {
            ByteArrayOutputStream mem = to == null ? new ByteArrayOutputStream() : null;
            try (FileOutputStream f = to == null ? null : new FileOutputStream(to)) {
                byte[] b = new byte[32768];
                long got = 0, told = 0;
                for (int k; (k = in.read(b)) > 0; ) {
                    if (f != null) f.write(b, 0, k);
                    else mem.write(b, 0, k);
                    got += k;
                    if (f != null && size > 0 && System.currentTimeMillis() - told > 300) {
                        told = System.currentTimeMillis();
                        set("downloading", v, Math.min(1, got / (double) size), null);
                    }
                }
            }
            return mem == null ? null : mem.toByteArray();
        } finally {
            c.disconnect();
        }
    }

    private static String sha(File f) throws IOException {
        try (InputStream in = new java.io.FileInputStream(f)) {
            MessageDigest d = MessageDigest.getInstance("SHA-256");
            byte[] b = new byte[65536];
            for (int k; (k = in.read(b)) > 0; ) d.update(b, 0, k);
            StringBuilder s = new StringBuilder();
            for (byte x : d.digest()) s.append(String.format("%02x", x));
            return s.toString();
        } catch (java.security.NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }

    void install() {
        if (file == null || !file.exists()) {
            check(true);
            return;
        }
        Context c = engine.front();
        try {
            if (!c.getPackageManager().canRequestPackageInstalls()) {
                // once: "allow this app to install updates"
                c.startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + c.getPackageName())).addFlags(c instanceof Activity ? 0 : Intent.FLAG_ACTIVITY_NEW_TASK));
                return;
            }
            Uri u = FileProvider.getUriForFile(c, c.getPackageName() + ".files", file);
            c.startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, "application/vnd.android.package-archive").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK));
        } catch (Exception e) {
            Log.trouble("install", e.toString());
            set("error", null, 0, "couldn't open the installer");
        }
    }
}
