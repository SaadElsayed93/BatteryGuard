let state = null;
let currentView = 'overview';
let selectedDeviceId = null;
let lbSort = 'month_wifi';
let devAppPeriod = 'today';
let devAppFrom = '';
let devAppTo = '';
let devAppSort = 'total';
let devAppSearch = '';
let pcDeepTab = 'apps'; // 'apps' | 'sites' | 'cats' | 'adapters'
let pcProbeBusy = false;
let lang = 'ar';

const PC_CAT_META = {
  video:     { icon: '🎬', ar: 'فيديوهات وستريمنج', en: 'Video & Streaming', col: '#F43F5E' },
  social:    { icon: '📱', ar: 'سوشيال ميديا',       en: 'Social Media',      col: '#38BDF8' },
  games:     { icon: '🎮', ar: 'ألعاب ومحاكيات',     en: 'Games & Emulators', col: '#A78BFA' },
  chat:      { icon: '💬', ar: 'شات ومكالمات',       en: 'Chat & Calls',      col: '#10B981' },
  downloads: { icon: '📥', ar: 'تحميل وتحديثات',     en: 'Downloads & OS',    col: '#F59E0B' },
  dev_ai:    { icon: '🤖', ar: 'ذكاء اصطناعي وبرمجة', en: 'AI & Development',  col: '#2DD4BF' },
  browsing:  { icon: '🌐', ar: 'تصفح ومواقع أخرى',   en: 'Web & Browsing',    col: '#94A3B8' }
};

function catBadgeHtml(cat) {
  const m = PC_CAT_META[cat] || PC_CAT_META.browsing;
  return `<span class="badge muted" style="border:1px solid ${m.col}44;color:${m.col};background:${m.col}16;font-size:10.5px;padding:2px 7px;">${m.icon} ${lang==='en'?m.en:m.ar}</span>`;
}

const DEVICE_COLORS = ['#38BDF8', '#10B981', '#F59E0B', '#A78BFA', '#F43F5E', '#2DD4BF', '#FB923C', '#818CF8'];

const I18N = {
  ar: {
    sb_sub: 'مركز مراقبة إنترنت وبطارية الموبايلات',
    lan_active: 'السيرفر المحلي نشط',
    pair_pin: 'كود الربط (PIN)',
    nav_overview: 'ملخص الشبكة والباقة',
    nav_connect: 'ربط موبايل (Wi-Fi / USB)',
    nav_alerts: 'التنبيهات والتقارير',
    linked_devices: 'الأجهزة المرتبطة (اللاب + الموبايلات)',
    btn_sync_all: '🔄 تحديث الكل الآن',
    all_vpn_title: '🔒 استهلاك الكونفيج (Karing / V2Ray / VPN) vs 🌐 النت العادي — كل الأجهزة (بما فيها اللاب)',
    btn_add_phone: '+ ربط موبايل جديد',
    btn_csv: 'تصدير CSV',
    btn_json: 'تصدير JSON',
    hh_title: 'باقة الإنترنت المنزلية الإجمالية (كل الموبايلات معاً)',
    hh_edit_btn: '⚙ تعديل الباقة الإجمالية',
    hh_month_gb: 'حد الباقة الشهري (GB)',
    hh_daily_gb: 'حد يومي للبيت (GB)',
    warn_pct_lbl: 'نسبة التحذير (%)',
    bill_day_lbl: 'يوم تجديد الباقة (1–28)',
    save_hh_btn: 'حفظ إعدادات باقة البيت ✓',
    kpi_wifi_month: 'إجمالي Wi-Fi هذا الشهر',
    kpi_wifi_today: 'إجمالي Wi-Fi اليوم',
    kpi_mob_month: 'إجمالي داتا الموبايل (الشهر)',
    kpi_top_user: 'أكثر موبايل استهلاكاً',
    lb_title: '🏆 ترتيب أكثر الموبايلات استهلاكاً للإنترنت',
    lbs_mw: 'Wi-Fi الشهر', lbs_tw: 'Wi-Fi اليوم', lbs_cfg: '🔒 شحنة الكونفيج', lbs_dir: '🌐 شحنة العادي', lbs_mm: 'داتا الشهر', lbs_all: 'الإجمالي',
    chart_7d_all: 'استهلاك كل الموبايلات خلال آخر 7 أيام',
    wifi_pair_title: '📶 الربط اللاسلكي عبر Wi-Fi / LAN المنزل (تلقائي)',
    wifi_pair_desc: 'الموبايل والكمبيوتر لازم يكونوا على نفس الراوتر (2.4 GHz أو 5 GHz أو كابل LAN). الموبايل هيلقط الكمبيوتر تلقائياً بدون كتابة IP!',
    autolink_title: '⚡ الربط التلقائي لموبايلات البيت (بدون PIN أو IP)',
    autolink_desc: 'أي موبايل عليه BatteryGuard يدخل واي فاي البيت هيتربط ويظهر هنا أوتوماتيك! اقفله بعد ما تربط كل موبايلات البيت.',
    btn_fw: 'فتح البورت في الجدار الناري ↻',
    copy_pin: 'نسخ الكود', regen_pin: 'توليد كود جديد ↻',
    lan_addrs: 'عناوين الكمبيوتر على الشبكة المحلية:',
    usb_title: '🔌 السحب الفوري والتثبيت عبر كابل USB',
    usb_scan: 'تحديث أجهزة USB ↻',
    usb_desc: 'وصّل أي موبايل بكابل USB (مع تفعيل USB Debugging) عشان تسحب استهلاكه فورًا وتبعت له حدود الباقة الجديدة في ثانية واحدة — أو تثبّت عليه تطبيق BatteryGuard v1.3 بضغطة واحدة!',
    alerts_log_title: '🔔 سجل تحذيرات وتنبيهات الباقة',
    clear_alerts: 'مسح السجل',
    dev_title: 'عن المطوّر — BatteryGuard Desktop Hub v1.4',
    ota_card_title: '🚀 التحديث اللاسلكي لكل الموبايلات (Wi-Fi LAN OTA)',
    ota_card_desc: 'ابعت أحدث نسخة من BatteryGuard لكل الموبايلات المرتبطة في البيت عبر الواي فاي بضغطة واحدة! الموبايل هيحمّلها أوتوماتيك ويطلعله إشعار فوري + شريط تحديث دائم جوا التطبيق نفسه لو نسي يضغط على الإشعار.',
    btn_ota_all: '🚀 إرسال التحديث لكل الموبايلات الآن',
    btn_ota_pick: '📂 اختيار ملف APK جديد...',
    pkg_mgr_title: '📦 إدارة الباقات ومواعيد الشحن (النت العادي + الكونفيج)',
    pkg_edit_btn: '⚙ تعديل تاريخ وحجم الباقات',
    pkg_dir_hdr: '🌐 باقة النت العادي (الراوتر / Direct)',
    pkg_cfg_hdr: '🔒 باقة الكونفيج (Karing / V2Ray / VPN)',
    pkg_start_lbl: 'تاريخ شحن الباقة',
    pkg_cfg_start_lbl: 'تاريخ شحن الكونفيج',
    pkg_gb_lbl: 'حجم الباقة (GB)',
    pkg_days_lbl: 'المدة (يوم)',
    pkg_init_lbl: 'مستهلك مسبقاً (GB)',
    pkg_dir_mode_lbl: 'طريقة حساب استهلاك النت العادي',
    pkg_mode_direct: 'النت العادي فقط (بدون الكونفيج)',
    pkg_mode_all: 'كل استهلاك الـ Wi-Fi (العادي + الكونفيج)',
    pkg_cfg_hint: 'بيتحسب تلقائياً من استهلاك الكونفيج على اللاب + كل الموبايلات بداية من تاريخ شحنه.',
    pkg_save_btn: 'حفظ إعدادات الباقات ✓',
    cancel_btn: 'إلغاء'
  },
  en: {
    sb_sub: 'Multi-Phone Network & Battery Hub',
    lan_active: 'Local LAN Server Active',
    pair_pin: 'Pairing PIN',
    nav_overview: 'Network & Quota Overview',
    nav_connect: 'Connect Phone (Wi-Fi / USB)',
    nav_alerts: 'Alerts & Reports',
    linked_devices: 'Linked Devices (PC + Phones)',
    btn_sync_all: '🔄 Sync All Now',
    all_vpn_title: '🔒 VPN / Config (Karing / V2Ray) vs 🌐 Direct — All Devices (Incl. PC)',
    btn_add_phone: '+ Pair New Phone',
    btn_csv: 'Export CSV',
    btn_json: 'Export JSON',
    hh_title: 'Shared Household Wi-Fi Package (All Phones Combined)',
    hh_edit_btn: '⚙ Edit Household Quota',
    hh_month_gb: 'Monthly Package (GB)',
    hh_daily_gb: 'Household Daily Cap (GB)',
    warn_pct_lbl: 'Warning Threshold (%)',
    bill_day_lbl: 'Billing Renewal Day (1–28)',
    save_hh_btn: 'Save Household Quota ✓',
    kpi_wifi_month: 'Combined Wi-Fi (Month)',
    kpi_wifi_today: 'Combined Wi-Fi (Today)',
    kpi_mob_month: 'Combined Mobile (Month)',
    kpi_top_user: 'Top Consumer Phone',
    lb_title: '🏆 Phone Usage Leaderboard',
    lbs_mw: 'Month Wi-Fi', lbs_tw: 'Today Wi-Fi', lbs_mm: 'Month Mobile', lbs_all: 'Grand Total',
    chart_7d_all: 'Combined 7-Day Usage (All Phones)',
    wifi_pair_title: '📶 Wireless Home Wi-Fi / LAN Pairing (Auto-Discover)',
    wifi_pair_desc: 'Keep your phone and PC on the same home router (2.4GHz, 5GHz, or Ethernet LAN). BatteryGuard auto-discovers this PC even if its IP changes!',
    autolink_title: '⚡ Zero-Touch Home Auto-Link (No PIN / IP Needed)',
    autolink_desc: 'Any home phone running BatteryGuard on your Wi-Fi links automatically! Turn OFF after your family phones are linked.',
    btn_fw: 'Allow in Windows Firewall ↻',
    copy_pin: 'Copy PIN', regen_pin: 'Regenerate PIN ↻',
    lan_addrs: 'PC Local Network Addresses:',
    usb_title: '🔌 Instant USB Cable Sync & APK Installer',
    usb_scan: 'Scan USB Devices ↻',
    usb_desc: 'Connect any Android phone via USB (with USB Debugging) to pull full network stats & push quota limits instantly — or install BatteryGuard v1.3 APK in 1 click!',
    alerts_log_title: '🔔 Quota Warnings & Alert History',
    clear_alerts: 'Clear Log',
    dev_title: 'About Developer — BatteryGuard Desktop Hub v1.4',
    ota_card_title: '🚀 Wireless LAN OTA Update (All Linked Phones)',
    ota_card_desc: 'Push the latest BatteryGuard APK to every linked home phone over Wi-Fi in 1 click! Phones pre-download automatically and show both an instant notification and a persistent in-app Update banner.',
    btn_ota_all: '🚀 Push Update to All Phones Now',
    btn_ota_pick: '📂 Pick Custom APK File...',
    pkg_mgr_title: '📦 Dual Package Manager (Direct Internet + VPN Config)',
    pkg_edit_btn: '⚙ Edit Recharge Dates & Quotas',
    pkg_dir_hdr: '🌐 Direct Internet Package (Router / Regular)',
    pkg_cfg_hdr: '🔒 Config / VPN Package (Karing / V2Ray)',
    pkg_start_lbl: 'Recharge Date',
    pkg_cfg_start_lbl: 'Config Recharge Date',
    pkg_gb_lbl: 'Package Size (GB)',
    pkg_days_lbl: 'Validity (Days)',
    pkg_init_lbl: 'Pre-used Offset (GB)',
    pkg_dir_mode_lbl: 'Direct Package Counting Mode',
    pkg_mode_direct: 'Direct Traffic Only (Excl. VPN Config)',
    pkg_mode_all: 'All Wi-Fi Traffic (Direct + Config)',
    pkg_cfg_hint: 'Automatically sums VPN/Config traffic across PC + all linked phones since its recharge date.',
    pkg_save_btn: 'Save Package Settings ✓',
    cancel_btn: 'Cancel'
  }
};

function t(k) { return (I18N[lang] && I18N[lang][k]) || I18N.ar[k] || k; }
function esc(s) {
  return String(s == null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}
function fmtBytes(b) {
  if (!b || b <= 0) return '0 B';
  if (b >= 1073741824) return (b / 1073741824).toFixed(2) + ' GB';
  if (b >= 1048576) return (b / 1048576).toFixed(1) + ' MB';
  if (b >= 1024) return (b / 1024).toFixed(0) + ' KB';
  return b + ' B';
}
function fmtAgo(ts) {
  if (!ts) return '--';
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return lang === 'en' ? 'Just now' : 'الآن';
  if (diff < 3600) return Math.floor(diff / 60) + (lang === 'en' ? 'm ago' : ' د');
  if (diff < 86400) return Math.floor(diff / 3600) + (lang === 'en' ? 'h ago' : ' س');
  return new Date(ts).toLocaleDateString();
}
function toast(msg) {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(window._tt);
  window._tt = setTimeout(() => el.style.display = 'none', 3000);
}

function applyI18n() {
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';
  document.getElementById('btnLang').textContent = lang === 'ar' ? 'EN' : 'عربي';
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const k = el.getAttribute('data-i18n');
    if (I18N[lang][k] !== undefined) el.textContent = I18N[lang][k];
  });
}

function toggleLang() {
  lang = lang === 'ar' ? 'en' : 'ar';
  bgHub.updateHub({ lang });
  applyI18n();
  renderAll();
}

function setHubTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  bgHub.updateHub({ theme });
}

function switchView(v, devId = null) {
  currentView = v;
  if (devId) selectedDeviceId = devId;
  document.querySelectorAll('.view').forEach(el => el.classList.remove('active'));
  document.getElementById('view-' + v).classList.add('active');
  document.querySelectorAll('.nav-btn').forEach(b => b.classList.remove('active'));
  const nb = document.getElementById('nav-' + v);
  if (nb) nb.classList.add('active');

  if (v === 'overview') document.getElementById('topTitle').textContent = t('nav_overview');
  else if (v === 'connect') {
    document.getElementById('topTitle').textContent = t('nav_connect');
    refreshUsbDevices();
    refreshFirewallStatus();
  } else if (v === 'alerts') document.getElementById('topTitle').textContent = t('nav_alerts');
  else if (v === 'device' && state && state.devices[selectedDeviceId]) {
    const d = state.devices[selectedDeviceId];
    document.getElementById('topTitle').textContent = `${d.alias}${d.owner ? ' — ' + d.owner : ''}`;
  }
  renderSidebarDevices();
  renderAll();
}

function getDevicesArray() {
  if (!state || !state.devices) return [];
  return Object.values(state.devices);
}

function currentApkVer() {
  return (state && state.ota_apk && state.ota_apk.versionName) ? state.ota_apk.versionName : '1.4.1';
}

function renderDynamicVersionTexts() {
  const apkV = currentApkVer();
  const hubV = (state && state.app_version) || apkV;
  const pill = document.getElementById('sbVerPill');
  if (pill) pill.textContent = 'Hub v' + hubV;
  const usbDesc = document.getElementById('usbDescTxt');
  if (usbDesc) {
    usbDesc.textContent = lang === 'en'
      ? `Connect any Android phone via USB (with USB Debugging) to pull full network stats & push quota limits instantly — or install BatteryGuard v${apkV} APK in 1 click!`
      : `وصّل أي موبايل بكابل USB (مع تفعيل USB Debugging) عشان تسحب استهلاكه فورًا وتبعت له حدود الباقة الجديدة في ثانية واحدة — أو تثبّت عليه تطبيق BatteryGuard v${apkV} بضغطة واحدة!`;
  }
  const devHdr = document.querySelector('[data-i18n="dev_title"]');
  if (devHdr) {
    devHdr.textContent = lang === 'en'
      ? `About Developer — BatteryGuard Desktop Hub v${hubV}`
      : `عن المطوّر — BatteryGuard Desktop Hub v${hubV}`;
  }
}

function renderAll() {
  if (!state) return;
  if (state.app_version) {
    document.title = `BatteryGuard Desktop Hub v${state.app_version}`;
  }
  applyAppearance();
  renderDynamicVersionTexts();
  const hub = state.hub || {};
  const ips = state.lan_ips || [];
  document.getElementById('sbPort').textContent = ':' + (hub.port || 47830);
  document.getElementById('sbIp').textContent = ips.length ? ips[0].ip : '127.0.0.1';
  document.getElementById('sbPin').textContent = hub.pin || '------';
  document.getElementById('bigPin').textContent = hub.pin || '------';
  const alEl = document.getElementById('hubAutoLink');
  if (alEl) alEl.checked = !!hub.auto_link;

  const alertBadge = document.getElementById('navAlertCnt');
  const aCnt = (state.alerts || []).length;
  alertBadge.style.display = aCnt > 0 ? 'inline-flex' : 'none';
  alertBadge.textContent = aCnt;

  renderSidebarDevices();
  renderLanIps();
  renderOtaCardMeta();
  if (currentView === 'overview') renderOverview();
  else if (currentView === 'device') renderDeviceInspector();
  else if (currentView === 'alerts') renderAlerts();
}

