/**
 * GameEngine：模式無關的核心狀態機
 * - 回合流程、效果管線（effectQueue）、待決事項（pending）、Liar 抓包視窗
 * - 所有規則差異交給 mode 物件（牌組、canPlay、resolveCard、抽牌方式…）
 * - 所有對外操作都經過 handle(playerId, intent)，伺服器說了算
 */
import { createRng, shuffle, randomId } from './rng.js';
import { face as faceOf, isWild, isNumber, sameFace, publicCard, LIGHT_COLORS } from './Card.js';
import { builtinEffects, builtinPending } from './effects.js';
import { TeamManager } from './TeamManager.js';

export class GameError extends Error {}
const fail = (msg) => { throw new GameError(msg); };

export const UNO_CATCH_WINDOW_MS = 4500;

function sanitizeOptions(defaults, input) {
  const out = { ...defaults };
  for (const [k, v] of Object.entries(input || {})) {
    if (!(k in defaults)) continue;
    if (typeof defaults[k] === 'boolean') out[k] = !!v;
    else if (typeof defaults[k] === 'number' && Number.isFinite(Number(v))) out[k] = Number(v);
  }
  return out;
}

export class GameEngine {
  /**
   * @param {object} cfg
   * @param {object} cfg.mode     模式模組
   * @param {Array}  cfg.players  [{ id, name, isBot }]（依座位順序）
   * @param {object} cfg.options  房主設定（會依模式預設值過濾）
   * @param {object} cfg.teams    { enabled, count }
   */
  constructor({ mode, players, options = {}, teams = null, seed = null, now = () => Date.now() }) {
    this.mode = mode;
    this.options = sanitizeOptions(mode.defaults, options);
    mode.normalizeOptions?.(this.options);
    this.rng = createRng(seed);
    this.now = now;
    this.players = players.map((p, i) => ({
      id: p.id, name: p.name, isBot: !!p.isBot, seat: i,
      hand: [], eliminated: false, saidUno: false, unoVulnerableUntil: 0,
      passesLeft: this.options.passLimit ?? 0, team: null,
    }));
    this.teams = new TeamManager(this.players, teams);
    this.effects = { ...builtinEffects, ...(mode.customEffects || {}) };
    this.pendingHandlers = { ...builtinPending, ...(mode.customPending || {}) };
    this.direction = 1;
    this.current = 0;
    this.side = 'light';
    this.drawPile = [];
    this.discard = [];
    this.hidden = new Set();        // 蓋著的牌（Liar）
    this.declaredTop = null;        // { cardId, face }（Liar 宣告的有效頂牌）
    this.activeColor = null;
    this.stack = null;              // { total, min }
    this.pending = null;            // { id, kind, playerId, data, secret, deadline }
    this.pendingCtx = null;
    this.effectQueue = [];
    this.liar = null;               // 抓包視窗
    this.turn = { serial: 0, hasDrawn: false, drawnCardId: null, startedAt: 0, deadline: 0 };
    this.phase = 'playing';
    this.winner = null;
    this.results = null;
    this.events = [];
    this.version = 0;
    this.serial = 0;
    this.totalCards = 0;
    this.ext = {};                  // 模式自訂狀態（第二階段：能力牌、綁定…）
    mode.setup?.(this);
  }

  // ───────────────────────── 基本查詢 ─────────────────────────
  colors() { return this.mode.colors ? this.mode.colors(this) : LIGHT_COLORS; }
  player(id) { return this.players.find((p) => p.id === id) || null; }
  idxOf(id) { return this.players.findIndex((p) => p.id === id); }
  currentPlayer() { return this.players[this.current]; }
  activePlayers() { return this.players.filter((p) => !p.eliminated); }
  activeCount() { return this.activePlayers().length; }
  topCard() { return this.discard[this.discard.length - 1] || null; }
  faceOf(card) { return faceOf(card, this.side); }

