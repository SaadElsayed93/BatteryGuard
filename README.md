# BatteryGuard ⚡🛡️ — Android Monitor + Desktop Hub

**Ultra-lightweight (~118 KB) Native Android Battery, App Drain & Network/VPN Monitor + Standalone Windows Electron Desktop Hub — 100% Local LAN Privacy, Zero Cloud Servers, Zero Trackers, Zero Gradle Bloat.**

منظومة **BatteryGuard** المتكاملة لمراقبة البطارية واستهلاك الإنترنت والباقات لجميع أجهزة البيت:
- 📱 **تطبيق الأندرويد (`v1.4.1` — `~118 KB` فقط بدون Gradle):** يراقب البطارية وصحتها، واستهلاك التطبيقات، واستهلاك الإنترنت (**Wi-Fi و Mobile Data**) مع تتبع لحظي حقيقي لاستهلاك **الكونفيج (`Karing / V2Ray / VPN`) vs النت العادي**، وويدجتات OLED للشاشة الرئيسية، ومقارنة الأيام ودورات الشحن، وتحديث لاسلكي تلقائي (LAN OTA).
- 💻 **تطبيق الديسكتوب المستقل (`Desktop Hub v1.6.0` — Electron + مثبّت Windows `.exe`):** يربط كل موبايلات البيت على الواي فاي المحلي أو كابل USB + **رصد عميق لاستهلاك اللاب نفسه بالبايت لكل برنامج ولعبة وموقع (`YouTube / Facebook / TikTok / Steam / ألعاب`) وتصنيف** عبر Windows ETW الأصلي (حتى مع تشغيل الكونفيج `Karing`), مع **إدارة الباقات المزدوجة** (النت العادي + الكونفيج بتواريخ شحن منفصلة وضبط فوري للمتبقي من موقع الشركة)، وفلاتر **آخر ساعة / ساعتين / 6 ساعات / 12 ساعة / اليوم / أمس / 7 أيام / مخصص**، والتحكم عن بُعد في حدود النت وإرسال تحذيرات فورية لشاشات الموبايلات!

