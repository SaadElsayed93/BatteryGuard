const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const os = require('os');

function randomPin() {
  return String(Math.floor(100000 + Math.random() * 900000));
}

function randomToken() {
  return crypto.randomBytes(20).toString('hex');
}

function defaultPolicy(overrides = {}) {
  return {
    alias: overrides.alias || '',
    owner: overrides.owner || '',
    daily_wifi_enabled: false,
    daily_wifi_mb: 5120,
    monthly_wifi_enabled: true,
    monthly_wifi_gb: 250,
    daily_mob_enabled: true,
    daily_mob_mb: 1024,
    monthly_mob_enabled: false,
    monthly_mob_gb: 20,
    quota_warn_pct: 80,
    billing_day: 1,
    alert_data_quota: true,
    ...overrides
  };
}

function todayDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function defaultPackages() {
  const today = todayDateStr();
  return {
    direct: {
      enabled: true,
      start_date: today,
      duration_days: 30,
      quota_gb: 250,
      initial_used_gb: 0,
      warn_pct: 80,
      include_vpn: false
    },
    config: {
      enabled: true,
      start_date: today,
      duration_days: 30,
      quota_gb: 200,
      initial_used_gb: 0,
      warn_pct: 80
    }
  };
}

const ANDROID_VPN_TUN_FACTOR = 2.05;

function normalizeAndroidVpnBucket(bucket) {
  if (!bucket || typeof bucket !== 'object') return;
  if (bucket._vpn_deduped) return;
  const rawWifi = Number(bucket.vpn_wifi) || 0;
  const rawMob = Number(bucket.vpn_mob) || 0;
  const rawTot = Number(bucket.vpn_total) || (rawWifi + rawMob);

  bucket.vpn_wifi_raw = rawWifi;
  bucket.vpn_mob_raw = rawMob;
  bucket.vpn_total_raw = rawTot;

  const maxWifi = Number(bucket.wifi_total) || 0;
  const maxMob = Number(bucket.mob_total) || 0;
  const maxGrand = Number(bucket.grand_total) || (maxWifi + maxMob);

  const realWifi = Math.min(maxWifi > 0 ? maxWifi : rawWifi, Math.round(rawWifi / ANDROID_VPN_TUN_FACTOR));
  const realMob = Math.min(maxMob > 0 ? maxMob : rawMob, Math.round(rawMob / ANDROID_VPN_TUN_FACTOR));
  const realTot = (rawWifi > 0 || rawMob > 0)
    ? (realWifi + realMob)
    : Math.min(maxGrand > 0 ? maxGrand : rawTot, Math.round(rawTot / ANDROID_VPN_TUN_FACTOR));

  bucket.vpn_wifi = realWifi;
  bucket.vpn_mob = realMob;
  bucket.vpn_total = realTot;
  bucket._vpn_deduped = true;
}

class HubStore {
  constructor(dataDir) {
    this.dataDir = dataDir;
    fs.mkdirSync(this.dataDir, { recursive: true });
    this.filePath = path.join(this.dataDir, 'hub_data.json');
    this.data = this._load();
  }

