package com.tomocco.music;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.webkit.WebResourceResponse;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.io.IOException;
import java.util.Collections;
import java.util.HashMap;
import java.util.Map;
import java.util.function.Consumer;
import org.json.JSONArray;
import org.json.JSONObject;

/** Your own music files, as Android lists them. They're only read, never changed or sent anywhere. */
final class LocalMusic {
    private static final Uri ALL = MediaStore.Audio.Media.EXTERNAL_CONTENT_URI;
    private final Context app;
    private final Handler main = new Handler(Looper.getMainLooper());

    LocalMusic(Context c) {
        app = c;
    }

    void list(Consumer<String> done) {
        new Thread(() -> {
            String j = find();
            main.post(() -> done.accept(j));
        }).start();
    }

    private String find() {
        JSONArray l = new JSONArray();
        JSONArray folders = new JSONArray();
        if (app.checkSelfPermission(MainActivity.musicPermission()) == PackageManager.PERMISSION_GRANTED) {
            folders.put("Music on this phone");
            String[] want = {MediaStore.Audio.Media._ID, MediaStore.Audio.Media.TITLE, MediaStore.Audio.Media.ARTIST, MediaStore.Audio.Media.ALBUM, MediaStore.Audio.Media.DURATION};
            // (voice notes and ringtones aren't music)
            try (Cursor c = app.getContentResolver().query(ALL, want, MediaStore.Audio.Media.IS_MUSIC + " != 0 AND " + MediaStore.Audio.Media.DURATION + " >= 20000", null, MediaStore.Audio.Media.TITLE + " COLLATE NOCASE")) {
                while (c != null && c.moveToNext()) {
                    String artist = c.getString(2), album = c.getString(3);
                    l.put(new JSONObject()
                            .put("id", String.valueOf(c.getLong(0)))
                            .put("title", c.getString(1))
                            .put("artist", artist == null || artist.equals("<unknown>") ? "" : artist)
                            .put("album", album == null ? "" : album)
                            .put("dur", Math.round(c.getLong(4) / 1000.0))
                            .put("cover", true));
                }
            } catch (Exception e) {
                Log.trouble("own files", e.toString());
            }
        }
        try {
            return new JSONObject().put("tracks", l).put("folders", folders).toString();
        } catch (Exception e) {
            return "null";
        }
    }

    Bitmap cover(long id) {
        MediaMetadataRetriever m = new MediaMetadataRetriever();
        try {
            m.setDataSource(app, ContentUris.withAppendedId(ALL, id));
            byte[] b = m.getEmbeddedPicture();
            if (b == null) return null;
            BitmapFactory.Options o = new BitmapFactory.Options();
            o.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(b, 0, b.length, o);
            o.inSampleSize = Math.max(1, Integer.highestOneBit(Math.max(1, Math.max(o.outWidth, o.outHeight) / 500)));
            o.inJustDecodeBounds = false;
            return BitmapFactory.decodeByteArray(b, 0, b.length, o);
        } catch (Exception e) {
            return null;
        } finally {
            try {
                m.release();
            } catch (Exception ignored) {
            }
        }
    }

    /** /local/track/12 and /local/cover/12. (Called off the main thread.) */
    WebResourceResponse serve(String path, Map<String, String> ask) throws IOException {
        String[] p = path.split("[/?]");
        long id;
        try {
            id = Long.parseLong(p[1]);
        } catch (Exception e) {
            throw new IOException("bad address");
        }
        if (p[0].equals("cover")) {
            Bitmap b = cover(id);
            if (b == null) throw new IOException("no cover");
            ByteArrayOutputStream o = new ByteArrayOutputStream();
            b.compress(Bitmap.CompressFormat.JPEG, 88, o);
            Map<String, String> h = new HashMap<>();
            h.put("Cache-Control", "max-age=86400");
            return new WebResourceResponse("image/jpeg", null, 200, "OK", h, new ByteArrayInputStream(o.toByteArray()));
        }
        if (!p[0].equals("track")) throw new IOException("bad address");
        ContentResolver r = app.getContentResolver();
        Uri u = ContentUris.withAppendedId(ALL, id);
        AssetFileDescriptor f = r.openAssetFileDescriptor(u, "r");
        if (f == null) throw new IOException("gone");
        long size = f.getLength();
        String type = r.getType(u);
        if (type == null) type = "audio/mpeg";
        FileInputStream in = f.createInputStream();
        Map<String, String> h = new HashMap<>();
        h.put("Accept-Ranges", "bytes");
        String range = null;
        for (Map.Entry<String, String> e : ask.entrySet()) if (e.getKey().equalsIgnoreCase("range")) range = e.getValue();
        final String asked = range;
        final long total = size;
        int way = p.length > 2 ? Integer.parseInt(p[2]) : 1;
        android.util.Log.w("Tomocco", "way " + way + " range " + range + " size " + size + " available " + in.available() + " headers " + ask);
        if (way == 2) {
            h.put("Content-Length", String.valueOf(size));
            return new WebResourceResponse(type, null, 200, "OK", h, in);
        }
        if (way == 3 && range != null) {
            long f0 = Long.parseLong(range.substring(6).split("-")[0]);
            h.put("Content-Range", "bytes " + f0 + "-" + (size - 1) + "/" + size);
            in.skip(f0);
            return new WebResourceResponse(type, null, 206, "Partial Content", h, in);
        }
        if (way == 4 && range != null) {
            long f0 = Long.parseLong(range.substring(6).split("-")[0]);
            h.put("Content-Range", "bytes " + f0 + "-" + (size - 1) + "/" + size);
            return new WebResourceResponse(type, null, 206, "Partial Content", h, in);
        }
        if (range == null || size <= 0 || !range.matches("bytes=\\d+-\\d*")) {
            if (size > 0) h.put("Content-Length", String.valueOf(size));
            return new WebResourceResponse(type, null, 200, "OK", h, in);
        }
        String[] q = range.substring(6).split("-");
        long from = Long.parseLong(q[0]);
        long to = Math.min(size - 1, q.length > 1 && !q[1].isEmpty() ? Long.parseLong(q[1]) : size - 1);
        h.put("Content-Range", "bytes " + from + "-" + to + "/" + size);
        h.put("Content-Length", String.valueOf(to - from + 1));
        return new WebResourceResponse(type, null, 206, "Partial Content", h, in);
    }
}
