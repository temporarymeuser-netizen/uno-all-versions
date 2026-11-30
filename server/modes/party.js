import { F } from '../engine/Card.js';
import { baseMode, extendMode, buildClassicDeck } from './base.js';

export default extendMode(baseMode, {
  id: 'party',
  name: 'UNO 派對版',
  tagline: '最多 12 人大廳！內建同牌搶出、全員指認與命運共同體綁定抽牌',
  badge: '12 人派對',
  accent: '#6366f1',
  minPlayers: 2,
  maxPlayers: 12,
  numberOnlyJumpIn: true,
  defaults: {
    jumpIn: true,
    challenge4: false,
  },

  setup(g) {
    g.ext.linked = null; // [idA, idB]
  },

  buildDeck() {
    // 雙副經典牌（216）+ 全員指認 ×8 + 命運共同體 ×8 = 232 張
    const deck = [...buildClassicDeck(), ...buildClassicDeck()];
    for (let i = 0; i < 8; i++) deck.push({ light: F('wild', 'pointTaken'), dark: null });
    for (let i = 0; i < 8; i++) deck.push({ light: F('wild', 'drawnTogether'), dark: null });
    return deck;
  },

  needs(f, g) {
    const req = baseMode.needs(f, g);
    if (f.value === 'drawnTogether' && g.activeCount() >= 2) req.push('target');
    return req;
  },

  resolveCard(g, p, f, ctx) {
    if (f.value === 'pointTaken') return [{ type: 'pointTaken' }];
    if (f.value === 'drawnTogether') return [{ type: 'drawnTogether', targetId: ctx.targetId }];
    return baseMode.resolveCard(g, p, f, ctx);
  },

  onCardsGiven(g, idx, cards, reason) {
    if (reason === 'linked' || !g.ext.linked || !cards.length) return;
    const p = g.players[idx];
    const [a, b] = g.ext.linked;
    if (p.id !== a && p.id !== b) return;
    const partnerId = p.id === a ? b : a;
    const partnerIdx = g.idxOf(partnerId);
    const partner = g.players[partnerIdx];
    if (!partner || partner.eliminated) { g.ext.linked = null; return; }
    g.emit('fx', { kind: 'linkedDraw', from: p.id, to: partner.id, amount: cards.length });
    g.giveCards(partnerIdx, cards.length, 'linked');
  },

  customEffects: {
    pointTaken(g) {
      const voters = g.activePlayers().map((p) => p.id);
      if (voters.length < 2) return;
      g.setPending('pointTaken', null, {}, 6500, {}, voters);
    },
    drawnTogether(g, eff, ctx) {
      const actor = g.players[ctx.actorIdx];
      const target = g.player(eff.targetId);
      if (!target || target.eliminated) return;
      // 綁定「被指定的玩家」與「出牌者」（若兩人同隊則改綁定目標與下家）
      let partner = actor;
      if (g.teams.sameTeam(actor, target) && g.activeCount() >= 3) {
        const next = g.players[g.nextIndex(ctx.actorIdx, 1)];
        if (next && next !== target) partner = next;
      }
      g.ext.linked = [partner.id, target.id];
      g.emit('linked', { pair: [...g.ext.linked] });
      g.emit('fx', { kind: 'linked', a: partner.id, b: target.id });
    },
  },

  customPending: {
    pointTaken: {
      validate(g, targetId, voterId) {
        const t = g.player(targetId);
        return !!t && !t.eliminated && t.id !== voterId;
      },
      finish(g, pend) {
        // 官方 Mattel 規則：Point Taken 同時解除場上的命運共同體綁定，且每位被指認的玩家依票數抽牌（上限 5 張）
        g.ext.linked = null;
        const counts = new Map();
        for (const vid of pend.voters) {
          let pick = pend.votes[vid];
          if (!pick) {
            const others = pend.voters.filter((id) => id !== vid);
            pick = g.rng.pick(others);
          }
          counts.set(pick, (counts.get(pick) || 0) + 1);
        }
        const entries = [...counts.entries()].map(([id, n]) => [id, Math.min(5, n)]);
        const maxV = Math.max(0, ...entries.map(([, n]) => n));
        const topIds = entries.filter(([, n]) => n === maxV).map(([id]) => id);
        g.emit('pointResult', { topIds, votes: Object.fromEntries(entries), penalty: maxV });
        for (const [id, drawN] of entries) {
          const idx = g.idxOf(id);
          if (idx >= 0 && !g.players[idx].eliminated) g.giveCards(idx, drawN, 'pointTaken');
        }
      },
    },
  },

  publicExtras(g) {
    return { linked: g.ext.linked ? [...g.ext.linked] : null };
  },
});
