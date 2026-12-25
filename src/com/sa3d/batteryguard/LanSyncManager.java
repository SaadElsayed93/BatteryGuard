package com.sa3d.batteryguard;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.usage.NetworkStats;
import android.app.usage.NetworkStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.net.ConnectivityManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.SystemClock;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.HttpURLConnection;
import java.net.InetAddress;
import java.net.InterfaceAddress;
import java.net.NetworkInterface;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.Date;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Local-Network-Only & USB-ADB Sync Manager for BatteryGuard Desktop Hub.
 * Security Guarantee: Strictly rejects any non-RFC1918 / non-loopback host!
 */
public class LanSyncManager {
    public static final int DEFAULT_PORT = 47830;
    public static final int DISCOVERY_PORT = 47831;
    public static final int PUSH_PORT = 47832;

    public static String getOrCreateDeviceId(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
        String id = sp.getString("device_id", "");
        if (id == null || id.trim().isEmpty()) {
            id = "bg-" + UUID.randomUUID().toString().substring(0, 12);
            sp.edit().putString("device_id", id).apply();
        }
        return id;
    }

    public static String getDeviceAlias(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
        String alias = sp.getString("device_alias", "");
        if (alias == null || alias.trim().isEmpty()) {
            return Build.MANUFACTURER + " " + Build.MODEL;
        }
        return alias.trim();
    }

    public static String getOwnerName(Context ctx) {
        SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
        String owner = sp.getString("owner_name", "");
        return owner == null ? "" : owner.trim();
    }

    /**
     * Strictly allows ONLY private LAN IPv4 addresses (192.168.x.x, 10.x.x.x, 172.16-31.x.x)
     * and loopback (127.0.0.1 for USB adb reverse). Blocks all public internet hosts!
     */
    public static boolean isAllowedLocalHost(String host) {
        if (host == null) return false;
        String h = host.trim();
        if (h.equals("127.0.0.1") || h.equalsIgnoreCase("localhost")) return true;
        String[] parts = h.split("\\.");
        if (parts.length != 4) return false;
        try {
            int a = Integer.parseInt(parts[0]);
            int b = Integer.parseInt(parts[1]);
            int c = Integer.parseInt(parts[2]);
            int d = Integer.parseInt(parts[3]);
            if (a < 0 || a > 255 || b < 0 || b > 255 || c < 0 || c > 255 || d < 0 || d > 255) return false;
            if (a == 10) return true;
            if (a == 192 && b == 168) return true;
            if (a == 172 && b >= 16 && b <= 31) return true;
            if (a == 127) return true;
        } catch (Exception ignored) {}
        return false;
    }

    public static String normalizeLocalUrl(String rawUrl) {
        if (rawUrl == null) return null;
        String u = rawUrl.trim();
        if (u.isEmpty()) return null;
        if (!u.startsWith("http://")) {
            if (u.startsWith("https://")) return null;
            u = "http://" + u;
        }
        try {
            URI uri = new URI(u);
            String host = uri.getHost();
            int port = uri.getPort() > 0 ? uri.getPort() : DEFAULT_PORT;
            if (!isAllowedLocalHost(host)) return null;
            return "http://" + host + ":" + port;
        } catch (Exception e) {
            return null;
        }
    }

