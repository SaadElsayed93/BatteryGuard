package com.sa3d.batteryguard;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

public class BatteryDbHelper extends SQLiteOpenHelper {
    private static final String DB_NAME = "batteryguard.db";
    private static final int DB_VER = 1;

    public BatteryDbHelper(Context ctx) {
        super(ctx, DB_NAME, null, DB_VER);
    }

    @Override
    public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE samples (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "ts INTEGER NOT NULL," +
            "level INTEGER NOT NULL," +
            "charging INTEGER NOT NULL," +
            "voltage_mv INTEGER NOT NULL," +
            "temp_c10 INTEGER NOT NULL," +
            "current_ma INTEGER NOT NULL," +
            "charge_uah INTEGER NOT NULL," +
            "screen_on INTEGER NOT NULL," +
            "net_type TEXT NOT NULL)");
        db.execSQL("CREATE INDEX idx_samples_ts ON samples(ts)");

        db.execSQL("CREATE TABLE charge_sessions (" +
            "id INTEGER PRIMARY KEY AUTOINCREMENT," +
            "start_ts INTEGER NOT NULL," +
            "end_ts INTEGER NOT NULL," +
            "start_lvl INTEGER NOT NULL," +
            "end_lvl INTEGER NOT NULL," +
            "delta_mah REAL NOT NULL," +
            "est_full_mah REAL NOT NULL," +
            "peak_watts REAL NOT NULL," +
            "avg_temp REAL NOT NULL)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldV, int newV) {}

    public void insertSample(long ts, int level, int charging, int voltMv, int tempC10,
                             int currMa, long chargeUah, int screenOn, String netType) {
        try {
            SQLiteDatabase db = getWritableDatabase();
            ContentValues cv = new ContentValues();
            cv.put("ts", ts);
            cv.put("level", level);
            cv.put("charging", charging);
            cv.put("voltage_mv", voltMv);
            cv.put("temp_c10", tempC10);
            cv.put("current_ma", currMa);
            cv.put("charge_uah", chargeUah);
            cv.put("screen_on", screenOn);
            cv.put("net_type", netType == null ? "NONE" : netType);
            db.insert("samples", null, cv);
            // Prune samples older than 45 days
            long cutoff = ts - (45L * 86400_000L);
            db.delete("samples", "ts < ?", new String[]{String.valueOf(cutoff)});
        } catch (Exception ignored) {}
    }

    public void insertChargeSession(long startTs, long endTs, int startLvl, int endLvl,
                                    double deltaMah, double estFullMah, double peakWatts, double avgTemp) {
        try {
            SQLiteDatabase db = getWritableDatabase();
            ContentValues cv = new ContentValues();
            cv.put("start_ts", startTs);
            cv.put("end_ts", endTs);
            cv.put("start_lvl", startLvl);
            cv.put("end_lvl", endLvl);
            cv.put("delta_mah", deltaMah);
            cv.put("est_full_mah", estFullMah);
            cv.put("peak_watts", peakWatts);
            cv.put("avg_temp", avgTemp);
            db.insert("charge_sessions", null, cv);
        } catch (Exception ignored) {}
    }

    public long getLastUnplugTs() {
        try {
            SQLiteDatabase db = getReadableDatabase();
            Cursor c = db.rawQuery(
                "SELECT ts, charging FROM samples ORDER BY ts DESC LIMIT 600", null);
            long lastDischargeTs = 0;
            boolean seenDischarge = false;
            while (c.moveToNext()) {
                long ts = c.getLong(0);
                int chg = c.getInt(1);
                if (chg == 0) {
                    seenDischarge = true;
                    lastDischargeTs = ts;
                } else if (seenDischarge) {
                    c.close();
                    return lastDischargeTs;
                }
            }
            c.close();
            if (lastDischargeTs > 0) return lastDischargeTs;
        } catch (Exception ignored) {}
        return System.currentTimeMillis() - 6L * 3600_000L;
    }
}
