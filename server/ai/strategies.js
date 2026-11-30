/**
 * AI 決策策略：通用 + 模式特化（No Mercy 疊加、Liar 說謊與質疑、Teams 傳牌等）
 * 回傳的物件直接送進 GameEngine.handle(playerId, intent)，與真人共用驗證。
 */
import { face as faceOf, isWild } from '../engine/Card.js';

function pickBestTarget(g, p, preferFewest = true, level = 'normal') {
  const candidates = g.players.filter((o) => o !== p && !o.eliminated && !g.teams.sameTeam(p, o));
  const pool = candidates.length ? candidates : g.players.filter((o) => o !== p && !o.eliminated);
  if (!pool.length) return null;
  if (level === 'easy') return g.rng.pick(pool).id;
  pool.sort((a, b) => (preferFewest ? a.hand.length - b.hand.length : b.hand.length - a.hand.length));
  return pool[0].id;
}

function cardScore(g, p, card, level = 'normal') {
  const f = faceOf(card, g.side);
  let score = f.points || 0;
  // 留萬用牌作救命牌；且若開啟 +4 質疑且手上有當前同色牌，遵守官方規則盡量不偷出 wild4
  if (isWild(f)) {
    score -= p.hand.length > 3 ? (level === 'hard' ? 48 : 35) : -12;
    if (f.value === 'wild4' && g.options.challenge4 && !g.stack) {
      const hasActiveColor = p.hand.some((c) => c !== card && !isWild(faceOf(c, g.side)) && faceOf(c, g.side).color === g.activeColor);
      if (hasActiveColor) score -= 140;
    }
  }
  // 疊加時優先出最小的能疊的牌，留大牌保命
  if (g.stack && f.draw) score = 100 - f.draw * 5;
  // 功能牌優先壓制快出完的對手
  const next = g.players[g.nextIndex(g.idxOf(p.id), 1)];
  const threatCards = level === 'hard' ? 3 : 2;
  if (next && !g.teams.sameTeam(p, next) && next.hand.length <= threatCards) {
    if (f.draw || f.value === 'skip' || f.value === 'reverse' || f.value === 'skipAll') {
      score += level === 'hard' ? 68 : 45;
    }
  }
  // 困難 AI：優先出自己手上數量最多的顏色，增加下回合接牌機率
  if (level === 'hard' && !isWild(f)) {
    const colorCount = p.hand.filter((c) => faceOf(c, g.side).color === f.color).length;
    score += colorCount * 5;
  }
  if (f.value === 'discardAll') {
    const sameCol = p.hand.filter((c) => faceOf(c, g.side).color === f.color).length;
    score += sameCol * (level === 'hard' ? 24 : 18);
  }
  return score;
}

/** 幫 Liar 模式編造一個合法宣告 */
function makeBluffDeclaration(g, p) {
  const decl = g.mode.declarable?.(g);
  if (!decl) return null;
  if (g.stack) return { color: 'wild', value: 'wild4' };
  const top = g.topFace();
  const color = g.activeColor || g.rng.pick(decl.colors);
  if (g.rng.chance(0.75)) {
    const vals = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2'];
    return { color, value: g.rng.pick(vals) };
  }
  if (top && !isWild(top) && g.rng.chance(0.5)) {
    return { color: g.rng.pick(decl.colors), value: top.value };
  }
  return { color: 'wild', value: g.rng.chance(0.6) ? 'wild' : 'wild4' };
}

function casualColor(g, p) {
  const handCols = p.hand.map((c) => faceOf(c, g.side).color).filter((c) => g.colors().includes(c));
  return handCols.length ? g.rng.pick(handCols) : g.rng.pick(g.colors());
}

export function decidePending(g, p, level = 'normal') {
  const pend = g.pending;
  if (!pend) return null;
  if (pend.multi) {
    if (!pend.voters?.includes(p.id) || pend.votes[p.id] !== undefined) return null;
    if (pend.kind === 'pointTaken') {
      const target = pickBestTarget(g, p, true, level);
      return target ? { type: 'resolve', value: target } : null;
    }
    if (pend.kind === 'dareVeto') {
      const vetoP = level === 'hard' ? 0.25 : 0.12;
      return { type: 'resolve', value: g.rng.chance(vetoP) ? 'veto' : 'approve' };
    }
    return null;
  }
  if (pend.playerId !== p.id) return null;
  if (pend.kind === 'chooseColor' || pend.kind === 'roulette') {
    return { type: 'resolve', value: level === 'easy' ? casualColor(g, p) : g.favoriteColor(p) };
  }
  if (pend.kind === 'challenge4') {
    const pCh = level === 'easy' ? 0.2 : (level === 'hard' ? 0.48 : 0.35);
    return { type: 'resolve', value: g.rng.chance(pCh) ? 'challenge' : 'accept' };
  }
  if (pend.kind === 'dareChoice') {
    return { type: 'resolve', value: g.rng.chance(0.55) ? 'accept' : 'draw' };
  }
  if (pend.kind === 'darePerform') {
    return { type: 'resolve', value: 'done' };
  }
  return null;
}

