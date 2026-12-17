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
        theme: 'emerald'
      },
      household: {
        enabled: true,
        monthly_wifi_gb: 250,
        daily_wifi_enabled: false,
        daily_wifi_gb: 15,
        warn_pct: 80,
        billing_day: 1
      },
      devices: {},
      alerts: []
    };
  }

  _load() {
    try {
      if (fs.existsSync(this.filePath)) {
        const raw = JSON.parse(fs.readFileSync(this.filePath, 'utf8'));
        const def = this._defaultState();
        return {
          hub: { ...def.hub, ...(raw.hub || {}) },
          household: { ...def.household, ...(raw.household || {}) },
          devices: raw.devices || {},
          alerts: Array.isArray(raw.alerts) ? raw.alerts : []
        };
      }
    } catch (e) {
      console.error('Failed loading hub_data.json, resetting defaults:', e.message);
    }
    const fresh = this._defaultState();
    this._save(fresh);
    return fresh;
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
    if (payload.network) dev.network = payload.network;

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
