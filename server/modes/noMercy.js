import { F, isWild, LIGHT_COLORS } from '../engine/Card.js';
import { baseMode, extendMode } from './base.js';

export default extendMode(baseMode, {
  id: 'noMercy',
  name: 'UNO 毫不留情',
  tagline: '168 張暴力牌組！疊加 +10、0 傳牌、7 換牌、25 張即淘汰',
  badge: '硬核',
  accent: '#dc2626',
  mercyLimit: 25,
  defaults: {
    stacking: true,
    drawUntilPlayable: true,
    challenge4: false,
  },

  buildDeck() {
    const deck = [];
    const push = (color, value, count) => {
      for (let i = 0; i < count; i++) deck.push({ light: F(color, value), dark: null });
    };
    for (const color of LIGHT_COLORS) {
      for (let n = 0; n <= 9; n++) push(color, String(n), 2);
      push(color, 'draw2', 3);
      push(color, 'draw4', 2);
      push(color, 'skip', 3);
      push(color, 'reverse', 3);
      push(color, 'skipAll', 2);
      push(color, 'discardAll', 3);
    }
    push('wild', 'wildReverse4', 8);
    push('wild', 'wild6', 4);
    push('wild', 'wild10', 4);
    push('wild', 'wildRoulette', 8);
    return deck;
  },

  needs(f, g) {
    const req = [];
    if (isWild(f) && f.value !== 'wildRoulette') req.push('color');
    if (f.value === '7' && g.activeCount() >= 2) req.push('target');
    return req;
  },

  resolveCard(g, p, f, ctx) {
    switch (f.value) {
      case '0': return [{ type: 'rotateHands' }];
      case '7': return ctx.targetId ? [{ type: 'swapHands', targetId: ctx.targetId }] : [];
      case 'skip': return [{ type: 'skip', count: 1 }];
      case 'skipAll': return [{ type: 'skipAll' }];
      case 'reverse': return [{ type: 'reverse' }];
      case 'discardAll': return [{ type: 'discardAllColor', color: f.color }];
      case 'draw2': return [{ type: 'draw', amount: 2 }];
      case 'draw4': return [{ type: 'draw', amount: 4 }];
      case 'wildReverse4':
        // 官方規則：2 人局時反轉會把 +4 彈回出牌者自己（需疊牌或吃 +4）
        if (g.activeCount() === 2) return [{ type: 'reverse', noSkip: true }, { type: 'draw', amount: 4, selfOnTwo: true }];
        return [{ type: 'reverse', noSkip: true }, { type: 'draw', amount: 4 }];
      case 'wild6': return [{ type: 'draw', amount: 6 }];
      case 'wild10': return [{ type: 'draw', amount: 10 }];
      case 'wildRoulette': return [{ type: 'colorRoulette' }];
      default: return [];
    }
  },
});
