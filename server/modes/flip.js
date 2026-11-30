import { F, LIGHT_COLORS, DARK_COLORS } from '../engine/Card.js';
import { shuffle } from '../engine/rng.js';
import { baseMode, extendMode } from './base.js';

export default extendMode(baseMode, {
  id: 'flip',
  name: 'UNO 雙面翻轉',
  tagline: '淺／深雙面 3D 翻轉！深面含 +5、跳過全員與抽到指定色',
  badge: '3D 翻面',
  accent: '#a855f7',
  twoSided: true,
  defaults: {
    challenge4: false,
  },

  colors(g) {
    return g.side === 'dark' ? DARK_COLORS : LIGHT_COLORS;
  },

  buildDeck(rng) {
    const light = [];
    const dark = [];
    for (const color of LIGHT_COLORS) {
      for (let n = 1; n <= 9; n++) { light.push(F(color, String(n))); light.push(F(color, String(n))); }
      for (const v of ['draw1', 'reverse', 'skip', 'flip']) { light.push(F(color, v)); light.push(F(color, v)); }
    }
    for (let i = 0; i < 4; i++) { light.push(F('wild', 'wild')); light.push(F('wild', 'wild2')); }

    for (const color of DARK_COLORS) {
      for (let n = 1; n <= 9; n++) { dark.push(F(color, String(n))); dark.push(F(color, String(n))); }
      for (const v of ['draw5', 'reverse', 'skipAll', 'flip']) { dark.push(F(color, v)); dark.push(F(color, v)); }
    }
    for (let i = 0; i < 4; i++) { dark.push(F('wild', 'wild')); dark.push(F('wild', 'wildDrawColor')); }

    shuffle(dark, rng);
    return light.map((l, i) => ({ light: l, dark: dark[i] }));
  },

  resolveCard(g, p, f, ctx) {
    switch (f.value) {
      case 'flip': return [{ type: 'flip' }];
      case 'skip': return [{ type: 'skip', count: 1 }];
      case 'skipAll': return [{ type: 'skipAll' }];
      case 'reverse': return [{ type: 'reverse' }];
      case 'draw1': return [{ type: 'draw', amount: 1 }];
      case 'wild2': return [{ type: 'draw', amount: 2 }];
      case 'draw5': return [{ type: 'draw', amount: 5 }];
      case 'wildDrawColor': return [{ type: 'drawUntilColor', color: ctx.color }];
      default: return [];
    }
  },
});
