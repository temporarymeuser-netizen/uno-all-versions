import { F, LIGHT_COLORS, isWild } from '../engine/Card.js';
import { baseMode, extendMode } from './base.js';

/** 發牌機機率表：0張45%、1張22%、2張13%、3張9%、4張6%、5–8張5% */
export function rollLauncher(rng) {
  const r = rng.next();
  if (r < 0.45) return 0;
  if (r < 0.67) return 1;
  if (r < 0.80) return 2;
  if (r < 0.89) return 3;
  if (r < 0.95) return 4;
  return rng.int(5, 8);
}

function fireLauncher(g, idx, presses, untilHit = false) {
  const p = g.players[idx];
  const shots = [];
  let total = 0;
  const maxPresses = untilHit ? 8 : presses;
  for (let i = 0; i < maxPresses; i++) {
    let n = rollLauncher(g.rng);
    if (untilHit && i === maxPresses - 1 && n === 0) n = 2; // 避免連空 8 次卡住
    shots.push(n);
    total += n;
    if (untilHit && n > 0) break;
  }
  g.emit('launcher', { playerId: p.id, shots, total, untilHit });
  if (total > 0) return g.giveCards(idx, total, 'launcher');
  return [];
}

export default extendMode(baseMode, {
  id: 'attack',
  name: 'UNO 發牌機版',
  tagline: '點擊中央發牌機隨機噴出 0～多張牌！含空發驚喜、暴擊連發與 Hit Fire',
  badge: '發牌機',
  accent: '#14b8a6',
  hasLauncher: true,
  playAfterDraw: false,
  defaults: {
    challenge4: false,
    drawUntilPlayable: false,
  },

  buildDeck() {
    const deck = [];
    const push = (color, value, count) => {
      for (let i = 0; i < count; i++) deck.push({ light: F(color, value), dark: null });
    };
    for (const color of LIGHT_COLORS) {
      for (let n = 1; n <= 9; n++) push(color, String(n), 2);
      push(color, 'hit2', 2);
      push(color, 'skip', 2);
      push(color, 'reverse', 2);
      push(color, 'discardAll', 2);
    }
    push('wild', 'wild', 2);
    push('wild', 'wildFire', 2);
    push('wild', 'wildAllHit', 2);
    push('wild', 'tradeHands', 2);
    return deck; // 112 張
  },

  needs(f, g) {
    const req = [];
    if (isWild(f)) req.push('color');
    if (f.value === 'tradeHands' && g.activeCount() >= 2) req.push('target');
    return req;
  },

  drawForTurn(g, p, idx) {
    return fireLauncher(g, idx, 1, false);
  },

  resolveCard(g, p, f, ctx) {
    switch (f.value) {
      case 'skip': return [{ type: 'skip', count: 1 }];
      case 'reverse': return [{ type: 'reverse' }];
      case 'discardAll': return [{ type: 'discardAllColor', color: f.color }];
      case 'tradeHands': return ctx.targetId ? [{ type: 'swapHands', targetId: ctx.targetId }] : [];
      case 'hit2': return [{ type: 'launcherHit', presses: 2, untilHit: false }];
      case 'wildFire': return [{ type: 'launcherHit', presses: 1, untilHit: true }];
      case 'wildAllHit': return [{ type: 'launcherAllHit' }];
      default: return [];
    }
  },

  customEffects: {
    launcherHit(g, eff, ctx) {
      const victimIdx = g.nextIndex(ctx.actorIdx, 1);
      fireLauncher(g, victimIdx, eff.presses, eff.untilHit);
      ctx.skip += 1;
    },
    launcherAllHit(g, eff, ctx) {
      for (let i = 0; i < g.players.length; i++) {
        if (i === ctx.actorIdx || g.players[i].eliminated) continue;
        fireLauncher(g, i, 1, false);
      }
    },
  },
});
