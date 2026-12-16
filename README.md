# BatteryGuard v1.1 ⚡🛡️

**Ultra-lightweight (~56 KB) Native Android Battery, App Drain & Network Usage Monitor — 100% Offline, Zero Trackers, Zero Gradle Bloat.**

تطبيق أندرويد خفيف جداً (**~56 كيلوبايت فقط**) لمراقبة استهلاك البطارية وصحتها، وتحليل استهلاك التطبيقات، وتتبع استهلاك الإنترنت (**Wi-Fi و Mobile Data**) لكل تطبيق بدقة من نظام الأندرويد نفسه — **بدون إنترنت، بدون إعلانات، بدون أي سيرفرات خارجية**.

![Version](https://img.shields.io/badge/Version-1.1-10B981)
![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026--34)-3DDC84?logo=android&logoColor=white)
![Size](https://img.shields.io/badge/APK%20Size-~56%20KB-0EA5E9)
![Offline](https://img.shields.io/badge/Privacy-100%25%20Offline%20(No%20INTERNET%20Permission)-10B981)
![License](https://img.shields.io/badge/License-MIT-F59E0B)

---

## 🚀 What's New in v1.1

- **⚡ Zero-Jank Async Architecture:** Heavy `NetworkStatsManager`, `UsageStatsManager`, and SQLite queries now run off the UI thread via a background `ExecutorService`, with smooth skeleton shimmer loading states and 48px WebP icon caching.
- **🔋 Smarter Dashboard Polling:** 45-second caching for heavy KPIs + automatic pause/resume on `Activity.onPause()` / `onResume()`, cutting idle UI overhead dramatically.
- **📈 Live Power Sparkline & Real-Time Net Speed:** Real-time Wattage trend sparkline + instant Download/Upload speed (`↓ KB/s • ↑ KB/s`) via `TrafficStats`.
- **🧠 Real Kernel Deep Sleep % & Exact Short-Window Usage:** Uses `SystemClock.elapsedRealtime()` vs `uptimeMillis()` for kernel-accurate Deep Sleep tracking, and `UsageEvents` for exact second-level foreground durations on `Today` / `Yesterday` / `6h` / `24h`.
- **👆 Touch-Scrubbing Battery Chart & App Detail Bottom Sheet:** Drag your finger across the battery curve to inspect any timestamp, and tap any app to inspect full Wi-Fi/Mobile/Battery stats or jump straight to Android App Info.
- **🌍 Complete Arabic (RTL) & English (LTR) Localization + Scoped Storage Export:** Full bilingual UI toggle, plus **JSON & CSV export** via `MediaStore.Downloads` (works cleanly on Android 10–14 with zero storage permissions).
- **🛡️ Persistent Charge Sessions & MIUI Autostart Shortcut:** Active charge sessions survive service restarts, plus live Background/Permission health chips and 1-tap MIUI Autostart shortcut.

---

## ✨ Features / المميزات

### 1. ⚡ Live Battery Dashboard (اللوحة الرئيسية)
- Real-time **battery percentage**, **instant current (mA)**, **power (Watts)**, **voltage (mV)**, **temperature (°C)**, **charging speed classification** (`Fast / Standard / Slow`), and **live active charge session strip**.
- **Live Wattage Sparkline** & **Real-time Download/Upload Speed** (`TrafficStats`).
- Real kernel-backed **Deep Sleep %** & standby drain warning banner.

### 2. 📈 History, Multi-Filter Analytics & Touch-Scrubbing Chart (السجل والإحصائيات)
- WAL-mode SQLite logger (`BatteryMonitorService`) recording level, current, temperature, voltage, screen state, network state, and kernel sleep clocks with **45-day retention**.
- Interactive **touch-scrubbing SVG chart** + donut breakdown with presets: **`Since Unplug` / `Today` / `Yesterday` / `6h` / `24h` / `7d` / `30d` / `Custom Date Range`**, plus mode/network/anomaly filters.
- Persistent **Charge Sessions log** with peak wattage, average temperature, gained `mAh`, and estimated full capacity.

### 3. 🌐 Per-App Network Usage Tracker — Wi-Fi & Mobile Data (استهلاك الإنترنت)
- Queries Android's native **`NetworkStatsManager`** directly — accurate 24/7 even when BatteryGuard is closed.
- Separate **Wi-Fi vs. Mobile Data** totals + **Download (↓ RX) / Upload (↑ TX)** breakdown per app.
- Tap any app for a **Bottom Sheet** with complete Wi-Fi/Mobile/Screen-Time details and a 1-tap shortcut to **Android App Info**.

### 4. 📱 Apps & Drain Analysis (استهلاك التطبيقات)
- Uses exact **`UsageEvents`** for short windows (`<= 24h`) and `UsageStatsManager` for multi-day windows (`7d` / `30d`), with real WebP-cached app icons and search/sort controls.

### 5. 🛡️ Battery Health, System Status, Alerts & Export (صحة البطارية والإعدادات)
- **AccuBattery-style effective capacity estimator (mAh & Health %)** from hardware `BATTERY_PROPERTY_CHARGE_COUNTER`.
- Live diagnostic badges (`Monitor Running`, `Usage Access`, `Doze Exempt`) + 1-tap **MIUI Autostart** & **Battery Saver** shortcuts.
- Configurable **Charge Limit Alarm** (default `80%`) & **Overheat Warning** (default `42°C`).
- One-tap **JSON** & **CSV** export directly to `Downloads/`, plus database stats and history reset.

---

## 🔒 Privacy First (الخصوصية أولاً)

- **No `INTERNET` permission** in `AndroidManifest.xml` — the app is physically incapable of sending any byte off your phone.
- `android:usesCleartextTraffic="false"` and 100% local SQLite storage.
- Zero third-party SDKs, zero analytics, zero ads.

---

## 🏗️ Architecture / هيكل المشروع

```text
BatteryGuard/
├── AndroidManifest.xml                       # v1.1 manifest, Foreground Service & BootReceiver
├── build.py                                  # Zero-Gradle Python build & ADB install script
├── assets/
│   └── index.html                            # 5-tab Material 3 OLED Dark SPA (Full AR/EN i18n)
├── res/
│   ├── drawable/ic_launcher.xml              # Vector adaptive icon
│   └── values/styles.xml                     # OLED dark theme (#0B0F17)
└── src/com/sa3d/batteryguard/
    ├── MainActivity.java                     # Dark system bars, lifecycle pause/resume & smart back
    ├── BatteryMonitorService.java            # Persistent Foreground Service (START_STICKY)
    ├── BootReceiver.java                     # Auto-starts monitor after reboot / app update
    ├── BatteryDbHelper.java                  # WAL-mode SQLite v2 (samples + charge_sessions)
    └── BatteryDataBridge.java                # Async ExecutorService bridge + MediaStore export
```

---

## 🛠️ Building from Source

### Prerequisites
- **Python 3.8+**
- **JDK 11+** (tested with OpenJDK 17)
- **Android SDK** with `platforms;android-34` and `build-tools;34.0.0` (set `ANDROID_HOME`)

### Build APK
```bash
python build.py
```
The signed APK is generated at `build/BatteryGuard.apk` (~56 KB).

### Build + Install via ADB
```bash
python build.py --install
```

---

## 📲 Manual Installation & Permissions

1. Install `BatteryGuard.apk` (updates cleanly over v1.0 without losing history).
2. Grant **Usage Access**: **Settings → Apps → Special app access → Usage access → BatteryGuard → Allow**.
3. *(Optional, via ADB)*:
   ```bash
   adb install -r -g BatteryGuard.apk
   adb shell appops set com.sa3d.batteryguard GET_USAGE_STATS allow
   adb shell appops set com.sa3d.batteryguard RUN_ANY_IN_BACKGROUND allow
   adb shell dumpsys deviceidle whitelist +com.sa3d.batteryguard
   ```

### 💡 Tip for Xiaomi / MIUI / HyperOS Users
You **do NOT need to keep the app open**. Open **Health tab → MIUI Autostart** (`التشغيل التلقائي`) and set **Battery Saver → No restrictions** (`بدون قيود`) to ensure MIUI never stops background logging.

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.