  topFace() {
    const top = this.topCard();
    if (!top) return null;
    if (this.declaredTop && this.declaredTop.cardId === top.id) return this.declaredTop.face;
    return faceOf(top, this.side);
  }

  nextIndex(from, steps = 1) {
    const n = this.players.length;
    let i = from;
    for (let s = 0; s < steps; s++) {
      let guard = 0;
      do { i = (i + this.direction + n) % n; guard++; } while (this.players[i].eliminated && guard <= n);
    }
    return i;
  }

  canPlayFace(p, f) { return this.mode.canPlay(this, p, f); }
  canPlayCard(p, card) { return this.canPlayFace(p, faceOf(card, this.side)); }

  /** 不能做回合動作的原因（null 代表可以） */
  blockedReason(p) {
    if (this.phase !== 'playing') return '本局已結束';
    if (p.eliminated) return '你已被淘汰';
    if (this.pending) return '等待玩家做決定…';
    if (this.liar && (this.liar.playerId === p.id || this.liar.pendingWin)) return '等待抓包視窗結束';
    return null;
  }

  assertCanAct(p) {
    const r = this.blockedReason(p);
    if (r) fail(r);
  }

  canJumpIn(p, card) {
    if (!this.options.jumpIn || this.phase !== 'playing' || p.eliminated) return false;
    if (this.pending || this.liar || this.stack || this.declaredTop) return false;
    if (this.players[this.current] === p) return false;
    const f = faceOf(card, this.side);
    if (this.mode.numberOnlyJumpIn && !isNumber(f)) return false;
    const top = this.topFace();
    return !!top && !isWild(f) && f.color === top.color && f.value === top.value;
  }

  /** 前端高亮用：這張牌此刻能不能出 */
  isPlayableNow(p, card) {
    if (this.phase !== 'playing' || p.eliminated) return false;
    if (this.players[this.current] === p) {
      if (this.blockedReason(p)) return false;
      if (this.turn.hasDrawn && this.turn.drawnCardId !== card.id) return false;
      return this.canPlayCard(p, card);
    }
    return this.canJumpIn(p, card);
  }

  /** 手上最多的顏色（選色預設值 / AI） */
  favoriteColor(p, excludeId = null) {
    const colors = this.colors();
    const counts = Object.fromEntries(colors.map((c) => [c, 0]));
    for (const c of p?.hand || []) {
      if (c.id === excludeId) continue;
      const f = faceOf(c, this.side);
      if (f.color in counts) counts[f.color] += 1 + (f.points >= 20 ? 0.2 : 0);
    }
    let best = colors[0];
    let bestN = -1;
    for (const c of colors) if (counts[c] > bestN) { best = c; bestN = counts[c]; }
    return bestN > 0 ? best : this.rng.pick(colors);
  }

  // ───────────────────────── 事件 ─────────────────────────
  emit(type, data = {}, visibleTo = null) {
    const e = { type, ...data };
    if (visibleTo) e._vis = visibleTo;
    this.events.push(e);
  }

  drainEvents() {
    const e = this.events;
    this.events = [];
    return e;
  }

  // ───────────────────────── 開局 ─────────────────────────
  start() {
    const deck = this.mode.buildDeck(this.rng, this.options, this.players.length);
    shuffle(deck, this.rng);
    const used = new Set();
    for (const c of deck) {
      let id;
      do { id = randomId(this.rng, 7); } while (used.has(id));
      used.add(id);
      c.id = id;
    }
    this.drawPile = deck;
    this.totalCards = deck.length;
    const handSize = this.mode.handSize;
    for (let r = 0; r < handSize; r++) {
      for (const p of this.players) p.hand.push(this.drawPile.pop());
    }
    let starterIdx = -1;
    for (let i = this.drawPile.length - 1; i >= 0; i--) {
      if (this.mode.isStarter(faceOf(this.drawPile[i], this.side))) { starterIdx = i; break; }
    }
    const starter = starterIdx >= 0 ? this.drawPile.splice(starterIdx, 1)[0] : this.drawPile.pop();
    this.discard.push(starter);
    const f = faceOf(starter, this.side);
    this.activeColor = this.mode.usesColor === false ? null : (isWild(f) ? this.rng.pick(this.colors()) : f.color);
    this.current = this.rng.int(0, this.players.length - 1);
    this.emit('deal', { handSize, order: this.players.map((p) => p.id), starter: publicCard(starter) });
    this.mode.onStart?.(this);
    this.startTurn(this.current);
    this.version++;
  }

