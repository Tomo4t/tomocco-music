package com.tomocco.music;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Bundle;
import android.os.PowerManager;
import android.os.SystemClock;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Objects;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

/** What Android knows about the music: the notification, lock screen, headset and car buttons, calls that interrupt it. */
final class Media {
    static final int NOTE = 7;
    private static final String CHANNEL = "playing";
    private static final long REST = 5 * 60 * 1000; // this long paused: Android may put the app to sleep

    private final Engine engine;
    private final Context app;
    final MediaSessionCompat session;
    private final AudioManager audio;
    private final PowerManager.WakeLock awake;
    private final AudioFocusRequest focus;
    private final ExecutorService net = Executors.newSingleThreadExecutor();

    private String id, title = "", artist = "", album = "", thumb = "";
    private long duration;
    boolean playing;
    private boolean buffering, liked, own, hasFocus, resumeAfter;
    private double time;
    private long at;
    private Bitmap art;
    private String artOf;
    PlayerService service;

    Media(Engine e) {
        engine = e;
        app = e.app;
        audio = (AudioManager) app.getSystemService(Context.AUDIO_SERVICE);
        awake = ((PowerManager) app.getSystemService(Context.POWER_SERVICE)).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tomocco:music");
        awake.setReferenceCounted(false);
        NotificationChannel c = new NotificationChannel(CHANNEL, "Now playing", NotificationManager.IMPORTANCE_LOW);
        c.setShowBadge(false);
        c.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        notes().createNotificationChannel(c);
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA).setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
                .setOnAudioFocusChangeListener(this::onFocus, e.main)
                .build();
        session = new MediaSessionCompat(app, "Tomocco Music");
        session.setSessionActivity(open());
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override
            public void onPlay() {
                play(true);
            }

            @Override
            public void onPause() {
                play(false);
            }

            @Override
            public void onStop() {
                play(false);
            }

            @Override
            public void onSkipToNext() {
                engine.command("next", null);
            }

            @Override
            public void onSkipToPrevious() {
                engine.command("prev", null);
            }

            @Override
            public void onSeekTo(long ms) {
                engine.command("seek", ms / 1000.0);
            }

