/* Translation engine: local lexicon first -> online provider -> learn into local lexicon -> offline wordbook. */
(function (root) {
  'use strict';

  const isNode = typeof module !== 'undefined' && module.exports;
  const DICT = isNode ? require('./dictionary.js') : root.EnglishDictionary;
  const LEX = isNode ? require('./lexicon.js') : root.EnglishLocalLexicon;
  const MD5 = isNode ? require('./md5.js') : root.EnglishMD5;

  const MAX_TEXT = 480;
  const BAIDU_MIN_INTERVAL = 260;
  const RETRYABLE_ERROR = /54003|54004|54005|frequency|rate limit|qps|429|timeout|abort|network/i;
  const RETRY_DELAYS = [500, 1200];

  const sleep = (ms) => new Promise(resolve => setTimeout(resolve, ms));

  function splitText(text, maxLen) {
    if (text.length <= maxLen) return [text];
    const chunks = [];
    let rest = text;
    while (rest.length > maxLen) {
      const head = rest.slice(0, maxLen);
      let cut = -1;
      const floor = Math.floor(maxLen * 0.5);
      for (const sep of ['. ', '! ', '? ', '\n']) {
        const idx = head.lastIndexOf(sep);
        if (idx >= floor) { cut = idx + sep.length; break; }
      }
      if (cut < 0) {
        const space = head.lastIndexOf(' ');
        cut = space >= floor ? space + 1 : maxLen;
      }
      chunks.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (rest) chunks.push(rest);
    return chunks;
  }

  function joinChunkTexts(chunks, texts) {
    let out = texts[0] || '';
    for (let i = 1; i < texts.length; i++) {
      const rawSpace = /\s$/.test(chunks[i - 1]) || /^\s/.test(chunks[i]);
      const rawPunct = /[.!?。！？\n]$/.test(chunks[i - 1]);
      const seamPunct = /[，。！？；：、,.!?;:\s]$/.test(out) || /^[，。！？；：、,.!?;:\s]/.test(texts[i]);
      out += (rawSpace && !rawPunct && !seamPunct ? ' ' : '') + (texts[i] || '');
    }
    return out;
  }

  async function fetchWithTimeout(url, options, timeoutMs) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs || 8000);
    try {
      return await fetch(url, Object.assign({}, options, { signal: controller.signal }));
    } finally {
      clearTimeout(timer);
    }
  }

  async function defaultRequest(params) {
    const { text, targetLang, provider, endpoint, apiKey, appId, appSecret, batch } = params;
    if (provider === 'baidu') {
      if (!appId || !appSecret) throw new Error('Baidu AppID or Secret is not configured');
      const salt = String(Date.now()) + Math.floor(Math.random() * 10000);
      const sign = MD5.md5(appId + text + salt + appSecret);
      const to = targetLang === 'zh-TW' ? 'cht' : 'zh';
      const body = new URLSearchParams({ q: text, from: 'en', to, appid: appId, salt, sign });
      const res = await fetchWithTimeout('https://fanyi-api.baidu.com/api/trans/vip/translate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: body.toString()
      }, 9000);
      if (!res.ok) throw new Error('Baidu HTTP ' + res.status);
      const data = await res.json();
      if (data.error_code) throw new Error('Baidu error ' + data.error_code + ': ' + (data.error_msg || ''));
      const items = Array.isArray(data.trans_result)
        ? data.trans_result.map(item => item && item.dst || '')
        : [];
      if (batch) {
        if (!items.length || !items.some(s => s.trim())) throw new Error('Empty Baidu batch response');
        return { text: items.join('\n'), provider: 'baidu', items };
      }
      const out = items.join('');
      if (!out.trim()) throw new Error('Empty Baidu response');
      return { text: out, provider: 'baidu' };
    }

    if (provider === 'custom') {
      if (!endpoint) throw new Error('Custom endpoint is not configured');
      const headers = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = 'Bearer ' + apiKey;
      const res = await fetchWithTimeout(endpoint, {
        method: 'POST',
        headers,
        body: JSON.stringify({ text, source: 'en', target: targetLang })
      }, 9000);
      if (!res.ok) throw new Error('Custom API HTTP ' + res.status);
      const data = await res.json();
      const out = (data && (data.translatedText || data.translation || data.text || data.result)) ||
        (Array.isArray(data) && data[0] && (data[0].translatedText || data[0].text));
      if (typeof out !== 'string' || !out.trim()) throw new Error('Empty custom API response');
      return { text: out, provider: 'custom' };
    }

    if (provider === 'google') {
      const url = 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=' +
        encodeURIComponent(targetLang) + '&dt=t&q=' + encodeURIComponent(text);
      const res = await fetchWithTimeout(url, {}, 8000);
      if (!res.ok) throw new Error('Google HTTP ' + res.status);
      const data = await res.json();
      const out = Array.isArray(data) && Array.isArray(data[0])
        ? data[0].map(part => part && part[0] || '').join('')
        : '';
      if (!out.trim()) throw new Error('Empty Google response');
      return { text: out, provider: 'google' };
    }

    // Default: MyMemory (free, no API key required)
    const url = 'https://api.mymemory.translated.net/get?q=' + encodeURIComponent(text) +
      '&langpair=en|' + encodeURIComponent(targetLang);
    const res = await fetchWithTimeout(url, {}, 8000);
    if (!res.ok) throw new Error('MyMemory HTTP ' + res.status);
    const data = await res.json();
    const out = data && data.responseData && data.responseData.translatedText;
    if (typeof out !== 'string' || !out.trim() || /MYMEMORY WARNING|QUERY LENGTH LIMIT/i.test(out)) {
      throw new Error('MyMemory unavailable or quota exceeded');
    }
    return { text: out, provider: 'mymemory' };
  }

  class TranslationEngine {
    constructor(options) {
      options = options || {};
      this.config = Object.assign({
        mode: 'auto',
        provider: 'mymemory',
        endpoint: '',
        apiKey: '',
        appId: '',
        appSecret: '',
        targetLang: 'zh-CN'
      }, options.config || {});
      this.request = options.request || defaultRequest;
      this.lexicon = options.lexicon || new LEX.LocalLexicon({ storage: options.storage || null });
      this.inflight = new Map();
      this.inflightBatch = new Map();
      this.baiduQueue = Promise.resolve();
      this.lastBaiduAt = 0;
      this.stats = { lexiconHits: 0, online: 0, offline: 0, failed: 0, learned: 0 };
    }

    getLexiconStats() {
      return Object.assign({}, this.lexicon.stats(), { counts: Object.assign({}, this.stats) });
    }

    clearLearned() {
      this.lexicon.clearLearned();
      this.stats = { lexiconHits: 0, online: 0, offline: 0, failed: 0, learned: 0 };
    }

    clearCache() { return this.clearLearned(); }

    async translate(text) {
      const raw = String(text || '');
      if (!/[A-Za-z]{2}/.test(raw)) return { text: raw, provider: 'skipped', exact: false };

      const chunks = splitText(raw, MAX_TEXT);
      if (chunks.length === 1) return this._translateChunk(raw, this.config.targetLang);

      const results = [];
      for (const chunk of chunks) results.push(await this._translateChunk(chunk, this.config.targetLang));
      const counts = Object.create(null);
      for (const r of results) counts[r.provider] = (counts[r.provider] || 0) + 1;
      const provider = Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || 'unknown';
      return {
        text: joinChunkTexts(chunks, results.map(r => r.text)),
        provider,
        exact: results.every(r => r.exact),
        fromLexicon: results.every(r => r.fromLexicon),
        learned: results.some(r => r.learned),
        truncated: false,
        chunks: chunks.length
      };
    }

    async _translateChunk(raw, lang) {
      // 1) Local lexicon (seed phrases + previously learned online translations) always wins
      const hit = this.lexicon.lookup(raw, lang);
      if (hit) {
        this.stats.lexiconHits++;
        return hit;
      }

      const offline = DICT.translateOffline(raw);
      if (this.config.mode === 'offline') {
        this.stats.offline++;
        return offline;
      }

      // 2) Online translation on local lexicon miss; dedupe identical in-flight requests
      if (this.config.mode === 'auto' || this.config.mode === 'online') {
        const key = LEX.normalizeKey(raw, lang);
        let promise = this.inflight.get(key);
        if (!promise) {
          promise = this._translateOnline(raw, lang)
            .finally(() => this.inflight.delete(key));
          this.inflight.set(key, promise);
        }
        const result = await promise;
        if (result) return result;
      }

      // 3) Last resort: offline word-by-word gloss (not saved to lexicon to avoid low-quality entries)
      this.stats.offline++;
      return offline.skipped
        ? { text: raw, provider: 'untranslated', exact: false }
        : offline;
    }

    async _requestWithRetry(name, params) {
      if (name !== 'baidu') return this.request(params);
      const prev = this.baiduQueue;
      let release;
      this.baiduQueue = new Promise(resolve => { release = resolve; });
      await prev;
      try {
        for (let attempt = 0; attempt <= RETRY_DELAYS.length; attempt++) {
          const wait = BAIDU_MIN_INTERVAL - (Date.now() - this.lastBaiduAt);
          if (wait > 0) await sleep(wait);
          try {
            const result = await this.request(params);
            this.lastBaiduAt = Date.now();
            return result;
          } catch (err) {
            this.lastBaiduAt = Date.now();
            const msg = String(err && err.message || err);
            if (attempt >= RETRY_DELAYS.length || !RETRYABLE_ERROR.test(msg)) throw err;
            await sleep(RETRY_DELAYS[attempt]);
          }
        }
      } finally {
        release();
      }
      return null;
    }

    async _translateOnline(raw, lang) {
      const hasBaidu = !!(this.config.appId && this.config.appSecret);
      let providers;
      if (this.config.provider === 'custom') providers = ['custom'];
      else if (this.config.provider === 'google') providers = ['google', 'mymemory'];
      else providers = hasBaidu ? ['baidu', 'mymemory', 'google'] : ['mymemory', 'google'];

      for (const name of providers) {
        try {
          const result = await this._requestWithRetry(name, {
            text: raw,
            targetLang: lang,
            provider: name,
            endpoint: this.config.endpoint,
            apiKey: this.config.apiKey,
            appId: this.config.appId,
            appSecret: this.config.appSecret
          });
          const translated = String(result.text || '').trim();
          if (!translated) throw new Error('Empty translation');
          const usedProvider = result.provider || name;
          // Persist the exact online result (for the text actually sent) into the local lexicon
          const learned = this.lexicon.learn(raw, translated, usedProvider, lang);
          if (learned) this.stats.learned++;
          this.stats.online++;
          return {
            text: translated,
            provider: usedProvider, exact: false,
            fromLexicon: false, learned, truncated: false
          };
        } catch (err) {
          this.stats.failed++;
        }
      }
      return null;
    }

    _offlineResult(raw) {
      this.stats.offline++;
      const offline = DICT.translateOffline(raw);
      return offline.skipped
        ? { text: raw, provider: 'untranslated', exact: false }
        : offline;
    }

    async translateBatch(texts) {
      const list = Array.from(new Set((texts || []).map(t => String(t || ''))));
      const lang = this.config.targetLang;
      const results = Object.create(null);
      const misses = [];
      for (const text of list) {
        if (!/[A-Za-z]{2}/.test(text)) {
          results[text] = { text, provider: 'skipped', exact: false };
          continue;
        }
        const hit = this.lexicon.lookup(text, lang);
        if (hit) {
          this.stats.lexiconHits++;
          results[text] = hit;
          continue;
        }
        misses.push(text);
      }
      if (this.config.mode === 'offline') {
        for (const text of misses) results[text] = this._offlineResult(text);
        return results;
      }

      const hasBaidu = !!(this.config.appId && this.config.appSecret);
      const canBatch = hasBaidu && this.config.provider !== 'custom' && this.config.provider !== 'google';
      if (!canBatch) {
        for (const text of misses) results[text] = await this.translate(text);
        return results;
      }

      const small = [];
      for (const text of misses) {
        if (text.length > MAX_TEXT) results[text] = await this.translate(text);
        else small.push(text);
      }
      for (const batch of buildBatches(small)) {
        await this._translateBaiduBatch(batch, lang, results);
      }
      return results;
    }

    async _translateBaiduBatch(batch, lang, results) {
      const joined = batch.join('\n');
      let promise = this.inflightBatch.get(joined);
      if (!promise) {
        promise = this._requestWithRetry('baidu', {
          text: joined, targetLang: lang, provider: 'baidu', batch: true,
          endpoint: this.config.endpoint, apiKey: this.config.apiKey,
          appId: this.config.appId, appSecret: this.config.appSecret
        }).finally(() => this.inflightBatch.delete(joined));
        this.inflightBatch.set(joined, promise);
      }
      try {
        const result = await promise;
        const items = Array.isArray(result.items)
          ? result.items : String(result.text || '').split('\n');
        if (items.length === batch.length) {
          const usedProvider = result.provider || 'baidu';
          batch.forEach((text, i) => {
            const translated = String(items[i] || '').trim();
            if (translated) {
              const learned = this.lexicon.learn(text, translated, usedProvider, lang);
              if (learned) this.stats.learned++;
              this.stats.online++;
              results[text] = {
                text: translated, provider: usedProvider, exact: false,
                fromLexicon: false, learned, truncated: false
              };
            } else {
              results[text] = this._offlineResult(text);
            }
          });
          return;
        }
      } catch (err) {
        this.stats.failed++;
      }
      // Batch failed (e.g. API limit on line count): fall back to per-text chain
      for (const text of batch) results[text] = await this._translateChunk(text, lang);
    }
  }

  const MAX_BATCH_BYTES = 4000;
  const MAX_BATCH_LINES = 25;
  const encoder = typeof TextEncoder !== 'undefined' ? new TextEncoder() : null;

  function buildBatches(texts) {
    const batches = [];
    let current = [];
    let bytes = 0;
    for (const text of texts) {
      const size = encoder ? encoder.encode(text).length : text.length;
      if (current.length && (bytes + size + 1 > MAX_BATCH_BYTES || current.length >= MAX_BATCH_LINES)) {
        batches.push(current);
        current = [];
        bytes = 0;
      }
      current.push(text);
      bytes += size + 1;
    }
    if (current.length) batches.push(current);
    return batches;
  }

  const api = { TranslationEngine, defaultRequest, MAX_TEXT, splitText, buildBatches };
  if (isNode) module.exports = api;
  else root.EnglishTranslatorEngine = api;
})(typeof window !== 'undefined' ? window : globalThis);