  // ───────────────────────── 牌堆操作 ─────────────────────────
  reshuffle() {
    if (this.discard.length <= 1) return false;
    const top = this.discard.pop();
    const rest = this.discard;
    this.discard = [top];
    for (const c of rest) this.hidden.delete(c.id);
    shuffle(rest, this.rng);
    this.drawPile = rest.concat(this.drawPile);
    this.emit('reshuffle', { count: rest.length });
    return true;
  }

  takeFromPile() {
    if (!this.drawPile.length) this.reshuffle();
    return this.drawPile.pop() || null;
  }

  deliver(idx, cards, reason) {
    const p = this.players[idx];
    if (!cards.length) return;
    p.hand.push(...cards);
    if (p.hand.length > 1) p.saidUno = false;
    p.unoVulnerableUntil = 0;
    this.emit('draw', { playerId: p.id, cards: cards.map(publicCard), reason, count: p.hand.length });
    this.mode.onCardsGiven?.(this, idx, cards, reason);
    if (this.mode.mercyLimit && !p.eliminated && p.hand.length >= this.mode.mercyLimit) this.eliminate(idx, 'mercy');
  }

  giveCards(idx, n, reason = 'draw') {
    const cards = [];
    for (let i = 0; i < n; i++) {
      const c = this.takeFromPile();
      if (!c) break;
      cards.push(c);
    }
    this.deliver(idx, cards, reason);
    return cards;
  }

  /** 一直抽到符合 pred 的牌（或牌堆耗盡 / 達到淘汰門檻） */
  drawUntil(idx, pred, max = 80) {
    const p = this.players[idx];
    const cards = [];
    const limit = this.mode.mercyLimit || Infinity;
    while (cards.length < max) {
      const c = this.takeFromPile();
      if (!c) break;
      cards.push(c);
      if (pred(faceOf(c, this.side), c)) break;
      if (p.hand.length + cards.length >= limit) break;
    }
    this.deliver(idx, cards, 'draw');
    return cards;
  }

  eliminate(idx, reason) {
    const p = this.players[idx];
    if (p.eliminated) return;
    p.eliminated = true;
    const returned = p.hand.splice(0);
    shuffle(returned, this.rng);
    this.drawPile.unshift(...returned);
    p.saidUno = false;
    p.unoVulnerableUntil = 0;
    this.emit('eliminate', { playerId: p.id, reason, count: returned.length });
  }

  // ───────────────────────── 勝負 ─────────────────────────
  checkWinner() {
    if (this.phase !== 'playing') return true;
    const emptied = this.players.findIndex((p) => !p.eliminated && p.hand.length === 0 && !(this.liar && this.liar.playerId === p.id));
    if (emptied >= 0) { this.declareWinner(emptied, 'empty'); return true; }
    if (this.teams.enabled) {
      const alive = this.teams.aliveTeams();
      if (alive.length <= 1) {
        const idx = this.players.findIndex((p) => !p.eliminated);
        if (idx >= 0) { this.declareWinner(idx, 'lastStanding'); return true; }
      }
    } else {
      const alive = this.activePlayers();
      if (alive.length <= 1 && alive[0]) { this.declareWinner(this.idxOf(alive[0].id), 'lastStanding'); return true; }
    }
    return false;
  }

