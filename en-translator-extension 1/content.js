/* MV3 content script glue: delegates translation to the background lexicon engine. */
(function () {
  'use strict';
  if (window.__EN_PAGE_TRANSLATOR__) return;

  const DEFAULT_CONFIG = {
    autoTranslate: true, translateAttributes: true, blacklist: ''
  };
  let config = Object.assign({}, DEFAULT_CONFIG);

  const engine = {
    translate: (text) => new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: 'BACKGROUND_TRANSLATE', text }, (resp) => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          if (!resp || !resp.ok) return reject(new Error(resp && resp.error || 'Translation failed'));
          resolve(resp.result);
        });
      } catch (err) { reject(err); }
    }),
    translateBatch: (texts) => new Promise((resolve, reject) => {
      try {
        chrome.runtime.sendMessage({ type: 'BACKGROUND_TRANSLATE_BATCH', texts }, (resp) => {
          if (chrome.runtime.lastError) return reject(new Error(chrome.runtime.lastError.message));
          if (!resp || !resp.ok) return reject(new Error(resp && resp.error || 'Batch translation failed'));
          resolve(resp.results || {});
        });
      } catch (err) { reject(err); }
    })
  };

  const translator = new EnglishPageTranslator.PageTranslator({
    engine,
    translateAttributes: config.translateAttributes,
    onStatus: (status) => {
      window.__EN_PAGE_TRANSLATOR_STATUS__ = status;
      try {
        chrome.runtime.sendMessage({ type: 'PAGE_STATUS', active: status.active });
      } catch (_) { /* background unavailable */ }
    }
  });
  window.__EN_PAGE_TRANSLATOR__ = translator;

  function isBlacklisted() {
    const host = location.hostname.toLowerCase();
    return String(config.blacklist || '')
      .split(/[,\s]+/)
      .map(s => s.trim().toLowerCase())
      .filter(Boolean)
      .some(rule => host === rule || host.endsWith('.' + rule));
  }

  function applyConfig(next) {
    config = Object.assign({}, DEFAULT_CONFIG, next || {});
    translator.translateAttributes = config.translateAttributes !== false;
  }

  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (!message || !message.type) return false;
    switch (message.type) {
      case 'PAGE_TOGGLE':
        if (translator.active) {
          translator.restore();
          sendResponse({ ok: true, active: false });
        } else {
          translator.translate().then(() => sendResponse({ ok: true, active: translator.active }));
        }
        return true;
      case 'PAGE_TRANSLATE':
        translator.translate().then(res => sendResponse({ ok: true, active: translator.active, result: res }));
        return true;
      case 'PAGE_RESTORE':
        sendResponse({ ok: true, active: false, restored: translator.restore() });
        return false;
      case 'PAGE_STATUS':
        sendResponse({ ok: true, status: window.__EN_PAGE_TRANSLATOR_STATUS__ || { phase: 'idle', active: false } });
        return false;
      case 'CONFIG_UPDATED':
        applyConfig(message.config);
        if (config.autoTranslate && !translator.active && !translator.busy && !isBlacklisted()) {
          translator.translate();
        }
        sendResponse({ ok: true });
        return false;
      default:
        return false;
    }
  });

  chrome.storage.local.get('config', (data) => {
    applyConfig(data.config);
    if (config.autoTranslate && !translator.active && !isBlacklisted()) translator.translate();
  });
})();