            @Override
            public void onCustomAction(String action, Bundle extras) {
                if ("like".equals(action)) engine.command("like", null);
            }
        }, e.main);
        // headphones pulled out: don't play on over the loudspeaker
        ContextCompat.registerReceiver(app, new BroadcastReceiver() {
            @Override
            public void onReceive(Context x, Intent i) {
                resumeAfter = false;
                play(false);
            }
        }, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY), ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    void play(boolean on) {
        if (id != null && on != playing) engine.command("toggle", null);
    }

    void toggle() {
        play(!playing);
    }

    private void onFocus(int change) {
        if (change == AudioManager.AUDIOFOCUS_GAIN) {
            hasFocus = true;
            if (resumeAfter) play(true);
            resumeAfter = false;
        } else if (change == AudioManager.AUDIOFOCUS_LOSS) {
            hasFocus = false;
            resumeAfter = false;
            play(false);
        } else if (change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
            // a call, or a voice message: on again right after
            resumeAfter = playing;
            play(false);
        } // (just a "ding": Android turns the music down by itself)
    }

    // ---------------- from the screens ----------------
    void update(JSONObject s) {
        JSONObject t = s.optJSONObject("track");
        String nid = t == null ? null : t.optString("videoId");
        boolean newSong = !Objects.equals(nid, id);
        boolean was = playing;
        boolean wasLiked = liked;
        id = nid;
        if (t == null) {
            playing = false;
            session.setActive(false);
            rest.run();
            notes().cancel(NOTE);
            return;
        }
        own = nid.startsWith("local:");
        String nt = t.optString("title"), na = t.optString("artist"), nal = t.optString("album"), nth = t.optString("thumb");
        long nd = (long) (s.optDouble("duration", 0) * 1000);
        boolean meta = newSong || !nt.equals(title) || !na.equals(artist) || !nal.equals(album) || !nth.equals(thumb) || Math.abs(nd - duration) > 900;
        title = nt;
        artist = na;
        album = nal;
        thumb = nth;
        duration = nd;
        playing = s.optBoolean("playing");
        boolean nb = s.optBoolean("buffering");
        liked = s.optBoolean("liked");
        double ntime = s.optDouble("time", 0);
        long nat = s.optLong("at", System.currentTimeMillis());
        double due = time + (was && !buffering ? (nat - at) / 1000.0 : 0);
        boolean jumped = newSong || playing != was || nb != buffering || liked != wasLiked || Math.abs(ntime - due) > 1.2;
        buffering = nb;
        if (jumped) {
            time = ntime;
            at = nat;
        }
        if (playing && !was) started();
        if (!playing && was) stopped();
        if (meta) sendMeta();
        if (jumped || meta) sendState();
        if (meta || playing != was || liked != wasLiked) show();
        if (!thumb.equals(artOf)) loadArt(thumb);
    }

    private final Runnable rest = new Runnable() {
        @Override
        public void run() {
            engine.main.removeCallbacks(this);
            if (playing) return;
            if (awake.isHeld()) awake.release();
            if (service != null) service.rest();
        }
    };

    private void started() {
        engine.main.removeCallbacks(rest);
        if (!hasFocus) hasFocus = audio.requestAudioFocus(focus) == AudioManager.AUDIOFOCUS_REQUEST_GRANTED;
        awake.acquire();
        session.setActive(true);
        try {
            ContextCompat.startForegroundService(app, new Intent(app, PlayerService.class));
        } catch (Exception e) {
            Log.trouble("background", e.toString()); // (it plays on, but Android may stop it sooner)
        }
    }

    private void stopped() {
        if (!resumeAfter && hasFocus) {
            audio.abandonAudioFocusRequest(focus);
            hasFocus = false;
        }
        engine.main.removeCallbacks(rest);
        engine.main.postDelayed(rest, REST);
    }

    // ---------------- to Android ----------------
    private void sendMeta() {
        MediaMetadataCompat.Builder b = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_MEDIA_ID, id)
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, duration > 0 ? duration : -1);
        if (art != null) b.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, art);
        session.setMetadata(b.build());
    }

    private void sendState() {
        long pos = (long) (time * 1000);
        long seen = SystemClock.elapsedRealtime() - Math.max(0, System.currentTimeMillis() - at);
        PlaybackStateCompat.Builder b = new PlaybackStateCompat.Builder()
                .setActions(PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_SKIP_TO_NEXT | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS | PlaybackStateCompat.ACTION_SEEK_TO | PlaybackStateCompat.ACTION_STOP)
                .setState(!playing ? PlaybackStateCompat.STATE_PAUSED : buffering ? PlaybackStateCompat.STATE_BUFFERING : PlaybackStateCompat.STATE_PLAYING, pos, playing && !buffering ? 1f : 0f, seen);
        if (!own) b.addCustomAction("like", liked ? "Remove from Liked Music" : "Save to Liked Music", liked ? R.drawable.ic_heart_on : R.drawable.ic_heart);
        session.setPlaybackState(b.build());
    }

    private NotificationManager notes() {
        return (NotificationManager) app.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    private PendingIntent open() {
        return PendingIntent.getActivity(app, 0, new Intent(app, MainActivity.class).putExtra("player", true).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private NotificationCompat.Action button(int icon, String label, String action) {
        return new NotificationCompat.Action(icon, label, PendingIntent.getBroadcast(app, action.hashCode(), new Intent(app, Buttons.class).setAction(action), PendingIntent.FLAG_IMMUTABLE));
    }

    Notification notification() {
        NotificationCompat.Builder b = new NotificationCompat.Builder(app, CHANNEL)
                .setSmallIcon(R.drawable.ic_mark)
                .setContentTitle(title)
                .setContentText(artist)
                .setSubText(album.isEmpty() ? null : album)
                .setLargeIcon(art)
                .setContentIntent(open())
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setCategory(NotificationCompat.CATEGORY_TRANSPORT)
                .setOngoing(playing)
                .setShowWhen(false)
                .setOnlyAlertOnce(true)
                .setColor(0xFFD9553F)
                .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);
        if (!own) b.addAction(button(liked ? R.drawable.ic_heart_on : R.drawable.ic_heart, liked ? "Unlike" : "Like", "like"));
        b.addAction(button(R.drawable.ic_prev, "Previous", "prev"));
        b.addAction(button(playing ? R.drawable.ic_pause : R.drawable.ic_play, playing ? "Pause" : "Play", "toggle"));
        b.addAction(button(R.drawable.ic_next, "Next", "next"));
        int k = own ? 0 : 1;
        b.setStyle(new androidx.media.app.NotificationCompat.MediaStyle().setMediaSession(session.getSessionToken()).setShowActionsInCompactView(k, k + 1, k + 2));
        return b.build();
    }

    private void show() {
        if (service == null) return; // (the service shows it when it starts)
        if (playing) service.front();
        else notes().notify(NOTE, notification());
    }

    private void loadArt(String of) {
        artOf = of;
        if (of.isEmpty()) {
            art = null;
            sendMeta();
            show();
            return;
        }
        net.execute(() -> {
            Bitmap b = null;
            try {
                if (of.startsWith("https://appassets.androidplatform.net/local/cover/")) b = engine.files.cover(Long.parseLong(of.substring(of.lastIndexOf('/') + 1)));
                else if (of.startsWith("https://")) {
                    HttpURLConnection c = (HttpURLConnection) new URL(of.replaceFirst("=w\\d+-h\\d+[^/]*$", "=w544-h544-l90-rj")).openConnection();
                    c.setConnectTimeout(8000);
                    c.setReadTimeout(8000);
                    try (InputStream in = c.getInputStream()) {
                        b = BitmapFactory.decodeStream(in);
                    }
                }
                if (b != null && Math.max(b.getWidth(), b.getHeight()) > 640) {
                    float k = 640f / Math.max(b.getWidth(), b.getHeight());
                    b = Bitmap.createScaledBitmap(b, Math.round(b.getWidth() * k), Math.round(b.getHeight() * k), true);
                }
            } catch (Exception | OutOfMemoryError ignored) { // no picture then
            }
            Bitmap got = b;
            engine.main.post(() -> {
                if (!of.equals(artOf)) return;
                art = got;
                if (got == null) artOf = of;
                sendMeta();
                show();
            });
        });
    }
}
