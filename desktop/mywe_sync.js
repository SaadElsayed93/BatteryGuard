const { BrowserWindow } = require('electron');

const MYWE_URL = 'https://my.te.eg/echannel/#/overview';

// Read-only DOM parser executed inside the visible My WE Usage page
// Extracts PS (Config) and Main/Basic (Direct) remaining GB + renewal dates
const EXTRACT_SCRIPT = `
(() => {
  const text = (document.body && document.body.innerText) ? document.body.innerText : '';
  const url = location.href || '';
  const lower = text.toLowerCase();

  // Detect if still on login page
  const isLogin = /login|sign in|تسجيل الدخول|كلمة المرور|رقم الخدمة/i.test(text) && !/remaining|المتبقي|المتبقية|استهلاك|usage|gb|جيجا/i.test(text);
  if (isLogin) return { ok: false, reason: 'LOGIN_REQUIRED', url };

  // Read the big summary circle: "217.49 Remaining"
  let circleRemaining = null;
  const cm = text.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا)?\\s*(?:\\n|\\s)+(?:remaining|المتبقي|المتبقية)/i);
  if (cm) circleRemaining = parseFloat(cm[1]);

  // Scan ALL blocks (including hidden carousel slides via textContent)
  const blocks = [];
  const els = document.querySelectorAll('div, section, article, li, mat-card, .card');
  for (const el of els) {
    const t = (el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (!t || t.length < 10 || t.length > 400) continue;
    if (/(gb|جيجا|جيجابايت)/i.test(t) && /(ps|playstation|gaming|بلايستيشن|الأساسية|الاساسية|super|mega|space|ultra|main\\s*quota|basic)/i.test(t)) {
      blocks.push(t);
    }
  }
  blocks.sort((a, b) => a.length - b.length);

  function extractGbFromBlock(blk) {
    // Prefer "75.29 GB / 150 GB" (My WE Usage bar format: Remaining / Total!)
    let m = blk.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا)?\\s*(?:\\/|من|of)\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)/i);
    if (m) return parseFloat(m[1]);
    m = blk.match(/(?:remaining|left|المتبقي|المتبقية|باقي)[^0-9]{0,25}([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)?/i);
    if (m) return parseFloat(m[1]);
    m = blk.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)\\s*(?:remaining|left|متبقي|متبقية)/i);
    if (m) return parseFloat(m[1]);
    return null;
  }

  function extractDateFromBlock(blk) {
    let m = blk.match(/(\\d{4})[-\\/](\\d{1,2})[-\\/](\\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = blk.match(/(\\d{1,2})[-\\/](\\d{1,2})[-\\/](\\d{4})/);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return null;
  }

  let psRem = null, psDate = null, psRaw = '';
  let directRem = null, directDate = null, directRaw = '';

  const PS_RE = /(\\bps\\b|playstation|play\\s*station|gaming|بلاي\\s*ستيشن|ألعاب|العاب)/i;
  const MAIN_RE = /(main\\s*quota|main\\s*plan|current\\s*plan|الباقة الأساسية|الباقة الاساسية|الباقه الاساسيه|الأساسية|الاساسية|we\\s*space|super|سوبر|mega|ميجا|ultra|max|الإنترنت المنزلي|الانترنت المنزلي|basic)/i;
  const IGNORE_ADDON_RE = /(router|راوتر|premium|watch\\s*it|shahid|شاهد|jawwy|anghami)/i;

  for (const blk of blocks) {
    const isPs = PS_RE.test(blk);
    const isMain = MAIN_RE.test(blk);
    if (isPs && !isMain) {
      const g = extractGbFromBlock(blk);
      // Prefer active (non-zero / largest) PS bar over old depleted 0 GB PS bars!
      if (g !== null && g >= 0 && g <= 10000 && (psRem === null || g > psRem)) {
        psRem = g;
        psDate = extractDateFromBlock(blk) || psDate;
        psRaw = blk.slice(0, 140);
      }
    } else if (isMain && !isPs) {
      const g = extractGbFromBlock(blk);
      if (g !== null && g >= 0 && g <= 10000 && (directRem === null || g > directRem)) {
        directRem = g;
        directDate = extractDateFromBlock(blk) || directDate;
        directRaw = blk.slice(0, 140);
      }
    }
  }

  // Smart Carousel Math Fallback:
  // If My WE hid one slide (e.g. Slide 2 only shows Main Quota 142.2 + old PS 0 GB, while Circle = 217.49):
  // active PS = Circle (217.49) - Main Quota (142.2) = 75.29 GB!
  if (circleRemaining !== null && circleRemaining > 0) {
    if (directRem !== null && (psRem === null || psRem === 0) && circleRemaining > directRem + 0.05) {
      psRem = Number((circleRemaining - directRem).toFixed(2));
    } else if (psRem !== null && (directRem === null || directRem === 0) && circleRemaining > psRem + 0.05) {
      directRem = Number((circleRemaining - psRem).toFixed(2));
    }
  }

  // Also scan for Renewal Date blocks — sort SMALLEST card first so inner cards match before outer wrappers!
  const dateBlocks = [];
  for (const el of els) {
    const t = (el.textContent || '').replace(/\\s+/g, ' ').trim();
    if (!t || t.length < 15 || t.length > 500) continue;
    if (!/(renew|expir|تجديد|انتهاء|تنتهي|ينتهي|valid)/i.test(t)) continue;
    dateBlocks.push(t);
  }
  dateBlocks.sort((a, b) => a.length - b.length);
  for (const t of dateBlocks) {
    if (IGNORE_ADDON_RE.test(t) && !PS_RE.test(t) && !MAIN_RE.test(t)) continue;
    const dt = extractDateFromBlock(t);
    if (!dt) continue;
    const isPs = PS_RE.test(t);
    const isMain = MAIN_RE.test(t);
    if (isPs && !isMain && !psDate) psDate = dt;
    else if (isMain && !isPs && !directDate) directDate = dt;
    if (psDate && directDate) break;
  }

  // Fallback: if neither separated card nor date found, check if we're on another page
  if (psRem === null && directRem === null && !psDate && !directDate) {
    const totMatch = text.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)/i);
    return {
      ok: false,
      reason: 'OPEN_USAGE_TAB',
      url,
      combined_gb: totMatch ? parseFloat(totMatch[1]) : null
    };
  }

  return {
    ok: true,
    url,
    ps_remaining_gb: psRem,
    ps_renewal_date: psDate,
    direct_remaining_gb: directRem,
    direct_renewal_date: directDate,
    ps_raw: psRaw,
    direct_raw: directRaw
  };
})()
`;

