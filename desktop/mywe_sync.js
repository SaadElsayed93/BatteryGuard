const { BrowserWindow } = require('electron');

const MYWE_URL = 'https://my.te.eg';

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

  // Split visible text into blocks/cards by scanning DOM elements that look like package cards
  const blocks = [];
  const els = document.querySelectorAll('div, section, article, li, mat-card, .card');
  for (const el of els) {
    const t = (el.innerText || '').trim();
    if (!t || t.length < 15 || t.length > 700) continue;
    if (/(gb|جيجا|جيجابايت)/i.test(t) && /(ps|playstation|gaming|بلايستيشن|الأساسية|الاساسية|super|mega|space|ultra|we space|الإنترنت المنزلي|الانترنت المنزلي|main|basic)/i.test(t)) {
      blocks.push(t);
    }
  }
  // Prefer smaller, more specific card blocks first
  blocks.sort((a, b) => a.length - b.length);

  function extractGbFromBlock(blk) {
    // Look for explicit "Remaining / المتبقي: X.XX GB" first
    let m = blk.match(/(?:remaining|left|المتبقي|المتبقية|باقي)[^0-9]{0,25}([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)?/i);
    if (m) return parseFloat(m[1]);
    // Or "X.XX GB remaining / متبقي"
    m = blk.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)\\s*(?:remaining|left|متبقي|متبقية)/i);
    if (m) return parseFloat(m[1]);
    // Or "X.XX / YYY GB" (usually remaining / total on My WE!)
    m = blk.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا)?\\s*(?:\\/|من|of)\\s*([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)/i);
    if (m) return parseFloat(m[1]);
    // Fallback: first GB number in the card
    m = blk.match(/([0-9]+(?:\\.[0-9]+)?)\\s*(?:gb|جيجا|جيجابايت)/i);
    if (m) return parseFloat(m[1]);
    return null;
  }

  function extractDateFromBlock(blk) {
    // Match DD-MM-YYYY, DD/MM/YYYY, or YYYY-MM-DD
    let m = blk.match(/(\\d{4})[-\\/](\\d{1,2})[-\\/](\\d{1,2})/);
    if (m) return m[1] + '-' + m[2].padStart(2, '0') + '-' + m[3].padStart(2, '0');
    m = blk.match(/(\\d{1,2})[-\\/](\\d{1,2})[-\\/](\\d{4})/);
    if (m) return m[3] + '-' + m[2].padStart(2, '0') + '-' + m[1].padStart(2, '0');
    return null;
  }

  let psRem = null, psDate = null, psRaw = '';
  let directRem = null, directDate = null, directRaw = '';

  const PS_RE = /(\\bps\\b|playstation|play\\s*station|gaming|بلاي\\s*ستيشن|ألعاب|العاب)/i;
  const MAIN_RE = /(الباقة الأساسية|الباقه الاساسيه|الأساسية|الاساسية|we\\s*space|super|mega|ultra|max|الإنترنت المنزلي|الانترنت المنزلي|main\\s*quota|basic)/i;

  for (const blk of blocks) {
    const isPs = PS_RE.test(blk);
    const isMain = MAIN_RE.test(blk);
    if (isPs && !isMain && psRem === null) {
      const g = extractGbFromBlock(blk);
      if (g !== null && g >= 0 && g <= 10000) {
        psRem = g;
        psDate = extractDateFromBlock(blk);
        psRaw = blk.slice(0, 140);
      }
    } else if (isMain && !isPs && directRem === null) {
      const g = extractGbFromBlock(blk);
      if (g !== null && g >= 0 && g <= 10000) {
        directRem = g;
        directDate = extractDateFromBlock(blk);
        directRaw = blk.slice(0, 140);
      }
    }
    if (psRem !== null && directRem !== null) break;
  }

  // Fallback: if neither separated card found, check if we're on the Home page (combined total)
  if (psRem === null && directRem === null) {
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

    const patch = {};
    if (res.direct_remaining_gb != null && !isNaN(res.direct_remaining_gb)) {
      const dir = (st.packages && st.packages.direct) || { quota_gb: 150, start_date: today };
      const trackedGb = calcTrackedBytes(dir, 'direct') / 1073741824;
      const quotaGb = Number(dir.quota_gb) || 150;
      const initGb = Number((quotaGb - res.direct_remaining_gb - trackedGb).toFixed(4));
      patch.direct = {
        initial_used_gb: initGb,
        calibrated_at: Date.now(),
        mywe_last_rem_gb: res.direct_remaining_gb
      };
    }
    if (res.ps_remaining_gb != null && !isNaN(res.ps_remaining_gb)) {
      const cfg = (st.packages && st.packages.config) || { quota_gb: 150, start_date: today };
      const trackedGb = calcTrackedBytes(cfg, 'config') / 1073741824;
      const quotaGb = Number(cfg.quota_gb) || 150;
      const initGb = Number((quotaGb - res.ps_remaining_gb - trackedGb).toFixed(4));
      patch.config = {
        initial_used_gb: initGb,
        calibrated_at: Date.now(),
        mywe_last_rem_gb: res.ps_remaining_gb
      };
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
