# BatteryGuard ⚡🛡️

**Ultra-lightweight (~44 KB) Native Android Battery, App Drain & Network Usage Monitor — 100% Offline, Zero Trackers, Zero Gradle Bloat.**

تطبيق أندرويد خفيف جداً (**~44 كيلوبايت فقط**) لمراقبة استهلاك البطارية وصحتها، وتحليل استهلاك التطبيقات، وتتبع استهلاك الإنترنت (**Wi-Fi و Mobile Data**) لكل تطبيق بدقة من نظام الأندرويد نفسه — **بدون إنترنت، بدون إعلانات، بدون أي سيرفرات خارجية**.

![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026--34)-3DDC84?logo=android&logoColor=white)
![Size](https://img.shields.io/badge/APK%20Size-~44%20KB-0EA5E9)
![Offline](https://img.shields.io/badge/Privacy-100%25%20Offline%20(No%20INTERNET%20Permission)-10B981)
![License](https://img.shields.io/badge/License-MIT-F59E0B)

---

## ✨ Features / المميزات

### 1. ⚡ Live Battery Dashboard (اللوحة الرئيسية)
- Real-time **battery percentage**, **instant current (mA)**, **power (Watts)**, **voltage (mV)**, **temperature (°C)**, and **charge source** (AC / USB / Wireless / Discharging).
- Estimated **time remaining** (for discharging or full charge) based on live & recent rolling drain rates.
- Screen-On vs. Screen-Off live tracking.

### 2. 📈 History, Multi-Filter Analytics & SVG Charts (السجل والإحصائيات)
- Background SQLite logger (`BatteryMonitorService`) recording level, current, temperature, voltage, screen state, and network state with **45-day automatic retention**.
- Interactive **custom SVG line & donut charts** with multi-dimensional filters:
  - **Time range:** Last `1h`, `6h`, `24h`, `7d`, `30d`, or **Custom Date/Time Range**.
  - **State filters:** All / Discharging / Charging / Screen-On / Screen-Off.
- Full **Charge Sessions log** with peak wattage, average temperature, duration, and gained `%`.

### 3. 🌐 Per-App Network Usage Tracker — Wi-Fi & Mobile Data (استهلاك الإنترنت)
- Queries Android's native **`NetworkStatsManager`** directly — accurate 24/7 even when BatteryGuard isn't open.
- **Separate Wi-Fi vs. Mobile Data (4G/5G)** breakdown plus **Download (RX) / Upload (TX)** bytes per app.
- Flexible time windows: **`1h` / `6h` / `24h` / `7d` / `30d` / Custom Date Picker**.
- Per-app visual icons, percentage bars, and timeline buckets chart.

### 4. 📱 Apps & Drain Analysis (استهلاك التطبيقات)
- Uses Android **`UsageStatsManager`** to rank foreground usage time and estimated battery drain per app with real installed app icons.
- Filterable by period (`24h`, `7d`, `30d`) and searchable by app name.

### 5. 🛡️ Battery Health, Alerts & Export (صحة البطارية والتنبيهات)
- **AccuBattery-style effective capacity estimator (mAh & Health %)** computed from real `BATTERY_PROPERTY_CHARGE_COUNTER` deltas across charging sessions.
- **Smart Alerts:**
  - Configurable **Charge Limit Alarm** (e.g. alert at `80%` to preserve lithium-ion longevity).
  - **Overheat Warning** (alerts when battery exceeds `42°C`).
- **One-tap JSON Export** directly to `Downloads/` for external analysis or backup.
- Bilingual **Arabic (RTL) / English (LTR)** OLED Dark Material 3 interface.

---

## 🔒 Privacy First (الخصوصية أولاً)

- **No `INTERNET` permission** in `AndroidManifest.xml` — the app is physically incapable of sending any byte off your phone.
- All telemetry is stored locally in SQLite inside the app's private sandbox.
- Zero third-party SDKs, zero analytics, zero ads.

---

## 🏗️ Architecture / هيكل المشروع

```text
BatteryGuard/
├── AndroidManifest.xml                       # Permissions, Foreground Service & BootReceiver
├── build.py                                  # Zero-Gradle Python build & ADB install script
├── assets/
│   └── index.html                            # Self-contained 5-tab OLED Dark SPA (RTL AR / EN)
├── res/
│   ├── drawable/ic_launcher.xml              # Vector adaptive icon
│   └── values/styles.xml                     # OLED dark theme (#0B0F17)
└── src/com/sa3d/batteryguard/
    ├── MainActivity.java                     # Fullscreen WebView host + AndroidBridge binding
    ├── BatteryMonitorService.java            # Low-overhead Foreground Service (START_STICKY)
    ├── BootReceiver.java                     # Auto-starts monitor after device reboot/update
    ├── BatteryDbHelper.java                  # SQLite database (samples & charge_sessions)
    └── BatteryDataBridge.java                # @JavascriptInterface -> Battery/Usage/NetworkStats APIs
```

### Why no Gradle?
Using `aapt2` + `javac` + `d8` + `zipalign` + `apksigner` directly via `build.py` keeps the compiled APK at **~44 KB**, builds in **under 3 seconds**, and requires zero gigabytes of Gradle/Maven caches.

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
The signed APK will be generated at `build/BatteryGuard.apk`.
*(On first run, if `BG_KEYSTORE` is not set, `build.py` automatically creates a local debug keystore at `build/debug.jks`, which is git-ignored.)*

### Build + Install via ADB (Recommended)
```bash
python build.py --install
```
This builds the APK, installs it on your connected Android device, grants Usage Access + Background execution, whitelists it from Doze, and launches it immediately.

---

## 📲 Manual Installation & Permissions

If installing the APK manually on your phone:

1. Install `BatteryGuard.apk`.
2. Grant **Usage Access** (required for App Drain & Per-App Network Usage):
   - **Settings → Apps → Special app access → Usage access → BatteryGuard → Allow**
3. *(Optional, via ADB from PC)* Grant all permissions in one shot:
   ```bash
   adb install -r -g BatteryGuard.apk
   adb shell appops set com.sa3d.batteryguard GET_USAGE_STATS allow
   adb shell appops set com.sa3d.batteryguard RUN_ANY_IN_BACKGROUND allow
   adb shell dumpsys deviceidle whitelist +com.sa3d.batteryguard
   ```

### 💡 Tip for Xiaomi / MIUI / HyperOS Users
You **do NOT need to keep the app open**. `BatteryMonitorService` runs silently in the background and restarts automatically after reboot, while Android OS tracks `NetworkStatsManager` and `UsageStatsManager` natively 24/7.

To ensure MIUI's aggressive battery killer never stops the background logger:
- **App Info → Autostart (`التشغيل التلقائي`) → ON**
- **App Info → Battery saver (`موفر البطارية`) → No restrictions (`بدون قيود`)**

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.
