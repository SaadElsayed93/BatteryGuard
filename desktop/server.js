const http = require('http');
const dgram = require('dgram');
const os = require('os');

const DISCOVERY_PORT = 47831;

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
          version: '1.3.0'
        }));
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
    this.onEvent('device-synced', result);
    res.writeHead(200);
    res.end(JSON.stringify({
      ok: true,
      hub_id: st.hub.hub_id,
      hub_name: st.hub.hub_name,
      token: result.device.token,
      policy: result.policy,
      remote_alert: result.remote_alert
    }));
  }

  stop() {
    if (this.httpServer) try { this.httpServer.close(); } catch (_) {}
    if (this.udpServer) try { this.udpServer.close(); } catch (_) {}
  }
}

module.exports = { HubServer, getLocalLanIps, pickBestIpForRemote };
