const { execFile } = require('child_process');
const os = require('os');
const { PcDeepMonitor } = require('./pc_deep_monitor');

const VPN_RE = /(karing|v2ray|xray|sing-box|singbox|wintun|clash|nekobox|hiddify|wireguard|openvpn|tap-windows|\btun\b|tunnel|vpn|outline|warp|psiphon)/i;
const IGNORE_VIRT_RE = /(hyper-v|vethernet|wsl|vmware|virtualbox|vbox|docker|loopback|teredo|isatap|wi-fi direct|wifi direct|local area connection\*)/i;

function classifyAdapter(name, desc) {
  const s = `${name || ''} ${desc || ''}`;
  if (VPN_RE.test(s)) return 'VPN';
  if (IGNORE_VIRT_RE.test(s)) return 'IGNORE';
  return 'PHYSICAL';
}

function todayKey() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function cycleStartDateStr(billingDay = 1) {
  const bd = Math.max(1, Math.min(28, Number(billingDay) || 1));
  const now = new Date();
  const y = now.getFullYear();
  let m = now.getMonth();
  if (now.getDate() < bd) m -= 1;
  const start = new Date(y, m, bd);
  const sy = start.getFullYear();
  const sm = String(start.getMonth() + 1).padStart(2, '0');
  const sd = String(start.getDate()).padStart(2, '0');
  return `${sy}-${sm}-${sd}`;
}

function queryWindowsTelemetry() {
  return new Promise((resolve) => {
    const ps = `
      $nis = [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces() | Where-Object { $_.NetworkInterfaceType -ne 'Loopback' };
      $ad = @();
      $st = @();
      foreach ($ni in $nis) {
        $ad += [PSCustomObject]@{ Name=$ni.Name; InterfaceDescription=$ni.Description; Status=$ni.OperationalStatus.ToString() };
        try {
          $s = $ni.GetIPStatistics();
          $st += [PSCustomObject]@{ Name=$ni.Name; ReceivedBytes=[int64]$s.BytesReceived; SentBytes=[int64]$s.BytesSent };
        } catch {}
      }
      $bt = @(Get-CimInstance Win32_Battery -ErrorAction SilentlyContinue | Select-Object EstimatedChargeRemaining,BatteryStatus);
      @{ adapters=$ad; stats=$st; battery=$bt } | ConvertTo-Json -Depth 4 -Compress
    `;
    execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 10000 }, (err, stdout) => {
      if (err || !stdout) {
        resolve(null);
        return;
      }
      try {
        resolve(JSON.parse(stdout.trim()));
      } catch (_) {
        resolve(null);
      }
    });
  });
}

class PcMonitor {
  constructor(store, onUpdated) {
    this.store = store;
    this.onUpdated = onUpdated || (() => {});
    this.deviceId = `pc-local-${os.hostname().toLowerCase().replace(/[^a-z0-9_-]/g, '') || 'win'}`;
    this.prevCounters = null; // Map<adapterName, { rx, tx }>
    this.timer = null;
    this.busy = false;
    this.deep = new PcDeepMonitor(this.store, this.deviceId, () => this.onUpdated([]));
  }

  start() {
    this.ensurePcDevice();
    this.deep.start();
    this.pollOnce();
    this.timer = setInterval(() => this.pollOnce(), 15000);
  }

