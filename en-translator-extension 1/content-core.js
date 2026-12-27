/* Reusable DOM translation controller (no chrome API dependency). */
(function (root) {
  'use strict';

  const SKIP_TAGS = new Set([
    'SCRIPT', 'STYLE', 'NOSCRIPT', 'CODE', 'PRE', 'KBD', 'SAMP', 'VAR',
    'TEXTAREA', 'SVG', 'MATH', 'TEMPLATE', 'IFRAME', 'CANVAS', 'OBJECT',
    'EMBED', 'HEAD', 'META', 'TITLE'
  ]);
  const ATTRS = ['title', 'alt', 'placeholder', 'aria-label'];
  const VALUE_INPUT_TYPES = new Set(['button', 'submit', 'reset']);
  const DEFAULT_EXCLUDE = '.notranslate, [translate="no"], [contenteditable="true"], ' +
    '[data-en-translator-skip], #notranslate';

  class PageTranslator {
    constructor(options) {
      options = options || {};
      this.engine = options.engine;
      this.onStatus = typeof options.onStatus === 'function' ? options.onStatus : function () {};
      this.root = options.root || document.body;
      this.translateAttributes = options.translateAttributes !== false;
      this.excludeSelectors = options.excludeSelectors || DEFAULT_EXCLUDE;
      this.concurrency = options.concurrency || 3;
      this.originals = new Map();
      this.applied = new Map();
      this.active = false;
      this.busy = false;
      this.observer = null;
      this.observerTimer = null;
      this.rescanPending = false;
      this.rescanBusy = false;
      this.applying = false;
      this.applyingDepth = 0;
      this.noRetry = new Map();
      this.providerCounts = {};
    }

    _beginApply() { this.applyingDepth++; this.applying = true; }
    _endApply() {
      this.applyingDepth = Math.max(0, this.applyingDepth - 1);
      this.applying = this.applyingDepth > 0;
    }

    _norm(text) {
      return String(text || '').trim().replace(/\s+/g, ' ').toLowerCase();
    }

    _isNoRetry(norm) {
      const at = this.noRetry.get(norm);
      if (at === undefined) return false;
      if (Date.now() - at > 15000) { this.noRetry.delete(norm); return false; }
      return true;
    }

    _emit(phase, extra) {
      this.onStatus(Object.assign({
        phase,
        active: this.active,
        translated: this.originals.size,
        providers: Object.assign({}, this.providerCounts)
      }, extra || {}));
    }

    _isExcluded(node) {
      let el = node.nodeType === 1 ? node : node.parentElement;
      while (el && el !== this.root) {
        if (SKIP_TAGS.has(el.tagName)) return true;
        try {
          if (el.matches && el.matches(this.excludeSelectors)) return true;
        } catch (_) { /* ignore invalid selector */ }
        el = el.parentElement;
      }
      if (el && SKIP_TAGS.has(el.tagName)) return true;
      try {
        if (this.root.matches && this.root.matches(this.excludeSelectors)) return true;
      } catch (_) { /* noop */ }
      return false;
    }

    _isVisible(el) {
      if (!el) return true;
      try {
        const style = getComputedStyle(el);
        if (style.display === 'none' || style.visibility === 'hidden' ||
            style.visibility === 'collapse' || style.opacity === '0') return false;
      } catch (_) { /* noop */ }
      return true;
    }

    _hasEnglish(text) {
      return /[A-Za-z]{2}/.test(String(text || ''));
    }

    _collectTargets() {
      if (!this.root) return [];
      const targets = [];
      const walker = document.createTreeWalker(this.root, NodeFilter.SHOW_TEXT, {
        acceptNode: (node) => {
          const text = node.nodeValue;
          if (!text || !text.trim() || !this._hasEnglish(text)) return NodeFilter.FILTER_REJECT;
          if (this._isExcluded(node)) return NodeFilter.FILTER_REJECT;
          if (!this._isVisible(node.parentElement)) return NodeFilter.FILTER_REJECT;
          return NodeFilter.FILTER_ACCEPT;
        }
      });
      let node;
      while ((node = walker.nextNode())) {
        targets.push({ type: 'text', node, key: 'text:' + targets.length, original: node.nodeValue });
      }
      if (this.translateAttributes) {
        const elements = this.root.querySelectorAll('*');
        for (const el of elements) {
          if (this._isExcluded(el) || !this._isVisible(el)) continue;
          const attrs = el.tagName === 'INPUT' &&
            VALUE_INPUT_TYPES.has((el.getAttribute('type') || '').toLowerCase())
            ? ATTRS.concat('value') : ATTRS;
          for (const attr of attrs) {
            const value = el.getAttribute(attr);
            if (value && this._hasEnglish(value)) {
              targets.push({ type: 'attr', node: el, attr, key: 'attr:' + attr + ':' + targets.length, original: value });
            }
          }
        }
      }
      return targets;
    }

    _recordProvider(provider) {
      this.providerCounts[provider] = (this.providerCounts[provider] || 0) + 1;
    }

    _pendingTargets(targets) {
      const pending = [];
      for (const t of targets) {
        if (this._isNoRetry(this._norm(t.original))) continue;
        const saved = this.originals.get(t.node);
        const applied = this.applied.get(t.node);
        if (saved === undefined) { pending.push(t); continue; }
        if (t.type === 'text') {
          if (typeof applied === 'string' && applied === t.original) continue;
          // SPA may reuse a translated text node and replace its content with new English
          if (saved !== t.original) {
            this.originals.set(t.node, t.original);
            pending.push(t);
          }
        } else if (Array.isArray(saved)) {
          const rec = saved.find(x => x.attr === t.attr);
          if (!rec) { pending.push(t); continue; }
          const appliedVal = applied && typeof applied === 'object' ? applied[t.attr] : undefined;
          if (appliedVal === t.original) continue;
          if (rec.value !== t.original) {
            rec.value = t.original;
            pending.push(t);
          }
        }
      }
      return pending;
    }

    _applyResult(target, result) {
      this._recordProvider(result.provider || 'unknown');
      if (!result.text || result.text === target.original) {
        this.noRetry.set(this._norm(target.original), Date.now());
        return 0;
      }
      this._beginApply();
      try {
        if (target.type === 'text') {
          if (target.node.isConnected && target.node.nodeValue === target.original) {
            target.node.nodeValue = result.text;
            this.originals.set(target.node, target.original);
            this.applied.set(target.node, result.text);
            return 1;
          }
        } else if (target.node.isConnected && target.node.getAttribute(target.attr) === target.original) {
          target.node.setAttribute(target.attr, result.text);
          const list = this.originals.get(target.node) || [];
          const rec = list.find(x => x.attr === target.attr);
          if (rec) rec.value = target.original;
          else list.push({ attr: target.attr, value: target.original });
          this.originals.set(target.node, list);
          const attrsApplied = this.applied.get(target.node) || {};
          attrsApplied[target.attr] = result.text;
          this.applied.set(target.node, attrsApplied);
          return 1;
        }
      } finally {
        this._endApply();
      }
      return 0;
    }

    async _process(targets, emitProgress) {
      const pending = this._pendingTargets(targets);
      if (!pending.length) return 0;

      let changed = 0;
      if (typeof this.engine.translateBatch === 'function') {
        const unique = Array.from(new Set(pending.map(t => t.original)));
        let map;
        try {
          map = await this.engine.translateBatch(unique);
        } catch (err) {
          map = Object.create(null);
        }
        pending.forEach((target, idx) => {
          const result = map[target.original] || { text: target.original, provider: 'error' };
          changed += this._applyResult(target, result);
          if (emitProgress) this._emit('translating', { total: pending.length, done: idx + 1 });
        });
        return changed;
      }

      let index = 0;
      const workers = Array.from({ length: Math.min(this.concurrency, pending.length) }, async () => {
        while (index < pending.length) {
          const target = pending[index++];
          let result;
          try {
            result = await this.engine.translate(target.original);
          } catch (err) {
            result = { text: target.original, provider: 'error' };
          }
          changed += this._applyResult(target, result);
          if (emitProgress) this._emit('translating', { total: pending.length, done: index });
        }
      });
      await Promise.all(workers);
      return changed;
    }

    async translate() {
      if (this.busy) return { skipped: true };
      this.busy = true;
      this.active = true;
      this.providerCounts = {};
      this._emit('translating', { total: 0, done: 0 });
      try {
        const targets = this._collectTargets();
        const changed = await this._process(targets, true);
        this._startObserver();
        this._emit('done', { total: targets.length, done: targets.length, changed });
        if (this.rescanPending) this._scheduleRescan(200);
        return { total: targets.length, changed };
      } catch (err) {
        this._emit('error', { error: String(err && err.message || err) });
        return { error: String(err && err.message || err) };
      } finally {
        this.busy = false;
      }
    }

    _startObserver() {
      if (this.observer || typeof MutationObserver === 'undefined' || !this.root) return;
      this.rescanPending = false;
      this.observer = new MutationObserver(() => {
        if (this.applying) return;
        if (this.busy) { this.rescanPending = true; return; }
        this._scheduleRescan();
      });
      this.observer.observe(this.root, {
        childList: true, subtree: true, characterData: true,
        attributes: true, attributeFilter: ['style', 'class', 'hidden']
      });
    }

    _scheduleRescan(delay) {
      clearTimeout(this.observerTimer);
      this.observerTimer = setTimeout(() => {
        if (!this.active) return;
        if (this.busy || this.rescanBusy) { this.rescanPending = true; return; }
        this.rescanPending = false;
        this.rescanBusy = true;
        this._process(this._collectTargets(), false).then(count => {
          if (count) this._emit('done', { dynamic: count });
        }).catch(() => {}).finally(() => {
          this.rescanBusy = false;
          if (this.rescanPending) this._scheduleRescan(300);
        });
      }, delay || 700);
    }

    restore() {
      this.active = false;
      this.rescanPending = false;
      this.rescanBusy = false;
      clearTimeout(this.observerTimer);
      if (this.observer) {
        this.observer.disconnect();
        this.observer = null;
      }
      this._beginApply();
      let restored = 0;
      try {
        for (const [node, record] of this.originals) {
          if (!node.isConnected) continue;
          if (Array.isArray(record)) {
            for (const item of record) {
              if (node.getAttribute(item.attr) !== null) node.setAttribute(item.attr, item.value);
              restored++;
            }
          } else if (node.nodeType === 3) {
            node.nodeValue = record;
            restored++;
          }
        }
      } finally {
        this.originals.clear();
        this.applied.clear();
        this.noRetry.clear();
        this._endApply();
      }
      this._emit('restored', { restored });
      return restored;
    }

    destroy() {
      this.restore();
    }
  }

  const api = { PageTranslator, SKIP_TAGS, DEFAULT_EXCLUDE };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.EnglishPageTranslator = api;
})(typeof window !== 'undefined' ? window : globalThis);
