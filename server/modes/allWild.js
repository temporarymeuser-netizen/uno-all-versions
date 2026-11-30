import { F } from '../engine/Card.js';
import { baseMode, extendMode } from './base.js';

export default extendMode(baseMode, {
  id: 'allWild',
  name: 'UNO 全萬用牌',
  tagline: '整副 112 張皆為萬用牌，免配對！指定 +2、雙重跳過與強制換牌',
  badge: '快節奏',
  accent: '#f59e0b',
  usesColor: false,
  defaults: {
    challenge4: false,
  },

  buildDeck() {
    const deck = [];
    const push = (value, count) => {
      for (let i = 0; i < count; i++) deck.push({ light: F('wild', value), dark: null });
    };
    push('wild', 20);
    push('wildReverse', 20);
    push('wildSkip', 20);
    push('wildSkip2', 8);
    push('wild2', 20);
    push('wild4', 8);
    push('wildTarget2', 8);
    push('wildSwap', 8);
    return deck;
  },

  isStarter() {
    return true;
  },

  canPlay(g, p, f) {
    if (g.stack) return !!(f.draw && f.draw >= g.stack.min);
    return true;
  },

  needs(f, g) {
    if ((f.value === 'wildTarget2' || f.value === 'wildSwap') && g.activeCount() >= 2) return ['target'];
    return [];
  },

  resolveCard(g, p, f, ctx) {
    switch (f.value) {
      case 'wildReverse': return [{ type: 'reverse' }];
      case 'wildSkip': return [{ type: 'skip', count: 1 }];
      case 'wildSkip2': return [{ type: 'skip', count: 2 }];
      case 'wild2': return [{ type: 'draw', amount: 2 }];
      case 'wild4': return [{ type: 'draw', amount: 4 }];
      case 'wildTarget2': return ctx.targetId ? [{ type: 'draw', amount: 2, targetId: ctx.targetId, skip: false }] : [];
      case 'wildSwap': return ctx.targetId ? [{ type: 'swapHands', targetId: ctx.targetId }] : [];
      default: return [];
    }
  },
});
