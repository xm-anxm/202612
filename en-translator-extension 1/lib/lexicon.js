/* Persistent local translation lexicon: seed phrases + online-learned entries. */
(function (root) {
  'use strict';

  const DICT = (typeof module !== 'undefined' && module.exports)
    ? require('./dictionary.js')
    : root.EnglishDictionary;

  const STORAGE_KEY = 'en_translator_lexicon';
  const MAX_LEARNED = 5000;
  const MAX_ENTRY_CHARS = 600;

  function normalizeKey(text, lang) {
    return (lang || 'zh-CN') + '|' + String(text || '').trim().replace(/\s+/g, ' ').toLowerCase();
  }

  class LocalLexicon {
    constructor(options) {
      options = options || {};
      this.storage = options.storage || null;
      this.seed = Object.create(null);
      this.learned = Object.create(null);
      this.hits = { seed: 0, learned: 0 };
      for (const [phrase, zh] of Object.entries(DICT.PHRASES)) {
        this.seed[normalizeKey(phrase)] = { text: zh, source: 'seed' };
      }
      this._load();
    }

    _load() {
      if (!this.storage) return;
      try {
        const saved = this.storage.get(STORAGE_KEY);
        if (!saved || typeof saved !== 'object') return;
        if (saved.learned && typeof saved.learned === 'object') {
          for (const [k, v] of Object.entries(saved.learned)) {
            if (v && typeof v.text === 'string') this.learned[k] = v;
          }
        }
        if (saved.hits) {
          this.hits.seed = Number(saved.hits.seed) || 0;
          this.hits.learned = Number(saved.hits.learned) || 0;
        }
      } catch (_) { /* storage unavailable */ }
    }

    _save() {
      if (!this.storage) return;
      try {
        this.storage.set(STORAGE_KEY, { learned: this.learned, hits: this.hits });
      } catch (_) { /* quota exceeded: keep in-memory lexicon */ }
    }

    lookup(text, lang) {
      const key = normalizeKey(text, lang);
      let entry = this.learned[key];
      if (entry) {
        entry.hits = (entry.hits || 0) + 1;
        this.hits.learned++;
        return { text: entry.text, source: 'learned', provider: 'lexicon', exact: true, fromLexicon: true };
      }
      // Built-in seed phrases are Chinese and apply to both simplified/traditional targets
      entry = this.seed[key] || (lang !== 'zh-CN' ? this.seed[normalizeKey(text, 'zh-CN')] : null);
      if (entry) {
        this.hits.seed++;
        return { text: entry.text, source: 'seed', provider: 'lexicon', exact: true, fromLexicon: true };
      }
      return null;
    }

    learn(text, translated, provider, lang) {
      const raw = String(text || '').trim();
      const out = String(translated || '').trim();
      if (!/[A-Za-z]{2}/.test(raw) || !out || out === raw || raw.length > MAX_ENTRY_CHARS) return false;
      const key = normalizeKey(raw, lang);
      if (this.seed[key]) return false;
      const prev = this.learned[key];
      this.learned[key] = {
        text: out,
        source: 'learned',
        provider: provider || 'online',
        createdAt: prev && prev.createdAt || Date.now(),
        hits: prev && prev.hits || 0
      };
      const keys = Object.keys(this.learned);
      if (keys.length > MAX_LEARNED) {
        keys.sort((a, b) => (this.learned[a].createdAt || 0) - (this.learned[b].createdAt || 0));
        for (const k of keys.slice(0, keys.length - MAX_LEARNED)) delete this.learned[k];
      }
      this._save();
      return true;
    }

    stats() {
      const learned = Object.keys(this.learned).length;
      const seed = Object.keys(this.seed).length;
      return { seed, learned, total: seed + learned, hits: Object.assign({}, this.hits) };
    }

    clearLearned() {
      this.learned = Object.create(null);
      this.hits = { seed: 0, learned: 0 };
      this._save();
    }

    exportData() {
      return { version: 1, key: STORAGE_KEY, learned: this.learned, hits: this.hits };
    }

    importData(data) {
      if (!data || typeof data !== 'object' || !data.learned) return 0;
      let added = 0;
      for (const [k, v] of Object.entries(data.learned)) {
        if (v && typeof v.text === 'string' && !this.seed[k] && !this.learned[k]) {
          this.learned[k] = v;
          added++;
        }
      }
      if (added) this._save();
      return added;
    }
  }

  const api = { LocalLexicon, normalizeKey, STORAGE_KEY, MAX_LEARNED };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EnglishLocalLexicon = api;
})(typeof window !== 'undefined' ? window : globalThis);
