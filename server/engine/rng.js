import { randomBytes } from 'node:crypto';

/**
 * 可設定種子的亂數產生器（mulberry32）。
 * 沒有種子時使用 crypto 取得隨機種子，正式遊戲不可預測；測試時可重現。
 */
export function createRng(seed = null) {
  let s = seed == null ? randomBytes(4).readUInt32LE(0) : (seed >>> 0);
  const next = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int(min, max) { return min + Math.floor(next() * (max - min + 1)); },
    pick(arr) { return arr[Math.floor(next() * arr.length)]; },
    chance(p) { return next() < p; },
  };
}

export function shuffle(arr, rng) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

const ID_CHARS = 'abcdefghijkmnopqrstuvwxyz23456789';
export function randomId(rng, len = 6) {
  let s = '';
  for (let i = 0; i < len; i++) s += ID_CHARS[Math.floor(rng.next() * ID_CHARS.length)];
  return s;
}
