package com.sa3d.batteryguard;

import android.app.AppOpsManager;
import android.app.usage.NetworkStats;
import android.app.usage.NetworkStatsManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.os.Process;

import org.json.JSONArray;
import org.json.JSONObject;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class QuotaHelper {
    private static volatile Set<Integer> cachedVpnUids = null;
    private static volatile Map<Integer, String> cachedVpnNames = null;
    private static volatile long vpnCacheTs = 0;

    public static boolean hasUsagePermission(Context ctx) {
        try {
            AppOpsManager appOps = (AppOpsManager) ctx.getSystemService(Context.APP_OPS_SERVICE);
            int mode = appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(), ctx.getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception e) {
            return false;
        }
    }

    public static long getStartOfTodayMs() {
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    /**
     * Returns start of the current monthly billing cycle based on `billing_day` (1..28, default 1).
     */
    public static long getStartOfBillingCycleMs(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
        int billingDay = Math.max(1, Math.min(28, sp.getInt("billing_day", 1)));
        Calendar cal = Calendar.getInstance();
        int todayDay = cal.get(Calendar.DAY_OF_MONTH);
        if (todayDay < billingDay) {
            cal.add(Calendar.MONTH, -1);
        }
        int maxDay = cal.getActualMaximum(Calendar.DAY_OF_MONTH);
        cal.set(Calendar.DAY_OF_MONTH, Math.min(billingDay, maxDay));
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);
        return cal.getTimeInMillis();
    }

    /**
     * Auto-discovers installed VPN/Config apps (Karing, v2rayNG, NekoBox, Clash, Hiddify, HTTP Custom, etc.)
     * via Android's official BIND_VPN_SERVICE permission + package heuristics.
     */
    public static synchronized Set<Integer> getVpnAppUids(Context ctx) {
        long now = System.currentTimeMillis();
        if (cachedVpnUids != null && (now - vpnCacheTs) < 5 * 60_000L) {
            return cachedVpnUids;
        }
        Set<Integer> uids = new HashSet<>();
        Map<Integer, String> names = new HashMap<>();
        try {
            PackageManager pm = ctx.getPackageManager();
            List<PackageInfo> pkgs = pm.getInstalledPackages(PackageManager.GET_SERVICES);
            for (PackageInfo pi : pkgs) {
                if (pi == null || pi.applicationInfo == null) continue;
                boolean isVpn = false;
                if (pi.services != null) {
                    for (ServiceInfo si : pi.services) {
                        if ("android.permission.BIND_VPN_SERVICE".equals(si.permission)) {
                            isVpn = true;
                            break;
                        }
                    }
                }
                String pkgLow = pi.packageName.toLowerCase(Locale.US);
                if (!isVpn) {
                    if (pkgLow.contains("v2ray") || pkgLow.contains("karing") || pkgLow.contains("xray")
                            || pkgLow.contains("nekobox") || pkgLow.contains("nb4a") || pkgLow.contains("clash")
                            || pkgLow.contains("singbox") || pkgLow.contains("hiddify") || pkgLow.contains("httpcustom")
                            || pkgLow.contains("injector") || pkgLow.contains("wireguard") || pkgLow.contains("openvpn")
                            || pkgLow.contains("psiphon") || pkgLow.contains("shadowsocks")) {
                        isVpn = true;
                    }
                }
                if (isVpn) {
                    int uid = pi.applicationInfo.uid;
                    uids.add(uid);
                    CharSequence lbl = pm.getApplicationLabel(pi.applicationInfo);
                    names.put(uid, lbl != null ? lbl.toString() : pi.packageName);
                }
            }
        } catch (Exception ignored) {}
        cachedVpnUids = uids;
        cachedVpnNames = names;
        vpnCacheTs = now;
        return uids;
    }

    public static String getVpnAppName(Context ctx, int uid) {
        getVpnAppUids(ctx);
        if (cachedVpnNames != null && cachedVpnNames.containsKey(uid)) return cachedVpnNames.get(uid);
        return "VPN / Config";
    }

    /**
     * Computes REAL-TIME tracked VPN/Config vs Direct (No-VPN) consumption from SQLite `net_vpn_daily`,
     * avoiding Android 10+ NetworkStatsManager `migrateTun()` misattribution!
     * Historical bytes prior to real-time tracking are honestly reported under `untracked_total`
     * (alongside `vpn_apps` overhead counters for visibility).
     */
    public static JSONObject queryVpnSplitStats(Context ctx, long startMs, long endMs) {
        JSONObject res = new JSONObject();
        long vpnWifi = 0, vpnMob = 0, dirWifi = 0, dirMob = 0, vpnSec = 0, dirSec = 0;
        long totWifi = 0, totMob = 0, vpnAppBytes = 0;
        Map<Integer, Long> perVpnUid = new HashMap<>();
        try {
            SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
            String startDay = df.format(new Date(startMs));
            String endDay = df.format(new Date(endMs));

            // 1. Read exact real-time tracked VPN vs Direct ledger from SQLite DB v3
            BatteryDbHelper db = new BatteryDbHelper(ctx);
            long[] tracked = db.queryNetVpnRange(startDay, endDay);
            vpnWifi = tracked[0];
            vpnMob = tracked[1];
            dirWifi = tracked[2];
            dirMob = tracked[3];
            vpnSec = tracked[4];
            dirSec = tracked[5];

            // 2. Also read total device bytes & VPN app UID counters (for untracked delta + VPN app list)
            if (hasUsagePermission(ctx)) {
                long[] devTotals = queryTotalNetworkBytes(ctx, startMs, endMs);
                totWifi = devTotals[0];
                totMob = devTotals[1];

                Set<Integer> vpnUids = getVpnAppUids(ctx);
                NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
                if (nsm != null && !vpnUids.isEmpty()) {
                    for (int type : new int[]{ConnectivityManager.TYPE_WIFI, ConnectivityManager.TYPE_MOBILE}) {
                        try {
                            NetworkStats ns = nsm.querySummary(type, type == ConnectivityManager.TYPE_WIFI ? "" : null, startMs, endMs);
                            NetworkStats.Bucket b = new NetworkStats.Bucket();
                            while (ns.hasNextBucket()) {
                                ns.getNextBucket(b);
                                int uid = b.getUid();
                                if (vpnUids.contains(uid)) {
                                    long bytes = b.getRxBytes() + b.getTxBytes();
                                    vpnAppBytes += bytes;
                                    perVpnUid.put(uid, (perVpnUid.containsKey(uid) ? perVpnUid.get(uid) : 0L) + bytes);
                                }
                            }
                            ns.close();
                        } catch (Exception ignored) {}
                    }
                }
            }

            long trackedTot = vpnWifi + vpnMob + dirWifi + dirMob;
            long grandTot = totWifi + totMob;
            long untrackedTot = Math.max(0L, grandTot - trackedTot);

            JSONArray vpnApps = new JSONArray();
            for (Map.Entry<Integer, Long> e : perVpnUid.entrySet()) {
                if (e.getValue() < 1024L) continue;
                JSONObject a = new JSONObject();
                a.put("name", getVpnAppName(ctx, e.getKey()));
                a.put("bytes", e.getValue());
                vpnApps.put(a);
            }

            res.put("vpn_wifi", vpnWifi);
            res.put("direct_wifi", dirWifi);
            res.put("vpn_mob", vpnMob);
            res.put("direct_mob", dirMob);
            res.put("vpn_total", vpnWifi + vpnMob);
            res.put("direct_total", dirWifi + dirMob);
            res.put("tracked_total", trackedTot);
            res.put("untracked_total", untrackedTot);
            res.put("vpn_overhead_bytes", vpnAppBytes);
            res.put("vpn_sec", vpnSec);
            res.put("direct_sec", dirSec);
            res.put("realtime_ledger", true);
            res.put("vpn_apps", vpnApps);
        } catch (Exception ignored) {}
        return res;
    }

    /**
     * Returns [wifiBytes, mobileBytes] for the given range.
     */
    public static long[] queryTotalNetworkBytes(Context ctx, long startMs, long endMs) {
        long wifi = 0, mob = 0;
        if (!hasUsagePermission(ctx)) return new long[]{0, 0};
        try {
            NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
            if (nsm == null) return new long[]{0, 0};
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

    /**
     * Returns [wifiRx, wifiTx, mobRx, mobTx] for the given range.
     */
    public static long[] queryDetailedNetworkBytes(Context ctx, long startMs, long endMs) {
        long wRx = 0, wTx = 0, mRx = 0, mTx = 0;
        if (!hasUsagePermission(ctx)) return new long[]{0, 0, 0, 0};
        try {
            NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
            if (nsm == null) return new long[]{0, 0, 0, 0};
            try {
                NetworkStats.Bucket b = nsm.querySummaryForDevice(ConnectivityManager.TYPE_WIFI, "", startMs, endMs);
                if (b != null) { wRx = b.getRxBytes(); wTx = b.getTxBytes(); }
            } catch (Exception ignored) {}
            try {
                NetworkStats.Bucket b2 = nsm.querySummaryForDevice(ConnectivityManager.TYPE_MOBILE, null, startMs, endMs);
                if (b2 != null) { mRx = b2.getRxBytes(); mTx = b2.getTxBytes(); }
            } catch (Exception ignored) {}
        } catch (Exception ignored) {}
        return new long[]{wRx, wTx, mRx, mTx};
    }

    public static String fmtBytes(long b) {
        if (b < 1024L) return b + " B";
        if (b < 1024L * 1024L) return String.format(Locale.US, "%.0f KB", b / 1024.0);
        if (b < 1024L * 1024L * 1024L) return String.format(Locale.US, "%.1f MB", b / (1024.0 * 1024.0));
        return String.format(Locale.US, "%.2f GB", b / (1024.0 * 1024.0 * 1024.0));
    }

    public static String fmtMb(int mb) {
        if (mb >= 1024 && mb % 1024 == 0) return (mb / 1024) + " GB";
        if (mb >= 1024) return String.format(Locale.US, "%.1f GB", mb / 1024.0);
        return mb + " MB";
    }
}
