const http = require('http');
const dgram = require('dgram');
const fs = require('fs');
const os = require('os');
const usbSync = require('./usb_sync');

const DISCOVERY_PORT = 47831;
const PUSH_PORT = 47832;

function cleanRemoteIp(addr) {
  if (!addr) return '';
  return String(addr).replace(/^::ffff:/, '').trim();
}

function subnetBroadcast(ip, netmask) {
  const ipInt = ipToInt(ip);
  const maskInt = ipToInt(netmask || '255.255.255.0');
  if (!ipInt || !maskInt) return '255.255.255.255';
  const b = (ipInt | (~maskInt >>> 0)) >>> 0;
  return `${(b >>> 24) & 255}.${(b >>> 16) & 255}.${(b >>> 8) & 255}.${b & 255}`;
}

function ipToInt(ip) {
  const parts = String(ip || '').split('.').map(Number);
  if (parts.length !== 4 || parts.some(n => isNaN(n) || n < 0 || n > 255)) return 0;
  return (((parts[0] << 24) >>> 0) | (parts[1] << 16) | (parts[2] << 8) | parts[3]) >>> 0;
}

function sameSubnet(ipA, ipB, netmask) {
  const mask = ipToInt(netmask || '255.255.255.0');
  if (!mask) return false;
  return ((ipToInt(ipA) & mask) >>> 0) === ((ipToInt(ipB) & mask) >>> 0);
}

function isVirtualAdapter(name) {
  return /(vethernet|wsl|hyper-v|vmware|virtualbox|vbox|docker|tailscale|zerotier|loopback|tap|tun|nord|wireguard)/i.test(name || '');
}

function getLocalLanIps() {
  const ifaces = os.networkInterfaces();
  const ips = [];
  for (const [name, list] of Object.entries(ifaces)) {
    for (const info of (list || [])) {
      if (info.family === 'IPv4' && !info.internal) {
        ips.push({
          name,
          ip: info.address,
          netmask: info.netmask || '255.255.255.0',
          virtual: isVirtualAdapter(name)
        });
      }
    }
  }
  // Prefer physical LAN/Wi-Fi adapters on 192.168.x.x / 10.x.x.x over virtual adapters
  ips.sort((a, b) => {
    if (a.virtual !== b.virtual) return a.virtual ? 1 : -1;
    const score = ip => ip.startsWith('192.168.') ? 0 : (ip.startsWith('10.') ? 1 : (ip.startsWith('172.') ? 2 : 3));
    return score(a.ip) - score(b.ip);
  });
  return ips;
}

function pickBestIpForRemote(remoteIp) {
  const ips = getLocalLanIps();
  if (!ips.length) return '127.0.0.1';
  if (remoteIp) {
    // 1. Exact subnet match on physical adapter (handles LAN + 2.4GHz + 5GHz seamlessly!)
    const exactPhys = ips.find(x => !x.virtual && sameSubnet(x.ip, remoteIp, x.netmask));
    if (exactPhys) return exactPhys.ip;
    // 2. Any subnet match
    const exactAny = ips.find(x => sameSubnet(x.ip, remoteIp, x.netmask));
    if (exactAny) return exactAny.ip;
  }
  return ips[0].ip;
}

class HubServer {
  constructor(store, onEvent) {
    this.store = store;
    this.onEvent = onEvent || (() => {});
    this.httpServer = null;
    this.udpServer = null;
    this._reconnectTimer = null;
    this._lastIpSig = '';
  }