  stop() {
    if (this.deep) this.deep.stop();
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  ensurePcDevice() {
    const st = this.store.getState();
    if (!st.devices[this.deviceId]) {
      const dev = this.store.pairDevice({
        device_id: this.deviceId,
        alias: `اللاب توب (${os.hostname()})`,
        owner: os.userInfo().username || 'PC',
        brand: 'Windows',
        model: `${os.hostname()} (${os.arch()})`,
        android_ver: `Win ${os.release().split('.')[0]}`,
        app_ver: '1.3'
      });
      dev.is_pc = true;
      dev.last_transport = 'LOCAL_PC';
      dev.pc_daily = dev.pc_daily || {};
      dev.pc_adapters = dev.pc_adapters || {};
      this.store._save();
    } else {
      st.devices[this.deviceId].is_pc = true;
      st.devices[this.deviceId].last_transport = 'LOCAL_PC';
      st.devices[this.deviceId].pc_daily = st.devices[this.deviceId].pc_daily || {};
      st.devices[this.deviceId].pc_adapters = st.devices[this.deviceId].pc_adapters || {};
    }
  }

  async pollOnce() {
    if (this.busy) return;
    this.busy = true;
    try {
      const snap = await queryWindowsTelemetry();
      if (!snap) return;
      this.ensurePcDevice();

      const adapters = Array.isArray(snap.adapters) ? snap.adapters : (snap.adapters ? [snap.adapters] : []);
      const stats = Array.isArray(snap.stats) ? snap.stats : (snap.stats ? [snap.stats] : []);
      const batts = Array.isArray(snap.battery) ? snap.battery : (snap.battery ? [snap.battery] : []);

      const descByName = {};
      const statusByName = {};
      let vpnActive = false;
      let activeVpnName = '';
      for (const a of adapters) {
        if (!a || !a.Name) continue;
        descByName[a.Name] = a.InterfaceDescription || '';
        statusByName[a.Name] = a.Status || '';
        const cls = classifyAdapter(a.Name, a.InterfaceDescription);
        if (cls === 'VPN' && String(a.Status).toLowerCase() === 'up') {
          vpnActive = true;
          activeVpnName = a.Name;
        }
      }

      let dPhysRx = 0, dPhysTx = 0, dVpnRx = 0, dVpnTx = 0;
      const curCounters = {};
      const adapterBreakdown = [];

      for (const s of stats) {
        if (!s || !s.Name) continue;
        const rx = Number(s.ReceivedBytes) || 0;
        const tx = Number(s.SentBytes) || 0;
        const cls = classifyAdapter(s.Name, descByName[s.Name]);
        if (cls === 'IGNORE') continue;
        curCounters[s.Name] = { rx, tx, cls };

        if (this.prevCounters && this.prevCounters[s.Name]) {
          const pr = this.prevCounters[s.Name];
          const drx = rx >= pr.rx ? (rx - pr.rx) : 0;
          const dtx = tx >= pr.tx ? (tx - pr.tx) : 0;
          if (cls === 'VPN') {
            dVpnRx += drx;
            dVpnTx += dtx;
          } else {
            dPhysRx += drx;
            dPhysTx += dtx;
          }
        }
        adapterBreakdown.push({
          pkg: cls === 'VPN' ? 'vpn_adapter' : 'physical_adapter',
          name: `${cls === 'VPN' ? '🔒 ' : '🌐 '}${s.Name}`,
          cls,
          session_rx: rx,
          session_tx: tx
        });
      }
      this.prevCounters = curCounters;

      // Split VPN vs Direct cleanly (accounting for ~7% VPN encryption overhead on physical NIC)
      const vpnRx = dVpnRx;
      const vpnTx = dVpnTx;
      const dirRx = vpnRx > 0 ? Math.max(0, dPhysRx - Math.round(vpnRx * 1.07)) : dPhysRx;
      const dirTx = vpnTx > 0 ? Math.max(0, dPhysTx - Math.round(vpnTx * 1.07)) : dPhysTx;
      const addVpn = vpnRx + vpnTx;
      const addDir = dirRx + dirTx;
      const addRx = vpnRx + dirRx;
      const addTx = vpnTx + dirTx;

      const st = this.store.getState();
      const dev = st.devices[this.deviceId];
      const tKey = todayKey();
      if (!dev.pc_daily) dev.pc_daily = {};
      if (!dev.pc_daily[tKey]) {
        dev.pc_daily[tKey] = { rx: 0, tx: 0, vpn: 0, direct: 0 };
      }
      dev.pc_daily[tKey].rx += addRx;
      dev.pc_daily[tKey].tx += addTx;
      dev.pc_daily[tKey].vpn += addVpn;
      dev.pc_daily[tKey].direct += addDir;

      // Keep last 45 days of PC daily stats
      const keys = Object.keys(dev.pc_daily).sort();
      if (keys.length > 45) {
        for (const oldK of keys.slice(0, keys.length - 45)) delete dev.pc_daily[oldK];
      }

      // Compute Today, Billing Month, and 7-Day breakdown
      const bDay = (dev.policy && dev.policy.billing_day) || (st.household && st.household.billing_day) || 1;
      const cStart = cycleStartDateStr(bDay);
      let mRx = 0, mTx = 0, mVpn = 0, mDir = 0;
      for (const [k, v] of Object.entries(dev.pc_daily)) {
        if (k >= cStart) {
          mRx += v.rx || 0;
          mTx += v.tx || 0;
          mVpn += v.vpn || 0;
          mDir += v.direct || 0;
        }
      }

      const daily7 = [];
      for (let i = 6; i >= 0; i--) {
        const dt = new Date();
        dt.setDate(dt.getDate() - i);
        const dk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const row = dev.pc_daily[dk] || { rx: 0, tx: 0, vpn: 0, direct: 0 };
        daily7.push({
          date: dk,
          wifi: (row.vpn || 0) + (row.direct || 0),
          mobile: 0,
          vpn: row.vpn || 0,
          direct: row.direct || 0
        });
      }

      const td = dev.pc_daily[tKey];
      const tdTot = (td.vpn || 0) + (td.direct || 0);
      const mTot = mVpn + mDir;

      // Build virtual "apps" rows showing VPN/Config vs Direct + live adapter session totals
      const mkPcRows = (vpnBytes, dirBytes, rxBytes, txBytes) => {
        const rows = [];
        if (vpnBytes > 0 || vpnActive) {
          rows.push({
            pkg: activeVpnName || 'VPN / Config TUN',
            name: `🔒 ${activeVpnName || 'Karing / V2Ray Config (VPN)'}`,
            wifi: vpnBytes, mobile: 0, bg: 0, fg: vpnBytes,
            rx: Math.round(vpnBytes * 0.7), tx: Math.round(vpnBytes * 0.3), total: vpnBytes
          });
        }
        rows.push({
          pkg: 'direct_internet',
          name: '🌐 Direct Internet (بدون كونفيج)',
          wifi: dirBytes, mobile: 0, bg: 0, fg: dirBytes,
          rx: Math.max(0, rxBytes - Math.round(vpnBytes * 0.7)),
          tx: Math.max(0, txBytes - Math.round(vpnBytes * 0.3)),
          total: dirBytes
        });
        for (const ab of adapterBreakdown) {
          if (ab.session_rx + ab.session_tx > 0) {
            rows.push({
              pkg: `Windows Session Counter (${ab.cls})`,
              name: `${ab.name} [منذ تشغيل الكارت]`,
              wifi: ab.session_rx + ab.session_tx,
              mobile: 0, bg: 0, fg: ab.session_rx + ab.session_tx,
              rx: ab.session_rx, tx: ab.session_tx,
              total: ab.session_rx + ab.session_tx
            });
          }
        }
        return rows;
      };

      const bInfo = batts[0] || null;
      const battPct = bInfo && bInfo.EstimatedChargeRemaining != null ? Number(bInfo.EstimatedChargeRemaining) : 100;
      const charging = bInfo ? (Number(bInfo.BatteryStatus) === 2 || Number(bInfo.BatteryStatus) === 6) : true;

      dev.is_pc = true;
      dev.last_seen = Date.now();
      dev.last_transport = 'LOCAL_PC';
      dev.battery = {
        level: battPct,
        charging,
        temp_c: 0,
        watts: 0,
        health_pct: 0,
        net_type: vpnActive ? 'WIFI+VPN' : 'WIFI'
      };
      const appsByDay = {};
      const dtNow = new Date();
      let yVpn = 0, yDir = 0, yRx = 0, yTx = 0;
      let w7Vpn = 0, w7Dir = 0, w7Rx = 0, w7Tx = 0;
      for (let i = 13; i >= 0; i--) {
        const dt = new Date(dtNow);
        dt.setDate(dt.getDate() - i);
        const dk = `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
        const r = dev.pc_daily[dk] || { rx: 0, tx: 0, vpn: 0, direct: 0 };
        appsByDay[dk] = mkPcRows(r.vpn || 0, r.direct || 0, r.rx || 0, r.tx || 0).slice(0, 2);
        if (i === 1) { yVpn = r.vpn || 0; yDir = r.direct || 0; yRx = r.rx || 0; yTx = r.tx || 0; }
        if (i <= 6) { w7Vpn += r.vpn || 0; w7Dir += r.direct || 0; w7Rx += r.rx || 0; w7Tx += r.tx || 0; }
      }

      dev.network = {
        vpn_active: vpnActive,
        vpn_adapter: activeVpnName,
        today: {
          wifi_rx: td.rx,
          wifi_tx: td.tx,
          wifi_total: tdTot,
          mob_rx: 0, mob_tx: 0, mob_total: 0,
          grand_total: tdTot,
          vpn_wifi: td.vpn,
          direct_wifi: td.direct,
          vpn_mob: 0, direct_mob: 0,
          vpn_total: td.vpn,
          direct_total: td.direct
        },
        month: {
          wifi_rx: mRx,
          wifi_tx: mTx,
          wifi_total: mTot,
          mob_rx: 0, mob_tx: 0, mob_total: 0,
          grand_total: mTot,
          vpn_wifi: mVpn,
          direct_wifi: mDir,
          vpn_mob: 0, direct_mob: 0,
          vpn_total: mVpn,
          direct_total: mDir,
          vpn_apps: activeVpnName ? [{ name: activeVpnName, bytes: mVpn }] : []
        },
        daily_7d: daily7,
        apps_today: mkPcRows(td.vpn, td.direct, td.rx, td.tx),
        apps_yesterday: mkPcRows(yVpn, yDir, yRx, yTx).slice(0, 2),
        apps_7d: mkPcRows(w7Vpn, w7Dir, w7Rx, w7Tx).slice(0, 2),
        apps_month: mkPcRows(mVpn, mDir, mRx, mTx),
        apps_by_day: appsByDay
      };

      // Deep per-app & per-website attribution (ETW exact mode if elevated probe is active, else basic TCP fallback)
      if (this.deep) {
        await this.deep.attributeBasicDelta(dev, addRx, addTx);
        this.deep.attachNetworkFields(dev, mkPcRows(td.vpn, td.direct, td.rx, td.tx));
      }

      this.store._syncDeviceDailyLedger(dev);
      const fired = this.store._evaluateAlerts(dev);
      this.store._save();
      this.onUpdated(fired);
    } catch (e) {
      console.warn('PcMonitor poll warning:', e.message);
    } finally {
      this.busy = false;
    }
  }
}

module.exports = { PcMonitor, classifyAdapter };