  declareWinner(idx, reason) {
    const p = this.players[idx];
    const winners = this.teams.enabled ? this.players.filter((o) => o.team === p.team) : [p];
    this.phase = 'over';
    this.pending = null;
    this.pendingCtx = null;
    this.liar = null;
    this.effectQueue = [];
    this.stack = null;
    const winIds = new Set(winners.map((w) => w.id));
    this.results = this.players
      .map((o) => ({
        id: o.id, name: o.name, team: o.team, eliminated: o.eliminated, winner: winIds.has(o.id),
        cards: o.hand.length, points: o.hand.reduce((s, c) => s + (faceOf(c, this.side).points || 0), 0),
      }))
      .sort((a, b) => (b.winner - a.winner) || (a.eliminated - b.eliminated) || (a.points - b.points));
    this.winner = { playerIds: [...winIds], team: this.teams.enabled ? p.team : null, by: p.id, reason };
    this.emit('win', { ...this.winner });
  }

  // ───────────────────────── 回合 ─────────────────────────
  startTurn(idx) {
    const now = this.now();
    this.current = idx;
    this.turn = {
      serial: this.turn.serial + 1, hasDrawn: false, drawnCardId: null,
      startedAt: now, deadline: now + this.options.turnSeconds * 1000,
    };
    this.emit('turn', { playerId: this.players[idx].id, serial: this.turn.serial });
    this.mode.onTurnStart?.(this, idx);
  }

  advanceFrom(idx) {
    this.startTurn(this.nextIndex(idx, 1));
  }

  setPending(kind, idx, data = {}, ms = 12000, secret = {}, multiVoters = null) {
    this.pending = {
      id: ++this.serial,
      kind,
      playerId: idx != null ? this.players[idx].id : null,
      multi: !!multiVoters,
      voters: multiVoters ? [...multiVoters] : null,
      votes: multiVoters ? {} : null,
      data,
      secret,
      deadline: this.now() + ms,
    };
    this.emit('pending', { kind, playerId: this.pending.playerId, multi: this.pending.multi, voters: this.pending.voters, data });
  }

  runQueue(ctx) {
    while (this.effectQueue.length && this.phase === 'playing') {
      if (this.pending) break;
      const eff = this.effectQueue.shift();
      const handler = this.effects[eff.type];
      if (!handler) throw new Error(`未知的效果：${eff.type}`);
      handler(this, eff, ctx);
    }
    if (this.phase !== 'playing') return;
    if (this.pending) { this.pendingCtx = ctx; return; }
    this.pendingCtx = null;
    if (this.checkWinner()) return;
    this.finishTurn(ctx);
  }

  finishTurn(ctx) {
    const actor = this.players[ctx.actorIdx];
    let next;
    if (ctx.nextOverride != null) next = ctx.nextOverride;
    else if (ctx.noAdvance && !actor.eliminated) next = ctx.actorIdx;
    else next = this.nextIndex(ctx.actorIdx, 1 + ctx.skip);
    this.startTurn(next);
  }

  // ───────────────────────── 對外入口 ─────────────────────────
  handle(playerId, intent = {}) {
    if (this.phase !== 'playing') return { ok: false, error: '本局已結束' };
    const p = this.player(playerId);
    if (!p) return { ok: false, error: '你不在這局遊戲中' };
    const fn = this.intents[intent.type] || this.mode.customActions?.[intent.type];
    if (!fn) return { ok: false, error: '未知的操作' };
    try {
      fn.call(this, p, intent, this);
      this.version++;
      return { ok: true };
    } catch (e) {
      if (e instanceof GameError) return { ok: false, error: e.message };
      throw e;
    }
  }

  get intents() {
    return INTENTS;
  }

  handleUnoAfterPlay(p, sayUno) {
    if (p.hand.length === 1) {
      if (sayUno || p.saidUno) {
        const alreadyAnnounced = p.saidUno;
        p.saidUno = true;
        p.unoVulnerableUntil = 0;
        if (!alreadyAnnounced) this.emit('uno', { playerId: p.id });
      } else {
        p.unoVulnerableUntil = this.now() + UNO_CATCH_WINDOW_MS;
      }
    } else if (p.hand.length !== 1) {
      p.saidUno = false;
    }
  }

