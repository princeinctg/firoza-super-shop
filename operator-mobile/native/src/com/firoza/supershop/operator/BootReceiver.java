package com.firoza.supershop.operator;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

// Restart background order alerts after phone reboot when a staff
// session was already synced. No session = no service.
public class BootReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context context, Intent intent) {
        if (intent != null && Intent.ACTION_BOOT_COMPLETED.equals(intent.getAction()))
            try { AlertService.scheduleWatchdog(context); } catch (Throwable ignored) {}
            try { AlertService.start(context); } catch (Throwable ignored) {}
    }
}
