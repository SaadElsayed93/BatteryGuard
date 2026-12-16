# BatteryGuard v1.2 ⚡🛡️

**Ultra-lightweight (~68 KB) Native Android Battery, App Drain & Network Usage Monitor — 100% Offline, Zero Trackers, Zero Gradle Bloat.**

تطبيق أندرويد خفيف جداً (**~68 كيلوبايت فقط**) لمراقبة استهلاك البطارية وصحتها، وتحليل استهلاك التطبيقات، وتتبع استهلاك الإنترنت (**Wi-Fi و Mobile Data**) والباقة اليومية والشهرية بدقة من نظام الأندرويد نفسه — **بدون إنترنت، بدون إعلانات، بدون أي سيرفرات خارجية**.

![Version](https://img.shields.io/badge/Version-1.2-10B981)
![Android](https://img.shields.io/badge/Android-8.0%2B%20(API%2026--34)-3DDC84?logo=android&logoColor=white)
![Size](https://img.shields.io/badge/APK%20Size-~68%20KB-0EA5E9)
![Offline](https://img.shields.io/badge/Privacy-100%25%20Offline%20(No%20INTERNET%20Permission)-10B981)
![License](https://img.shields.io/badge/License-MIT-F59E0B)

---

## 🚀 What's New in v1.2

- **🧠 Smart On-Device Insights Card (التشخيص الذكي):** Automatically highlights today's top data hog, top hidden background-data app, most used app, 24h thermal check, and 20–80% charging habit — 100% locally on-device.
- **🎯 Data Quota Guard (مراقب الباقة):** Visual progress bars for **Daily Mobile Data (MB)** & **Monthly Wi-Fi Quota (GB)** plus an automatic background notification when your daily Mobile Data limit is exceeded.
- **🕵️ Foreground vs. Background Network Split + Upload/BG Sorting:** Uses Android's `NetworkStats.Bucket.getState()` to expose silent background data usage (`BG`) right on app rows & inside the App Detail Bottom Sheet, with sort pills for **Total / Download ↓ / Upload ↑ / Background**.
- **📊 Dual-Mode History Chart & 24-Hour Drain Pattern:** Toggle between **`% / °C`** and **`W / mA`** curves with touch-scrubbing, plus a **24-hour drain bar profile** (`00h–23h`) showing peak drain hours.
- **⚡ Charger Benchmark & 20%–80% Battery Protection:** Live charging speed (`%/hr`), Turbo/Fast/Standard/Slow-Cable verdict, plus configurable **Low-Battery Reminder (20%)** alongside **Charge Limit Alarm (80%)**.
- **🎨 3 OLED Accent Themes & Instant Tab Caching:** Choose **Emerald**, **Sky Blue**, or **Violet** accent themes, compact status notification toggle, instant 30s tab caching, search clear (`×`) buttons, and a floating scroll-to-top button.

---

## ✨ Core Features / المميزات الرئيسية

### 1. ⚡ Live Battery Dashboard (اللوحة الرئيسية)
- Real-time **battery %**, **current (mA)**, **power (W)**, **voltage (V)**, **temperature (°C)**, **charging speed classification** (`Turbo / Fast / Standard / Slow Cable`), and **live charger benchmark strip**.
- **Live Wattage Sparkline**, **Real-Time Download/Upload Speed** (`TrafficStats`), and **Smart Insights**.
- Real kernel-backed **Deep Sleep %** (`SystemClock.elapsedRealtime()` vs `uptimeMillis()`).

### 2. 📈 History, Multi-Filter Analytics & Dual-Mode Charts (السجل والإحصائيات)
- WAL-mode SQLite logger (`BatteryMonitorService`) with 45-day retention and zero-loss DB migrations.
- Touch-scrubbing SVG chart (**`% / °C`** & **`W / mA`** modes) + Donut breakdown + **24-hour drain pattern**.
- Filters: `Since Unplug` / `Today` / `Yesterday` / `6h` / `24h` / `7d` / `30d` / `Custom`, plus mode/network/anomaly filters.

### 3. 🌐 Per-App Network Usage & Quota Guard (الإنترنت والباقة)
- Queries Android's native **`NetworkStatsManager`** 24/7 — accurate even when BatteryGuard is closed.
- Separate **Wi-Fi vs. Mobile Data** totals, **Download (↓) / Upload (↑)**, and **Foreground vs. Background** split.
- **Quota Guard** progress bars + sort by **Total / Download / Upload / Background**.
- Tap any app for a **Bottom Sheet** with full stats and a 1-tap shortcut to **Android App Info**.

### 4. 📱 Apps & Drain Analysis (استهلاك التطبيقات)
- Exact **`UsageEvents`** for short windows (`<= 24h`) and `UsageStatsManager` for multi-day windows (`7d` / `30d`), with 48px WebP icon caching.

### 5. 🛡️ Battery Health, Themes, Alerts & Export (الصحة والإعدادات)
- **AccuBattery-style effective capacity estimator (mAh & Health %)** from hardware `BATTERY_PROPERTY_CHARGE_COUNTER`.
- **3 OLED Themes**, **20%–80% Charge Alerts**, **Overheat Alert**, **Daily Mobile Quota Alert**, and **Compact Notification** toggle.
- Live diagnostic badges (`Monitor Running`, `Usage Access`, `Doze Exempt`) + 1-tap **MIUI Autostart** shortcut.
- One-tap **JSON & CSV export** to `Downloads/` via `MediaStore` (zero storage permissions needed).

---

## 🔒 Privacy First (الخصوصية أولاً)

- **No `INTERNET` permission** in `AndroidManifest.xml` — physically incapable of sending data off your phone.
- `android:usesCleartextTraffic="false"` and 100% local SQLite storage.
- Zero third-party SDKs, zero analytics, zero ads.

---

## 🛠️ Building from Source

```bash
python build.py            # Generates signed build/BatteryGuard.apk (~68 KB)
python build.py --install  # Builds, installs via ADB, grants permissions & launches
```

### Prerequisites
- **Python 3.8+**, **JDK 11+**, **Android SDK** (`platforms;android-34` + `build-tools;34.0.0`, set `ANDROID_HOME`).

---

## 📲 Installation & MIUI Background Tip

1. Install `BatteryGuard.apk` (signed with the same key as v1.0/v1.1 — updates cleanly without losing history).
2. Grant **Usage Access**: **Settings → Apps → Special app access → Usage access → BatteryGuard → Allow**.
3. **Xiaomi / MIUI / HyperOS:** Open **Health tab → MIUI Autostart** (`التشغيل التلقائي`) and set **Battery Saver → No restrictions** (`بدون قيود`).

---

## 👨‍💻 Developer / المطوّر

**Developed & Built by Eng. Saad Elsayed Saad — تم التطوير والتنفيذ بواسطة مهندس / سعد السيد سعد**

- 📞 **Phone / WhatsApp:** `01205019507`
- 🔵 **Facebook:** https://www.facebook.com/saadelsayedi

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.
