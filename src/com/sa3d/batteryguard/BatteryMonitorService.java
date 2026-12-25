package com.sa3d.batteryguard;

import android.app.AppOpsManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.NetworkStats;
import android.app.usage.NetworkStatsManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.net.TrafficStats;
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;

import java.text.SimpleDateFormat;
import java.util.Calendar;
import java.util.Date;
import java.util.Locale;

public class BatteryMonitorService extends Service {
    private static final String CH_MONITOR = "bg_monitor";
    private static final String CH_ALERTS  = "bg_alerts";
    public static volatile boolean isRunning = false;

    private BatteryDbHelper db;
    private Handler handler;
    private int lastLoggedLevel = -1;
    private int lastLoggedCharging = -1;
    private long lastLogTs = 0;

    // Charge session tracking (persisted in SharedPreferences to survive service restarts)
    private boolean inChargeSession = false;
    private long csStartTs = 0;
    private int csStartLvl = 0;
    private long csStartUah = 0;
    private double csPeakWatts = 0;
    private double csTempSum = 0;
    private int csTempCnt = 0;
    private boolean chargeAlarmFired = false;
    private boolean lowBattAlarmFired = false;
    private long lastTempAlertTs = 0;
    private long lastQuotaCheckTs = 0;
    private long lastAutoSyncAttemptTs = 0;

    // Real-time VPN vs Direct traffic ledger state
    private volatile boolean currentVpnState = false;
    private long lastTrafficSampleTs = 0;
    private long prevTotalBytes = -1;
    private long prevMobBytes = -1;
    private ConnectivityManager.NetworkCallback vpnCallback = null;
    private ConnectivityManager.NetworkCallback wifiCallback = null;
    private volatile boolean pushListenerActive = false;
    private java.net.DatagramSocket pushSocket = null;

