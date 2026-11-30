/**
 * 內建效果註冊表
 * 每個效果處理器簽名：(g: GameEngine, eff: Effect, ctx: TurnContext) => void
 *   ctx = { actorIdx, skip, noAdvance, nextOverride, face, color, targetId, hadColorMatch }
 * 模式可在 customEffects 中新增或覆寫效果，引擎會合併成同一張表。
 */
import { face as faceOf } from './Card.js';

export const builtinEffects = {
  /** 跳過 N 位玩家 */
  skip(g, eff, ctx) {
    const count = eff.count || 1;
    const victim = g.players[g.nextIndex(ctx.actorIdx, 1)];
    ctx.skip += count;
    g.emit('fx', { kind: count > 1 ? 'skip2' : 'skip', playerId: victim.id, count });
  },

  /** 反轉方向；剩兩人時等同跳過 */
  reverse(g, eff, ctx) {
    g.direction *= -1;
    g.emit('fx', { kind: 'reverse', direction: g.direction });
    if (g.activeCount() === 2 && !eff.noSkip) ctx.skip += 1;
  },

  /** 跳過所有人：出牌者再出一次 */
  skipAll(g, eff, ctx) {
    ctx.noAdvance = true;
    g.emit('fx', { kind: 'skipAll', playerId: g.players[ctx.actorIdx].id });
  },

  /** 罰抽：可疊加時累積到 g.stack，否則下家（或指定目標）直接抽 */
  draw(g, eff, ctx) {
    const amount = eff.amount;
    const bounceSelf = !!eff.selfOnTwo && g.activeCount() === 2;
    const victimIdx = bounceSelf
      ? ctx.actorIdx
      : (eff.targetId ? g.idxOf(eff.targetId) : g.nextIndex(ctx.actorIdx, 1));
    const victim = g.players[victimIdx];
    if (g.options.stacking && eff.stackable !== false && !eff.targetId) {
      const total = (g.stack?.total || 0) + amount;
      g.stack = { total, min: amount };
      if (bounceSelf) ctx.noAdvance = true;
      g.emit('fx', { kind: 'stack', amount, total, playerId: victim.id });
      return;
    }
    g.emit('fx', { kind: 'draw', amount, playerId: victim.id });
    g.giveCards(victimIdx, amount, 'penalty');
    if (eff.skip !== false && !eff.targetId) ctx.skip += 1;
  },

  /** 經典版萬用 +4：讓下家選擇接受或質疑 */
  challenge4(g, eff, ctx) {
    const victimIdx = g.nextIndex(ctx.actorIdx, 1);
    g.emit('fx', { kind: 'draw', amount: 4, playerId: g.players[victimIdx].id, pending: true });
    g.setPending('challenge4', victimIdx, { offenderId: g.players[ctx.actorIdx].id }, 10000, { guilty: !!ctx.hadColorMatch });
  },

  /** 與指定玩家交換手牌 */
  swapHands(g, eff, ctx) {
    const a = g.players[ctx.actorIdx];
    const b = g.player(eff.targetId);
    if (!b || b === a || b.eliminated) return;
    [a.hand, b.hand] = [b.hand, a.hand];
    for (const p of [a, b]) { p.saidUno = false; p.unoVulnerableUntil = 0; }
    g.emit('swap', { a: a.id, b: b.id });
  },

  /** 所有人依目前方向把手牌傳給下一位 */
  rotateHands(g, eff, ctx) {
    const order = [];
    let i = ctx.actorIdx;
    for (let k = 0; k < g.players.length; k++) {
      if (!g.players[i].eliminated) order.push(i);
      i = (i + g.direction + g.players.length) % g.players.length;
    }
    if (order.length < 2) return;
    const hands = order.map((idx) => g.players[idx].hand);
    order.forEach((idx, k) => {
      const from = (k - 1 + order.length) % order.length;
      g.players[idx].hand = hands[from];
      g.players[idx].saidUno = false;
      g.players[idx].unoVulnerableUntil = 0;
    });
    g.emit('rotate', { direction: g.direction, order: order.map((idx) => g.players[idx].id) });
  },

  /** 丟棄手上所有同色牌（放到頂牌下方） */
  discardAllColor(g, eff, ctx) {
    const p = g.players[ctx.actorIdx];
    const removed = p.hand.filter((c) => faceOf(c, g.side).color === eff.color);
    if (!removed.length) { g.emit('fx', { kind: 'discardAll', playerId: p.id, count: 0 }); return; }
    p.hand = p.hand.filter((c) => !removed.includes(c));
    g.discard.splice(g.discard.length - 1, 0, ...removed);
    g.emit('discardAll', { playerId: p.id, cards: removed.map((c) => ({ id: c.id, light: { ...c.light }, dark: c.dark ? { ...c.dark } : null })) });
    g.emit('fx', { kind: 'discardAll', playerId: p.id, count: removed.length });
    g.handleUnoAfterPlay(p, false);
  },

  /** Flip：全場翻面 */
  flip(g, eff, ctx) {
    g.side = g.side === 'light' ? 'dark' : 'light';
    g.declaredTop = null;
    g.stack = null;
    g.emit('flip', { side: g.side });
    const top = g.topFace();
    if (top.color === 'wild') {
      g.setPending('chooseColor', ctx.actorIdx, { reason: 'flip' }, 12000);
    } else {
      g.activeColor = top.color;
    }
  },

  /** 下家一直抽到指定顏色為止，並跳過 */
  drawUntilColor(g, eff, ctx) {
    const victimIdx = g.nextIndex(ctx.actorIdx, 1);
    g.emit('fx', { kind: 'drawColor', color: eff.color, playerId: g.players[victimIdx].id });
    g.drawUntil(victimIdx, (f) => f.color === eff.color);
    ctx.skip += 1;
  },

  /** No Mercy 輪盤：下家選色後翻到該色為止 */
  colorRoulette(g, eff, ctx) {
    const victimIdx = g.nextIndex(ctx.actorIdx, 1);
    g.emit('fx', { kind: 'roulette', playerId: g.players[victimIdx].id });
    g.setPending('roulette', victimIdx, {}, 12000);
  },
};

