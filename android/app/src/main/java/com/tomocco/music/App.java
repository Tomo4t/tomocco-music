package com.tomocco.music;

import android.app.Application;
import android.os.Build;
import android.webkit.WebView;

public class App extends Application {
    @Override
    public void onCreate() {
        super.onCreate();
        Log.init(this);
        WebView.setWebContentsDebuggingEnabled(BuildConfig.DEBUG || BuildConfig.INSPECT);
        Thread.UncaughtExceptionHandler was = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((t, e) -> {
            Log.trouble("crash", android.util.Log.getStackTraceString(e));
            if (was != null) was.uncaughtException(t, e);
        });
    }
}
