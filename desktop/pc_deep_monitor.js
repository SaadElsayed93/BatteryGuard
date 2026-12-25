const fs = require('fs');
const path = require('path');
const { execFile } = require('child_process');

const VPN_CORE_RE = /^(karingservice|karing|sing-box|singbox|v2ray|xray|clash|clash-meta|mihomo|hiddify|hiddifycli|nekobox|nekoray|wireguard|openvpn|outline-client|warp-svc|psiphon3)$/i;

const FRIENDLY_PROCS = {
  chrome: { name: 'Google Chrome', cat: 'browsing' },
  msedge: { name: 'Microsoft Edge', cat: 'browsing' },
  firefox: { name: 'Mozilla Firefox', cat: 'browsing' },
  brave: { name: 'Brave Browser', cat: 'browsing' },
  opera: { name: 'Opera Browser', cat: 'browsing' },
  discord: { name: 'Discord', cat: 'chat' },
  telegram: { name: 'Telegram', cat: 'chat' },
  whatsapp: { name: 'WhatsApp', cat: 'chat' },
  steam: { name: 'Steam', cat: 'games' },
  steamwebhelper: { name: 'Steam', cat: 'games' },
  epicgameslauncher: { name: 'Epic Games', cat: 'games' },
  riotclientservices: { name: 'Riot Client', cat: 'games' },
  'valorant-win64-shipping': { name: 'VALORANT', cat: 'games' },
  appmarket: { name: 'GameLoop / PUBG', cat: 'games' },
  androidemulatorex: { name: 'GameLoop / PUBG', cat: 'games' },
  androidemulator: { name: 'GameLoop / PUBG', cat: 'games' },
  syzs_dl_svr: { name: 'GameLoop Downloader', cat: 'games' },
  idman: { name: 'Internet Download Manager', cat: 'downloads' },
  qbittorrent: { name: 'qBittorrent', cat: 'downloads' },
  utorrent: { name: 'uTorrent', cat: 'downloads' },
  fdm: { name: 'Free Download Manager', cat: 'downloads' },
  spotify: { name: 'Spotify', cat: 'video' },
  vlc: { name: 'VLC Media Player', cat: 'video' },
  code: { name: 'VS Code', cat: 'dev_ai' },
  antigravity: { name: 'Antigravity IDE', cat: 'dev_ai' },
  language_server_windows_x64: { name: 'Antigravity AI', cat: 'dev_ai' },
  svchost: { name: 'Windows Services', cat: 'downloads' },
  msedgewebview2: { name: 'Edge WebView', cat: 'browsing' },
  onedrive: { name: 'OneDrive', cat: 'downloads' },
  zoom: { name: 'Zoom', cat: 'chat' },
  teams: { name: 'Microsoft Teams', cat: 'chat' }
};

function todayKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getProbeExePath() {
  const candidates = [
    process.resourcesPath ? path.join(process.resourcesPath, 'bin', 'bg_net_probe.exe') : null,
    path.join(__dirname, 'bin', 'bg_net_probe.exe')
  ].filter(Boolean);
  for (const p of candidates) {
    if (fs.existsSync(p)) return p;
  }
  return candidates[candidates.length - 1];
}

function queryActiveTcpProcesses() {
  return new Promise((resolve) => {
    const ps = `
      $conns = Get-NetTCPConnection -State Established -ErrorAction SilentlyContinue | Where-Object {
        $_.RemoteAddress -ne '127.0.0.1' -and $_.RemoteAddress -ne '::1' -and
        $_.RemoteAddress -notlike '192.168.*' -and $_.RemoteAddress -notlike '10.*' -and
        $_.RemoteAddress -notlike 'fe80:*'
      }
      $byPid = $conns | Group-Object OwningProcess
      $out = @()
      foreach ($g in $byPid) {
        $p = Get-Process -Id $g.Name -ErrorAction SilentlyContinue
        if ($p -and $p.ProcessName) {
          $out += [PSCustomObject]@{ name=$p.ProcessName; conns=$g.Count }
        }
      }
      $out | ConvertTo-Json -Compress
    `;
    execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 6000 }, (err, stdout) => {
      if (err || !stdout || !stdout.trim()) { resolve([]); return; }
      try {
        const parsed = JSON.parse(stdout.trim());
        resolve(Array.isArray(parsed) ? parsed : (parsed ? [parsed] : []));
      } catch (_) {
        resolve([]);
      }
    });
  });
}