class MyWeSync {
  constructor(store, onUpdated) {
    this.store = store;
    this.onUpdated = onUpdated || (() => {});
    this.win = null;
    this.dailyTimer = null;
  }

  start() {
    // Check once a day if user enabled daily My WE auto-sync
    this.dailyTimer = setInterval(() => this.tryBackgroundAutoSync(), 6 * 3600 * 1000);
    setTimeout(() => this.tryBackgroundAutoSync(), 45000);
  }

  stop() {
    if (this.dailyTimer) {
      clearInterval(this.dailyTimer);
      this.dailyTimer = null;
    }
    if (this.win && !this.win.isDestroyed()) {
      try { this.win.close(); } catch (_) {}
      this.win = null;
    }
  }

  openWindow(parentWin) {
    if (this.win && !this.win.isDestroyed()) {
      this.win.show();
      this.win.focus();
      return { ok: true, alreadyOpen: true };
    }
    this.win = new BrowserWindow({
      width: 1100,
      height: 760,
      parent: parentWin || undefined,
      title: 'My WE — افتح تابة الاستهلاك ثم اضغط سحب الرصيد في BatteryGuard',
      autoHideMenuBar: true,
      webPreferences: {
        partition: 'persist:mywe',
        contextIsolation: true,
        nodeIntegration: false
      }
    });
    this.win.loadURL(MYWE_URL);
    this.win.on('closed', () => { this.win = null; });
    return { ok: true };
  }

  async extractFromOpenWindow() {
    if (!this.win || this.win.isDestroyed()) {
      return { ok: false, reason: 'WINDOW_CLOSED' };
    }
    try {
      const res = await this.win.webContents.executeJavaScript(EXTRACT_SCRIPT, true);
      if (res && res.ok) {
        this._applyExtracted(res);
      }
      return res || { ok: false, reason: 'PARSE_FAILED' };
    } catch (e) {
      return { ok: false, reason: e.message || 'EXEC_ERROR' };
    }
  }

