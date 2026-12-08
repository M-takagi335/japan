export function randomBelow(limit) {
  const value = new Uint32Array(1);
  const ceiling = 2 ** 32 - (2 ** 32 % limit);
  do { crypto.getRandomValues(value); } while (value[0] >= ceiling);
  return value[0] % limit;
}

export class Shuffle {
  constructor(total, random = randomBelow) {
    this.total = total;
    this.remaining = total;
    this.swaps = new Map();
    this.random = random;
    this.last = null;
  }

  next() {
    const reset = this.remaining === 0;
    if (reset) this.remaining = this.total;
    let index = this.random(this.remaining);
    if (reset && this.total > 1 && index === this.last) {
      index = (index + 1 + this.random(this.total - 1)) % this.total;
    }
    const tail = --this.remaining;
    const result = this.swaps.get(index) ?? index;
    if (index !== tail) this.swaps.set(index, this.swaps.get(tail) ?? tail);
    this.swaps.delete(tail);
    this.last = result;
    return result;
  }
}

export class Collection {
  constructor(storage) {
    this.storage = storage;
    this.key = 'kotoba.collection.v1';
  }

  entries() {
    return JSON.parse(this.storage.getItem(this.key) || '[]');
  }

  add(word) {
    const items = this.entries();
    if (items.some(item => item.word.id === word.id || item.word.title === word.title)) return null;
    const savedAt = new Date().toISOString();
    this.storage.setItem(this.key, JSON.stringify([{ word, savedAt }, ...items]));
    return savedAt;
  }

  remove(id, savedAt) {
    const items = this.entries();
    const kept = items.filter(item => item.word.id !== id || (savedAt && item.savedAt !== savedAt));
    if (kept.length !== items.length) this.storage.setItem(this.key, JSON.stringify(kept));
  }
}