class PcDeepMonitor {
  constructor(store, deviceId, onUpdated) {
    this.store = store;
    this.deviceId = deviceId;
    this.onUpdated = onUpdated || (() => {});
    this.dataDir = store.dataDir;
    this.stateFile = path.join(this.dataDir, 'pc_probe_state.json');
    this.stopFlagFile = path.join(this.dataDir, 'pc_probe_stop.flag');
    this.timer = null;
    this.probeActive = false;
    this.probeError = null;
    this.dnsCacheSize = 0;
    this.dnsEvents = 0;
    this.autoStartEnabled = false;
    this.lastProbeUpdatedAt = 0;
  }

  start() {
    this.checkAutoStartTask().catch(() => {});
    this.ingestProbeState();
    this.timer = setInterval(() => this.ingestProbeState(), 5000);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  _ensureDeepStore(dev) {
    if (!dev.pc_deep_daily) dev.pc_deep_daily = {};
    if (!dev.pc_deep_snapshots) dev.pc_deep_snapshots = [];
    if (!dev.pc_probe_cursor) {
      dev.pc_probe_cursor = { session_id: null, apps: {}, sites: {}, cats: {}, app_sites: {} };
    }
    const tk = todayKey();
    if (!dev.pc_deep_daily[tk]) {
      dev.pc_deep_daily[tk] = { apps: {}, sites: {}, cats: {} };
    }
    // Prune older than 35 days
    const dKeys = Object.keys(dev.pc_deep_daily).sort();
    if (dKeys.length > 35) {
      for (const oldK of dKeys.slice(0, dKeys.length - 35)) delete dev.pc_deep_daily[oldK];
    }
    return dev.pc_deep_daily[tk];
  }

  _recordDeepSnapshot(dev) {
    const tk = todayKey();
    const bucket = dev.pc_deep_daily && dev.pc_deep_daily[tk];
    if (!bucket) return;
    if (!Array.isArray(dev.pc_deep_snapshots)) dev.pc_deep_snapshots = [];
    const now = Date.now();
    const last = dev.pc_deep_snapshots[dev.pc_deep_snapshots.length - 1];
    // Record every 5 minutes (or first snapshot of a new day) for sharp 1h/2h/6h/12h windows
    if (last && last.day === tk && (now - last.ts) < 5 * 60 * 1000) return;

    const apps = {};
    const topApps = Object.values(bucket.apps || {}).sort((a, b) => (b.total || 0) - (a.total || 0)).slice(0, 100);
    for (const a of topApps) {
      apps[a.key] = { n: a.name, c: a.cat, r: a.rx || 0, x: a.tx || 0, t: a.total || 0 };
    }
    const sites = {};
    const topSites = Object.values(bucket.sites || {}).sort((a, b) => (b.total || 0) - (a.total || 0)).slice(0, 120);
    for (const s of topSites) {
      sites[s.domain] = { c: s.cat, a: s.app || '', r: s.rx || 0, x: s.tx || 0, t: s.total || 0 };
    }
    const cats = {};
    for (const [ck, c] of Object.entries(bucket.cats || {})) {
      cats[ck] = { r: c.rx || 0, x: c.tx || 0, t: c.total || 0 };
    }
    dev.pc_deep_snapshots.push({ ts: now, day: tk, apps, sites, cats });
    const cutoff = now - 26 * 3600 * 1000;
    dev.pc_deep_snapshots = dev.pc_deep_snapshots.filter(s => s && s.ts >= cutoff);
  }

  ingestProbeState() {
    const st = this.store.getState();
    const dev = st.devices[this.deviceId];
    if (!dev) return false;

    let snap = null;
    try {
      if (fs.existsSync(this.stateFile)) {
        const raw = fs.readFileSync(this.stateFile, 'utf8');
        if (raw && raw.trim().startsWith('{')) snap = JSON.parse(raw);
      }
    } catch (_) {
      return false;
    }

    const now = Date.now();
    const isFresh = !!(snap && snap.active && (now - (snap.updated_at || 0)) < 20000);
    const prevActive = this.probeActive;
    this.probeActive = isFresh;
    this.probeError = (!isFresh && snap && snap.error) ? snap.error : null;
    this.dnsCacheSize = isFresh ? (snap.dns_cache_size || 0) : 0;
    this.dnsEvents = isFresh ? (snap.dns_events || 0) : 0;

    if (!isFresh) {
      if (prevActive !== this.probeActive) {
        this.attachNetworkFields(dev);
        this.onUpdated();
      }
      return false;
    }

    if (snap.updated_at === this.lastProbeUpdatedAt) return true;
    this.lastProbeUpdatedAt = snap.updated_at;

    const bucket = this._ensureDeepStore(dev);
    const cur = dev.pc_probe_cursor;
    if (cur.session_id !== snap.session_id) {
      cur.session_id = snap.session_id;
      cur.apps = {};
      cur.sites = {};
      cur.cats = {};
      cur.app_sites = {};
    }

    let changed = false;

    // 1) Apps delta
    for (const a of (snap.apps || [])) {
      const k = a.key;
      if (!k) continue;
      const prev = cur.apps[k] || { rx: 0, tx: 0 };
      const drx = a.rx >= prev.rx ? (a.rx - prev.rx) : a.rx;
      const dtx = a.tx >= prev.tx ? (a.tx - prev.tx) : a.tx;
      cur.apps[k] = { rx: a.rx, tx: a.tx };
      if (drx > 0 || dtx > 0) {
        changed = true;
        if (!bucket.apps[k]) {
          bucket.apps[k] = { key: k, name: a.name || k, cat: a.cat || 'browsing', rx: 0, tx: 0, total: 0, sites: {} };
        }
        const dst = bucket.apps[k];
        dst.name = a.name || dst.name;
        dst.cat = a.cat || dst.cat;
        dst.rx += drx;
        dst.tx += dtx;
        dst.total = dst.rx + dst.tx;
        if (!dst.sites) dst.sites = {};

        // Per-app top sites delta
        if (!cur.app_sites[k]) cur.app_sites[k] = {};
        for (const stItem of (a.sites || [])) {
          const dom = stItem.d;
          const bVal = Number(stItem.b) || 0;
          const prevB = cur.app_sites[k][dom] || 0;
          const db = bVal >= prevB ? (bVal - prevB) : bVal;
          cur.app_sites[k][dom] = bVal;
          if (db > 0) {
            dst.sites[dom] = (dst.sites[dom] || 0) + db;
          }
        }
      }
    }

    // 2) Sites delta
    for (const s of (snap.sites || [])) {
      const d = s.domain;
      if (!d) continue;
      const prev = cur.sites[d] || { rx: 0, tx: 0 };
      const drx = s.rx >= prev.rx ? (s.rx - prev.rx) : s.rx;
      const dtx = s.tx >= prev.tx ? (s.tx - prev.tx) : s.tx;
      cur.sites[d] = { rx: s.rx, tx: s.tx };
      if (drx > 0 || dtx > 0) {
        changed = true;
        if (!bucket.sites[d]) {
          bucket.sites[d] = { domain: d, cat: s.cat || 'browsing', app: s.app || '', rx: 0, tx: 0, total: 0 };
        }
        const dst = bucket.sites[d];
        dst.cat = s.cat || dst.cat;
        if (s.app) dst.app = s.app;
        dst.rx += drx;
        dst.tx += dtx;
        dst.total = dst.rx + dst.tx;
      }
    }

    // 3) Categories delta
    for (const c of (snap.categories || [])) {
      const ck = c.cat || 'browsing';
      const prev = cur.cats[ck] || { rx: 0, tx: 0 };
      const drx = c.rx >= prev.rx ? (c.rx - prev.rx) : c.rx;
      const dtx = c.tx >= prev.tx ? (c.tx - prev.tx) : c.tx;
      cur.cats[ck] = { rx: c.rx, tx: c.tx };
      if (drx > 0 || dtx > 0) {
        changed = true;
        if (!bucket.cats[ck]) {
          bucket.cats[ck] = { cat: ck, rx: 0, tx: 0, total: 0 };
        }
        bucket.cats[ck].rx += drx;
        bucket.cats[ck].tx += dtx;
        bucket.cats[ck].total = bucket.cats[ck].rx + bucket.cats[ck].tx;
      }
    }

    if (changed || prevActive !== this.probeActive) {
      this._recordDeepSnapshot(dev);
      this.attachNetworkFields(dev);
      this.store._save();
      this.onUpdated();
    }
    return true;
  }

  // Fallback when ETW probe isn't running yet: attribute real adapter deltas to active non-VPN TCP processes
  async attributeBasicDelta(dev, addRx, addTx) {
    if (this.probeActive) return;
    const totalAdd = (addRx || 0) + (addTx || 0);
    if (totalAdd < 2048) return;

    const procs = await queryActiveTcpProcesses();
    const filtered = procs.filter(p => p && p.name && !VPN_CORE_RE.test(p.name));
    if (!filtered.length) return;

    const bucket = this._ensureDeepStore(dev);
    const totalWeight = filtered.reduce((s, p) => s + Math.max(1, Number(p.conns) || 1), 0);

    for (const p of filtered) {
      const key = String(p.name).toLowerCase();
      const share = Math.max(1, Number(p.conns) || 1) / totalWeight;
      const rx = Math.round(addRx * share);
      const tx = Math.round(addTx * share);
      if (rx + tx <= 0) continue;

      const meta = FRIENDLY_PROCS[key] || { name: p.name, cat: 'browsing' };
      if (!bucket.apps[key]) {
        bucket.apps[key] = { key, name: meta.name, cat: meta.cat, rx: 0, tx: 0, total: 0, sites: {} };
      }
      bucket.apps[key].rx += rx;
      bucket.apps[key].tx += tx;
      bucket.apps[key].total = bucket.apps[key].rx + bucket.apps[key].tx;

      if (!bucket.cats[meta.cat]) {
        bucket.cats[meta.cat] = { cat: meta.cat, rx: 0, tx: 0, total: 0 };
      }
      bucket.cats[meta.cat].rx += rx;
      bucket.cats[meta.cat].tx += tx;
      bucket.cats[meta.cat].total = bucket.cats[meta.cat].rx + bucket.cats[meta.cat].tx;
    }

    this._recordDeepSnapshot(dev);
  }

  _formatAppsList(appsMap) {
    return Object.values(appsMap || {})
      .filter(a => (a.total || 0) >= 1024)
      .sort((a, b) => (b.total || 0) - (a.total || 0))
      .slice(0, 120)
      .map(a => {
        const topSites = Object.entries(a.sites || {})
          .filter(([, b]) => b >= 4096)
          .sort((x, y) => y[1] - x[1])
          .slice(0, 6)
          .map(([d, b]) => ({ d, b }));
        return {
          pkg: `${a.key}.exe`,
          name: a.name || a.key,
          cat: a.cat || 'browsing',
          wifi: a.total || 0,
          mobile: 0,
          bg: 0,
          fg: a.total || 0,
          rx: a.rx || 0,
          tx: a.tx || 0,
          total: a.total || 0,
          top_sites: topSites
        };
      });
  }

  _formatSitesList(sitesMap) {
    return Object.values(sitesMap || {})
      .filter(s => (s.total || 0) >= 1024)
      .sort((a, b) => (b.total || 0) - (a.total || 0))
      .slice(0, 160)
      .map(s => ({
        domain: s.domain,
        cat: s.cat || 'browsing',
        app: s.app || '',
        rx: s.rx || 0,
        tx: s.tx || 0,
        total: s.total || 0
      }));
  }

  _formatCatsList(catsMap) {
    return Object.values(catsMap || {})
      .filter(c => (c.total || 0) > 0)
      .sort((a, b) => (b.total || 0) - (a.total || 0))
      .map(c => ({
        cat: c.cat,
        rx: c.rx || 0,
        tx: c.tx || 0,
        total: c.total || 0
      }));
  }

  _aggregateRange(dailyMap, startDate, endDate) {
    const apps = {};
    const sites = {};
    const cats = {};
    for (const [dk, day] of Object.entries(dailyMap || {})) {
      if (startDate && dk < startDate) continue;
      if (endDate && dk > endDate) continue;
      for (const [k, a] of Object.entries(day.apps || {})) {
        if (!apps[k]) apps[k] = { key: k, name: a.name, cat: a.cat, rx: 0, tx: 0, total: 0, sites: {} };
        apps[k].rx += a.rx || 0;
        apps[k].tx += a.tx || 0;
        apps[k].total += a.total || 0;
        for (const [dom, b] of Object.entries(a.sites || {})) {
          apps[k].sites[dom] = (apps[k].sites[dom] || 0) + (b || 0);
        }
      }
      for (const [d, s] of Object.entries(day.sites || {})) {
        if (!sites[d]) sites[d] = { domain: d, cat: s.cat, app: s.app || '', rx: 0, tx: 0, total: 0 };
        if (s.app) sites[d].app = s.app;
        sites[d].rx += s.rx || 0;
        sites[d].tx += s.tx || 0;
        sites[d].total += s.total || 0;
      }
      for (const [ck, c] of Object.entries(day.cats || {})) {
        if (!cats[ck]) cats[ck] = { cat: ck, rx: 0, tx: 0, total: 0 };
        cats[ck].rx += c.rx || 0;
        cats[ck].tx += c.tx || 0;
        cats[ck].total += c.total || 0;
      }
    }
    return {
      apps: this._formatAppsList(apps),
      sites: this._formatSitesList(sites),
      cats: this._formatCatsList(cats)
    };
  }

  attachNetworkFields(dev, adapterRows) {
    if (!dev || !dev.network) return;
    const daily = dev.pc_deep_daily || {};
    const tk = todayKey();

    const dt = new Date();
    dt.setDate(dt.getDate() - 1);
    const yk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;

    const dt7 = new Date();
    dt7.setDate(dt7.getDate() - 6);
    const d7k = `${dt7.getFullYear()}-${String(dt7.getMonth() + 1).padStart(2, '0')}-${String(dt7.getDate()).padStart(2, '0')}`;

    const dt30 = new Date();
    dt30.setDate(dt30.getDate() - 29);
    const d30k = `${dt30.getFullYear()}-${String(dt30.getMonth() + 1).padStart(2, '0')}-${String(dt30.getDate()).padStart(2, '0')}`;

    const todayAgg = this._aggregateRange(daily, tk, tk);
    const yestAgg = this._aggregateRange(daily, yk, yk);
    const w7Agg = this._aggregateRange(daily, d7k, tk);
    const monthAgg = this._aggregateRange(daily, d30k, tk);

    const appsByDay = {};
    const sitesByDay = {};
    const catsByDay = {};
    const allDates = Object.keys(daily).sort().slice(-30);
    for (const dk of allDates) {
      appsByDay[dk] = this._formatAppsList(daily[dk].apps);
      sitesByDay[dk] = this._formatSitesList(daily[dk].sites);
      catsByDay[dk] = this._formatCatsList(daily[dk].cats);
    }

    // Keep adapter rows cleanly preserved for the Adapters sub-tab
    if (adapterRows) {
      dev.network.pc_adapters = adapterRows;
    }

    dev.network.pc_deep = {
      mode: this.probeActive ? 'ETW_EXACT' : 'BASIC_LIVE',
      probe_running: this.probeActive,
      probe_error: this.probeError,
      autostart: this.autoStartEnabled,
      dns_cache_size: this.dnsCacheSize,
      dns_events: this.dnsEvents,
      sites_today: todayAgg.sites,
      sites_yesterday: yestAgg.sites,
      sites_7d: w7Agg.sites,
      sites_month: monthAgg.sites,
      sites_by_day: sitesByDay,
      cats_today: todayAgg.cats,
      cats_yesterday: yestAgg.cats,
      cats_7d: w7Agg.cats,
      cats_month: monthAgg.cats,
      cats_by_day: catsByDay
    };

    // Only replace dev.network.apps_* if we have deep app data (else keep adapter rows as fallback)
    if (todayAgg.apps.length || monthAgg.apps.length) {
      dev.network.apps_today = todayAgg.apps;
      dev.network.apps_yesterday = yestAgg.apps;
      dev.network.apps_7d = w7Agg.apps;
      dev.network.apps_month = monthAgg.apps;
      dev.network.apps_by_day = appsByDay;
    }
  }

  startElevatedProbe() {
    return new Promise((resolve) => {
      const exe = getProbeExePath();
      if (!fs.existsSync(exe)) {
        resolve({ ok: false, error: `Probe binary not found: ${exe}` });
        return;
      }
      try { if (fs.existsSync(this.stopFlagFile)) fs.unlinkSync(this.stopFlagFile); } catch (_) {}

      const escExe = exe.replace(/'/g, "''");
      const escDir = this.dataDir.replace(/'/g, "''");
      const ps = `Start-Process -FilePath '${escExe}' -ArgumentList '--out-dir','"${escDir}"' -Verb RunAs`;
      execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 35000 }, (err) => {
        if (err) {
          resolve({ ok: false, error: 'تم إلغاء طلب صلاحية الأدمن أو تعذر تشغيل المراقب.' });
          return;
        }
        // Poll up to 4.5s for heartbeat
        let tries = 0;
        const check = () => {
          tries++;
          const ok = this.ingestProbeState();
          if (ok) {
            resolve({ ok: true, mode: 'ETW_EXACT' });
          } else if (tries >= 9) {
            resolve({ ok: this.probeActive, error: this.probeError || 'جاري تشغيل المراقب...' });
          } else {
            setTimeout(check, 500);
          }
        };
        setTimeout(check, 700);
      });
    });
  }

  stopProbe() {
    return new Promise((resolve) => {
      try {
        fs.writeFileSync(this.stopFlagFile, new Date().toISOString(), 'utf8');
      } catch (_) {}
      setTimeout(() => {
        this.probeActive = false;
        const st = this.store.getState();
        const dev = st.devices[this.deviceId];
        if (dev) {
          this.attachNetworkFields(dev);
          this.onUpdated();
        }
        resolve({ ok: true });
      }, 2800);
    });
  }

  checkAutoStartTask() {
    return new Promise((resolve) => {
      execFile('schtasks', ['/Query', '/TN', 'BatteryGuardNetProbe'], { windowsHide: true, timeout: 5000 }, (err) => {
        this.autoStartEnabled = !err;
        resolve(this.autoStartEnabled);
      });
    });
  }

  setAutoStartTask(enable) {
    return new Promise((resolve) => {
      const exe = getProbeExePath();
      const escExe = exe.replace(/'/g, "''");
      const escDir = this.dataDir.replace(/'/g, "''");
      const cmd = enable
        ? `schtasks /Create /TN "BatteryGuardNetProbe" /TR "\\"${escExe}\\" --out-dir \\"${escDir}\\"" /SC ONLOGON /RL HIGHEST /F`
        : `schtasks /Delete /TN "BatteryGuardNetProbe" /F`;
      const ps = `Start-Process cmd -ArgumentList '/c ${cmd.replace(/'/g, "''")}' -Verb RunAs -Wait`;
      execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 35000 }, async (err) => {
        if (err) {
          resolve({ ok: false, error: 'تم إلغاء صلاحية الأدمن.' });
          return;
        }
        const active = await this.checkAutoStartTask();
        const st = this.store.getState();
        const dev = st.devices[this.deviceId];
        if (dev) {
          this.attachNetworkFields(dev);
          this.onUpdated();
        }
        resolve({ ok: true, autostart: active });
      });
    });
  }
}

module.exports = { PcDeepMonitor, getProbeExePath };