  _applyExtracted(res) {
    const st = this.store.getState();
    const devs = Object.values(st.devices || {});
    const today = (() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();

    const calcTrackedBytes = (pkg, kind) => {
      const start = (pkg && pkg.start_date) || today;
      let sum = 0;
      for (const dev of devs) {
        for (const [dk, row] of Object.entries(dev.daily_ledger || {})) {
          if (dk < start || dk > today) continue;
          if (kind === 'config') sum += row.vpn || 0;
          else sum += (pkg && pkg.include_vpn) ? (row.wifi || 0) : (row.direct || 0);
        }
      }
      return sum;
    };

    const subDays = (isoDate, days) => {
      try {
        const [y, m, d] = isoDate.split('-').map(Number);
        const dt = new Date(y, m - 1, d);
        dt.setDate(dt.getDate() - days);
        return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
      } catch (_) { return null; }
    };

    const appendHistory = (prevArr, remGb) => {
      const list = Array.isArray(prevArr) ? [...prevArr] : [];
      const now = Date.now();
      const last = list[list.length - 1];
      if (!last || (now - last.ts) > 30 * 60 * 1000 || Math.abs(last.rem_gb - remGb) >= 0.05) {
        list.push({ ts: now, day: today, rem_gb: remGb });
      }
      return list.slice(-30);
    };

    const patch = {};
    if (res.direct_remaining_gb != null && !isNaN(res.direct_remaining_gb)) {
      const dir = (st.packages && st.packages.direct) || { quota_gb: 150, duration_days: 30, start_date: today };
      const dur = Number(dir.duration_days) || 30;
      const newStart = res.direct_renewal_date ? (subDays(res.direct_renewal_date, dur) || dir.start_date) : dir.start_date;
      const dirForCalc = { ...dir, start_date: newStart };
      const trackedGb = calcTrackedBytes(dirForCalc, 'direct') / 1073741824;
      const quotaGb = Number(dir.quota_gb) || 150;
      const initGb = Number((quotaGb - res.direct_remaining_gb - trackedGb).toFixed(4));
      patch.direct = {
        start_date: newStart,
        initial_used_gb: initGb,
        calibrated_at: Date.now(),
        mywe_last_rem_gb: res.direct_remaining_gb,
        mywe_renewal_date: res.direct_renewal_date || dir.mywe_renewal_date || null,
        mywe_history: appendHistory(dir.mywe_history, res.direct_remaining_gb)
      };
    } else if (res.direct_renewal_date) {
      const dir = (st.packages && st.packages.direct) || { duration_days: 30, start_date: today };
      const dur = Number(dir.duration_days) || 30;
      const newStart = subDays(res.direct_renewal_date, dur);
      if (newStart) patch.direct = { start_date: newStart, mywe_renewal_date: res.direct_renewal_date };
    }

    if (res.ps_remaining_gb != null && !isNaN(res.ps_remaining_gb)) {
      const cfg = (st.packages && st.packages.config) || { quota_gb: 150, duration_days: 30, start_date: today };
      const dur = Number(cfg.duration_days) || 30;
      const newStart = res.ps_renewal_date ? (subDays(res.ps_renewal_date, dur) || cfg.start_date) : cfg.start_date;
      const cfgForCalc = { ...cfg, start_date: newStart };
      const trackedGb = calcTrackedBytes(cfgForCalc, 'config') / 1073741824;
      const quotaGb = Number(cfg.quota_gb) || 150;
      const initGb = Number((quotaGb - res.ps_remaining_gb - trackedGb).toFixed(4));
      patch.config = {
        start_date: newStart,
        initial_used_gb: initGb,
        calibrated_at: Date.now(),
        mywe_last_rem_gb: res.ps_remaining_gb,
        mywe_renewal_date: res.ps_renewal_date || cfg.mywe_renewal_date || null,
        mywe_history: appendHistory(cfg.mywe_history, res.ps_remaining_gb)
      };
    } else if (res.ps_renewal_date) {
      const cfg = (st.packages && st.packages.config) || { duration_days: 30, start_date: today };
      const dur = Number(cfg.duration_days) || 30;
      const newStart = subDays(res.ps_renewal_date, dur);
      if (newStart) patch.config = { start_date: newStart, mywe_renewal_date: res.ps_renewal_date };
    }

    if (Object.keys(patch).length) {
      this.store.updatePackages(patch);
      this.store.updateHubSettings({
        mywe_last_sync: Date.now(),
        mywe_last_status: 'OK',
        mywe_last_url: res.url || ''
      });
      this.onUpdated();
    }
  }

  async tryBackgroundAutoSync() {
    const st = this.store.getState();
    if (!st.hub || !st.hub.mywe_auto_sync) return;
    const lastSync = st.hub.mywe_last_sync || 0;
    if (Date.now() - lastSync < 20 * 3600 * 1000) return; // at most once per ~20h
    const targetUrl = st.hub.mywe_last_url || MYWE_URL;

    let bgWin = null;
    try {
      bgWin = new BrowserWindow({
        width: 1024,
        height: 700,
        show: false,
        webPreferences: {
          partition: 'persist:mywe',
          contextIsolation: true,
          nodeIntegration: false
        }
      });
      await bgWin.loadURL(targetUrl);
      await new Promise(r => setTimeout(r, 6000));
      const res = await bgWin.webContents.executeJavaScript(EXTRACT_SCRIPT, true);
      if (res && res.ok) {
        this._applyExtracted(res);
      } else {
        this.store.updateHubSettings({
          mywe_last_status: (res && res.reason) || 'LOGIN_REQUIRED'
        });
        this.onUpdated();
      }
    } catch (_) {
    } finally {
      if (bgWin && !bgWin.isDestroyed()) {
        try { bgWin.close(); } catch (_) {}
      }
    }
  }
}

module.exports = { MyWeSync };
