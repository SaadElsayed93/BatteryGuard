package com.sa3d.batteryguard;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

/**
 * Local-Wi-Fi-Only OTA Updater for BatteryGuard.
 * Downloads signed BatteryGuard.apk from the paired Desktop Hub, verifies SHA-256,
 * notifies the user, and exposes an in-app 1-tap install banner if the notification is missed.
 */
public class OtaUpdater {

    @SuppressWarnings("deprecation")
    public static int getCurrentVersionCode(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            if (Build.VERSION.SDK_INT >= 28) return (int) pi.getLongVersionCode();
            return pi.versionCode;
        } catch (Exception e) {
            return 6;
        }
    }

    public static String getCurrentVersionName(Context ctx) {
        try {
            PackageInfo pi = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            return pi.versionName != null ? pi.versionName : "1.4";
        } catch (Exception e) {
            return "1.4";
        }
    }

    public static JSONObject getUpdateState(Context ctx) {
        JSONObject o = new JSONObject();
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            int curCode = getCurrentVersionCode(ctx);
            String curVer = getCurrentVersionName(ctx);
            int readyCode = sp.getInt("ota_ready_code", 0);
            String readyVer = sp.getString("ota_ready_ver", "");
            long readySize = sp.getLong("ota_ready_size", 0);
            String availVer = sp.getString("ota_avail_ver", "");
            int availCode = sp.getInt("ota_avail_code", 0);

            File apk = new File(ctx.getCacheDir(), "update.apk");

            // Auto-clean once the update has actually been installed!
            if (readyCode > 0 && curCode >= readyCode) {
                if (apk.exists()) apk.delete();
                sp.edit()
                    .remove("ota_ready_code")
                    .remove("ota_ready_ver")
                    .remove("ota_ready_sha")
                    .remove("ota_ready_size")
                    .apply();
                readyCode = 0;
                readyVer = "";
            }
            if (availCode > 0 && curCode >= availCode) {
                sp.edit().remove("ota_avail_code").remove("ota_avail_ver").remove("ota_avail_sha").apply();
                availCode = 0;
                availVer = "";
            }

            boolean fileReady = apk.exists() && apk.length() > 15_000L && (readyCode > curCode || sp.getBoolean("ota_force_ready", false));
            boolean hasUpdate = fileReady || (availCode > curCode);

            o.put("current_ver", curVer);
            o.put("current_code", curCode);
            o.put("has_update", hasUpdate);
            o.put("downloaded", fileReady);
            o.put("new_ver", fileReady ? readyVer : availVer);
            o.put("new_code", fileReady ? readyCode : availCode);
            o.put("size_bytes", fileReady ? apk.length() : readySize);
            o.put("can_install", Build.VERSION.SDK_INT < 26 || ctx.getPackageManager().canRequestPackageInstalls());
        } catch (Exception ignored) {}
        return o;
    }

    /**
     * Records update metadata advertised by Desktop Hub during regular sync or manual push;
     * when `force` is true (manual push button on Desktop), downloads & notifies even if versionCode == current!
     */
    public static void handleAdvertisedUpdate(Context ctx, JSONObject latestApk, boolean notifyUser) {
        if (latestApk == null || !latestApk.optBoolean("available", false)) return;
        int newCode = latestApk.optInt("versionCode", 0);
        String newVer = latestApk.optString("versionName", "");
        String newSha = latestApk.optString("sha256", "");
        boolean force = latestApk.optBoolean("force", false);
        String lanUrl = latestApk.optString("lan_url", "");
        int curCode = getCurrentVersionCode(ctx);
        if (!force && newCode <= curCode) return;

        SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
        SharedPreferences.Editor ed = sp.edit()
            .putInt("ota_avail_code", newCode)
            .putString("ota_avail_ver", newVer)
            .putString("ota_avail_sha", newSha);
        if (lanUrl != null && !lanUrl.isEmpty()) {
            String safeUrl = LanSyncManager.normalizeLocalUrl(lanUrl);
            if (safeUrl != null) ed.putString("sync_server_url", safeUrl);
        }
        ed.apply();

        // Already downloaded this exact SHA & code?
        File apk = new File(ctx.getCacheDir(), "update.apk");
        if (!force && apk.exists() && apk.length() > 15_000L
                && sp.getInt("ota_ready_code", 0) == newCode
                && (newSha.isEmpty() || newSha.equalsIgnoreCase(sp.getString("ota_ready_sha", "")))) {
            if (notifyUser) fireUpdateReadyNotification(ctx, newVer, newCode);
            return;
        }

        // Pre-download automatically over local Wi-Fi (or loopback if via USB)!
        boolean ok = downloadFromPairedHub(ctx, lanUrl, newVer, newCode, newSha, force, notifyUser);
        if (!ok && notifyUser) {
            // Still notify user so they know Desktop pushed an update (e.g. if PC firewall blocked port 47830)
            sp.edit().putBoolean("ota_force_ready", false).apply();
            LanSyncManager.fireRemoteAlertNotification(ctx,
                "🚀 تحديث BatteryGuard (v" + newVer + ")",
                "تعذر تحميل ملف التحديث من الديسكتوب — تأكد من فتح بورت 47830 في Windows Firewall على اللاب ثم اضغط فحص التحديثات.",
                "ota-err-" + System.currentTimeMillis());
        }
    }

    public static JSONObject checkAndDownloadNow(Context ctx) {
        JSONObject out = new JSONObject();
        HttpURLConnection conn = null;
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            String baseUrl = LanSyncManager.normalizeLocalUrl(sp.getString("sync_server_url", ""));
            String token = sp.getString("sync_token", "");
            if (baseUrl == null || token.isEmpty()) {
                out.put("ok", false);
                out.put("error", "NOT_PAIRED");
                return out;
            }
            URL url = new URL(baseUrl + "/api/apk/info");
            if (!LanSyncManager.isAllowedLocalHost(url.getHost())) {
                out.put("ok", false);
                out.put("error", "BLOCKED_HOST");
                return out;
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setRequestProperty("X-BG-Token", token);
            int code = conn.getResponseCode();
            if (code != 200) {
                out.put("ok", false);
                out.put("error", "HTTP_" + code);
                return out;
            }
            StringBuilder sb = new StringBuilder();
            try (BufferedReader br = new BufferedReader(new InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8))) {
                String ln;
                while ((ln = br.readLine()) != null) sb.append(ln);
            }
            JSONObject info = new JSONObject(sb.toString());
            if (!info.optBoolean("available", false)) {
                out.put("ok", true);
                out.put("has_update", false);
                return out;
            }
            int newCode = info.optInt("versionCode", 0);
            String newVer = info.optString("versionName", "");
            String newSha = info.optString("sha256", "");
            if (newCode <= getCurrentVersionCode(ctx)) {
                out.put("ok", true);
                out.put("has_update", false);
                out.put("up_to_date", true);
                return out;
            }
            boolean dlOk = downloadFromPairedHub(ctx, null, newVer, newCode, newSha, false, false);
            out.put("ok", dlOk);
            out.put("has_update", true);
            out.put("downloaded", dlOk);
            out.put("new_ver", newVer);
            out.put("new_code", newCode);
            return out;
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) {}
            return out;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static synchronized boolean downloadFromPairedHub(Context ctx, String overrideUrl, String verName, int verCode, String expectedSha, boolean force, boolean showNotif) {
        HttpURLConnection conn = null;
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            String rawUrl = (overrideUrl != null && !overrideUrl.isEmpty()) ? overrideUrl : sp.getString("sync_server_url", "");
            String baseUrl = LanSyncManager.normalizeLocalUrl(rawUrl);
            String token = sp.getString("sync_token", "");
            if (baseUrl == null || token.isEmpty()) return false;

            URL url = new URL(baseUrl + "/api/apk/latest");
            if (!LanSyncManager.isAllowedLocalHost(url.getHost())) return false;

            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(8000);
            conn.setReadTimeout(20000);
            conn.setRequestProperty("X-BG-Token", token);
            if (conn.getResponseCode() != 200) return false;

            File tmp = new File(ctx.getCacheDir(), "update.apk.tmp");
            File dst = new File(ctx.getCacheDir(), "update.apk");
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            long total = 0;
            try (InputStream is = conn.getInputStream(); FileOutputStream fos = new FileOutputStream(tmp)) {
                byte[] buf = new byte[8192];
                int n;
                while ((n = is.read(buf)) > 0) {
                    fos.write(buf, 0, n);
                    md.update(buf, 0, n);
                    total += n;
                }
            }
            if (total < 15_000L) {
                tmp.delete();
                return false;
            }
            String actualSha = bytesToHex(md.digest());
            if (expectedSha != null && !expectedSha.isEmpty() && !expectedSha.equalsIgnoreCase(actualSha)) {
                tmp.delete();
                return false;
            }
            if (dst.exists()) dst.delete();
            if (!tmp.renameTo(dst)) return false;

            sp.edit()
                .putInt("ota_ready_code", verCode)
                .putString("ota_ready_ver", verName != null ? verName : "")
                .putString("ota_ready_sha", actualSha)
                .putLong("ota_ready_size", total)
                .putBoolean("ota_force_ready", force)
                .apply();

            if (showNotif) {
                fireUpdateReadyNotification(ctx, verName, verCode);
            }
            return true;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    public static void fireUpdateReadyNotification(Context ctx, String verName, int verCode) {
        try {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            final String chId = "bg_alerts_urgent";
            if (Build.VERSION.SDK_INT >= 26) {
                NotificationChannel ch = nm.getNotificationChannel(chId);
                if (ch == null) {
                    ch = new NotificationChannel(chId, "Instant Desktop Alerts / تنبيهات فورية", NotificationManager.IMPORTANCE_HIGH);
                    ch.enableVibration(true);
                    ch.enableLights(true);
                    ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                    nm.createNotificationChannel(ch);
                }
            }
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            boolean en = "en".equals(sp.getString("lang", "ar"));
            String vLbl = (verName != null && !verName.isEmpty()) ? ("v" + verName) : ("#" + verCode);
            String title = en ? ("BatteryGuard Update Ready (" + vLbl + ")") : ("🚀 تحديث BatteryGuard جاهز (" + vLbl + ")");
            String msg = en
                    ? "Downloaded over home Wi-Fi — tap to install in 1 tap (all history preserved)."
                    : "تم تحميل التحديث تلقائياً عبر الواي فاي — اضغط هنا للتثبيت بضغطة واحدة (بدون مسح بياناتك).";

            Intent i = new Intent(ctx, MainActivity.class);
            i.putExtra("trigger_ota_install", true);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(ctx, 295, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

            Notification.Builder b = (Build.VERSION.SDK_INT >= 26)
                    ? new Notification.Builder(ctx, chId)
                    : new Notification.Builder(ctx).setPriority(Notification.PRIORITY_HIGH);
            nm.notify(295, b.setContentTitle(title)
                    .setContentText(msg)
                    .setStyle(new Notification.BigTextStyle().bigText(msg))
                    .setSmallIcon(android.R.drawable.stat_sys_download_done)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .build());
        } catch (Exception ignored) {}
    }

    public static JSONObject launchInstaller(Context ctx) {
        JSONObject out = new JSONObject();
        try {
            File apk = new File(ctx.getCacheDir(), "update.apk");
            if (!apk.exists() || apk.length() < 15_000L) {
                out.put("ok", false);
                out.put("error", "NOT_DOWNLOADED");
                return out;
            }
            if (Build.VERSION.SDK_INT >= 26 && !ctx.getPackageManager().canRequestPackageInstalls()) {
                Intent perm = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + ctx.getPackageName()));
                perm.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(perm);
                out.put("ok", false);
                out.put("need_permission", true);
                return out;
            }
            Intent install = new Intent(Intent.ACTION_VIEW);
            install.setDataAndType(ApkFileProvider.UPDATE_URI, "application/vnd.android.package-archive");
            install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(install);
            ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE).edit().putBoolean("ota_force_ready", false).apply();
            out.put("ok", true);
            return out;
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) {}
            return out;
        }
    }

    private static String bytesToHex(byte[] bytes) {
        StringBuilder sb = new StringBuilder(bytes.length * 2);
        for (byte b : bytes) sb.append(String.format("%02x", b & 0xff));
        return sb.toString();
    }
}
