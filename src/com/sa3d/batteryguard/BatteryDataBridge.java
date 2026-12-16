package com.sa3d.batteryguard;

import android.app.AppOpsManager;
import android.app.usage.NetworkStats;
import android.app.usage.NetworkStatsManager;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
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
import android.net.Uri;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Environment;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FileReader;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.HashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;

public class BatteryDataBridge {
    private final Context ctx;
    private final BatteryDbHelper db;
    private final Map<String, String> iconCache = new HashMap<>();
    private final Map<Integer, String> uidPkgCache = new HashMap<>();
    private final Map<String, String> labelCache = new HashMap<>();
    private final Map<String, Boolean> sysCache = new HashMap<>();
    private boolean pkgMapBuilt = false;

    public BatteryDataBridge(Context ctx) {
        this.ctx = ctx.getApplicationContext();
        this.db = new BatteryDbHelper(this.ctx);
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
                // Prefer user-facing app for shared UIDs
                if (!uidPkgCache.containsKey(ai.uid) || !isSys) {
                    uidPkgCache.put(ai.uid, ai.packageName);
                }
            }
            pkgMapBuilt = true;
        } catch (Exception ignored) {}
    }

    private String getAppIconBase64(String pkg) {
        if (pkg == null || pkg.startsWith("uid_")) return "";
        if (iconCache.containsKey(pkg)) return iconCache.get(pkg);
        try {
            PackageManager pm = ctx.getPackageManager();
            Drawable d = pm.getApplicationIcon(pkg);
            Bitmap bmp;
            if (d instanceof BitmapDrawable && ((BitmapDrawable) d).getBitmap() != null) {
                bmp = Bitmap.createScaledBitmap(((BitmapDrawable) d).getBitmap(), 56, 56, true);
            } else {
                bmp = Bitmap.createBitmap(56, 56, Bitmap.Config.ARGB_8888);
                Canvas canvas = new Canvas(bmp);
                d.setBounds(0, 0, 56, 56);
                d.draw(canvas);
            }
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.PNG, 80, baos);
            String b64 = "data:image/png;base64," + Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);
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

    private String readSysFile(String path) {
        try (BufferedReader br = new BufferedReader(new FileReader(path))) {
            return br.readLine();
        } catch (Exception e) { return null; }
    }

    @JavascriptInterface
    public String getLiveTelemetry() {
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

            String healthStr = "Good";
            if (health == BatteryManager.BATTERY_HEALTH_OVERHEAT) healthStr = "Overheat";
            else if (health == BatteryManager.BATTERY_HEALTH_DEAD) healthStr = "Dead";
            else if (health == BatteryManager.BATTERY_HEALTH_OVER_VOLTAGE) healthStr = "Over Voltage";
            else if (health == BatteryManager.BATTERY_HEALTH_COLD) healthStr = "Cold";

            // Also log a fresh sample if none logged in last 60s
            long now = System.currentTimeMillis();
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            long lastLiveLog = sp.getLong("last_live_log", 0);
            if (now - lastLiveLog > 60_000L) {
                db.insertSample(now, lvl, charging ? 1 : 0, voltMv, tempC10, currMa, chargeUah, screenOn ? 1 : 0, netType);
                sp.edit().putLong("last_live_log", now).apply();
            }

            // Compute since-last-unplug stats from DB
            long unplugTs = db.getLastUnplugTs();
            JSONObject sinceStats = computeStatsForRange(unplugTs, now, "ALL", "ALL", false);

            // Quick today network summary (last 24h)
            long wifi24 = 0, mob24 = 0;
            if (hasUsagePermission()) {
                long[] totals = queryTotalNetworkBytes(now - 86400_000L, now);
                wifi24 = totals[0];
                mob24 = totals[1];
            }

            o.put("level", lvl);
            o.put("charging", charging);
            o.put("full", status == BatteryManager.BATTERY_STATUS_FULL);
            o.put("charge_type", chargeType);
            o.put("voltage_mv", voltMv);
            o.put("temp_c", Math.round(tempC10) / 10.0);
            o.put("current_ma", currMa);
            o.put("watts", Math.round(watts * 100.0) / 100.0);
            o.put("charge_mah", Math.round(chargeUah / 1000.0));
            o.put("health_str", healthStr);
            o.put("tech", tech != null ? tech : "Li-poly");
            o.put("screen_on", screenOn);
            o.put("net_type", netType);
            o.put("usage_granted", hasUsagePermission());
            o.put("design_mah", sp.getInt("design_mah", 5000));
            o.put("unplug_ts", unplugTs);
            o.put("since_kpis", sinceStats.optJSONObject("kpis"));
            o.put("wifi_24h_bytes", wifi24);
            o.put("mobile_24h_bytes", mob24);
            o.put("model", Build.MODEL);
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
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

            // Comparison: previous equal window (e.g., Yesterday vs Today)
            long span = Math.max(3600_000L, endMs - startMs);
            JSONObject prev = computeStatsForRange(startMs - span, startMs, "ALL", "ALL", false);
            res.put("prev_kpis", prev.optJSONObject("kpis"));

            // Also include recent charge sessions
            JSONArray sessions = new JSONArray();
            SQLiteDatabase rdb = db.getReadableDatabase();
            Cursor sc = rdb.rawQuery("SELECT start_ts, end_ts, start_lvl, end_lvl, delta_mah, est_full_mah, peak_watts, avg_temp FROM charge_sessions ORDER BY end_ts DESC LIMIT 15", null);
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
            return "{\"error\":\"" + e.getMessage() + "\"}";
        }
    }

    private JSONObject computeStatsForRange(long startMs, long endMs, String modeFilter, String netFilter, boolean anomalyOnly) throws Exception {
        JSONObject res = new JSONObject();
        JSONArray points = new JSONArray();
        SQLiteDatabase rdb = db.getReadableDatabase();
        Cursor c = rdb.rawQuery(
            "SELECT ts, level, charging, voltage_mv, temp_c10, current_ma, charge_uah, screen_on, net_type " +
            "FROM samples WHERE ts >= ? AND ts <= ? ORDER BY ts ASC",
            new String[]{String.valueOf(startMs), String.valueOf(endMs)});

        long prevTs = -1;
        int prevLvl = -1;
        int prevChg = -1;
        int prevScr = -1;
        double sotMs = 0, offMs = 0, chgMs = 0;
        double sotDrainPct = 0, offDrainPct = 0;
        double totalDrainPct = 0;
        double peakTemp = 0, tempSum = 0;
        int tempCnt = 0;
        double wifiDrainPct = 0, mobDrainPct = 0;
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
                        if (prevScr == 1) {
                            sotMs += dt;
                            sotDrainPct += dPct;
                        } else {
                            offMs += dt;
                            offDrainPct += dPct;
                        }
                        if ("WIFI".equals(net)) wifiDrainPct += dPct;
                        else if ("MOBILE".equals(net)) mobDrainPct += dPct;
                    }
                }
            }
            prevTs = ts; prevLvl = lvl; prevChg = chg; prevScr = scr;

            // Apply user filters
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

        // Downsample smoothly to <= 120 points for silky chart rendering
        int step = Math.max(1, rawPts.size() / 120);
        for (int i = 0; i < rawPts.size(); i += step) points.put(rawPts.get(i));
        if (!rawPts.isEmpty() && (rawPts.size() - 1) % step != 0) points.put(rawPts.get(rawPts.size() - 1));

        double sotHr = sotMs / 3600_000.0;
        double offHr = offMs / 3600_000.0;
        double sotRate = (sotHr > 0.05) ? (sotDrainPct / sotHr) : 0;
        double offRate = (offHr > 0.05) ? (offDrainPct / offHr) : 0;
        // Estimate deep sleep health from standby drain (<=1%/hr ~ 90% deep sleep, >=4%/hr ~ 10%)
        double deepSleepEst = (offHr > 0.05) ? Math.max(5.0, Math.min(98.0, 100.0 - offRate * 22.0)) : 0;

        JSONObject kpis = new JSONObject();
        kpis.put("sample_count", rawPts.size());
        kpis.put("sot_min", Math.round(sotMs / 60_000.0));
        kpis.put("off_min", Math.round(offMs / 60_000.0));
        kpis.put("chg_min", Math.round(chgMs / 60_000.0));
        kpis.put("total_drain_pct", Math.round(totalDrainPct * 10.0) / 10.0);
        kpis.put("total_mah", Math.round((totalDrainPct / 100.0) * designMah));
        kpis.put("sot_drain_rate", Math.round(sotRate * 10.0) / 10.0);
        kpis.put("off_drain_rate", Math.round(offRate * 10.0) / 10.0);
        kpis.put("deep_sleep_pct", Math.round(deepSleepEst));
        kpis.put("peak_temp", Math.round(peakTemp * 10.0) / 10.0);
        kpis.put("avg_temp", tempCnt > 0 ? Math.round((tempSum / tempCnt) * 10.0) / 10.0 : 0);
        kpis.put("sot_drain_pct", Math.round(sotDrainPct * 10.0) / 10.0);
        kpis.put("off_drain_pct", Math.round(offDrainPct * 10.0) / 10.0);
        kpis.put("wifi_drain_pct", Math.round(wifiDrainPct * 10.0) / 10.0);
        kpis.put("mob_drain_pct", Math.round(mobDrainPct * 10.0) / 10.0);

        res.put("kpis", kpis);
        res.put("points", points);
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

            // Accumulate per-UID Wi-Fi & Mobile bytes (rx + tx separately!)
            Map<Integer, long[]> uidStats = new HashMap<>(); // [wifiRx, wifiTx, mobRx, mobTx]
            long totWifiRx = 0, totWifiTx = 0, totMobRx = 0, totMobTx = 0;

            // 1. Query Wi-Fi summary per UID
            try {
                NetworkStats ns = nsm.querySummary(ConnectivityManager.TYPE_WIFI, "", startMs, endMs);
                NetworkStats.Bucket b = new NetworkStats.Bucket();
                while (ns.hasNextBucket()) {
                    ns.getNextBucket(b);
                    int uid = b.getUid();
                    long rx = b.getRxBytes(), tx = b.getTxBytes();
                    totWifiRx += rx; totWifiTx += tx;
                    long[] arr = uidStats.get(uid);
                    if (arr == null) { arr = new long[4]; uidStats.put(uid, arr); }
                    arr[0] += rx; arr[1] += tx;
                }
                ns.close();
            } catch (Exception ignored) {}

            // 2. Query Mobile Data summary per UID
            try {
                NetworkStats ns = nsm.querySummary(ConnectivityManager.TYPE_MOBILE, null, startMs, endMs);
                NetworkStats.Bucket b = new NetworkStats.Bucket();
                while (ns.hasNextBucket()) {
                    ns.getNextBucket(b);
                    int uid = b.getUid();
                    long rx = b.getRxBytes(), tx = b.getTxBytes();
                    totMobRx += rx; totMobTx += tx;
                    long[] arr = uidStats.get(uid);
                    if (arr == null) { arr = new long[4]; uidStats.put(uid, arr); }
                    arr[2] += rx; arr[3] += tx;
                }
                ns.close();
            } catch (Exception ignored) {}

            // 3. Build timeline buckets (8 to 12 bars across selected range!)
            JSONArray chartBuckets = new JSONArray();
            int numBuckets = (endMs - startMs) <= 6 * 3600_000L ? 6 : ((endMs - startMs) <= 48 * 3600_000L ? 8 : 7);
            long stepMs = Math.max(60_000L, (endMs - startMs) / numBuckets);
            SimpleDateFormat fmt = ((endMs - startMs) <= 48 * 3600_000L)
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

            // 4. Build sorted per-app list
            List<JSONObject> appList = new ArrayList<>();
            for (Map.Entry<Integer, long[]> e : uidStats.entrySet()) {
                int uid = e.getKey();
                long[] a = e.getValue();
                long wTot = a[0] + a[1];
                long mTot = a[2] + a[3];
                long displayTot = "WIFI".equals(netFilter) ? wTot : ("MOBILE".equals(netFilter) ? mTot : (wTot + mTot));
                if (displayTot < 10_240) continue; // ignore < 10 KB noise

                String pkg, name;
                boolean isSys;
                if (uid == NetworkStats.Bucket.UID_REMOVED) {
                    pkg = "uid_removed"; name = "تطبيقات محذوفة (Removed Apps)"; isSys = false;
                } else if (uid == NetworkStats.Bucket.UID_TETHERING) {
                    pkg = "uid_tethering"; name = "نقطة الاتصال (Hotspot / Tethering)"; isSys = false;
                } else if (uid == 0 || uid == 1000) {
                    pkg = "uid_system"; name = "نظام أندرويد (Android OS)"; isSys = true;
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
                ao.put("total", wTot + mTot);
                ao.put("sort_val", displayTot);
                appList.add(ao);
            }

            Collections.sort(appList, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject x, JSONObject y) {
                    String key = "WIFI".equals(sortBy) ? "wifi_total" : ("MOBILE".equals(sortBy) ? "mob_total" : "sort_val");
                    return Long.compare(y.optLong(key), x.optLong(key));
                }
            });

            JSONArray appsArr = new JSONArray();
            int limit = Math.min(appList.size(), 45);
            for (int i = 0; i < limit; i++) {
                JSONObject ao = appList.get(i);
                ao.put("icon", getAppIconBase64(ao.optString("pkg")));
                appsArr.put(ao);
            }

            out.put("permission_missing", false);
            out.put("start_ms", startMs);
            out.put("end_ms", endMs);
            out.put("wifi_rx", totWifiRx);
            out.put("wifi_tx", totWifiTx);
            out.put("wifi_total", totWifiRx + totWifiTx);
            out.put("mob_rx", totMobRx);
            out.put("mob_tx", totMobTx);
            out.put("mob_total", totMobRx + totMobTx);
            out.put("grand_total", totWifiRx + totWifiTx + totMobRx + totMobTx);
            out.put("buckets", chartBuckets);
            out.put("apps", appsArr);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
        }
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
            Map<String, UsageStats> map = usm.queryAndAggregateUsageStats(startMs, endMs);

            // Correlate total screen-on battery consumption in this period
            JSONObject rangeStats = computeStatsForRange(startMs, endMs, "ALL", "ALL", false);
            JSONObject kpis = rangeStats.optJSONObject("kpis");
            double rangeMah = kpis != null ? kpis.optDouble("total_mah", 0) : 0;

            long totalFgMs = 0;
            List<JSONObject> rows = new ArrayList<>();
            for (Map.Entry<String, UsageStats> e : map.entrySet()) {
                String pkg = e.getKey();
                long fg = e.getValue().getTotalTimeInForeground();
                if (fg < 30_000L) continue; // skip < 30s
                boolean isSys = Boolean.TRUE.equals(sysCache.get(pkg));
                if (!includeSystem && isSys) continue;
                totalFgMs += fg;
                JSONObject r = new JSONObject();
                r.put("pkg", pkg);
                r.put("name", labelCache.containsKey(pkg) ? labelCache.get(pkg) : pkg);
                r.put("is_sys", isSys);
                r.put("fg_ms", fg);
                r.put("last_used", e.getValue().getLastTimeUsed());
                rows.add(r);
            }

            // Estimate mAh share (use recorded mAh if available, else realistic 450 mA average active draw)
            double estTotalMah = (rangeMah > 50) ? rangeMah : ((totalFgMs / 3600_000.0) * 450.0);
            for (JSONObject r : rows) {
                long fg = r.optLong("fg_ms");
                double share = totalFgMs > 0 ? (fg * 100.0 / totalFgMs) : 0;
                double mah = (share / 100.0) * estTotalMah;
                r.put("share_pct", Math.round(share * 10.0) / 10.0);
                r.put("est_mah", Math.round(mah));
            }

            Collections.sort(rows, new Comparator<JSONObject>() {
                @Override
                public int compare(JSONObject a, JSONObject b) {
                    if ("RECENT".equals(sortBy)) return Long.compare(b.optLong("last_used"), a.optLong("last_used"));
                    return Long.compare(b.optLong("fg_ms"), a.optLong("fg_ms"));
                }
            });

            JSONArray arr = new JSONArray();
            int lim = Math.min(rows.size(), 40);
            for (int i = 0; i < lim; i++) {
                JSONObject r = rows.get(i);
                r.put("icon", getAppIconBase64(r.optString("pkg")));
                arr.put(r);
            }

            out.put("permission_missing", false);
            out.put("total_fg_min", Math.round(totalFgMs / 60_000.0));
            out.put("total_est_mah", Math.round(estTotalMah));
            out.put("apps", arr);
            return out.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
        }
    }

    @JavascriptInterface
    public String getHealthAndSettings() {
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            JSONObject o = new JSONObject();
            int design = sp.getInt("design_mah", 5000);

            // Average estimated capacity from last 10 valid charge sessions
            SQLiteDatabase rdb = db.getReadableDatabase();
            Cursor c = rdb.rawQuery("SELECT est_full_mah FROM charge_sessions ORDER BY end_ts DESC LIMIT 10", null);
            double sum = 0; int cnt = 0;
            while (c.moveToNext()) { sum += c.getDouble(0); cnt++; }
            c.close();

            // Also try reading kernel cycle_count & charge_full if readable
            String cyc = readSysFile("/sys/class/power_supply/battery/cycle_count");
            String cfull = readSysFile("/sys/class/power_supply/battery/charge_full");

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
            o.put("alert_high_temp", sp.getBoolean("alert_high_temp", true));
            o.put("max_temp_c", sp.getInt("max_temp_c", 42));
            o.put("lang", sp.getString("lang", "ar"));
            return o.toString();
        } catch (Exception e) {
            return "{\"error\":\"" + e.getMessage() + "\"}";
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
            if (j.has("alert_high_temp")) ed.putBoolean("alert_high_temp", j.getBoolean("alert_high_temp"));
            if (j.has("max_temp_c")) ed.putInt("max_temp_c", Math.max(35, Math.min(55, j.getInt("max_temp_c"))));
            if (j.has("lang")) ed.putString("lang", j.getString("lang"));
            ed.apply();
            return "{\"ok\":true}";
        } catch (Exception e) {
            return "{\"ok\":false,\"error\":\"" + e.getMessage() + "\"}";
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
    public String exportReport() {
        try {
            long now = System.currentTimeMillis();
            JSONObject rep = new JSONObject();
            rep.put("generated_at", new SimpleDateFormat("yyyy-MM-dd HH:mm:ss", Locale.US).format(new Date(now)));
            rep.put("device", Build.MANUFACTURER + " " + Build.MODEL);
            rep.put("live", new JSONObject(getLiveTelemetry()));
            rep.put("history_7d", new JSONObject(getHistoryData(now - 7L * 86400_000L, now, "ALL", "ALL", false)));
            rep.put("network_7d", new JSONObject(getNetworkUsageData(now - 7L * 86400_000L, now, "ALL", false, "TOTAL")));
            rep.put("health", new JSONObject(getHealthAndSettings()));

            File dir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
            if (!dir.exists()) dir.mkdirs();
            String fname = "BatteryGuard_Report_" + new SimpleDateFormat("yyyyMMdd_HHmm", Locale.US).format(new Date(now)) + ".json";
            File outF = new File(dir, fname);
            try (FileOutputStream fos = new FileOutputStream(outF)) {
                fos.write(rep.toString(2).getBytes("UTF-8"));
            }
            return "{\"ok\":true,\"path\":\"" + outF.getAbsolutePath().replace("\\", "/") + "\"}";
        } catch (Exception e) {
            // Fallback to app external files dir
            try {
                File f = new File(ctx.getExternalFilesDir(null), "BatteryGuard_Report.json");
                try (FileOutputStream fos = new FileOutputStream(f)) {
                    fos.write(getLiveTelemetry().getBytes("UTF-8"));
                }
                return "{\"ok\":true,\"path\":\"" + f.getAbsolutePath() + "\"}";
            } catch (Exception e2) {
                return "{\"ok\":false,\"error\":\"" + e2.getMessage() + "\"}";
            }
        }
    }
}
