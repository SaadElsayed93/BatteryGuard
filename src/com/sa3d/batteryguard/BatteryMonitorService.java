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
import android.os.BatteryManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Process;
import android.os.SystemClock;

import java.util.Calendar;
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
            }
        }
    };

    private final Runnable periodicTick = new Runnable() {
        @Override
        public void run() {
            try {
                Intent sticky = registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
                if (sticky != null) handleBatteryUpdate(sticky, true);
                checkDailyMobileQuota(System.currentTimeMillis());
            } catch (Exception ignored) {}
            handler.postDelayed(this, 10 * 60 * 1000L);
        }
    };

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
        handler.postDelayed(periodicTick, 10 * 60 * 1000L);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        isRunning = true;
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        isRunning = false;
        try { unregisterReceiver(receiver); } catch (Exception ignored) {}
        if (handler != null) handler.removeCallbacks(periodicTick);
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
            Network n = cm.getActiveNetwork();
            if (n == null) return "NONE";
            NetworkCapabilities nc = cm.getNetworkCapabilities(n);
            if (nc == null) return "NONE";
            if (nc.hasTransport(NetworkCapabilities.TRANSPORT_WIFI)) return "WIFI";
            if (nc.hasTransport(NetworkCapabilities.TRANSPORT_CELLULAR)) return "MOBILE";
            return "OTHER";
        } catch (Exception e) { return "NONE"; }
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
            if ("MOBILE".equals(netType)) checkDailyMobileQuota(now);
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

    private void checkDailyMobileQuota(long now) {
        if (now - lastQuotaCheckTs < 30 * 60 * 1000L) return;
        lastQuotaCheckTs = now;
        try {
            SharedPreferences sp = getSharedPreferences("bg_prefs", MODE_PRIVATE);
            if (!sp.getBoolean("alert_data_quota", true)) return;
            int dailyMb = sp.getInt("daily_mob_mb", 1024); // default 1 GB/day
            if (dailyMb <= 0) return;

            AppOpsManager appOps = (AppOpsManager) getSystemService(Context.APP_OPS_SERVICE);
            if (appOps.checkOpNoThrow(AppOpsManager.OPSTR_GET_USAGE_STATS, Process.myUid(), getPackageName()) != AppOpsManager.MODE_ALLOWED) {
                return;
            }

            Calendar cal = Calendar.getInstance();
            int dayKey = cal.get(Calendar.YEAR) * 1000 + cal.get(Calendar.DAY_OF_YEAR);
            if (sp.getInt("quota_alert_day", -1) == dayKey) return; // already alerted today

            cal.set(Calendar.HOUR_OF_DAY, 0);
            cal.set(Calendar.MINUTE, 0);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            long dayStart = cal.getTimeInMillis();

            NetworkStatsManager nsm = (NetworkStatsManager) getSystemService(Context.NETWORK_STATS_SERVICE);
            NetworkStats.Bucket b = nsm.querySummaryForDevice(ConnectivityManager.TYPE_MOBILE, null, dayStart, now);
            if (b == null) return;
            long usedBytes = b.getRxBytes() + b.getTxBytes();
            long usedMb = usedBytes / (1024L * 1024L);
            if (usedMb >= dailyMb) {
                sp.edit().putInt("quota_alert_day", dayKey).apply();
                String lang = sp.getString("lang", "ar");
                String title = "en".equals(lang) ? "Daily Mobile Data Limit Reached" : "تجاوزت حد بيانات الهاتف اليومي!";
                String msg = "en".equals(lang)
                    ? String.format(Locale.US, "Used %d MB today (Limit: %d MB). Tap to inspect top apps.", usedMb, dailyMb)
                    : String.format(Locale.US, "استهلكت %d ميجا داتا اليوم (الحد المحدد: %d ميجا) — اضغط لمعرفة أكثر التطبيقات سحباً.", usedMb, dailyMb);
                sendAlert(204, title, msg);
            }
        } catch (Exception ignored) {}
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