function renderSidebarDevices() {
  const devs = getDevicesArray().sort((a, b) => ((b.network?.month?.wifi_total) || 0) - ((a.network?.month?.wifi_total) || 0));
  document.getElementById('sbDevCnt').textContent = devs.length;
  const wrap = document.getElementById('sbDevicesList');
  if (!devs.length) {
    wrap.innerHTML = `<div style="text-align:center;color:var(--muted);font-size:12px;padding:18px 8px;">${lang==='en'?'No phones linked yet. Click "Pair New Phone" to start!':'لسه مفيش موبايلات مربوطة — اضغط "ربط موبايل جديد" للبدء!'}</div>`;
    return;
  }
  wrap.innerHTML = devs.map((d, idx) => {
    const col = DEVICE_COLORS[idx % DEVICE_COLORS.length];
    const online = d.is_pc || (Date.now() - (d.last_seen || 0)) < 20 * 60 * 1000;
    const mWifi = d.network?.month?.wifi_total || 0;
    const tWifi = todayWifiOf(d);
    const lvl = d.battery?.level ?? '--';
    const ico = d.is_pc ? '💻' : '📱';
    const mainTitle = (d.owner && d.owner.trim()) ? d.owner.trim() : d.alias;
    const subModel = d.is_pc ? (d.alias || d.model || 'Windows PC') : (d.model || d.alias || '');
    const vpnTag = d.network?.vpn_active ? `<span class="badge purple" style="font-size:9.5px;padding:1px 6px;">🔒 VPN</span>` : '';
    const latestCode = (state?.ota_apk?.versionCode) || 0;
    const isOutdated = !d.is_pc && latestCode > 0 && (d.app_code || 0) < latestCode;
    const verTag = d.is_pc ? '' : `<span class="badge ${isOutdated ? 'amber' : 'green'}" style="font-size:9.5px;padding:1px 5px;" title="${isOutdated ? 'تحديث متاح' : 'أحدث نسخة'}">v${esc(d.app_ver || '1.3')}${isOutdated ? ' ⬆' : ' ✓'}</span>`;
    const active = (currentView === 'device' && selectedDeviceId === d.device_id) ? 'active' : '';
    const agoTxt = d.is_pc ? (lang==='en'?'Live PC':'مباشر الآن') : (lang==='en' ? `Synced ${fmtAgo(d.last_seen)}` : `تحديث: ${fmtAgo(d.last_seen)}`);
    return `<div class="dev-item ${active}" onclick="switchView('device','${esc(d.device_id)}')">
      <div class="dev-item-top">
        <div style="display:flex;align-items:center;gap:6px;min-width:0;flex:1;">
          <span style="width:8px;height:8px;border-radius:50%;background:${col};flex-shrink:0;"></span>
          <span class="dev-item-name">${ico} ${esc(mainTitle)}</span>
        </div>
        <div style="display:flex;align-items:center;gap:4px;flex-shrink:0;">${verTag}${vpnTag}<span class="badge ${online?'green':'muted'}" style="font-size:10px;padding:1px 7px;">${lvl}%</span></div>
      </div>
      <div class="dev-item-meta">
        <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:145px;">${esc(subModel)}</span>
        <span class="num" style="color:#7DD3FC;font-size:12px;">${fmtBytes(mWifi)}</span>
      </div>
      <div class="dev-item-meta" style="font-size:10.5px;">
        <span>${lang==='en'?'Today: ':'اليوم: '}<strong class="num" style="color:var(--text);">${fmtBytes(tWifi)}</strong></span>
        <span>${agoTxt}</span>
      </div>
    </div>`;
  }).join('');
}

/* ===== DUAL PACKAGE MANAGER (DIRECT INTERNET + VPN CONFIG) ===== */
function localTodayStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
function isSyncedToday(d) {
  if (!d) return false;
  if (d.is_pc) return true;
  if (!d.last_seen) return false;
  const dt = new Date(d.last_seen);
  const dk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  return dk === localTodayStr();
}
function todayWifiOf(d) { return isSyncedToday(d) ? (d?.network?.today?.wifi_total || 0) : 0; }
function todayMobOf(d)  { return isSyncedToday(d) ? (d?.network?.today?.mob_total || 0) : 0; }

