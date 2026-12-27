/* MV3 service worker: sole owner of the persistent local lexicon, online fallback, badging and shortcuts. */
importScripts('lib/dictionary.js', 'lib/lexicon.js', 'lib/md5.js', 'lib/translator.js');

const DEFAULT_CONFIG = {
  mode: 'auto',
  provider: 'mymemory',
  endpoint: '',
  apiKey: '',
  appId: '',
  appSecret: '',
  targetLang: 'zh-CN',
  autoTranslate: true,
  translateAttributes: true,
  blacklist: ''
};
const AUTO_TRANSLATE_MIGRATION = 'en_translator_auto_translate_v2';

async function readBaiduInf() {
  try {
    const res = await fetch(chrome.runtime.getURL('baidu.inf'), { cache: 'no-store' });
    if (!res.ok) return {};
    const out = {};
    let section = '';
    for (const line of (await res.text()).split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith('#') || s.startsWith(';')) continue;
      const sec = s.match(/^\[([^\]]+)\]$/);
      if (sec) { section = sec[1].trim().toLowerCase(); continue; }
      if (section && section !== 'baidu') continue;
      const kv = s.match(/^([A-Za-z0-9_.-]+)\s*=\s*(.*)$/);
      if (kv) out[kv[1].trim().toLowerCase()] = kv[2].trim().replace(/^["']|["']$/g, '');
    }
    const appId = out.appid || out.app_id || '';
    const appSecret = out.appsecret || out.app_secret || out.secret || '';
    return { appId, appSecret, active: !!(appId && appSecret) };
  } catch (_) { return { appId: '', appSecret: '', active: false }; }
}

function applyBaiduInf(config, inf) {
  // baidu.inf takes precedence when filled; otherwise fall back to popup-saved config
  if (inf.appId) config.appId = inf.appId;
  if (inf.appSecret) config.appSecret = inf.appSecret;
  config.baiduInf = inf.active;
  return config;
}

async function initEngine() {
  const saved = await chrome.storage.local.get(['config', EnglishLocalLexicon.STORAGE_KEY, AUTO_TRANSLATE_MIGRATION]);
  const config = applyBaiduInf(Object.assign({}, DEFAULT_CONFIG, saved.config || {}), await readBaiduInf());
  // One-time upgrade: enable auto-translate on page load/refresh for existing installs,
  // while preserving the user's explicit choice afterwards.
  if (!saved[AUTO_TRANSLATE_MIGRATION]) {
    config.autoTranslate = true;
    await chrome.storage.local.set({ config, [AUTO_TRANSLATE_MIGRATION]: 2 });
  }
  const cachedLexicon = saved[EnglishLocalLexicon.STORAGE_KEY] || null;
  return new EnglishTranslatorEngine.TranslationEngine({
    config,
    storage: {
      get: () => cachedLexicon,
      set: (key, value) => chrome.storage.local.set({ [key]: value })
    }
  });
}

let enginePromise = initEngine();

async function setBadge(tabId, active) {
  try {
    await chrome.action.setBadgeText({ tabId, text: active ? '译' : '' });
    await chrome.action.setBadgeBackgroundColor({ tabId, color: active ? '#2563eb' : '#64748b' });
  } catch (_) { /* tab already closed */ }
}

chrome.runtime.onInstalled.addListener(async () => {
  await chrome.storage.local.set({ config: DEFAULT_CONFIG });
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return false;

  if (message.type === 'BACKGROUND_TRANSLATE') {
    enginePromise.then(engine => engine.translate(message.text))
      .then(result => sendResponse({ ok: true, result }))
      .catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true;
  }

  if (message.type === 'BACKGROUND_TRANSLATE_BATCH') {
    enginePromise.then(engine => engine.translateBatch(message.texts))
      .then(results => sendResponse({ ok: true, results }))
      .catch(err => sendResponse({ ok: false, error: String(err && err.message || err) }));
    return true;
  }

  if (message.type === 'LEXICON_STATS') {
    enginePromise.then(engine => sendResponse({ ok: true, stats: engine.getLexiconStats() }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'CLEAR_LEARNED' || message.type === 'CLEAR_CACHE') {
    enginePromise.then(engine => { engine.clearLearned(); sendResponse({ ok: true }); })
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'EXPORT_LEXICON') {
    enginePromise.then(engine => sendResponse({ ok: true, data: engine.lexicon.exportData() }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'IMPORT_LEXICON') {
    enginePromise.then(engine => sendResponse({ ok: true, added: engine.lexicon.importData(message.data) }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'PAGE_STATUS') {
    if (sender.tab && typeof message.active === 'boolean') setBadge(sender.tab.id, message.active);
    sendResponse({ ok: true });
    return false;
  }

  if (message.type === 'GET_CONFIG') {
    enginePromise.then(engine => sendResponse({ ok: true, config: Object.assign({}, engine.config) }))
      .catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  if (message.type === 'SAVE_CONFIG') {
    const config = Object.assign({}, DEFAULT_CONFIG, message.config || {});
    const save = async () => {
      applyBaiduInf(config, await readBaiduInf());
      await chrome.storage.local.set({ config });
      const engine = await enginePromise;
      engine.config = config;
      sendResponse({ ok: true, config });
    };
    if (config.provider === 'custom' && config.endpoint) {
      let origin;
      try { origin = new URL(config.endpoint).origin + '/*'; }
      catch (_) { sendResponse({ ok: false, error: '自定义接口地址无效' }); return true; }
      chrome.permissions.contains({ origins: [origin] }, (granted) => {
        if (granted) return save();
        chrome.permissions.request({ origins: [origin] }, (ok) => {
          if (ok) save();
          else sendResponse({ ok: false, error: '未授权自定义接口域名' });
        });
      });
      return true;
    }
    save().catch(err => sendResponse({ ok: false, error: String(err) }));
    return true;
  }

  return false;
});

async function toggleActiveTab() {
  const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
  if (!tab || !tab.id || /^(chrome|edge|about):/.test(tab.url || '')) return;
  try {
    await chrome.tabs.sendMessage(tab.id, { type: 'PAGE_TOGGLE' });
  } catch (_) { /* content script not injected yet */ }
}

chrome.action.onClicked.addListener(toggleActiveTab);
chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-translate') toggleActiveTab();
});