  start() {
    const port = this.store.getState().hub.port || 47830;

    // 1. Local HTTP Sync API Server
    this.httpServer = http.createServer((req, res) => {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      if (req.method === 'GET' && req.url === '/api/ping') {
        const st = this.store.getState();
        res.writeHead(200);
        res.end(JSON.stringify({
          ok: true,
          hub_id: st.hub.hub_id,
          hub_name: st.hub.hub_name,
          auto_link: !!st.hub.auto_link,
          version: '1.4.0'
        }));
        return;
      }

      if (req.method === 'GET' && (req.url === '/api/apk/info' || req.url === '/api/apk/latest')) {
        if (!this._isAuthorizedToken(req.headers['x-bg-token'])) {
          res.writeHead(401);
          res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED' }));
          return;
        }
        const st = this.store.getState();
        const meta = usbSync.getApkMeta(st.hub.custom_apk_path, st.hub.custom_apk_ver, st.hub.custom_apk_code);
        if (req.url === '/api/apk/info') {
          res.writeHead(200);
          res.end(JSON.stringify({ ok: true, ...meta, path: undefined }));
          return;
        }
        if (!meta.available || !meta.path) {
          res.writeHead(404);
          res.end(JSON.stringify({ ok: false, error: 'APK_NOT_FOUND' }));
          return;
        }
        res.writeHead(200, {
          'Content-Type': 'application/vnd.android.package-archive',
          'Content-Length': meta.size,
          'Content-Disposition': 'attachment; filename="BatteryGuard.apk"'
        });
        fs.createReadStream(meta.path).pipe(res);
        return;
      }

      if (req.method !== 'POST') {
        res.writeHead(405);
        res.end(JSON.stringify({ ok: false, error: 'METHOD_NOT_ALLOWED' }));
        return;
      }

      let raw = '';
      let tooBig = false;
      req.on('data', chunk => {
        raw += chunk;
        if (raw.length > 4 * 1024 * 1024) {
          tooBig = true;
          req.destroy();
        }
      });
      req.on('end', () => {
        if (tooBig) return;
        let body = {};
        try { body = JSON.parse(raw || '{}'); } catch (e) {
          res.writeHead(400);
          res.end(JSON.stringify({ ok: false, error: 'INVALID_JSON' }));
          return;
        }
        try {
          if (req.url === '/api/pair') {
            this._handlePair(body, res);
          } else if (req.url === '/api/auto-link') {
            this._handleAutoLink(body, res);
          } else if (req.url === '/api/sync') {
            this._handleSync(req, body, res);
          } else {
            res.writeHead(404);
            res.end(JSON.stringify({ ok: false, error: 'NOT_FOUND' }));
          }
        } catch (err) {
          res.writeHead(500);
          res.end(JSON.stringify({ ok: false, error: err.message }));
        }
      });
    });

    this.httpServer.listen(port, '0.0.0.0', () => {
      console.log(`BatteryGuard Hub HTTP listening on 0.0.0.0:${port}`);
    });

    // 2. Smart Local UDP Auto-Discovery Responder (matches exact subnet across LAN / 2.4GHz / 5GHz)
    try {
      this.udpServer = dgram.createSocket({ type: 'udp4', reuseAddr: true });
      this.udpServer.on('message', (msg, rinfo) => {
        const txt = msg.toString('utf8').trim();
        if (txt === 'BATTERYGUARD_DISCOVER_V1') {
          const matchedIp = pickBestIpForRemote(rinfo.address);
          const st = this.store.getState();
          const reply = JSON.stringify({
            hub_id: st.hub.hub_id,
            hub_name: st.hub.hub_name,
            ip: matchedIp,
            port: st.hub.port || 47830,
            auto_link: !!st.hub.auto_link
          });
          const buf = Buffer.from(reply, 'utf8');
          this.udpServer.send(buf, 0, buf.length, rinfo.port, rinfo.address);
        }
      });
      this.udpServer.on('error', err => {
        console.warn('UDP discovery warning:', err.message);
      });
      this.udpServer.bind(DISCOVERY_PORT, '0.0.0.0', () => {
        try { this.udpServer.setBroadcast(true); } catch (_) {}
        console.log(`BatteryGuard Hub UDP discovery listening on :${DISCOVERY_PORT}`);
      });
    } catch (e) {
      console.warn('Could not bind UDP discovery socket:', e.message);
    }

    // 3. Automatic Wake-Up & IP-Change Reconnect Loop (zero manual re-pairing ever!)
    this._lastIpSig = this._currentIpSignature();
    setTimeout(() => this.wakeStalePhones(true), 3000);
    this._reconnectTimer = setInterval(() => {
      const sig = this._currentIpSignature();
      const ipChanged = sig && sig !== this._lastIpSig;
      if (ipChanged) {
        console.log('Local IP changed -> auto-waking all paired phones:', sig);
        this._lastIpSig = sig;
      }
      this.wakeStalePhones(ipChanged);
    }, 30000);
  }

  _currentIpSignature() {
    return getLocalLanIps()
      .filter(x => !x.virtual)
      .map(x => `${x.name}:${x.ip}`)
      .sort()
      .join('|');
  }

  wakeStalePhones(forceAll = false) {
    try {
      const st = this.store.getState();
      const now = Date.now();
      const staleMs = 3 * 60 * 1000; // 3 minutes
      for (const dev of Object.values(st.devices || {})) {
        if (!dev || dev.is_pc || !dev.token) continue;
        if (forceAll || (now - (dev.last_seen || 0)) > staleMs) {
          this.pushUdpToDevice(dev, { type: 'SYNC_NOW' });
        }
      }
    } catch (_) {}
  }

  _handlePair(body, res) {
    const st = this.store.getState();
    const givenPin = String(body.pin || '').trim();
    if (!givenPin || givenPin !== String(st.hub.pin)) {
      res.writeHead(401);
      res.end(JSON.stringify({ ok: false, error: 'كود الربط (PIN) غير صحيح / Invalid PIN' }));
      return;
    }
    const dev = this.store.pairDevice(body);
    this.onEvent('device-paired', { device: dev });
    res.writeHead(200);
    res.end(JSON.stringify({
      ok: true,
      token: dev.token,
      hub_id: st.hub.hub_id,
      hub_name: st.hub.hub_name,
      policy: dev.policy
    }));
  }

