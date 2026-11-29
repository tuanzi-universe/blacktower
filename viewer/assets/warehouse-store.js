/*
 * warehouse-store.js — 物品名称 / 别名配置的共享存储与跨标签同步。
 *
 * 浏览器中以经典脚本加载：window.WarehouseStore；
 * Node 下可直接 require（纯逻辑 + 注入 storage，便于测试）。
 *
 * 数据真源：localStorage['warehouse-bot.warehouse-items.v1']
 * 文档结构：{ version:1, rev, savedAt, clientId, items:[{id,name,aliases,variant?}] }
 * 旧草稿 { version:1, savedAt, items } 视为 rev 0，可直接读取。
 */
(function (root, factory) {
  'use strict';
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.WarehouseStore = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  var VERSION = '1.0';
  var DATA_KEY = 'warehouse-bot.warehouse-items.v1';
  var CHANNEL_NAME = 'warehouse-partition.sync';
  var DOC_VERSION = 1;

  /* ---------- 纯函数（与 viewer/aliases.html 原实现保持一致） ---------- */
  function normalizeId(raw) {
    return String(raw || '').trim().toLowerCase().replace(/^minecraft:/, '');
  }
  function normalizeRegistry(raw) {
    return String(raw || '').trim()
      .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
      .toLowerCase()
      .replace(/^minecraft:/, '')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');
  }
  function dedupeAliases(list) {
    var seen = new Set();
    var out = [];
    for (var i = 0; i < list.length; i++) {
      var value = String(list[i] == null ? '' : list[i]).trim();
      if (!value) continue;
      var key = value.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(value);
    }
    return out;
  }
  function parseAliasText(text) {
    return dedupeAliases(String(text || '').split(/[\n,，]+/));
  }
  function normalizeVariant(raw) {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
    var out = {};
    if (Array.isArray(raw.enchantments) && raw.enchantments.length) {
      out.enchantments = Array.from(new Set(raw.enchantments.map(normalizeRegistry).filter(Boolean)));
    }
    if (Array.isArray(raw.effects) && raw.effects.length) {
      out.effects = Array.from(new Set(raw.effects.map(function (e) {
        return typeof e === 'number' ? e : normalizeRegistry(e);
      }).filter(function (e) { return e !== ''; })));
    }
    if (raw.potionId !== undefined) {
      out.potionId = typeof raw.potionId === 'number' ? raw.potionId : normalizeRegistry(raw.potionId);
    }
    if (typeof raw.customName === 'string' && raw.customName.trim()) out.customName = raw.customName.trim();
    if (typeof raw.lore === 'string' && raw.lore.trim()) out.lore = raw.lore.trim();
    return Object.keys(out).length ? out : undefined;
  }
  function variantKey(variant) {
    if (!variant) return '';
    return JSON.stringify(Object.assign(
      {},
      variant.enchantments ? { enchantments: variant.enchantments.slice().sort() } : {},
      variant.effects ? { effects: variant.effects.map(String).sort() } : {},
      variant.potionId !== undefined ? { potionId: variant.potionId } : {},
      variant.customName ? { customName: variant.customName } : {},
      variant.lore ? { lore: variant.lore } : {}
    ));
  }
  function entryKey(entry) {
    return normalizeId(entry.id) + '::' + variantKey(entry.variant);
  }
  function sanitizeEntries(rawItems) {
    if (!Array.isArray(rawItems)) throw new Error('根节点缺少 items 数组');
    var seen = new Set();
    var out = [];
    rawItems.forEach(function (raw, index) {
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('items[' + index + '] 不是对象');
      if (typeof raw.id !== 'string' || !raw.id.trim()) throw new Error('items[' + index + '] 缺少 id');
      if (typeof raw.name !== 'string' || !raw.name.trim()) throw new Error('items[' + index + '] 缺少 name');
      var variant = normalizeVariant(raw.variant);
      if (raw.variant !== undefined && !variant) throw new Error('items[' + index + '] 的 variant 为空或非法');
      var id = normalizeId(raw.id);
      if (!id) throw new Error('items[' + index + '] 的 id 无效');
      var entry = {
        id: id,
        name: raw.name.trim(),
        aliases: dedupeAliases(Array.isArray(raw.aliases) ? raw.aliases : []),
        ...(variant ? { variant: variant } : {})
      };
      var key = entryKey(entry);
      if (seen.has(key)) throw new Error('items[' + index + '] 与前面的条目重复（id=' + entry.id + '）');
      seen.add(key);
      out.push(entry);
    });
    return out;
  }

  /* ---------- 存储 / 广播 ---------- */
  var NOOP_STORAGE = {
    getItem: function () { return null; },
    setItem: function () {},
    removeItem: function () {}
  };

  function defaultStorage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* 隐私模式等 */ }
    return null;
  }

  function makeClientId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  /**
   * 广播通道：BroadcastChannel 可用时提供低延迟通知；
   * 不可用时静默降级（storage 事件仍会兜底）。
   */
  function createBus(channelName) {
    var name = channelName || CHANNEL_NAME;
    var listeners = new Set();
    var channel = null;
    try {
      // 仅浏览器创建；Node 下（测试）不占用事件循环，靠注入 bus 模拟。
      if (typeof window !== 'undefined' && typeof BroadcastChannel === 'function') {
        channel = new BroadcastChannel(name);
        channel.onmessage = function (event) {
          var msg = event && event.data;
          if (!msg || typeof msg.type !== 'string') return;
          listeners.forEach(function (fn) { try { fn(msg); } catch (e) { /* 订阅方自行容错 */ } });
        };
      }
    } catch (e) {
      channel = null;
    }
    return {
      supported: !!channel,
      post: function (type, detail) {
        if (!channel) return false;
        try {
          channel.postMessage(Object.assign({ type: type, at: Date.now() }, detail || {}));
          return true;
        } catch (e) {
          return false;
        }
      },
      subscribe: function (fn) {
        listeners.add(fn);
        return function () { listeners.delete(fn); };
      },
      close: function () {
        listeners.clear();
        if (channel) {
          try { channel.close(); } catch (e) { /* ignore */ }
          channel = null;
        }
      }
    };
  }

  function watchKey(key, handler, target) {
    var win = target || (typeof window !== 'undefined' ? window : null);
    if (!win || typeof win.addEventListener !== 'function') return function () {};
    var listener = function (event) {
      if (!event) return;
      if (event.key !== null && event.key !== undefined && event.key !== key) return;
      try { handler(event); } catch (e) { /* ignore */ }
    };
    win.addEventListener('storage', listener);
    return function () { win.removeEventListener('storage', listener); };
  }

  function parseDocument(raw) {
    if (!raw) return null;
    var doc;
    try { doc = JSON.parse(raw); } catch (e) { return null; }
    if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return null;
    if (doc.version !== DOC_VERSION) return null;
    var items;
    try { items = sanitizeEntries(doc.items); } catch (e) { return null; }
    return {
      items: items,
      rev: Number.isFinite(doc.rev) ? Number(doc.rev) : 0,
      savedAt: Number(doc.savedAt) || 0,
      clientId: typeof doc.clientId === 'string' ? doc.clientId : ''
    };
  }

  /**
   * 创建别名存储实例。
   * @param {object} [opts]
   * @param {Storage} [opts.storage] 默认 window.localStorage
   * @param {string} [opts.key] 默认 warehouse-bot.warehouse-items.v1
   * @param {string} [opts.channelName] 广播通道名
   * @param {object} [opts.bus] 可注入 createBus() 实例（测试用）
   * @param {function} [opts.now] 时间源（测试用）
   * @param {string} [opts.clientId] 标签页标识
   */
  function create(opts) {
    opts = opts || {};
    var key = opts.key || DATA_KEY;
    var storage = opts.storage || defaultStorage() || NOOP_STORAGE;
    var now = typeof opts.now === 'function' ? opts.now : Date.now;
    var clientId = opts.clientId || makeClientId();
    var bus = opts.bus || createBus(opts.channelName);
    var listeners = new Set();
    var lastRev = -1;
    var baseRev = 0;
    var savedAt = 0;
    var storageOff = null;
    var busOff = null;
    var started = false;

    function readDoc() {
      var raw = null;
      try { raw = storage.getItem(key); } catch (e) { return null; }
      var doc = parseDocument(raw);
      if (doc) {
        if (doc.rev > baseRev) baseRev = doc.rev;
        if (doc.savedAt > savedAt) savedAt = doc.savedAt;
      }
      return doc;
    }

    function emit(payload) {
      listeners.forEach(function (fn) {
        try { fn(payload); } catch (e) { /* 订阅方自行容错 */ }
      });
    }

    function onRemoteSignal() {
      var doc = readDoc();
      if (!doc) return;
      if (doc.rev <= lastRev) return;
      lastRev = doc.rev;
      baseRev = Math.max(baseRev, doc.rev);
      if (doc.savedAt > savedAt) savedAt = doc.savedAt;
      emit({ items: doc.items, rev: doc.rev, savedAt: doc.savedAt, source: 'remote' });
    }

    function start() {
      if (started) return;
      started = true;
      storageOff = watchKey(key, function () { onRemoteSignal(); });
      busOff = bus.subscribe(function (msg) {
        if (!msg || msg.type !== 'warehouse-items') return;
        if (msg.source && msg.source === clientId) return;
        onRemoteSignal();
      });
    }

    function load() {
      var doc = readDoc();
      if (!doc) return null;
      if (doc.rev > lastRev) lastRev = doc.rev;
      return { items: doc.items, rev: doc.rev, savedAt: doc.savedAt };
    }

    /**
     * 保存。默认只把 dirtyKeys 覆盖到已存条目上，避免冲掉其他标签页的修改；
     * 没有 dirtyKeys 时按全量覆盖处理；replaceAll 用于导入 / 清空。
     */
    function save(items, options) {
      options = options || {};
      var incoming = sanitizeEntries(items);
      var stored = readDoc();
      var storedItems = stored ? stored.items : [];
      var storedRev = stored ? stored.rev : 0;
      var merged;

      if (options.replaceAll || !storedItems.length) {
        merged = incoming;
      } else if (Array.isArray(options.dirtyKeys)) {
        var dirty = new Set(options.dirtyKeys);
        var deleted = new Set(options.deletedKeys || []);
        merged = storedItems.filter(function (entry) {
          var k = entryKey(entry);
          return !deleted.has(k) && !dirty.has(k);
        });
        incoming.forEach(function (entry) {
          var k = entryKey(entry);
          if (dirty.has(k) && !deleted.has(k)) merged.push(entry);
        });
      } else {
        merged = incoming;
      }

      var nextSavedAt = now();
      var rev = storedRev + 1;
      var persisted = true;
      try {
        storage.setItem(key, JSON.stringify({
          version: DOC_VERSION,
          rev: rev,
          savedAt: nextSavedAt,
          clientId: clientId,
          items: merged
        }));
      } catch (e) {
        persisted = false;
      }

      if (persisted) {
        baseRev = rev;
        lastRev = rev;
        savedAt = nextSavedAt;
        bus.post('warehouse-items', { rev: rev, savedAt: nextSavedAt, source: clientId });
      }

      return {
        items: merged,
        rev: persisted ? rev : storedRev,
        savedAt: persisted ? nextSavedAt : savedAt,
        persisted: persisted
      };
    }

    function subscribe(fn) {
      if (typeof fn !== 'function') return function () {};
      listeners.add(fn);
      start();
      return function () {
        listeners.delete(fn);
        if (!listeners.size && started) {
          started = false;
          if (storageOff) { storageOff(); storageOff = null; }
          if (busOff) { busOff(); busOff = null; }
        }
      };
    }

    function close() {
      listeners.clear();
      if (storageOff) { storageOff(); storageOff = null; }
      if (busOff) { busOff(); busOff = null; }
      started = false;
      if (bus && typeof bus.close === 'function') bus.close();
    }

    return {
      key: key,
      clientId: clientId,
      load: load,
      save: save,
      subscribe: subscribe,
      close: close,
      getRev: function () { return baseRev; },
      getSavedAt: function () { return savedAt; }
    };
  }

  return {
    version: VERSION,
    DATA_KEY: DATA_KEY,
    CHANNEL_NAME: CHANNEL_NAME,
    normalizeId: normalizeId,
    normalizeRegistry: normalizeRegistry,
    dedupeAliases: dedupeAliases,
    parseAliasText: parseAliasText,
    normalizeVariant: normalizeVariant,
    variantKey: variantKey,
    entryKey: entryKey,
    sanitizeEntries: sanitizeEntries,
    create: create,
    createBus: createBus,
    watchKey: watchKey
  };
});