    /**
     * Broadcasts a UDP discovery probe on BOTH 255.255.255.255 AND every active subnet broadcast
     * (e.g. 192.168.1.255) so it works reliably across 2.4GHz, 5GHz, and Ethernet LAN routers.
     */
    public static JSONArray discoverHubs(int timeoutMs) {
        JSONArray found = new JSONArray();
        Map<String, Boolean> seen = new HashMap<>();
        DatagramSocket sock = null;
        try {
            sock = new DatagramSocket();
            sock.setBroadcast(true);
            sock.setSoTimeout(Math.max(400, Math.min(3000, timeoutMs)));
            byte[] probe = "BATTERYGUARD_DISCOVER_V1".getBytes(StandardCharsets.UTF_8);

            Set<String> targets = new HashSet<>();
            targets.add("255.255.255.255");
            try {
                Enumeration<NetworkInterface> nics = NetworkInterface.getNetworkInterfaces();
                while (nics != null && nics.hasMoreElements()) {
                    NetworkInterface nic = nics.nextElement();
                    if (!nic.isUp() || nic.isLoopback()) continue;
                    for (InterfaceAddress ia : nic.getInterfaceAddresses()) {
                        InetAddress bcast = ia.getBroadcast();
                        if (bcast != null) {
                            String host = bcast.getHostAddress();
                            if (host != null && !host.contains(":")) targets.add(host);
                        }
                    }
                }
            } catch (Exception ignored) {}

            for (String target : targets) {
                try {
                    DatagramPacket pkt = new DatagramPacket(probe, probe.length,
                            InetAddress.getByName(target), DISCOVERY_PORT);
                    sock.send(pkt);
                } catch (Exception ignored) {}
            }

            long deadline = System.currentTimeMillis() + timeoutMs;
            byte[] buf = new byte[1024];
            while (System.currentTimeMillis() < deadline) {
                try {
                    DatagramPacket resp = new DatagramPacket(buf, buf.length);
                    sock.receive(resp);
                    String txt = new String(resp.getData(), 0, resp.getLength(), StandardCharsets.UTF_8).trim();
                    JSONObject obj = new JSONObject(txt);
                    String ip = obj.optString("ip", resp.getAddress().getHostAddress());
                    int port = obj.optInt("port", DEFAULT_PORT);
                    if (!isAllowedLocalHost(ip)) continue;
                    String key = ip + ":" + port;
                    if (seen.containsKey(key)) continue;
                    seen.put(key, true);
                    JSONObject item = new JSONObject();
                    item.put("hub_id", obj.optString("hub_id", ""));
                    item.put("name", obj.optString("hub_name", "BatteryGuard Desktop Hub"));
                    item.put("ip", ip);
                    item.put("port", port);
                    item.put("url", "http://" + ip + ":" + port);
                    item.put("auto_link", obj.optBoolean("auto_link", false));
                    found.put(item);
                } catch (Exception ignored) {
                    break;
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (sock != null) try { sock.close(); } catch (Exception ignored) {}
        }
        // Fallback when UDP broadcast is blocked (e.g. Karing / V2Ray VPN is ON on the phone):
        // Fast parallel TCP /api/ping scan on local private /24 subnet (< 2 seconds!)
        if (found.length() == 0) {
            scanSubnetForHubs(found, seen);
        }
        return found;
    }

    private static void scanSubnetForHubs(final JSONArray found, final Map<String, Boolean> seen) {
        java.util.Set<String> prefixes = new java.util.LinkedHashSet<>();
        try {
            java.util.Enumeration<java.net.NetworkInterface> ifaces = java.net.NetworkInterface.getNetworkInterfaces();
            while (ifaces != null && ifaces.hasMoreElements()) {
                java.net.NetworkInterface ni = ifaces.nextElement();
                if (!ni.isUp() || ni.isLoopback()) continue;
                String nName = ni.getName() != null ? ni.getName().toLowerCase() : "";
                if (nName.contains("tun") || nName.contains("ppp")) continue;
                for (java.net.InterfaceAddress ia : ni.getInterfaceAddresses()) {
                    java.net.InetAddress addr = ia.getAddress();
                    if (!(addr instanceof java.net.Inet4Address)) continue;
                    String ip = addr.getHostAddress();
                    if (ip != null && (ip.startsWith("192.168.") || ip.startsWith("10.") || ip.startsWith("172."))) {
                        int lastDot = ip.lastIndexOf('.');
                        if (lastDot > 0) prefixes.add(ip.substring(0, lastDot + 1));
                    }
                }
            }
        } catch (Exception ignored) {}
        if (prefixes.isEmpty()) prefixes.add("192.168.1.");

        final java.util.concurrent.atomic.AtomicBoolean hit = new java.util.concurrent.atomic.AtomicBoolean(false);
        java.util.concurrent.ExecutorService pool = java.util.concurrent.Executors.newFixedThreadPool(32);
        try {
            for (final String prefix : prefixes) {
                for (int host = 1; host <= 254; host++) {
                    final String ip = prefix + host;
                    pool.execute(() -> {
                        if (hit.get()) return;
                        java.net.Socket s = null;
                        try {
                            s = new java.net.Socket();
                            s.connect(new java.net.InetSocketAddress(ip, 47830), 220);
                            s.close();
                            s = null;
                            // Port 47830 is open! Verify it is BatteryGuard Desktop Hub via /api/ping
                            java.net.HttpURLConnection conn = (java.net.HttpURLConnection)
                                    new java.net.URL("http://" + ip + ":47830/api/ping").openConnection();
                            conn.setConnectTimeout(600);
                            conn.setReadTimeout(800);
                            if (conn.getResponseCode() == 200) {
                                java.io.BufferedReader br = new java.io.BufferedReader(
                                        new java.io.InputStreamReader(conn.getInputStream(), StandardCharsets.UTF_8));
                                StringBuilder sb = new StringBuilder();
                                String line;
                                while ((line = br.readLine()) != null) sb.append(line);
                                br.close();
                                JSONObject obj = new JSONObject(sb.toString());
                                if (obj.optBoolean("ok", false)) {
                                    String key = ip + ":47830";
                                    synchronized (found) {
                                        if (!seen.containsKey(key)) {
                                            seen.put(key, true);
                                            JSONObject item = new JSONObject();
                                            item.put("hub_id", obj.optString("hub_id", ""));
                                            item.put("name", obj.optString("hub_name", "BatteryGuard Desktop Hub"));
                                            item.put("ip", ip);
                                            item.put("port", 47830);
                                            item.put("url", "http://" + ip + ":47830");
                                            item.put("auto_link", obj.optBoolean("auto_link", false));
                                            found.put(item);
                                            hit.set(true);
                                        }
                                    }
                                }
                            }
                            conn.disconnect();
                        } catch (Exception ignored) {
                        } finally {
                            if (s != null) try { s.close(); } catch (Exception ignored) {}
                        }
                    });
                }
            }
            pool.shutdown();
            pool.awaitTermination(2600, java.util.concurrent.TimeUnit.MILLISECONDS);
        } catch (Exception ignored) {
        } finally {
            pool.shutdownNow();
        }
    }

    public static JSONObject autoLinkWithHub(Context ctx, String rawServerUrl, String alias, String owner) {
        JSONObject out = new JSONObject();
        try {
            String baseUrl = normalizeLocalUrl(rawServerUrl);
            if (baseUrl == null) {
                out.put("ok", false);
                out.put("error", "INVALID_LOCAL_IP");
                return out;
            }
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            if (alias != null && !alias.trim().isEmpty()) sp.edit().putString("device_alias", alias.trim()).apply();
            if (owner != null) sp.edit().putString("owner_name", owner.trim()).apply();

            JSONObject body = new JSONObject();
            body.put("device_id", getOrCreateDeviceId(ctx));
            body.put("alias", getDeviceAlias(ctx));
            body.put("owner", getOwnerName(ctx));
            body.put("brand", Build.MANUFACTURER);
            body.put("model", Build.MODEL);
            body.put("android_ver", Build.VERSION.RELEASE);
            body.put("app_ver", "1.3");

            JSONObject resp = postJson(baseUrl + "/api/auto-link", body, null, 7000);
            if (resp.optBoolean("ok", false)) {
                String token = resp.optString("token", "");
                String hubName = resp.optString("hub_name", "BatteryGuard Desktop");
                String hubId = resp.optString("hub_id", "");
                sp.edit()
                    .putString("sync_server_url", baseUrl)
                    .putString("sync_token", token)
                    .putString("sync_hub_name", hubName)
                    .putString("sync_hub_id", hubId)
                    .putBoolean("sync_enabled", true)
                    .putBoolean("auto_link_opt_out", false)
                    .apply();
                if (resp.has("policy")) applyRemotePolicy(ctx, resp.optJSONObject("policy"));
                JSONObject syncRes = syncNow(ctx, baseUrl, token, "AUTO_LINK");
                out.put("ok", true);
                out.put("hub_name", hubName);
                out.put("server_url", baseUrl);
                out.put("initial_sync", syncRes.optBoolean("ok", false));
                return out;
            } else {
                out.put("ok", false);
                out.put("error", resp.optString("error", "AUTO_LINK_DISABLED"));
                return out;
            }
        } catch (Exception e) {
            try { out.put("ok", false); out.put("error", String.valueOf(e.getMessage())); } catch (Exception ignored) {}
            return out;
        }
    }

    /**
     * Called in background on Wi-Fi when not yet paired: if a home Desktop Hub has Zero-Touch Auto-Link enabled,
     * automatically registers this phone and pushes its stats without any manual IP/PIN entry!
     */
    public static boolean tryAutoLinkOnWifi(Context ctx) {
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            if (sp.getBoolean("sync_enabled", false)) return false;
            if (sp.getBoolean("auto_link_opt_out", false)) return false;
            JSONArray hubs = discoverHubs(1200);
            for (int i = 0; i < hubs.length(); i++) {
                JSONObject h = hubs.optJSONObject(i);
                if (h != null && h.optBoolean("auto_link", false)) {
                    String url = h.optString("url", "");
                    if (!url.isEmpty()) {
                        JSONObject r = autoLinkWithHub(ctx, url, null, null);
                        if (r.optBoolean("ok", false)) return true;
                    }
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    public static JSONObject pairWithHub(Context ctx, String rawServerUrl, String pin, String alias, String owner) {
        JSONObject out = new JSONObject();
        try {
            String baseUrl = normalizeLocalUrl(rawServerUrl);
            if (baseUrl == null) {
                out.put("ok", false);
                out.put("error", "INVALID_LOCAL_IP");
                return out;
            }
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            if (alias != null && !alias.trim().isEmpty()) sp.edit().putString("device_alias", alias.trim()).apply();
            if (owner != null) sp.edit().putString("owner_name", owner.trim()).apply();

            JSONObject body = new JSONObject();
            body.put("pin", pin == null ? "" : pin.trim());
            body.put("device_id", getOrCreateDeviceId(ctx));
            body.put("alias", getDeviceAlias(ctx));
            body.put("owner", getOwnerName(ctx));
            body.put("brand", Build.MANUFACTURER);
            body.put("model", Build.MODEL);
            body.put("android_ver", Build.VERSION.RELEASE);
            body.put("app_ver", "1.3");

            JSONObject resp = postJson(baseUrl + "/api/pair", body, null, 7000);
            if (resp.optBoolean("ok", false)) {
                String token = resp.optString("token", "");
                String hubName = resp.optString("hub_name", "BatteryGuard Desktop");
                String hubId = resp.optString("hub_id", "");
                sp.edit()
                    .putString("sync_server_url", baseUrl)
                    .putString("sync_token", token)
                    .putString("sync_hub_name", hubName)
                    .putString("sync_hub_id", hubId)
                    .putBoolean("sync_enabled", true)
                    .putBoolean("auto_link_opt_out", false)
                    .apply();
                if (resp.has("policy")) {
                    applyRemotePolicy(ctx, resp.optJSONObject("policy"));
                }
                // Immediately push first full snapshot!
                JSONObject syncRes = syncNow(ctx, baseUrl, token, "PAIR");
                out.put("ok", true);
                out.put("hub_name", hubName);
                out.put("server_url", baseUrl);
                out.put("initial_sync", syncRes.optBoolean("ok", false));
                return out;
            } else {
                out.put("ok", false);
                out.put("error", resp.optString("error", "PAIR_FAILED"));
                return out;
            }
        } catch (Exception e) {
            try {
                out.put("ok", false);
                out.put("error", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {}
            return out;
        }
    }

    public static void unpair(Context ctx) {
        ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE).edit()
            .remove("sync_server_url")
            .remove("sync_token")
            .remove("sync_hub_name")
            .remove("sync_hub_id")
            .putBoolean("sync_enabled", false)
            .putBoolean("auto_link_opt_out", true)
            .apply();
    }

    public static JSONObject syncNow(Context ctx, String overrideUrl, String overrideToken, String transport) {
        JSONObject out = new JSONObject();
        try {
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            boolean isOverride = (overrideUrl != null && !overrideUrl.isEmpty());
            String rawUrl = isOverride ? overrideUrl : sp.getString("sync_server_url", "");
            String token = (overrideToken != null && !overrideToken.isEmpty()) ? overrideToken : sp.getString("sync_token", "");
            String baseUrl = normalizeLocalUrl(rawUrl);
            if (baseUrl == null) {
                out.put("ok", false);
                out.put("error", "NOT_PAIRED_OR_INVALID_LOCAL_IP");
                return out;
            }

            JSONObject payload = buildSyncPayload(ctx, transport);
            JSONObject resp = null;
            Exception firstErr = null;
            try {
                resp = postJson(baseUrl + "/api/sync", payload, token, 7000);
            } catch (Exception e) {
                firstErr = e;
            }

            // Auto-Reconnect if PC's DHCP LAN IP changed after router restart!
            if (resp == null && !isOverride && !baseUrl.startsWith("http://127.0.0.1:")) {
                String savedHubId = sp.getString("sync_hub_id", "");
                String savedHubName = sp.getString("sync_hub_name", "");
                JSONArray hubs = discoverHubs(1400);
                String newUrl = null;
                for (int i = 0; i < hubs.length(); i++) {
                    JSONObject h = hubs.optJSONObject(i);
                    if (h == null) continue;
                    String hid = h.optString("hub_id", "");
                    String hname = h.optString("name", "");
                    if ((!savedHubId.isEmpty() && savedHubId.equals(hid))
                            || (savedHubId.isEmpty() && !savedHubName.isEmpty() && savedHubName.equals(hname))
                            || (hubs.length() == 1)) {
                        newUrl = normalizeLocalUrl(h.optString("url", ""));
                        break;
                    }
                }
                if (newUrl != null && !newUrl.equals(baseUrl)) {
                    resp = postJson(newUrl + "/api/sync", payload, token, 7000);
                    if (resp.optBoolean("ok", false)) {
                        baseUrl = newUrl;
                        sp.edit().putString("sync_server_url", newUrl).apply();
                    }
                } else if (firstErr != null) {
                    throw firstErr;
                }
            }

            if (resp != null && resp.optBoolean("ok", false)) {
                long now = System.currentTimeMillis();
                SharedPreferences.Editor ed = sp.edit()
                    .putLong("last_sync_ts", now)
                    .putString("last_sync_status", "OK (" + transport + ")");
                if (resp.has("hub_name")) ed.putString("sync_hub_name", resp.optString("hub_name"));
                if (resp.has("hub_id") && !resp.optString("hub_id").isEmpty()) ed.putString("sync_hub_id", resp.optString("hub_id"));
                if (resp.has("token") && !resp.optString("token").isEmpty()) {
                    ed.putString("sync_token", resp.optString("token"));
                }
                // Auto-learn PC's Wi-Fi LAN URL even when first synced over USB!
                if (resp.has("lan_url") && sp.getString("sync_server_url", "").isEmpty()) {
                    String learned = normalizeLocalUrl(resp.optString("lan_url", ""));
                    if (learned != null && !learned.startsWith("http://127.0.0.1:")) {
                        ed.putString("sync_server_url", learned);
                        ed.putBoolean("sync_enabled", true);
                    }
                }
                ed.apply();

                if (resp.has("policy")) {
                    applyRemotePolicy(ctx, resp.optJSONObject("policy"));
                }
                if (resp.has("remote_alert")) {
                    JSONObject alert = resp.optJSONObject("remote_alert");
                    if (alert != null && !alert.optString("message", "").isEmpty()) {
                        fireRemoteAlertNotification(ctx,
                                alert.optString("title", "تنبيه من BatteryGuard Desktop"),
                                alert.optString("message", ""),
                                alert.optString("id", ""));
                    }
                }
                if (resp.has("latest_apk")) {
                    JSONObject latestApk = resp.optJSONObject("latest_apk");
                    boolean pushNotify = resp.optBoolean("pending_update_notify", false);
                    if (latestApk != null) {
                        if (pushNotify) {
                            latestApk.put("force", true);
                            latestApk.put("lan_url", baseUrl);
                        }
                        new Thread(() -> OtaUpdater.handleAdvertisedUpdate(ctx, latestApk, pushNotify)).start();
                    }
                }
                BatteryWidgetProvider.updateAllWidgets(ctx);
                out.put("ok", true);
                out.put("synced_at", now);
                out.put("server_url", baseUrl);
                return out;
            } else {
                String errTxt = resp != null ? resp.optString("error", "FAILED") : "OFFLINE";
                sp.edit().putString("last_sync_status", "ERR: " + errTxt).apply();
                out.put("ok", false);
                out.put("error", errTxt);
                return out;
            }
        } catch (Exception e) {
            ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE).edit()
                .putString("last_sync_status", "OFFLINE").apply();
            try {
                out.put("ok", false);
                out.put("error", String.valueOf(e.getMessage()));
            } catch (Exception ignored) {}
            return out;
        }
    }

    public static JSONObject buildSyncPayload(Context ctx, String transport) throws Exception {
        SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        long todayStart = QuotaHelper.getStartOfTodayMs();
        long cycleStart = QuotaHelper.getStartOfBillingCycleMs(ctx);

        JSONObject root = new JSONObject();
        root.put("device_id", getOrCreateDeviceId(ctx));
        root.put("alias", getDeviceAlias(ctx));
        root.put("owner", getOwnerName(ctx));
        root.put("brand", Build.MANUFACTURER);
        root.put("model", Build.MODEL);
        root.put("android_ver", Build.VERSION.RELEASE);
        root.put("app_ver", OtaUpdater.getCurrentVersionName(ctx));
        root.put("app_code", OtaUpdater.getCurrentVersionCode(ctx));
        root.put("transport", transport == null ? "WIFI" : transport);
        root.put("ts", now);
        root.put("usage_granted", QuotaHelper.hasUsagePermission(ctx));

        // 1. Live Battery & Health
        Intent bi = ctx.getApplicationContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        int rawLvl = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) : 0;
        int scale = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
        int lvl = (scale > 0) ? (int) Math.round(rawLvl * 100.0 / scale) : rawLvl;
        int status = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_STATUS, -1) : -1;
        boolean charging = (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
        int voltMv = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) : 0;
        int tempC10 = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) : 0;
        int currMa = BatteryMonitorService.readCurrentMa(ctx, charging);
        double watts = (voltMv / 1000.0) * (Math.abs(currMa) / 1000.0);

        int designMah = sp.getInt("design_mah", 5000);
        double estCap = 0;
        try {
            BatteryDbHelper db = new BatteryDbHelper(ctx);
            SQLiteDatabase rdb = db.getReadableDatabase();
            Cursor c = rdb.rawQuery("SELECT AVG(est_full_mah) FROM (SELECT est_full_mah FROM charge_sessions ORDER BY end_ts DESC LIMIT 10)", null);
            if (c.moveToFirst() && !c.isNull(0)) estCap = c.getDouble(0);
            c.close();
        } catch (Exception ignored) {}
        double healthPct = (estCap > 0 && designMah > 0) ? Math.min(100.0, estCap * 100.0 / designMah) : 0;

        long elBoot = SystemClock.elapsedRealtime();
        long upBoot = SystemClock.uptimeMillis();
        long bootDeepPct = (elBoot > 60_000L) ? Math.round(Math.max(0, elBoot - upBoot) * 100.0 / elBoot) : 0;

        JSONObject batt = new JSONObject();
        batt.put("level", lvl);
        batt.put("charging", charging);
        batt.put("temp_c", Math.round(tempC10) / 10.0);
        batt.put("watts", Math.round(watts * 100.0) / 100.0);
        batt.put("voltage_mv", voltMv);
        batt.put("current_ma", currMa);
        batt.put("design_mah", designMah);
        batt.put("est_cap_mah", Math.round(estCap));
        batt.put("health_pct", Math.round(healthPct * 10.0) / 10.0);
        batt.put("deep_sleep_pct", bootDeepPct);
        batt.put("net_type", BatteryMonitorService.readNetType(ctx));
        root.put("battery", batt);

        // 2. Network Totals (Today & Current Billing Month) + VPN/Config vs Direct Split
        long[] td = QuotaHelper.queryDetailedNetworkBytes(ctx, todayStart, now);
        long[] cy = QuotaHelper.queryDetailedNetworkBytes(ctx, cycleStart, now);
        JSONObject vpnToday = QuotaHelper.queryVpnSplitStats(ctx, todayStart, now);
        JSONObject vpnMonth = QuotaHelper.queryVpnSplitStats(ctx, cycleStart, now);

        JSONObject net = new JSONObject();
        net.put("vpn_active", BatteryMonitorService.isVpnActive(ctx));
        JSONObject todayObj = new JSONObject();
        todayObj.put("wifi_rx", td[0]);
        todayObj.put("wifi_tx", td[1]);
        todayObj.put("wifi_total", td[0] + td[1]);
        todayObj.put("mob_rx", td[2]);
        todayObj.put("mob_tx", td[3]);
        todayObj.put("mob_total", td[2] + td[3]);
        todayObj.put("grand_total", td[0] + td[1] + td[2] + td[3]);
        todayObj.put("vpn_wifi", vpnToday.optLong("vpn_wifi", 0));
        todayObj.put("direct_wifi", vpnToday.optLong("direct_wifi", 0));
        todayObj.put("vpn_mob", vpnToday.optLong("vpn_mob", 0));
        todayObj.put("direct_mob", vpnToday.optLong("direct_mob", 0));
        todayObj.put("vpn_total", vpnToday.optLong("vpn_total", 0));
        todayObj.put("direct_total", vpnToday.optLong("direct_total", 0));
        todayObj.put("untracked_total", vpnToday.optLong("untracked_total", 0));
        todayObj.put("vpn_sec", vpnToday.optLong("vpn_sec", 0));
        todayObj.put("direct_sec", vpnToday.optLong("direct_sec", 0));
        todayObj.put("vpn_overhead_bytes", vpnToday.optLong("vpn_overhead_bytes", 0));
        net.put("today", todayObj);

        JSONObject monthObj = new JSONObject();
        monthObj.put("cycle_start_ms", cycleStart);
        monthObj.put("wifi_rx", cy[0]);
        monthObj.put("wifi_tx", cy[1]);
        monthObj.put("wifi_total", cy[0] + cy[1]);
        monthObj.put("mob_rx", cy[2]);
        monthObj.put("mob_tx", cy[3]);
        monthObj.put("mob_total", cy[2] + cy[3]);
        monthObj.put("grand_total", cy[0] + cy[1] + cy[2] + cy[3]);
        monthObj.put("vpn_wifi", vpnMonth.optLong("vpn_wifi", 0));
        monthObj.put("direct_wifi", vpnMonth.optLong("direct_wifi", 0));
        monthObj.put("vpn_mob", vpnMonth.optLong("vpn_mob", 0));
        monthObj.put("direct_mob", vpnMonth.optLong("direct_mob", 0));
        monthObj.put("vpn_total", vpnMonth.optLong("vpn_total", 0));
        monthObj.put("direct_total", vpnMonth.optLong("direct_total", 0));
        monthObj.put("untracked_total", vpnMonth.optLong("untracked_total", 0));
        monthObj.put("vpn_sec", vpnMonth.optLong("vpn_sec", 0));
        monthObj.put("direct_sec", vpnMonth.optLong("direct_sec", 0));
        monthObj.put("vpn_overhead_bytes", vpnMonth.optLong("vpn_overhead_bytes", 0));
        monthObj.put("vpn_apps", vpnMonth.optJSONArray("vpn_apps"));
        net.put("month", monthObj);

        // 3. Last 14 Days Daily Breakdown + Per-Day App Snapshots (enables Today / Yesterday / 7D / Month / Custom Date Range on Desktop!)
        JSONArray daily7 = new JSONArray();
        JSONObject appsByDay = new JSONObject();
        SimpleDateFormat df = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        Calendar cal = Calendar.getInstance();
        cal.set(Calendar.HOUR_OF_DAY, 0);
        cal.set(Calendar.MINUTE, 0);
        cal.set(Calendar.SECOND, 0);
        cal.set(Calendar.MILLISECOND, 0);

        // Build package map ONCE for fast multi-day queries
        Map<Integer, String> uidPkg = new HashMap<>();
        Map<String, String> labels = new HashMap<>();
        buildPkgMaps(ctx, uidPkg, labels);

        for (int i = 13; i >= 0; i--) {
            Calendar dCal = (Calendar) cal.clone();
            dCal.add(Calendar.DAY_OF_YEAR, -i);
            long ds = dCal.getTimeInMillis();
            long de = (i == 0) ? now : (ds + 86400_000L);
            String dateStr = df.format(new Date(ds));
            if (i <= 6) {
                long[] dtot = QuotaHelper.queryTotalNetworkBytes(ctx, ds, de);
                JSONObject dObj = new JSONObject();
                dObj.put("date", dateStr);
                dObj.put("wifi", dtot[0]);
                dObj.put("mobile", dtot[1]);
                daily7.put(dObj);
            }
            appsByDay.put(dateStr, queryTopAppsNetCached(ctx, ds, de, 25, uidPkg, labels));
        }
        net.put("daily_7d", daily7);

        // 4. Per-App Consumption (Today, Yesterday, 7D, Month + 14-day per-day map)
        long yestStart = todayStart - 86400_000L;
        long d7Start = todayStart - 6L * 86400_000L;
        net.put("apps_today", queryTopAppsNetCached(ctx, todayStart, now, 30, uidPkg, labels));
        net.put("apps_yesterday", queryTopAppsNetCached(ctx, yestStart, todayStart - 1, 30, uidPkg, labels));
        net.put("apps_7d", queryTopAppsNetCached(ctx, d7Start, now, 35, uidPkg, labels));
        net.put("apps_month", queryTopAppsNetCached(ctx, cycleStart, now, 40, uidPkg, labels));
        net.put("apps_by_day", appsByDay);
        root.put("network", net);

        // 5. Current Device Quota Settings
        JSONObject q = new JSONObject();
        q.put("daily_wifi_enabled", sp.getBoolean("daily_wifi_enabled", false));
        q.put("daily_wifi_mb", sp.getInt("daily_wifi_mb", 5120));
        q.put("monthly_wifi_enabled", sp.getBoolean("monthly_wifi_enabled", true));
        q.put("monthly_wifi_gb", sp.getInt("monthly_wifi_gb", 250));
        q.put("daily_mob_enabled", sp.getBoolean("daily_mob_enabled", true));
        q.put("daily_mob_mb", sp.getInt("daily_mob_mb", 1024));
        q.put("monthly_mob_enabled", sp.getBoolean("monthly_mob_enabled", false));
        q.put("monthly_mob_gb", sp.getInt("monthly_mob_gb", 20));
        q.put("quota_warn_pct", sp.getInt("quota_warn_pct", 80));
        q.put("billing_day", sp.getInt("billing_day", 1));
        q.put("alert_data_quota", sp.getBoolean("alert_data_quota", true));
        root.put("quotas", q);

        return root;
    }

    private static void buildPkgMaps(Context ctx, Map<Integer, String> uidPkg, Map<String, String> labels) {
        try {
            PackageManager pm = ctx.getPackageManager();
            for (ApplicationInfo ai : pm.getInstalledApplications(PackageManager.GET_META_DATA)) {
                boolean isSys = (ai.flags & ApplicationInfo.FLAG_SYSTEM) != 0
                        && (ai.flags & ApplicationInfo.FLAG_UPDATED_SYSTEM_APP) == 0;
                CharSequence lbl = pm.getApplicationLabel(ai);
                labels.put(ai.packageName, lbl != null ? lbl.toString() : ai.packageName);
                if (!uidPkg.containsKey(ai.uid) || !isSys) {
                    uidPkg.put(ai.uid, ai.packageName);
                }
            }
        } catch (Exception ignored) {}
    }

    private static JSONArray queryTopAppsNetCached(Context ctx, long startMs, long endMs, int maxApps,
                                                   Map<Integer, String> uidPkg, Map<String, String> labels) {
        JSONArray arr = new JSONArray();
        if (!QuotaHelper.hasUsagePermission(ctx)) return arr;
        try {
            PackageManager pm = ctx.getPackageManager();
            NetworkStatsManager nsm = (NetworkStatsManager) ctx.getSystemService(Context.NETWORK_STATS_SERVICE);
            // [wRx, wTx, mRx, mTx, bg, fg]
            Map<Integer, long[]> stats = new HashMap<>();
            for (int type : new int[]{ConnectivityManager.TYPE_WIFI, ConnectivityManager.TYPE_MOBILE}) {
                try {
                    NetworkStats ns = nsm.querySummary(type, type == ConnectivityManager.TYPE_WIFI ? "" : null, startMs, endMs);
                    NetworkStats.Bucket b = new NetworkStats.Bucket();
                    while (ns.hasNextBucket()) {
                        ns.getNextBucket(b);
                        int uid = b.getUid();
                        long rx = b.getRxBytes(), tx = b.getTxBytes();
                        long[] a = stats.get(uid);
                        if (a == null) { a = new long[6]; stats.put(uid, a); }
                        if (type == ConnectivityManager.TYPE_WIFI) { a[0] += rx; a[1] += tx; }
                        else { a[2] += rx; a[3] += tx; }
                        if (b.getState() == NetworkStats.Bucket.STATE_DEFAULT) a[4] += (rx + tx);
                        else a[5] += (rx + tx);
                    }
                    ns.close();
                } catch (Exception ignored) {}
            }

            List<JSONObject> list = new ArrayList<>();
            for (Map.Entry<Integer, long[]> e : stats.entrySet()) {
                int uid = e.getKey();
                long[] a = e.getValue();
                long wTot = a[0] + a[1];
                long mTot = a[2] + a[3];
                long tot = wTot + mTot;
                if (tot < 64 * 1024) continue; // ignore < 64 KB noise

                String pkg, name;
                if (uid == NetworkStats.Bucket.UID_REMOVED) {
                    pkg = "uid_removed"; name = "Removed Apps";
                } else if (uid == NetworkStats.Bucket.UID_TETHERING) {
                    pkg = "uid_tethering"; name = "Hotspot / Tethering";
                } else if (uid == 0 || uid == 1000) {
                    pkg = "uid_system"; name = "Android System";
                } else {
                    pkg = uidPkg.get(uid);
                    if (pkg == null) {
                        String[] ps = pm.getPackagesForUid(uid);
                        pkg = (ps != null && ps.length > 0) ? ps[0] : ("uid_" + uid);
                    }
                    name = labels.containsKey(pkg) ? labels.get(pkg) : pkg;
                }
                JSONObject o = new JSONObject();
                o.put("pkg", pkg);
                o.put("name", name);
                o.put("wifi", wTot);
                o.put("mobile", mTot);
                o.put("rx", a[0] + a[2]);
                o.put("tx", a[1] + a[3]);
                o.put("bg", a[4]);
                o.put("fg", a[5]);
                o.put("total", tot);
                list.add(o);
            }
            Collections.sort(list, (x, y) -> Long.compare(y.optLong("total"), x.optLong("total")));
            int lim = Math.min(list.size(), maxApps);
            for (int i = 0; i < lim; i++) arr.put(list.get(i));
        } catch (Exception ignored) {}
        return arr;
    }

    public static void applyRemotePolicy(Context ctx, JSONObject p) {
        if (p == null) return;
        SharedPreferences.Editor ed = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE).edit();
        if (p.has("alias") && !p.optString("alias", "").trim().isEmpty()) {
            ed.putString("device_alias", p.optString("alias").trim());
        }
        if (p.has("owner")) {
            ed.putString("owner_name", p.optString("owner", "").trim());
        }
        if (p.has("daily_wifi_enabled")) ed.putBoolean("daily_wifi_enabled", p.optBoolean("daily_wifi_enabled"));
        if (p.has("daily_wifi_mb")) ed.putInt("daily_wifi_mb", Math.max(50, Math.min(500000, p.optInt("daily_wifi_mb", 5120))));
        if (p.has("monthly_wifi_enabled")) ed.putBoolean("monthly_wifi_enabled", p.optBoolean("monthly_wifi_enabled"));
        if (p.has("monthly_wifi_gb")) ed.putInt("monthly_wifi_gb", Math.max(1, Math.min(10000, p.optInt("monthly_wifi_gb", 250))));
        if (p.has("daily_mob_enabled")) ed.putBoolean("daily_mob_enabled", p.optBoolean("daily_mob_enabled"));
        if (p.has("daily_mob_mb")) ed.putInt("daily_mob_mb", Math.max(50, Math.min(500000, p.optInt("daily_mob_mb", 1024))));
        if (p.has("monthly_mob_enabled")) ed.putBoolean("monthly_mob_enabled", p.optBoolean("monthly_mob_enabled"));
        if (p.has("monthly_mob_gb")) ed.putInt("monthly_mob_gb", Math.max(1, Math.min(5000, p.optInt("monthly_mob_gb", 20))));
        if (p.has("quota_warn_pct")) ed.putInt("quota_warn_pct", Math.max(50, Math.min(99, p.optInt("quota_warn_pct", 80))));
        if (p.has("billing_day")) ed.putInt("billing_day", Math.max(1, Math.min(28, p.optInt("billing_day", 1))));
        if (p.has("alert_data_quota")) ed.putBoolean("alert_data_quota", p.optBoolean("alert_data_quota"));
        ed.apply();
    }

    public static void fireRemoteAlertNotification(Context ctx, String title, String msg, String alertId) {
        try {
            if (msg == null || msg.trim().isEmpty()) return;
            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            if (alertId != null && !alertId.isEmpty()) {
                if (alertId.equals(sp.getString("last_remote_alert_id", ""))) return; // dedupe
                sp.edit().putString("last_remote_alert_id", alertId).apply();
            }

            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm == null) return;
            final String chId = "bg_alerts_urgent";
            if (Build.VERSION.SDK_INT >= 26) {
                android.app.NotificationChannel ch = nm.getNotificationChannel(chId);
                if (ch == null) {
                    ch = new android.app.NotificationChannel(chId, "Instant Desktop Alerts / تنبيهات فورية", NotificationManager.IMPORTANCE_HIGH);
                    ch.enableVibration(true);
                    ch.setVibrationPattern(new long[]{0, 280, 140, 280});
                    ch.enableLights(true);
                    ch.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
                    nm.createNotificationChannel(ch);
                }
            }
            int notifId = 290 + (int) (Math.abs(System.currentTimeMillis()) % 500);
            Intent i = new Intent(ctx, MainActivity.class);
            i.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent pi = PendingIntent.getActivity(ctx, notifId, i, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
            Notification.Builder b = (Build.VERSION.SDK_INT >= 26)
                    ? new Notification.Builder(ctx, chId)
                    : new Notification.Builder(ctx).setPriority(Notification.PRIORITY_HIGH).setDefaults(Notification.DEFAULT_ALL);
            nm.notify(notifId, b.setContentTitle(title == null || title.isEmpty() ? "تحذير من BatteryGuard Desktop" : title)
                    .setContentText(msg)
                    .setStyle(new Notification.BigTextStyle().bigText(msg))
                    .setSmallIcon(android.R.drawable.ic_dialog_alert)
                    .setCategory(Notification.CATEGORY_ALARM)
                    .setVisibility(Notification.VISIBILITY_PUBLIC)
                    .setAutoCancel(true)
                    .setContentIntent(pi)
                    .build());
        } catch (Exception ignored) {}
    }

    private static JSONObject postJson(String urlStr, JSONObject body, String token, int timeoutMs) throws Exception {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            if (!isAllowedLocalHost(url.getHost())) {
                throw new SecurityException("Blocked non-local host: " + url.getHost());
            }
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("POST");
            conn.setConnectTimeout(timeoutMs);
            conn.setReadTimeout(timeoutMs);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            if (token != null && !token.isEmpty()) {
                conn.setRequestProperty("X-BG-Token", token);
            }
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            try (OutputStream os = conn.getOutputStream()) {
                os.write(bytes);
            }
            int code = conn.getResponseCode();
            InputStream is = (code >= 200 && code < 400) ? conn.getInputStream() : conn.getErrorStream();
            StringBuilder sb = new StringBuilder();
            if (is != null) {
                try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                    String line;
                    while ((line = br.readLine()) != null) sb.append(line);
                }
            }
            String respStr = sb.toString().trim();
            if (respStr.startsWith("{")) return new JSONObject(respStr);
            JSONObject fallback = new JSONObject();
            fallback.put("ok", code >= 200 && code < 300);
            fallback.put("status", code);
            fallback.put("error", "HTTP_" + code);
            return fallback;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
