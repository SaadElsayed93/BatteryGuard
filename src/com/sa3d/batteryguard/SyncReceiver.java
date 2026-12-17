package com.sa3d.batteryguard;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/**
 * Triggered by BatteryGuard Desktop Hub over USB (`adb reverse` + `am broadcast`)
 * for instant cable sync without needing Wi-Fi pairing.
 */
public class SyncReceiver extends BroadcastReceiver {
    public static final String ACTION_SYNC_NOW = "com.sa3d.batteryguard.ACTION_SYNC_NOW";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_SYNC_NOW.equals(intent.getAction())) return;
        final PendingResult pr = goAsync();
        final Context appCtx = context.getApplicationContext();
        final String url = intent.getStringExtra("server_url");
        final String token = intent.getStringExtra("usb_token");
        new Thread(() -> {
            try {
                // Only allow loopback 127.0.0.1 for external broadcast triggers!
                String safeUrl = (url != null && url.startsWith("http://127.0.0.1:")) ? url : null;
                LanSyncManager.syncNow(appCtx, safeUrl, token, "USB");
            } catch (Exception ignored) {
            } finally {
                try { pr.finish(); } catch (Exception ignored) {}
            }
        }).start();
    }
}
