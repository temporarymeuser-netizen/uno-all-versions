import { F, LIGHT_COLORS } from '../engine/Card.js';
import { baseMode, extendMode, buildClassicDeck } from './base.js';
import { DARE_PROMPTS } from './data/dares.js';

export default extendMode(baseMode, {
  id: 'dare',
  name: 'UNO 大冒險版',
  tagline: '加入 Dare 牌！接受隨機真心話／大冒險挑戰，或直接罰抽牌',
  badge: '大冒險',
  accent: '#f97316',
  defaults: {
    challenge4: false,
  },

  buildDeck() {
    // 經典 108 張 + 有色 Dare ×8 + 萬用 Dare ×4 = 120 張
    const deck = buildClassicDeck();
    for (const color of LIGHT_COLORS) {
      deck.push({ light: F(color, 'dare'), dark: null });
      deck.push({ light: F(color, 'dare'), dark: null });
    }
    for (let i = 0; i < 4; i++) deck.push({ light: F('wild', 'wildDare'), dark: null });
    return deck;
  },

  resolveCard(g, p, f, ctx) {
    if (f.value === 'dare') return [{ type: 'dareChallenge', penalty: 2 }];
    if (f.value === 'wildDare') return [{ type: 'dareChallenge', penalty: 4 }];
    return baseMode.resolveCard(g, p, f, ctx);
  },

  customEffects: {
    dareChallenge(g, eff, ctx) {
      const victimIdx = g.nextIndex(ctx.actorIdx, 1);
      const prompt = g.rng.pick(DARE_PROMPTS);
      g.setPending('dareChoice', victimIdx, { penalty: eff.penalty, prompt }, 15000);
    },
  },

  customPending: {
    dareChoice: {
      validate: (g, v) => v === 'accept' || v === 'draw',
      resolve(g, pend, value, ctx) {
        const victimIdx = g.idxOf(pend.playerId);
        if (value === 'draw') {
          g.emit('fx', { kind: 'dareSkip', playerId: pend.playerId, amount: pend.data.penalty });
          g.giveCards(victimIdx, pend.data.penalty, 'dare');
          ctx.skip += 1;
        } else {
          g.emit('dareAccepted', { playerId: pend.playerId, prompt: pend.data.prompt });
          g.setPending('darePerform', victimIdx, { penalty: pend.data.penalty, prompt: pend.data.prompt }, 30000);
        }
      },
      defaultValue: () => 'draw',
    },

    darePerform: {
      validate: (g, v) => v === 'done' || v === 'giveup',
      resolve(g, pend, value, ctx) {
        const victimIdx = g.idxOf(pend.playerId);
        if (value === 'giveup') {
          g.emit('fx', { kind: 'dareSkip', playerId: pend.playerId, amount: pend.data.penalty });
          g.giveCards(victimIdx, pend.data.penalty, 'dare');
          ctx.skip += 1;
          return;
        }
        const voters = g.activePlayers().filter((p) => p.id !== pend.playerId).map((p) => p.id);
        if (!voters.length) return;
        g.setPending('dareVeto', null, {
          targetId: pend.playerId, penalty: pend.data.penalty, prompt: pend.data.prompt,
        }, 5500, {}, voters);
      },
      defaultValue: () => 'done',
    },

    dareVeto: {
      validate: (g, v) => v === 'approve' || v === 'veto',
      finish(g, pend, ctx) {
        let vetoes = 0;
        for (const vid of pend.voters) if (pend.votes[vid] === 'veto') vetoes++;
        const failed = vetoes > pend.voters.length / 2;
        g.emit('dareResult', { targetId: pend.data.targetId, passed: !failed, penalty: pend.data.penalty });
        if (failed) {
          const idx = g.idxOf(pend.data.targetId);
          if (idx >= 0) g.giveCards(idx, pend.data.penalty, 'dare');
          ctx.skip += 1;
        }
      },
    },
  },
});
