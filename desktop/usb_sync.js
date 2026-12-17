const { execFile } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

function findAdb() {
  const root = path.resolve(__dirname, '..');
  const resBase = process.resourcesPath || '';
  const candidates = [
    resBase ? path.join(resBase, 'platform-tools', 'adb.exe') : '',
    path.join(root, '.local_tools', 'platform-tools', 'adb.exe'),
    path.join(root, '.local_tools', 'platform-tools', 'adb'),
    path.join(root, 'platform-tools', 'adb.exe'),
    'adb'
  ].filter(Boolean);
  for (const c of candidates) {
    if (c === 'adb') return 'adb';
    if (fs.existsSync(c)) return c;
  }
  return 'adb';
}

function findApk() {
  const root = path.resolve(__dirname, '..');
  const resBase = process.resourcesPath || '';
  const candidates = [
    resBase ? path.join(resBase, 'BatteryGuard.apk') : '',
    path.join(root, 'dist', 'BatteryGuard.apk'),
    path.join(root, 'build', 'BatteryGuard.apk')
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

function runAdb(args, timeoutMs = 15000) {
  return new Promise((resolve, reject) => {
    const adb = findAdb();
    execFile(adb, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      if (err) {
        reject(new Error((stderr || stdout || err.message || 'ADB error').trim()));
      } else {
        resolve((stdout || '').trim());
      }
    });
  });
}

async function listUsbDevices() {
  try {
    const out = await runAdb(['devices', '-l'], 6000);
    const lines = out.split(/\r?\n/).slice(1);
    const devices = [];
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const parts = trimmed.split(/\s+/);
      const serial = parts[0];
      const state = parts[1] || 'unknown';
      const modelMatch = trimmed.match(/model:([^\s]+)/);
      const devMatch = trimmed.match(/device:([^\s]+)/);
      devices.push({
        serial,
        state,
        model: modelMatch ? modelMatch[1].replace(/_/g, ' ') : (devMatch ? devMatch[1] : serial)
      });
    }
    return { ok: true, adb: findAdb(), apk_ready: !!findApk(), devices };
  } catch (e) {
    return { ok: false, error: e.message, devices: [] };
  }
}

async function syncUsbDevice(serial, port, usbToken) {
  await runAdb(['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], 8000);
  // Ensure BatteryMonitorService / package can receive broadcast
  await runAdb([
    '-s', serial, 'shell', 'am', 'broadcast',
    '-a', 'com.sa3d.batteryguard.ACTION_SYNC_NOW',
    '-n', 'com.sa3d.batteryguard/.SyncReceiver',
    '--es', 'server_url', `http://127.0.0.1:${port}`,
    '--es', 'usb_token', usbToken
  ], 10000);
  return { ok: true };
}

async function installApkToDevice(serial) {
  const apk = findApk();
  if (!apk) throw new Error('dist/BatteryGuard.apk not found. Run python build.py first.');
  await runAdb(['-s', serial, 'install', '-r', '-g', apk], 45000);
  const pkg = 'com.sa3d.batteryguard';
  try { await runAdb(['-s', serial, 'shell', 'appops', 'set', pkg, 'GET_USAGE_STATS', 'allow'], 6000); } catch (_) {}
  try { await runAdb(['-s', serial, 'shell', 'appops', 'set', pkg, 'RUN_ANY_IN_BACKGROUND', 'allow'], 6000); } catch (_) {}
  try { await runAdb(['-s', serial, 'shell', 'dumpsys', 'deviceidle', 'whitelist', `+${pkg}`], 6000); } catch (_) {}
  try { await runAdb(['-s', serial, 'shell', 'am', 'start', '-n', `${pkg}/.MainActivity`], 6000); } catch (_) {}
  return { ok: true, apk };
}

function getApkMeta(customApkPath, customVerName, customVerCode) {
  const apkPath = (customApkPath && fs.existsSync(customApkPath)) ? customApkPath : findApk();
  if (!apkPath || !fs.existsSync(apkPath)) {
    return { available: false };
  }
  const stat = fs.statSync(apkPath);
  const sha256 = crypto.createHash('sha256').update(fs.readFileSync(apkPath)).digest('hex');

  let versionName = customVerName || '1.4';
  let versionCode = Number(customVerCode) || 6;
  const metaPath = path.join(path.dirname(apkPath), 'apk_meta.json');
  if (!customApkPath && fs.existsSync(metaPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (m.versionName) versionName = String(m.versionName);
      if (m.versionCode) versionCode = Number(m.versionCode);
    } catch (_) {}
  } else if (customApkPath && fs.existsSync(metaPath)) {
    try {
      const m = JSON.parse(fs.readFileSync(metaPath, 'utf8'));
      if (m.sha256 === sha256) {
        if (m.versionName) versionName = String(m.versionName);
        if (m.versionCode) versionCode = Number(m.versionCode);
      }
    } catch (_) {}
  }
  return {
    available: true,
    path: apkPath,
    size: stat.size,
    sha256,
    versionName,
    versionCode
  };
}

module.exports = { listUsbDevices, syncUsbDevice, installApkToDevice, findAdb, findApk, getApkMeta };
