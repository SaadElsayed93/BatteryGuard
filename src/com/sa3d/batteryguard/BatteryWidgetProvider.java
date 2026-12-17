package com.sa3d.batteryguard;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.graphics.Color;
import android.os.BatteryManager;
import android.widget.RemoteViews;

import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;

public class BatteryWidgetProvider extends AppWidgetProvider {
    public static final String ACTION_WIDGET_REFRESH = "com.sa3d.batteryguard.ACTION_WIDGET_REFRESH";

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        updateAllWidgets(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent != null && ACTION_WIDGET_REFRESH.equals(intent.getAction())) {
            updateAllWidgets(context);
        }
    }

    public static void updateAllWidgets(Context ctx) {
        try {
            AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
            int[] largeIds = mgr.getAppWidgetIds(new ComponentName(ctx, BatteryWidgetProvider.class));
            int[] compactIds = mgr.getAppWidgetIds(new ComponentName(ctx, BatteryWidgetCompactProvider.class));
            if ((largeIds == null || largeIds.length == 0) && (compactIds == null || compactIds.length == 0)) {
                return;
            }

            // Read live battery telemetry
            Intent bi = ctx.getApplicationContext().registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            int rawLvl = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_LEVEL, 0) : 0;
            int scale = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_SCALE, 100) : 100;
            int lvl = (scale > 0) ? (int) Math.round(rawLvl * 100.0 / scale) : rawLvl;
            int status = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_STATUS, -1) : -1;
            boolean charging = (status == BatteryManager.BATTERY_STATUS_CHARGING || status == BatteryManager.BATTERY_STATUS_FULL);
            int voltMv = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_VOLTAGE, 0) : 0;
            int tempC10 = bi != null ? bi.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, 0) : 0;
            double tempC = tempC10 / 10.0;
            int currMa = BatteryMonitorService.readCurrentMa(ctx, charging);
            double watts = (voltMv / 1000.0) * (Math.abs(currMa) / 1000.0);

            long now = System.currentTimeMillis();
            long[] todayNet = QuotaHelper.queryTotalNetworkBytes(ctx, QuotaHelper.getStartOfTodayMs(), now);
            long[] cycleNet = QuotaHelper.queryTotalNetworkBytes(ctx, QuotaHelper.getStartOfBillingCycleMs(ctx), now);

            SharedPreferences sp = ctx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            String lang = sp.getString("lang", "ar");
            boolean en = "en".equals(lang);
            boolean monthWifiEnabled = sp.getBoolean("monthly_wifi_enabled", true);
            int monthWifiGb = sp.getInt("monthly_wifi_gb", 250);
            boolean dailyMobEnabled = sp.getBoolean("daily_mob_enabled", true);
            int dailyMobMb = sp.getInt("daily_mob_mb", 1024);

            int pctColor = charging ? Color.parseColor("#34D399")
                    : (lvl <= 20 ? Color.parseColor("#EF4444")
                    : (lvl <= 45 ? Color.parseColor("#FBBF24") : Color.parseColor("#34D399")));
            int tempColor = tempC >= 41.0 ? Color.parseColor("#EF4444")
                    : (tempC >= 38.0 ? Color.parseColor("#FBBF24") : Color.parseColor("#F8FAFC"));

            String statusTxt;
            if (status == BatteryManager.BATTERY_STATUS_FULL) {
                statusTxt = en ? "Full" : "مكتمل";
            } else if (charging) {
                statusTxt = (en ? "Charging " : "شحن ") + String.format(Locale.US, "%.1fW", watts);
            } else {
                statusTxt = en ? "Discharging" : "تفريغ";
            }

            String timeStr = new SimpleDateFormat("HH:mm", Locale.US).format(new Date(now));
            String wifiTodayStr = QuotaHelper.fmtBytes(todayNet[0]);
            String mobTodayStr = QuotaHelper.fmtBytes(todayNet[1]);
            double monthWifiUsedGb = cycleNet[0] / (1024.0 * 1024.0 * 1024.0);
            int quotaPct = (monthWifiEnabled && monthWifiGb > 0)
                    ? (int) Math.min(100, Math.round((monthWifiUsedGb * 100.0) / monthWifiGb))
                    : 0;

            Intent openIntent = new Intent(ctx, MainActivity.class);
            openIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent openPi = PendingIntent.getActivity(ctx, 301, openIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

            Intent refIntent = new Intent(ctx, BatteryWidgetProvider.class);
            refIntent.setAction(ACTION_WIDGET_REFRESH);
            PendingIntent refPi = PendingIntent.getBroadcast(ctx, 302, refIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

            // Update 4x2 Large Widgets
            if (largeIds != null && largeIds.length > 0) {
                for (int id : largeIds) {
                    RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_large);
                    rv.setTextViewText(R.id.w_pct, lvl + "%");
                    rv.setTextColor(R.id.w_pct, pctColor);
                    rv.setProgressBar(R.id.w_batt_bar, 100, Math.max(0, Math.min(100, lvl)), false);
                    rv.setTextViewText(R.id.w_status_badge, statusTxt);
                    rv.setTextViewText(R.id.w_updated, timeStr);

                    rv.setTextViewText(R.id.w_temp_val, String.format(Locale.US, "%.1f°", tempC));
                    rv.setTextColor(R.id.w_temp_val, tempColor);
                    rv.setTextViewText(R.id.w_temp_lbl, en ? "Temp" : "الحرارة");

                    rv.setTextViewText(R.id.w_watts_val, String.format(Locale.US, "%.1fW", watts));
                    rv.setTextViewText(R.id.w_watts_lbl, en ? "Power" : "الطاقة");

                    rv.setTextViewText(R.id.w_curr_val, String.format(Locale.US, "%+dmA", currMa));
                    rv.setTextViewText(R.id.w_curr_lbl, en ? "Current" : "التيار");

                    rv.setTextViewText(R.id.w_wifi_lbl, en ? "Wi-Fi Today" : "واي فاي اليوم");
                    rv.setTextViewText(R.id.w_wifi_val, wifiTodayStr);
                    rv.setProgressBar(R.id.w_quota_bar, 100, quotaPct, false);

                    String monthTxt = monthWifiEnabled
                            ? String.format(Locale.US, (en ? "Cycle: %.1f / %d GB" : "الدورة: %.1f / %d GB"), monthWifiUsedGb, monthWifiGb)
                            : String.format(Locale.US, (en ? "Cycle: %.1f GB" : "الدورة: %.1f GB"), monthWifiUsedGb);
                    rv.setTextViewText(R.id.w_wifi_month, monthTxt);

                    rv.setTextViewText(R.id.w_mob_lbl, en ? "Mobile Today" : "داتا اليوم");
                    rv.setTextViewText(R.id.w_mob_val, mobTodayStr);
                    String mobSub = dailyMobEnabled
                            ? ((en ? "Limit: " : "الحد: ") + QuotaHelper.fmtMb(dailyMobMb))
                            : (en ? "No daily cap" : "بدون حد يومي");
                    rv.setTextViewText(R.id.w_mob_sub, mobSub);

                    rv.setOnClickPendingIntent(R.id.widget_root, openPi);
                    rv.setOnClickPendingIntent(R.id.w_btn_refresh, refPi);
                    mgr.updateAppWidget(id, rv);
                }
            }

            // Update 4x1 Compact Widgets
            if (compactIds != null && compactIds.length > 0) {
                for (int id : compactIds) {
                    RemoteViews rv = new RemoteViews(ctx.getPackageName(), R.layout.widget_compact);
                    rv.setTextViewText(R.id.wc_pct, lvl + "%");
                    rv.setTextColor(R.id.wc_pct, pctColor);
                    rv.setTextViewText(R.id.wc_line1, String.format(Locale.US, "%.1f°C • %.1fW • %s", tempC, watts, statusTxt));
                    rv.setTextViewText(R.id.wc_line2, "Wi-Fi: " + wifiTodayStr + " • Mob: " + mobTodayStr);
                    rv.setOnClickPendingIntent(R.id.wc_root, openPi);
                    rv.setOnClickPendingIntent(R.id.wc_btn_refresh, refPi);
                    mgr.updateAppWidget(id, rv);
                }
            }
        } catch (Exception ignored) {}
    }
}