![Android Version](https://img.shields.io/badge/Android%20APK-v1.4.1%20(~118%20KB)-10B981?logo=android&logoColor=white)
![Desktop Hub](https://img.shields.io/badge/Desktop%20Hub-v1.6.0%20(Windows%20.exe)-38BDF8?logo=electron&logoColor=white)
![Android API](https://img.shields.io/badge/Android-8.0%2B%20(API%2026--34)-3DDC84)
![Privacy](https://img.shields.io/badge/Privacy-100%25%20Local%20LAN%20Only%20(No%20Cloud)-A78BFA)
![License](https://img.shields.io/badge/License-MIT-F59E0B)

---

## ✨ Highlights / أبرز المميزات

### 💻 BatteryGuard Desktop Hub (`v1.6.0` — Windows Electron App)
- **🔬 PC Deep Traffic Monitor — Every MB by App, Website & Category (NEW in v1.6.0):** Native zero-dependency Windows ETW probe (`Microsoft-Windows-Kernel-Network` + `Microsoft-Windows-DNS-Client`, ~35 KB `bg_net_probe.exe`) tracks **exact byte-level RX/TX for every Windows program & game** (`Chrome`, `Discord`, `Telegram`, `Steam`, `GameLoop/PUBG`, `VALORANT`, `IDM`, etc.), **every website/domain** (`youtube.com`, `facebook.com`, `tiktok.com`, `instagram.com`, `steampowered.com`, `chatgpt.com` — even resolving **Karing TUN Fake-IPs**!), and **7 visual categories** (`🎬 Video`, `📱 Social`, `🎮 Games`, `💬 Chat`, `📥 Downloads`, `🤖 AI/Dev`, `🌐 Browsing`), with optional 1-click Windows Auto-Start!
- **📦 Dual Package Manager (إدارة الباقات المزدوجة):** Track **Direct Home Internet** and **VPN/Config (`Karing / V2Ray`)** packages independently with separate **Recharge Dates**, **Package Sizes (GB)**, **Validity Days**, **Daily Burn Rate**, **Android `tun0+wlan0` double-count deduplication**, and **Grand Total Remaining GB**.
- **🎯 Instant ISP Balance Calibration (ضبط المتبقي من موقع الشركة):** Type the exact remaining GB shown on your ISP/Config website right now — Desktop Hub auto-calibrates and subtracts live consumption across the PC + all family phones in real time!
- **🖥️ Built-in Windows PC / Laptop Self-Monitor:** Tracks your own Windows PC's Wi-Fi/Ethernet and **VPN TUN adapters** (`Karing TUN`, `V2Ray`, `Wintun`, `WireGuard`, etc.) + laptop battery, right alongside all linked phones in the Leaderboard & Household Quota!
- **🏆 Multi-Phone Leaderboard & Rolling Hourly + Date Filters:** Name every device + assign an **Owner Name**, rank top consumers, and inspect any device's complete per-app (and PC per-website/category) usage across **1h**, **2h**, **6h**, **12h**, **Today**, **Yesterday**, **Last 7 Days**, **This Month**, or any **Custom Date Range**.
- **⚙️ Remote 4-Tier Quota Control & Instant `<1s` Push Warnings:** Toggle & push **Daily/Monthly Wi-Fi & Mobile limits** + send custom **Heads-Up Warning Notifications** directly to any phone screen in `< 1 second` over local Wi-Fi UDP (`:47832`) or USB!
- **🔗 Zero-Touch Home Auto-Link + USB ADB Sync & Installer:** Smart subnet matching across **2.4 GHz / 5 GHz / Ethernet LAN** (automatically ignores VPN/virtual adapters), **DHCP Auto-Reconnect**, optional 1-switch **Zero-Touch Auto-Link** (no PIN/IP typing), 1-click **Windows Firewall** helper, plus instant **USB ADB Sync & 1-Click APK Installer**.
- **🚀 Local Wi-Fi LAN OTA Updater:** Push new Android APK updates wirelessly to every linked phone in 1 click (SHA-256 verified) or load any custom `.apk` file.

---

### 📱 BatteryGuard Android App (`v1.4.1` — Pure Java, Zero Gradle)
- **🖼️ Stylish OLED Home-Screen Widgets (`4×2` Pro Card & `4×1` Mini Bar):** Live battery `%`, temp `°C`, wattage `W`, current `mA`, today's Wi-Fi & Mobile usage, billing-cycle quota bar, and tap-to-refresh.
- **🔒 Real-Time VPN/Config vs. Direct SQLite Ledger (`DB v3`):** Uses `ConnectivityManager.NetworkCallback` on `TRANSPORT_VPN` + real-time kernel `TrafficStats` to accurately split **Config ON (`Karing / V2Ray / HTTP Injector`)** vs. **Direct (VPN OFF)** traffic — completely solving Android 10+ `NetworkStatsService.migrateTun()` misattribution!
- **📊 Battery Drain Comparison (Days & Charge Cycles):** Side-by-side comparison of any 2 recorded days or 2 discharge cycles with dual-overlay SVG curves and green/red delta badges (`Total Drain`, `SoT`, `Screen-On/Standby Rates`, `Deep Sleep`, `Peak Temp`, and `Network Data`).
- **🎯 Flexible 4-Tier Data Quota Guard:** Toggleable **Daily Wi-Fi**, **Monthly Wi-Fi**, **Daily Mobile**, and **Monthly Mobile** quotas with customizable **Early Warning %** (e.g. 80% + 100%) and **Billing Renewal Day (1–28)** — editable right on the Network tab, Settings, or remotely from Desktop Hub.
- **🚀 Wireless LAN OTA Self-Updater:** Automatically pre-downloads signed updates over home Wi-Fi with SHA-256 verification, shows both an instant notification AND a persistent glowing **In-App Update Banner** if missed.
- **⚡ Deep Battery & Network Diagnostics:**
  - Live wattage sparkline, charger speed benchmark (`Turbo / Fast / Standard / Slow Cable`), **20%–80% battery health alerts**, overheat alarm, and **AccuBattery-style effective capacity (mAh & Health %)**.
  - Real kernel **Deep Sleep %**, dual-mode touch-scrubbing chart (`% / °C` & `W / mA`), 24-hour drain heatmap, Smart Insights, Foreground vs. Background network split, 3 OLED themes (`Emerald / Sky / Violet`), full **Arabic (RTL) & English (LTR)** UI, and 1-tap **JSON/CSV export** via `MediaStore`.

---

## 🔒 Privacy & Local-Only Security (الخصوصية أولاً)

- **Zero Cloud Servers / Zero Analytics / Zero Ads:** BatteryGuard NEVER connects to any external internet server.
- **Strict RFC1918 LAN Guard:** `LanSyncManager.isAllowedLocalHost()` physically blocks every public IP/domain and allows ONLY private local network addresses (`192.168.x.x`, `10.x.x.x`, `172.16-31.x.x`, and `127.0.0.1` for USB `adb reverse`).
- **Local-Subnet Firewall Rule:** `Open_Firewall.bat` restricts inbound Desktop Hub ports (`47830 TCP` & `47831 UDP`) strictly to `remoteip=localsubnet`.
- **Authenticated Pairing & SHA-256 OTA:** Every phone uses a per-device auth token, and LAN OTA APKs are verified by SHA-256 + identical APK signing certificate before install.

---

## 🛠️ Building from Source

### 1. Android APK (Zero Gradle — ~5 seconds!)
```powershell
python build.py            # Outputs dist/BatteryGuard-v<ver>.apk + dist/BatteryGuard.apk + dist/apk_meta.json
python build.py --install  # Builds, installs over USB ADB, grants UsageStats/Background/Doze & launches
```
**Prerequisites:** Python 3.8+, JDK 11+, Android SDK (`platforms;android-34` + `build-tools;34.0.0`).

### 2. Windows Desktop Hub (Electron + NSIS `.exe` Installer)
```powershell
cd desktop
npm install
npm start          # Launch Desktop Hub in dev mode
npm run build:win  # Builds standalone Windows installer -> dist/BatteryGuard-Desktop-Hub-Setup-<ver>.exe
```
> **Windows Firewall Note:** If your home Wi-Fi is marked `Public` on Windows, run **[Open_Firewall.bat](Open_Firewall.bat)** as Administrator once (or click **Open Firewall** inside the Desktop Hub Connect tab) so phones on 2.4 GHz / 5 GHz / LAN can sync automatically.

---

## 📲 Quick Setup for Home Phones

1. Install **`BatteryGuard-Desktop-Hub-Setup-1.5.1.exe`** on your Windows PC and open it.
2. Run **`Open_Firewall.bat`** once (Run as Administrator) and keep **Zero-Touch Auto-Link** ON while connecting family phones.
3. Install **`BatteryGuard-v1.4.1.apk`** on each Android phone, grant **Usage Access** (`الوصول للاستخدام`), and enable **Autostart / No Battery Restrictions** on Xiaomi/MIUI.
4. Phones automatically appear in Desktop Hub over home Wi-Fi! Name each phone, assign its owner, configure your **Direct & Config Recharge Dates / Remaining GB**, then switch **Auto-Link OFF** for extra security.

---

## 📜 Release History

- **`v1.5.1` (Desktop Hub):** Live ISP **Remaining-GB Calibration** on both Direct & Config packages (`841f45b`).
- **`v1.5.0` (Desktop Hub):** **Dual Package Manager** (separate Direct Internet & VPN/Config recharge dates, sizes, validity, daily burn rate, grand total remaining) + automatic 90-day `daily_ledger` (`8e9a971`).
- **`v1.4.2` (Desktop Hub):** **Sync All Now** button, owner-first sidebar cards & dark OLED scrollbars (`ba24f95`).
- **`v1.4.0`–`v1.4.1`:** **Local Wi-Fi LAN OTA Self-Updater** (`ApkFileProvider` + `OtaUpdater`, SHA-256 verification, push notification + persistent in-app Update banner, dynamic Desktop version labels, versioned APK output `BatteryGuard-v<ver>.apk`).
- **`v1.3.0`–`v1.3.2`:** OLED Home-Screen Widgets (`4×2` & `4×1`), Battery Drain Comparison (Days & Charge Cycles), 4-Tier Toggleable Data Quotas, Real-Time SQLite v3 **VPN/Config vs. Direct** ledger, **Electron Desktop Hub** with Windows PC Self-Monitor, 14-day per-app date filters, and instant `<1s` Wi-Fi UDP + USB push alerts.
- **`v1.2.0`:** Smart Insights, Data Quota Guard, FG/BG network split, dual-mode `W / mA` chart, 24h drain pattern, 20%–80% alerts, 3 OLED themes & Developer Contact card.
- **`v1.1.0`:** Async `ExecutorService`, WAL SQLite v2, real kernel Deep Sleep, `UsageEvents`, WebP icons, touch-scrubbing chart, App Detail Bottom Sheet, AR/EN i18n & `MediaStore` JSON/CSV export.
- **`v1.0.0`:** Initial ultra-lightweight (~44 KB) 5-tab Battery, App Drain & Network Usage monitor.

---

## 👨‍💻 Developer / المطوّر

**Developed & Built by Eng. Saad Elsayed Saad — تم التطوير والتنفيذ بواسطة مهندس / سعد السيد سعد**

- 📞 **Phone / WhatsApp:** `01205019507`
- 🔵 **Facebook:** https://www.facebook.com/saadelsayedi

---

## 📄 License

Distributed under the **MIT License**. See [LICENSE](LICENSE) for details.
