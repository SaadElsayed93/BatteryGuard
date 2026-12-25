const { app, BrowserWindow, ipcMain, Notification, dialog, shell } = require('electron');
const { execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const { HubStore } = require('./store');
const { HubServer, getLocalLanIps } = require('./server');
const { PcMonitor } = require('./pc_monitor');
const { MyWeSync } = require('./mywe_sync');
const usbSync = require('./usb_sync');

let mainWindow = null;
let store = null;
let server = null;
let pcMonitor = null;
let myWeSync = null;

function pushStateToRenderer() {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('hub-state-updated', getSnapshot());
  }
}

function getSnapshot() {
  const st = store.getState();
  return {
    ...st,
    app_version: app.getVersion(),
    lan_ips: getLocalLanIps(),
    ota_apk: usbSync.getApkMeta(st.hub.custom_apk_path, st.hub.custom_apk_ver, st.hub.custom_apk_code)
  };
}

function createWindow() {
  const iconPath = path.join(__dirname, 'assets', 'icon.ico');
  mainWindow = new BrowserWindow({
    width: 1280,
    height: 840,
    minWidth: 980,
    minHeight: 660,
    backgroundColor: '#0B0F17',
    title: `BatteryGuard Desktop Hub v${app.getVersion()}`,
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  mainWindow.on('closed', () => { mainWindow = null; });
}

app.whenReady().then(() => {
  const dataDir = path.join(app.getPath('userData'), 'hub');
  store = new HubStore(dataDir);
  server = new HubServer(store, (eventType, payload) => {
    pushStateToRenderer();
    if (eventType === 'device-synced' && payload && Array.isArray(payload.fired_alerts)) {
      for (const al of payload.fired_alerts) {
        if (Notification.isSupported()) {
          new Notification({ title: al.title, body: al.body }).show();
        }
      }
    }
    if (eventType === 'device-paired' && payload && payload.device) {
      if (Notification.isSupported()) {
        new Notification({
          title: 'BatteryGuard Desktop Hub',
          body: `تم ربط موبايل جديد: ${payload.device.alias}`
        }).show();
      }
    }
  });
  server.start();
  pcMonitor = new PcMonitor(store, (firedAlerts) => {
    pushStateToRenderer();
    if (Array.isArray(firedAlerts) && Notification.isSupported()) {
      for (const al of firedAlerts) {
        new Notification({ title: al.title, body: al.body }).show();
      }
    }
  });
  pcMonitor.start();
  myWeSync = new MyWeSync(store, () => pushStateToRenderer());
  myWeSync.start();
  createWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  if (myWeSync) myWeSync.stop();
  if (pcMonitor) pcMonitor.stop();
  if (server) server.stop();
  if (process.platform !== 'darwin') app.quit();
});

// IPC API
ipcMain.handle('get-state', () => getSnapshot());

ipcMain.handle('regenerate-pin', () => {
  const pin = store.regeneratePin();
  pushStateToRenderer();
  return { ok: true, pin };
});

ipcMain.handle('update-hub', (_, patch) => {
  store.updateHubSettings(patch || {});
  pushStateToRenderer();
  return { ok: true };
});

ipcMain.handle('update-household', (_, patch) => {
  store.updateHousehold(patch || {});
  pushStateToRenderer();
  return { ok: true };
});

ipcMain.handle('update-packages', (_, patch) => {
  store.updatePackages(patch || {});
  pushStateToRenderer();
  return { ok: true };
});

async function triggerUsbSyncAllConnected() {
  try {
    const st = store.getState();
    const list = await usbSync.listUsbDevices();
    if (!list.ok || !list.devices.length) return false;
    let pushed = false;
    for (const d of list.devices) {
      if (d.state === 'device') {
        try {
          await usbSync.syncUsbDevice(d.serial, st.hub.port || 47830, st.hub.usb_token);
          pushed = true;
        } catch (_) {}
      }
    }
    return pushed;
  } catch (_) {
    return false;
  }
}

ipcMain.handle('update-device-policy', async (_, { deviceId, patch }) => {
  const dev = store.updateDevicePolicy(deviceId, patch || {});
  pushStateToRenderer();
  if (dev && !dev.is_pc) {
    if (server) server.pushUdpToDevice(dev, { type: 'SYNC_NOW' });
    triggerUsbSyncAllConnected().catch(() => {});
  }
  return { ok: !!dev, device: dev };
});

ipcMain.handle('send-remote-alert', async (_, { deviceId, title, message }) => {
  const res = store.queueRemoteAlert(deviceId, title, message);
  pushStateToRenderer();
  if (!res) return { ok: false };
  let sentWifi = false;
  let sentUsb = false;
  if (server && res.device && !res.device.is_pc) {
    sentWifi = server.pushUdpToDevice(res.device, {
      type: 'REMOTE_ALERT',
      id: res.alert.id,
      title: res.alert.title,
      message: res.alert.message
    });
    sentUsb = await triggerUsbSyncAllConnected();
  }
  return { ok: true, sentWifi, sentUsb };
});

ipcMain.handle('remove-device', (_, deviceId) => {
  const ok = store.removeDevice(deviceId);
  pushStateToRenderer();
  return { ok };
});

ipcMain.handle('clear-alerts', () => {
  store.clearAlerts();
  pushStateToRenderer();
  return { ok: true };
});

ipcMain.handle('usb-list', async () => {
  return await usbSync.listUsbDevices();
});

ipcMain.handle('usb-sync', async (_, serial) => {
  try {
    const st = store.getState();
    await usbSync.syncUsbDevice(serial, st.hub.port || 47830, st.hub.usb_token);
    return { ok: true };
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('usb-install-apk', async (_, serial) => {
  try {
    const r = await usbSync.installApkToDevice(serial);
    return r;
  } catch (e) {
    return { ok: false, error: e.message };
  }
});

ipcMain.handle('export-report', async (_, fmt) => {
  const st = store.getState();
  const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
  const isCsv = fmt === 'csv';
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export BatteryGuard Hub Report',
    defaultPath: `BatteryGuard_Hub_${stamp}.${isCsv ? 'csv' : 'json'}`,
    filters: isCsv ? [{ name: 'CSV', extensions: ['csv'] }] : [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false, canceled: true };

  if (isCsv) {
    const rows = ['device_id,alias,owner,brand,model,last_seen,battery_pct,today_wifi_mb,today_mob_mb,month_wifi_gb,month_mob_gb'];
    for (const d of Object.values(st.devices)) {
      const t = (d.network && d.network.today) || {};
      const m = (d.network && d.network.month) || {};
      const b = d.battery || {};
      const esc = v => `"${String(v == null ? '' : v).replace(/"/g, '""')}"`;
      rows.push([
        esc(d.device_id), esc(d.alias), esc(d.owner), esc(d.brand), esc(d.model),
        esc(new Date(d.last_seen || 0).toISOString()),
        b.level || 0,
        ((t.wifi_total || 0) / 1048576).toFixed(1),
        ((t.mob_total || 0) / 1048576).toFixed(1),
        ((m.wifi_total || 0) / 1073741824).toFixed(3),
        ((m.mob_total || 0) / 1073741824).toFixed(3)
      ].join(','));
    }
    fs.writeFileSync(filePath, '\uFEFF' + rows.join('\n'), 'utf8');
  } else {
    fs.writeFileSync(filePath, JSON.stringify(st, null, 2), 'utf8');
  }
  return { ok: true, filePath };
});

ipcMain.handle('open-external', (_, url) => {
  if (typeof url === 'string' && (url.startsWith('https://') || url.startsWith('http://'))) {
    shell.openExternal(url);
  }
});

ipcMain.handle('check-firewall', () => {
  return new Promise(resolve => {
    execFile('netsh', ['advfirewall', 'firewall', 'show', 'rule', 'name=BatteryGuard Hub TCP'], { windowsHide: true }, (err, stdout) => {
      resolve({ ok: !err && /BatteryGuard Hub TCP/i.test(stdout || '') });
    });
  });
});

ipcMain.handle('setup-firewall', () => {
  return new Promise(resolve => {
    const port = store.getState().hub.port || 47830;
    const script = [
      `netsh advfirewall firewall delete rule name="BatteryGuard Hub TCP"`,
      `netsh advfirewall firewall delete rule name="BatteryGuard Hub UDP"`,
      `netsh advfirewall firewall add rule name="BatteryGuard Hub TCP" dir=in action=allow protocol=TCP localport=${port} profile=any remoteip=localsubnet`,
      `netsh advfirewall firewall add rule name="BatteryGuard Hub UDP" dir=in action=allow protocol=UDP localport=47831 profile=any remoteip=localsubnet`
    ].join(' & ');
    const ps = `Start-Process cmd.exe -Verb RunAs -Wait -ArgumentList '/c','${script}'`;
    execFile('powershell', ['-NoProfile', '-Command', ps], { windowsHide: true, timeout: 45000 }, err => {
      if (err) resolve({ ok: false, error: err.message });
      else resolve({ ok: true });
    });
  });
});

ipcMain.handle('sync-all-devices', async () => {
  const st = store.getState();
  const phones = Object.values(st.devices).filter(d => d && !d.is_pc);
  let count = 0;
  for (const dev of phones) {
    if (server && server.pushUdpToDevice(dev, { type: 'SYNC_NOW' })) {
      count++;
    }
  }
  if (pcMonitor) pcMonitor.pollOnce().catch(() => {});
  triggerUsbSyncAllConnected().catch(() => {});
  return { ok: true, count };
});

ipcMain.handle('ota-pick-apk', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'اختر ملف BatteryGuard.apk للتوزيع اللاسلكي',
    filters: [{ name: 'Android APK', extensions: ['apk'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths || !filePaths.length) return { ok: false, canceled: true };
  const chosen = filePaths[0];
  const st = store.getState();
  const curMeta = usbSync.getApkMeta(st.hub.custom_apk_path, st.hub.custom_apk_ver, st.hub.custom_apk_code);
  const nextCode = Math.max((curMeta.versionCode || 6) + 1, 7);
  store.updateHubSettings({
    custom_apk_path: chosen,
    custom_apk_ver: path.basename(chosen, '.apk'),
    custom_apk_code: nextCode
  });
  pushStateToRenderer();
  return { ok: true, meta: usbSync.getApkMeta(chosen, path.basename(chosen, '.apk'), nextCode) };
});

ipcMain.handle('ota-push', async (_, deviceId) => {
  const st = store.getState();
  const meta = usbSync.getApkMeta(st.hub.custom_apk_path, st.hub.custom_apk_ver, st.hub.custom_apk_code);
  if (!meta.available) return { ok: false, error: 'APK_NOT_FOUND' };

  const ips = getLocalLanIps();
  const primaryIp = ips.length ? ips[0].ip : '';
  const port = st.hub.port || 47830;
  const lanUrl = primaryIp ? `http://${primaryIp}:${port}` : '';

  const targets = deviceId
    ? [st.devices[deviceId]].filter(d => d && !d.is_pc)
    : Object.values(st.devices).filter(d => d && !d.is_pc);

  let count = 0;
  for (const dev of targets) {
    dev.pending_update_notify = true;
    if (server) {
      server.pushUdpToDevice(dev, {
        type: 'APP_UPDATE',
        force: true,
        lan_url: lanUrl,
        versionName: meta.versionName,
        versionCode: meta.versionCode,
        sha256: meta.sha256,
        size: meta.size
      });
    }
    count++;
  }
  store._save();
  // Also trigger immediate USB sync if a phone is plugged in via cable!
  const sentUsb = await triggerUsbSyncAllConnected();
  pushStateToRenderer();
  return { ok: true, count, sentUsb, versionName: meta.versionName, versionCode: meta.versionCode };
});

ipcMain.handle('pc-probe-start', async () => {
  if (!pcMonitor || !pcMonitor.deep) return { ok: false, error: 'PC monitor unavailable' };
  const res = await pcMonitor.deep.startElevatedProbe();
  pushStateToRenderer();
  return res;
});

ipcMain.handle('pc-probe-stop', async () => {
  if (!pcMonitor || !pcMonitor.deep) return { ok: false };
  const res = await pcMonitor.deep.stopProbe();
  pushStateToRenderer();
  return res;
});

ipcMain.handle('pc-probe-autostart', async (_, enable) => {
  if (!pcMonitor || !pcMonitor.deep) return { ok: false };
  const res = await pcMonitor.deep.setAutoStartTask(!!enable);
  pushStateToRenderer();
  return res;
});

ipcMain.handle('mywe-open', () => {
  if (!myWeSync) return { ok: false };
  return myWeSync.openWindow(mainWindow);
});

ipcMain.handle('mywe-extract', async () => {
  if (!myWeSync) return { ok: false, reason: 'UNAVAILABLE' };
  const res = await myWeSync.extractFromOpenWindow();
  pushStateToRenderer();
  return res;
});

ipcMain.handle('mywe-save-creds', (_, { serviceNumber, password }) => {
  if (!myWeSync) return { ok: false };
  return myWeSync.saveCredentials(serviceNumber, password);
});

ipcMain.handle('mywe-sync-now', async () => {
  if (!myWeSync) return { ok: false };
  return await myWeSync.tryBackgroundAutoSync(true);
});