  // ───────────────────────── Liar 抓包視窗 ─────────────────────────
  openLiarWindow(p, card, actual, declared, snapshot) {
    this.liar = {
      id: ++this.serial, playerId: p.id, cardId: card.id, actual: { ...actual }, declared: { ...declared },
      snapshot, deadline: this.now() + (this.options.liarWindowMs || 4000), pendingWin: false, believers: new Set(),
    };
    this.emit('liarWindow', { playerId: p.id, declared: { ...declared }, deadline: this.liar.deadline });
  }

  closeLiarWindow(reason) {
    const w = this.liar;
    if (!w) return;
    this.liar = null;
    this.emit('liarClosed', { playerId: w.playerId, reason });
    if (w.pendingWin && this.phase === 'playing') this.declareWinner(this.idxOf(w.playerId), 'empty');
  }

  snapshot() {
    return structuredClone({
      hands: this.players.map((p) => p.hand),
      meta: this.players.map((p) => ({ saidUno: p.saidUno, unoVulnerableUntil: p.unoVulnerableUntil, eliminated: p.eliminated, passesLeft: p.passesLeft })),
      drawPile: this.drawPile, discard: this.discard, current: this.current, direction: this.direction,
      activeColor: this.activeColor, stack: this.stack, side: this.side, turn: this.turn,
      hidden: [...this.hidden], declaredTop: this.declaredTop, ext: this.ext,
    });
  }

  restore(s) {
    this.players.forEach((p, i) => { p.hand = s.hands[i]; Object.assign(p, s.meta[i]); });
    this.drawPile = s.drawPile;
    this.discard = s.discard;
    this.current = s.current;
    this.direction = s.direction;
    this.activeColor = s.activeColor;
    this.stack = s.stack;
    this.side = s.side;
    this.turn = s.turn;
    this.hidden = new Set(s.hidden);
    this.declaredTop = s.declaredTop;
    this.ext = s.ext;
    this.pending = null;
    this.pendingCtx = null;
    this.effectQueue = [];
  }

  // ───────────────────────── 計時 ─────────────────────────
  /** 處理到期事項，回傳是否有狀態變動 */
  tick(now = this.now()) {
    if (this.phase !== 'playing') return false;
    let changed = false;
    if (this.liar && now >= this.liar.deadline) { this.closeLiarWindow('timeout'); changed = true; }
    if (this.phase === 'playing' && this.pending && now >= this.pending.deadline) {
      const pend = this.pending;
      const h = this.pendingHandlers[pend.kind];
      if (pend.multi) this.finishMultiPending(pend, true);
      else this.resolvePendingInternal(pend, h.defaultValue(this, pend), true);
      changed = true;
    }
    for (const p of this.players) {
      if (p.unoVulnerableUntil && now >= p.unoVulnerableUntil) { p.unoVulnerableUntil = 0; changed = true; }
    }
    if (changed) this.version++;
    return changed;
  }

  isTurnExpired(now = this.now()) {
    if (this.phase !== 'playing' || this.pending) return false;
    const p = this.currentPlayer();
    if (this.blockedReason(p)) return false;
    return now >= this.turn.deadline;
  }

  nextDeadline() {
    if (this.phase !== 'playing') return null;
    const list = [this.turn.deadline];
    if (this.liar) list.push(this.liar.deadline);
    if (this.pending) list.push(this.pending.deadline);
    for (const p of this.players) if (p.unoVulnerableUntil) list.push(p.unoVulnerableUntil);
    return Math.min(...list);
  }

