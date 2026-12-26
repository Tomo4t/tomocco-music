package com.tomocco.music;

import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.IBinder;
import androidx.core.app.ServiceCompat;

/** Tells Android that music is playing, so the app isn't stopped when you leave it. */
public class PlayerService extends Service {
    private boolean inFront;

    @Override
    public int onStartCommand(Intent i, int flags, int startId) {
        Engine e = Engine.get(this);
        e.media.service = this;
        front();
        if (!e.media.playing) e.media.play(false);
        return START_NOT_STICKY;
    }

    void front() {
        try {
            ServiceCompat.startForeground(this, Media.NOTE, Engine.get(this).media.notification(), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            inFront = true;
        } catch (Exception x) {
            Log.trouble("background", x.toString());
        }
    }

    /** Paused for a while: the notification stays, but can be swiped away. */
    void rest() {
        if (inFront) ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_DETACH);
        inFront = false;
        stopSelf();
    }

    /** Swiped away from the recent apps: with music on it plays on, otherwise it's really over. */
    @Override
    public void onTaskRemoved(Intent i) {
        Engine e = Engine.peek();
        if (e != null && e.media.playing) return;
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE);
        inFront = false;
        stopSelf();
    }

    @Override
    public void onDestroy() {
        Engine e = Engine.peek();
        if (e != null && e.media.service == this) e.media.service = null;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent i) {
        return null;
    }
}