  _handleAutoLink(body, res) {
    const st = this.store.getState();
    if (!st.hub.auto_link) {
      res.writeHead(403);
      res.end(JSON.stringify({ ok: false, error: 'AUTO_LINK_DISABLED' }));
      return;
    }
    const dev = this.store.pairDevice(body);
    this.onEvent('device-paired', { device: dev, auto: true });
    res.writeHead(200);
    res.end(JSON.stringify({
      ok: true,
      token: dev.token,
      hub_id: st.hub.hub_id,
      hub_name: st.hub.hub_name,
      policy: dev.policy
    }));
  }

  _isAuthorizedToken(rawTok) {
    const tok = String(rawTok || '').trim();
    if (!tok) return false;
    const st = this.store.getState();
    if (tok === st.hub.usb_token) return true;
    return Object.values(st.devices).some(d => d && d.token === tok);
  }

  _handleSync(req, body, res) {
    const st = this.store.getState();
    const token = String(req.headers['x-bg-token'] || '').trim();
    const devId = String(body.device_id || '').trim();
    const existing = st.devices[devId];
    const isUsb = token && token === st.hub.usb_token;

    if (!isUsb) {
      if (!existing || !token || existing.token !== token) {
        res.writeHead(401);
        res.end(JSON.stringify({ ok: false, error: 'UNAUTHORIZED_DEVICE' }));
        return;
      }
    }

    const result = this.store.recordSync(body, isUsb);
    const remoteIp = cleanRemoteIp(req.socket && req.socket.remoteAddress);
    if (remoteIp && remoteIp !== '127.0.0.1' && remoteIp !== '::1') {
      result.device.last_ip = remoteIp;
      this.store._save();
    }
    const lanIp = pickBestIpForRemote(remoteIp && remoteIp !== '127.0.0.1' ? remoteIp : null);
    const port = st.hub.port || 47830;
    const apkMeta = usbSync.getApkMeta(st.hub.custom_apk_path, st.hub.custom_apk_ver, st.hub.custom_apk_code);
    this.onEvent('device-synced', result);
    res.writeHead(200);
    res.end(JSON.stringify({
      ok: true,
      hub_id: st.hub.hub_id,
      hub_name: st.hub.hub_name,
      lan_url: (lanIp && lanIp !== '127.0.0.1') ? `http://${lanIp}:${port}` : '',
      token: result.device.token,
      policy: result.policy,
      remote_alert: result.remote_alert,
      pending_update_notify: !!result.pending_update_notify,
      latest_apk: apkMeta.available ? {
        available: true,
        versionName: apkMeta.versionName,
        versionCode: apkMeta.versionCode,
        sha256: apkMeta.sha256,
        size: apkMeta.size
      } : { available: false }
    }));
  }

  pushUdpToDevice(dev, payloadObj) {
    if (!dev || !dev.token) return false;
    try {
      const st = this.store.getState();
      const port = st.hub.port || 47830;
      const physNics = getLocalLanIps().filter(x => !x.virtual);
      const primaryIp = physNics.length ? physNics[0].ip : '';
      const msg = Buffer.from(JSON.stringify({
        device_id: dev.device_id,
        token: dev.token,
        lan_url: primaryIp ? `http://${primaryIp}:${port}` : undefined,
        ...payloadObj
      }), 'utf8');

      // Bind a UDP socket explicitly to EACH active physical LAN/Wi-Fi IP so Karing TUN (default route)
      // NEVER swallows local subnet broadcasts (192.168.1.255) or unicast phone wake-ups!
      const bindIps = physNics.length ? physNics.map(n => n.ip) : ['0.0.0.0'];
      for (const bindIp of bindIps) {
        const nic = physNics.find(n => n.ip === bindIp);
        const sock = dgram.createSocket('udp4');
        sock.on('error', () => { try { sock.close(); } catch (_) {} });
        sock.bind(0, bindIp, () => {
          try { sock.setBroadcast(true); } catch (_) {}
          const targets = new Set();
          if (dev.last_ip && dev.last_ip !== '127.0.0.1') targets.add(dev.last_ip);
          if (nic) targets.add(subnetBroadcast(nic.ip, nic.netmask));
          targets.add('255.255.255.255');
          let pending = targets.size;
          for (const tIp of targets) {
            sock.send(msg, 0, msg.length, PUSH_PORT, tIp, () => {
              pending -= 1;
              if (pending <= 0) { try { sock.close(); } catch (_) {} }
            });
          }
          setTimeout(() => { try { sock.close(); } catch (_) {} }, 1000);
        });
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  stop() {
    if (this._reconnectTimer) {
      clearInterval(this._reconnectTimer);
      this._reconnectTimer = null;
    }
    if (this.httpServer) try { this.httpServer.close(); } catch (_) {}
    if (this.udpServer) try { this.udpServer.close(); } catch (_) {}
  }
}

module.exports = { HubServer, getLocalLanIps, pickBestIpForRemote };