  resolvePendingInternal(pend, value, auto = false) {
    const h = this.pendingHandlers[pend.kind];
    const ctx = this.pendingCtx || { actorIdx: this.current, skip: 0 };
    this.pending = null;
    this.emit('resolved', { kind: pend.kind, playerId: pend.playerId, value, auto });
    h.resolve(this, pend, value, ctx);
    if (this.phase !== 'playing') return;
    if (this.pending) { this.pendingCtx = ctx; return; }
    this.runQueue(ctx);
  }

  finishMultiPending(pend, auto = false) {
    const h = this.pendingHandlers[pend.kind];
    const ctx = this.pendingCtx || { actorIdx: this.current, skip: 0 };
    this.pending = null;
    this.emit('resolved', { kind: pend.kind, multi: true, votes: pend.votes, auto });
    h.finish(this, pend, ctx);
    if (this.phase !== 'playing') return;
    if (this.pending) { this.pendingCtx = ctx; return; }
    this.runQueue(ctx);
  }
}

// ───────────────────────── 玩家意圖 ─────────────────────────
const INTENTS = {
  play(p, it) {
    const idx = this.idxOf(p.id);
    if (p.eliminated) fail('你已被淘汰');
    const card = p.hand.find((c) => c.id === it.cardId);
    if (!card) fail('手上沒有這張牌');
    const isTurn = idx === this.current;
    let jumping = false;
    if (!isTurn) {
      if (!this.canJumpIn(p, card)) fail('還沒輪到你');
      jumping = true;
    } else {
      this.assertCanAct(p);
      if (this.turn.hasDrawn && this.turn.drawnCardId !== card.id) fail('抽牌後只能出剛抽到的那張牌');
    }
    const realFace = faceOf(card, this.side);
    let effFace = realFace;
    const faceDown = !!it.faceDown;
    if (faceDown) {
      if (!this.mode.allowFaceDown || jumping) fail('此模式不能蓋牌出牌');
      effFace = this.mode.buildDeclaredFace?.(this, it.declare);
      if (!effFace) fail('宣告的牌不正確');
      if (!this.canPlayFace(p, effFace)) fail('宣告的牌不能接在目前的牌上');
    } else if (!jumping && !this.canPlayCard(p, card)) {
      fail('這張牌現在不能出');
    }
    const needs = this.mode.needs(effFace, this);
    let color = null;
    let targetId = null;
    if (needs.includes('color')) {
      if (!this.colors().includes(it.color)) fail('請先選擇顏色');
      color = it.color;
    }
    if (needs.includes('target')) {
      const t = this.player(it.targetId);
      if (!t || t === p || t.eliminated) fail('請選擇目標玩家');
      targetId = t.id;
    }
    // ── 驗證完成，開始改變狀態 ──
    if (this.liar && isTurn) this.closeLiarWindow('acted');
    const hadColorMatch = p.hand.some((c) => c !== card && !isWild(faceOf(c, this.side)) && faceOf(c, this.side).color === this.activeColor);
    const snap = faceDown ? this.snapshot() : null;
    p.hand.splice(p.hand.indexOf(card), 1);
    this.discard.push(card);
    if (faceDown) this.hidden.add(card.id);
    this.declaredTop = faceDown ? { cardId: card.id, face: { ...effFace } } : null;
    if (this.mode.usesColor === false) this.activeColor = null;
    else this.activeColor = isWild(effFace) ? (color || this.activeColor) : effFace.color;
    if (jumping) {
      if (this.turn.hasDrawn) this.turn.hasDrawn = false;
      this.current = idx;
      this.emit('fx', { kind: 'jumpIn', playerId: p.id });
    }
    this.emit('play', {
      playerId: p.id,
      card: faceDown ? { id: card.id, hidden: true } : publicCard(card),
      faceDown, declared: faceDown ? { ...effFace } : null,
      color: this.activeColor, targetId, remaining: p.hand.length,
    });
    this.handleUnoAfterPlay(p, it.sayUno);
    const ctx = {
      actorIdx: idx, skip: 0, noAdvance: false, nextOverride: null,
      face: effFace, color, targetId, hadColorMatch, useFlex: !!it.useFlex,
    };
    if (faceDown) this.openLiarWindow(p, card, realFace, effFace, snap);
    if (p.hand.length === 0) {
      if (faceDown) {
        this.liar.pendingWin = true;
      } else {
        // 官方規則：最後一張打出 +2/+4 結束牌局時，下家仍需抽完懲罰牌再結算計分
        if (effFace.draw && !this.options.stacking && !targetId) {
          this.giveCards(this.nextIndex(idx, 1), effFace.draw, 'penalty');
        }
        this.declareWinner(idx, 'empty');
        return;
      }
    }
    this.effectQueue = this.mode.resolveCard(this, p, effFace, ctx) || [];
    this.runQueue(ctx);
  },

  draw(p) {
    const idx = this.idxOf(p.id);
    if (idx !== this.current) fail('還沒輪到你');
    this.assertCanAct(p);
    if (this.turn.hasDrawn) fail('這回合已經抽過牌了');
    if (this.liar) this.closeLiarWindow('acted');
    if (this.stack) {
      const total = this.stack.total;
      this.stack = null;
      this.emit('fx', { kind: 'stackTake', amount: total, playerId: p.id });
      this.giveCards(idx, total, 'stack');
      if (this.checkWinner()) return;
      this.advanceFrom(idx);
      return;
    }
    const cards = this.mode.drawForTurn(this, p, idx) || [];
    if (this.phase !== 'playing') return;
    if (this.checkWinner()) return;
    if (p.eliminated) { this.advanceFrom(idx); return; }
    const last = cards[cards.length - 1];
    if (this.mode.playAfterDraw !== false && last && this.canPlayCard(p, last)) {
      this.turn.hasDrawn = true;
      this.turn.drawnCardId = last.id;
      this.turn.deadline = Math.max(this.turn.deadline, this.now() + 10000);
    } else {
      this.advanceFrom(idx);
    }
  },

  pass(p) {
    const idx = this.idxOf(p.id);
    if (idx !== this.current) fail('還沒輪到你');
    this.assertCanAct(p);
    if (!this.turn.hasDrawn) fail('要先抽牌才能結束回合');
    this.advanceFrom(idx);
  },

  uno(p) {
    if (p.eliminated) fail('你已被淘汰');
    const isTurn = this.players[this.current] === p;
    if (p.hand.length === 1 && p.unoVulnerableUntil) {
      p.saidUno = true;
      p.unoVulnerableUntil = 0;
      this.emit('uno', { playerId: p.id });
      return;
    }
    if (p.hand.length === 2 && isTurn && p.hand.some((c) => this.isPlayableNow(p, c))) {
      if (!p.saidUno) { p.saidUno = true; this.emit('uno', { playerId: p.id, early: true }); }
      return;
    }
    if (p.hand.length === 1 && p.saidUno) return;
    fail('剩下 1～2 張牌時才能喊 UNO');
  },

  catch(p, it) {
    const t = this.player(it.targetId);
    if (!t || t === p) fail('找不到這位玩家');
    if (!(t.unoVulnerableUntil > this.now())) fail('來不及了，對方已經安全');
    t.unoVulnerableUntil = 0;
    this.emit('caught', { by: p.id, target: t.id, amount: this.options.unoPenalty });
    this.giveCards(this.idxOf(t.id), this.options.unoPenalty, 'uno');
    this.checkWinner();
  },

  resolve(p, it) {
    const pend = this.pending;
    if (!pend) fail('現在不需要你做決定');
    const h = this.pendingHandlers[pend.kind];
    if (pend.multi) {
      if (!pend.voters.includes(p.id)) fail('你不需要參與此次投票');
      if (pend.votes[p.id] !== undefined) fail('你已經投過票了');
      if (!h.validate(this, it.value, p.id)) fail('選擇無效');
      pend.votes[p.id] = it.value;
      this.emit('voted', { kind: pend.kind, playerId: p.id });
      if (pend.voters.every((vid) => pend.votes[vid] !== undefined)) {
        this.finishMultiPending(pend, false);
      }
      return;
    }
    if (pend.playerId !== p.id) fail('現在不需要你做決定');
    if (!h.validate(this, it.value, p.id)) fail('選擇無效');
    this.resolvePendingInternal(pend, it.value);
  },

  liarChallenge(p) {
    const w = this.liar;
    if (!w) fail('現在沒有可以抓包的牌');
    if (w.playerId === p.id) fail('不能抓自己');
    if (p.eliminated) fail('你已被淘汰');
    this.liar = null;
    const liarIdx = this.idxOf(w.playerId);
    const card = this.discard.find((c) => c.id === w.cardId);
    const lied = !sameFace(w.actual, w.declared);
    this.emit('liarReveal', { playerId: w.playerId, challengerId: p.id, card: publicCard(card), declared: w.declared, lied });
    if (lied) {
      this.restore(w.snapshot);
      this.emit('revert', { playerId: w.playerId });
      this.giveCards(liarIdx, this.options.liarLiePenalty, 'liar');
      if (this.checkWinner()) return;
      this.advanceFrom(liarIdx);
    } else {
      this.hidden.delete(card.id);
      this.giveCards(this.idxOf(p.id), this.options.liarFalsePenalty, 'liar');
      if (w.pendingWin) { this.declareWinner(liarIdx, 'empty'); return; }
      this.checkWinner();
    }
  },

  liarBelieve(p) {
    const w = this.liar;
    if (!w || w.playerId === p.id) return;
    w.believers.add(p.id);
    this.emit('believe', { playerId: p.id });
    const others = this.players.filter((o) => !o.eliminated && o.id !== w.playerId);
    if (others.every((o) => w.believers.has(o.id))) this.closeLiarWindow('believed');
  },

  teamPass(p, it) {
    if (!this.teams.enabled || !this.options.teamPass) fail('未開啟傳牌功能');
    const idx = this.idxOf(p.id);
    if (idx !== this.current) fail('還沒輪到你');
    this.assertCanAct(p);
    if (this.turn.hasDrawn) fail('抽牌後不能傳牌');
    if (this.stack) fail('疊加中不能傳牌');
    if (p.passesLeft <= 0) fail('本局傳牌次數已用完');
    if (p.hand.length <= 2) fail('手牌剩 2 張以下不能傳牌');
    const card = p.hand.find((c) => c.id === it.cardId);
    if (!card) fail('手上沒有這張牌');
    const mates = this.teams.teammates(p).filter((m) => !m.eliminated);
    const mate = it.toId ? mates.find((m) => m.id === it.toId) : mates[0];
    if (!mate) fail('沒有可以傳牌的隊友');
    if (this.mode.mercyLimit && mate.hand.length + 1 >= this.mode.mercyLimit) fail('隊友手牌已達上限');
    if (this.liar) this.closeLiarWindow('acted');
    p.hand.splice(p.hand.indexOf(card), 1);
    mate.hand.push(card);
    mate.saidUno = false;
    mate.unoVulnerableUntil = 0;
    p.passesLeft -= 1;
    const vis = [p.id, mate.id, ...this.teams.teammates(p).map((m) => m.id)];
    this.emit('teamPass', { from: p.id, to: mate.id, card: publicCard(card), passesLeft: p.passesLeft, _cardVis: vis });
    this.advanceFrom(idx);
  },

  suggest(p, it) {
    const mate = this.player(it.toId);
    if (!mate || !this.teams.sameTeam(p, mate) || mate === p) fail('只能建議隊友');
    if (!mate.hand.some((c) => c.id === it.cardId)) fail('隊友手上沒有這張牌');
    const vis = [p.id, ...this.teams.teammates(p).map((m) => m.id)];
    this.emit('suggest', { from: p.id, to: mate.id, cardId: it.cardId }, vis);
  },
};
