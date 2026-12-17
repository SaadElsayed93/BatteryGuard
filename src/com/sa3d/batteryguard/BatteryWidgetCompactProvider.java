package com.sa3d.batteryguard;

import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.Context;
import android.content.Intent;

public class BatteryWidgetCompactProvider extends AppWidgetProvider {
    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        BatteryWidgetProvider.updateAllWidgets(context);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent != null && BatteryWidgetProvider.ACTION_WIDGET_REFRESH.equals(intent.getAction())) {
            BatteryWidgetProvider.updateAllWidgets(context);
        }
    }
}
