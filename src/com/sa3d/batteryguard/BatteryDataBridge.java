package com.sa3d.batteryguard;

import android.app.AppOpsManager;
import android.app.usage.NetworkStats;
import android.app.usage.NetworkStatsManager;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.ComponentName;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.net.ConnectivityManager;
import android.net.TrafficStats;
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.io.OutputStream;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class BatteryDataBridge {
    private static final String APP_VER = "1.4.1";

    private final Context ctx;
    private final WebView webView;
    private final BatteryDbHelper db;
    private final ExecutorService executor = Executors.newFixedThreadPool(3);

    private final Map<String, String> iconCache = new ConcurrentHashMap<>();
    private final Map<Integer, String> uidPkgCache = new ConcurrentHashMap<>();
    private final Map<String, String> labelCache = new ConcurrentHashMap<>();
    private final Map<String, Boolean> sysCache = new ConcurrentHashMap<>();
    private volatile boolean pkgMapBuilt = false;

    // Dashboard 45s cache
    private volatile long lastSlowCacheTs = 0;
    private volatile JSONObject cachedSinceKpis = null;
    private volatile long cachedUnplugTs = 0;
    private volatile long cachedWifi24 = 0;
    private volatile long cachedMob24 = 0;
    private volatile long cachedTodayWifi = 0;
    private volatile long cachedTodayMob = 0;
    private volatile long cachedMonthWifi = 0;
    private volatile long cachedMonthMob = 0;

    // TrafficStats delta for live RX/TX speed
    private long lastTrafficTs = 0;
    private long lastTrafficRx = -1;
    private long lastTrafficTx = -1;

    public BatteryDataBridge(Context ctx, WebView webView) {
        this.ctx = ctx.getApplicationContext();
        this.webView = webView;
        this.db = new BatteryDbHelper(this.ctx);
        executor.execute(this::ensurePkgMap);
    }

    public void shutdown() {
        try { executor.shutdownNow(); } catch (Exception ignored) {}
    }

    private void deliverAsync(final int reqId, final String payload) {
        if (webView == null) return;
        final String quoted = JSONObject.quote(payload == null ? "{}" : payload);
        webView.post(() -> {
            try {
                webView.evaluateJavascript("window.__onAsyncResult && window.__onAsyncResult(" + reqId + "," + quoted + ");", null);
            } catch (Exception ignored) {}
        });
    }

    private synchronized void ensurePkgMap() {
        if (pkgMapBuilt) return;
        try {
            PackageManager pm = ctx.getPackageManager();
            List<ApplicationInfo> apps = pm.getInstalledApplications(PackageManager.GET_META_DATA);
            for (ApplicationInfo ai : apps) {
                boolean isSys = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0
                        && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0;
                sysCache.put(ai.packageName, isSys);
                CharSequence lbl = pm.getApplicationLabel(ai);
                labelCache.put(ai.packageName, lbl != null ? lbl.toString() : ai.packageName);
                if (!uidPkgCache.containsKey(ai.uid) || !isSys) {
                    uidPkgCache.put(ai.uid, ai.packageName);
                }
            }
            pkgMapBuilt = true;
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private String getAppIconBase64(String pkg) {
        if (pkg == null || pkg.startsWith("uid_")) return "";
        String cached = iconCache.get(pkg);
        if (cached != null) return cached;
        try {
            PackageManager pm = ctx.getPackageManager();
            Drawable d = pm.getApplicationIcon(pkg);
            Bitmap bmp;
            if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) {
                bmp = Bitmap.createScaledBitmap(((BitmapDrawable) d).getBitmap(), 48, 48, true);
            } else {
                bmp = Bitmap.createBitmap(48, 48, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                d.setBounds(0, 0, 48, 48);
                d.draw(canvas);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            Bitmap.CompressFormat fmt = (Build.VERSION.SDK_INT >= 30)
                    ? Bitmap.CompressFormat.WEBP_LOSSY
                    : Bitmap.CompressFormat.WEBP;
            bmp.compress(fmt, 75, baos);
            String b64 = "data:image/webp;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
            iconCache.put(pkg, b64);
            return b64;
        } catch (Exception e) {
            iconCache.put(pkg, "");
            return "";
        }
    }

    private boolean hasUsagePermission() {
        try {
            AppOpsManager appOps = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            int mode = appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(), ctx.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    private boolean isBatteryOptIgnored() {
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            return pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        } catch (Exception e) {
            return false;
        }
    }

    private String readSysFile(String path) {
        try (BufferedReader br = new BufferedReader(new FileReader(path))) {
            return br.readLine();
        } catch (Exception e) { return null; }
    }

    private long getStartOfTodayMs() {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    private long getStartOfMonthMs() {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.DAY_OF_MONTH, 1);
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    @JavascriptInterface
    public void invalidateCache() {
        lastSlowCacheTs = 0;
    }

    @JavascriptInterface
    public String getLiveTelemetry(boolean forceSlowRefresh) {
        try {
            JSONObject o = new JSONObject();
            Intent intent = ctx.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int rawLvl = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) : 0;
            int scale  = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
            int lvl = (scale > 0) ? (int) Math.round(rawLvl * 100.0 / scale) : rawLvl;
            int status = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1) : -1;
            int plugged = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_PLUGGED, 0) : 0;
            boolean charging = (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
            int voltMv = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) : 0;
            int tempC10 = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) : 0;
            int health = intent != null ? intent.getIntExtra(BatteryManager.EXTRA_HEALTH, 2) : 2;
            String tech = intent != null ? intent.getStringExtra(BatteryManager.EXTRA_TECHNOLOGY) : "Li-poly";

            int currMa = BatteryMonitorService.readCurrentMa(ctx, charging);
            long chargeUah = BatteryMonitorService.readChargeUah(ctx);
            double watts = (voltMv / 1000.0) * (Math.abs(currMa) / 1000.0);
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            boolean screenOn = pm != null && pm.isInteractive();
            String netType = BatteryMonitorService.readNetType(ctx);

            String chargeType = "NONE";
            if (plugged == BatteryManager.BATTERY_PLUGGED_AC) chargeType = "AC";
            else if (plugged == BatteryManager.BATTERY_PLUGGED_USB) chargeType = "USB";
            else if (plugged == BatteryManager.BATTERY_PLUGGED_WIRELESS) chargeType = "WIRELESS";

            String chargeSpeed = "NONE";
            if (charging) {
                if (watts >= 22.0) chargeSpeed = "TURBO";
                else if (watts >= 14.0) chargeSpeed = "FAST";
                else if (watts >= 7.5) chargeSpeed = "NORMAL";
                else chargeSpeed = "SLOW";
            }

            String healthStr = "Good";
            if (health == BatteryManager.BATTERY_HEALTH_OVERHEAT) healthStr = "Overheat";
            else if (health == BatteryManager.BATTERY_HEALTH_DEAD) healthStr = "Dead";
            else if (health == BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE) healthStr = "Over Voltage";
            else if (health == BatteryManager.BATTERY_HEALTH_COLD) healthStr = "Cold";

            long now = System.currentTimeMillis();
            long rxNow = TrafficStats.getTotalRxBytes();
            long txNow = TrafficStats.getTotalTxBytes();
            long rxBps = 0, txBps = 0;
            if (rxNow != TrafficStats.UNSUPPORTED && txNow != TrafficStats.UNSUPPORTED) {
                if (lastTrafficTs > 0 && now > lastTrafficTs) {
                    long dtMs = now - lastTrafficTs;
                    if (dtMs >= 500 && dtMs <= 30_000) {
                        rxBps = Math.max(0, ((rxNow - lastTrafficRx) * 1000L) / dtMs);
                        txBps = Math.max(0, ((txNow - lastTrafficTx) * 1000L) / dtMs);
                    }
                }
                lastTrafficTs = now;
                lastTrafficRx = rxNow;
                lastTrafficTx = txNow;
            }

            long elBoot = SystemClock.elapsedRealtime();
            long upBoot = SystemClock.uptimeMillis();
            long deepBootMs = Math.max(0, elBoot - upBoot);
            double bootDeepPct = (elBoot > 60_000L) ? (deepBootMs * 100.0 / elBoot) : 0;

            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            long lastLiveLog = sp.getLong("last_live_log", 0);
            if (now - lastLiveLog > 60_000L) {
                final int fLvl = lvl, fVolt = voltMv, fTemp = tempC10, fCurr = currMa;
                final boolean fChg = charging, fScr = screenOn;
                final long fUah = chargeUah;
                final String fNet = netType;
                sp.edit().putLong("last_live_log", now).apply();
                executor.execute(() -> db.insertSample(now, fLvl, fChg ? 1 : 0, fVolt, fTemp, fCurr, fUah,
                        fScr ? 1 : 0, fNet, upBoot, elBoot));
            }

            if (forceSlowRefresh || cachedSinceKpis == null || (now - lastSlowCacheTs) > 45_000L) {
                lastSlowCacheTs = now;
                cachedUnplugTs = db.getLastUnplugTs();
                JSONObject sinceStats = computeStatsForRange(cachedUnplugTs, now, "ALL", "ALL", false);
                cachedSinceKpis = sinceStats.optJSONObject("kpis");
                if (hasUsagePermission()) {
                    long[] t24 = queryTotalNetworkBytes(now - 86400_000L, now);
                    cachedWifi24 = t24[0];
                    cachedMob24 = t24[1];
                    long[] tDay = queryTotalNetworkBytes(getStartOfTodayMs(), now);
                    cachedTodayWifi = tDay[0];
                    cachedTodayMob = tDay[1];
                    long[] tMon = queryTotalNetworkBytes(QuotaHelper.getStartOfBillingCycleMs(ctx), now);
                    cachedMonthWifi = tMon[0];
                    cachedMonthMob = tMon[1];
                }
            }

            SharedPreferences cs = ctx.getSharedPreferences("bg_session", Context.MODE_PRIVATE);
            if (charging && cs.getBoolean("active", false)) {
                JSONObject activeCs = new JSONObject();
                long sTs = cs.getLong("start_ts", now);
                int sLvl = cs.getInt("start_lvl", lvl);
                double durHr = Math.max(0.02, (now - sTs) / 3600_000.0);
                double pctPerHr = (lvl > sLvl) ? ((lvl - sLvl) / durHr) : 0;
                activeCs.put("start_lvl", sLvl);
                activeCs.put("start_ts", sTs);
                activeCs.put("peak_watts", Math.round(cs.getFloat("peak_w", (float) watts) * 10.0) / 10.0);
                activeCs.put("pct_per_hr", Math.round(pctPerHr * 10.0) / 10.0);
                o.put("active_session", activeCs);
            }

            o.put("level", lvl);
            o.put("charging", charging);
            o.put("full", status == BatteryManager.BATTERY_STATUS_FULL);
            o.put("charge_type", chargeType);
            o.put("charge_speed", chargeSpeed);
            o.put("voltage_mv", voltMv);
            o.put("temp_c", Math.round(tempC10) / 10.0);
            o.put("current_ma", currMa);
            o.put("watts", Math.round(watts * 100.0) / 100.0);
            o.put("charge_mah", Math.round(chargeUah / 1000.0));
            o.put("health_str", healthStr);
            o.put("tech", tech != null ? tech : "Li-poly");
            o.put("screen_on", screenOn);
            o.put("net_type", netType);
            o.put("vpn_active", BatteryMonitorService.isVpnActive(ctx));
            o.put("rx_bps", rxBps);
            o.put("tx_bps", txBps);
            o.put("boot_deep_pct", Math.round(bootDeepPct));
            o.put("boot_uptime_min", Math.round(elBoot / 60_000.0));
            o.put("usage_granted", hasUsagePermission());
            o.put("design_mah", sp.getInt("design_mah", 5000));
            o.put("lang", sp.getString("lang", "ar"));
            o.put("theme", sp.getString("theme", "emerald"));
            o.put("unplug_ts", cachedUnplugTs);
            o.put("since_kpis", cachedSinceKpis != null ? cachedSinceKpis : new JSONObject());
            o.put("wifi_24h_bytes", cachedWifi24);
            o.put("mobile_24h_bytes", cachedMob24);
            o.put("today_wifi_bytes", cachedTodayWifi);
            o.put("today_mob_bytes", cachedTodayMob);
            o.put("month_wifi_bytes", cachedMonthWifi);
            o.put("month_mob_bytes", cachedMonthMob);
            o.put("daily_wifi_enabled", sp.getBoolean("daily_wifi_enabled", false));
            o.put("daily_wifi_mb", sp.getInt("daily_wifi_mb", 5120));
            o.put("monthly_wifi_enabled", sp.getBoolean("monthly_wifi_enabled", true));
            o.put("monthly_wifi_gb", sp.getInt("monthly_wifi_gb", 250));
            o.put("daily_mob_enabled", sp.getBoolean("daily_mob_enabled", true));
            o.put("daily_mob_mb", sp.getInt("daily_mob_mb", 1024));
            o.put("monthly_mob_enabled", sp.getBoolean("monthly_mob_enabled", false));
            o.put("monthly_mob_gb", sp.getInt("monthly_mob_gb", 20));
            o.put("quota_warn_pct", sp.getInt("quota_warn_pct", 80));
            o.put("billing_day", sp.getInt("billing_day", 1));
            o.put("sync_enabled", sp.getBoolean("sync_enabled", false));
            o.put("sync_hub_name", sp.getString("sync_hub_name", ""));
            o.put("device_alias", LanSyncManager.getDeviceAlias(ctx));
            o.put("model", Build.MODEL);
            o.put("app_version", APP_VER);
            o.put("ota", OtaUpdater.getUpdateState(ctx));
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    // Async entrypoints
    @JavascriptInterface
    public void getSmartInsightsAsync(final int reqId) {
        executor.execute(() -> deliverAsync(reqId, computeSmartInsights()));
    }

    @JavascriptInterface
    public void getHistoryAsync(final int reqId, final long startMs, final long endMs,
                                final String modeFilter, final String netFilter, final boolean anomalyOnly) {
        executor.execute(() -> deliverAsync(reqId, getHistoryData(startMs, endMs, modeFilter, netFilter, anomalyOnly)));
    }

    @JavascriptInterface
    public void getNetworkUsageAsync(final int reqId, final long startMs, final long endMs,
                                     final String netFilter, final boolean includeSystem, final String sortBy) {
        executor.execute(() -> deliverAsync(reqId, getNetworkUsageData(startMs, endMs, netFilter, includeSystem, sortBy)));
    }

    @JavascriptInterface
    public void getAppUsageAsync(final int reqId, final long startMs, final long endMs,
                                 final boolean includeSystem, final String sortBy) {
        executor.execute(() -> deliverAsync(reqId, getAppUsageData(startMs, endMs, includeSystem, sortBy)));
    }

    @JavascriptInterface
    public void getAppDetailsAsync(final int reqId, final String pkg, final int uid, final long startMs, final long endMs) {
        executor.execute(() -> deliverAsync(reqId, getAppDetailsData(pkg, uid, startMs, endMs)));
    }

    @JavascriptInterface
    public void getCompareOptionsAsync(final int reqId) {
        executor.execute(() -> deliverAsync(reqId, computeCompareOptions()));
    }

    @JavascriptInterface
    public void comparePeriodsAsync(final int reqId, final long startA, final long endA, final long startB, final long endB) {
        executor.execute(() -> deliverAsync(reqId, computePeriodComparison(startA, endA, startB, endB)));
    }

    @JavascriptInterface
    public void discoverDesktopHubsAsync(final int reqId) {
        executor.execute(() -> {
            try {
                JSONObject res = new JSONObject();
                res.put("ok", true);
                res.put("hubs", LanSyncManager.discoverHubs(1800));
                deliverAsync(reqId, res.toString());
            } catch (Exception e) {
                deliverAsync(reqId, "{\"ok\":false,\"hubs\":[]}");
            }
        });
    }

    @JavascriptInterface
    public void pairDesktopHubAsync(final int reqId, final String serverUrl, final String pin, final String alias, final String owner) {
        executor.execute(() -> {
            JSONObject r = LanSyncManager.pairWithHub(ctx, serverUrl, pin, alias, owner);
            invalidateCache();
            deliverAsync(reqId, r.toString());
        });
    }

    @JavascriptInterface
    public void autoLinkDesktopHubAsync(final int reqId, final String serverUrl, final String alias, final String owner) {
        executor.execute(() -> {
            JSONObject r = LanSyncManager.autoLinkWithHub(ctx, serverUrl, alias, owner);
            invalidateCache();
            deliverAsync(reqId, r.toString());
        });
    }

    @JavascriptInterface
    public void syncNowAsync(final int reqId) {
        executor.execute(() -> {
            JSONObject r = LanSyncManager.syncNow(ctx, null, null, "MANUAL_WIFI");
            invalidateCache();
            deliverAsync(reqId, r.toString());
        });
    }

    @JavascriptInterface
    public String unpairDesktopHub() {
        LanSyncManager.unpair(ctx);
        invalidateCache();
        return "{\"ok\":true}";
    }

    @JavascriptInterface
    public String getSyncStatus() {
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            JSONObject o = new JSONObject();
            o.put("device_id", LanSyncManager.getOrCreateDeviceId(ctx));
            o.put("device_alias", LanSyncManager.getDeviceAlias(ctx));
            o.put("owner_name", LanSyncManager.getOwnerName(ctx));
            o.put("brand", Build.MANUFACTURER);
            o.put("model", Build.MODEL);
            o.put("sync_enabled", sp.getBoolean("sync_enabled", false));
            o.put("sync_server_url", sp.getString("sync_server_url", ""));
            o.put("sync_hub_name", sp.getString("sync_hub_name", ""));
            o.put("last_sync_ts", sp.getLong("last_sync_ts", 0));
            o.put("last_sync_status", sp.getString("last_sync_status", ""));
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    @JavascriptInterface
    public void refreshWidgets() {
        executor.execute(() -> BatteryWidgetProvider.updateAllWidgets(ctx));
    }

    @JavascriptInterface
    public String getOtaState() {
        return OtaUpdater.getUpdateState(ctx).toString();
    }

    @JavascriptInterface
    public void checkOtaUpdateAsync(final int reqId) {
        executor.execute(() -> deliverAsync(reqId, OtaUpdater.checkAndDownloadNow(ctx).toString()));
    }

    @JavascriptInterface
    public String installOtaUpdate() {
        return OtaUpdater.launchInstaller(ctx).toString();
    }

    private String computeCompareOptions() {
        try {
            JSONObject out = new JSONObject();
            SQLiteDatabase rdb = db.getReadableDatabase();

            // 1. Available calendar dates (up to last 30 days with recorded samples)
            JSONArray days = new JSONArray();
            SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            Cursor dc = rdb.rawQuery("SELECT ts FROM samples ORDER BY ts DESC LIMIT 8000", null);
            List<String> dayOrder = new ArrayList<>();
            Map<String, Integer> dayCounts = new HashMap<>();
            Map<String, Long> dayStartMap = new HashMap<>();
            Calendar cal = Calendar.getInstance();
            while (dc.moveToNext()) {
                long ts = dc.getLong(0);
                cal.setTimeInMillis(ts);
                cal.set(Calendar.HOUR_OF_DAY, 0);
                cal.set(Calendar.MINUTE, 0);
                cal.set(Calendar.SECOND, 0);
                cal.set(Calendar.MILLISECOND, 0);
                long ds = cal.getTimeInMillis();
                String key = df.format(new Date(ds));
                if (!dayCounts.containsKey(key)) {
                    dayOrder.add(key);
                    dayStartMap.put(key, ds);
                    dayCounts.put(key, 1);
                } else {
                    dayCounts.put(key, dayCounts.get(key) + 1);
                }
            }
            dc.close();
            int dayLim = Math.min(dayOrder.size(), 30);
            for (int i = 0; i < dayLim; i++) {
                String k = dayOrder.get(i);
                long ds = dayStartMap.get(k);
                JSONObject d = new JSONObject();
                d.put("date", k);
                d.put("start_ms", ds);
                d.put("end_ms", ds + 86400_000L - 1);
                d.put("samples", dayCounts.get(k));
                days.put(d);
            }

            // 2. Discharge cycles (segments starting right after charger unplug)
            JSONArray cycles = new JSONArray();
            Cursor cc = rdb.rawQuery("SELECT ts, level, charging FROM samples ORDER BY ts ASC", null);
            long curStart = -1, curEnd = -1;
            int curStartLvl = -1, curEndLvl = -1;
            int prevChg = -1;
            List<JSONObject> cycList = new ArrayList<>();
            SimpleDateFormat cf = new SimpleDateFormat("MM/dd HH:mm", Locale.US);
            while (cc.moveToNext()) {
                long ts = cc.getLong(0);
                int lvl = cc.getInt(1);
                int chg = cc.getInt(2);
                if (chg == 0) {
                    if (curStart < 0 || prevChg == 1) {
                        if (curStart > 0 && curEnd - curStart >= 30 * 60_000L && (curStartLvl - curEndLvl) >= 5) {
                            JSONObject cyc = new JSONObject();
                            cyc.put("start_ms", curStart);
                            cyc.put("end_ms", curEnd);
                            cyc.put("start_lvl", curStartLvl);
                            cyc.put("end_lvl", curEndLvl);
                            cyc.put("label", cf.format(new Date(curStart)) + " (" + curStartLvl + "% → " + curEndLvl + "%)");
                            cycList.add(cyc);
                        }
                        curStart = ts;
                        curStartLvl = lvl;
                    }
                    curEnd = ts;
                    curEndLvl = lvl;
                } else if (prevChg == 0 && curStart > 0) {
                    if (curEnd - curStart >= 30 * 60_000L && (curStartLvl - curEndLvl) >= 5) {
                        JSONObject cyc = new JSONObject();
                        cyc.put("start_ms", curStart);
                        cyc.put("end_ms", curEnd);
                        cyc.put("start_lvl", curStartLvl);
                        cyc.put("end_lvl", curEndLvl);
                        cyc.put("label", cf.format(new Date(curStart)) + " (" + curStartLvl + "% → " + curEndLvl + "%)");
                        cycList.add(cyc);
                    }
                    curStart = -1;
                }
                prevChg = chg;
            }
            cc.close();
            if (curStart > 0 && curEnd > curStart && (curEnd - curStart >= 15 * 60_000L)) {
                JSONObject cyc = new JSONObject();
                cyc.put("start_ms", curStart);
                cyc.put("end_ms", curEnd);
                cyc.put("start_lvl", curStartLvl);
                cyc.put("end_lvl", curEndLvl);
                cyc.put("label", cf.format(new Date(curStart)) + " (" + curStartLvl + "% → " + curEndLvl + "%)");
                cycList.add(cyc);
            }
            Collections.reverse(cycList);
            int cycLim = Math.min(cycList.size(), 15);
            for (int i = 0; i < cycLim; i++) cycles.put(cycList.get(i));

            out.put("days", days);
            out.put("cycles", cycles);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    private String computePeriodComparison(long startA, long endA, long startB, long endB) {
        try {
            JSONObject a = computeStatsForRange(startA, endA, "ALL", "ALL", false);
            JSONObject b = computeStatsForRange(startB, endB, "ALL", "ALL", false);
            long[] netA = queryTotalNetworkBytes(startA, endA);
            long[] netB = queryTotalNetworkBytes(startB, endB);
            a.put("wifi_bytes", netA[0]);
            a.put("mob_bytes", netA[1]);
            b.put("wifi_bytes", netB[0]);
            b.put("mob_bytes", netB[1]);
            JSONObject out = new JSONObject();
            out.put("a", a);
            out.put("b", b);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    private String computeSmartInsights() {
        try {
            JSONObject out = new JSONObject();
            long now = System.currentTimeMillis();
            long dayStart = getStartOfTodayMs();
            ensurePkgMap();

            // 1. Last 24h battery KPIs
            JSONObject h24 = computeStatsForRange(now - 86400_000L, now, "ALL", "ALL", false);
            JSONObject k24 = h24.optJSONObject("kpis");
            if (k24 != null) {
                out.put("off_drain_rate", k24.optDouble("off_drain_rate", 0));
                out.put("deep_sleep_pct", k24.optInt("deep_sleep_pct", 0));
                out.put("peak_temp", k24.optDouble("peak_temp", 0));
                out.put("sot_min_24h", k24.optLong("sot_min", 0));
            }

            // 2. Top Data App Today + Top Background Data App Today
            if (hasUsagePermission()) {
                NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
                Map<Integer, long[]> uidTot = new HashMap<>(); // [total, bg]
                for (int type : new int[]{ConnectivityManager.TYPE_WIFI, ConnectivityManager.TYPE_MOBILE}) {
                    try {
                        NetworkStats ns = nsm.querySummary(type, type == ConnectivityManager.TYPE_WIFI ? "" : null, dayStart, now);
                        NetworkStats.Bucket b = new NetworkStats.Bucket();
                        while (ns.hasNextBucket()) {
                            ns.getNextBucket(b);
                            int uid = b.getUid();
                            if (uid < 10000) continue;
                            long bytes = b.getRxBytes() + b.getTxBytes();
                            long[] arr = uidTot.get(uid);
                            if (arr == null) { arr = new long[2]; uidTot.put(uid, arr); }
                            arr[0] += bytes;
                            if (b.getState() == NetworkStats.Bucket.STATE_DEFAULT) arr[1] += bytes;
                        }
                        ns.close();
                    } catch (Exception ignored) {}
                }
                int topUid = -1, topBgUid = -1;
                long topBytes = 0, topBgBytes = 0;
                for (Map.Entry<Integer, long[]> e : uidTot.entrySet()) {
                    if (e.getValue()[0] > topBytes) { topBytes = e.getValue()[0]; topUid = e.getKey(); }
                    if (e.getValue()[1] > topBgBytes) { topBgBytes = e.getValue()[1]; topBgUid = e.getKey(); }
                }
                if (topUid > 0 && topBytes > 1024 * 1024) {
                    String pkg = uidPkgCache.get(topUid);
                    String name = (pkg != null && labelCache.containsKey(pkg)) ? labelCache.get(pkg) : ("uid_" + topUid);
                    out.put("top_net_name", name);
                    out.put("top_net_bytes", topBytes);
                }
                if (topBgUid > 0 && topBgBytes > 5L * 1024 * 1024) {
                    String pkg = uidPkgCache.get(topBgUid);
                    String name = (pkg != null && labelCache.containsKey(pkg)) ? labelCache.get(pkg) : ("uid_" + topBgUid);
                    out.put("top_bg_name", name);
                    out.put("top_bg_bytes", topBgBytes);
                }

                // 3. Top Screen-On App Today
                UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
                Map<String, long[]> fgMap = queryExactUsageEvents(usm, dayStart, now);
                String topAppPkg = null;
                long topAppMs = 0;
                for (Map.Entry<String, long[]> e : fgMap.entrySet()) {
                    if (Boolean.TRUE.equals(sysCache.get(e.getKey()))) continue;
                    if (e.getValue()[0] > topAppMs) { topAppMs = e.getValue()[0]; topAppPkg = e.getKey(); }
                }
                if (topAppPkg != null && topAppMs > 60_000L) {
                    out.put("top_app_name", labelCache.containsKey(topAppPkg) ? labelCache.get(topAppPkg) : topAppPkg);
                    out.put("top_app_min", Math.round(topAppMs / 60_000.0));
                }
            }

            // 4. Charge habit check from recent sessions
            SQLiteDatabase rdb = db.getReadableDatabase();
            Cursor sc = rdb.rawQuery("SELECT end_lvl FROM charge_sessions ORDER BY end_ts DESC LIMIT 5", null);
            int fullHits = 0, sessCnt = 0;
            while (sc.moveToNext()) {
                sessCnt++;
                if (sc.getInt(0) >= 98) fullHits++;
            }
            sc.close();
            out.put("recent_sessions", sessCnt);
            out.put("full_charge_hits", fullHits);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    private long[] queryTotalNetworkBytes(long startMs, long endMs) {
        long wifi = 0, mob = 0;
        try {
            NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
            try {
                NetworkStats.Bucket b = nsm.querySummaryForDevice(ConnectivityManager.TYPE_WIFI, "", startMs, endMs);
                if (b != null) wifi = b.getRxBytes() + b.getTxBytes();
            } catch (Exception ignored) {}
            try {
                NetworkStats.Bucket b2 = nsm.querySummaryForDevice(ConnectivityManager.TYPE_MOBILE, null, startMs, endMs);
                if (b2 != null) mob = b2.getRxBytes() + b2.getTxBytes();
            } catch (Exception ignored) {}
        } catch (Exception ignored) {}
        return new long[]{wifi, mob};
    }

    @JavascriptInterface
    public String getHistoryData(long startMs, long endMs, String modeFilter, String netFilter, boolean anomalyOnly) {
        try {
            if (startMs <= 0) startMs = db.getLastUnplugTs();
            if (endMs <= 0) endMs = System.currentTimeMillis();
            JSONObject res = computeStatsForRange(startMs, endMs, modeFilter, netFilter, anomalyOnly);

            long span = Math.max(3600_000L, endMs - startMs);
            JSONObject prev = computeStatsForRange(startMs - span, startMs, "ALL", "ALL", false);
            res.put("prev_kpis", prev.optJSONObject("kpis"));

            // Recent charge sessions
            JSONArray sessions = new JSONArray();
            SQLiteDatabase rdb = db.getReadableDatabase();
            Cursor sc = rdb.rawQuery("SELECT start_ts, end_ts, start_lvl, end_lvl, delta_mah, est_full_mah, peak_watts, avg_temp FROM charge_sessions ORDER BY end_ts DESC LIMIT 20", null);
            while (sc.moveToNext()) {
                JSONObject s = new JSONObject();
                s.put("start_ts", sc.getLong(0));
                s.put("end_ts", sc.getLong(1));
                s.put("start_lvl", sc.getInt(2));
                s.put("end_lvl", sc.getInt(3));
                s.put("delta_mah", Math.round(sc.getDouble(4)));
                s.put("est_full_mah", Math.round(sc.getDouble(5)));
                s.put("peak_watts", Math.round(sc.getDouble(6) * 10.0) / 10.0);
                s.put("avg_temp", Math.round(sc.getDouble(7) * 10.0) / 10.0);
                sessions.put(s);
            }
            sc.close();
            res.put("sessions", sessions);
            return res.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    private JSONObject computeStatsForRange(long startMs, long endMs, String modeFilter, String netFilter, boolean anomalyOnly) throws Exception {
        JSONObject res = new JSONObject();
        JSONArray points = new JSONArray();
        SQLiteDatabase rdb = db.getReadableDatabase();
        Cursor c = rdb.rawQuery(
            "SELECT ts, level, charging, voltage_mv, temp_c10, current_ma, charge_uah, screen_on, net_type, uptime_ms, elapsed_ms " +
            "FROM samples WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
            new String[]{String.valueOf(startMs), String.valueOf(endMs)});

        long prevTs = -1, prevUp = 0, prevEl = 0;
        int prevLvl = -1, prevChg = -1, prevScr = -1;
        double sotMs = 0, offMs = 0, chgMs = 0;
        double sotDrainPct = 0, offDrainPct = 0, totalDrainPct = 0;
        double peakTemp = 0, tempSum = 0;
        int tempCnt = 0;
        double wifiDrainPct = 0, mobDrainPct = 0;
        long kernelOffElMs = 0, kernelOffDeepMs = 0;
        double[] hourlyDrain = new double[24];
        Calendar cal = Calendar.getInstance();
        int designMah = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE).getInt("design_mah", 5000);

        List<JSONObject> rawPts = new ArrayList<>();
        while (c.moveToNext()) {
            long ts = c.getLong(0);
            int lvl = c.getInt(1);
            int chg = c.getInt(2);
            int volt = c.getInt(3);
            double temp = c.getInt(4) / 10.0;
            int curr = c.getInt(5);
            int scr = c.getInt(7);
            String net = c.getString(8);
            long upMs = c.getLong(9);
            long elMs = c.getLong(10);
            double watts = (volt / 1000.0) * (Math.abs(curr) / 1000.0);

            double segRatePerHr = 0;
            if (prevTs > 0) {
                long dt = ts - prevTs;
                if (dt > 0 && dt < 4 * 3600_000L) {
                    if (prevChg == 1) {
                        chgMs += dt;
                    } else {
                        int dPct = Math.max(0, prevLvl - lvl);
                        segRatePerHr = (dPct * 3600_000.0) / dt;
                        totalDrainPct += dPct;
                        if (dPct > 0) {
                            cal.setTimeInMillis(ts);
                            hourlyDrain[cal.get(Calendar.HOUR_OF_DAY)] += dPct;
                        }
                        if (prevScr == 1) {
                            sotMs += dt;
                            sotDrainPct += dPct;
                        } else {
                            offMs += dt;
                            offDrainPct += dPct;
                            if (prevEl > 0 && elMs > prevEl && upMs >= prevUp) {
                                long dEl = elMs - prevEl;
                                long dUp = upMs - prevUp;
                                if (dEl > 0 && dEl < 4 * 3600_000L) {
                                    kernelOffElMs += dEl;
                                    kernelOffDeepMs += Math.max(0, dEl - dUp);
                                }
                            }
                        }
                        if ("WIFI".equals(net)) wifiDrainPct += dPct;
                        else if ("MOBILE".equals(net)) mobDrainPct += dPct;
                    }
                }
            }
            prevTs = ts; prevLvl = lvl; prevChg = chg; prevScr = scr; prevUp = upMs; prevEl = elMs;

            boolean keep = true;
            if ("DISCHARGING".equals(modeFilter) && chg == 1) keep = false;
            else if ("CHARGING".equals(modeFilter) && chg == 0) keep = false;
            else if ("SCREEN_ON".equals(modeFilter) && scr == 0) keep = false;
            else if ("SCREEN_OFF".equals(modeFilter) && scr == 1) keep = false;

            if ("WIFI".equals(netFilter) && !"WIFI".equals(net)) keep = false;
            else if ("MOBILE".equals(netFilter) && !"MOBILE".equals(net)) keep = false;

            boolean isAnomaly = (temp >= 40.0) || (chg == 0 && scr == 0 && segRatePerHr >= 2.5) || (chg == 0 && scr == 1 && segRatePerHr >= 15.0);
            if (anomalyOnly && !isAnomaly) keep = false;

            if (keep) {
                if (temp > peakTemp) peakTemp = temp;
                tempSum += temp; tempCnt++;
                JSONObject p = new JSONObject();
                p.put("ts", ts);
                p.put("lvl", lvl);
                p.put("chg", chg);
                p.put("temp", Math.round(temp * 10.0) / 10.0);
                p.put("ma", curr);
                p.put("w", Math.round(watts * 10.0) / 10.0);
                p.put("scr", scr);
                p.put("net", net);
                p.put("anom", isAnomaly);
                rawPts.add(p);
            }
        }
        c.close();

        int step = Math.max(1, rawPts.size() / 120);
        for (int i = 0; i < rawPts.size(); i += step) points.put(rawPts.get(i));
        if (!rawPts.isEmpty() && (rawPts.size() - 1) % step != 0) points.put(rawPts.get(rawPts.size() - 1));

        JSONArray hourlyArr = new JSONArray();
        for (int h = 0; h < 24; h++) hourlyArr.put(Math.round(hourlyDrain[h] * 10.0) / 10.0);

        double sotHr = sotMs / 3600_000.0;
        double offHr = offMs / 3600_000.0;
        double sotRate = (sotHr > 0.05) ? (sotDrainPct / sotHr) : 0;
        double offRate = (offHr > 0.05) ? (offDrainPct / offHr) : 0;

        double deepSleepPct;
        boolean deepSleepReal = false;
        if (kernelOffElMs >= 120_000L) {
            deepSleepPct = Math.max(0.0, Math.min(100.0, (kernelOffDeepMs * 100.0) / kernelOffElMs));
            deepSleepReal = true;
        } else if (offHr > 0.05) {
            deepSleepPct = Math.max(5.0, Math.min(98.0, 100.0 - offRate * 22.0));
        } else {
            long elBoot = SystemClock.elapsedRealtime();
            long upBoot = SystemClock.uptimeMillis();
            deepSleepPct = (elBoot > 60_000L) ? Math.max(0, (elBoot - upBoot) * 100.0 / elBoot) : 0;
            deepSleepReal = elBoot > 60_000L;
        }

        JSONObject kpis = new JSONObject();
        kpis.put("sample_count", rawPts.size());
        kpis.put("sot_min", Math.round(sotMs / 60_000.0));
        kpis.put("off_min", Math.round(offMs / 60_000.0));
        kpis.put("chg_min", Math.round(chgMs / 60_000.0));
        kpis.put("total_drain_pct", Math.round(totalDrainPct * 10.0) / 10.0);
        kpis.put("total_mah", Math.round((totalDrainPct / 100.0) * designMah));
        kpis.put("sot_drain_rate", Math.round(sotRate * 10.0) / 10.0);
        kpis.put("off_drain_rate", Math.round(offRate * 10.0) / 10.0);
        kpis.put("deep_sleep_pct", Math.round(deepSleepPct));
        kpis.put("deep_sleep_real", deepSleepReal);
        kpis.put("peak_temp", Math.round(peakTemp * 10.0) / 10.0);
        kpis.put("avg_temp", tempCnt > 0 ? Math.round((tempSum / tempCnt) * 10.0) / 10.0 : 0);
        kpis.put("sot_drain_pct", Math.round(sotDrainPct * 10.0) / 10.0);
        kpis.put("off_drain_pct", Math.round(offDrainPct * 10.0) / 10.0);
        kpis.put("wifi_drain_pct", Math.round(wifiDrainPct * 10.0) / 10.0);
        kpis.put("mob_drain_pct", Math.round(mobDrainPct * 10.0) / 10.0);

        res.put("kpis", kpis);
        res.put("points", points);
        res.put("hourly_drain", hourlyArr);
        return res;
    }

    @JavascriptInterface
    public String getNetworkUsageData(long startMs, long endMs, String netFilter, boolean includeSystem, String sortBy) {
        try {
            JSONObject out = new JSONObject();
            if (!hasUsagePermission()) {
                out.put("permission_missing", true);
                return out.toString();
            }
            ensurePkgMap();
            if (endMs <= 0) endMs = System.currentTimeMillis();
            if (startMs <= 0) startMs = endMs - 86400_000L;

            NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
            // [wifiRx, wifiTx, mobRx, mobTx, bgBytes, fgBytes]
            Map<Integer, long[]> uidStats = new HashMap<>();
            long totWifiRx = 0, totWifiTx = 0, totMobRx = 0, totMobTx = 0, totBg = 0, totFg = 0;

            try {
                NetworkStats ns = nsm.querySummary(ConnectivityManager.TYPE_WIFI, "", startMs, endMs);
                NetworkStats.Bucket b = new NetworkStats.Bucket();
                while (ns.hasNextBucket()) {
                    ns.getNextBucket(b);
                    int uid = b.getUid();
                    long rx = b.getRxBytes(), tx = b.getTxBytes();
                    boolean isBg = (b.getState() == NetworkStats.Bucket.STATE_DEFAULT);
                    totWifiRx += rx; totWifiTx += tx;
                    if (isBg) totBg += (rx + tx); else totFg += (rx + tx);
                    long[] arr = uidStats.get(uid);
                    if (arr == null) { arr = new long[6]; uidStats.put(uid, arr); }
                    arr[0] += rx; arr[1] += tx;
                    if (isBg) arr[4] += (rx + tx); else arr[5] += (rx + tx);
                }
                ns.close();
            } catch (Exception ignored) {}

            try {
                NetworkStats ns = nsm.querySummary(ConnectivityManager.TYPE_MOBILE, null, startMs, endMs);
                NetworkStats.Bucket b = new NetworkStats.Bucket();
                while (ns.hasNextBucket()) {
                    ns.getNextBucket(b);
                    int uid = b.getUid();
                    long rx = b.getRxBytes(), tx = b.getTxBytes();
                    boolean isBg = (b.getState() == NetworkStats.Bucket.STATE_DEFAULT);
                    totMobRx += rx; totMobTx += tx;
                    if (isBg) totBg += (rx + tx); else totFg += (rx + tx);
                    long[] arr = uidStats.get(uid);
                    if (arr == null) { arr = new long[6]; uidStats.put(uid, arr); }
                    arr[2] += rx; arr[3] += tx;
                    if (isBg) arr[4] += (rx + tx); else arr[5] += (rx + tx);
                }
                ns.close();
            } catch (Exception ignored) {}

            // Timeline buckets
            JSONArray chartBuckets = new JSONArray();
            long span = endMs - startMs;
            int numBuckets = span <= 6 * 3600_000L ? 6 : (span <= 48 * 3600_000L ? 8 : 7);
            long stepMs = Math.max(60_000L, span / numBuckets);
            SimpleDateFormat fmt = (span <= 48 * 3600_000L)
                ? new SimpleDateFormat("HH:mm", Locale.US)
                : new SimpleDateFormat("MM/dd", Locale.US);

            for (int i = 0; i < numBuckets; i++) {
                long bs = startMs + i * stepMs;
                long be = (i == numBuckets - 1) ? endMs : (bs + stepMs);
                long[] bt = queryTotalNetworkBytes(bs, be);
                JSONObject bo = new JSONObject();
                bo.put("label", fmt.format(new Date(bs)));
                bo.put("wifi", bt[0]);
                bo.put("mobile", bt[1]);
                chartBuckets.put(bo);
            }

            List<JSONObject> appList = new ArrayList<>();
            for (Map.Entry<Integer, long[]> e : uidStats.entrySet()) {
                int uid = e.getKey();
                long[] a = e.getValue();
                long wTot = a[0] + a[1];
                long mTot = a[2] + a[3];
                long displayTot = "WIFI".equals(netFilter) ? wTot : ("MOBILE".equals(netFilter) ? mTot : (wTot + mTot));
                if (displayTot < 4_096) continue;

                String pkg, name;
                boolean isSys;
                if (uid == NetworkStats.Bucket.UID_REMOVED) {
                    pkg = "uid_removed"; name = "Removed Apps / تطبيقات محذوفة"; isSys = false;
                } else if (uid == NetworkStats.Bucket.UID_TETHERING) {
                    pkg = "uid_tethering"; name = "Hotspot / نقطة الاتصال"; isSys = false;
                } else if (uid == 0 || uid == 1000) {
                    pkg = "uid_system"; name = "Android OS / نظام أندرويد"; isSys = true;
                } else {
                    pkg = uidPkgCache.get(uid);
                    if (pkg == null) {
                        String[] ps = ctx.getPackageManager().getPackagesForUid(uid);
                        pkg = (ps != null && ps.length > 0) ? ps[0] : ("uid_" + uid);
                    }
                    name = labelCache.containsKey(pkg) ? labelCache.get(pkg) : pkg;
                    isSys = Boolean.TRUE.equals(sysCache.get(pkg)) || uid < 10000;
                }
                if (!includeSystem && isSys) continue;

                JSONObject ao = new JSONObject();
                ao.put("uid", uid);
                ao.put("pkg", pkg);
                ao.put("name", name);
                ao.put("is_sys", isSys);
                ao.put("wifi_rx", a[0]);
                ao.put("wifi_tx", a[1]);
                ao.put("wifi_total", wTot);
                ao.put("mob_rx", a[2]);
                ao.put("mob_tx", a[3]);
                ao.put("mob_total", mTot);
                ao.put("rx_total", a[0] + a[2]);
                ao.put("tx_total", a[1] + a[3]);
                ao.put("bg_bytes", a[4]);
                ao.put("fg_bytes", a[5]);
                ao.put("total", wTot + mTot);
                ao.put("sort_val", displayTot);
                appList.add(ao);
            }

            Collections.sort(appList, (x, y) -> {
                String key;
                if ("TX".equals(sortBy)) key = "tx_total";
                else if ("RX".equals(sortBy)) key = "rx_total";
                else if ("BG".equals(sortBy)) key = "bg_bytes";
                else if ("WIFI".equals(sortBy)) key = "wifi_total";
                else if ("MOBILE".equals(sortBy)) key = "mob_total";
                else key = "sort_val";
                return Long.compare(y.optLong(key), x.optLong(key));
            });

            JSONArray appsArr = new JSONArray();
            int limit = Math.min(appList.size(), 50);
            for (int i = 0; i < limit; i++) {
                JSONObject ao = appList.get(i);
                ao.put("icon", getAppIconBase64(ao.optString("pkg")));
                appsArr.put(ao);
            }

            // Include live quota context + VPN/Config vs Direct split
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            long now = System.currentTimeMillis();
            long[] todayT = queryTotalNetworkBytes(getStartOfTodayMs(), now);
            long[] monthT = queryTotalNetworkBytes(QuotaHelper.getStartOfBillingCycleMs(ctx), now);
            JSONObject vpnSplit = QuotaHelper.queryVpnSplitStats(ctx, startMs, endMs);

            out.put("permission_missing", false);
            out.put("start_ms", startMs);
            out.put("end_ms", endMs);
            out.put("vpn_active", BatteryMonitorService.isVpnActive(ctx));
            out.put("vpn_split", vpnSplit);
            out.put("wifi_rx", totWifiRx);
            out.put("wifi_tx", totWifiTx);
            out.put("wifi_total", totWifiRx + totWifiTx);
            out.put("mob_rx", totMobRx);
            out.put("mob_tx", totMobTx);
            out.put("mob_total", totMobRx + totMobTx);
            out.put("bg_total", totBg);
            out.put("fg_total", totFg);
            out.put("grand_total", totWifiRx + totWifiTx + totMobRx + totMobTx);
            out.put("today_wifi_bytes", todayT[0]);
            out.put("today_mob_bytes", todayT[1]);
            out.put("month_wifi_bytes", monthT[0]);
            out.put("month_mob_bytes", monthT[1]);
            out.put("daily_wifi_enabled", sp.getBoolean("daily_wifi_enabled", false));
            out.put("daily_wifi_mb", sp.getInt("daily_wifi_mb", 5120));
            out.put("monthly_wifi_enabled", sp.getBoolean("monthly_wifi_enabled", true));
            out.put("monthly_wifi_gb", sp.getInt("monthly_wifi_gb", 250));
            out.put("daily_mob_enabled", sp.getBoolean("daily_mob_enabled", true));
            out.put("daily_mob_mb", sp.getInt("daily_mob_mb", 1024));
            out.put("monthly_mob_enabled", sp.getBoolean("monthly_mob_enabled", false));
            out.put("monthly_mob_gb", sp.getInt("monthly_mob_gb", 20));
            out.put("quota_warn_pct", sp.getInt("quota_warn_pct", 80));
            out.put("billing_day", sp.getInt("billing_day", 1));
            out.put("alert_data_quota", sp.getBoolean("alert_data_quota", true));
            out.put("buckets", chartBuckets);
            out.put("apps", appsArr);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    private Map<String, long[]> queryExactUsageEvents(UsageStatsManager usm, long startMs, long endMs) {
        Map<String, long[]> res = new HashMap<>();
        Map<String, Long> openStart = new HashMap<>();
        try {
            UsageEvents events = usm.queryEvents(startMs, endMs);
            UsageEvents.Event ev = new UsageEvents.Event();
            while (events.hasNextEvent()) {
                events.getNextEvent(ev);
                String pkg = ev.getPackageName();
                if (pkg == null) continue;
                int type = ev.getEventType();
                long ts = ev.getTimeStamp();
                if (type == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    openStart.put(pkg, ts);
                    long[] st = res.get(pkg);
                    if (st == null) { st = new long[2]; res.put(pkg, st); }
                    if (ts > st[1]) st[1] = ts;
                } else if (type == UsageEvents.Event.MOVE_TO_BACKGROUND) {
                    Long sTs = openStart.remove(pkg);
                    if (sTs != null && ts > sTs) {
                        long dur = Math.min(ts - sTs, 6 * 3600_000L);
                        long[] st = res.get(pkg);
                        if (st == null) { st = new long[2]; res.put(pkg, st); }
                        st[0] += dur;
                        if (ts > st[1]) st[1] = ts;
                    }
                }
            }
            for (Map.Entry<String, Long> e : openStart.entrySet()) {
                long sTs = e.getValue();
                if (endMs > sTs && (endMs - sTs) < 4 * 3600_000L) {
                    long[] st = res.get(e.getKey());
                    if (st != null) st[0] += (endMs - sTs);
                }
            }
        } catch (Exception ignored) {}
        return res;
    }

    @JavascriptInterface
    public String getAppUsageData(long startMs, long endMs, boolean includeSystem, String sortBy) {
        try {
            JSONObject out = new JSONObject();
            if (!hasUsagePermission()) {
                out.put("permission_missing", true);
                return out.toString();
            }
            ensurePkgMap();
            if (endMs <= 0) endMs = System.currentTimeMillis();
            if (startMs <= 0) startMs = endMs - 86400_000L;

            UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
            Map<String, long[]> fgMap = new HashMap<>();

            if ((endMs - startMs) <= 26 * 3600_000L) {
                fgMap = queryExactUsageEvents(usm, startMs, endMs);
            }
            if (fgMap.isEmpty()) {
                Map<String, UsageStats> map = usm.queryAndAggregateUsageStats(startMs, endMs);
                for (Map.Entry<String, UsageStats> e : map.entrySet()) {
                    fgMap.put(e.getKey(), new long[]{e.getValue().getTotalTimeInForeground(), e.getValue().getLastTimeUsed()});
                }
            }

            JSONObject rangeStats = computeStatsForRange(startMs, endMs, "ALL", "ALL", false);
            JSONObject kpis = rangeStats.optJSONObject("kpis");
            double rangeMah = kpis != null ? kpis.optDouble("total_mah", 0) : 0;

            long totalFgMs = 0;
            List<JSONObject> rows = new ArrayList<>();
            PackageManager pm = ctx.getPackageManager();
            for (Map.Entry<String, long[]> e : fgMap.entrySet()) {
                String pkg = e.getKey();
                long fg = e.getValue()[0];
                long lastUsed = e.getValue()[1];
                if (fg < 15_000L) continue;
                boolean isSys = Boolean.TRUE.equals(sysCache.get(pkg));
                if (!includeSystem && isSys) continue;
                totalFgMs += fg;
                int uid = -1;
                try { uid = pm.getApplicationInfo(pkg, 0).uid; } catch (Exception ignored) {}
                JSONObject r = new JSONObject();
                r.put("pkg", pkg);
                r.put("uid", uid);
                r.put("name", labelCache.containsKey(pkg) ? labelCache.get(pkg) : pkg);
                r.put("is_sys", isSys);
                r.put("fg_ms", fg);
                r.put("last_used", lastUsed);
                rows.add(r);
            }

            double estTotalMah = (rangeMah > 50) ? rangeMah : ((totalFgMs / 3600_000.0) * 450.0);
            for (JSONObject r : rows) {
                long fg = r.optLong("fg_ms");
                double share = totalFgMs > 0 ? (fg * 100.0 / totalFgMs) : 0;
                double mah = (share / 100.0) * estTotalMah;
                r.put("share_pct", Math.round(share * 10.0) / 10.0);
                r.put("est_mah", Math.round(mah));
            }

            Collections.sort(rows, (a, b) -> {
                if ("RECENT".equals(sortBy)) return Long.compare(b.optLong("last_used"), a.optLong("last_used"));
                return Long.compare(b.optLong("fg_ms"), a.optLong("fg_ms"));
            });

            JSONArray arr = new JSONArray();
            int lim = Math.min(rows.size(), 45);
            for (int i = 0; i < lim; i++) {
                JSONObject r = rows.get(i);
                r.put("icon", getAppIconBase64(r.optString("pkg")));
                arr.put(r);
            }

            out.put("permission_missing", false);
            out.put("exact_events", (endMs - startMs) <= 26 * 3600_000L);
            out.put("total_fg_min", Math.round(totalFgMs / 60_000.0));
            out.put("total_est_mah", Math.round(estTotalMah));
            out.put("apps", arr);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    private String getAppDetailsData(String pkg, int uid, long startMs, long endMs) {
        try {
            ensurePkgMap();
            if (endMs <= 0) endMs = System.currentTimeMillis();
            if (startMs <= 0) startMs = endMs - 86400_000L;
            JSONObject o = new JSONObject();
            o.put("pkg", pkg);
            o.put("name", labelCache.containsKey(pkg) ? labelCache.get(pkg) : pkg);
            o.put("icon", getAppIconBase64(pkg));
            boolean canOpenInfo = pkg != null && !pkg.startsWith("uid_");
            o.put("can_open_info", canOpenInfo);

            if (uid <= 0 && canOpenInfo) {
                try { uid = ctx.getPackageManager().getApplicationInfo(pkg, 0).uid; } catch (Exception ignored) {}
            }

            long wRx = 0, wTx = 0, mRx = 0, mTx = 0, bgBytes = 0, fgBytes = 0;
            if (hasUsagePermission() && uid > 0) {
                NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
                try {
                    NetworkStats ns = nsm.queryDetailsForUid(ConnectivityManager.TYPE_WIFI, "", startMs, endMs, uid);
                    NetworkStats.Bucket b = new NetworkStats.Bucket();
                    while (ns.hasNextBucket()) {
                        ns.getNextBucket(b);
                        long rx = b.getRxBytes(), tx = b.getTxBytes();
                        wRx += rx; wTx += tx;
                        if (b.getState() == NetworkStats.Bucket.STATE_DEFAULT) bgBytes += (rx + tx);
                        else fgBytes += (rx + tx);
                    }
                    ns.close();
                } catch (Exception ignored) {}
                try {
                    NetworkStats ns = nsm.queryDetailsForUid(ConnectivityManager.TYPE_MOBILE, null, startMs, endMs, uid);
                    NetworkStats.Bucket b = new NetworkStats.Bucket();
                    while (ns.hasNextBucket()) {
                        ns.getNextBucket(b);
                        long rx = b.getRxBytes(), tx = b.getTxBytes();
                        mRx += rx; mTx += tx;
                        if (b.getState() == NetworkStats.Bucket.STATE_DEFAULT) bgBytes += (rx + tx);
                        else fgBytes += (rx + tx);
                    }
                    ns.close();
                } catch (Exception ignored) {}
            }

            long fgMs = 0;
            if (hasUsagePermission() && canOpenInfo) {
                UsageStatsManager usm = (UsageStatsManager) ctx.getSystemService(Context.USAGE_STATS_SERVICE);
                if ((endMs - startMs) <= 26 * 3600_000L) {
                    long[] st = queryExactUsageEvents(usm, startMs, endMs).get(pkg);
                    if (st != null) fgMs = st[0];
                } else {
                    UsageStats us = usm.queryAndAggregateUsageStats(startMs, endMs).get(pkg);
                    if (us != null) fgMs = us.getTotalTimeInForeground();
                }
            }

            o.put("wifi_rx", wRx);
            o.put("wifi_tx", wTx);
            o.put("mob_rx", mRx);
            o.put("mob_tx", mTx);
            o.put("bg_bytes", bgBytes);
            o.put("fg_bytes", fgBytes);
            o.put("fg_ms", fgMs);
            o.put("est_mah", Math.round((fgMs / 3600_000.0) * 450.0));
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    @JavascriptInterface
    public String getHealthAndSettings() {
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            JSONObject o = new JSONObject();
            int design = sp.getInt("design_mah", 5000);

            SQLiteDatabase rdb = db.getReadableDatabase();
            Cursor c = rdb.rawQuery("SELECT est_full_mah FROM charge_sessions ORDER BY end_ts DESC LIMIT 10", null);
            double sum = 0; int cnt = 0;
            while (c.moveToNext()) { sum += c.getDouble(0); cnt++; }
            c.close();

            String cyc = readSysFile("/sys/class/power_supply/battery/cycle_count");
            String cfull = readSysFile("/sys/class/power_supply/battery/charge_full");
            long[] dbStat = db.getDbSummary();

            double estCap = cnt > 0 ? (sum / cnt) : 0;
            double healthPct = (estCap > 0 && design > 0) ? Math.min(100.0, (estCap * 100.0 / design)) : 0;

            o.put("design_mah", design);
            o.put("est_cap_mah", Math.round(estCap));
            o.put("health_pct", Math.round(healthPct * 10.0) / 10.0);
            o.put("sessions_count", cnt);
            o.put("kernel_cycles", cyc != null ? cyc.trim() : "");
            o.put("kernel_full_uah", cfull != null ? cfull.trim() : "");
            o.put("alert_charge_limit", sp.getBoolean("alert_charge_limit", true));
            o.put("charge_limit_pct", sp.getInt("charge_limit_pct", 80));
            o.put("alert_low_batt", sp.getBoolean("alert_low_batt", true));
            o.put("low_batt_pct", sp.getInt("low_batt_pct", 20));
            o.put("alert_high_temp", sp.getBoolean("alert_high_temp", true));
            o.put("max_temp_c", sp.getInt("max_temp_c", 42));
            o.put("alert_data_quota", sp.getBoolean("alert_data_quota", true));
            o.put("daily_wifi_enabled", sp.getBoolean("daily_wifi_enabled", false));
            o.put("daily_wifi_mb", sp.getInt("daily_wifi_mb", 5120));
            o.put("monthly_wifi_enabled", sp.getBoolean("monthly_wifi_enabled", true));
            o.put("monthly_wifi_gb", sp.getInt("monthly_wifi_gb", 250));
            o.put("daily_mob_enabled", sp.getBoolean("daily_mob_enabled", true));
            o.put("daily_mob_mb", sp.getInt("daily_mob_mb", 1024));
            o.put("monthly_mob_enabled", sp.getBoolean("monthly_mob_enabled", false));
            o.put("monthly_mob_gb", sp.getInt("monthly_mob_gb", 20));
            o.put("quota_warn_pct", sp.getInt("quota_warn_pct", 80));
            o.put("billing_day", sp.getInt("billing_day", 1));
            o.put("device_id", LanSyncManager.getOrCreateDeviceId(ctx));
            o.put("device_alias", LanSyncManager.getDeviceAlias(ctx));
            o.put("owner_name", LanSyncManager.getOwnerName(ctx));
            o.put("sync_enabled", sp.getBoolean("sync_enabled", false));
            o.put("sync_server_url", sp.getString("sync_server_url", ""));
            o.put("sync_hub_name", sp.getString("sync_hub_name", ""));
            o.put("last_sync_ts", sp.getLong("last_sync_ts", 0));
            o.put("last_sync_status", sp.getString("last_sync_status", ""));
            o.put("notif_compact", sp.getBoolean("notif_compact", false));
            o.put("lang", sp.getString("lang", "ar"));
            o.put("theme", sp.getString("theme", "emerald"));
            o.put("usage_granted", hasUsagePermission());
            o.put("battery_opt_ignored", isBatteryOptIgnored());
            o.put("service_running", BatteryMonitorService.isRunning);
            o.put("db_samples", dbStat[0]);
            o.put("db_first_ts", dbStat[1]);
            o.put("db_size_kb", Math.max(1, dbStat[2] / 1024));
            o.put("app_version", APP_VER);
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    @JavascriptInterface
    public String saveSettings(String jsonStr) {
        try {
            JSONObject j = new JSONObject(jsonStr);
            SharedPreferences.Editor ed = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE).edit();
            if (j.has("design_mah")) ed.putInt("design_mah", Math.max(1000, Math.min(12000, j.getInt("design_mah"))));
            if (j.has("alert_charge_limit")) ed.putBoolean("alert_charge_limit", j.getBoolean("alert_charge_limit"));
            if (j.has("charge_limit_pct")) ed.putInt("charge_limit_pct", Math.max(50, Math.min(100, j.getInt("charge_limit_pct"))));
            if (j.has("alert_low_batt")) ed.putBoolean("alert_low_batt", j.getBoolean("alert_low_batt"));
            if (j.has("low_batt_pct")) ed.putInt("low_batt_pct", Math.max(5, Math.min(40, j.getInt("low_batt_pct"))));
            if (j.has("alert_high_temp")) ed.putBoolean("alert_high_temp", j.getBoolean("alert_high_temp"));
            if (j.has("max_temp_c")) ed.putInt("max_temp_c", Math.max(35, Math.min(55, j.getInt("max_temp_c"))));
            if (j.has("alert_data_quota")) ed.putBoolean("alert_data_quota", j.getBoolean("alert_data_quota"));
            if (j.has("daily_wifi_enabled")) ed.putBoolean("daily_wifi_enabled", j.getBoolean("daily_wifi_enabled"));
            if (j.has("daily_wifi_mb")) ed.putInt("daily_wifi_mb", Math.max(50, Math.min(500000, j.getInt("daily_wifi_mb"))));
            if (j.has("monthly_wifi_enabled")) ed.putBoolean("monthly_wifi_enabled", j.getBoolean("monthly_wifi_enabled"));
            if (j.has("monthly_wifi_gb")) ed.putInt("monthly_wifi_gb", Math.max(1, Math.min(10000, j.getInt("monthly_wifi_gb"))));
            if (j.has("daily_mob_enabled")) ed.putBoolean("daily_mob_enabled", j.getBoolean("daily_mob_enabled"));
            if (j.has("daily_mob_mb")) ed.putInt("daily_mob_mb", Math.max(50, Math.min(500000, j.getInt("daily_mob_mb"))));
            if (j.has("monthly_mob_enabled")) ed.putBoolean("monthly_mob_enabled", j.getBoolean("monthly_mob_enabled"));
            if (j.has("monthly_mob_gb")) ed.putInt("monthly_mob_gb", Math.max(1, Math.min(5000, j.getInt("monthly_mob_gb"))));
            if (j.has("quota_warn_pct")) ed.putInt("quota_warn_pct", Math.max(50, Math.min(99, j.getInt("quota_warn_pct"))));
            if (j.has("billing_day")) ed.putInt("billing_day", Math.max(1, Math.min(28, j.getInt("billing_day"))));
            if (j.has("device_alias")) ed.putString("device_alias", j.getString("device_alias").trim());
            if (j.has("owner_name")) ed.putString("owner_name", j.getString("owner_name").trim());
            if (j.has("notif_compact")) ed.putBoolean("notif_compact", j.getBoolean("notif_compact"));
            if (j.has("lang")) ed.putString("lang", j.getString("lang"));
            if (j.has("theme")) ed.putString("theme", j.getString("theme"));
            ed.apply();
            invalidateCache();
            executor.execute(() -> BatteryWidgetProvider.updateAllWidgets(ctx));
            return "{\"ok\":true}";
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    @JavascriptInterface
    public String clearHistory() {
        try {
            db.clearAllHistory();
            invalidateCache();
            return "{\"ok\":true}";
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}";
        }
    }

    @JavascriptInterface
    public void openUsageAccessSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void openBatteryOptSettings() {
        try {
            Intent i = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void openMiuiAutostart() {
        try {
            Intent i = new Intent();
            i.setComponent(new ComponentName("com.miui.securitycenter",
                    "com.miui.permcenter.autostart.AutoStartManagementActivity"));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
            return;
        } catch (Exception ignored) {}
        openAppDetails(ctx.getPackageName());
    }

    @JavascriptInterface
    public void openAppDetails(String pkg) {
        if (pkg == null || pkg.startsWith("uid_")) return;
        try {
            Intent i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            i.setData(Uri.parse("package:" + pkg));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void openDialer(String phone) {
        if (phone == null || phone.trim().isEmpty()) return;
        try {
            Intent i = new Intent(Intent.ACTION_DIAL, Uri.parse("tel:" + phone.trim()));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    @JavascriptInterface
    public void openExternalUrl(String url) {
        if (url == null) return;
        String u = url.trim();
        if (!u.startsWith("https://") && !u.startsWith("http://")) return;
        try {
            Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(u));
            i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(i);
        } catch (Exception ignored) {}
    }

    private String writeToDownloads(String filename, String mime, byte[] data) throws Exception {
        if (Build.VERSION.SDK_INT >= 29) {
            ContentValues cv = new ContentValues();
            cv.put(MediaStore.MediaColumns.DISPLAY_NAME, filename);
            cv.put(MediaStore.MediaColumns.MIME_TYPE, mime);
            cv.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
            ContentResolver cr = ctx.getContentResolver();
            Uri uri = cr.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, cv);
            if (uri != null) {
                try (OutputStream os = cr.openOutputStream(uri)) {
                    if (os != null) os.write(data);
                }
                return "Downloads/" + filename;
            }
        }
        File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
        if (!dir.exists()) dir.mkdirs();
        File outF = new File(dir, filename);
        try (FileOutputStream fos = new FileOutputStream(outF)) {
            fos.write(data);
        }
        return outF.getAbsolutePath().replace("\\", "/");
    }

    @JavascriptInterface
    public void exportReportAsync(final int reqId, final String format) {
        executor.execute(() -> {
            try {
                long now = System.currentTimeMillis();
                String stamp = new SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(new Date(now));
                if ("csv".equalsIgnoreCase(format)) {
                    StringBuilder sb = new StringBuilder();
                    sb.append("timestamp,datetime,level_pct,charging,voltage_mv,temp_c,current_ma,screen_on,net_type\n");
                    SQLiteDatabase rdb = db.getReadableDatabase();
                    Cursor c = rdb.rawQuery(
                        "SELECT ts, level, charging, voltage_mv, temp_c10, current_ma, screen_on, net_type " +
                        "FROM samples WHERE ts >= ? ORDER BY ts ASC",
                        new String[]{String.valueOf(now - 30L * 86400_000L)});
                    SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US);
                    while (c.moveToNext()) {
                        long ts = c.getLong(0);
                        sb.append(ts).append(',')
                          .append(df.format(new Date(ts))).append(',')
                          .append(c.getInt(1)).append(',')
                          .append(c.getInt(2)).append(',')
                          .append(c.getInt(3)).append(',')
                          .append(c.getInt(4) / 10.0).append(',')
                          .append(c.getInt(5)).append(',')
                          .append(c.getInt(6)).append(',')
                          .append(c.getString(7)).append('\n');
                    }
                    c.close();
                    String path = writeToDownloads("BatteryGuard_Log_" + stamp + ".csv", "text/csv", sb.toString().getBytes("UTF-8"));
                    deliverAsync(reqId, "{\"ok\":true,\"path\":" + JSONObject.quote(path) + "}");
                } else {
                    JSONObject rep = new JSONObject();
                    rep.put("app", "BatteryGuard v" + APP_VER);
                    rep.put("generated_at", new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date(now)));
                    rep.put("device", Build.MANUFACTURER + " " + Build.MODEL);
                    rep.put("live", new JSONObject(getLiveTelemetry(true)));
                    rep.put("insights", new JSONObject(computeSmartInsights()));
                    rep.put("history_7d", new JSONObject(getHistoryData(now - 7L * 86400_000L, now, "ALL", "ALL", false)));
                    rep.put("network_7d", new JSONObject(getNetworkUsageData(now - 7L * 86400_000L, now, "ALL", false, "TOTAL")));
                    rep.put("health", new JSONObject(getHealthAndSettings()));
                    String path = writeToDownloads("BatteryGuard_Report_" + stamp + ".json", "application/json", rep.toString(2).getBytes("UTF-8"));
                    deliverAsync(reqId, "{\"ok\":true,\"path\":" + JSONObject.quote(path) + "}");
                }
            } catch (Exception e) {
                deliverAsync(reqId, "{\"ok\":false,\"error\":" + JSONObject.quote(String.valueOf(e.getMessage())) + "}");
            }
        });
    }
}
