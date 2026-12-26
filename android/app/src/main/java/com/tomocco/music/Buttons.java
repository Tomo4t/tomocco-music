package com.tomocco.music;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** The buttons in the notification. */
public class Buttons extends BroadcastReceiver {
    @Override
    public void onReceive(Context c, Intent i) {
        Engine e = Engine.peek();
        if (e == null || i.getAction() == null) { // (the app was gone: open it, on the song it stopped at)
            return;
        }
        if (i.getAction().equals("toggle")) e.media.toggle();
        else e.command(i.getAction(), null);
    }
}
