/**
 * BotController：為房間內每個 AI 或斷線被暫代的座位排程擬人延遲動作。
 */
import { decidePending, decideTurn, decideLiarReaction } from './strategies.js';

export class BotController {
  constructor(room) {
    this.room = room;
    this.timers = new Set();
    this.scheduledVersion = -1;
    this.liarHandled = new Set();
  }

  clear() {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  schedule() {
    const g = this.room.engine;
    if (!g || g.phase !== 'playing') { this.clear(); return; }
    if (this.scheduledVersion === g.version) return;
    this.scheduledVersion = g.version;
    this.clear();

    const isControlledByBot = (p) => p.isBot || this.room.isDisconnected(p.id);
    const level = this.room.botLevel || 'normal';

    // 1. 待決事項（單人選色/+4/大冒險，或多人投票 pointTaken/dareVeto）
    if (g.pending) {
      if (g.pending.multi) {
        const pid = g.pending.id;
        for (const vid of g.pending.voters || []) {
          if (g.pending.votes[vid] !== undefined) continue;
          const p = g.player(vid);
          if (!p || !isControlledByBot(p)) continue;
          this.later(1100 + Math.random() * 1200, () => {
            if (!g.pending || g.pending.id !== pid || !isControlledByBot(p)) return;
            const it = decidePending(g, p, level);
            if (it) this.room.applyIntent(p.id, it);
          });
        }
        return;
      }
      const p = g.player(g.pending.playerId);
      const pid = g.pending.id;
      if (p && isControlledByBot(p)) {
        this.later(1200 + Math.random() * 800, () => {
          if (!g.pending || g.pending.id !== pid || !isControlledByBot(p)) return;
          const it = decidePending(g, p, level);
          if (it) this.room.applyIntent(p.id, it);
        });
      }
      return;
    }

    // 2. 抓包忘記喊 UNO 的玩家（依 AI 強度調整敏感度）
    const now = g.now();
    const vuln = g.players.find((o) => o.unoVulnerableUntil > now);
    if (vuln) {
      const catcher = g.players.find((o) => o !== vuln && !o.eliminated && isControlledByBot(o) && !g.teams.sameTeam(o, vuln));
      const catchProb = level === 'easy' ? 0.25 : (level === 'hard' ? 0.85 : 0.55);
      if (catcher && Math.random() < catchProb) {
        this.later(2200 + Math.random() * 1200, () => {
          if (g.phase === 'playing' && vuln.unoVulnerableUntil > g.now() && isControlledByBot(catcher)) {
            this.room.applyIntent(catcher.id, { type: 'catch', targetId: vuln.id });
          }
        });
      }
    }

    // 3. Liar 抓包視窗：讓 AI 決定是否抓包，同時下一位 AI 至少等 2.7 秒才出牌讓真人有機會按抓包
    let extraDelay = 0;
    if (g.liar) {
      const wid = g.liar.id;
      extraDelay = 2600;
      for (const p of g.players) {
        if (!isControlledByBot(p) || p.id === g.liar.playerId || p.eliminated) continue;
        const key = `${wid}:${p.id}`;
        if (this.liarHandled.has(key)) continue;
        this.later(1200 + Math.random() * 1300, () => {
          if (!g.liar || g.liar.id !== wid || !isControlledByBot(p)) return;
          this.liarHandled.add(key);
          const it = decideLiarReaction(g, p, level);
          if (it) this.room.applyIntent(p.id, it);
        });
      }
      if (this.liarHandled.size > 60) this.liarHandled.clear();
    }

    // 4. 當前回合輪到 AI 或斷線玩家（擬人較慢節奏：約 1.6～2.5 秒）
    const cur = g.currentPlayer();
    if (cur && isControlledByBot(cur) && !g.blockedReason(cur)) {
      const delay = extraDelay + 1600 + Math.random() * 900;
      this.later(delay, () => {
        if (g.phase !== 'playing' || g.currentPlayer() !== cur || !isControlledByBot(cur)) return;
        const it = decideTurn(g, cur, level);
        if (it) this.room.applyIntent(cur.id, it);
      });
    }
  }

  later(ms, fn) {
    const id = setTimeout(() => {
      this.timers.delete(id);
      fn();
    }, ms);
    this.timers.add(id);
  }

  /** AI 機器人依戰況偶爾發送情境表情氣泡 */
  reactToEvents(events = []) {
    const g = this.room.engine;
    if (!g || g.phase !== 'playing') return;
    for (const ev of events) {
      if (ev.type === 'fx' && (ev.kind === 'draw' || ev.kind === 'stackTake') && ev.amount >= 4) {
        const victim = g.player(ev.playerId);
        if (victim?.isBot && Math.random() < 0.65) {
          this.later(550, () => this.room.sendEmote(victim.id, { icon: '😭', text: '太狠了吧…', tone: 'cry' }));
        } else {
          const onlooker = g.players.find((p) => p.isBot && p.id !== ev.playerId && !p.eliminated);
          if (onlooker && Math.random() < 0.4) {
            this.later(700, () => this.room.sendEmote(onlooker.id, { icon: '😂', text: '笑死！', tone: 'laugh' }));
          }
        }
      } else if (ev.type === 'uno') {
        const actor = g.player(ev.playerId);
        if (actor?.isBot && Math.random() < 0.6) {
          this.later(450, () => this.room.sendEmote(actor.id, { icon: '😎', text: '這把穩了！', tone: 'cool' }));
        }
      } else if (ev.type === 'caught') {
        const target = g.player(ev.target);
        if (target?.isBot) {
          this.later(500, () => this.room.sendEmote(target.id, { icon: '😱', text: '忘記喊了！', tone: 'shock' }));
        }
      } else if (ev.type === 'liarReveal') {
        const liar = g.player(ev.playerId);
        if (liar?.isBot && Math.random() < 0.7) {
          this.later(600, () => this.room.sendEmote(
            liar.id,
            ev.lied ? { icon: '😭', text: '被抓包了…', tone: 'cry' } : { icon: '😈', text: '都說沒騙你！', tone: 'taunt' },
          ));
        }
      }
    }
  }
}
