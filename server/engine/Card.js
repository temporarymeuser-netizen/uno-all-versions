/**
 * 卡牌模型
 * Card = { id, light: Face, dark: Face|null }
 * Face = { color, value, draw?, points }
 *   color: 'red'|'yellow'|'green'|'blue'|'pink'|'teal'|'orange'|'purple'|'wild'
 *   value: '0'..'9' 或功能代號
 * 引擎一律透過 face(card, side) 取得「目前那一面」，非 Flip 模式只有 light 面。
 */

export const LIGHT_COLORS = ['red', 'yellow', 'green', 'blue'];
export const DARK_COLORS = ['pink', 'teal', 'orange', 'purple'];

/** 各牌值的共用屬性：draw = 抽牌數（可疊加）、points = 計分 */
const META = {
  skip: { points: 20 },
  reverse: { points: 20 },
  draw1: { points: 10, draw: 1 },
  draw2: { points: 20, draw: 2 },
  draw4: { points: 20, draw: 4 },
  draw5: { points: 20, draw: 5 },
  skipAll: { points: 30 },
  discardAll: { points: 30 },
  flip: { points: 20 },
  wild: { points: 50 },
  wild2: { points: 50, draw: 2 },
  wild4: { points: 50, draw: 4 },
  wild6: { points: 50, draw: 6 },
  wild10: { points: 50, draw: 10 },
  wildReverse4: { points: 50, draw: 4 },
  wildRoulette: { points: 50 },
  wildDrawColor: { points: 60 },
  // All Wild
  wildReverse: { points: 20 },
  wildSkip: { points: 20 },
  wildSkip2: { points: 30 },
  wildTarget2: { points: 30 },
  wildSwap: { points: 40 },
  // Attack（發牌機版）
  hit2: { points: 20 },
  wildFire: { points: 50 },
  wildAllHit: { points: 50 },
  tradeHands: { points: 30 },
  // Flex（彈性版）
  flexAll1: { points: 25 },
  flexSkip2: { points: 25 },
  flexDraw2: { points: 25, draw: 2 },
  flexBonus: { points: 25 },
  wildAllFlip: { points: 50 },
  // Party（派對版）
  pointTaken: { points: 30 },
  drawnTogether: { points: 30 },
  // Dare（大冒險版）
  dare: { points: 20 },
  wildDare: { points: 50 },
};

export function F(color, value, extra = null) {
  const meta = META[value] || { points: Number(value) || 0 };
  const f = { color, value: String(value), points: meta.points };
  if (meta.draw) f.draw = meta.draw;
  if (extra) Object.assign(f, extra);
  return f;
}

export const face = (card, side) => (side === 'dark' && card.dark ? card.dark : card.light);
export const otherFace = (card, side) => (side === 'dark' ? card.light : card.dark);
export const isWild = (f) => f.color === 'wild';
export const isNumber = (f) => /^\d$/.test(f.value);
export const sameFace = (a, b) => a.value === b.value && (isWild(a) ? isWild(b) : a.color === b.color);

/** 公開給前端的卡牌資料（深拷貝，避免外部修改） */
export function publicCard(card) {
  return { id: card.id, light: { ...card.light }, dark: card.dark ? { ...card.dark } : null };
}

/** 對手看到的卡：Flip 模式看得到「另一面」，其餘只看到卡背 */
export function hiddenCard(card, side) {
  if (!card.dark) return { id: card.id, light: null, dark: null };
  return side === 'dark'
    ? { id: card.id, light: { ...card.light }, dark: null }
    : { id: card.id, light: null, dark: { ...card.dark } };
}