export function decideLiarReaction(g, p, level = 'normal') {
  const w = g.liar;
  if (!w || w.playerId === p.id || p.eliminated || w.believers.has(p.id)) return null;
  const liarPlayer = g.player(w.playerId);
  if (g.teams.sameTeam(p, liarPlayer)) return { type: 'liarBelieve' };
  const others = Math.max(1, g.activeCount() - 1);
  const base = level === 'easy' ? 0.16 : (level === 'hard' ? 0.42 : 0.32);
  let prob = base / Math.sqrt(others);
  if (w.declared.value === 'wild4' || w.declared.value === 'draw2') prob += level === 'hard' ? 0.22 : 0.14;
  if (liarPlayer && liarPlayer.hand.length <= 1) prob += level === 'hard' ? 0.45 : 0.35;
  if (g.rng.chance(prob)) return { type: 'liarChallenge' };
  return { type: 'liarBelieve' };
}

export function decideTurn(g, p, level = 'normal') {
  if (g.phase !== 'playing' || g.currentPlayer() !== p || g.blockedReason(p)) return null;

  // 若剛抽過牌
  if (g.turn.hasDrawn) {
    const drawn = p.hand.find((c) => c.id === g.turn.drawnCardId);
    if (drawn && g.canPlayCard(p, drawn)) {
      return buildPlayIntent(g, p, drawn, false, null, level);
    }
    return { type: 'pass' };
  }

  // Teams 模式：隊友手牌少且自己還有傳牌次數時，傳好牌給隊友
  const passChance = level === 'easy' ? 0.08 : (level === 'hard' ? 0.5 : 0.25);
  if (g.teams.enabled && g.options.teamPass && !g.stack && p.passesLeft > 0 && p.hand.length > 3) {
    const mate = g.teams.teammates(p).find((m) => !m.eliminated && m.hand.length <= (level === 'hard' ? 3 : 2));
    if (mate && g.rng.chance(passChance)) {
      const gift = p.hand.find((c) => isWild(faceOf(c, g.side)))
        || p.hand.find((c) => faceOf(c, g.side).color === g.activeColor)
        || p.hand[0];
      if (gift) return { type: 'teamPass', cardId: gift.id, toId: mate.id };
    }
  }

  const playable = p.hand.filter((c) => g.canPlayCard(p, c));
  if (playable.length) {
    let chosen;
    if (level === 'easy') {
      chosen = g.rng.pick(playable);
    } else {
      playable.sort((a, b) => cardScore(g, p, b, level) - cardScore(g, p, a, level));
      chosen = playable[0];
    }
    // Liar 模式：有時誠實蓋牌混淆視聽
    if (g.mode.allowFaceDown && !g.stack && p.hand.length > 1 && g.rng.chance(level === 'hard' ? 0.28 : 0.18)) {
      const f = faceOf(chosen, g.side);
      return buildPlayIntent(g, p, chosen, true, { color: f.color, value: f.value }, level);
    }
    return buildPlayIntent(g, p, chosen, false, null, level);
  }

  // Liar 模式：沒牌可出時依手牌數決定吹牛機率
  const bluffChance = p.hand.length >= 12 ? 0.2 : (level === 'easy' ? 0.3 : 0.45);
  if (g.mode.allowFaceDown && !g.stack && p.hand.length > 0 && g.rng.chance(bluffChance)) {
    const junk = p.hand[p.hand.length - 1];
    const decl = makeBluffDeclaration(g, p);
    if (decl) return buildPlayIntent(g, p, junk, true, decl, level);
  }

  return { type: 'draw' };
}

function buildPlayIntent(g, p, card, faceDown, declare = null, level = 'normal') {
  const f = faceDown && declare ? g.mode.buildDeclaredFace(g, declare) : faceOf(card, g.side);
  const needs = g.mode.needs(f, g);
  const unoChance = level === 'easy' ? 0.55 : (level === 'hard' ? 0.98 : 0.85);
  const intent = {
    type: 'play',
    cardId: card.id,
    sayUno: p.hand.length === 2 ? g.rng.chance(unoChance) : false,
  };
  if (faceDown) {
    intent.faceDown = true;
    intent.declare = declare;
  }
  if (needs.includes('color')) {
    intent.color = level === 'easy' ? casualColor(g, p) : g.favoriteColor(p, card.id);
  }
  if (needs.includes('target')) {
    intent.targetId = pickBestTarget(g, p, true, level);
  }
  if (g.ext?.power?.[p.id] === 'green' && f.color2) {
    intent.useFlex = level === 'easy' ? g.rng.chance(0.4) : true;
  }
  return intent;
}