/**
 * 內建待決事項處理器
 * { validate(g, value) => bool, resolve(g, pending, value, ctx), defaultValue(g, pending) }
 */
export const builtinPending = {
  chooseColor: {
    validate: (g, v) => g.colors().includes(v),
    resolve(g, pending, value) {
      g.activeColor = value;
      g.emit('color', { color: value, playerId: pending.playerId });
    },
    defaultValue: (g, pending) => g.favoriteColor(g.player(pending.playerId)),
  },

  roulette: {
    validate: (g, v) => g.colors().includes(v),
    resolve(g, pending, value, ctx) {
      g.activeColor = value;
      g.emit('color', { color: value, playerId: pending.playerId });
      g.drawUntil(g.idxOf(pending.playerId), (f) => f.color === value);
      ctx.skip += 1;
    },
    defaultValue: (g) => g.rng.pick(g.colors()),
  },

  challenge4: {
    validate: (g, v) => v === 'accept' || v === 'challenge',
    resolve(g, pending, value, ctx) {
      const victimIdx = g.idxOf(pending.playerId);
      const offIdx = g.idxOf(pending.data.offenderId);
      if (value === 'challenge') {
        const guilty = pending.secret.guilty;
        g.emit('challenge4', { challengerId: pending.playerId, offenderId: pending.data.offenderId, guilty });
        if (guilty) {
          g.giveCards(offIdx, 4, 'challenge');
        } else {
          g.giveCards(victimIdx, 6, 'challenge');
          ctx.skip += 1;
        }
      } else {
        g.emit('fx', { kind: 'draw', amount: 4, playerId: pending.playerId });
        g.giveCards(victimIdx, 4, 'penalty');
        ctx.skip += 1;
      }
    },
    defaultValue: () => 'accept',
  },
};
