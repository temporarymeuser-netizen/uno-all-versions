/**
 * StateView：依觀看者遮蔽狀態與事件
 * - 自己的手牌：完整資料 + needs（出牌前要選什麼）+ playable
 * - 隊友手牌：完整資料（組隊模式）
 * - 對手手牌：Flip 模式送「另一面」，其他模式只送張數
 */
import { face as faceOf, publicCard, hiddenCard } from './Card.js';

function cardForViewer(g, viewer, owner, card) {
  if (viewer && g.teams.canSee(viewer, owner)) return publicCard(card);
  return hiddenCard(card, g.side);
}

export function buildView(g, viewerId) {
  const viewer = g.player(viewerId);
  const now = g.now();
  const isTurn = !!viewer && g.phase === 'playing' && g.players[g.current] === viewer;
  const blocked = viewer ? g.blockedReason(viewer) : '觀戰中';

  const players = g.players.map((p) => {
    const visible = !!viewer && p !== viewer && g.teams.canSee(viewer, p);
    let hand = null;
    if (p !== viewer) {
      if (visible) hand = p.hand.map(publicCard);
      else if (g.mode.twoSided) hand = p.hand.map((c) => hiddenCard(c, g.side));
    }
    return {
      id: p.id, name: p.name, isBot: p.isBot, seat: p.seat, team: p.team,
      count: p.hand.length, eliminated: p.eliminated, saidUno: p.saidUno,
      vulnerable: p.unoVulnerableUntil > now, passesLeft: p.passesLeft,
      visible, hand,
    };
  });

  let me = null;
  if (viewer) {
    const mates = g.teams.teammates(viewer).filter((m) => !m.eliminated);
    me = {
      id: viewer.id,
      isTurn,
      blocked: isTurn ? blocked : null,
      hand: viewer.hand.map((c) => ({
        ...publicCard(c),
        needs: g.mode.needs(faceOf(c, g.side), g),
        playable: g.isPlayableNow(viewer, c),
      })),
      canDraw: isTurn && !blocked && !g.turn.hasDrawn,
      canPass: isTurn && !blocked && g.turn.hasDrawn,
      canUno: !viewer.eliminated && (
        (viewer.hand.length === 2 && isTurn && !viewer.saidUno && viewer.hand.some((c) => g.isPlayableNow(viewer, c)))
        || (viewer.hand.length === 1 && viewer.unoVulnerableUntil > now)
      ),
      canFaceDown: isTurn && !blocked && !!g.mode.allowFaceDown && !g.turn.hasDrawn,
      canTeamPass: isTurn && !blocked && g.teams.enabled && !!g.options.teamPass && !g.turn.hasDrawn && !g.stack
        && viewer.passesLeft > 0 && viewer.hand.length > 2 && mates.length > 0,
      mates: mates.map((m) => m.id),
    };
  }

  const pend = g.pending;
  const w = g.liar;
  return {
    version: g.version,
    serverNow: now,
    phase: g.phase,
    mode: {
      id: g.mode.id, name: g.mode.name, twoSided: !!g.mode.twoSided,
      allowFaceDown: !!g.mode.allowFaceDown, usesColor: g.mode.usesColor !== false,
      hasLauncher: !!g.mode.hasLauncher,
      declarable: g.mode.declarable ? g.mode.declarable(g) : null,
    },
    side: g.side,
    direction: g.direction,
    currentId: g.players[g.current]?.id,
    activeColor: g.activeColor,
    colors: g.colors(),
    stack: g.stack ? { ...g.stack } : null,
    drawCount: g.drawPile.length,
    discardCount: g.discard.length,
    totalCards: g.totalCards,
    discardTop: g.discard.slice(-5).map((c) => (g.hidden.has(c.id) ? { id: c.id, hidden: true } : publicCard(c))),
    declared: g.declaredTop && g.declaredTop.cardId === g.topCard()?.id ? { ...g.declaredTop.face } : null,
    topFace: g.topFace(),
    players,
    me,
    turn: { serial: g.turn.serial, deadline: g.turn.deadline, startedAt: g.turn.startedAt, hasDrawn: g.turn.hasDrawn, drawnCardId: g.turn.drawnCardId },
    pending: pend ? {
      id: pend.id, kind: pend.kind, playerId: pend.playerId,
      multi: !!pend.multi, voters: pend.voters, voted: pend.votes ? Object.keys(pend.votes) : null,
      data: pend.data, deadline: pend.deadline,
    } : null,
    liar: w ? {
      id: w.id, playerId: w.playerId, declared: w.declared, deadline: w.deadline,
      canChallenge: !!viewer && viewer.id !== w.playerId && !viewer.eliminated,
      believed: !!viewer && w.believers.has(viewer.id),
    } : null,
    teams: g.teams.info(),
    options: {
      turnSeconds: g.options.turnSeconds, unoPenalty: g.options.unoPenalty, stacking: g.options.stacking,
      jumpIn: g.options.jumpIn, passLimit: g.options.passLimit, teamPass: g.options.teamPass,
      liarLiePenalty: g.options.liarLiePenalty, liarFalsePenalty: g.options.liarFalsePenalty,
    },
    mercyLimit: g.mode.mercyLimit || 0,
    extras: g.mode.publicExtras ? g.mode.publicExtras(g, viewer) : null,
    winner: g.winner,
    results: g.results,
  };
}

/** 依觀看者過濾 / 遮蔽事件 */
export function redactEvents(g, events, viewerId) {
  const viewer = g.player(viewerId);
  const out = [];
  for (const e of events) {
    if (e._vis && !e._vis.includes(viewerId)) continue;
    const { _vis, _cardVis, ...rest } = e;
    if (e.type === 'draw') {
      const owner = g.player(e.playerId);
      if (!viewer || !g.teams.canSee(viewer, owner)) {
        rest.cards = e.cards.map((c) => hiddenCardFromPublic(c, g.side));
      }
    } else if (e.type === 'teamPass') {
      if (!_cardVis?.includes(viewerId)) rest.card = hiddenCardFromPublic(e.card, g.side);
    }
    out.push(rest);
  }
  return out;
}

function hiddenCardFromPublic(c, side) {
  if (!c.dark) return { id: c.id, light: null, dark: null };
  return side === 'dark' ? { id: c.id, light: c.light, dark: null } : { id: c.id, light: null, dark: c.dark };
}

export { cardForViewer };
