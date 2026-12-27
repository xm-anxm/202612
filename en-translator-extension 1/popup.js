(function () {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const DEFAULT_CONFIG = {
    mode: 'auto', provider: 'mymemory', endpoint: '', apiKey: '',
    appId: '', appSecret: '', targetLang: 'zh-CN', autoTranslate: true,
    translateAttributes: true, blacklist: ''
  };
  let active = false;
  let saveTimer = null;
  let noticeTimer = null;

  function sendToTab(type) {
    return new Promise((resolve) => {
      chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
        const tab = tabs[0];
        if (!tab || !tab.id) return resolve(null);
        chrome.tabs.sendMessage(tab.id, { type }, (resp) => {
          if (chrome.runtime.lastError) return resolve(null);
          resolve(resp);
        });
      });
    });
  }

  function renderToggle() {
    $('toggle').textContent = active ? '恢复原文' : '翻译此页';
    $('toggle').classList.toggle('active', active);
  }

  function renderStatus(status) {
    if (!status) {
      $('status').textContent = '就绪（当前页面无法注入，请刷新后重试）';
      return;
    }
    const map = {
      idle: '就绪', translating: '翻译中…', done: '翻译完成',
      restored: '已恢复原文', error: '翻译出错'
    };
    const providers = status.providers || {};
    const detail = Object.keys(providers)
      .map(k => k + ' ' + providers[k])
      .join(' · ');
    const counts = typeof status.translated === 'number' ? ' · 已处理 ' + status.translated + ' 处' : '';
    $('status').textContent = (map[status.phase] || status.phase) + counts + (detail ? ' · ' + detail : '');
  }

  function notice(text) {
    $('message').textContent = text;
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => {
      if ($('message').textContent === text) $('message').textContent = '';
    }, 2400);
  }

  function syncProviderBoxes(provider, mode) {
    const offline = mode === 'offline';
    $('baiduBox').hidden = offline || !(provider === 'baidu' || provider === 'mymemory');
    $('customBox').hidden = offline || provider !== 'custom';
  }

  function applyToForm(cfg) {
    const config = Object.assign({}, DEFAULT_CONFIG, cfg || {});
    // Legacy 'online' mode behaves identically to local-first 'auto'; legacy 'google' is covered by auto chain
    const mode = config.mode === 'offline' ? 'offline' : 'auto';
    const provider = ['baidu', 'custom', 'mymemory'].includes(config.provider)
      ? config.provider : 'mymemory';
    $('mode').value = mode;
    $('provider').value = provider;
    $('targetLang').value = config.targetLang === 'zh-TW' ? 'zh-TW' : 'zh-CN';
    $('autoTranslate').checked = !!config.autoTranslate;
    $('translateAttributes').checked = config.translateAttributes !== false;
    $('endpoint').value = config.endpoint || '';
    $('apiKey').value = config.apiKey || '';
    $('appId').value = config.appId || '';
    $('appSecret').value = config.appSecret || '';
    $('blacklist').value = config.blacklist || '';
    $('baiduInfHint').hidden = !config.baiduInf;
    syncProviderBoxes(provider, mode);
  }

  function readForm() {
    return {
      mode: $('mode').value,
      provider: $('provider').value,
      targetLang: $('targetLang').value,
      autoTranslate: $('autoTranslate').checked,
      translateAttributes: $('translateAttributes').checked,
      endpoint: $('endpoint').value.trim(),
      apiKey: $('apiKey').value.trim(),
      appId: $('appId').value.trim(),
      appSecret: $('appSecret').value.trim(),
      blacklist: $('blacklist').value.trim()
    };
  }

  function saveConfig(delay) {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      const next = readForm();
      chrome.runtime.sendMessage({ type: 'SAVE_CONFIG', config: next }, (resp) => {
        if (!resp || !resp.ok) return notice((resp && resp.error) || '保存失败');
        chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
          if (tabs[0]) chrome.tabs.sendMessage(tabs[0].id, { type: 'CONFIG_UPDATED', config: next }, () => {});
        });
        const needBaidu = (next.provider === 'baidu' || next.provider === 'mymemory') && next.mode !== 'offline';
        notice(needBaidu && (!next.appId || !next.appSecret)
          ? '已保存（未填百度凭证，将自动降级）' : '已保存');
      });
    }, delay || 0);
  }

  function refreshLexicon() {
    chrome.runtime.sendMessage({ type: 'LEXICON_STATS' }, (resp) => {
      if (!resp || !resp.ok || !resp.stats) return;
      const s = resp.stats;
      $('lexStats').textContent = '基础 ' + s.seed + ' · 已学 ' + s.learned +
        ' · 本地命中 ' + (s.hits.learned + s.hits.seed);
    });
  }

  // Auto-save all settings; text inputs are debounced
  document.querySelectorAll('.advanced input, .advanced select').forEach((el) => {
    if (el.type === 'file') return;
    const immediate = el.tagName === 'SELECT' || el.type === 'checkbox';
    el.addEventListener(immediate ? 'change' : 'input', () => {
      const next = readForm();
      syncProviderBoxes(next.provider, next.mode);
      saveConfig(immediate ? 0 : 400);
    });
  });

  $('toggle').addEventListener('click', async () => {
    $('toggle').disabled = true;
    const resp = await sendToTab('PAGE_TOGGLE');
    if (resp && resp.ok) {
      active = !!resp.active;
      const status = await sendToTab('PAGE_STATUS');
      renderToggle();
      renderStatus(status && status.status);
      refreshLexicon();
    } else {
      $('status').textContent = '当前标签页不支持注入（如 chrome:// 页面）';
    }
    $('toggle').disabled = false;
  });

  $('clearCache').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'CLEAR_LEARNED' }, (resp) => {
      notice(resp && resp.ok ? '已学词条已清空' : '清空失败');
      refreshLexicon();
    });
  });

  $('exportLex').addEventListener('click', () => {
    chrome.runtime.sendMessage({ type: 'EXPORT_LEXICON' }, (resp) => {
      if (!resp || !resp.ok) return notice('导出失败');
      const blob = new Blob([JSON.stringify(resp.data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'en-translator-lexicon.json';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      notice('词库已导出');
    });
  });

  $('importLex').addEventListener('click', () => $('importFile').click());
  $('importFile').addEventListener('change', (ev) => {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    file.text().then((text) => {
      const data = JSON.parse(text);
      chrome.runtime.sendMessage({ type: 'IMPORT_LEXICON', data }, (resp) => {
        notice(resp && resp.ok ? '已导入 ' + resp.added + ' 条' : '导入失败');
        refreshLexicon();
      });
    }).catch(() => notice('词库文件格式无效'));
    ev.target.value = '';
  });

  chrome.runtime.sendMessage({ type: 'GET_CONFIG' }, (resp) => applyToForm(resp && resp.config));
  refreshLexicon();
  sendToTab('PAGE_STATUS').then((resp) => {
    const status = resp && resp.status;
    active = !!(status && status.active);
    renderToggle();
    renderStatus(status);
  });
})();