  _defaultState() {
    return {
      hub: {
        hub_id: 'hub-' + crypto.randomBytes(6).toString('hex'),
        hub_name: `BatteryGuard Hub (${os.hostname()})`,
        port: 47830,
        pin: randomPin(),
        usb_token: randomToken(),
        auto_link: true,
        lang: 'ar',
        theme: 'emerald',
        ui_layout: 'command',
        ui_palette: 'nordic',
        ui_mode: 'dark'
      },
      household: {
        enabled: true,
        monthly_wifi_gb: 250,
        daily_wifi_enabled: false,
        daily_wifi_gb: 15,
        warn_pct: 80,
        billing_day: 1
      },
      packages: defaultPackages(),
      devices: {},
      alerts: []
    };
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        const def = this._defaultState();
        const rawPkgs = raw.packages || {};
        const state = {
          hub: { ...def.hub, ...(raw.hub || {}) },
          household: { ...def.household, ...(raw.household || {}) },
          packages: {
            direct: { ...def.packages.direct, ...(rawPkgs.direct || {}) },
            config: { ...def.packages.config, ...(rawPkgs.config || {}) }
          },
          devices: raw.devices || {},
          alerts: Array.isArray(raw.alerts) ? raw.alerts : []
        };
        // Backfill & deduplicate daily_ledger for existing devices seamlessly
        let needsSave = false;
        for (const dev of Object.values(state.devices)) {
          if (!dev.is_pc && dev.network) {
            const wasRawToday = dev.network.today && !dev.network.today._vpn_deduped;
            const wasRawMonth = dev.network.month && !dev.network.month._vpn_deduped;
            if (dev.network.today) normalizeAndroidVpnBucket(dev.network.today);
            if (dev.network.month) normalizeAndroidVpnBucket(dev.network.month);
            if (wasRawToday || wasRawMonth) {
              // Reset today's inflated 2x vpn entry in daily_ledger so it gets replaced by true deduplicated value
              const tKey = todayDateStr();
              if (dev.daily_ledger && dev.daily_ledger[tKey]) {
                dev.daily_ledger[tKey].vpn = (dev.network.today && dev.network.today.vpn_total) || 0;
              }
              needsSave = true;
            }
          }
          this._syncDeviceDailyLedger(dev);
        }
        if (needsSave) this._save(state);
        return state;
      }
    } catch (e) {
      console.error('Failed loading hub_data.json, resetting defaults:', e.message);
    }
    const fresh = this._defaultState();
    this._save(fresh);
    return fresh;
  }

  _syncDeviceDailyLedger(dev) {
    if (!dev) return;
    if (!dev.daily_ledger) dev.daily_ledger = {};
    const tKey = todayDateStr();
    const net = dev.network || {};

    // Seed from PC's pc_daily if laptop
    if (dev.is_pc && dev.pc_daily) {
      for (const [dk, row] of Object.entries(dev.pc_daily)) {
        const prev = dev.daily_ledger[dk] || { wifi: 0, mobile: 0, vpn: 0, direct: 0 };
        const vpn = Math.max(prev.vpn || 0, row.vpn || 0);
        const dir = Math.max(prev.direct || 0, row.direct || 0);
        dev.daily_ledger[dk] = {
          wifi: Math.max(prev.wifi || 0, vpn + dir),
          mobile: 0,
          vpn,
          direct: dir
        };
      }
    }

    // Seed past 7 days Wi-Fi / Mobile from phone daily_7d
    if (Array.isArray(net.daily_7d)) {
      for (const d7 of net.daily_7d) {
        if (!d7 || !d7.date) continue;
        const prev = dev.daily_ledger[d7.date] || { wifi: 0, mobile: 0, vpn: 0, direct: 0 };
        dev.daily_ledger[d7.date] = {
          wifi: Math.max(prev.wifi || 0, d7.wifi || 0),
          mobile: Math.max(prev.mobile || 0, d7.mobile || 0),
          vpn: Math.max(prev.vpn || 0, d7.vpn || 0),
          direct: Math.max(prev.direct || 0, d7.direct || 0)
        };
      }
    }

    // Update today's exact tracked VPN / Direct / Wi-Fi / Mobile
    if (net.today) {
      const td = net.today;
      const prev = dev.daily_ledger[tKey] || { wifi: 0, mobile: 0, vpn: 0, direct: 0 };
      dev.daily_ledger[tKey] = {
        wifi: Math.max(prev.wifi || 0, td.wifi_total || 0),
        mobile: Math.max(prev.mobile || 0, td.mob_total || 0),
        vpn: Math.max(prev.vpn || 0, td.vpn_total || 0),
        direct: Math.max(prev.direct || 0, td.direct_total || 0)
      };
    }

    // Record compact 5-minute rolling snapshots of apps_today for 1h / 2h / 6h / 12h filtering
    // ONLY if this is the local PC OR a phone that actually synced recently today (never stamp stale days!)
    const now = Date.now();
    const lastSeenDate = dev.last_seen ? new Date(dev.last_seen) : null;
    const lastSeenKey = lastSeenDate
      ? `${lastSeenDate.getFullYear()}-${String(lastSeenDate.getMonth() + 1).padStart(2, '0')}-${String(lastSeenDate.getDate()).padStart(2, '0')}`
      : '';
    const isFreshToday = dev.is_pc || (lastSeenKey === tKey && (now - (dev.last_seen || 0)) < 20 * 60 * 1000);

    if (isFreshToday && Array.isArray(net.apps_today) && net.apps_today.length > 0) {
      if (!Array.isArray(dev.recent_snapshots)) dev.recent_snapshots = [];
      const lastSnap = dev.recent_snapshots[dev.recent_snapshots.length - 1];
      const sameDay = lastSnap && lastSnap.day === tKey;
      if (!lastSnap || !sameDay || (now - lastSnap.ts) >= 5 * 60 * 1000) {
        const appsMap = {};
        for (const a of net.apps_today.slice(0, 80)) {
          const k = a.pkg || a.name;
          if (!k) continue;
          appsMap[k] = {
            n: a.name || k,
            w: a.wifi || 0,
            m: a.mobile || 0,
            b: a.bg || 0,
            r: a.rx || 0,
            x: a.tx || 0,
            t: a.total || ((a.wifi || 0) + (a.mobile || 0))
          };
        }
        dev.recent_snapshots.push({ ts: now, day: tKey, apps: appsMap });
        const cutoff = now - 26 * 3600 * 1000;
        dev.recent_snapshots = dev.recent_snapshots.filter(s => s && s.ts >= cutoff);
        if (dev.recent_snapshots.length > 320) {
          dev.recent_snapshots = dev.recent_snapshots.slice(-320);
        }
      }
    }

    // Prune older than 90 days
    const keys = Object.keys(dev.daily_ledger).sort();
    if (keys.length > 90) {
      for (const oldK of keys.slice(0, keys.length - 90)) delete dev.daily_ledger[oldK];
    }
  }

  updatePackages(patch) {
    if (!this.data.packages) this.data.packages = defaultPackages();
    for (const kind of ['direct', 'config']) {
      if (patch && patch[kind]) {
        const src = patch[kind];
        const dst = this.data.packages[kind];
        if (typeof src.enabled === 'boolean') dst.enabled = src.enabled;
        if (src.start_date && /^\d{4}-\d{2}-\d{2}$/.test(src.start_date)) dst.start_date = src.start_date;
        if (src.duration_days != null) dst.duration_days = Math.max(1, Math.min(365, Number(src.duration_days) || 30));
        if (src.quota_gb != null) dst.quota_gb = Math.max(1, Math.min(50000, Number(src.quota_gb) || 100));
        if (src.initial_used_gb != null) dst.initial_used_gb = Math.max(-50000, Math.min(50000, Number(src.initial_used_gb) || 0));
        if (src.calibrated_at !== undefined) dst.calibrated_at = Number(src.calibrated_at) || 0;
        if (src.warn_pct != null) dst.warn_pct = Math.max(50, Math.min(99, Number(src.warn_pct) || 80));
        if (kind === 'direct' && typeof src.include_vpn === 'boolean') dst.include_vpn = src.include_vpn;
      }
    }
    this._save();
    return this.data.packages;
  }

  _save(obj = this.data) {
    try {
      const tmp = this.filePath + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify(obj, null, 2), 'utf8');
      fs.renameSync(tmp, this.filePath);
    } catch (e) {
      console.error('Failed saving hub_data.json:', e.message);
    }
  }

  getState() {
    return this.data;
  }

  regeneratePin() {
    this.data.hub.pin = randomPin();
    this._save();
    return this.data.hub.pin;
  }

  updateHubSettings(patch) {
    if (patch.hub_name && String(patch.hub_name).trim()) {
      this.data.hub.hub_name = String(patch.hub_name).trim();
    }
    if (typeof patch.auto_link === 'boolean') this.data.hub.auto_link = patch.auto_link;
    if (patch.custom_apk_path !== undefined) this.data.hub.custom_apk_path = patch.custom_apk_path || '';
    if (patch.custom_apk_ver !== undefined) this.data.hub.custom_apk_ver = patch.custom_apk_ver || '';
    if (patch.custom_apk_code !== undefined) this.data.hub.custom_apk_code = Number(patch.custom_apk_code) || 0;
    if (patch.lang === 'ar' || patch.lang === 'en') this.data.hub.lang = patch.lang;
    if (['emerald', 'sky', 'violet'].includes(patch.theme)) this.data.hub.theme = patch.theme;
    if (['bento', 'command', 'executive', 'classic'].includes(patch.ui_layout)) this.data.hub.ui_layout = patch.ui_layout;
    if (['nordic', 'royal', 'gold', 'emerald'].includes(patch.ui_palette)) this.data.hub.ui_palette = patch.ui_palette;
    if (['dark', 'light'].includes(patch.ui_mode)) this.data.hub.ui_mode = patch.ui_mode;
    if (typeof patch.mywe_auto_sync === 'boolean') this.data.hub.mywe_auto_sync = patch.mywe_auto_sync;
    if (typeof patch.mywe_has_creds === 'boolean') this.data.hub.mywe_has_creds = patch.mywe_has_creds;
    if (patch.mywe_service_num !== undefined) this.data.hub.mywe_service_num = String(patch.mywe_service_num || '');
    if (patch.mywe_pwd_enc !== undefined) this.data.hub.mywe_pwd_enc = String(patch.mywe_pwd_enc || '');
    if (patch.mywe_last_sync !== undefined) this.data.hub.mywe_last_sync = Number(patch.mywe_last_sync) || 0;
    if (patch.mywe_last_status !== undefined) this.data.hub.mywe_last_status = String(patch.mywe_last_status || '');
    if (patch.mywe_last_url !== undefined) this.data.hub.mywe_last_url = String(patch.mywe_last_url || '');
    this._save();
    return this.data.hub;
  }

  updateHousehold(patch) {
    const h = this.data.household;
    if (typeof patch.enabled === 'boolean') h.enabled = patch.enabled;
    if (patch.monthly_wifi_gb != null) h.monthly_wifi_gb = Math.max(1, Math.min(20000, Number(patch.monthly_wifi_gb) || 250));
    if (typeof patch.daily_wifi_enabled === 'boolean') h.daily_wifi_enabled = patch.daily_wifi_enabled;
    if (patch.daily_wifi_gb != null) h.daily_wifi_gb = Math.max(1, Math.min(2000, Number(patch.daily_wifi_gb) || 15));
    if (patch.warn_pct != null) h.warn_pct = Math.max(50, Math.min(99, Number(patch.warn_pct) || 80));
    if (patch.billing_day != null) h.billing_day = Math.max(1, Math.min(28, Number(patch.billing_day) || 1));
    this._save();
    return h;
  }

  pairDevice(info) {
    const id = String(info.device_id || '').trim();
    if (!id) throw new Error('MISSING_DEVICE_ID');
    const existing = this.data.devices[id];
    const token = existing ? existing.token : randomToken();
    const alias = (info.alias && String(info.alias).trim())
      || (existing && existing.alias)
      || `${info.brand || ''} ${info.model || id}`.trim();
    const owner = info.owner != null && String(info.owner).trim() !== ''
      ? String(info.owner).trim()
      : ((existing && existing.owner) || '');

    this.data.devices[id] = {
      device_id: id,
      token,
      alias,
      owner,
      brand: info.brand || (existing && existing.brand) || '',
      model: info.model || (existing && existing.model) || '',
      android_ver: info.android_ver || (existing && existing.android_ver) || '',
      app_ver: info.app_ver || (existing && existing.app_ver) || '1.3',
      first_seen: (existing && existing.first_seen) || Date.now(),
      last_seen: Date.now(),
      last_transport: 'PAIR',
      battery: (existing && existing.battery) || {},
      network: (existing && existing.network) || {},
      policy: existing ? { ...existing.policy, alias, owner } : defaultPolicy({
        alias,
        owner,
        billing_day: this.data.household.billing_day || 1
      }),
      pending_alert: (existing && existing.pending_alert) || null,
      alert_marks: (existing && existing.alert_marks) || {}
    };
    this._save();
    return this.data.devices[id];
  }

  recordSync(payload, isUsb = false) {
    const id = String(payload.device_id || '').trim();
    if (!id) throw new Error('MISSING_DEVICE_ID');
    let dev = this.data.devices[id];
    if (!dev) {
      // Auto-register USB-synced device seamlessly
      dev = this.pairDevice(payload);
    }

    dev.brand = payload.brand || dev.brand || '';
    dev.model = payload.model || dev.model || '';
    dev.android_ver = payload.android_ver || dev.android_ver || '';
    dev.app_ver = payload.app_ver || dev.app_ver || '1.3';
    if (payload.app_code) dev.app_code = Number(payload.app_code) || 0;
    dev.last_seen = Date.now();
    dev.last_transport = payload.transport || (isUsb ? 'USB' : 'WIFI');
    dev.usage_granted = payload.usage_granted !== false;
    if (payload.battery) dev.battery = payload.battery;
    if (payload.network) {
      if (!dev.is_pc) {
        if (payload.network.today) normalizeAndroidVpnBucket(payload.network.today);
        if (payload.network.month) normalizeAndroidVpnBucket(payload.network.month);
      }
      dev.network = payload.network;
    }

    // Respect desktop-side custom alias/owner if set; otherwise adopt phone's
    if (!dev.alias && payload.alias) dev.alias = payload.alias;
    if (!dev.owner && payload.owner) dev.owner = payload.owner;
    if (!dev.policy) {
      dev.policy = defaultPolicy({ alias: dev.alias, owner: dev.owner, ...(payload.quotas || {}) });
    } else {
      dev.policy.alias = dev.alias;
      dev.policy.owner = dev.owner;
    }

    const remoteAlert = dev.pending_alert || null;
    dev.pending_alert = null;
    const pendingUpdateNotify = !!dev.pending_update_notify;
    dev.pending_update_notify = false;

    this._syncDeviceDailyLedger(dev);

    // Check desktop-level quota alerts for this device + household
    const firedAlerts = this._evaluateAlerts(dev);
    this._save();

    return {
      device: dev,
      policy: dev.policy,
      remote_alert: remoteAlert,
      pending_update_notify: pendingUpdateNotify,
      fired_alerts: firedAlerts
    };
  }

  updateDevicePolicy(deviceId, patch) {
    const dev = this.data.devices[deviceId];
    if (!dev) return null;
    if (patch.alias != null && String(patch.alias).trim()) {
      dev.alias = String(patch.alias).trim();
    }
    if (patch.owner != null) {
      dev.owner = String(patch.owner).trim();
    }
    const p = dev.policy || defaultPolicy();
    p.alias = dev.alias;
    p.owner = dev.owner;
    const boolKeys = ['daily_wifi_enabled', 'monthly_wifi_enabled', 'daily_mob_enabled', 'monthly_mob_enabled', 'alert_data_quota'];
    for (const k of boolKeys) {
      if (typeof patch[k] === 'boolean') p[k] = patch[k];
    }
    if (patch.daily_wifi_mb != null) p.daily_wifi_mb = Math.max(50, Math.min(500000, Number(patch.daily_wifi_mb) || 5120));
    if (patch.monthly_wifi_gb != null) p.monthly_wifi_gb = Math.max(1, Math.min(10000, Number(patch.monthly_wifi_gb) || 250));
    if (patch.daily_mob_mb != null) p.daily_mob_mb = Math.max(50, Math.min(500000, Number(patch.daily_mob_mb) || 1024));
    if (patch.monthly_mob_gb != null) p.monthly_mob_gb = Math.max(1, Math.min(5000, Number(patch.monthly_mob_gb) || 20));
    if (patch.quota_warn_pct != null) p.quota_warn_pct = Math.max(50, Math.min(99, Number(patch.quota_warn_pct) || 80));
    if (patch.billing_day != null) p.billing_day = Math.max(1, Math.min(28, Number(patch.billing_day) || 1));
    dev.policy = p;
    this._save();
    return dev;
  }

  queueRemoteAlert(deviceId, title, message) {
    const dev = this.data.devices[deviceId];
    if (!dev) return null;
    const alertObj = {
      id: 'al-' + Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      title: String(title || 'تنبيه من BatteryGuard Desktop').trim(),
      message: String(message || '').trim(),
      queued_at: Date.now()
    };
    dev.pending_alert = alertObj;
    this._pushAlertLog('MANUAL', dev.alias, dev.owner, `${alertObj.title}: ${alertObj.message}`);
    this._save();
    return { device: dev, alert: alertObj };
  }

  removeDevice(deviceId) {
    if (this.data.devices[deviceId]) {
      delete this.data.devices[deviceId];
      this._save();
      return true;
    }
    return false;
  }

  clearAlerts() {
    this.data.alerts = [];
    this._save();
  }

  _pushAlertLog(severity, deviceName, owner, message) {
    this.data.alerts.unshift({
      id: Date.now() + '-' + Math.random().toString(36).slice(2, 6),
      ts: Date.now(),
      severity,
      deviceName,
      owner,
      message
    });
    if (this.data.alerts.length > 100) this.data.alerts = this.data.alerts.slice(0, 100);
  }

  _evaluateAlerts(dev) {
    const fired = [];
    const net = dev.network || {};
    const today = net.today || {};
    const month = net.month || {};
    const p = dev.policy || {};
    const warnPct = p.quota_warn_pct || 80;
    const dayKey = new Date().toISOString().slice(0, 10);
    const monthKey = new Date().toISOString().slice(0, 7);
    if (!dev.alert_marks) dev.alert_marks = {};

    const checkOne = (key, periodKey, used, limBytes, labelAr) => {
      if (!limBytes || limBytes <= 0) return;
      const pct = (used * 100) / limBytes;
      const lvl = pct >= 100 ? 'MAX' : (pct >= warnPct ? 'WARN' : null);
      if (!lvl) return;
      const markKey = `${key}_${lvl}`;
      if (dev.alert_marks[markKey] === periodKey) return;
      dev.alert_marks[markKey] = periodKey;
      const gbStr = (used / 1073741824) >= 1 ? `${(used / 1073741824).toFixed(2)} GB` : `${(used / 1048576).toFixed(0)} MB`;
      const msg = `${dev.alias}${dev.owner ? ` (${dev.owner})` : ''} وصل ${Math.round(pct)}% من ${labelAr} (${gbStr})`;
      this._pushAlertLog(lvl, dev.alias, dev.owner, msg);
      fired.push({ title: lvl === 'MAX' ? 'تجاوز حد الإنترنت!' : 'تحذير استهلاك الإنترنت', body: msg });
    };

    if (p.daily_wifi_enabled) checkOne('dwifi', dayKey, today.wifi_total || 0, (p.daily_wifi_mb || 5120) * 1048576, 'حد الواي فاي اليومي');
    if (p.monthly_wifi_enabled) checkOne('mwifi', monthKey, month.wifi_total || 0, (p.monthly_wifi_gb || 250) * 1073741824, 'حد الواي فاي الشهري');
    if (p.daily_mob_enabled) checkOne('dmob', dayKey, today.mob_total || 0, (p.daily_mob_mb || 1024) * 1048576, 'حد الداتا اليومي');
    if (p.monthly_mob_enabled) checkOne('mmob', monthKey, month.mob_total || 0, (p.monthly_mob_gb || 20) * 1073741824, 'حد الداتا الشهري');

    // Household combined Wi-Fi check
    const hh = this.data.household;
    if (hh && hh.enabled) {
      let allMonthWifi = 0;
      for (const d of Object.values(this.data.devices)) {
        allMonthWifi += ((d.network && d.network.month && d.network.month.wifi_total) || 0);
      }
      const hhLim = (hh.monthly_wifi_gb || 250) * 1073741824;
      const pct = (allMonthWifi * 100) / Math.max(1, hhLim);
      const lvl = pct >= 100 ? 'MAX' : (pct >= (hh.warn_pct || 80) ? 'WARN' : null);
      if (lvl) {
        const mk = `hh_month_${lvl}`;
        if (this.data.household._mark !== `${mk}:${monthKey}`) {
          this.data.household._mark = `${mk}:${monthKey}`;
          const msg = `إجمالي باقة البيت وصل ${(allMonthWifi / 1073741824).toFixed(2)} GB من ${hh.monthly_wifi_gb} GB (${Math.round(pct)}%)`;
          this._pushAlertLog(lvl, 'باقة البيت الإجمالية', 'الكل', msg);
          fired.push({ title: 'تحذير باقة البيت الإجمالية', body: msg });
        }
      }
    }
    return fired;
  }
}

module.exports = { HubStore, defaultPolicy };
