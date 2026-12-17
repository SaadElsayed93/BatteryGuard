package com.sa3d.batteryguard;

import android.content.ContentValues;
import android.content.Context;
import android.content.SharedPreferences;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;

import java.io.File;

public class BatteryDbHelper extends SQLiteOpenHelper {
    private static final String DB_NAME = "batteryguard.db";
    private static final int DB_VER = 3;
    private final Context appCtx;

    public BatteryDbHelper(Context ctx) {
        super(ctx.getApplicationContext(), DB_NAME, null, DB_VER);
        this.appCtx = ctx.getApplicationContext();
        setWriteAheadLoggingEnabled(true);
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
            "net_type TEXT NOT NULL," +
            "uptime_ms INTEGER NOT NULL DEFAULT 0," +
            "elapsed_ms INTEGER NOT NULL DEFAULT 0)");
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
        db.execSQL("CREATE INDEX idx_sessions_end ON charge_sessions(end_ts)");

        db.execSQL("CREATE TABLE IF NOT EXISTS net_vpn_daily (" +
            "day TEXT PRIMARY KEY," +
            "vpn_wifi INTEGER NOT NULL DEFAULT 0," +
            "vpn_mob INTEGER NOT NULL DEFAULT 0," +
            "direct_wifi INTEGER NOT NULL DEFAULT 0," +
            "direct_mob INTEGER NOT NULL DEFAULT 0," +
            "vpn_sec INTEGER NOT NULL DEFAULT 0," +
            "direct_sec INTEGER NOT NULL DEFAULT 0)");
    }

    @Override
    public void onUpgrade(SQLiteDatabase db, int oldV, int newV) {
        if (oldV < 2) {
            try { db.execSQL("ALTER TABLE samples ADD COLUMN uptime_ms INTEGER NOT NULL DEFAULT 0"); } catch (Exception ignored) {}
            try { db.execSQL("ALTER TABLE samples ADD COLUMN elapsed_ms INTEGER NOT NULL DEFAULT 0"); } catch (Exception ignored) {}
            try { db.execSQL("CREATE INDEX IF NOT EXISTS idx_sessions_end ON charge_sessions(end_ts)"); } catch (Exception ignored) {}
        }
        if (oldV < 3) {
            try {
                db.execSQL("CREATE TABLE IF NOT EXISTS net_vpn_daily (" +
                    "day TEXT PRIMARY KEY," +
                    "vpn_wifi INTEGER NOT NULL DEFAULT 0," +
                    "vpn_mob INTEGER NOT NULL DEFAULT 0," +
                    "direct_wifi INTEGER NOT NULL DEFAULT 0," +
                    "direct_mob INTEGER NOT NULL DEFAULT 0," +
                    "vpn_sec INTEGER NOT NULL DEFAULT 0," +
                    "direct_sec INTEGER NOT NULL DEFAULT 0)");
            } catch (Exception ignored) {}
        }
    }

    public void addNetVpnDelta(String dayKey, boolean vpnOn, long wifiBytes, long mobBytes, long deltaSec) {
        if (dayKey == null || (wifiBytes <= 0 && mobBytes <= 0 && deltaSec <= 0)) return;
        try {
            SQLiteDatabase db = getWritableDatabase();
            db.execSQL("INSERT OR IGNORE INTO net_vpn_daily(day) VALUES(?)", new Object[]{dayKey});
            if (vpnOn) {
                db.execSQL(
                    "UPDATE net_vpn_daily SET vpn_wifi = vpn_wifi + ?, vpn_mob = vpn_mob + ?, vpn_sec = vpn_sec + ? WHERE day = ?",
                    new Object[]{Math.max(0L, wifiBytes), Math.max(0L, mobBytes), Math.max(0L, deltaSec), dayKey});
            } else {
                db.execSQL(
                    "UPDATE net_vpn_daily SET direct_wifi = direct_wifi + ?, direct_mob = direct_mob + ?, direct_sec = direct_sec + ? WHERE day = ?",
                    new Object[]{Math.max(0L, wifiBytes), Math.max(0L, mobBytes), Math.max(0L, deltaSec), dayKey});
            }
        } catch (Exception ignored) {}
    }

    /**
     * Returns [vpnWifi, vpnMob, directWifi, directMob, vpnSec, directSec] for day range [startDay .. endDay] inclusive.
     */
    public long[] queryNetVpnRange(String startDay, String endDay) {
        long[] out = new long[6];
        try {
            SQLiteDatabase db = getReadableDatabase();
            Cursor c = db.rawQuery(
                "SELECT COALESCE(SUM(vpn_wifi),0), COALESCE(SUM(vpn_mob),0), " +
                "COALESCE(SUM(direct_wifi),0), COALESCE(SUM(direct_mob),0), " +
                "COALESCE(SUM(vpn_sec),0), COALESCE(SUM(direct_sec),0) " +
                "FROM net_vpn_daily WHERE day >= ? AND day <= ?",
                new String[]{startDay, endDay});
            if (c.moveToFirst()) {
                for (int i = 0; i < 6; i++) out[i] = c.getLong(i);
            }
            c.close();
        } catch (Exception ignored) {}
        return out;
    }

    public void insertSample(long ts, int level, int charging, int voltMv, int tempC10,
                             int currMa, long chargeUah, int screenOn, String netType,
                             long uptimeMs, long elapsedMs) {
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
            cv.put("uptime_ms", uptimeMs);
            cv.put("elapsed_ms", elapsedMs);
            db.insert("samples", null, cv);

            // Prune samples older than 45 days at most once every 24 hours
            SharedPreferences sp = appCtx.getSharedPreferences("bg_prefs", Context.MODE_PRIVATE);
            long lastPrune = sp.getLong("last_prune_ts", 0);
            if (ts - lastPrune > 86400_000L) {
                long cutoff = ts - (45L * 86400_000L);
                db.delete("samples", "ts < ?", new String[]{String.valueOf(cutoff)});
                sp.edit().putLong("last_prune_ts", ts).apply();
            }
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
                "SELECT ts, charging FROM samples ORDER BY ts DESC LIMIT 800", null);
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

    public long[] getDbSummary() {
        long count = 0, firstTs = 0, sizeBytes = 0;
        try {
            SQLiteDatabase db = getReadableDatabase();
            Cursor c = db.rawQuery("SELECT COUNT(*), MIN(ts) FROM samples", null);
            if (c.moveToFirst()) {
                count = c.getLong(0);
                firstTs = c.isNull(1) ? 0 : c.getLong(1);
            }
            c.close();
            File f = appCtx.getDatabasePath(DB_NAME);
            if (f != null && f.exists()) sizeBytes = f.length();
        } catch (Exception ignored) {}
        return new long[]{count, firstTs, sizeBytes};
    }

    public void clearAllHistory() {
        try {
            SQLiteDatabase db = getWritableDatabase();
            db.delete("samples", null, null);
            db.delete("charge_sessions", null, null);
            db.execSQL("VACUUM");
        } catch (Exception ignored) {}
    }
}
