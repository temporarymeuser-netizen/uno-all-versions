import { F, isWild, isNumber, LIGHT_COLORS } from '../engine/Card.js';

export function buildClassicDeck() {
  const deck = [];
  for (const color of LIGHT_COLORS) {
    deck.push({ light: F(color, '0'), dark: null });
    for (let n = 1; n <= 9; n++) {
      deck.push({ light: F(color, String(n)), dark: null });
      deck.push({ light: F(color, String(n)), dark: null });
    }
    for (const v of ['skip', 'reverse', 'draw2']) {
      deck.push({ light: F(color, v), dark: null });
      deck.push({ light: F(color, v), dark: null });
    }
  }
  for (let i = 0; i < 4; i++) {
    deck.push({ light: F('wild', 'wild'), dark: null });
    deck.push({ light: F('wild', 'wild4'), dark: null });
  }
  return deck;
}

export const baseMode = {
  id: 'base',
  name: 'UNO',
  tagline: '',
  badge: '',
  accent: '#ef4444',
  minPlayers: 2,
  maxPlayers: 10,
  handSize: 7,
  usesColor: true,
  twoSided: false,
  allowFaceDown: false,
  mercyLimit: 0,
  defaultTeams: null,
  defaults: {
    stacking: false,
    drawUntilPlayable: false,
    jumpIn: false,
    challenge4: true,
    unoPenalty: 2,
    turnSeconds: 30,
    teamPass: true,
    passLimit: 3,
    liarWindowMs: 4000,
    liarLiePenalty: 4,
    liarFalsePenalty: 2,
  },

  buildDeck() {
    return buildClassicDeck();
  },

  isStarter(f) {
    return !isWild(f) && isNumber(f);
  },

  canPlay(g, p, f) {
    if (g.stack) return !!(f.draw && f.draw >= g.stack.min);
    if (isWild(f)) return true;
    const top = g.topFace();
    if (!top) return true;
    if (f.color === g.activeColor) return true;
    return f.value === top.value;
  },

  needs(f, g) {
    const req = [];
    if (g.mode.usesColor !== false && isWild(f)) req.push('color');
    return req;
  },

  drawForTurn(g, p, idx) {
    if (g.options.drawUntilPlayable) {
      return g.drawUntil(idx, (f) => g.canPlayFace(p, f));
    }
    return g.giveCards(idx, 1, 'draw');
  },

  resolveCard(g, p, f) {
    switch (f.value) {
      case 'skip': return [{ type: 'skip', count: 1 }];
      case 'reverse': return [{ type: 'reverse' }];
      case 'draw2': return [{ type: 'draw', amount: 2 }];
      case 'wild4':
        if (g.options.challenge4 && !g.options.stacking && !g.liar) return [{ type: 'challenge4' }];
        return [{ type: 'draw', amount: 4 }];
      default: return [];
    }
  },
};

export function extendMode(parent, overrides) {
  return {
    ...parent,
    ...overrides,
    defaults: { ...parent.defaults, ...(overrides.defaults || {}) },
  };
}
