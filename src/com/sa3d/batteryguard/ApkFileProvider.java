package com.sa3d.batteryguard;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.database.MatrixCursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;

import java.io.File;
import java.io.FileNotFoundException;

/**
 * Lightweight zero-dependency ContentProvider exposing ONLY cacheDir/update.apk
 * to Android's native PackageInstaller for Local Wi-Fi LAN OTA updates.
 */
public class ApkFileProvider extends ContentProvider {
    public static final String AUTHORITY = "com.sa3d.batteryguard.apkprovider";
    public static final Uri UPDATE_URI = Uri.parse("content://" + AUTHORITY + "/update.apk");

    @Override
    public boolean onCreate() {
        return true;
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        if (getContext() == null) throw new FileNotFoundException("No context");
        File apk = new File(getContext().getCacheDir(), "update.apk");
        if (!apk.exists() || apk.length() < 10_000L) {
            throw new FileNotFoundException("Update APK not found");
        }
        return ParcelFileDescriptor.open(apk, ParcelFileDescriptor.MODE_READ_ONLY);
    }

    @Override
    public String getType(Uri uri) {
        return "application/vnd.android.package-archive";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        if (getContext() == null) return null;
        File apk = new File(getContext().getCacheDir(), "update.apk");
        String[] cols = new String[]{OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE};
        MatrixCursor mc = new MatrixCursor(cols);
        mc.addRow(new Object[]{"BatteryGuard_update.apk", apk.exists() ? apk.length() : 0L});
        return mc;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) { return null; }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) { return 0; }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) { return 0; }
}
