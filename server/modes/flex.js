import { F, LIGHT_COLORS, isWild } from '../engine/Card.js';
import { baseMode, extendMode, buildClassicDeck } from './base.js';

const FLEX_VALUES = ['flexAll1', 'flexSkip2', 'flexDraw2', 'flexBonus'];

function togglePower(g, playerId) {
  const next = g.ext.power[playerId] === 'green' ? 'red' : 'green';
  g.ext.power[playerId] = next;
  g.emit('powerFlip', { playerId, state: next });
  checkAllRedReset(g);
}

function flipPower(g, playerId) {
  g.ext.power[playerId] = 'red';
  g.emit('powerFlip', { playerId, state: 'red' });
  checkAllRedReset(g);
}

function checkAllRedReset(g) {
  const active = g.activePlayers();
  if (active.every((p) => g.ext.power[p.id] === 'red')) {
    for (const p of active) g.ext.power[p.id] = 'green';
    g.emit('powerReset', { playerIds: active.map((p) => p.id) });
  }
}

export default extendMode(baseMode, {
  id: 'flex',
  name: 'UNO 彈性版',
  tagline: '雙色彈性牌＋綠／紅能力牌！啟動全體 +1、跳兩人、再出一回合',
  badge: '彈性能力',
  accent: '#10b981',
  defaults: {
    challenge4: false,
  },

  setup(g) {
    g.ext.power = {};
    for (const p of g.players) g.ext.power[p.id] = 'green';
  },

  buildDeck() {
    const deck = buildClassicDeck();
    // 官方 UNO Flex：部分數字牌（0 與 5）帶有翻面圖示，打出可翻轉自己能力牌
    for (const c of deck) {
      if (c.light.value === '0' || c.light.value === '5') c.light.flipPower = true;
    }
    // 加入 16 張雙色彈性牌 + 4 張 Wild All Flip（共 128 張）
    const pairs = [['red', 'blue'], ['yellow', 'green'], ['green', 'red'], ['blue', 'yellow']];
    for (const [c1, c2] of pairs) {
      for (const v of FLEX_VALUES) {
        deck.push({ light: F(c1, v, { color2: c2 }), dark: null });
      }
    }
    for (let i = 0; i < 4; i++) deck.push({ light: F('wild', 'wildAllFlip'), dark: null });
    return deck;
  },

  canPlay(g, p, f) {
    if (g.stack) return !!(f.draw && f.draw >= g.stack.min);
    if (isWild(f)) return true;
    const top = g.topFace();
    if (!top) return true;
    if (f.color === g.activeColor || (f.color2 && f.color2 === g.activeColor)) return true;
    return f.value === top.value;
  },

  resolveCard(g, p, f, ctx) {
    if (f.value === 'wildAllFlip') {
      for (const pl of g.activePlayers()) {
        g.ext.power[pl.id] = g.ext.power[pl.id] === 'green' ? 'red' : 'green';
      }
      g.emit('powerReset', { playerIds: g.activePlayers().map((pl) => pl.id), allFlip: true });
      checkAllRedReset(g);
      return [];
    }
    if (f.flipPower) togglePower(g, p.id);
    const isFlex = FLEX_VALUES.includes(f.value);
    if (isFlex) {
      const canUse = g.ext.power[p.id] === 'green' && ctx.useFlex;
      if (!canUse) return []; // 能力牌紅面或未開啟彈性時當普通雙色牌
      flipPower(g, p.id);
      if (f.value === 'flexAll1') return [{ type: 'flexAllDraw', amount: 1 }];
      if (f.value === 'flexSkip2') return [{ type: 'skip', count: 2 }];
      if (f.value === 'flexDraw2') return [{ type: 'draw', amount: 2 }];
      if (f.value === 'flexBonus') return [{ type: 'skipAll' }];
    }
    return baseMode.resolveCard(g, p, f, ctx);
  },

  customEffects: {
    flexAllDraw(g, eff, ctx) {
      g.emit('fx', { kind: 'flexAll', amount: eff.amount, playerId: g.players[ctx.actorIdx].id });
      for (let i = 0; i < g.players.length; i++) {
        if (i === ctx.actorIdx || g.players[i].eliminated) continue;
        g.giveCards(i, eff.amount, 'flex');
      }
    },
  },

  publicExtras(g) {
    return { power: { ...g.ext.power } };
  },
});
