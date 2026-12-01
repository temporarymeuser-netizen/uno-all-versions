/**
 * Room：管理大廳座位、設定、斷線重連、計時器、Bot 補位與 GameEngine 生命週期。
 */
import { GameEngine } from '../engine/GameEngine.js';
import { buildView, redactEvents } from '../engine/StateView.js';
import { getMode, listModesForLobby } from '../modes/index.js';
import { BotController } from '../ai/BotController.js';

const BOT_NAMES = ['小智 Bot', '露娜 Bot', '阿凱 Bot', '米婭 Bot', '雷歐 Bot', '妮可 Bot', '酷比 Bot', '星野 Bot', '艾克 Bot'];

export class Room {
  constructor(code, io) {
    this.code = code;
    this.io = io;
    this.seats = [];        // [{ id, token, name, isBot, socketId, connected, avatarHue }]
    this.hostId = null;
    this.modeId = 'classic';
    this.botLevel = 'normal'; // 'easy' | 'normal' | 'hard'
    this.teams = { enabled: false, count: 2 };
    this.options = { ...getMode('classic').defaults };
    this.engine = null;
    this.seq = 0;
    this.tickTimer = null;
    this.bots = new BotController(this);
    this.lastActivity = Date.now();
    this.botCounter = 0;
    this.emoteCooldown = new Map();
  }

  sendEmote(playerId, payload = {}) {
    const seat = this.seatById(playerId);
    if (!seat) return { ok: false, error: '你不在房間中' };
    const now = Date.now();
    const last = this.emoteCooldown.get(playerId) || 0;
    if (!seat.isBot && now - last < 1200) return { ok: false, error: '發送太快了，稍等一下' };
    this.emoteCooldown.set(playerId, now);

    const icon = String(payload.icon || '').slice(0, 8);
    const text = String(payload.text || '').trim().slice(0, 24);
    const tone = ['laugh', 'cry', 'taunt', 'angry', 'shock', 'cool', 'plead', 'clap', 'chat'].includes(payload.tone)
      ? payload.tone
      : 'chat';
    if (!icon && !text) return { ok: false, error: '內容不能為空' };

    const msg = { playerId: seat.id, name: seat.name, icon, text, tone, ts: now };
    for (const s of this.seats) {
      if (s.socketId) this.io.to(s.socketId).emit('chat:emote', msg);
    }
    return { ok: true };
  }

  touch() { this.lastActivity = Date.now(); }

  seatByToken(token) { return this.seats.find((s) => !s.isBot && s.token === token) || null; }
  seatById(id) { return this.seats.find((s) => s.id === id) || null; }
  seatBySocket(socketId) { return this.seats.find((s) => s.socketId === socketId) || null; }
  isDisconnected(playerId) {
    const s = this.seatById(playerId);
    return !!s && !s.isBot && !s.connected;
  }
  humanCount() { return this.seats.filter((s) => !s.isBot && s.connected).length; }

  join({ token, name, socketId }) {
    this.touch();
    const cleanName = String(name || '玩家').trim().slice(0, 14) || '玩家';
    const existing = this.seatByToken(token);
    if (existing) {
      if (existing.socketId && existing.socketId !== socketId) {
        this.io.to(existing.socketId).emit('room:kicked', { reason: '你的座位已在另一個視窗重新連線' });
      }
      existing.socketId = socketId;
      existing.connected = true;
      existing.left = false;
      if (cleanName && cleanName !== '玩家') existing.name = cleanName;
      const curHost = this.seatById(this.hostId);
      if (!curHost || curHost.isBot || !curHost.connected) {
        this.hostId = existing.id;
      }
      this.broadcastLobby();
      if (this.engine) {
        this.sendFullStateTo(existing);
        if (this.engine.phase === 'playing') {
          this.bots.scheduledVersion = -1;
          this.bots.schedule();
        }
      }
      return { ok: true, seat: existing, reconnected: true };
    }
    if (this.engine && this.engine.phase === 'playing') {
      return { ok: false, error: '遊戲進行中，請等待下一局' };
    }
    const mode = getMode(this.modeId);
    if (this.seats.length >= mode.maxPlayers) {
      return { ok: false, error: `房間已滿（最多 ${mode.maxPlayers} 人）` };
    }
    const id = `u_${Math.random().toString(36).slice(2, 9)}`;
    const seat = {
      id, token, name: cleanName, isBot: false, socketId, connected: true, left: false,
      avatarHue: Math.floor(Math.random() * 360),
    };
    this.seats.push(seat);
    const curHost = this.seatById(this.hostId);
    if (!curHost || curHost.isBot || !curHost.connected) this.hostId = seat.id;
    this.broadcastLobby();
    return { ok: true, seat, reconnected: false };
  }

