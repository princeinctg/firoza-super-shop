package com.firoza.supershop.operator;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Swipe-away restart attempt (5s after onTaskRemoved). If Android blocks
// the foreground-service start from background, the persisted watchdog
// job still polls within ~15 min.
public class RestartReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        try { AlertService.scheduleWatchdog(context); } catch (Throwable ignored) {}
        try { AlertService.start(context); } catch (Throwable ignored) {}
    }
}
