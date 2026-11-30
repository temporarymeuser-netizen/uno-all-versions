/**
 * 全 Bot 壓力模擬測試：驗證所有第一階段模式在不同人數下不會卡死、不拋錯、牌數守恆。
 */
import { GameEngine } from '../server/engine/GameEngine.js';
import { MODES } from '../server/modes/index.js';
import { decidePending, decideTurn, decideLiarReaction } from '../server/ai/strategies.js';

const GAMES_PER_COMBO = Number(process.env.SIM_GAMES) || 80;
const MAX_STEPS = 4000;

let totalGames = 0;
let failures = 0;

for (const [modeId, mode] of Object.entries(MODES)) {
  const counts = mode.id === 'party' ? [4, 8, 12] : (mode.minPlayers >= 4 ? [4, 6] : [2, 4, 6]);
  for (const n of counts) {
    const teams = mode.defaultTeams || (n === 4 && modeId === 'classic' ? { enabled: true, count: 2 } : null);
    for (let gIdx = 0; gIdx < GAMES_PER_COMBO; gIdx++) {
      totalGames++;
      let now = 1_000_000;
      const clock = () => now;
      const players = Array.from({ length: n }, (_, i) => ({ id: `b${i}`, name: `B${i}`, isBot: true }));
      const level = ['easy', 'normal', 'hard'][gIdx % 3];
      const g = new GameEngine({ mode, players, teams, seed: gIdx * 97 + n * 13 + modeId.length, now: clock });
      g.start();
      const expectedCards = g.totalCards;

      let steps = 0;
      try {
        while (g.phase === 'playing' && steps < MAX_STEPS) {
          steps++;
          now += 500;
          g.tick(now);
          if (g.phase !== 'playing') break;

          if (g.pending) {
            if (g.pending.multi) {
              for (const vid of [...g.pending.voters]) {
                if (!g.pending || !g.pending.multi) break;
                const p = g.player(vid);
                const it = decidePending(g, p, level);
                if (it) {
                  const res = g.handle(p.id, it);
                  if (!res.ok) throw new Error(`multi pending failed: ${res.error}`);
                }
              }
              continue;
            }
            const p = g.player(g.pending.playerId);
            const it = decidePending(g, p, level);
            const res = g.handle(p.id, it);
            if (!res.ok) throw new Error(`pending failed: ${res.error}`);
            continue;
          }

          if (g.liar) {
            for (const p of g.players) {
              if (!g.liar) break;
              const it = decideLiarReaction(g, p, level);
              if (it) g.handle(p.id, it);
            }
            if (g.phase !== 'playing') break;
            if (g.liar && g.liar.pendingWin) {
              now = g.liar.deadline + 10;
              g.tick(now);
              continue;
            }
          }

          const cur = g.currentPlayer();
          if (g.blockedReason(cur)) {
            now += 5000;
            g.tick(now);
            continue;
          }
          const it = decideTurn(g, cur, level);
          const res = g.handle(cur.id, it);
          if (!res.ok) throw new Error(`turn failed (${it?.type}): ${res.error}`);

          // 牌數守恆檢查
          const actualCards = g.drawPile.length + g.discard.length + g.players.reduce((s, p) => s + p.hand.length, 0);
          if (actualCards !== expectedCards) {
            throw new Error(`牌數不守恆：預期 ${expectedCards}，實際 ${actualCards}`);
          }
        }
        if (g.phase !== 'over') {
          throw new Error(`超過 ${MAX_STEPS} 步未結束（殘留手牌：${g.players.map((p) => p.hand.length).join(',')}）`);
        }
      } catch (err) {
        failures++;
        console.error(`❌ [${modeId} ${n}人 #${gIdx}] ${err.message}`);
        if (failures >= 5) process.exit(1);
      }
    }
  }
}

console.log(`✅ 模擬測試完成：共跑 ${totalGames} 局，失敗 ${failures} 局`);
if (failures > 0) process.exit(1);