  disconnect(socketId) {
    const seat = this.seatBySocket(socketId);
    if (!seat) return;
    seat.connected = false;
    seat.socketId = null;
    this.touch();
    // 若房主離線，轉交給下一位在線真人
    if (seat.id === this.hostId) {
      const nextHost = this.seats.find((s) => !s.isBot && s.connected);
      if (nextHost) this.hostId = nextHost.id;
    }
    this.broadcastLobby();
    if (this.engine && this.engine.phase === 'playing') {
      this.bots.scheduledVersion = -1;
      this.bots.schedule();
    }
  }

  leave(playerId) {
    const idx = this.seats.findIndex((s) => s.id === playerId);
    if (idx < 0) return;
    if (this.engine && this.engine.phase === 'playing') {
      // 遊戲中主動離開：標記 left 並視為斷線由 Bot 接管完本局，同時若為房主則立即轉交
      const s = this.seats[idx];
      s.connected = false;
      s.socketId = null;
      s.left = true;
      if (this.hostId === playerId) {
        const nextHost = this.seats.find((x) => !x.isBot && x.connected);
        if (nextHost) this.hostId = nextHost.id;
      }
      this.broadcastLobby();
      this.bots.scheduledVersion = -1;
      this.bots.schedule();
      return;
    }
    this.seats.splice(idx, 1);
    if (this.hostId === playerId) {
      const nextHost = this.seats.find((s) => !s.isBot && s.connected) || this.seats.find((s) => !s.isBot);
      this.hostId = nextHost?.id || null;
    }
    this.broadcastLobby();
  }

  pruneLeftSeats() {
    const before = this.seats.length;
    this.seats = this.seats.filter((s) => !s.left);
    if (this.seats.length !== before) {
      const curHost = this.seatById(this.hostId);
      if (!curHost || curHost.isBot) {
        const nextHost = this.seats.find((s) => !s.isBot && s.connected) || this.seats.find((s) => !s.isBot);
        this.hostId = nextHost?.id || null;
      }
    }
  }

  addBot(byId) {
    if (byId !== this.hostId) return { ok: false, error: '只有房主可以加入機器人' };
    if (this.engine && this.engine.phase === 'playing') return { ok: false, error: '遊戲進行中無法變更座位' };
    const mode = getMode(this.modeId);
    if (this.seats.length >= mode.maxPlayers) return { ok: false, error: '房間已滿' };
    const name = BOT_NAMES[this.botCounter % BOT_NAMES.length];
    this.botCounter++;
    this.seats.push({
      id: `bot_${Math.random().toString(36).slice(2, 8)}`,
      token: null, name, isBot: true, socketId: null, connected: true,
      avatarHue: (this.botCounter * 67) % 360,
    });
    this.broadcastLobby();
    return { ok: true };
  }

  kick(byId, targetId) {
    if (byId !== this.hostId) return { ok: false, error: '只有房主可以移除玩家' };
    if (targetId === this.hostId) return { ok: false, error: '不能移除自己' };
    if (this.engine && this.engine.phase === 'playing') return { ok: false, error: '遊戲進行中無法移除玩家' };
    const idx = this.seats.findIndex((s) => s.id === targetId);
    if (idx < 0) return { ok: false, error: '找不到玩家' };
    const [removed] = this.seats.splice(idx, 1);
    if (removed.socketId) {
      this.io.to(removed.socketId).emit('room:kicked', { reason: '你已被房主移出房間' });
    }
    this.broadcastLobby();
    return { ok: true };
  }

  swapSeat(byId, fromIdx, toIdx) {
    if (byId !== this.hostId) return { ok: false, error: '只有房主可以調整座位' };
    if (this.engine && this.engine.phase === 'playing') return { ok: false, error: '遊戲進行中無法調整座位' };
    if (fromIdx < 0 || toIdx < 0 || fromIdx >= this.seats.length || toIdx >= this.seats.length) {
      return { ok: false, error: '座位索引無效' };
    }
    [this.seats[fromIdx], this.seats[toIdx]] = [this.seats[toIdx], this.seats[fromIdx]];
    this.broadcastLobby();
    return { ok: true };
  }

  updateSettings(byId, patch = {}) {
    if (byId !== this.hostId) return { ok: false, error: '只有房主可以修改設定' };
    if (this.engine && this.engine.phase === 'playing') return { ok: false, error: '遊戲進行中無法修改設定' };
    if (patch.modeId && patch.modeId !== this.modeId) {
      const m = getMode(patch.modeId);
      if (!m) return { ok: false, error: '此模式尚未開放' };
      this.modeId = m.id;
      this.options = { ...m.defaults };
      if (m.defaultTeams) this.teams = { ...m.defaultTeams };
    }
    if (patch.botLevel && ['easy', 'normal', 'hard'].includes(patch.botLevel)) {
      this.botLevel = patch.botLevel;
    }
    if (patch.teams) {
      this.teams = {
        enabled: !!patch.teams.enabled,
        count: Math.max(2, Math.min(4, Number(patch.teams.count) || 2)),
      };
    }
    if (patch.options) {
      const m = getMode(this.modeId);
      for (const [k, v] of Object.entries(patch.options)) {
        if (k in m.defaults) this.options[k] = v;
      }
    }
    this.broadcastLobby();
    return { ok: true };
  }

