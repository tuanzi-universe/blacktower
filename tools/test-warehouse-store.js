'use strict';
const assert = require('assert');
const Store = require('../viewer/assets/warehouse-store.js');

let passed = 0;

function ok(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ok  ' + name);
  } catch (e) {
    console.error('  FAIL ' + name);
    throw e;
  }
}

function memStorage() {
  const map = new Map();
  return {
    getItem: key => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: key => { map.delete(key); },
    _map: map,
  };
}

function fakeBus() {
  const subs = new Set();
  return {
    supported: true,
    post: () => true,
    subscribe(fn) {
      subs.add(fn);
      return () => subs.delete(fn);
    },
    emit(msg) {
      subs.forEach(fn => fn(msg));
    },
    close() { subs.clear(); },
  };
}

function docOf(items, rev, savedAt) {
  return JSON.stringify({ version: 1, rev, savedAt: savedAt || 1000, clientId: 'other-tab', items });
}

const BASE_ENTRY = { id: 'coal_ore', name: '煤矿石', aliases: ['煤'] };
const ENTRY_B = { id: 'coal', name: '煤炭', aliases: [] };

console.log('== warehouse-store ==');

ok('normalizeId / normalizeRegistry', () => {
  assert.strictEqual(Store.normalizeId('  Minecraft:Coal_Ore '), 'coal_ore');
  assert.strictEqual(Store.normalizeRegistry('minecraft:Instant_Health'), 'instant_health');
  assert.strictEqual(Store.normalizeRegistry('FireResistance'), 'fire_resistance');
});

ok('dedupeAliases keeps first spelling, case-insensitive', () => {
  assert.deepStrictEqual(Store.dedupeAliases([' 煤 ', '煤', 'Coal', 'coal', '']), ['煤', 'Coal']);
  assert.deepStrictEqual(Store.parseAliasText('钻\n小钻石,钻剑，钻剑'), ['钻', '小钻石', '钻剑']);
});

ok('variantKey is order independent', () => {
  const a = Store.variantKey({ enchantments: ['mending', 'unbreaking'] });
  const b = Store.variantKey({ enchantments: ['unbreaking', 'mending'] });
  assert.strictEqual(a, b);
  const c = Store.variantKey({ effects: [5, 'speed'] });
  const d = Store.variantKey({ effects: ['speed', 5] });
  assert.strictEqual(c, d);
  assert.strictEqual(Store.variantKey(undefined), '');
});

ok('entryKey base and variant', () => {
  assert.strictEqual(Store.entryKey(BASE_ENTRY), 'coal_ore::');
  const key = Store.entryKey({ id: 'enchanted_book', name: '附魔书', variant: { enchantments: ['mending'] } });
  assert.strictEqual(key, 'enchanted_book::' + Store.variantKey({ enchantments: ['mending'] }));
});

ok('sanitizeEntries normalizes and rejects duplicates', () => {
  const out = Store.sanitizeEntries([
    { id: 'Minecraft:Coal_Ore', name: ' 煤矿石 ', aliases: ['煤', '煤', 'Coal'], extra: 1 },
    { id: 'enchanted_book', name: '附魔书', variant: { enchantments: ['Mending'], unknown: true } },
  ]);
  assert.strictEqual(out.length, 2);
  assert.strictEqual(out[0].id, 'coal_ore');
  assert.strictEqual(out[0].name, '煤矿石');
  assert.deepStrictEqual(out[0].aliases, ['煤', 'Coal']);
  assert.deepStrictEqual(out[1].variant, { enchantments: ['mending'] });
  assert.throws(() => Store.sanitizeEntries([BASE_ENTRY, { ...BASE_ENTRY }]), /重复/);
  assert.throws(() => Store.sanitizeEntries([{ id: 'coal', name: '  ' }]), /缺少 name/);
  assert.throws(() => Store.sanitizeEntries([{ id: 'coal', name: '煤炭', variant: {} }]), /variant/);
  assert.throws(() => Store.sanitizeEntries({ items: [] }), /items/);
});

ok('load returns null for empty / corrupt / wrong version', () => {
  const storage = memStorage();
  const store = Store.create({ storage, clientId: 'test' });
  assert.strictEqual(store.load(), null);
  storage.setItem(Store.DATA_KEY, '{oops');
  assert.strictEqual(store.load(), null);
  storage.setItem(Store.DATA_KEY, JSON.stringify({ version: 2, items: [] }));
  assert.strictEqual(store.load(), null);
});

ok('legacy draft without rev is readable', () => {
  const storage = memStorage();
  storage.setItem(Store.DATA_KEY, JSON.stringify({ version: 1, savedAt: 123, items: [BASE_ENTRY] }));
  const store = Store.create({ storage, clientId: 'test' });
  const doc = store.load();
  assert.ok(doc);
  assert.strictEqual(doc.rev, 0);
  assert.strictEqual(doc.savedAt, 123);
  assert.strictEqual(doc.items.length, 1);
});