function addDaysStr(dateStr, days) {
  const p = String(dateStr || localTodayStr()).split('-').map(Number);
  const dt = new Date(p[0], (p[1] || 1) - 1, p[2] || 1);
  dt.setDate(dt.getDate() + (Number(days) || 30));
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function daysBetween(startStr, endStr) {
  const a = new Date(startStr + 'T00:00:00');
  const b = new Date(endStr + 'T00:00:00');
  return Math.round((b - a) / 86400000);
}

function togglePkgEdit() {
  const p = document.getElementById('pkgEditPanel');
  p.style.display = p.style.display === 'none' ? 'block' : 'none';
}

async function savePackages(closePanel = false) {
  const patch = {
    direct: {
      enabled: document.getElementById('pkDirEn').checked,
      start_date: document.getElementById('pkDirStart').value || localTodayStr(),
      quota_gb: parseFloat(document.getElementById('pkDirGb').value || '250'),
      duration_days: parseInt(document.getElementById('pkDirDays').value || '30', 10),
      initial_used_gb: parseFloat(document.getElementById('pkDirInit').value || '0'),
      warn_pct: parseInt(document.getElementById('pkDirWarn').value || '80', 10),
      include_vpn: document.getElementById('pkDirIncVpn').value === '1'
    },
    config: {
      enabled: document.getElementById('pkCfgEn').checked,
      start_date: document.getElementById('pkCfgStart').value || localTodayStr(),
      quota_gb: parseFloat(document.getElementById('pkCfgGb').value || '200'),
      duration_days: parseInt(document.getElementById('pkCfgDays').value || '30', 10),
      initial_used_gb: parseFloat(document.getElementById('pkCfgInit').value || '0'),
      warn_pct: parseInt(document.getElementById('pkCfgWarn').value || '80', 10)
    }
  };
  await bgHub.updatePackages(patch);
  if (closePanel) document.getElementById('pkgEditPanel').style.display = 'none';
  toast(lang === 'en' ? 'Package recharge dates & quotas saved ✓' : 'تم حفظ مواعيد وحجم الباقات بنجاح ✓');
}

async function rechargePackageToday(kind) {
  const lbl = kind === 'config'
    ? (lang === 'en' ? 'Reset Config/VPN package start date to TODAY and offset to 0?' : 'هل شحنت باقة الكونفيج النهاردة؟ سيتم ضبط تاريخ البداية لليوم وتصفير المستهلك المسبق.')
    : (lang === 'en' ? 'Reset Direct Internet package start date to TODAY and offset to 0?' : 'هل شحنت باقة النت العادي النهاردة؟ سيتم ضبط تاريخ البداية لليوم وتصفير المستهلك المسبق.');
  if (!confirm(lbl)) return;
  await bgHub.updatePackages({
    [kind]: { start_date: localTodayStr(), initial_used_gb: 0, calibrated_at: 0, enabled: true }
  });
  toast(lang === 'en' ? 'Package renewed from today ✓' : 'تم تجديد الباقة من النهاردة بنجاح ✓');
}

async function calibratePackageRemaining(kind) {
  const inp = document.getElementById('calRem_' + kind);
  if (!inp) return;
  const remGb = parseFloat(inp.value);
  if (isNaN(remGb) || remGb < 0) {
    toast(lang === 'en' ? 'Enter a valid remaining GB number' : 'اكتب عدد الجيجات المتبقية بشكل صحيح');
    return;
  }
  const devs = getDevicesArray();
  const pkgs = (state && state.packages) || {};
  const pkg = pkgs[kind] || { quota_gb: 200, start_date: localTodayStr(), duration_days: 30 };
  let quotaGb = Number(pkg.quota_gb) || 200;
  // If user enters remaining GB larger than current quota_gb, expand quota_gb automatically or cap cleanly
  if (remGb > quotaGb) quotaGb = Math.ceil(remGb);
  const u = computePackageUsage(devs, { ...pkg, quota_gb: quotaGb }, kind);
  const trackedGb = u.trackedBytes / 1073741824;
  const targetUsedGb = Math.max(0, quotaGb - remGb);
  const offsetGb = Number((targetUsedGb - trackedGb).toFixed(4));

  await bgHub.updatePackages({
    [kind]: {
      enabled: true,
      quota_gb: quotaGb,
      initial_used_gb: offsetGb,
      calibrated_at: Date.now()
    }
  });
  inp.value = '';
  toast(lang === 'en'
    ? `Synced remaining balance to ${remGb.toFixed(2)} GB ✓`
    : `تم ضبط الرصيد المتبقي الآن على ${remGb.toFixed(2)} GB — سيُخصم تلقائياً مع كل استخدام ✓`);
}

function computePackageUsage(devs, pkg, kind) {
  const today = localTodayStr();
  const start = pkg.start_date || today;
  const endDate = addDaysStr(start, pkg.duration_days || 30);
  const elapsedDays = Math.max(1, daysBetween(start, today) + 1);
  const daysLeft = Math.max(0, daysBetween(today, endDate));
  const quotaBytes = Math.max(1, (Number(pkg.quota_gb) || 100) * 1073741824);
  const initBytes = (Number(pkg.initial_used_gb) || 0) * 1073741824;

  const perDevice = [];
  let trackedBytes = 0;
  for (const d of devs) {
    let devBytes = 0;
    const ledger = d.daily_ledger || {};
    for (const [dk, row] of Object.entries(ledger)) {
      if (dk < start || dk > today) continue;
      if (kind === 'config') {
        devBytes += row.vpn || 0;
      } else {
        devBytes += pkg.include_vpn ? (row.wifi || 0) : (row.direct || 0);
      }
    }
    trackedBytes += devBytes;
    if (devBytes > 0) {
      perDevice.push({
        id: d.device_id,
        name: (d.owner && d.owner.trim()) ? d.owner.trim() : d.alias,
        is_pc: !!d.is_pc,
        bytes: devBytes
      });
    }
  }
  perDevice.sort((a, b) => b.bytes - a.bytes);

  const totalUsed = Math.max(0, trackedBytes + initBytes);
  const remaining = Math.max(0, quotaBytes - totalUsed);
  const pct = Math.min(100, (totalUsed * 100) / quotaBytes);
  const avgDaily = totalUsed / elapsedDays;

  // Smart ISP-first Forecast (includes guests & unlinked devices on the router!)
  // Priority 1: Real My WE balance drop rate across >= 12 hours of snapshots
  // Priority 2: Overall ISP-calibrated daily average (totalUsed / elapsedDays, which already includes all guests!)
  let ispDaily = avgDaily;
  const hist = Array.isArray(pkg.mywe_history) ? pkg.mywe_history : [];
  if (hist.length >= 2) {
    const newest = hist[hist.length - 1];
    // Find an older reading at least 12 hours earlier (preferring up to 7 days back)
    let older = null;
    for (let i = hist.length - 2; i >= 0; i--) {
      const spanHrs = (newest.ts - hist[i].ts) / 3600000;
      if (spanHrs >= 12 && hist[i].rem_gb >= newest.rem_gb) {
        older = hist[i];
        if (spanHrs >= 24 * 3) break;
      }
    }
    if (older) {
      const spanDays = Math.max(0.5, (newest.ts - older.ts) / 86400000);
      const droppedBytes = Math.max(0, (older.rem_gb - newest.rem_gb) * 1073741824);
      if (droppedBytes > 1048576) ispDaily = droppedBytes / spanDays;
    }
  }
  const burnRate = ispDaily > 1048576 ? ispDaily : avgDaily;
  const estDaysLeft = burnRate > 1048576 ? Math.floor(remaining / burnRate) : daysLeft;
  const estEndDate = addDaysStr(today, estDaysLeft);
  const safeDaily = remaining / Math.max(1, daysLeft);
  const projectedLeft = Math.max(0, remaining - burnRate * daysLeft);
  const willRunOutEarly = burnRate > 1048576 && daysLeft > 0 && estDaysLeft < daysLeft;

  return {
    start, endDate, elapsedDays, daysLeft,
    quotaBytes, initBytes, trackedBytes, totalUsed, remaining, pct,
    avgDaily: burnRate, recentDaily: burnRate, estDaysLeft, estEndDate, safeDaily, projectedLeft, willRunOutEarly,
    perDevice
  };
}

function renderDualPackages(devs) {
  const pkgs = (state && state.packages) || {};
  const dir = pkgs.direct || { enabled: true, start_date: localTodayStr(), duration_days: 30, quota_gb: 250, initial_used_gb: 0, warn_pct: 80, include_vpn: false };
  const cfg = pkgs.config || { enabled: true, start_date: localTodayStr(), duration_days: 30, quota_gb: 200, initial_used_gb: 0, warn_pct: 80 };

  // Populate editor inputs (only when editor is closed so typing isn't interrupted)
  const ed = document.getElementById('pkgEditPanel');
  if (ed && ed.style.display === 'none') {
    document.getElementById('pkDirEn').checked = !!dir.enabled;
    document.getElementById('pkDirStart').value = dir.start_date || localTodayStr();
    document.getElementById('pkDirGb').value = dir.quota_gb || 250;
    document.getElementById('pkDirDays').value = dir.duration_days || 30;
    document.getElementById('pkDirInit').value = dir.initial_used_gb || 0;
    document.getElementById('pkDirWarn').value = dir.warn_pct || 80;
    document.getElementById('pkDirIncVpn').value = dir.include_vpn ? '1' : '0';

    document.getElementById('pkCfgEn').checked = !!cfg.enabled;
    document.getElementById('pkCfgStart').value = cfg.start_date || localTodayStr();
    document.getElementById('pkCfgGb').value = cfg.quota_gb || 200;
    document.getElementById('pkCfgDays').value = cfg.duration_days || 30;
    document.getElementById('pkCfgInit').value = cfg.initial_used_gb || 0;
    document.getElementById('pkCfgWarn').value = cfg.warn_pct || 80;
  }

  const uDir = computePackageUsage(devs, dir, 'direct');
  const uCfg = computePackageUsage(devs, cfg, 'config');

  const totQuota = (dir.enabled ? uDir.quotaBytes : 0) + (cfg.enabled ? uCfg.quotaBytes : 0);
  const totUsed = (dir.enabled ? uDir.totalUsed : 0) + (cfg.enabled ? uCfg.totalUsed : 0);
  const totRem = Math.max(0, totQuota - totUsed);
  const totPct = totQuota > 0 ? Math.min(100, (totUsed * 100) / totQuota) : 0;

  const remBadge = document.getElementById('pkgTotalRemBadge');
  if (remBadge) {
    remBadge.textContent = totQuota > 0
      ? (lang === 'en' ? `Total Left: ${fmtBytes(totRem)} / ${fmtBytes(totQuota)}` : `إجمالي المتبقي: ${fmtBytes(totRem)} من ${fmtBytes(totQuota)}`)
      : (lang === 'en' ? 'Packages Disabled' : 'الباقات مقفولة');
    remBadge.className = 'badge ' + (totPct >= 100 ? 'red' : (totPct >= 80 ? 'amber' : 'green'));
  }

  const renderOne = (kind, pkg, u, accentCol, titleTxt, modeTag) => {
    if (!pkg.enabled) {
      return `<div style="background:var(--card2);border:1px solid var(--border);border-radius:14px;padding:14px;opacity:0.7;">
        <div style="display:flex;justify-content:space-between;align-items:center;">
          <strong style="color:${accentCol};">${titleTxt}</strong>
          <span class="badge muted">${lang==='en'?'Disabled':'مقفولة'}</span>
        </div>
        <div style="font-size:12px;color:var(--muted);margin-top:8px;">${lang==='en'?'Click Edit Recharge Dates & Quotas to enable.':'اضغط "تعديل تاريخ وحجم الباقات" لتفعيلها.'}</div>
      </div>`;
    }
    const barCol = u.pct >= 100 ? '#EF4444' : (u.pct >= (pkg.warn_pct || 80) ? '#F59E0B' : accentCol);
    const segs = [];
    if (u.initBytes > 0) {
      const p0 = Math.min(100, (u.initBytes * 100) / u.quotaBytes);
      segs.push(`<div class="stack-seg" style="width:${p0.toFixed(2)}%;background:#64748B;" title="Pre-used: ${fmtBytes(u.initBytes)}"></div>`);
    }
    u.perDevice.forEach((pd, i) => {
      const pi = Math.min(100, (pd.bytes * 100) / u.quotaBytes);
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      segs.push(`<div class="stack-seg" style="width:${pi.toFixed(2)}%;background:${col};" title="${esc(pd.name)}: ${fmtBytes(pd.bytes)}"></div>`);
    });
    const chips = u.perDevice.map((pd, i) => {
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      return `<span class="badge muted" style="cursor:pointer;font-size:10.5px;" onclick="switchView('device','${esc(pd.id)}')">
        <span style="width:7px;height:7px;border-radius:50%;background:${col};"></span>
        ${pd.is_pc ? '💻' : '📱'} ${esc(pd.name)}: <strong class="num" style="color:var(--text);">${fmtBytes(pd.bytes)}</strong>
      </span>`;
    }).join('');

    return `<div style="background:var(--card2);border:1px solid ${barCol}55;border-radius:14px;padding:14px;">
      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;margin-bottom:10px;">
        <div>
          <strong style="color:${accentCol};font-size:14px;">${titleTxt}</strong>
          <div style="font-size:11px;color:var(--muted);margin-top:2px;">
            📅 ${lang==='en'?'Recharged':'الشحن'}: <strong class="num" style="color:var(--text);">${u.start}</strong> ← ${lang==='en'?'Ends':'الانتهاء'}: <strong class="num">${u.endDate}</strong>
            • <span style="color:${u.daysLeft<=3?'#FCA5A5':'#34D399'};font-weight:700;">${lang==='en'?`${u.daysLeft}d left`:`متبقي ${u.daysLeft} يوم`}</span>
          </div>
        </div>
        <div style="display:flex;gap:6px;align-items:center;">
          ${modeTag ? `<span class="badge muted" style="font-size:10px;">${modeTag}</span>` : ''}
          <button class="btn sm" onclick="rechargePackageToday('${kind}')" title="${lang==='en'?'Reset start date to today':'تجديد من النهاردة'}">🔄 ${lang==='en'?'Renew Today':'شحنت اليوم'}</button>
        </div>
      </div>

      <div class="grid3" style="margin-bottom:10px;gap:8px;">
        <div style="background:#0B0F17;padding:9px 10px;border-radius:10px;">
          <div class="kpi-lbl" style="margin-bottom:2px;">${lang==='en'?'Used':'المستهلك'}</div>
          <div class="num" style="font-size:16px;font-weight:900;color:${barCol};">${fmtBytes(u.totalUsed)}</div>
          <div style="font-size:10.5px;color:var(--muted);">${u.pct.toFixed(1)}%</div>
        </div>
        <div style="background:#0B0F17;padding:9px 10px;border-radius:10px;border:1px solid rgba(16,185,129,0.28);">
          <div class="kpi-lbl" style="margin-bottom:2px;">${lang==='en'?'Remaining':'المتبقي'}</div>
          <div class="num" style="font-size:16px;font-weight:900;color:${u.remaining<=0?'#EF4444':'#34D399'};">${fmtBytes(u.remaining)}</div>
          <div style="font-size:10.5px;color:var(--muted);">${lang==='en'?'of':'من'} ${pkg.quota_gb} GB</div>
        </div>
        <div style="background:#0B0F17;padding:9px 10px;border-radius:10px;">
          <div class="kpi-lbl" style="margin-bottom:2px;">${lang==='en'?'Daily Avg':'المتوسط اليومي'}</div>
          <div class="num" style="font-size:15px;font-weight:800;color:#7DD3FC;">${fmtBytes(u.avgDaily)}</div>
          <div style="font-size:10.5px;color:var(--muted);">${lang==='en'?`Day ${u.elapsedDays}/${pkg.duration_days}`:`يوم ${u.elapsedDays} من ${pkg.duration_days}`}</div>
        </div>
      </div>

      <div class="stack-bar" style="height:12px;">${segs.join('')}</div>

      <!-- SMART DEPLETION FORECAST -->
      <div style="margin-top:9px;padding:8px 10px;border-radius:10px;background:${u.willRunOutEarly ? 'rgba(245,158,11,0.1)' : 'rgba(16,185,129,0.09)'};border:1px solid ${u.willRunOutEarly ? 'rgba(245,158,11,0.35)' : 'rgba(16,185,129,0.3)'};font-size:11.5px;display:flex;justify-content:space-between;align-items:center;gap:8px;flex-wrap:wrap;">
        <div>
          <strong style="color:${u.willRunOutEarly ? '#FBBF24' : '#34D399'};">
            ${u.remaining <= 0
              ? (lang==='en'?'🔴 Package depleted!':'🔴 الباقة انتهت!')
              : (u.willRunOutEarly
                ? (lang==='en' ? `🔮 Est. depletion: ${u.estEndDate} (${Math.max(1, u.daysLeft - u.estDaysLeft)}d before renewal)` : `🔮 التوقع: هتخلص يوم ${u.estEndDate} (قبل التجديد بـ ${Math.max(1, u.daysLeft - u.estDaysLeft)} يوم)`)
                : (lang==='en' ? `🔮 On track! ~${fmtBytes(u.projectedLeft)} left at renewal` : `🔮 هتكفيك لآخر الشهر وهيتبقى ~${fmtBytes(u.projectedLeft)} ✅`))}
          </strong>
        </div>
        <div style="color:var(--muted);" class="num">
          ${lang==='en'?'Safe limit: ':'الحد الآمن: '}<strong style="color:var(--text);">${fmtBytes(u.safeDaily)}/${lang==='en'?'d':'يوم'}</strong>
        </div>
      </div>

      <!-- INSTANT REMAINING GB CALIBRATION (FROM ISP / CONFIG PANEL) -->
      <div style="margin-top:10px;padding:8px 10px;border-radius:10px;background:#0B0F17;border:1px solid var(--border);display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <span style="font-size:11.5px;color:var(--muted);font-weight:700;flex:1;min-width:130px;">
          🎯 ${lang==='en'?'Sync Remaining Now (from ISP):':'ضبط المتبقي الآن (من موقع الشركة):'}
          ${pkg.calibrated_at ? `<span style="color:#34D399;font-size:10.5px;"> • ✓ ${fmtAgo(pkg.calibrated_at)}</span>` : ''}
        </span>
        <div style="display:flex;align-items:center;gap:6px;">
          <input type="number" id="calRem_${kind}" step="0.1" min="0" max="50000" placeholder="${(u.remaining/1073741824).toFixed(1)} GB" style="width:96px;padding:5px 8px;font-size:12px;text-align:center;">
          <button class="btn primary sm" onclick="calibratePackageRemaining('${kind}')">${lang==='en'?'Sync ✓':'ضبط ✓'}</button>
        </div>
      </div>

      ${chips ? `<div style="display:flex;gap:6px;flex-wrap:wrap;margin-top:8px;">${chips}</div>` : `<div style="font-size:11px;color:var(--muted);margin-top:7px;">${lang==='en'?'Live usage since recharge date will accumulate here automatically.':'الاستهلاك الفعلي بداية من تاريخ الشحن هيتجمّع هنا تلقائياً مع كل مزامنة.'}</div>`}
    </div>`;
  };

  const summaryStrip = totQuota > 0 ? `
    <div class="grid3" style="margin-bottom:12px;gap:10px;">
      <div style="background:#0B0F17;border:1px solid var(--border);border-radius:11px;padding:10px 13px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;color:var(--muted);font-weight:700;">${lang==='en'?'Combined Packages Size':'إجمالي حجم الباقتين'}</span>
        <strong class="num" style="font-size:15px;color:var(--text);">${fmtBytes(totQuota)}</strong>
      </div>
      <div style="background:#0B0F17;border:1px solid var(--border);border-radius:11px;padding:10px 13px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;color:var(--muted);font-weight:700;">${lang==='en'?'Total Used (Direct + Config)':'إجمالي المستهلك (عادي + كونفيج)'}</span>
        <strong class="num" style="font-size:15px;color:#F59E0B;">${fmtBytes(totUsed)} (${totPct.toFixed(1)}%)</strong>
      </div>
      <div style="background:#0B0F17;border:1px solid rgba(16,185,129,0.35);border-radius:11px;padding:10px 13px;display:flex;justify-content:space-between;align-items:center;">
        <span style="font-size:12px;color:#34D399;font-weight:800;">${lang==='en'?'Grand Total Remaining':'إجمالي المتبقي الكلي'}</span>
        <strong class="num" style="font-size:17px;color:#34D399;">${fmtBytes(totRem)}</strong>
      </div>
    </div>` : '';

  const hubCfg = (state && state.hub) || {};
  const myWeBar = `
    <div style="margin-bottom:12px;padding:10px 13px;border-radius:12px;background:linear-gradient(135deg,rgba(167,139,250,0.1),rgba(56,189,248,0.08));border:1px solid rgba(167,139,250,0.35);display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
      <div style="flex:1;min-width:220px;">
        <div style="font-size:12.5px;font-weight:800;color:#C4B5FD;">
          🌐 ${lang==='en'?'My WE Live Balance Sync (Main + PS / Config)':'ربط ومزامنة My WE (الباقة الأساسية + باقة PS للكونفيج)'}
          ${hubCfg.mywe_last_sync ? `<span class="badge green" style="font-size:10px;margin-inline-start:6px;">✓ ${fmtAgo(hubCfg.mywe_last_sync)}</span>` : ''}
          ${hubCfg.mywe_last_status && hubCfg.mywe_last_status !== 'OK' ? `<span class="badge amber" style="font-size:10px;margin-inline-start:6px;">⚠ ${lang==='en'?'Login needed':'محتاج تسجيل دخول'}</span>` : ''}
        </div>
        <div style="font-size:11px;color:var(--muted);margin-top:2px;">
          ${lang==='en'?'Open My WE → go to Usage tab (so Main & PS show separately) → click Pull Now!':'افتح My WE ← ادخل تابة الاستهلاك (عشان الأساسية وباقة PS يظهروا منفصلين) ← اضغط سحب الرصيد الآن!'}
        </div>
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        <label style="display:flex;align-items:center;gap:5px;font-size:11.5px;color:var(--muted);cursor:pointer;">
          <input type="checkbox" ${hubCfg.mywe_auto_sync ? 'checked' : ''} onchange="toggleMyWeAutoSync(this.checked)">
          ${lang==='en'?'Daily Auto-Sync':'تحديث يومي تلقائي'}
        </label>
        <button class="btn sm" onclick="toggleMyWeCreds()">🔑 ${hubCfg.mywe_has_creds ? (lang==='en'?'Saved ✓':'بيانات محفوظة ✓') : (lang==='en'?'Auto-Login':'دخول تلقائي')}</button>
        <button class="btn sm blue" onclick="openMyWe()">🌐 ${lang==='en'?'Open My WE':'فتح My WE'}</button>
        <button class="btn sm primary" onclick="extractMyWe()">📥 ${lang==='en'?'Pull Main & PS Now':'سحب رصيد العادي و PS الآن'}</button>
      </div>
    </div>
    <div id="myWeCredsBox" style="display:none;margin-bottom:12px;padding:11px 13px;border-radius:11px;background:var(--card2);border:1px solid var(--border);">
      <div style="font-size:12px;font-weight:800;margin-bottom:7px;color:var(--accent-txt);">
        🔐 ${lang==='en'?'Local Encrypted My WE Auto-Login (Windows DPAPI — Stays 100% on your PC)':'حفظ بيانات دخول My WE (مشفّرة بتشفير ويندوز DPAPI على جهازك فقط)'}
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr auto auto;gap:8px;align-items:center;">
        <input type="text" id="myweNumIn" value="${esc(hubCfg.mywe_service_num || '')}" placeholder="${lang==='en'?'Service Number (e.g. 0553484885)':'رقم الخدمة (مثلاً 0553484885)'}">
        <input type="password" id="mywePwdIn" placeholder="${hubCfg.mywe_has_creds ? '•••••••• (محفوظ)' : (lang==='en'?'My WE Password':'كلمة مرور My WE')}">
        <button class="btn sm primary" onclick="saveMyWeCreds()">${lang==='en'?'Save Encrypted ✓':'حفظ مشفّر ✓'}</button>
        <button class="btn sm" onclick="bgSyncMyWeNow()">🔄 ${lang==='en'?'Test Auto-Sync':'تجربة السحب'}</button>
      </div>
    </div>`;

  const bodyEl = document.getElementById('dualPackagesBody');
  const activeId = document.activeElement && document.activeElement.id;
  if (bodyEl && activeId !== 'calRem_direct' && activeId !== 'calRem_config' && activeId !== 'myweNumIn' && activeId !== 'mywePwdIn') {
    bodyEl.innerHTML = myWeBar + summaryStrip + `<div class="grid2" style="margin-bottom:0;">
      ${renderOne('direct', dir, uDir, '#38BDF8', lang==='en'?'🌐 Direct Internet Package':'🌐 باقة النت العادي', dir.include_vpn ? (lang==='en'?'All Wi-Fi':'كل الـ Wi-Fi') : (lang==='en'?'Direct Only':'عادي فقط'))}
      ${renderOne('config', cfg, uCfg, '#A78BFA', lang==='en'?'🔒 Config / VPN Package (PS)':'🔒 باقة الكونفيج (PS / Karing)', 'PS / VPN')}
    </div>`;
  }
}

async function openMyWe() {
  await bgHub.myWeOpen();
  toast(lang === 'en' ? 'My WE opened — go to Usage tab then click Pull Now' : 'تم فتح My WE — ادخل تابة الاستهلاك ثم اضغط "سحب رصيد العادي و PS الآن"');
}

async function extractMyWe() {
  const r = await bgHub.myWeExtract();
  if (r && r.ok) {
    const parts = [];
    if (r.direct_remaining_gb != null) parts.push(`${lang==='en'?'Direct':'العادي'}: ${r.direct_remaining_gb} GB${r.direct_renewal_date ? ' ('+r.direct_renewal_date+')' : ''}`);
    else if (r.direct_renewal_date) parts.push(`${lang==='en'?'Direct Renewal':'تجديد العادي'}: ${r.direct_renewal_date}`);
    if (r.ps_remaining_gb != null) parts.push(`PS: ${r.ps_remaining_gb} GB${r.ps_renewal_date ? ' ('+r.ps_renewal_date+')' : ''}`);
    else if (r.ps_renewal_date) parts.push(`${lang==='en'?'PS Renewal':'تجديد PS'}: ${r.ps_renewal_date}`);
    toast((lang === 'en' ? 'Synced from My WE ✓ — ' : 'تم سحب وتحديث البيانات من My WE ✓ — ') + parts.join(' • '));
  } else if (r && r.reason === 'WINDOW_CLOSED') {
    toast(lang === 'en' ? 'Click "Open My WE" first!' : 'اضغط "فتح My WE" الأول وادخل تابة الاستهلاك!');
  } else if (r && r.reason === 'LOGIN_REQUIRED') {
    toast(lang === 'en' ? 'Please log in to My WE first' : 'سجّل دخولك في نافذة My WE الأول');
  } else if (r && r.reason === 'OPEN_USAGE_TAB') {
    toast(lang === 'en' ? 'Open the Usage tab in My WE so Main & PS packages appear separately!' : 'ادخل تابة "الاستهلاك" في My WE عشان الباقة الأساسية وباقة PS يظهروا منفصلين ثم اضغط سحب تاني!');
  } else {
    toast(lang === 'en' ? 'Could not read packages — open Usage tab and retry' : 'تأكد إنك فاتح تابة الاستهلاك في My WE وجرّب تاني');
  }
}

async function toggleMyWeAutoSync(enabled) {
  await bgHub.updateHub({ mywe_auto_sync: !!enabled });
  toast(enabled
    ? (lang === 'en' ? 'Daily My WE auto-sync enabled ✓' : 'تم تفعيل التحديث اليومي التلقائي من My WE ✓')
    : (lang === 'en' ? 'Daily My WE auto-sync disabled' : 'تم إيقاف التحديث اليومي التلقائي من My WE'));
}

function toggleMyWeCreds() {
  const b = document.getElementById('myWeCredsBox');
  if (b) b.style.display = b.style.display === 'none' ? 'block' : 'none';
}

async function saveMyWeCreds() {
  const num = (document.getElementById('myweNumIn')?.value || '').trim();
  const pwd = document.getElementById('mywePwdIn')?.value || '';
  const r = await bgHub.myWeSaveCreds(num, pwd);
  if (r && r.ok) {
    toast(r.cleared
      ? (lang === 'en' ? 'Saved credentials cleared' : 'تم مسح بيانات الدخول المحفوظة')
      : (lang === 'en' ? 'Credentials encrypted & saved locally ✓' : 'تم حفظ بيانات My WE مشفّرة محلياً على جهازك ✓'));
    const b = document.getElementById('myWeCredsBox');
    if (b) b.style.display = 'none';
  }
}

async function bgSyncMyWeNow() {
  toast(lang === 'en' ? 'Running background My WE sync...' : 'جاري تجربة السحب التلقائي من My WE...');
  const r = await bgHub.myWeSyncNow();
  if (r && r.ok) {
    toast(lang === 'en' ? 'Background My WE sync succeeded ✓' : 'نجح السحب التلقائي من My WE ✓');
  } else {
    toast((r && r.reason === 'CAPTCHA_REQUIRED')
      ? (lang === 'en' ? 'CAPTCHA required — click Open My WE' : 'My WE طلب CAPTCHA — اضغط "فتح My WE" لتسجيل الدخول')
      : (lang === 'en' ? 'Sync failed — check My WE login' : 'تعذر السحب — اضغط "فتح My WE" للتأكد من الجلسة'));
  }
}

/* ===== VIEW 1: OVERVIEW ===== */
function toggleHhEdit() {
  const p = document.getElementById('hhEditPanel');
  p.style.display = p.style.display === 'none' ? 'block' : 'none';
}

async function saveHousehold(closePanel = false) {
  const patch = {
    enabled: document.getElementById('hhEnabled').checked,
    monthly_wifi_gb: parseInt(document.getElementById('hhMonthGb').value || '250', 10),
    daily_wifi_enabled: document.getElementById('hhDailyEn').checked,
    daily_wifi_gb: parseInt(document.getElementById('hhDailyGb').value || '15', 10),
    warn_pct: parseInt(document.getElementById('hhWarnPct').value || '80', 10),
    billing_day: parseInt(document.getElementById('hhBillDay').value || '1', 10)
  };
  await bgHub.updateHousehold(patch);
  if (closePanel) document.getElementById('hhEditPanel').style.display = 'none';
  toast(lang === 'en' ? 'Household quota saved ✓' : 'تم حفظ إعدادات باقة البيت ✓');
}

function setLbSort(s, btn) {
  lbSort = s;
  document.querySelectorAll('#lbSortChips .chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  renderOverview();
}

function renderOverview() {
  const devs = getDevicesArray();
  renderDualPackages(devs);
  const hh = state.household || {};
  document.getElementById('hhEnabled').checked = !!hh.enabled;
  document.getElementById('hhMonthGb').value = hh.monthly_wifi_gb || 250;
  document.getElementById('hhDailyEn').checked = !!hh.daily_wifi_enabled;
  document.getElementById('hhDailyGb').value = hh.daily_wifi_gb || 15;
  document.getElementById('hhWarnPct').value = hh.warn_pct || 80;
  document.getElementById('hhBillDay').value = hh.billing_day || 1;

  let allWifiM = 0, allWifiT = 0, allMobM = 0, allMobT = 0;
  let allVpnM = 0, allDirM = 0, allVpnT = 0, allDirT = 0, activeVpnCount = 0;
  devs.forEach(d => {
    allWifiM += d.network?.month?.wifi_total || 0;
    allWifiT += todayWifiOf(d);
    allMobM += d.network?.month?.mob_total || 0;
    allMobT += todayMobOf(d);
    allVpnM += d.network?.month?.vpn_total || 0;
    allDirM += d.network?.month?.direct_total || 0;
    allVpnT += d.network?.today?.vpn_total || 0;
    allDirT += d.network?.today?.direct_total || 0;
    if (d.network?.vpn_active) activeVpnCount++;
  });

  // Combined VPN/Config vs Direct overview card
  const vAllTot = Math.max(1, allVpnM + allDirM);
  const vPctM = Math.round((allVpnM * 100) / vAllTot);
  const dPctM = 100 - vPctM;
  document.getElementById('allVpnBadge').textContent = activeVpnCount > 0
    ? (lang==='en' ? `🔒 ${activeVpnCount} device(s) on VPN now` : `🔒 ${activeVpnCount} جهاز مشغّل كونفيج الآن`)
    : (lang==='en' ? '🌐 All Direct right now' : '🌐 كل الأجهزة بدون كونفيج الآن');
  document.getElementById('allVpnBody').innerHTML = `
    <div class="grid4" style="margin-bottom:10px;">
      <div class="kpi" style="background:var(--card2);border-color:rgba(167,139,250,0.3);">
        <div class="kpi-lbl" style="color:#C4B5FD;">🔒 ${lang==='en'?'Config / VPN (Month)':'استهلاك الكونفيج (الشهر)'}</div>
        <div class="kpi-val" style="font-size:19px;color:#A78BFA;">${fmtBytes(allVpnM)}</div>
        <div class="kpi-sub">${vPctM}% ${lang==='en'?'of total':'من الإجمالي'}</div>
      </div>
      <div class="kpi" style="background:var(--card2);border-color:rgba(56,189,248,0.28);">
        <div class="kpi-lbl" style="color:#7DD3FC;">🌐 ${lang==='en'?'Direct / No VPN (Month)':'النت العادي بدون كونفيج (الشهر)'}</div>
        <div class="kpi-val" style="font-size:19px;color:#38BDF8;">${fmtBytes(allDirM)}</div>
        <div class="kpi-sub">${dPctM}% ${lang==='en'?'of total':'من الإجمالي'}</div>
      </div>
      <div class="kpi" style="background:var(--card2);">
        <div class="kpi-lbl" style="color:#C4B5FD;">🔒 ${lang==='en'?'Config / VPN (Today)':'الكونفيج اليوم'}</div>
        <div class="kpi-val" style="font-size:19px;color:#C4B5FD;">${fmtBytes(allVpnT)}</div>
        <div class="kpi-sub">${lang==='en'?'All devices today':'مجموع كل الأجهزة اليوم'}</div>
      </div>
      <div class="kpi" style="background:var(--card2);">
        <div class="kpi-lbl" style="color:#7DD3FC;">🌐 ${lang==='en'?'Direct (Today)':'العادي اليوم'}</div>
        <div class="kpi-val" style="font-size:19px;color:#7DD3FC;">${fmtBytes(allDirT)}</div>
        <div class="kpi-sub">${lang==='en'?'Without VPN today':'بدون كونفيج اليوم'}</div>
      </div>
    </div>
    <div class="stack-bar" style="height:10px;">
      <div class="stack-seg" style="width:${vPctM}%;background:#A78BFA;" title="VPN / Config: ${fmtBytes(allVpnM)}"></div>
      <div class="stack-seg" style="width:${dPctM}%;background:#38BDF8;" title="Direct: ${fmtBytes(allDirM)}"></div>
    </div>`;

  // Household Quota Card Body
  const hhBody = document.getElementById('hhBody');
  const hhBadge = document.getElementById('hhSummaryBadge');
  if (!hh.enabled) {
    hhBadge.textContent = lang === 'en' ? 'Disabled (Per-Device Only)' : 'مقفول (حدود فردية فقط)';
    hhBadge.className = 'badge muted';
    hhBody.innerHTML = `<div style="font-size:12.5px;color:var(--muted);">${lang==='en'?'Shared household quota tracking is paused. Toggle the switch above anytime to track total family consumption.':'مراقبة الباقة الإجمالية للبيت مقفولة حالياً — شغّل الزر بالأعلى في أي وقت لو حابب تحسب إجمالي استهلاك كل الموبايلات من باقة واحدة.'}</div>`;
  } else {
    const capBytes = Math.max(1, (hh.monthly_wifi_gb || 250) * 1073741824);
    const usedPct = Math.min(100, (allWifiM * 100) / capBytes);
    const remBytes = Math.max(0, capBytes - allWifiM);
    hhBadge.textContent = `${(allWifiM / 1073741824).toFixed(2)} / ${hh.monthly_wifi_gb} GB (${usedPct.toFixed(1)}%)`;
    hhBadge.className = 'badge ' + (usedPct >= 100 ? 'red' : (usedPct >= (hh.warn_pct || 80) ? 'amber' : 'blue'));

    const sortedByWifi = [...devs].sort((a, b) => (b.network?.month?.wifi_total || 0) - (a.network?.month?.wifi_total || 0));
    const segs = sortedByWifi.map((d, i) => {
      const w = d.network?.month?.wifi_total || 0;
      const pctOfCap = Math.min(100, (w * 100) / capBytes);
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      return `<div class="stack-seg" style="width:${pctOfCap.toFixed(2)}%;background:${col};" title="${esc(d.alias)}: ${fmtBytes(w)}"></div>`;
    }).join('');

    const legend = sortedByWifi.map((d, i) => {
      const w = d.network?.month?.wifi_total || 0;
      const shareOfUsed = allWifiM > 0 ? Math.round((w * 100) / allWifiM) : 0;
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      return `<span class="badge muted" style="cursor:pointer;" onclick="switchView('device','${esc(d.device_id)}')">
        <span style="width:8px;height:8px;border-radius:50%;background:${col};"></span>
        ${esc(d.alias)}${d.owner ? ` (${esc(d.owner)})` : ''}: <strong class="num" style="color:var(--text);">${fmtBytes(w)}</strong> (${shareOfUsed}%)
      </span>`;
    }).join('');

    let dailyRow = '';
    if (hh.daily_wifi_enabled) {
      const dCap = (hh.daily_wifi_gb || 15) * 1073741824;
      const dPct = Math.min(100, (allWifiT * 100) / dCap);
      const dCol = dPct >= 100 ? '#EF4444' : (dPct >= (hh.warn_pct || 80) ? '#F59E0B' : '#10B981');
      dailyRow = `<div style="margin-top:12px;">
        <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:5px;">
          <span>${lang==='en'?'Household Daily Wi-Fi Cap':'الحد اليومي للبيت (Wi-Fi اليوم)'}</span>
          <span class="num" style="color:${dCol};">${fmtBytes(allWifiT)} / ${hh.daily_wifi_gb} GB (${dPct.toFixed(0)}%)</span>
        </div>
        <div class="bar-track"><div class="bar-fill" style="width:${dPct.toFixed(1)}%;background:${dCol};"></div></div>
      </div>`;
    }

    hhBody.innerHTML = `
      <div class="stack-bar">${segs}</div>
      <div style="display:flex;justify-content:space-between;font-size:12px;color:var(--muted);margin-top:7px;">
        <span>${lang==='en'?'Remaining: ':'المتبقي من الباقة: '}<strong class="num" style="color:var(--accent-txt);">${fmtBytes(remBytes)}</strong></span>
        <span>${lang==='en'?'Warning at ':'تحذير عند '}${hh.warn_pct||80}% • ${lang==='en'?'Renewal day ':'التجديد يوم '}${hh.billing_day||1}</span>
      </div>
      ${legend ? `<div style="display:flex;gap:7px;flex-wrap:wrap;margin-top:10px;">${legend}</div>` : ''}
      ${dailyRow}`;
  }

  // Top 4 KPIs
  document.getElementById('kAllWifiM').textContent = fmtBytes(allWifiM);
  document.getElementById('kAllWifiSub').textContent = `${devs.length} ${lang==='en'?'linked phones':'موبايلات مرتبطة'}`;
  document.getElementById('kAllWifiT').textContent = fmtBytes(allWifiT);
  document.getElementById('kAllDailyCap').textContent = hh.daily_wifi_enabled
    ? `${lang==='en'?'Daily cap: ':'الحد اليومي: '}${hh.daily_wifi_gb} GB`
    : (lang==='en'?'Across all linked phones':'مجموع كل الموبايلات اليوم');
  document.getElementById('kAllMobM').textContent = fmtBytes(allMobM);
  document.getElementById('kAllMobT').textContent = `${lang==='en'?'Today: ':'اليوم: '}${fmtBytes(allMobT)}`;

  const topByMonth = [...devs].sort((a, b) => ((b.network?.month?.grand_total) || 0) - ((a.network?.month?.grand_total) || 0));
  if (topByMonth.length) {
    const top = topByMonth[0];
    document.getElementById('kTopUser').textContent = top.owner ? `${top.owner} (${top.alias})` : top.alias;
    document.getElementById('kTopUserSub').textContent = `${fmtBytes(top.network?.month?.grand_total || 0)} • ${top.model || ''}`;
  } else {
    document.getElementById('kTopUser').textContent = '--';
    document.getElementById('kTopUserSub').textContent = lang==='en'?'Link phones to see leader':'اربط الموبايلات لعرض الترتيب';
  }

  // Leaderboard (reuses Dual Package usage calculations for exact recharge-cycle rankings!)
  const pkCfg = (state.packages && state.packages.config) || { enabled: true, start_date: localTodayStr(), duration_days: 30, quota_gb: 200 };
  const pkDir = (state.packages && state.packages.direct) || { enabled: true, start_date: localTodayStr(), duration_days: 30, quota_gb: 250 };
  const uCfgMap = {};
  const uDirMap = {};
  for (const row of computePackageUsage(devs, pkCfg, 'config').perDevice) uCfgMap[row.id] = row.bytes;
  for (const row of computePackageUsage(devs, pkDir, 'direct').perDevice) uDirMap[row.id] = row.bytes;

  const metricOf = d => {
    if (lbSort === 'today_wifi') return todayWifiOf(d);
    if (lbSort === 'pkg_config') return uCfgMap[d.device_id] || 0;
    if (lbSort === 'pkg_direct') return uDirMap[d.device_id] || 0;
    if (lbSort === 'month_mob') return d.network?.month?.mob_total || 0;
    if (lbSort === 'month_all') return d.network?.month?.grand_total || 0;
    return d.network?.month?.wifi_total || 0;
  };
  const ranked = [...devs].sort((a, b) => metricOf(b) - metricOf(a));
  const totalMetric = Math.max(1, ranked.reduce((s, d) => s + metricOf(d), 0));
  const lbEl = document.getElementById('leaderboardList');
  if (!ranked.length) {
    lbEl.innerHTML = `<div class="empty-state">
      <div style="font-size:34px;margin-bottom:8px;">📱</div>
      <div style="font-weight:800;font-size:15px;color:var(--text);margin-bottom:6px;">${lang==='en'?'No phones connected yet':'لا توجد موبايلات مرتبطة بعد'}</div>
      <div style="margin-bottom:14px;">${lang==='en'?'Pair your family phones via home Wi-Fi or USB cable to compare usage.':'اربط موبايلات البيت بالواي فاي أو بكابل USB عشان تشوف مين أكتر واحد بيسحب نت وتتحكم في الحدود.'}</div>
      <button class="btn primary" onclick="switchView('connect')">${t('btn_add_phone')}</button>
    </div>`;
  } else {
    lbEl.innerHTML = ranked.map((d, i) => {
      const val = metricOf(d);
      const share = Math.round((val * 100) / totalMetric);
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      const b = d.battery || {};
      const rCls = i === 0 ? 'r1' : (i === 1 ? 'r2' : (i === 2 ? 'r3' : ''));
      return `<div class="lb-row" onclick="switchView('device','${esc(d.device_id)}')">
        <div class="lb-rank ${rCls}">#${i + 1}</div>
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <strong style="font-size:14px;">${d.is_pc ? '💻' : '📱'} ${esc(d.alias)}</strong>
            ${d.owner ? `<span class="badge green">${esc(d.owner)}</span>` : ''}
            ${!d.is_pc ? `<span class="badge ${(d.app_code||0) < ((state?.ota_apk?.versionCode)||0) ? 'amber' : 'green'}">v${esc(d.app_ver || '1.3')}${(d.app_code||0) < ((state?.ota_apk?.versionCode)||0) ? ' ⬆' : ' ✓'}</span>` : ''}
            ${d.network?.vpn_active ? `<span class="badge purple">🔒 VPN</span>` : ''}
            <span class="badge muted">${esc(d.brand || '')} ${esc(d.model || '')}</span>
          </div>
          <div class="bar-track" style="margin-top:7px;"><div class="bar-fill" style="width:${share}%;background:${col};"></div></div>
          <div style="display:flex;gap:12px;font-size:11.5px;color:var(--muted);margin-top:5px;flex-wrap:wrap;">
            <span>🔒 VPN: <strong class="num" style="color:#C4B5FD;">${fmtBytes(d.network?.month?.vpn_total || 0)}</strong></span>
            <span>🌐 ${lang==='en'?'Direct':'عادي'}: <strong class="num" style="color:#7DD3FC;">${fmtBytes(d.network?.month?.direct_total || 0)}</strong></span>
            <span>🔋 ${b.level ?? '--'}%</span>
            <span>${d.is_pc ? (lang==='en'?'Live PC':'اللاب مباشرة') : fmtAgo(d.last_seen)}</span>
          </div>
        </div>
        <div style="text-align:end;flex-shrink:0;">
          <div class="num" style="font-size:16px;font-weight:900;color:${col};">${fmtBytes(val)}</div>
          <div style="font-size:11px;color:var(--muted);">${(lbSort === 'today_wifi' && !isSyncedToday(d)) ? (lang==='en'?'Not synced today':'لم يزامن اليوم') : (`${share}% ${lang==='en'?'share':'من الإجمالي'}`)}</div>
        </div>
      </div>`;
    }).join('');
  }

  // 7-Day Combined Chart
  renderCombined7dChart(devs);

  // Modern Layout Hero (Bento / Command / Executive)
  renderModernOverview(devs);
}

function applyAppearance() {
  const hub = (state && state.hub) || {};
  const layout = hub.ui_layout || 'command';
  const palette = hub.ui_palette || 'nordic';
  const mode = hub.ui_mode || 'dark';
  const root = document.documentElement;
  root.setAttribute('data-layout', layout);
  root.setAttribute('data-palette', palette);
  root.setAttribute('data-mode', mode);

  document.querySelectorAll('.studio-opt').forEach(b => b.classList.remove('active'));
  const lEl = document.getElementById('lay-' + layout); if (lEl) lEl.classList.add('active');
  const pEl = document.getElementById('pal-' + palette); if (pEl) pEl.classList.add('active');
  const mEl = document.getElementById('mod-' + mode); if (mEl) mEl.classList.add('active');
}

function toggleStudioPopover() {
  const p = document.getElementById('studioPopover');
  if (p) p.classList.toggle('open');
}

async function setUiAppearance(patch) {
  await bgHub.updateHub(patch);
  applyAppearance();
  renderOverview();
}

function toggleClassicDetails() {
  const wrap = document.getElementById('overviewClassicWrap');
  const btn = document.getElementById('btnToggleClassicCards');
  if (!wrap) return;
  const open = wrap.style.display === 'none';
  wrap.style.display = open ? 'block' : 'none';
  if (btn) btn.textContent = open
    ? '▲ إخفاء أدوات My WE والمعايرة والتفاصيل'
    : '⚙ عرض أدوات My WE والمعايرة والتفاصيل الكاملة ▾';
}

function renderModernOverview(devs) {
  const root = document.getElementById('overviewModernRoot');
  if (!root || !state) return;
  const hub = state.hub || {};
  const layout = hub.ui_layout || 'command';
  const pkgs = state.packages || {};
  const dir = pkgs.direct || { enabled: true, start_date: localTodayStr(), duration_days: 30, quota_gb: 150 };
  const cfg = pkgs.config || { enabled: true, start_date: localTodayStr(), duration_days: 30, quota_gb: 150 };
  const uDir = computePackageUsage(devs, dir, 'direct');
  const uCfg = computePackageUsage(devs, cfg, 'config');
  const totQuota = (dir.enabled ? uDir.quotaBytes : 0) + (cfg.enabled ? uCfg.quotaBytes : 0);
  const totRem = Math.max(0, (dir.enabled ? uDir.remaining : 0) + (cfg.enabled ? uCfg.remaining : 0));
  const dirRemPct = Math.max(0, Math.min(100, Math.round((uDir.remaining * 100) / Math.max(1, uDir.quotaBytes))));
  const cfgRemPct = Math.max(0, Math.min(100, Math.round((uCfg.remaining * 100) / Math.max(1, uCfg.quotaBytes))));
  const todayAllWifi = devs.reduce((s, d) => s + todayWifiOf(d), 0);
  const latestCode = (state?.ota_apk?.versionCode) || 0;

  const uCfgMap = {}, uDirMap = {};
  for (const r of uCfg.perDevice) uCfgMap[r.id] = r.bytes;
  for (const r of uDir.perDevice) uDirMap[r.id] = r.bytes;

  const dirForecast = uDir.willRunOutEarly
    ? `🔮 هتخلص يوم ${uDir.estEndDate} ⚠`
    : `🔮 هتكفيك لآخر الشهر ✅`;
  const cfgForecast = uCfg.willRunOutEarly
    ? `🔮 هتخلص يوم ${uCfg.estEndDate} ⚠`
    : `🔮 هتكفيك لآخر الشهر ✅`;

  const myWeQuickBtn = `<button class="btn sm blue" onclick="openMyWe()">🌐 My WE</button>
    <button class="btn sm primary" onclick="extractMyWe()">📥 سحب الرصيد</button>`;

  if (layout === 'bento') {
    const avatarsHtml = devs.map((d, i) => {
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      const name = (d.owner && d.owner.trim()) ? d.owner.trim() : d.alias;
      const tW = todayWifiOf(d);
      const isOut = !d.is_pc && latestCode > 0 && (d.app_code || 0) < latestCode;
      return `<div class="bento-av" onclick="switchView('device','${esc(d.device_id)}')">
        <div class="bento-av-ico" style="background:${col}22;color:${col};">${d.is_pc ? '💻' : '📱'}</div>
        <div style="min-width:0;flex:1;">
          <div style="font-weight:800;font-size:13px;display:flex;align-items:center;gap:5px;">
            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">${esc(name)}</span>
            ${!d.is_pc ? `<span class="badge ${isOut?'amber':'green'}" style="font-size:9px;padding:1px 5px;">v${esc(d.app_ver||'1.3')}</span>` : ''}
          </div>
          <div style="font-size:11px;color:var(--muted);">اليوم: <strong class="num" style="color:var(--text);">${fmtBytes(tW)}</strong> • ${d.is_pc ? 'مباشر' : fmtAgo(d.last_seen)}</div>
        </div>
      </div>`;
    }).join('');

    root.innerHTML = `
      <div class="bento-avatars">${avatarsHtml}</div>
      <div class="bento-grid">
        <div class="card" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div class="card-hdr" style="margin-bottom:4px;"><span class="card-title" style="color:var(--blue);">🌐 باقة النت العادي</span><span class="badge blue">تجديد ${esc(uDir.endDate)}</span></div>
          <div class="ring-box">
            <div class="radial-ring" style="background:conic-gradient(var(--blue) 0% ${dirRemPct}%, var(--card2) ${dirRemPct}% 100%);">
              <div class="radial-in"><strong class="num" style="font-size:19px;">${(uDir.remaining/1073741824).toFixed(1)}</strong><span style="font-size:10px;color:var(--muted);">GB متبقي</span></div>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;flex:1;">
              <div style="font-size:12px;color:var(--muted);">من إجمالي <strong class="num" style="color:var(--text);">${dir.quota_gb} GB</strong></div>
              <span class="badge ${uDir.willRunOutEarly?'amber':'green'}">${dirForecast}</span>
              <div style="font-size:11.5px;color:var(--muted);">الحد الآمن: <strong class="num" style="color:var(--text);">${fmtBytes(uDir.safeDaily)}/يوم</strong></div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:0;display:flex;flex-direction:column;justify-content:space-between;">
          <div class="card-hdr" style="margin-bottom:4px;"><span class="card-title" style="color:var(--purple);">🔒 باقة الكونفيج (PS)</span><span class="badge purple">تجديد ${esc(uCfg.endDate)}</span></div>
          <div class="ring-box">
            <div class="radial-ring" style="background:conic-gradient(var(--purple) 0% ${cfgRemPct}%, var(--card2) ${cfgRemPct}% 100%);">
              <div class="radial-in"><strong class="num" style="font-size:19px;">${(uCfg.remaining/1073741824).toFixed(1)}</strong><span style="font-size:10px;color:var(--muted);">GB متبقي</span></div>
            </div>
            <div style="display:flex;flex-direction:column;gap:6px;flex:1;">
              <div style="font-size:12px;color:var(--muted);">من إجمالي <strong class="num" style="color:var(--text);">${cfg.quota_gb} GB</strong></div>
              <span class="badge ${uCfg.willRunOutEarly?'amber':'green'}">${cfgForecast}</span>
              <div style="font-size:11.5px;color:var(--muted);">الحد الآمن: <strong class="num" style="color:var(--text);">${fmtBytes(uCfg.safeDaily)}/يوم</strong></div>
            </div>
          </div>
        </div>

        <div class="card" style="margin-bottom:0;border-color:var(--accent);display:flex;flex-direction:column;justify-content:space-between;">
          <div>
            <div style="font-size:12px;color:var(--muted);">إجمالي المتبقي في البيت</div>
            <div class="num" style="font-size:32px;font-weight:900;color:var(--accent-txt);margin:2px 0;">${(totRem/1073741824).toFixed(2)} <span style="font-size:14px;">GB</span></div>
            <div style="font-size:11.5px;color:var(--muted);">من إجمالي ${(totQuota/1073741824).toFixed(0)} GB • سحب اليوم: <strong class="num" style="color:var(--text);">${fmtBytes(todayAllWifi)}</strong></div>
          </div>
          <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;">${myWeQuickBtn}</div>
        </div>
      </div>`;
  } else if (layout === 'executive') {
    const rows = devs.map((d) => {
      const name = (d.owner && d.owner.trim()) ? `${d.owner.trim()} (${d.alias})` : d.alias;
      const isOut = !d.is_pc && latestCode > 0 && (d.app_code || 0) < latestCode;
      const online = d.is_pc || (Date.now() - (d.last_seen || 0)) < 20 * 60 * 1000;
      const b = d.battery || {};
      return `<tr style="cursor:pointer;" onclick="switchView('device','${esc(d.device_id)}')">
        <td><span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${online?'#10B981':'#F59E0B'};margin-inline-end:6px;"></span><strong>${d.is_pc?'💻':'📱'} ${esc(name)}</strong></td>
        <td>${d.is_pc ? `<span class="badge green">${d.network?.pc_deep?.probe_running ? 'ETW حي' : 'PC'}</span>` : `<span class="badge ${isOut?'amber':'green'}">v${esc(d.app_ver||'1.3')}${isOut?' ⬆':' ✓'}</span>`}</td>
        <td class="num"><strong>${fmtBytes(todayWifiOf(d))}</strong></td>
        <td class="num" style="color:var(--purple);">${fmtBytes(uCfgMap[d.device_id] || 0)}</td>
        <td class="num" style="color:var(--blue);">${fmtBytes(uDirMap[d.device_id] || 0)}</td>
        <td class="num">${b.level ?? '--'}% ${b.charging ? '⚡' : ''}</td>
        <td style="color:var(--muted);font-size:12px;">${d.is_pc ? 'مباشر' : fmtAgo(d.last_seen)}</td>
      </tr>`;
    }).join('');

    root.innerHTML = `
      <div class="exec-hero">
        <div>
          <div style="font-size:12px;color:var(--muted);">الرصيد الكلي المتبقي (My WE)</div>
          <div class="num" style="font-size:34px;font-weight:900;color:var(--accent-txt);">${(totRem/1073741824).toFixed(2)} <span style="font-size:15px;">GB</span></div>
          <div style="display:flex;gap:7px;margin-top:8px;">${myWeQuickBtn}</div>
        </div>
        <div class="exec-div">
          <div style="display:flex;justify-content:space-between;font-size:13px;"><span>🌐 باقة النت العادي</span><strong class="num" style="color:var(--blue);">${(uDir.remaining/1073741824).toFixed(2)} / ${dir.quota_gb} GB</strong></div>
          <div class="bar-track" style="margin:8px 0;"><div class="bar-fill" style="width:${dirRemPct}%;background:var(--blue);"></div></div>
          <div style="font-size:11.5px;color:var(--muted);">${dirForecast} • حد آمن ${fmtBytes(uDir.safeDaily)}/يوم</div>
        </div>
        <div class="exec-div">
          <div style="display:flex;justify-content:space-between;font-size:13px;"><span>🔒 باقة الكونفيج (PS)</span><strong class="num" style="color:var(--purple);">${(uCfg.remaining/1073741824).toFixed(2)} / ${cfg.quota_gb} GB</strong></div>
          <div class="bar-track" style="margin:8px 0;"><div class="bar-fill" style="width:${cfgRemPct}%;background:var(--purple);"></div></div>
          <div style="font-size:11.5px;color:var(--muted);">${cfgForecast} • حد آمن ${fmtBytes(uCfg.safeDaily)}/يوم</div>
        </div>
      </div>
      <div class="card">
        <div class="card-hdr"><span class="card-title">📋 كل أجهزة الشبكة في نظرة واحدة</span><span class="badge muted">اضغط على أي جهاز للتفاصيل</span></div>
        <div style="overflow-x:auto;">
          <table class="app-table">
            <thead><tr><th>الجهاز</th><th>الإصدار</th><th>اليوم</th><th>شحنة PS</th><th>شحنة العادي</th><th>البطارية</th><th>آخر تحديث</th></tr></thead>
            <tbody>${rows}</tbody>
          </table>
        </div>
      </div>`;
  } else {
    // COMMAND CENTER SPLIT-VIEW (Default!)
    const devCards = devs.map((d, i) => {
      const col = DEVICE_COLORS[i % DEVICE_COLORS.length];
      const name = (d.owner && d.owner.trim()) ? d.owner.trim() : d.alias;
      const isOut = !d.is_pc && latestCode > 0 && (d.app_code || 0) < latestCode;
      const b = d.battery || {};
      return `<div class="lb-row" style="border-inline-start:4px solid ${col};margin-bottom:9px;" onclick="switchView('device','${esc(d.device_id)}')">
        <div style="flex:1;min-width:0;">
          <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
            <strong style="font-size:13.5px;">${d.is_pc?'💻':'📱'} ${esc(name)}</strong>
            ${d.is_pc ? `<span class="badge green">${d.network?.pc_deep?.probe_running ? 'ETW نشط' : 'PC'}</span>` : `<span class="badge ${isOut?'amber':'green'}">v${esc(d.app_ver||'1.3')}${isOut?' ⬆':' ✓'}</span>`}
            ${d.network?.vpn_active ? `<span class="badge purple">🔒 VPN</span>` : ''}
          </div>
          <div style="font-size:11px;color:var(--muted);margin-top:4px;">اليوم: <strong class="num" style="color:var(--text);">${fmtBytes(todayWifiOf(d))}</strong> • 🔋 ${b.level ?? '--'}% • ${d.is_pc ? 'مباشر' : fmtAgo(d.last_seen)}</div>
        </div>
        <div style="text-align:end;">
          <div class="num" style="font-size:15px;font-weight:900;color:${col};">${fmtBytes(uCfgMap[d.device_id] || d.network?.month?.wifi_total || 0)}</div>
          <div style="font-size:10.5px;color:var(--muted);">شحنة PS</div>
        </div>
      </div>`;
    }).join('');

    root.innerHTML = `
      <div class="cmd-split">
        <div style="display:flex;flex-direction:column;gap:14px;">
          <div class="card" style="margin-bottom:0;border-color:var(--accent);">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:10px;flex-wrap:wrap;">
              <div>
                <div style="font-size:12px;color:var(--muted);">الرصيد المتبقي الكلي (My WE)</div>
                <div class="num" style="font-size:36px;font-weight:900;color:var(--accent-txt);line-height:1.1;">${(totRem/1073741824).toFixed(2)} <span style="font-size:15px;color:var(--muted);">GB</span></div>
              </div>
              <div style="display:flex;gap:7px;flex-wrap:wrap;">${myWeQuickBtn}</div>
            </div>
            <div class="grid2" style="margin-top:14px;margin-bottom:0;gap:12px;">
              <div style="background:var(--card2);padding:12px;border-radius:13px;border:1px solid var(--border);">
                <div style="display:flex;justify-content:space-between;font-size:12.5px;"><span>🌐 العادي</span><strong class="num" style="color:var(--blue);">${(uDir.remaining/1073741824).toFixed(2)} / ${dir.quota_gb} GB</strong></div>
                <div class="bar-track" style="margin:7px 0;"><div class="bar-fill" style="width:${dirRemPct}%;background:var(--blue);"></div></div>
                <div style="font-size:11px;color:var(--muted);">${dirForecast} • حد ${fmtBytes(uDir.safeDaily)}/يوم</div>
              </div>
              <div style="background:var(--card2);padding:12px;border-radius:13px;border:1px solid var(--border);">
                <div style="display:flex;justify-content:space-between;font-size:12.5px;"><span>🔒 الكونفيج (PS)</span><strong class="num" style="color:var(--purple);">${(uCfg.remaining/1073741824).toFixed(2)} / ${cfg.quota_gb} GB</strong></div>
                <div class="bar-track" style="margin:7px 0;"><div class="bar-fill" style="width:${cfgRemPct}%;background:var(--purple);"></div></div>
                <div style="font-size:11px;color:var(--muted);">${cfgForecast} • حد ${fmtBytes(uCfg.safeDaily)}/يوم</div>
              </div>
            </div>
          </div>
          <div class="card" style="margin-bottom:0;">
            <div class="card-hdr"><span class="card-title">📊 سحب اليوم (كل الأجهزة)</span><span class="badge blue num">${fmtBytes(todayAllWifi)}</span></div>
            <div style="font-size:12px;color:var(--muted);">تجديد العادي: <strong>${esc(uDir.endDate)}</strong> • تجديد PS: <strong>${esc(uCfg.endDate)}</strong></div>
          </div>
        </div>
        <div class="card" style="margin-bottom:0;">
          <div class="card-hdr"><span class="card-title">🏆 الأجهزة الحية (${devs.length})</span><span class="badge muted">اضغط للتفاصيل</span></div>
          ${devCards}
        </div>
      </div>`;
  }
}

function renderCombined7dChart(devs) {
  const wrap = document.getElementById('all7dChart');
  const dayMap = {};
  devs.forEach(d => {
    const arr = d.network?.daily_7d || [];
    arr.forEach(it => {
      if (!dayMap[it.date]) dayMap[it.date] = { date: it.date, wifi: 0, mobile: 0 };
      dayMap[it.date].wifi += it.wifi || 0;
      dayMap[it.date].mobile += it.mobile || 0;
    });
  });
  const days = Object.values(dayMap).sort((a, b) => a.date.localeCompare(b.date)).slice(-7);
  if (!days.length) {
    wrap.innerHTML = `<div class="empty-state">${lang==='en'?'7-day usage chart will appear once phones sync.':'الرسم البياني لآخر 7 أيام هيظهر أول ما أول موبايل يعمل مزامنة.'}</div>`;
    return;
  }
  const maxV = Math.max(1, ...days.map(d => d.wifi + d.mobile));
  wrap.innerHTML = `<div style="display:flex;align-items:flex-end;gap:12px;height:185px;padding:12px 6px 4px;direction:ltr;">` +
    days.map(d => {
      const hW = Math.round((d.wifi / maxV) * 135);
      const hM = Math.round((d.mobile / maxV) * 135);
      return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;" title="${d.date} • Wi-Fi: ${fmtBytes(d.wifi)} • Mobile: ${fmtBytes(d.mobile)}">
        <div style="font-size:10.5px;color:#7DD3FC;font-weight:700;">${fmtBytes(d.wifi + d.mobile)}</div>
        <div style="width:100%;max-width:44px;height:138px;display:flex;flex-direction:column;justify-content:flex-end;background:rgba(148,163,184,0.08);border-radius:8px;overflow:hidden;">
          <div style="height:${hM}px;background:#F59E0B;"></div>
          <div style="height:${hW}px;background:#38BDF8;"></div>
        </div>
        <div style="font-size:11px;color:var(--muted);">${d.date.slice(5)}</div>
      </div>`;
    }).join('') + `</div>
    <div style="display:flex;justify-content:center;gap:16px;font-size:11.5px;color:var(--muted);margin-top:8px;">
      <span><strong style="color:#38BDF8;">■</strong> Wi-Fi</span>
      <span><strong style="color:#F59E0B;">■</strong> ${lang==='en'?'Mobile Data':'بيانات الهاتف'}</span>
    </div>`;
}

/* ===== VIEW 2: FULL DEVICE INSPECTOR ===== */
function renderDeviceInspector() {
  const root = document.getElementById('deviceDetailRoot');
  const d = state && state.devices[selectedDeviceId];
  if (!d) {
    switchView('overview');
    return;
  }
  const p = d.policy || {};
  const b = d.battery || {};
  const net = d.network || {};
  const td = net.today || {};
  const mo = net.month || {};

  // Quota Progress helper
  const qBar = (lbl, enabled, used, limBytes, limTxt, col) => {
    if (!enabled) return `<div style="font-size:12px;color:var(--muted);margin-bottom:6px;">${lbl}: <em>${lang==='en'?'Disabled':'مقفول'}</em></div>`;
    const pct = Math.min(100, Math.round((used * 100) / Math.max(1, limBytes)));
    const c = pct >= 100 ? '#EF4444' : (pct >= (p.quota_warn_pct || 80) ? '#F59E0B' : col);
    return `<div style="margin-bottom:10px;">
      <div style="display:flex;justify-content:space-between;font-size:12px;margin-bottom:4px;">
        <span>${lbl}</span>
        <span class="num" style="color:${c};">${fmtBytes(used)} / ${limTxt} (${pct}%)</span>
      </div>
      <div class="bar-track"><div class="bar-fill" style="width:${pct}%;background:${c};"></div></div>
    </div>`;
  };

  // Apps list (supports 1h, 2h, 6h, 12h rolling deltas + Today, Yesterday, 7D, Month, and Custom Date Range!)
  const byDay = net.apps_by_day || {};
  const availDates = Object.keys(byDay).sort();
  if (!devAppFrom && availDates.length) devAppFrom = availDates[Math.max(0, availDates.length - 3)];
  if (!devAppTo && availDates.length) devAppTo = availDates[availDates.length - 1];

  let rawApps = [];
  let windowNote = '';
  const hourPeriods = { '1h': 1, '2h': 2, '6h': 6, '12h': 12 };

  if (hourPeriods[devAppPeriod]) {
    const hrs = hourPeriods[devAppPeriod];
    const now = Date.now();
    const targetTs = now - hrs * 3600 * 1000;
    const snaps = Array.isArray(d.recent_snapshots) ? d.recent_snapshots : [];
    const curTodayApps = net.apps_today || [];
    const todayKey = localTodayStr();

    if (!d.is_pc && !isSyncedToday(d)) {
      windowNote = lang === 'en'
        ? 'This phone has not synced today yet — hourly usage will appear once it syncs.'
        : 'الموبايل لم يزامن اليوم بعد — هيظهر استهلاك آخر ساعات بمجرد ما يزامن.';
      rawApps = [];
    } else if (!snaps.length) {
      windowNote = lang === 'en'
        ? 'Hourly snapshots just started — check back after next sync (~5 min).'
        : 'بدأ تسجيل اللقطات بالساعات الآن — هيظهر السحب خلال دقايق مع المزامنة الجاية.';
      rawApps = [];
    } else {
      // Find snapshot closest to targetTs (preferring <= targetTs, else oldest available)
      let base = snaps[0];
      for (const s of snaps) {
        if (s.ts <= targetTs) base = s;
        else break;
      }
      const spanMin = Math.max(1, Math.round((now - base.ts) / 60000));
      const baseTime = new Date(base.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
      windowNote = lang === 'en'
        ? `Tracked window: ${baseTime} → Now (${spanMin < 60 ? spanMin + 'm' : (spanMin / 60).toFixed(1) + 'h'})`
        : `النطاق المسجّل: من ${baseTime} حتى الآن (${spanMin < 60 ? spanMin + ' دقيقة' : (spanMin / 60).toFixed(1) + ' ساعة'})`;

      // If snapshot is from yesterday, include remaining yesterday bytes (last yesterday snap - base) + today's apps
      let yestEnd = null;
      if (base.day !== todayKey) {
        for (let i = snaps.length - 1; i >= 0; i--) {
          if (snaps[i].day === base.day) { yestEnd = snaps[i]; break; }
        }
      }

      const curMap = {};
      for (const a of curTodayApps) {
        curMap[a.pkg || a.name] = a;
      }
      const allKeys = new Set([
        ...Object.keys(curMap),
        ...Object.keys(base.apps || {}),
        ...(yestEnd ? Object.keys(yestEnd.apps || {}) : [])
      ]);

      for (const k of allKeys) {
        const cur = curMap[k];
        const b = (base.apps && base.apps[k]) || { w: 0, m: 0, b: 0, r: 0, x: 0, t: 0 };
        let w = 0, m = 0, bg = 0, rx = 0, tx = 0;
        if (base.day === todayKey) {
          w = Math.max(0, (cur ? (cur.wifi || 0) : 0) - (b.w || 0));
          m = Math.max(0, (cur ? (cur.mobile || 0) : 0) - (b.m || 0));
          bg = Math.max(0, (cur ? (cur.bg || 0) : 0) - (b.b || 0));
          rx = Math.max(0, (cur ? (cur.rx || 0) : 0) - (b.r || 0));
          tx = Math.max(0, (cur ? (cur.tx || 0) : 0) - (b.x || 0));
        } else {
          const ye = (yestEnd && yestEnd.apps && yestEnd.apps[k]) || b;
          w = Math.max(0, (ye.w || 0) - (b.w || 0)) + (cur ? (cur.wifi || 0) : 0);
          m = Math.max(0, (ye.m || 0) - (b.m || 0)) + (cur ? (cur.mobile || 0) : 0);
          bg = Math.max(0, (ye.b || 0) - (b.b || 0)) + (cur ? (cur.bg || 0) : 0);
          rx = Math.max(0, (ye.r || 0) - (b.r || 0)) + (cur ? (cur.rx || 0) : 0);
          tx = Math.max(0, (ye.x || 0) - (b.x || 0)) + (cur ? (cur.tx || 0) : 0);
        }
        const tot = w + m;
        if (tot < 16384) continue; // ignore < 16 KB jitter
        rawApps.push({
          pkg: cur ? cur.pkg : k,
          name: (cur && cur.name) || b.n || k,
          wifi: w, mobile: m, bg, rx, tx, total: tot
        });
      }
    }
  } else if (devAppPeriod === 'today') {
    rawApps = net.apps_today || [];
  } else if (devAppPeriod === 'yesterday') {
    rawApps = net.apps_yesterday || (availDates.length >= 2 ? byDay[availDates[availDates.length - 2]] : []) || [];
  } else if (devAppPeriod === '7d') {
    rawApps = net.apps_7d || [];
  } else if (devAppPeriod === 'custom') {
    const agg = {};
    const fDate = devAppFrom || (availDates[0] || '');
    const tDate = devAppTo || (availDates[availDates.length - 1] || '');
    for (const [dk, list] of Object.entries(byDay)) {
      if (fDate && dk < fDate) continue;
      if (tDate && dk > tDate) continue;
      for (const a of (list || [])) {
        const key = a.pkg || a.name;
        if (!agg[key]) {
          agg[key] = { pkg: a.pkg, name: a.name, wifi: 0, mobile: 0, rx: 0, tx: 0, bg: 0, fg: 0, total: 0 };
        }
        agg[key].wifi += a.wifi || 0;
        agg[key].mobile += a.mobile || 0;
        agg[key].rx += a.rx || 0;
        agg[key].tx += a.tx || 0;
        agg[key].bg += a.bg || 0;
        agg[key].fg += a.fg || 0;
        agg[key].total += a.total || 0;
      }
    }
    rawApps = Object.values(agg);
  } else {
    rawApps = net.apps_month || [];
  }

  const q = devAppSearch.trim().toLowerCase();
  let apps = rawApps.filter(a => !q || (a.name || '').toLowerCase().includes(q) || (a.pkg || '').toLowerCase().includes(q));
  apps = [...apps].sort((a, x) => (x[devAppSort] || 0) - (a[devAppSort] || 0));
  const periodWifiSum = apps.reduce((s, a) => s + (a.wifi || 0), 0);
  const periodMobSum = apps.reduce((s, a) => s + (a.mobile || 0), 0);

  // PC Deep Monitor data (Sites, Categories, Hourly deltas for PC!)
  const pcDeep = d.is_pc ? (net.pc_deep || {}) : null;
  let pcSites = [];
  let pcCats = [];
  let pcWindowNote = windowNote;

  if (d.is_pc) {
    const deepSnaps = Array.isArray(d.pc_deep_snapshots) ? d.pc_deep_snapshots : [];
    const sByDay = pcDeep.sites_by_day || {};
    const cByDay = pcDeep.cats_by_day || {};

    if (hourPeriods[devAppPeriod]) {
      const hrs = hourPeriods[devAppPeriod];
      const now = Date.now();
      const targetTs = now - hrs * 3600 * 1000;
      const todayKey = localTodayStr();
      if (deepSnaps.length) {
        let base = deepSnaps[0];
        for (const s of deepSnaps) {
          if (s.ts <= targetTs) base = s; else break;
        }
        const spanMin = Math.max(1, Math.round((now - base.ts) / 60000));
        const baseTime = new Date(base.ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        pcWindowNote = lang === 'en'
          ? `PC Deep window: ${baseTime} → Now (${spanMin < 60 ? spanMin + 'm' : (spanMin / 60).toFixed(1) + 'h'})`
          : `النطاق المسجّل للاب: من ${baseTime} حتى الآن (${spanMin < 60 ? spanMin + ' دقيقة' : (spanMin / 60).toFixed(1) + ' ساعة'})`;

        let yEnd = null;
        if (base.day !== todayKey) {
          for (let i = deepSnaps.length - 1; i >= 0; i--) {
            if (deepSnaps[i].day === base.day) { yEnd = deepSnaps[i]; break; }
          }
        }
        const calcDelta = (curList, keyFn, baseMap, yEndMap, buildFn) => {
          const curMap = {};
          for (const it of (curList || [])) curMap[keyFn(it)] = it;
          const keys = new Set([...Object.keys(curMap), ...Object.keys(baseMap || {}), ...(yEndMap ? Object.keys(yEndMap) : [])]);
          const out = [];
          for (const k of keys) {
            const c = curMap[k];
            const b = (baseMap && baseMap[k]) || { r: 0, x: 0, t: 0 };
            let rx = 0, tx = 0;
            if (base.day === todayKey) {
              rx = Math.max(0, (c ? (c.rx || 0) : 0) - (b.r || 0));
              tx = Math.max(0, (c ? (c.tx || 0) : 0) - (b.x || 0));
            } else {
              const ye = (yEndMap && yEndMap[k]) || b;
              rx = Math.max(0, (ye.r || 0) - (b.r || 0)) + (c ? (c.rx || 0) : 0);
              tx = Math.max(0, (ye.x || 0) - (b.x || 0)) + (c ? (c.tx || 0) : 0);
            }
            if (rx + tx < 4096) continue;
            out.push(buildFn(k, c, b, rx, tx));
          }
          return out.sort((a, b) => (b.total || 0) - (a.total || 0));
        };

        // Recompute PC apps from deep snapshots for exact hourly accuracy
        const hourlyPcApps = calcDelta(
          net.apps_today || [],
          a => (a.pkg || '').replace(/\.exe$/i, '').toLowerCase(),
          base.apps,
          yEnd ? yEnd.apps : null,
          (k, c, b, rx, tx) => ({
            pkg: c ? c.pkg : `${k}.exe`,
            name: (c && c.name) || b.n || k,
            cat: (c && c.cat) || b.c || 'browsing',
            wifi: rx + tx, mobile: 0, bg: 0, rx, tx, total: rx + tx,
            top_sites: (c && c.top_sites) || []
          })
        );
        if (hourlyPcApps.length || pcDeep.probe_running) {
          rawApps = hourlyPcApps;
          apps = rawApps.filter(a => !q || (a.name || '').toLowerCase().includes(q) || (a.pkg || '').toLowerCase().includes(q));
          apps = [...apps].sort((a, x) => (x[devAppSort] || 0) - (a[devAppSort] || 0));
        }

        pcSites = calcDelta(
          pcDeep.sites_today || [],
          s => s.domain,
          base.sites,
          yEnd ? yEnd.sites : null,
          (k, c, b, rx, tx) => ({
            domain: k,
            cat: (c && c.cat) || b.c || 'browsing',
            app: (c && c.app) || b.a || '',
            rx, tx, total: rx + tx
          })
        );
        pcCats = calcDelta(
          pcDeep.cats_today || [],
          c => c.cat,
          base.cats,
          yEnd ? yEnd.cats : null,
          (k, c, b, rx, tx) => ({ cat: k, rx, tx, total: rx + tx })
        );
      }
    } else if (devAppPeriod === 'today') {
      pcSites = pcDeep.sites_today || [];
      pcCats = pcDeep.cats_today || [];
    } else if (devAppPeriod === 'yesterday') {
      pcSites = pcDeep.sites_yesterday || [];
      pcCats = pcDeep.cats_yesterday || [];
    } else if (devAppPeriod === '7d') {
      pcSites = pcDeep.sites_7d || [];
      pcCats = pcDeep.cats_7d || [];
    } else if (devAppPeriod === 'custom') {
      const fDate = devAppFrom || (availDates[0] || '');
      const tDate = devAppTo || (availDates[availDates.length - 1] || '');
      const sAgg = {}, cAgg = {};
      for (const [dk, list] of Object.entries(sByDay)) {
        if ((fDate && dk < fDate) || (tDate && dk > tDate)) continue;
        for (const s of (list || [])) {
          if (!sAgg[s.domain]) sAgg[s.domain] = { domain: s.domain, cat: s.cat, app: s.app || '', rx: 0, tx: 0, total: 0 };
          sAgg[s.domain].rx += s.rx || 0; sAgg[s.domain].tx += s.tx || 0; sAgg[s.domain].total += s.total || 0;
        }
      }
      for (const [dk, list] of Object.entries(cByDay)) {
        if ((fDate && dk < fDate) || (tDate && dk > tDate)) continue;
        for (const c of (list || [])) {
          if (!cAgg[c.cat]) cAgg[c.cat] = { cat: c.cat, rx: 0, tx: 0, total: 0 };
          cAgg[c.cat].rx += c.rx || 0; cAgg[c.cat].tx += c.tx || 0; cAgg[c.cat].total += c.total || 0;
        }
      }
      pcSites = Object.values(sAgg).sort((a, b) => b.total - a.total);
      pcCats = Object.values(cAgg).sort((a, b) => b.total - a.total);
    } else {
      pcSites = pcDeep.sites_month || [];
      pcCats = pcDeep.cats_month || [];
    }
    if (q) {
      pcSites = pcSites.filter(s => (s.domain || '').toLowerCase().includes(q) || (s.app || '').toLowerCase().includes(q));
    }
  }

  const totalAppsSum = Math.max(1, apps.reduce((s, a) => s + (a.total || 0), 0));
  const appsRowsHtml = !apps.length
    ? `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:20px;">${lang==='en'?'No app network data synced for this period.':'لا توجد بيانات تطبيقات لهذه الفترة.'}</td></tr>`
    : apps.map(a => {
        const sharePct = Math.round(((a.total || 0) * 100) / totalAppsSum);
        const siteChips = (d.is_pc && Array.isArray(a.top_sites) && a.top_sites.length)
          ? `<div style="display:flex;gap:5px;flex-wrap:wrap;margin-top:5px;">` +
            a.top_sites.map(st => `<span class="badge muted" style="font-size:10px;padding:1px 6px;cursor:pointer;direction:ltr;" onclick="pcDeepTab='sites';devAppSearch='${esc(st.d)}';renderDeviceInspector()" title="عرض تفاصيل الموقع">🌐 ${esc(st.d)} · <strong>${fmtBytes(st.b)}</strong></span>`).join('') +
            `</div>`
          : '';
        return `<tr>
          <td>
            <div style="display:flex;align-items:center;gap:7px;flex-wrap:wrap;">
              <strong>${esc(a.name)}</strong>
              ${d.is_pc && a.cat ? catBadgeHtml(a.cat) : ''}
            </div>
            <div style="font-size:10.5px;color:var(--muted);direction:ltr;">${esc(a.pkg)}</div>
            ${siteChips}
          </td>
          <td class="num" style="color:#38BDF8;">${fmtBytes(a.wifi)}</td>
          <td class="num" style="color:#F59E0B;">${d.is_pc ? `${sharePct}%` : fmtBytes(a.mobile)}</td>
          <td class="num" style="color:#C4B5FD;">${d.is_pc ? fmtBytes(a.rx) : fmtBytes(a.bg)}</td>
          <td class="num" style="color:var(--muted);">${d.is_pc ? fmtBytes(a.tx) : `↓${fmtBytes(a.rx)} / ↑${fmtBytes(a.tx)}`}</td>
          <td class="num" style="color:var(--accent-txt);font-size:13px;">${fmtBytes(a.total)}</td>
        </tr>`;
      }).join('');

  // PC Websites table rows
  const totalSitesSum = Math.max(1, pcSites.reduce((s, x) => s + (x.total || 0), 0));
  const pcSitesRowsHtml = !pcSites.length
    ? `<tr><td colspan="6" style="text-align:center;color:var(--muted);padding:24px;">
        ${pcDeep && pcDeep.probe_running
          ? (lang==='en'?'Browse any site or open an app — live domains will appear here within seconds!':'افتح أي موقع أو فيديو أو لعبة — المواقع والدومينات هتظهر هنا بالبايت خلال ثواني!')
          : (lang==='en'?'Click "Enable Exact Byte-Level Monitor (Admin)" above to track every website (YouTube, Facebook, TikTok, etc.).':'اضغط زر "🛡 تفعيل الرصد الدقيق لكل برنامج وموقع بالبايت (Admin)" بالأعلى عشان تشوف كل موقع ودومين (YouTube / Facebook / TikTok / الألعاب) بالظبط!')}
      </td></tr>`
    : pcSites.map(s => {
        const pct = Math.max(1, Math.round(((s.total || 0) * 100) / totalSitesSum));
        const cm = PC_CAT_META[s.cat] || PC_CAT_META.browsing;
        return `<tr>
          <td>
            <div style="font-weight:800;direction:ltr;display:inline-block;">🌐 ${esc(s.domain)}</div>
            <div class="bar-track" style="height:4px;margin-top:5px;max-width:220px;"><div class="bar-fill" style="width:${pct}%;background:${cm.col};"></div></div>
          </td>
          <td>${catBadgeHtml(s.cat)}</td>
          <td style="font-size:12px;color:var(--muted);">${esc(s.app || '--')}</td>
          <td class="num" style="color:#38BDF8;">↓ ${fmtBytes(s.rx)}</td>
          <td class="num" style="color:#C4B5FD;">↑ ${fmtBytes(s.tx)}</td>
          <td class="num" style="color:var(--accent-txt);font-size:13px;">${fmtBytes(s.total)} <span style="font-size:10.5px;color:var(--muted);">(${pct}%)</span></td>
        </tr>`;
      }).join('');

  // PC Categories visual view
  const totalCatsSum = Math.max(1, pcCats.reduce((s, x) => s + (x.total || 0), 0));
  const pcCatsHtml = !pcCats.length
    ? `<div class="empty-state" style="padding:24px;">${lang==='en'?'No categorized PC traffic recorded in this window yet.':'لا توجد بيانات تصنيفات مسجلة في هذه الفترة بعد.'}</div>`
    : `<div class="stack-bar" style="height:16px;margin-bottom:14px;">
        ${pcCats.map(c => {
          const cm = PC_CAT_META[c.cat] || PC_CAT_META.browsing;
          const pct = ((c.total || 0) * 100) / totalCatsSum;
          return `<div class="stack-seg" style="width:${pct.toFixed(2)}%;background:${cm.col};" title="${lang==='en'?cm.en:cm.ar}: ${fmtBytes(c.total)} (${pct.toFixed(1)}%)"></div>`;
        }).join('')}
      </div>
      <div class="grid3" style="gap:10px;">
        ${pcCats.map(c => {
          const cm = PC_CAT_META[c.cat] || PC_CAT_META.browsing;
          const pct = Math.round(((c.total || 0) * 100) / totalCatsSum);
          return `<div style="background:var(--card2);border:1px solid ${cm.col}44;border-radius:12px;padding:12px;">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:6px;">
              <strong style="font-size:13px;color:${cm.col};">${cm.icon} ${lang==='en'?cm.en:cm.ar}</strong>
              <span class="badge muted num">${pct}%</span>
            </div>
            <div class="num" style="font-size:20px;font-weight:900;color:var(--text);">${fmtBytes(c.total)}</div>
            <div style="font-size:11px;color:var(--muted);margin-top:4px;" class="num">↓ ${fmtBytes(c.rx)} • ↑ ${fmtBytes(c.tx)}</div>
            <div class="bar-track" style="height:5px;margin-top:8px;"><div class="bar-fill" style="width:${pct}%;background:${cm.col};"></div></div>
          </div>`;
        }).join('')}
      </div>`;

  // PC Adapters fallback tab
  const pcAdapters = (d.is_pc && Array.isArray(net.pc_adapters)) ? net.pc_adapters : [];
  const pcAdaptersRowsHtml = !pcAdapters.length
    ? `<tr><td colspan="4" style="text-align:center;color:var(--muted);padding:18px;">--</td></tr>`
    : pcAdapters.map(a => `<tr>
        <td><strong>${esc(a.name)}</strong><div style="font-size:10.5px;color:var(--muted);direction:ltr;">${esc(a.pkg)}</div></td>
        <td class="num" style="color:#38BDF8;">↓ ${fmtBytes(a.rx)}</td>
        <td class="num" style="color:#C4B5FD;">↑ ${fmtBytes(a.tx)}</td>
        <td class="num" style="color:var(--accent-txt);font-size:13px;">${fmtBytes(a.total)}</td>
      </tr>`).join('');

  // PC Deep Monitor Control Banner
  const pcProbeBannerHtml = !d.is_pc ? '' : `
    <div style="background:${pcDeep.probe_running ? 'linear-gradient(135deg,rgba(16,185,129,0.12),rgba(56,189,248,0.08))' : 'linear-gradient(135deg,rgba(245,158,11,0.12),rgba(167,139,250,0.09))'};border:1px solid ${pcDeep.probe_running ? 'rgba(16,185,129,0.4)' : 'rgba(245,158,11,0.38)'};border-radius:13px;padding:12px 14px;margin-bottom:13px;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;">
      <div style="flex:1;min-width:240px;">
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <strong style="font-size:13.5px;color:${pcDeep.probe_running ? 'var(--accent-txt)' : '#FBBF24'};">
            ${pcDeep.probe_running
              ? (lang==='en'?'🛡 Exact Byte-Level PC Monitor ACTIVE (Windows ETW + DNS)':'🛡 الرصد الدقيق للاب شغال الآن (ETW + DNS) — كل ميجا بالبايت!')
              : (lang==='en'?'⚡ Basic PC Mode (Active Apps Estimate) — Upgrade for Exact Websites & Bytes':'⚡ الوضع الأساسي (تقدير البرامج النشطة) — فعّل الرصد الدقيق لكل موقع وبرنامج')}
          </strong>
          ${pcDeep.probe_running ? `<span class="badge green">DNS: ${pcDeep.dns_cache_size || 0} domains</span>` : ''}
        </div>
        <div style="font-size:11.5px;color:var(--muted);margin-top:4px;">
          ${pcDeep.probe_running
            ? (lang==='en'?'Tracking every app, game, and website (YouTube, Facebook, TikTok, Steam...) accurately — even while Karing VPN is active!':'يرصد كل برنامج ولعبة وموقع (يوتيوب، فيسبوك، تيك توك، ألعاب، تحميلات...) بدقة 100% بالبايت — حتى مع تشغيل الكونفيج Karing!')
            : (lang==='en'?'Click once to grant Windows Admin permission so BatteryGuard tracks exact bytes for every app, game, and website via native Windows ETW (zero third-party drivers).':'اضغط مرة واحدة ووافق على صلاحية الأدمن لبدء رصد كل بايت رايح لأي برنامج أو لعبة أو موقع (يوتيوب، فيس، ألعاب...) باستخدام نظام ويندوز الأصلي ETW بدون أي برامج خارجية.')}
        </div>
        ${pcDeep.probe_error ? `<div style="font-size:11px;color:#FCA5A5;margin-top:4px;">⚠ ${esc(pcDeep.probe_error)}</div>` : ''}
      </div>
      <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
        ${pcDeep.probe_running
          ? `<button class="btn sm ${pcDeep.autostart ? 'primary' : ''}" onclick="togglePcProbeAutoStart(${pcDeep.autostart ? 'false' : 'true'})">
               ${pcDeep.autostart ? (lang==='en'?'✓ Auto-Start with Windows':'✓ يعمل تلقائياً مع ويندوز') : (lang==='en'?'⚙ Enable Auto-Start on Boot':'⚙ تشغيل تلقائي مع ويندوز')}
             </button>
             <button class="btn sm danger" onclick="stopPcProbe()">${lang==='en'?'Stop Probe':'إيقاف المراقب'}</button>`
          : `<button class="btn primary" ${pcProbeBusy ? 'disabled' : ''} onclick="startPcProbe()">
               ${pcProbeBusy ? (lang==='en'?'Starting...':'جاري التفعيل...') : (lang==='en'?'🛡 Enable Exact Byte-Level Monitor (Admin)':'🛡 تفعيل الرصد الدقيق لكل برنامج وموقع (Admin)')}
             </button>`}
      </div>
    </div>`;

  // 7-day device chart
  const d7 = net.daily_7d || [];
  const max7 = Math.max(1, ...d7.map(x => (x.wifi || 0) + (x.mobile || 0)));
  const chart7Html = d7.length
    ? `<div style="display:flex;align-items:flex-end;gap:10px;height:145px;padding-top:10px;direction:ltr;">` +
      d7.map(x => {
        const hW = Math.round(((x.wifi || 0) / max7) * 100);
        const hM = Math.round(((x.mobile || 0) / max7) * 100);
        return `<div style="flex:1;display:flex;flex-direction:column;align-items:center;gap:4px;">
          <div style="font-size:10px;color:#7DD3FC;">${fmtBytes((x.wifi||0)+(x.mobile||0))}</div>
          <div style="width:100%;max-width:38px;height:104px;display:flex;flex-direction:column;justify-content:flex-end;background:rgba(148,163,184,0.08);border-radius:7px;overflow:hidden;">
            <div style="height:${hM}px;background:#F59E0B;"></div>
            <div style="height:${hW}px;background:#38BDF8;"></div>
          </div>
          <div style="font-size:10.5px;color:var(--muted);">${esc(x.date.slice(5))}</div>
        </div>`;
      }).join('') + `</div>`
    : `<div class="empty-state" style="padding:16px;">--</div>`;

  root.innerHTML = `
    <!-- DEVICE IDENTITY & RENAME HEADER -->
    <div class="card" style="border-color:rgba(16,185,129,0.35);">
      <div class="card-hdr" style="margin-bottom:10px;">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span style="font-size:18px;font-weight:900;">${d.is_pc ? '💻' : '📱'} ${esc(d.alias)}</span>
          ${d.owner ? `<span class="badge green">👤 ${esc(d.owner)}</span>` : ''}
          ${net.vpn_active ? `<span class="badge purple">🔒 ${esc(net.vpn_adapter || 'VPN / Config ON')}</span>` : `<span class="badge muted">🌐 ${lang==='en'?'Direct (VPN Off)':'بدون كونفيج'}</span>`}
          <span class="badge blue">${esc(d.brand || '')} ${esc(d.model || '')}</span>
          ${!d.is_pc ? `<span class="badge ${(d.app_code||0) < ((state?.ota_apk?.versionCode)||0) ? 'amber' : 'green'}">v${esc(d.app_ver || '1.3')}${(d.app_code||0) < ((state?.ota_apk?.versionCode)||0) ? ' ⬆' : ' ✓'}</span>` : ''}
          <span class="badge muted">${esc(d.last_transport || 'WIFI')} • ${d.is_pc ? (lang==='en'?'Live':'مباشر') : fmtAgo(d.last_seen)}</span>
        </div>
        <div style="display:flex;gap:8px;align-items:center;">
          ${d.is_pc ? '' : `<button class="btn sm blue" onclick="doPushOta('${esc(d.device_id)}')">🚀 ${lang==='en'?'Push App Update':'تحديث لاسلكي'}</button>`}
          ${d.is_pc ? '' : `<button class="btn sm danger" onclick="deleteDevice('${esc(d.device_id)}')">${lang==='en'?'Remove Phone':'حذف الموبايل'}</button>`}
        </div>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr auto;gap:10px;align-items:end;">
        <div>
          <div class="kpi-lbl">${lang==='en'?'Custom Device Name':'تسمية الجهاز'}</div>
          <input type="text" id="dEditAlias" value="${esc(d.alias)}">
        </div>
        <div>
          <div class="kpi-lbl">${lang==='en'?'Person / Owner Name':'اسم صاحب الجهاز'}</div>
          <input type="text" id="dEditOwner" value="${esc(d.owner || '')}" placeholder="${lang==='en'?'e.g. Saad':'مثلاً: سعد / ماما / أحمد'}">
        </div>
        <button class="btn primary" onclick="saveDeviceIdentity('${esc(d.device_id)}')">${lang==='en'?'Save Name ✓':'حفظ الاسم ✓'}</button>
      </div>
    </div>

    <!-- VPN / CONFIG VS DIRECT SPLIT CARD FOR THIS DEVICE -->
    <div class="card" style="border-color:rgba(167,139,250,0.32);">
      <div class="card-hdr">
        <span class="card-title">🔒 ${lang==='en'?'VPN / Config (Karing / V2Ray) vs 🌐 Direct Consumption':'استهلاك الكونفيج (Karing / V2Ray) vs النت العادي لهذا الجهاز'}</span>
        <span class="badge ${net.vpn_active?'purple':'muted'}">${net.vpn_active ? (lang==='en'?'🔒 Config Active Now':'🔒 الكونفيج شغال الآن') : (lang==='en'?'🌐 VPN Off':'🌐 الكونفيج مقفول')}</span>
      </div>
      <div class="grid4" style="margin-bottom:10px;">
        <div class="kpi" style="background:var(--card2);border-color:rgba(167,139,250,0.3);">
          <div class="kpi-lbl" style="color:#C4B5FD;">🔒 ${lang==='en'?'Config ON (Month)':'أثناء الكونفيج (الشهر)'}</div>
          <div class="kpi-val" style="font-size:18px;color:#A78BFA;">${fmtBytes(mo.vpn_total)}</div>
          <div class="kpi-sub">${(mo.vpn_total||0)+(mo.direct_total||0) > 0 ? Math.round(((mo.vpn_total||0)*100)/((mo.vpn_total||0)+(mo.direct_total||0))) + '%' : '--'}${mo.vpn_sec ? (' • ' + Math.round(mo.vpn_sec/60) + (lang==='en'?'m':'د')) : ''}</div>
        </div>
        <div class="kpi" style="background:var(--card2);border-color:rgba(56,189,248,0.28);">
          <div class="kpi-lbl" style="color:#7DD3FC;">🌐 ${lang==='en'?'Config OFF / Direct (Month)':'بدون كونفيج (الشهر)'}</div>
          <div class="kpi-val" style="font-size:18px;color:#38BDF8;">${fmtBytes(mo.direct_total)}</div>
          <div class="kpi-sub">${(mo.vpn_total||0)+(mo.direct_total||0) > 0 ? Math.round(((mo.direct_total||0)*100)/((mo.vpn_total||0)+(mo.direct_total||0))) + '%' : '--'}${mo.direct_sec ? (' • ' + Math.round(mo.direct_sec/60) + (lang==='en'?'m':'د')) : ''}</div>
        </div>
        <div class="kpi" style="background:var(--card2);">
          <div class="kpi-lbl" style="color:#C4B5FD;">🔒 ${lang==='en'?'Config ON (Today)':'الكونفيج اليوم (تتبع فعلي)'}</div>
          <div class="kpi-val" style="font-size:18px;color:#C4B5FD;">${fmtBytes(td.vpn_total)}</div>
          <div class="kpi-sub">${td.vpn_sec ? (Math.round(td.vpn_sec/60) + (lang==='en'?'m active':' د تشغيل')) : (lang==='en'?'Live tracking active':'التتبع اللحظي نشط')}</div>
        </div>
        <div class="kpi" style="background:var(--card2);">
          <div class="kpi-lbl" style="color:#7DD3FC;">🌐 ${lang==='en'?'Config OFF (Today)':'بدون كونفيج اليوم'}</div>
          <div class="kpi-val" style="font-size:18px;color:#7DD3FC;">${fmtBytes(td.direct_total)}</div>
          <div class="kpi-sub">${td.direct_sec ? (Math.round(td.direct_sec/60) + (lang==='en'?'m direct':' د مباشر')) : ''}</div>
        </div>
      </div>
      <div class="stack-bar" style="height:10px;">
        <div class="stack-seg" style="width:${(mo.vpn_total||0)+(mo.direct_total||0)>0 ? Math.round(((mo.vpn_total||0)*100)/((mo.vpn_total||0)+(mo.direct_total||0))) : 0}%;background:#A78BFA;"></div>
        <div class="stack-seg" style="width:${(mo.vpn_total||0)+(mo.direct_total||0)>0 ? Math.round(((mo.direct_total||0)*100)/((mo.vpn_total||0)+(mo.direct_total||0))) : 0}%;background:#38BDF8;"></div>
      </div>
      ${(!d.is_pc && (mo.untracked_total || 0) > 1048576) ? `
        <div style="margin-top:9px;padding:8px 11px;border-radius:10px;background:rgba(148,163,184,0.08);font-size:11.5px;color:var(--muted);">
          📦 ${lang==='en'?'Historical data prior to v1.3 live VPN ledger (Android merges past VPN app traffic via migrateTun):':'استهلاك سابق قبل بدء التتبع اللحظي (أندرويد بيدمج الاستهلاك القديم قبل التثبيت):'}
          <strong class="num" style="color:var(--text);">${fmtBytes(mo.untracked_total)}</strong>
          ${(mo.vpn_apps && mo.vpn_apps.length) ? ` • <span style="color:#C4B5FD;">VPN Apps: ${mo.vpn_apps.map(a => esc(a.name)+' ('+fmtBytes(a.bytes)+')').join(', ')}</span>` : ''}
        </div>` : ''}
    </div>

    <!-- NETWORK & BATTERY KPIS -->
    <div class="grid4">
      <div class="kpi" style="border-color:rgba(56,189,248,0.3);">
        <div class="kpi-lbl">${lang==='en'?'Wi-Fi This Month':'واي فاي هذا الشهر'}</div>
        <div class="kpi-val" style="color:#38BDF8;">${fmtBytes(mo.wifi_total)}</div>
        <div class="kpi-sub num">↓ ${fmtBytes(mo.wifi_rx)} • ↑ ${fmtBytes(mo.wifi_tx)}</div>
      </div>
      <div class="kpi">
        <div class="kpi-lbl">${lang==='en'?'Wi-Fi Today':'واي فاي اليوم'}</div>
        <div class="kpi-val" style="color:#7DD3FC;">${fmtBytes(td.wifi_total)}</div>
        <div class="kpi-sub num">↓ ${fmtBytes(td.wifi_rx)} • ↑ ${fmtBytes(td.wifi_tx)}</div>
      </div>
      <div class="kpi" style="border-color:rgba(245,158,11,0.3);">
        <div class="kpi-lbl">${lang==='en'?'Mobile Data (Month / Today)':'بيانات الهاتف (الشهر)'}</div>
        <div class="kpi-val" style="color:#F59E0B;">${fmtBytes(mo.mob_total)}</div>
        <div class="kpi-sub">${lang==='en'?'Today: ':'اليوم: '}<strong class="num">${fmtBytes(td.mob_total)}</strong></div>
      </div>
      <div class="kpi" style="border-color:rgba(16,185,129,0.3);">
        <div class="kpi-lbl">${lang==='en'?'Live Battery & Health':'البطارية والصحة'}</div>
        <div class="kpi-val" style="color:var(--accent-txt);">${b.level ?? '--'}% ${b.charging ? '⚡' : ''}</div>
        <div class="kpi-sub">${b.temp_c ?? '--'}°C • ${b.watts ?? '--'}W • ${lang==='en'?'Health':'الصحة'}: ${b.health_pct ? b.health_pct+'%' : '--'}</div>
      </div>
    </div>

    <!-- QUOTA CONTROL PANEL + 7D CHART -->
    <div class="grid2">
      <div class="card">
        <div class="card-hdr">
          <span class="card-title">⚙ ${lang==='en'?'Remote Quota & Warning Control':'التحكم في حدود النت والتحذيرات لهذا الموبايل'}</span>
          <span class="badge purple">${lang==='en'?'Synced to Phone':'يتطبق تلقائياً على الموبايل'}</span>
        </div>

        ${qBar(lang==='en'?'Daily Wi-Fi':'واي فاي اليوم', p.daily_wifi_enabled, td.wifi_total || 0, (p.daily_wifi_mb||5120)*1048576, (p.daily_wifi_mb||5120)+' MB', '#38BDF8')}
        ${qBar(lang==='en'?'Monthly Wi-Fi':'واي فاي الشهر', p.monthly_wifi_enabled!==false, mo.wifi_total || 0, (p.monthly_wifi_gb||250)*1073741824, (p.monthly_wifi_gb||250)+' GB', '#38BDF8')}
        ${qBar(lang==='en'?'Daily Mobile':'داتا اليوم', p.daily_mob_enabled!==false, td.mob_total || 0, (p.daily_mob_mb||1024)*1048576, (p.daily_mob_mb||1024)+' MB', '#10B981')}
        ${qBar(lang==='en'?'Monthly Mobile':'داتا الشهر', p.monthly_mob_enabled, mo.mob_total || 0, (p.monthly_mob_gb||20)*1073741824, (p.monthly_mob_gb||20)+' GB', '#F59E0B')}

        <hr style="border:none;border-top:1px solid var(--border);margin:12px 0;">

        <div class="pol-row">
          <div style="display:flex;align-items:center;gap:9px;">
            <label class="switch"><input type="checkbox" id="pDWifiEn" ${p.daily_wifi_enabled?'checked':''}><span class="slider"></span></label>
            <strong>${lang==='en'?'Daily Wi-Fi Cap (MB)':'حد Wi-Fi اليومي (MB)'}</strong>
          </div>
          <input type="number" id="pDWifiMb" value="${p.daily_wifi_mb||5120}" style="width:110px;text-align:center;">
        </div>
        <div class="pol-row">
          <div style="display:flex;align-items:center;gap:9px;">
            <label class="switch"><input type="checkbox" id="pMWifiEn" ${p.monthly_wifi_enabled!==false?'checked':''}><span class="slider"></span></label>
            <strong>${lang==='en'?'Monthly Wi-Fi Cap (GB)':'حد Wi-Fi الشهري (GB)'}</strong>
          </div>
          <input type="number" id="pMWifiGb" value="${p.monthly_wifi_gb||250}" style="width:110px;text-align:center;">
        </div>
        <div class="pol-row">
          <div style="display:flex;align-items:center;gap:9px;">
            <label class="switch"><input type="checkbox" id="pDMobEn" ${p.daily_mob_enabled!==false?'checked':''}><span class="slider"></span></label>
            <strong>${lang==='en'?'Daily Mobile Cap (MB)':'حد الداتا اليومي (MB)'}</strong>
          </div>
          <input type="number" id="pDMobMb" value="${p.daily_mob_mb||1024}" style="width:110px;text-align:center;">
        </div>
        <div class="pol-row">
          <div style="display:flex;align-items:center;gap:9px;">
            <label class="switch"><input type="checkbox" id="pMMobEn" ${p.monthly_mob_enabled?'checked':''}><span class="slider"></span></label>
            <strong>${lang==='en'?'Monthly Mobile Cap (GB)':'حد الداتا الشهري (GB)'}</strong>
          </div>
          <input type="number" id="pMMobGb" value="${p.monthly_mob_gb||20}" style="width:110px;text-align:center;">
        </div>
        <div class="grid3" style="margin-top:10px;margin-bottom:10px;">
          <div>
            <div class="kpi-lbl">${lang==='en'?'Warn %':'تحذير عند %'}</div>
            <input type="number" id="pWarnPct" value="${p.quota_warn_pct||80}" min="50" max="99">
          </div>
          <div>
            <div class="kpi-lbl">${lang==='en'?'Billing Day':'يوم التجديد'}</div>
            <input type="number" id="pBillDay" value="${p.billing_day||1}" min="1" max="28">
          </div>
          <div>
            <div class="kpi-lbl">${lang==='en'?'Phone Alerts':'إشعارات الموبايل'}</div>
            <label class="switch" style="margin-top:5px;"><input type="checkbox" id="pAlertsEn" ${p.alert_data_quota!==false?'checked':''}><span class="slider"></span></label>
          </div>
        </div>
        <button class="btn primary" style="width:100%;" onclick="saveDevicePolicy('${esc(d.device_id)}')">${lang==='en'?'Save & Push Limits to Phone ✓':'حفظ وإرسال الحدود للموبايل ✓'}</button>
      </div>

      <div style="display:flex;flex-direction:column;gap:16px;">
        <div class="card" style="margin-bottom:0;">
          <div class="card-hdr"><span class="card-title">📅 ${lang==='en'?'7-Day Daily Consumption':'استهلاك الموبايل خلال آخر 7 أيام'}</span></div>
          ${chart7Html}
        </div>

        <div class="card" style="margin-bottom:0;border-color:rgba(245,158,11,0.35);">
          <div class="card-hdr"><span class="card-title">📣 ${lang==='en'?'Send Instant Warning to Phone':'إرسال تحذير مخصص لشاشة الموبايل'}</span></div>
          <div style="font-size:12px;color:var(--muted);margin-bottom:9px;">
            ${lang==='en'?'Delivers a high-priority notification to this phone on next Wi-Fi sync or immediately via USB Sync.':'بيوصل إشعار فوري على شاشة الموبايل ده في المزامنة الجاية (أو فورًا لو متوصل USB).'}
          </div>
          <input type="text" id="remoteAlertMsg" placeholder="${lang==='en'?'e.g. You already used 80% of Wi-Fi quota!':'مثلاً: استهلاكك للنت النهاردة عالي جداً — خفف التحميل شوية!'}" style="margin-bottom:8px;">
          <button class="btn blue" style="width:100%;" onclick="sendRemoteAlert('${esc(d.device_id)}')">${lang==='en'?'Queue Notification to Phone':'إرسال التحذير للموبايل'}</button>
        </div>
      </div>
    </div>

    <!-- COMPLETE PER-APP / PER-SITE CONSUMPTION TABLE -->
    <div class="card">
      ${pcProbeBannerHtml}
      <div class="card-hdr">
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;">
          <span class="card-title">${d.is_pc ? '💻 ' + (lang==='en'?'Laptop Deep Traffic Breakdown (Apps, Websites & Categories)':'تحليل استهلاك اللاب بالتفصيل (كل برنامج، لعبة، وموقع)') : '📲 ' + (lang==='en'?'Full Per-App Network Consumption':'تفاصيل استهلاك كل التطبيقات على هذا الجهاز')}</span>
          ${d.is_pc ? `
            <div class="chip-row">
              <button class="chip ${pcDeepTab==='apps'?'active':''}" onclick="pcDeepTab='apps';renderDeviceInspector()">💻 ${lang==='en'?'Apps & Games':'البرامج والألعاب'} (${apps.length})</button>
              <button class="chip ${pcDeepTab==='sites'?'active':''}" onclick="pcDeepTab='sites';renderDeviceInspector()">🌐 ${lang==='en'?'Websites':'المواقع والدومينات'} (${pcSites.length})</button>
              <button class="chip ${pcDeepTab==='cats'?'active':''}" onclick="pcDeepTab='cats';renderDeviceInspector()">📊 ${lang==='en'?'Categories':'التصنيفات'}</button>
              <button class="chip ${pcDeepTab==='adapters'?'active':''}" onclick="pcDeepTab='adapters';renderDeviceInspector()">🔌 ${lang==='en'?'Adapters':'الكروت'}</button>
            </div>` : ''}
          <div class="chip-row">
            <button class="chip ${devAppPeriod==='1h'?'active':''}" onclick="devAppPeriod='1h';renderDeviceInspector()">${lang==='en'?'1h':'آخر ساعة'}</button>
            <button class="chip ${devAppPeriod==='2h'?'active':''}" onclick="devAppPeriod='2h';renderDeviceInspector()">${lang==='en'?'2h':'ساعتين'}</button>
            <button class="chip ${devAppPeriod==='6h'?'active':''}" onclick="devAppPeriod='6h';renderDeviceInspector()">${lang==='en'?'6h':'6 ساعات'}</button>
            <button class="chip ${devAppPeriod==='12h'?'active':''}" onclick="devAppPeriod='12h';renderDeviceInspector()">${lang==='en'?'12h':'12 ساعة'}</button>
            <button class="chip ${devAppPeriod==='today'?'active':''}" onclick="devAppPeriod='today';renderDeviceInspector()">${lang==='en'?'Today':'اليوم'}</button>
            <button class="chip ${devAppPeriod==='yesterday'?'active':''}" onclick="devAppPeriod='yesterday';renderDeviceInspector()">${lang==='en'?'Yesterday':'أمس'}</button>
            <button class="chip ${devAppPeriod==='7d'?'active':''}" onclick="devAppPeriod='7d';renderDeviceInspector()">${lang==='en'?'7 Days':'7 أيام'}</button>
            <button class="chip ${devAppPeriod==='month'?'active':''}" onclick="devAppPeriod='month';renderDeviceInspector()">${lang==='en'?'Month':'الشهر'}</button>
            <button class="chip ${devAppPeriod==='custom'?'active':''}" onclick="devAppPeriod='custom';renderDeviceInspector()">📅 ${lang==='en'?'Custom':'مخصص'}</button>
          </div>
        </div>
        <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
          <span class="badge blue num">${d.is_pc ? `${lang==='en'?'Total':'الإجمالي'}: ${fmtBytes(apps.reduce((s,a)=>s+(a.total||0),0))}` : `Wi-Fi: ${fmtBytes(periodWifiSum)} • ${lang==='en'?'Mob':'داتا'}: ${fmtBytes(periodMobSum)}`}</span>
          <input type="text" value="${esc(devAppSearch)}" placeholder="${d.is_pc ? (lang==='en'?'Search app or site...':'ابحث عن برنامج أو موقع...') : (lang==='en'?'Search app...':'ابحث عن تطبيق...')}" style="width:175px;" oninput="devAppSearch=this.value;renderDeviceInspector()">
          ${(!d.is_pc || pcDeepTab === 'apps') ? `
          <select style="width:135px;" onchange="devAppSort=this.value;renderDeviceInspector()">
            <option value="total" ${devAppSort==='total'?'selected':''}>${lang==='en'?'Sort: Total':'ترتيب: الإجمالي'}</option>
            ${!d.is_pc ? `<option value="wifi" ${devAppSort==='wifi'?'selected':''}>Wi-Fi</option>
            <option value="mobile" ${devAppSort==='mobile'?'selected':''}>${lang==='en'?'Mobile':'داتا'}</option>
            <option value="bg" ${devAppSort==='bg'?'selected':''}>${lang==='en'?'Background':'الخلفية'}</option>` : `<option value="rx" ${devAppSort==='rx'?'selected':''}>${lang==='en'?'Download ↓':'التحميل ↓'}</option>`}
            <option value="tx" ${devAppSort==='tx'?'selected':''}>${lang==='en'?'Upload ↑':'الرفع ↑'}</option>
          </select>` : ''}
        </div>
      </div>
      ${(d.is_pc ? pcWindowNote : windowNote) ? `<div style="font-size:11.5px;color:#7DD3FC;margin-bottom:10px;padding:6px 10px;border-radius:8px;background:rgba(56,189,248,0.08);border:1px solid rgba(56,189,248,0.2);">⏱ ${esc(d.is_pc ? pcWindowNote : windowNote)}</div>` : ''}
      ${devAppPeriod === 'custom' ? `
        <div style="display:flex;align-items:center;gap:10px;flex-wrap:wrap;background:var(--card2);padding:10px 12px;border-radius:11px;margin-bottom:12px;">
          <span style="font-size:12px;font-weight:700;color:var(--muted);">${lang==='en'?'From:':'من تاريخ:'}</span>
          <input type="date" value="${esc(devAppFrom)}" min="${esc(availDates[0]||'')}" max="${esc(availDates[availDates.length-1]||'')}" style="width:160px;background:#0B0F17;color:var(--text);border:1px solid var(--border);border-radius:8px;padding:5px 8px;" onchange="devAppFrom=this.value;renderDeviceInspector()">
          <span style="font-size:12px;font-weight:700;color:var(--muted);">${lang==='en'?'To:':'إلى تاريخ:'}</span>
          <input type="date" value="${esc(devAppTo)}" min="${esc(availDates[0]||'')}" max="${esc(availDates[availDates.length-1]||'')}" style="width:160px;background:#0B0F17;color:var(--text);border:1px solid var(--border);border-radius:8px;padding:5px 8px;" onchange="devAppTo=this.value;renderDeviceInspector()">
          <span style="font-size:11px;color:var(--muted);">${lang==='en'?`Available: last ${availDates.length} days`:`المتاح: آخر ${availDates.length} يوم`}</span>
        </div>` : ''}
      ${d.is_pc && pcDeepTab === 'cats' ? pcCatsHtml : `
      <div style="overflow-x:auto;">
        ${d.is_pc && pcDeepTab === 'sites' ? `
        <table class="app-table">
          <thead>
            <tr>
              <th>${lang==='en'?'Website / Domain':'الموقع / الدومين'}</th>
              <th>${lang==='en'?'Category':'التصنيف'}</th>
              <th>${lang==='en'?'Main App':'البرنامج'}</th>
              <th>${lang==='en'?'Download ↓':'تحميل ↓'}</th>
              <th>${lang==='en'?'Upload ↑':'رفع ↑'}</th>
              <th>${lang==='en'?'Total':'الإجمالي'}</th>
            </tr>
          </thead>
          <tbody>${pcSitesRowsHtml}</tbody>
        </table>` : (d.is_pc && pcDeepTab === 'adapters' ? `
        <table class="app-table">
          <thead>
            <tr>
              <th>${lang==='en'?'Network Adapter':'كارت الشبكة'}</th>
              <th>${lang==='en'?'Download ↓':'تحميل ↓'}</th>
              <th>${lang==='en'?'Upload ↑':'رفع ↑'}</th>
              <th>${lang==='en'?'Total':'الإجمالي'}</th>
            </tr>
          </thead>
          <tbody>${pcAdaptersRowsHtml}</tbody>
        </table>` : `
        <table class="app-table">
          <thead>
            <tr>
              <th>${d.is_pc ? (lang==='en'?'Program / Game (+ Top Sites)':'البرنامج / اللعبة (+ أهم المواقع)') : (lang==='en'?'App':'التطبيق')}</th>
              <th>${d.is_pc ? (lang==='en'?'Total Net':'إجمالي النت') : 'Wi-Fi'}</th>
              <th>${d.is_pc ? (lang==='en'?'Share %':'النسبة') : (lang==='en'?'Mobile':'داتا')}</th>
              <th>${d.is_pc ? (lang==='en'?'Download ↓':'تحميل ↓') : (lang==='en'?'Background':'خلفي')}</th>
              <th>${d.is_pc ? (lang==='en'?'Upload ↑':'رفع ↑') : (lang==='en'?'Down / Up':'تحميل / رفع')}</th>
              <th>${lang==='en'?'Total':'الإجمالي'}</th>
            </tr>
          </thead>
          <tbody>${appsRowsHtml}</tbody>
        </table>`)}
      </div>`}
    </div>`;
}

async function startPcProbe() {
  if (pcProbeBusy) return;
  pcProbeBusy = true;
  renderDeviceInspector();
  try {
    const r = await bgHub.pcProbeStart();
    if (r && r.ok) {
      toast(lang === 'en' ? 'Exact byte-level PC monitor started ✓' : 'تم تفعيل الرصد الدقيق لكل برنامج وموقع بالبايت ✓');
    } else {
      toast((r && r.error) || (lang === 'en' ? 'Admin permission required' : 'محتاج موافقة صلاحية الأدمن لتشغيل الرصد الدقيق'));
    }
  } finally {
    pcProbeBusy = false;
    renderDeviceInspector();
  }
}

async function stopPcProbe() {
  await bgHub.pcProbeStop();
  toast(lang === 'en' ? 'Exact PC probe stopped' : 'تم إيقاف المراقب الدقيق');
}

async function togglePcProbeAutoStart(enable) {
  const r = await bgHub.pcProbeAutoStart(enable);
  if (r && r.ok) {
    toast(enable
      ? (lang === 'en' ? 'Auto-start enabled on Windows login ✓' : 'تم تفعيل التشغيل التلقائي مع ويندوز ✓')
      : (lang === 'en' ? 'Auto-start disabled' : 'تم إلغاء التشغيل التلقائي مع ويندوز'));
  } else {
    toast((r && r.error) || (lang === 'en' ? 'Canceled' : 'تم الإلغاء'));
  }
}

async function saveDeviceIdentity(deviceId) {
  const alias = (document.getElementById('dEditAlias').value || '').trim();
  const owner = (document.getElementById('dEditOwner').value || '').trim();
  await bgHub.updateDevicePolicy(deviceId, { alias, owner });
  toast(lang === 'en' ? 'Phone name & owner updated ✓' : 'تم حفظ اسم الموبايل والمالك ✓');
}

async function saveDevicePolicy(deviceId) {
  const patch = {
    alias: (document.getElementById('dEditAlias').value || '').trim(),
    owner: (document.getElementById('dEditOwner').value || '').trim(),
    daily_wifi_enabled: document.getElementById('pDWifiEn').checked,
    daily_wifi_mb: parseInt(document.getElementById('pDWifiMb').value || '5120', 10),
    monthly_wifi_enabled: document.getElementById('pMWifiEn').checked,
    monthly_wifi_gb: parseInt(document.getElementById('pMWifiGb').value || '250', 10),
    daily_mob_enabled: document.getElementById('pDMobEn').checked,
    daily_mob_mb: parseInt(document.getElementById('pDMobMb').value || '1024', 10),
    monthly_mob_enabled: document.getElementById('pMMobEn').checked,
    monthly_mob_gb: parseInt(document.getElementById('pMMobGb').value || '20', 10),
    quota_warn_pct: parseInt(document.getElementById('pWarnPct').value || '80', 10),
    billing_day: parseInt(document.getElementById('pBillDay').value || '1', 10),
    alert_data_quota: document.getElementById('pAlertsEn').checked
  };
  await bgHub.updateDevicePolicy(deviceId, patch);
  toast(lang === 'en' ? 'Limits saved! Will apply on phone next sync ✓' : 'تم حفظ الحدود وهتتطبق على الموبايل في المزامنة الجاية ✓');
}

async function sendRemoteAlert(deviceId) {
  const msg = (document.getElementById('remoteAlertMsg').value || '').trim();
  if (!msg) return;
  const r = await bgHub.sendRemoteAlert(deviceId, lang === 'en' ? 'BatteryGuard Desktop Warning' : 'تحذير من BatteryGuard Desktop', msg);
  document.getElementById('remoteAlertMsg').value = '';
  const via = r && r.sentUsb ? ' (Wi-Fi + USB)' : ' (Wi-Fi LAN)';
  toast(lang === 'en' ? (`Instant alert pushed to phone${via} ✓`) : (`تم إرسال الإشعار الفوري للموبايل الآن${via} ✓`));
}

async function deleteDevice(deviceId) {
  if (!confirm(lang === 'en' ? 'Remove this phone from Desktop Hub?' : 'هل تريد حذف هذا الموبايل من الديسكتوب؟')) return;
  await bgHub.removeDevice(deviceId);
  selectedDeviceId = null;
  switchView('overview');
  toast(lang === 'en' ? 'Phone removed' : 'تم حذف الموبايل');
}

/* ===== VIEW 3: CONNECT (WIFI + USB) ===== */
function renderLanIps() {
  const ips = (state && state.lan_ips) || [];
  const port = state?.hub?.port || 47830;
  const el = document.getElementById('lanIpList');
  if (!ips.length) {
    el.innerHTML = `<span style="color:var(--muted);">127.0.0.1:${port}</span>`;
    return;
  }
  el.innerHTML = ips.map(x => `
    <div style="display:flex;align-items:center;justify-content:space-between;background:#0B0F17;padding:7px 10px;border-radius:8px;border:1px solid var(--border);">
      <span class="num" style="color:#7DD3FC;">${esc(x.ip)}:${port}</span>
      <span style="font-size:11px;color:var(--muted);">${esc(x.name)}</span>
    </div>`).join('');
}

function copyPin() {
  const pin = state?.hub?.pin || '';
  navigator.clipboard.writeText(pin);
  toast(lang === 'en' ? 'PIN copied!' : 'تم نسخ كود الربط ✓');
}

async function regenPin() {
  await bgHub.regeneratePin();
  toast(lang === 'en' ? 'New PIN generated' : 'تم توليد كود ربط جديد ✓');
}

async function toggleAutoLink() {
  const val = document.getElementById('hubAutoLink').checked;
  await bgHub.updateHub({ auto_link: val });
  toast(val
    ? (lang === 'en' ? 'Zero-Touch Home Auto-Link ENABLED ⚡' : 'تم تفعيل الربط التلقائي لموبايلات البيت ⚡')
    : (lang === 'en' ? 'Auto-Link DISABLED (PIN required)' : 'تم قفل الربط التلقائي (مطلوب كود PIN لأي جهاز جديد)'));
}

async function refreshFirewallStatus() {
  const el = document.getElementById('fwStatusTxt');
  if (!el) return;
  const r = await bgHub.checkFirewall();
  if (r.ok) {
    el.innerHTML = `<span style="color:#34D399;font-weight:800;">${lang==='en'?'Ports 47830/47831 Open ✓':'البورتات 47830 / 47831 مفتوحة ✓'}</span>`;
  } else {
    el.innerHTML = `<span style="color:#FBBF24;font-weight:700;">${lang==='en'?'Rule not added yet — click Allow':'غير مضافة بعد — اضغط فتح البورت'}</span>`;
  }
}

async function doSetupFirewall() {
  toast(lang === 'en' ? 'Adding Windows Firewall rules...' : 'جاري فتح بورتات 47830 / 47831 في الجدار الناري...');
  const r = await bgHub.setupFirewall();
  if (r.ok) {
    toast(lang === 'en' ? 'Windows Firewall rules added ✓' : 'تم فتح الجدار الناري بنجاح ✓');
  } else {
    toast('Firewall Error: ' + (r.error || 'Cancelled'));
  }
  refreshFirewallStatus();
}

function renderOtaCardMeta() {
  const badge = document.getElementById('otaMetaBadge');
  const shaEl = document.getElementById('otaShaTxt');
  if (!badge) return;
  const meta = state && state.ota_apk;
  if (!meta || !meta.available) {
    badge.textContent = lang === 'en' ? 'No APK found' : 'لا يوجد ملف APK';
    badge.className = 'badge amber';
    if (shaEl) shaEl.textContent = '';
    return;
  }
  badge.textContent = `v${meta.versionName} (code ${meta.versionCode}) • ${fmtBytes(meta.size)}`;
  badge.className = 'badge green';
  if (shaEl) shaEl.textContent = `SHA-256: ${(meta.sha256 || '').slice(0, 14)}…`;
}

async function doPushOta(deviceId) {
  const r = await bgHub.otaPush(deviceId);
  if (r.ok) {
    toast(lang === 'en'
      ? `OTA Update v${r.versionName} pushed to ${r.count} phone(s) ✓`
      : `تم إرسال تحديث v${r.versionName} لاسلكياً إلى ${r.count} موبايل ✓`);
  } else {
    toast('OTA Error: ' + (r.error || ''));
  }
}

async function doPickCustomApk() {
  const r = await bgHub.otaPickApk();
  if (r.ok) {
    toast(lang === 'en' ? 'Custom APK loaded for LAN OTA ✓' : 'تم تحميل ملف الـ APK الجديد وجاهز للإرسال للموبايلات ✓');
  }
}

async function doSyncAllDevices() {
  const btn = document.getElementById('btnSyncAll');
  if (btn) btn.disabled = true;
  const r = await bgHub.syncAllDevices();
  setTimeout(() => { if (btn) btn.disabled = false; }, 1500);
  toast(lang === 'en'
    ? `Wake-sync sent to ${r.count || 0} phone(s) + PC ✓`
    : `تم إرسال أمر التحديث الفوري إلى ${r.count || 0} موبايل + اللاب ✓`);
}

async function refreshUsbDevices() {
  const el = document.getElementById('usbDevicesList');
  el.innerHTML = `<div style="color:#7DD3FC;padding:12px;">${lang==='en'?'Scanning USB ADB devices...':'جاري فحص الموبايلات المتوصلة بكابل USB...'}</div>`;
  const r = await bgHub.listUsbDevices();
  if (!r.ok) {
    el.innerHTML = `<div style="color:#FCA5A5;padding:12px;">ADB Error: ${esc(r.error)}</div>`;
    return;
  }
  if (!r.devices.length) {
    el.innerHTML = `<div class="empty-state" style="padding:22px;">
      <div style="font-size:28px;margin-bottom:6px;">🔌</div>
      <div>${lang==='en'?'No USB Android phones detected. Plug in a cable with USB Debugging enabled and click Scan.':'مفيش موبايلات متوصلة بـ USB حالياً — وصّل الكابل وتأكد من تفعيل USB Debugging واضغط تحديث.'}</div>
    </div>`;
    return;
  }
  el.innerHTML = r.devices.map(d => `
    <div style="background:var(--card2);border:1px solid var(--border);border-radius:12px;padding:12px;margin-bottom:10px;">
      <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:8px;">
        <div>
          <strong style="font-size:14px;">📱 ${esc(d.model)}</strong>
          <div class="num" style="font-size:11px;color:var(--muted);">${esc(d.serial)}</div>
        </div>
        <span class="badge ${d.state==='device'?'green':'amber'}">${esc(d.state)}</span>
      </div>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:8px;">
        <button class="btn primary sm" ${d.state!=='device'?'disabled':''} onclick="doUsbSync('${esc(d.serial)}')">${lang==='en'?'⚡ Pull Data Now (USB)':'⚡ سحب البيانات الآن عبر USB'}</button>
        <button class="btn blue sm" ${(!r.apk_ready || d.state!=='device')?'disabled':''} onclick="doUsbInstall('${esc(d.serial)}')">${lang==='en'?`📲 Install v${currentApkVer()} APK`:`📲 تثبيت BatteryGuard v${currentApkVer()}`}</button>
      </div>
    </div>`).join('');
}

async function doUsbSync(serial) {
  toast(lang === 'en' ? 'Pulling data via USB...' : 'جاري سحب البيانات من الموبايل عبر USB...');
  const r = await bgHub.syncUsbDevice(serial);
  if (r.ok) {
    toast(lang === 'en' ? 'USB Sync triggered! Updating dashboard...' : 'تم إرسال أمر المزامنة بنجاح — البيانات بتتحدث الآن ✓');
  } else {
    toast('USB Sync Error: ' + (r.error || ''));
  }
}

async function doUsbInstall(serial) {
  const v = currentApkVer();
  toast(lang === 'en' ? `Installing BatteryGuard v${v} APK...` : `جاري تثبيت BatteryGuard v${v} ومنح الصلاحيات...`);
  const r = await bgHub.installApkToDevice(serial);
  if (r.ok) {
    toast(lang === 'en' ? `Installed & launched BatteryGuard v${v} ✓` : `تم تثبيت وتشغيل BatteryGuard v${v} بنجاح ✓`);
  } else {
    toast('Install Error: ' + (r.error || ''));
  }
}

/* ===== VIEW 4: ALERTS & EXPORT ===== */
function renderAlerts() {
  const list = (state && state.alerts) || [];
  const el = document.getElementById('alertsList');
  if (!list.length) {
    el.innerHTML = `<div class="empty-state">${lang==='en'?'No quota alerts recorded yet.':'مفيش أي تحذيرات مسجلة حتى الآن — كله تمام!'}</div>`;
    return;
  }
  el.innerHTML = list.map(a => {
    const cls = a.severity === 'MAX' ? 'red' : (a.severity === 'WARN' ? 'amber' : 'blue');
    return `<div class="lb-row" style="cursor:default;">
      <span class="badge ${cls}">${esc(a.severity)}</span>
      <div style="flex:1;">
        <div style="font-weight:700;">${esc(a.message)}</div>
        <div style="font-size:11px;color:var(--muted);">${new Date(a.ts).toLocaleString()}</div>
      </div>
    </div>`;
  }).join('');
}

async function clearAlerts() {
  await bgHub.clearAlerts();
  toast(lang === 'en' ? 'Alert history cleared' : 'تم مسح سجل التنبيهات');
}

async function doExport(fmt) {
  const r = await bgHub.exportReport(fmt);
  if (r.ok) toast((lang === 'en' ? 'Saved: ' : 'تم الحفظ في: ') + r.filePath);
}

/* ===== BOOTSTRAP ===== */
window.addEventListener('DOMContentLoaded', async () => {
  state = await bgHub.getState();
  lang = state?.hub?.lang || 'ar';
  if (state?.hub?.theme) document.documentElement.setAttribute('data-theme', state.hub.theme);
  applyI18n();
  renderAll();
  bgHub.onStateUpdated(newState => {
    state = newState;
    renderAll();
  });
});
