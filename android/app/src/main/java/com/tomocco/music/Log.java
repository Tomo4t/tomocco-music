package com.tomocco.music;

import android.content.Context;
import android.os.Build;
import java.io.File;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;

/** What goes wrong is written down, on this phone only. */
final class Log {
    private static File file;

    static void init(Context c) {
        file = new File(c.getFilesDir(), "trouble.log");
    }

    private static String now() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss'Z'", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("UTC"));
        return f.format(new Date());
    }

    static synchronized void trouble(String what, String detail) {
        String line = now() + " " + BuildConfig.VERSION_NAME + " android " + what + ": " + (detail == null ? "" : detail.length() > 3000 ? detail.substring(0, 3000) : detail) + "\n";
        android.util.Log.w("Tomocco", line.trim());
        try {
            if (file.length() > 256 * 1024) file.renameTo(new File(file.getPath() + ".old"));
            try (FileOutputStream o = new FileOutputStream(file, true)) {
                o.write(line.getBytes(StandardCharsets.UTF_8));
            }
        } catch (Exception ignored) {
        }
    }

    private static String read(File f) {
        try {
            return f.exists() ? new String(Files.readAllBytes(f.toPath()), StandardCharsets.UTF_8) : "";
        } catch (Exception e) {
            return "";
        }
    }

    /** One file to send to whoever helps: no addresses' secret parts, no mail addresses. */
    static String text(String webView) {
        String past = (read(new File(file.getPath() + ".old")) + read(file)).replaceAll("(https?://[^\\s?#\"']+)[?#][^\\s\"']*", "$1").replaceAll("[\\w.+-]+@[\\w-]+\\.[\\w.-]+", "(email)").trim();
        return "Tomocco Music " + BuildConfig.VERSION_NAME + " for Android\n" + Build.MANUFACTURER + " " + Build.MODEL + ", Android " + Build.VERSION.RELEASE + " (" + Build.VERSION.SDK_INT + ")\nWebView " + webView + "\nSaved " + now() + ", time zone " + TimeZone.getDefault().getID() + "\n\n" + (past.isEmpty() ? "Nothing went wrong so far." : past) + "\n";
    }
}