ok('save increments rev and round-trips', () => {
  const storage = memStorage();
  let clock = 5000;
  const store = Store.create({ storage, clientId: 'test', now: () => clock++ });
  const first = store.save([BASE_ENTRY], { replaceAll: true });
  assert.strictEqual(first.persisted, true);
  assert.strictEqual(first.rev, 1);
  const second = store.save([BASE_ENTRY, ENTRY_B], { dirtyKeys: [Store.entryKey(ENTRY_B)] });
  assert.strictEqual(second.rev, 2);
  assert.strictEqual(second.items.length, 2);
  const doc = store.load();
  assert.strictEqual(doc.rev, 2);
  assert.strictEqual(doc.items.length, 2);
  const raw = JSON.parse(storage.getItem(Store.DATA_KEY));
  assert.strictEqual(raw.clientId, 'test');
});

ok('dirtyKeys merge keeps other-tab entries', () => {
  const storage = memStorage();
  const store = Store.create({ storage, clientId: 'tab-a' });
  const entryC = { id: 'iron_ingot', name: '铁锭', aliases: [] };
  storage.setItem(Store.DATA_KEY, docOf([BASE_ENTRY, ENTRY_B, entryC], 5));
  const updatedA = { ...BASE_ENTRY, aliases: ['煤', '黑煤'] };
  const result = store.save([updatedA], { dirtyKeys: [Store.entryKey(BASE_ENTRY)] });
  assert.strictEqual(result.rev, 6);
  assert.strictEqual(result.items.length, 3);
  const byId = new Map(result.items.map(e => [e.id, e]));
  assert.deepStrictEqual(byId.get('coal_ore').aliases, ['煤', '黑煤']);
  assert.ok(byId.get('coal'));
  assert.ok(byId.get('iron_ingot'));
});

ok('deletedKeys removes entry, dirtyKeys does not resurrect', () => {
  const storage = memStorage();
  const store = Store.create({ storage, clientId: 'tab-a' });
  storage.setItem(Store.DATA_KEY, docOf([BASE_ENTRY, ENTRY_B], 3));
  const result = store.save([BASE_ENTRY], {
    dirtyKeys: [Store.entryKey(BASE_ENTRY)],
    deletedKeys: [Store.entryKey(ENTRY_B)],
  });
  assert.strictEqual(result.items.length, 1);
  assert.strictEqual(result.items[0].id, 'coal_ore');
});

ok('replaceAll overwrites everything', () => {
  const storage = memStorage();
  const store = Store.create({ storage, clientId: 'tab-a' });
  storage.setItem(Store.DATA_KEY, docOf([BASE_ENTRY, ENTRY_B], 9));
  const result = store.save([ENTRY_B], { replaceAll: true });
  assert.strictEqual(result.rev, 10);
  assert.strictEqual(result.items.length, 1);
  const doc = store.load();
  assert.strictEqual(doc.items[0].id, 'coal');
});

ok('storage quota failure is returned, not thrown', () => {
  const storage = memStorage();
  const store = Store.create({ storage, clientId: 'test' });
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const result = store.save([BASE_ENTRY], { replaceAll: true });
  assert.strictEqual(result.persisted, false);
  assert.strictEqual(result.rev, 0);
  assert.strictEqual(result.items.length, 1);
});

ok('subscribe receives remote revisions once, ignores own clientId', () => {
  const storage = memStorage();
  const bus = fakeBus();
  const store = Store.create({ storage, clientId: 'tab-a', bus });
  const seen = [];
  const off = store.subscribe(payload => seen.push(payload));
  storage.setItem(Store.DATA_KEY, docOf([BASE_ENTRY], 4, 7000));
  bus.emit({ type: 'warehouse-items', source: 'tab-b', rev: 4 });
  bus.emit({ type: 'warehouse-items', source: 'tab-b', rev: 4 });
  bus.emit({ type: 'warehouse-items', source: 'tab-a', rev: 4 });
  assert.strictEqual(seen.length, 1);
  assert.strictEqual(seen[0].rev, 4);
  assert.strictEqual(seen[0].items.length, 1);
  storage.setItem(Store.DATA_KEY, docOf([BASE_ENTRY], 5, 8000));
  bus.emit({ type: 'warehouse-items', source: 'tab-b', rev: 5 });
  assert.strictEqual(seen.length, 2);
  assert.strictEqual(seen[1].rev, 5);
  off();
  bus.emit({ type: 'warehouse-items', source: 'tab-b', rev: 6 });
  assert.strictEqual(seen.length, 2);
});

ok('save broadcasts to bus with its rev', () => {
  const storage = memStorage();
  const bus = fakeBus();
  const posted = [];
  bus.post = (type, detail) => { posted.push({ type, detail }); return true; };
  const store = Store.create({ storage, clientId: 'tab-a', bus });
  store.save([BASE_ENTRY], { replaceAll: true });
  assert.strictEqual(posted.length, 1);
  assert.strictEqual(posted[0].type, 'warehouse-items');
  assert.strictEqual(posted[0].detail.source, 'tab-a');
  assert.strictEqual(posted[0].detail.rev, 1);
});

ok('watchKey without window returns a no-op', () => {
  const off = Store.watchKey('some-key', () => {});
  assert.strictEqual(typeof off, 'function');
  off();
});

console.log(`\n${passed} checks passed`);