    private void startInstantPushListener() {
        if (pushListenerActive) return;
        pushListenerActive = true;
        Thread t = new Thread(() -> {
            try {
                pushSocket = new java.net.DatagramSocket(LanSyncManager.PUSH_PORT);
                pushSocket.setBroadcast(true);
                byte[] buf = new byte[4096];
                while (pushListenerActive && !pushSocket.isClosed()) {
                    try {
                        java.net.DatagramPacket pkt = new java.net.DatagramPacket(buf, buf.length);
                        pushSocket.receive(pkt);
                        String raw = new String(pkt.getData(), 0, pkt.getLength(), "UTF-8").trim();
                        if (!raw.startsWith("{")) continue;
                        org.json.JSONObject obj = new org.json.JSONObject(raw);
                        SharedPreferences sp = getSharedPreferences("bg_prefs", MODE_PRIVATE);
                        String myToken = sp.getString("sync_token", "");
                        String myDevId = LanSyncManager.getOrCreateDeviceId(BatteryMonitorService.this);
                        String tok = obj.optString("token", "");
                        String devId = obj.optString("device_id", "");
                        if (myToken.isEmpty() || !myToken.equals(tok)) continue;
                        if (!devId.isEmpty() && !myDevId.equals(devId)) continue;

                        String type = obj.optString("type", "");
                        if ("REMOTE_ALERT".equals(type)) {
                            LanSyncManager.fireRemoteAlertNotification(
                                BatteryMonitorService.this,
                                obj.optString("title", "تحذير من BatteryGuard Desktop"),
                                obj.optString("message", ""),
                                obj.optString("id", ""));
                        } else if ("SYNC_NOW".equals(type)) {
                            String lanUrl = obj.optString("lan_url", "");
                            if (!lanUrl.isEmpty() && LanSyncManager.isAllowedLocalHost(lanUrl)) {
                                sp.edit().putString("sync_server_url", lanUrl).apply();
                            }
                            triggerBackgroundLanSync(true);
                        } else if ("APP_UPDATE".equals(type)) {
                            final org.json.JSONObject updObj = obj;
                            new Thread(() -> {
                                try {
                                    updObj.put("available", true);
                                    OtaUpdater.handleAdvertisedUpdate(BatteryMonitorService.this, updObj, true);
                                } catch (Exception ignored) {}
                            }).start();
                        }
                    } catch (Exception ignored) {
                        if (!pushListenerActive) break;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                pushListenerActive = false;
                if (pushSocket != null) { try { pushSocket.close(); } catch (Exception ignored) {} }
            }
        }, "bg-push-listener");
        t.setDaemon(true);
        t.start();
    }

    private final Runnable vpnTrafficTick = new Runnable() {
        @Override
        public void run() {
            try {
                flushVpnTrafficDelta(currentVpnState);
                currentVpnState = isVpnActive(BatteryMonitorService.this);
            } catch (Exception ignored) {}
            handler.postDelayed(this, 60_000L);
        }
    };

    private synchronized void flushVpnTrafficDelta(boolean wasVpnActive) {
        try {
            long now = System.currentTimeMillis();
            long totRx = TrafficStats.getTotalRxBytes();
            long totTx = TrafficStats.getTotalTxBytes();
            long mobRx = TrafficStats.getMobileRxBytes();
            long mobTx = TrafficStats.getMobileTxBytes();
            if (totRx == TrafficStats.UNSUPPORTED || totTx == TrafficStats.UNSUPPORTED) return;
            long curTot = Math.max(0L, totRx) + Math.max(0L, totTx);
            long curMob = (mobRx != TrafficStats.UNSUPPORTED && mobTx != TrafficStats.UNSUPPORTED)
                    ? (Math.max(0L, mobRx) + Math.max(0L, mobTx)) : 0L;

            if (prevTotalBytes >= 0 && lastTrafficSampleTs > 0 && now > lastTrafficSampleTs) {
                long dSec = Math.min(3600L, Math.max(1L, (now - lastTrafficSampleTs) / 1000L));
                long dTot = (curTot >= prevTotalBytes) ? (curTot - prevTotalBytes) : 0L;
                long dMob = (curMob >= prevMobBytes) ? (curMob - prevMobBytes) : 0L;
                // Guard against counter glitches (> 4 GB in 60s)
                if (dTot > 4L * 1073741824L) dTot = 0L;
                if (dMob > dTot) dMob = dTot;
                long dWifi = Math.max(0L, dTot - dMob);

                // If active network is clearly MOBILE and dMob==0 due to OEM TrafficStats quirk, attribute to mobile
                String nt = readNetType(this);
                if ("MOBILE".equals(nt) && dMob == 0 && dWifi > 0) {
                    dMob = dWifi;
                    dWifi = 0L;
                }

                String dayKey = new SimpleDateFormat("yyyy-MM-dd", Locale.US).format(new Date(now));
                db.addNetVpnDelta(dayKey, wasVpnActive, dWifi, dMob, dSec);
            }
            prevTotalBytes = curTot;
            prevMobBytes = curMob;
            lastTrafficSampleTs = now;
        } catch (Exception ignored) {}
    }

    private void registerVpnCallback() {
        try {
            ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return;
            currentVpnState = isVpnActive(this);
            flushVpnTrafficDelta(currentVpnState);
            NetworkRequest req = new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_VPN)
                    .removeCapability(NetworkCapabilities.NET_CAPABILITY_NOT_VPN)
                    .build();
            vpnCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    flushVpnTrafficDelta(false);
                    currentVpnState = true;
                }

                @Override
                public void onLost(Network network) {
                    flushVpnTrafficDelta(true);
                    currentVpnState = isVpnActive(BatteryMonitorService.this);
                }
            };
            cm.registerNetworkCallback(req, vpnCallback);

            // Instant auto-sync whenever the phone connects to Wi-Fi!
            NetworkRequest wifiReq = new NetworkRequest.Builder()
                    .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                    .build();
            wifiCallback = new ConnectivityManager.NetworkCallback() {
                @Override
                public void onAvailable(Network network) {
                    handler.postDelayed(() -> triggerBackgroundLanSync(true), 2500);
                }
            };
            cm.registerNetworkCallback(wifiReq, wifiCallback);
        } catch (Exception ignored) {}
    }

    private final BroadcastReceiver receiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context ctx, Intent intent) {
            String act = intent.getAction();
            if (Intent.ACTION_BATTERY_CHANGED.equals(act)) {
                handleBatteryUpdate(intent, false);
            } else if (Intent.ACTION_SCREEN_ON.equals(act) || Intent.ACTION_SCREEN_OFF.equals(act)
                    || Intent.ACTION_POWER_CONNECTED.equals(act) || Intent.ACTION_POWER_DISCONNECTED.equals(act)) {
                Intent sticky = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (sticky != null) handleBatteryUpdate(sticky, true);
                if (Intent.ACTION_SCREEN_ON.equals(act)) {
                    triggerBackgroundLanSync(false);
                }
            }
        }
    };

    private final Runnable periodicTick = new Runnable() {
        @Override
        public void run() {
            try {
                Intent sticky = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (sticky != null) handleBatteryUpdate(sticky, true);
                checkAllDataQuotas(System.currentTimeMillis());
                BatteryWidgetProvider.updateAllWidgets(BatteryMonitorService.this);
            } catch (Exception ignored) {}
            handler.postDelayed(this, 10 * 60 * 1000L);
        }
    };

    private final Runnable lanSyncTick = new Runnable() {
        @Override
        public void run() {
            try {
                triggerBackgroundLanSync(true);
            } catch (Exception ignored) {}
            handler.postDelayed(this, 3 * 60 * 1000L);
        }
    };

    private void triggerBackgroundLanSync(boolean force) {
        long now = System.currentTimeMillis();
        if (!force && (now - lastAutoSyncAttemptTs) < 120_000L) return;
        if (!"WIFI".equals(readNetType(this))) return;
        lastAutoSyncAttemptTs = now;
        final SharedPreferences sp = getSharedPreferences("bg_prefs", MODE_PRIVATE);
        final boolean paired = sp.getBoolean("sync_enabled", false) && !sp.getString("sync_server_url", "").isEmpty();
        new Thread(() -> {
            try {
                if (paired) {
                    LanSyncManager.syncNow(BatteryMonitorService.this, null, null, "AUTO_WIFI");
                } else {
                    LanSyncManager.tryAutoLinkOnWifi(BatteryMonitorService.this);
                }
            } catch (Exception ignored) {}
        }).start();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        isRunning = true;
        db = new BatteryDbHelper(this);
        handler = new Handler(Looper.getMainLooper());
        restoreChargeSession();
        createChannels();
        startForeground(101, buildMonitorNotif("BatteryGuard", "مراقب البطارية نشط في الخلفية..."));

        IntentFilter f = new IntentFilter();
        f.addAction(Intent.ACTION_BATTERY_CHANGED);
        f.addAction(Intent.ACTION_SCREEN_ON);
        f.addAction(Intent.ACTION_SCREEN_OFF);
        f.addAction(Intent.ACTION_POWER_CONNECTED);
        f.addAction(Intent.ACTION_POWER_DISCONNECTED);
        registerReceiver(receiver, f);

        Intent sticky = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
        if (sticky != null) handleBatteryUpdate(sticky, true);
        registerVpnCallback();
        startInstantPushListener();
        handler.postDelayed(periodicTick, 10 * 60 * 1000L);
        handler.postDelayed(lanSyncTick, 4_000L);
        handler.postDelayed(vpnTrafficTick, 60_000L);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        isRunning = true;
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        pushListenerActive = false;
        if (pushSocket != null) { try { pushSocket.close(); } catch (Exception ignored) {} }
        try { flushVpnTrafficDelta(currentVpnState); } catch (Exception ignored) {}
        if (vpnCallback != null) {
            try {
                ConnectivityManager cm = (ConnectivityManager) getSystemService(CONNECTIVITY_SERVICE);
                if (cm != null) cm.unregisterNetworkCallback(vpnCallback);
            } catch (Exception ignored) {}
        }
        try { unregisterReceiver(receiver); } catch (Exception ignored) {}
        if (handler != null) {
            handler.removeCallbacks(periodicTick);
            handler.removeCallbacks(lanSyncTick);
            handler.removeCallbacks(vpnTrafficTick);
        }
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }

    private void restoreChargeSession() {
        SharedPreferences sp = getSharedPreferences("bg_session", MODE_PRIVATE);
        inChargeSession = sp.getBoolean("active", false);
        if (inChargeSession) {
            csStartTs = sp.getLong("start_ts", 0);
            csStartLvl = sp.getInt("start_lvl", 0);
            csStartUah = sp.getLong("start_uah", 0);
            csPeakWatts = sp.getFloat("peak_w", 0f);
            csTempSum = sp.getFloat("temp_sum", 0f);
            csTempCnt = sp.getInt("temp_cnt", 0);
            chargeAlarmFired = sp.getBoolean("alarm_fired", false);
            if (System.currentTimeMillis() - csStartTs > 18 * 3600_000L) {
                inChargeSession = false;
                clearChargeSessionPrefs();
            }
        }
    }

    private void persistChargeSession() {
        getSharedPreferences("bg_session", MODE_PRIVATE).edit()
            .putBoolean("active", inChargeSession)
            .putLong("start_ts", csStartTs)
            .putInt("start_lvl", csStartLvl)
            .putLong("start_uah", csStartUah)
            .putFloat("peak_w", (float) csPeakWatts)
            .putFloat("temp_sum", (float) csTempSum)
            .putInt("temp_cnt", csTempCnt)
            .putBoolean("alarm_fired", chargeAlarmFired)
            .apply();
    }

    private void clearChargeSessionPrefs() {
        getSharedPreferences("bg_session", MODE_PRIVATE).edit().clear().apply();
    }

    public static int readCurrentMa(Context ctx, boolean isCharging) {
        try {
            BatteryManager bm = (BatteryManager) ctx.getSystemService(BATTERY_SERVICE);
            int raw = bm.getIntProperty(BatteryManager.BATTERY_PROPERTY_CURRENT_NOW);
            if (raw == Integer.MIN_VALUE || raw == 0) return 0;
            int ma = (Math.abs(raw) > 10000) ? (raw / 1000) : raw;
            return isCharging ? Math.abs(ma) : -Math.abs(ma);
        } catch (Exception e) {
            return 0;
        }
    }

    public static long readChargeUah(Context ctx) {
        try {
            BatteryManager bm = (BatteryManager) ctx.getSystemService(BATTERY_SERVICE);
            long v = bm.getLongProperty(BatteryManager.BATTERY_PROPERTY_CHARGE_COUNTER);
            return (v == Long.MIN_VALUE || v <= 0) ? 0 : v;
        } catch (Exception e) { return 0; }
    }

    public static String readNetType(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return "NONE";
            Network active = cm.getActiveNetwork();
            if (active != null) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(active);
                if (nc != null) {
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "WIFI";
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "MOBILE";
                }
            }
            // Fallback when VPN (Karing / V2Ray) is active: inspect underlying networks!
            Network[] all = cm.getAllNetworks();
            boolean hasMob = false;
            if (all != null) {
                for (Network n : all) {
                    NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                    if (nc == null) continue;
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)
                            && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                        return "WIFI";
                    }
                    if (nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)
                            && nc.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)) {
                        hasMob = true;
                    }
                }
            }
            if (hasMob) return "MOBILE";
            return active != null ? "OTHER" : "NONE";
        } catch (Exception e) { return "NONE"; }
    }

    public static boolean isVpnActive(Context ctx) {
        try {
            ConnectivityManager cm = (ConnectivityManager) ctx.getSystemService(CONNECTIVITY_SERVICE);
            if (cm == null) return false;
            Network active = cm.getActiveNetwork();
            if (active != null) {
                NetworkCapabilities nc = cm.getNetworkCapabilities(active);
                if (nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
            }
            Network[] all = cm.getAllNetworks();
            if (all != null) {
                for (Network n : all) {
                    NetworkCapabilities nc = cm.getNetworkCapabilities(n);
                    if (nc != null && nc.hasTransport(NetworkCapabilities.TRANSPORT_VPN)) return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private void handleBatteryUpdate(Intent intent, boolean forceLog) {
        long now = System.currentTimeMillis();
        int rawLvl = intent.getIntExtra(BatteryManager.EXTRA_LEVEL, -1);
        int scale  = intent.getIntExtra(BatteryManager.EXTRA_SCALE, 100);
        if (rawLvl < 0 || scale <= 0) return;
        int lvl = (int) Math.round(rawLvl * 100.0 / scale);
        int status = intent.getIntExtra(BatteryManager.EXTRA_STATUS, -1);
        boolean charging = (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
        int voltMv = intent.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0);
        int tempC10 = intent.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0);
        int currMa = readCurrentMa(this, charging);
        long chargeUah = readChargeUah(this);
        PowerManager pm = (PowerManager) getSystemService(POWER_SERVICE);
        boolean screenOn = pm != null && pm.isInteractive();
        String netType = readNetType(this);
        double watts = (voltMv / 1000.0) * (Math.abs(currMa) / 1000.0);

        if (charging) {
            lowBattAlarmFired = false;
            if (!inChargeSession) {
                inChargeSession = true;
                csStartTs = now;
                csStartLvl = lvl;
                csStartUah = chargeUah;
                csPeakWatts = watts;
                csTempSum = tempC10 / 10.0;
                csTempCnt = 1;
                chargeAlarmFired = false;
                persistChargeSession();
            } else {
                if (watts > csPeakWatts) csPeakWatts = watts;
                csTempSum += (tempC10 / 10.0);
                csTempCnt++;
                if (csTempCnt % 5 == 0) persistChargeSession();
            }
            checkAlerts(lvl, tempC10 / 10.0, true, now);
        } else {
            if (inChargeSession) {
                int dlvl = lvl - csStartLvl;
                if (dlvl >= 10 && csStartUah > 0 && chargeUah > csStartUah) {
                    double deltaMah = (chargeUah - csStartUah) / 1000.0;
                    double estFull = deltaMah / (dlvl / 100.0);
                    if (estFull >= 1500 && estFull <= 10000) {
                        db.insertChargeSession(csStartTs, now, csStartLvl, lvl, deltaMah, estFull,
                                csPeakWatts, csTempCnt > 0 ? (csTempSum / csTempCnt) : (tempC10 / 10.0));
                    }
                }
                inChargeSession = false;
                chargeAlarmFired = false;
                clearChargeSessionPrefs();
            }
            checkAlerts(lvl, tempC10 / 10.0, false, now);
        }

        if (forceLog || lvl != lastLoggedLevel || (charging ? 1 : 0) != lastLoggedCharging || (now - lastLogTs) >= 300_000L) {
            long upMs = SystemClock.uptimeMillis();
            long elMs = SystemClock.elapsedRealtime();
            db.insertSample(now, lvl, charging ? 1 : 0, voltMv, tempC10, currMa, chargeUah,
                    screenOn ? 1 : 0, netType, upMs, elMs);
            lastLoggedLevel = lvl;
            lastLoggedCharging = charging ? 1 : 0;
            lastLogTs = now;
            updateMonitorNotif(lvl, charging, tempC10 / 10.0, watts, currMa);
            BatteryWidgetProvider.updateAllWidgets(this);
            checkAllDataQuotas(now);
        }
    }

    private void checkAlerts(int lvl, double tempC, boolean charging, long now) {
        SharedPreferences sp = getSharedPreferences("bg_prefs", MODE_PRIVATE);
        String lang = sp.getString("lang", "ar");

        // 1. Charge limit alarm (default 80%)
        if (charging && sp.getBoolean("alert_charge_limit", true)) {
            int limit = sp.getInt("charge_limit_pct", 80);
            if (lvl >= limit && !chargeAlarmFired) {
                chargeAlarmFired = true;
                persistChargeSession();
                String title = "en".equals(lang)
                    ? ("Charge Limit Reached (" + lvl + "%)")
                    : ("تنبيه حد الشحن (" + lvl + "%)");
                String msg = "en".equals(lang)
                    ? ("Battery reached " + lvl + "% — unplug charger to preserve battery lifespan.")
                    : ("البطارية وصلت " + lvl + "% — افصل الشاحن للحفاظ على عمر البطارية.");
                sendAlert(201, title, msg);
            }
        }

        // 2. Low battery reminder (default 20%, protects lithium-ion 20-80% sweet spot)
        if (!charging && sp.getBoolean("alert_low_batt", true)) {
            int lowLim = sp.getInt("low_batt_pct", 20);
            if (lvl <= lowLim && !lowBattAlarmFired) {
                lowBattAlarmFired = true;
                String title = "en".equals(lang)
                    ? ("Low Battery (" + lvl + "%)")
                    : ("البطارية منخفضة (" + lvl + "%)");
                String msg = "en".equals(lang)
                    ? ("Battery dropped to " + lvl + "% — plug in soon to avoid deep discharge.")
                    : ("البطارية وصلت " + lvl + "% — وصّل الشاحن قريباً للحفاظ على صحة الخلايا.");
                sendAlert(203, title, msg);
            } else if (lvl > lowLim + 5) {
                lowBattAlarmFired = false;
            }
        }

        // 3. Overheat warning
        if (sp.getBoolean("alert_high_temp", true)) {
            int maxT = sp.getInt("max_temp_c", 42);
            if (tempC >= maxT && (now - lastTempAlertTs) > 900_000L) {
                lastTempAlertTs = now;
                String title = "en".equals(lang) ? "Battery Overheat Warning!" : "تحذير ارتفاع حرارة البطارية!";
                String msg = "en".equals(lang)
                    ? String.format(Locale.US, "Battery reached %.1f°C — reduce load or unplug charger.", tempC)
                    : String.format(Locale.US, "حرارة البطارية وصلت %.1f°C — خفف الاستخدام أو افصل الشاحن.", tempC);
                sendAlert(202, title, msg);
            }
        }
    }

    private void checkAllDataQuotas(long now) {
        if (now - lastQuotaCheckTs < 15 * 60 * 1000L) return;
        lastQuotaCheckTs = now;
        try {
            SharedPreferences sp = getSharedPreferences("bg_prefs", MODE_PRIVATE);
            if (!sp.getBoolean("alert_data_quota", true)) return;
            if (!QuotaHelper.hasUsagePermission(this)) return;

            boolean en = "en".equals(sp.getString("lang", "ar"));
            int warnPct = Math.max(50, Math.min(99, sp.getInt("quota_warn_pct", 80)));

            Calendar cal = Calendar.getInstance();
            int dayKey = cal.get(Calendar.YEAR) * 1000 + cal.get(Calendar.DAY_OF_YEAR);
            long cycleStart = QuotaHelper.getStartOfBillingCycleMs(this);
            int cycleKey = (int) (cycleStart / 86400_000L);

            long[] todayBytes = QuotaHelper.queryTotalNetworkBytes(this, QuotaHelper.getStartOfTodayMs(), now);
            long[] cycleBytes = QuotaHelper.queryTotalNetworkBytes(this, cycleStart, now);

            // 1. Daily Wi-Fi Quota
            if (sp.getBoolean("daily_wifi_enabled", false)) {
                long limBytes = sp.getInt("daily_wifi_mb", 5120) * 1024L * 1024L;
                checkQuotaTier(sp, "q_dwifi", dayKey, todayBytes[0], limBytes, warnPct, 210,
                        en ? "Daily Wi-Fi" : "واي فاي اليومي", en);
            }
            // 2. Monthly Wi-Fi Quota
            if (sp.getBoolean("monthly_wifi_enabled", true)) {
                long limBytes = sp.getInt("monthly_wifi_gb", 250) * 1024L * 1024L * 1024L;
                checkQuotaTier(sp, "q_mwifi", cycleKey, cycleBytes[0], limBytes, warnPct, 211,
                        en ? "Monthly Wi-Fi" : "باقة الواي فاي الشهرية", en);
            }
            // 3. Daily Mobile Quota
            if (sp.getBoolean("daily_mob_enabled", true)) {
                long limBytes = sp.getInt("daily_mob_mb", 1024) * 1024L * 1024L;
                checkQuotaTier(sp, "q_dmob", dayKey, todayBytes[1], limBytes, warnPct, 212,
                        en ? "Daily Mobile Data" : "بيانات الهاتف اليومية", en);
            }
            // 4. Monthly Mobile Quota
            if (sp.getBoolean("monthly_mob_enabled", false)) {
                long limBytes = sp.getInt("monthly_mob_gb", 20) * 1024L * 1024L * 1024L;
                checkQuotaTier(sp, "q_mmob", cycleKey, cycleBytes[1], limBytes, warnPct, 213,
                        en ? "Monthly Mobile Data" : "باقة بيانات الهاتف الشهرية", en);
            }
        } catch (Exception ignored) {}
    }

    private void checkQuotaTier(SharedPreferences sp, String prefKey, int periodKey,
                                long usedBytes, long limitBytes, int warnPct, int notifId,
                                String label, boolean en) {
        if (limitBytes <= 0) return;
        double pct = (usedBytes * 100.0) / limitBytes;
        String usedStr = QuotaHelper.fmtBytes(usedBytes);
        String limStr = QuotaHelper.fmtBytes(limitBytes);

        if (pct >= 100.0) {
            if (sp.getInt(prefKey + "_max", -1) != periodKey) {
                sp.edit().putInt(prefKey + "_max", periodKey).putInt(prefKey + "_warn", periodKey).apply();
                String title = en ? (label + " Limit Reached (100%)") : ("تجاوزت حد " + label + "!");
                String msg = en
                        ? String.format(Locale.US, "Used %s of %s (%.0f%%). Tap to inspect top apps.", usedStr, limStr, pct)
                        : String.format(Locale.US, "استهلكت %s من أصل %s (%.0f%%) — اضغط لمراجعة التطبيقات.", usedStr, limStr, pct);
                sendAlert(notifId, title, msg);
            }
        } else if (pct >= warnPct) {
            if (sp.getInt(prefKey + "_warn", -1) != periodKey) {
                sp.edit().putInt(prefKey + "_warn", periodKey).apply();
                String title = en
                        ? String.format(Locale.US, "%s Warning (%.0f%%)", label, pct)
                        : String.format(Locale.US, "تحذير %s (%.0f%%)", label, pct);
                String msg = en
                        ? String.format(Locale.US, "Reached %s of %s (%d%% warning threshold).", usedStr, limStr, warnPct)
                        : String.format(Locale.US, "وصلت إلى %s من %s (نسبة التحذير %d%%).", usedStr, limStr, warnPct);
                sendAlert(notifId, title, msg);
            }
        }
    }

    private void createChannels() {
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            NotificationChannel c1 = new NotificationChannel(CH_MONITOR, "Battery Monitor / مراقبة البطارية", NotificationManager.IMPORTANCE_LOW);
            c1.setShowBadge(false);
            nm.createNotificationChannel(c1);
            NotificationChannel c2 = new NotificationChannel(CH_ALERTS, "Battery & Data Alerts / التنبيهات", NotificationManager.IMPORTANCE_HIGH);
            nm.createNotificationChannel(c2);
        }
    }

    private Notification buildMonitorNotif(String title, String text) {
        Intent i = new Intent(this, MainActivity.class);
        PendingIntent pi = PendingIntent.getActivity(this, 0, i, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = (Build.VERSION.SDK_INT >= 26)
            ? new Notification.Builder(this, CH_MONITOR)
            : new Notification.Builder(this);
        return b.setContentTitle(title).setContentText(text)
            .setSmallIcon(android.R.drawable.ic_lock_idle_charging)
            .setOngoing(true).setOnlyAlertOnce(true).setContentIntent(pi).build();
    }

    private void updateMonitorNotif(int lvl, boolean charging, double tempC, double watts, int currMa) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            SharedPreferences sp = getSharedPreferences("bg_prefs", MODE_PRIVATE);
            String lang = sp.getString("lang", "ar");
            boolean compact = sp.getBoolean("notif_compact", false);
            String st = charging
                ? ("en".equals(lang) ? "Charging" : "شحن")
                : ("en".equals(lang) ? "Discharging" : "تفريغ");
            String txt = compact
                ? String.format(Locale.US, "%d%% • %s • %.1f°C", lvl, st, tempC)
                : String.format(Locale.US, "%d%% • %s • %.1f°C • %.1fW (%+dmA)", lvl, st, tempC, watts, currMa);
            nm.notify(101, buildMonitorNotif("BatteryGuard", txt));
        } catch (Exception ignored) {}
    }

    private void sendAlert(int id, String title, String msg) {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            Intent i = new Intent(this, MainActivity.class);
            PendingIntent pi = PendingIntent.getActivity(this, id, i, PendingIntent.FLAG_IMMUTABLE);
            Notification.Builder b = (Build.VERSION.SDK_INT >= 26)
                ? new Notification.Builder(this, CH_ALERTS)
                : new Notification.Builder(this);
            nm.notify(id, b.setContentTitle(title).setContentText(msg)
                .setSmallIcon(android.R.drawable.ic_dialog_alert)
                .setAutoCancel(true).setContentIntent(pi).build());
        } catch (Exception ignored) {}
    }
}