  startGame(byId) {
    if (byId !== this.hostId) return { ok: false, error: '只有房主可以開始遊戲' };
    this.pruneLeftSeats();
    const mode = getMode(this.modeId);
    if (this.seats.length < mode.minPlayers) {
      this.broadcastLobby();
      return { ok: false, error: `${mode.name} 至少需要 ${mode.minPlayers} 位玩家（可加入 Bot 補位）` };
    }
    if (this.teams.enabled && this.seats.length < this.teams.count * 2) {
      this.broadcastLobby();
      return { ok: false, error: `組隊模式（${this.teams.count} 隊）至少需要 ${this.teams.count * 2} 位玩家` };
    }
    this.stopTimers();
    this.engine = new GameEngine({
      mode,
      players: this.seats.map((s) => ({ id: s.id, name: s.name, isBot: s.isBot })),
      options: this.options,
      teams: this.teams,
    });
    this.engine.start();
    this.broadcastGame();
    this.broadcastLobby();
    this.scheduleNextTick();
    this.bots.scheduledVersion = -1;
    this.bots.schedule();
    return { ok: true };
  }

  backToLobby(byId) {
    if (byId !== this.hostId) return { ok: false, error: '只有房主可以返回大廳' };
    this.stopTimers();
    this.engine = null;
    this.pruneLeftSeats();
    this.broadcastLobby();
    for (const s of this.seats) {
      if (s.socketId) this.io.to(s.socketId).emit('game:ended');
    }
    return { ok: true };
  }

  applyIntent(playerId, intent) {
    if (!this.engine) return { ok: false, error: '遊戲尚未開始' };
    this.touch();
    const res = this.engine.handle(playerId, intent);
    if (!res.ok) return res;
    this.broadcastGame();
    this.scheduleNextTick();
    this.bots.schedule();
    return { ok: true };
  }

  stopTimers() {
    if (this.tickTimer) { clearTimeout(this.tickTimer); this.tickTimer = null; }
    this.bots.clear();
  }

  scheduleNextTick() {
    if (this.tickTimer) { clearTimeout(this.tickTimer); this.tickTimer = null; }
    const g = this.engine;
    if (!g || g.phase !== 'playing') return;
    const dl = g.nextDeadline();
    if (dl == null) return;
    const wait = Math.max(40, dl - g.now() + 30);
    this.tickTimer = setTimeout(() => {
      this.tickTimer = null;
      if (!this.engine || this.engine.phase !== 'playing') return;
      let changed = this.engine.tick();
      if (this.engine.isTurnExpired()) {
        const cur = this.engine.currentPlayer();
        const fallback = this.engine.turn.hasDrawn ? { type: 'pass' } : { type: 'draw' };
        this.engine.handle(cur.id, fallback);
        changed = true;
      }
      if (changed) {
        this.broadcastGame();
        this.bots.schedule();
      }
      this.scheduleNextTick();
    }, wait);
  }

  lobbyPayload() {
    return {
      code: this.code,
      hostId: this.hostId,
      modeId: this.modeId,
      botLevel: this.botLevel,
      modes: listModesForLobby(),
      teams: this.teams,
      options: this.options,
      inGame: !!(this.engine && this.engine.phase === 'playing'),
      seats: this.seats.map((s, i) => ({
        id: s.id, name: s.name, isBot: s.isBot, connected: s.connected,
        seat: i, avatarHue: s.avatarHue,
        team: this.teams.enabled ? i % this.teams.count : null,
      })),
    };
  }

  broadcastLobby() {
    const payload = this.lobbyPayload();
    for (const s of this.seats) {
      if (s.socketId) this.io.to(s.socketId).emit('room:update', { ...payload, meId: s.id });
    }
  }

  broadcastGame() {
    const g = this.engine;
    if (!g) return;
    const rawEvents = g.drainEvents();
    this.seq++;
    for (const s of this.seats) {
      if (!s.socketId) continue;
      const state = buildView(g, s.id);
      const events = redactEvents(g, rawEvents, s.id);
      this.io.to(s.socketId).emit('game:update', { state, events, seq: this.seq });
    }
    this.bots.reactToEvents?.(rawEvents);
  }

  sendFullStateTo(seat) {
    if (!this.engine || !seat.socketId) return;
    const state = buildView(this.engine, seat.id);
    this.io.to(seat.socketId).emit('game:update', { state, events: [], seq: this.seq, resync: true });
  }
}
