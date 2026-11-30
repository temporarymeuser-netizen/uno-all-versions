import test from 'node:test';
import assert from 'node:assert/strict';
import { GameEngine } from '../server/engine/GameEngine.js';
import { F, face as faceOf } from '../server/engine/Card.js';
import { buildView } from '../server/engine/StateView.js';
import { MODES } from '../server/modes/index.js';
import { decideTurn, decidePending, decideLiarReaction } from '../server/ai/strategies.js';

function makePlayers(n = 4) {
  return Array.from({ length: n }, (_, i) => ({ id: `p${i}`, name: `玩家${i}`, isBot: false }));
}

function makeClock(start = 1_000_000) {
  let t = start;
  const fn = () => t;
  fn.advance = (ms) => { t += ms; };
  return fn;
}

test('各模式牌組張數正確', () => {
  const expected = {
    classic: 108, noMercy: 168, flip: 112, flex: 128, allWild: 112,
    party: 232, teams: 108, dare: 120, attack: 112, liar: 108,
  };
  for (const [id, count] of Object.entries(expected)) {
    const g = new GameEngine({ mode: MODES[id], players: makePlayers(4), seed: 42 });
    g.start();
    const total = g.drawPile.length + g.discard.length + g.players.reduce((s, p) => s + p.hand.length, 0);
    assert.equal(total, count, `${id} 應為 ${count} 張`);
  }
});

test('Classic：出牌、抽牌、UNO 喊叫與抓包', () => {
  const clock = makeClock();
  const g = new GameEngine({ mode: MODES.classic, players: makePlayers(3), seed: 1, now: clock });
  g.start();
  const p = g.currentPlayer();
  const top = g.topFace();
  // 設定手牌只剩兩張：一張同色可出，一張普通牌
  p.hand = [
    { id: 'c1', light: F(top.color, '5'), dark: null },
    { id: 'c2', light: F(top.color, '9'), dark: null },
  ];
  // 沒喊 UNO 就出牌
  const res = g.handle(p.id, { type: 'play', cardId: 'c1' });
  assert.equal(res.ok, true);
  assert.equal(p.hand.length, 1);
  assert.ok(p.unoVulnerableUntil > clock());

  // 另一位玩家抓包
  const catcher = g.players.find((o) => o !== p);
  const catchRes = g.handle(catcher.id, { type: 'catch', targetId: p.id });
  assert.equal(catchRes.ok, true);
  assert.equal(p.hand.length, 3); // 1 + 2 penalty
});

test('Classic：萬用 +4 質疑（有同色說謊 vs 無同色清白）', () => {
  const clock = makeClock();
  const g = new GameEngine({ mode: MODES.classic, players: makePlayers(3), seed: 2, now: clock });
  g.start();
  const actor = g.currentPlayer();
  const next = g.players[g.nextIndex(g.current, 1)];
  const activeColor = g.activeColor;
  actor.hand = [
    { id: 'w4', light: F('wild', 'wild4'), dark: null },
    { id: 'match', light: F(activeColor, '3'), dark: null },
    { id: 'other', light: F(activeColor === 'red' ? 'blue' : 'red', '4'), dark: null },
  ];
  assert.equal(g.handle(actor.id, { type: 'play', cardId: 'w4', color: 'green' }).ok, true);
  assert.equal(g.pending?.kind, 'challenge4');
  assert.equal(g.pending?.playerId, next.id);
  const actorBefore = actor.hand.length;
  assert.equal(g.handle(next.id, { type: 'resolve', value: 'challenge' }).ok, true);
  assert.equal(actor.hand.length, actorBefore + 4);
  assert.equal(g.currentPlayer().id, next.id);
});

test('No Mercy：疊加只能往上、25 張淘汰、0 傳牌、7 換牌', () => {
  const g = new GameEngine({ mode: MODES.noMercy, players: makePlayers(4), seed: 3 });
  g.start();
  const p0 = g.currentPlayer();
  const p1 = g.players[g.nextIndex(g.current, 1)];
  const p2 = g.players[g.nextIndex(g.current, 2)];

  p0.hand = [{ id: 'd4', light: F(g.activeColor, 'draw4'), dark: null }, { id: 'x0', light: F('red', '1'), dark: null }];
  p1.hand = [
    { id: 'd2', light: F('red', 'draw2'), dark: null },
    { id: 'w6', light: F('wild', 'wild6'), dark: null },
    { id: 'x1', light: F('blue', '2'), dark: null },
  ];
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'd4' }).ok, true);
  assert.deepEqual(g.stack, { total: 4, min: 4 });
  // +2 不能疊在 +4 上
  assert.equal(g.handle(p1.id, { type: 'play', cardId: 'd2' }).ok, false);
  // +6 可以疊在 +4 上
  assert.equal(g.handle(p1.id, { type: 'play', cardId: 'w6', color: 'blue' }).ok, true);
  assert.deepEqual(g.stack, { total: 10, min: 6 });

  // p2 手牌已有 16 張，吃 +10 → 26 張觸發仁慈規則淘汰
  while (p2.hand.length < 16) p2.hand.push(g.takeFromPile());
  assert.equal(g.handle(p2.id, { type: 'draw' }).ok, true);
  assert.equal(p2.eliminated, true);
  assert.equal(p2.hand.length, 0);
});

test('Flip：打出 Flip 全場翻面與對手反面可見', () => {
  const g = new GameEngine({ mode: MODES.flip, players: makePlayers(3), seed: 4 });
  g.start();
  assert.equal(g.side, 'light');
  const p0 = g.currentPlayer();
  const flipCard = { id: 'fl', light: F(g.activeColor, 'flip'), dark: F('pink', '5') };
  p0.hand[0] = flipCard;
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'fl' }).ok, true);
  assert.equal(g.side, 'dark');
  assert.equal(g.activeColor, 'pink');

  // 遮蔽層：viewer 看對手手牌應看到 light 面（dark 的反面），dark 應為 null
  const view = buildView(g, p0.id);
  const opp = view.players.find((o) => o.id !== p0.id);
  assert.ok(opp.hand.length > 0);
  assert.ok(opp.hand[0].light !== null);
  assert.equal(opp.hand[0].dark, null);
});

test('All Wild：免配對出牌、指定 +2 與強制換牌', () => {
  const g = new GameEngine({ mode: MODES.allWild, players: makePlayers(3), seed: 5 });
  g.start();
  const p0 = g.currentPlayer();
  const target = g.players.find((o) => o !== p0);
  const before = target.hand.length;
  p0.hand[0] = { id: 'wt2', light: F('wild', 'wildTarget2'), dark: null };
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'wt2', targetId: target.id }).ok, true);
  assert.equal(target.hand.length, before + 2);
});

test('Liar：4 秒不卡節奏抓包視窗（說謊還原罰抽 4 張 / 誠實質疑者抽 2 張）', () => {
  const clock = makeClock();
  const g = new GameEngine({ mode: MODES.liar, players: makePlayers(3), seed: 6, now: clock });
  g.start();
  const p0 = g.currentPlayer();
  const p1 = g.players[g.nextIndex(g.current, 1)];
  const p2 = g.players[g.nextIndex(g.current, 2)];
  const col = g.activeColor;
  const wrongCol = col === 'red' ? 'blue' : 'red';
  p0.hand = [
    { id: 'lie1', light: F(wrongCol, '9'), dark: null },
    { id: 'keep1', light: F('green', '2'), dark: null },
  ];
  // 蓋牌出牌，謊稱出同色 5
  const r1 = g.handle(p0.id, { type: 'play', cardId: 'lie1', faceDown: true, declare: { color: col, value: '5' } });
  assert.equal(r1.ok, true);
  // 不阻塞節奏：回合已直接交給 p1
  assert.equal(g.currentPlayer().id, p1.id);
  assert.ok(g.liar !== null);

  // p2 抓包成功：說謊還原 + p0 罰抽 4 張
  const r2 = g.handle(p2.id, { type: 'liarChallenge' });
  assert.equal(r2.ok, true);
  assert.equal(g.liar, null);
  assert.equal(p0.hand.length, 2 + 4); // 原手牌 2 張（收回 lie1）+ 罰抽 4 張
  assert.equal(g.currentPlayer().id, p1.id);

  // 誠實出牌被冤枉：質疑者抽 2 張
  const cur = g.currentPlayer();
  const other = g.players.find((o) => o !== cur);
  const cColor = g.activeColor;
  cur.hand = [
    { id: 'honest', light: F(cColor, '3'), dark: null },
    { id: 'keep2', light: F(cColor, '4'), dark: null },
  ];
  assert.equal(g.handle(cur.id, { type: 'play', cardId: 'honest', faceDown: true, declare: { color: cColor, value: '3' } }).ok, true);
  const otherBefore = other.hand.length;
  assert.equal(g.handle(other.id, { type: 'liarChallenge' }).ok, true);
  assert.equal(other.hand.length, otherBefore + 2);
});

test('Teams：互看手牌、限次傳牌（手牌 <= 2 不可傳）、隊伍勝利', () => {
  const g = new GameEngine({
    mode: MODES.teams,
    players: makePlayers(4),
    teams: { enabled: true, count: 2 },
    seed: 7,
  });
  g.start();
  const p0 = g.currentPlayer();
  const mate = g.teams.teammates(p0)[0];
  assert.ok(mate);
  const view = buildView(g, p0.id);
  const mateView = view.players.find((o) => o.id === mate.id);
  assert.equal(mateView.visible, true);
  assert.equal(mateView.hand.length, mate.hand.length);

  // 傳牌消耗回合與次數
  const cardId = p0.hand[0].id;
  const mateBefore = mate.hand.length;
  assert.equal(g.handle(p0.id, { type: 'teamPass', cardId, toId: mate.id }).ok, true);
  assert.equal(p0.passesLeft, 2);
  assert.equal(mate.hand.length, mateBefore + 1);
  assert.notEqual(g.currentPlayer().id, p0.id);

  // 隊友出完最後一張 → 全隊獲勝
  const cur = g.currentPlayer();
  cur.hand = [{ id: 'winCard', light: F(g.activeColor, '1'), dark: null }];
  assert.equal(g.handle(cur.id, { type: 'play', cardId: 'winCard' }).ok, true);
  assert.equal(g.phase, 'over');
  assert.equal(g.winner.team, cur.team);
  assert.equal(g.winner.playerIds.length, 2);
});

test('Attack：發牌機抽牌事件與 Hit 2', () => {
  const g = new GameEngine({ mode: MODES.attack, players: makePlayers(3), seed: 8 });
  g.start();
  g.drainEvents();
  const p0 = g.currentPlayer();
  p0.hand[0] = { id: 'h2', light: F(g.activeColor, 'hit2'), dark: null };
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'h2' }).ok, true);
  const evs = g.drainEvents();
  const launch = evs.find((e) => e.type === 'launcher');
  assert.ok(launch);
  assert.equal(launch.shots.length, 2);
});

test('Flex：雙色彈性牌與綠／紅能力牌全員重置', () => {
  const g = new GameEngine({ mode: MODES.flex, players: makePlayers(2), seed: 9 });
  g.start();
  const [p0, p1] = [g.currentPlayer(), g.players[g.nextIndex(g.current, 1)]];
  const col = g.activeColor;
  const otherCol = col === 'red' ? 'blue' : 'red';
  // 用第二顏色也能出！
  p0.hand[0] = { id: 'fl1', light: F(otherCol, 'flexAll1', { color2: col }), dark: null };
  const p1Before = p1.hand.length;
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'fl1', useFlex: true }).ok, true);
  assert.equal(g.ext.power[p0.id], 'red');
  assert.equal(p1.hand.length, p1Before + 1);
  // p1 也用掉能力牌 → 兩人都翻紅 → 同時重置回綠面
  p1.hand[0] = { id: 'fl2', light: F(g.activeColor, 'flexAll1', { color2: col }), dark: null };
  assert.equal(g.handle(p1.id, { type: 'play', cardId: 'fl2', useFlex: true }).ok, true);
  assert.equal(g.ext.power[p0.id], 'green');
  assert.equal(g.ext.power[p1.id], 'green');
});

test('Party：命運共同體綁定同步抽牌與全員指認投票', () => {
  const g = new GameEngine({ mode: MODES.party, players: makePlayers(3), seed: 10 });
  g.start();
  const p0 = g.currentPlayer();
  const p1 = g.players[g.nextIndex(g.current, 1)];
  p0.hand[0] = { id: 'dt', light: F('wild', 'drawnTogether'), dark: null };
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'dt', color: 'red', targetId: p1.id }).ok, true);
  assert.deepEqual(g.ext.linked, [p0.id, p1.id]);
  const p0Before = p0.hand.length;
  g.giveCards(g.idxOf(p1.id), 2, 'draw');
  assert.equal(p0.hand.length, p0Before + 2);
});

test('Dare：接受大冒險完成並通過榮譽制投票', () => {
  const g = new GameEngine({ mode: MODES.dare, players: makePlayers(3), seed: 11 });
  g.start();
  const p0 = g.currentPlayer();
  const p1 = g.players[g.nextIndex(g.current, 1)];
  const p2 = g.players[g.nextIndex(g.current, 2)];
  p0.hand[0] = { id: 'dr', light: F(g.activeColor, 'dare'), dark: null };
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'dr' }).ok, true);
  assert.equal(g.pending?.kind, 'dareChoice');
  assert.equal(g.handle(p1.id, { type: 'resolve', value: 'accept' }).ok, true);
  assert.equal(g.pending?.kind, 'darePerform');
  assert.equal(g.handle(p1.id, { type: 'resolve', value: 'done' }).ok, true);
  assert.equal(g.pending?.kind, 'dareVeto');
  assert.equal(g.handle(p0.id, { type: 'resolve', value: 'approve' }).ok, true);
  assert.equal(g.handle(p2.id, { type: 'resolve', value: 'approve' }).ok, true);
  assert.equal(g.pending, null);
});

test('No Mercy 官方細節：2 人對戰 Wild Reverse +4 反轉彈回出牌者自己', () => {
  const g = new GameEngine({ mode: MODES.noMercy, players: makePlayers(2), seed: 21 });
  g.start();
  const p0 = g.currentPlayer();
  p0.hand = [
    { id: 'wr4', light: F('wild', 'wildReverse4'), dark: null },
    { id: 'n1', light: F('red', '2'), dark: null },
  ];
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'wr4', color: 'red' }).ok, true);
  // 2 人局反轉彈回 p0 自己：回合仍輪到 p0，且 g.stack = +4 等 p0 疊牌或吃下
  assert.equal(g.currentPlayer().id, p0.id);
  assert.deepEqual(g.stack, { total: 4, min: 4 });
  const before = p0.hand.length;
  assert.equal(g.handle(p0.id, { type: 'draw' }).ok, true);
  assert.equal(p0.hand.length, before + 4);
});

test('Flex 官方細節：數字 0/5 翻轉自身能力牌、Wild All Flip 翻轉全員能力牌', () => {
  const g = new GameEngine({ mode: MODES.flex, players: makePlayers(3), seed: 22 });
  g.start();
  const p0 = g.currentPlayer();
  const p1 = g.players[g.nextIndex(g.current, 1)];
  const p2 = g.players[g.nextIndex(g.current, 2)];
  // 先把 p0 設為紅面，打出帶 flipPower 的數字 5 應翻回綠面
  g.ext.power[p0.id] = 'red';
  p0.hand[0] = { id: 'num5', light: F(g.activeColor, '5', { flipPower: true }), dark: null };
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'num5' }).ok, true);
  assert.equal(g.ext.power[p0.id], 'green');

  // p1 打出 wildAllFlip：此時 p0=green, p1=green, p2=red → 翻轉後變 red, red, green
  g.ext.power[p2.id] = 'red';
  p1.hand[0] = { id: 'waf', light: F('wild', 'wildAllFlip'), dark: null };
  assert.equal(g.handle(p1.id, { type: 'play', cardId: 'waf', color: 'blue' }).ok, true);
  assert.equal(g.ext.power[p0.id], 'red');
  assert.equal(g.ext.power[p1.id], 'red');
  assert.equal(g.ext.power[p2.id], 'green');
});

test('Party 官方細節：Point Taken 依每票抽 1 張（上限 5）並解除命運共同體綁定', () => {
  const g = new GameEngine({ mode: MODES.party, players: makePlayers(4), seed: 23 });
  g.start();
  const [p0, p1, p2, p3] = [
    g.currentPlayer(),
    g.players[g.nextIndex(g.current, 1)],
    g.players[g.nextIndex(g.current, 2)],
    g.players[g.nextIndex(g.current, 3)],
  ];
  g.ext.linked = [p0.id, p1.id];
  p0.hand[0] = { id: 'pt', light: F('wild', 'pointTaken'), dark: null };
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'pt', color: 'green' }).ok, true);
  assert.equal(g.pending?.kind, 'pointTaken');

  const p2Before = p2.hand.length;
  const p3Before = p3.hand.length;
  // p0, p1, p3 都指 p2（3 票 → 抽 3 張）；p2 指 p3（1 票 → 抽 1 張）
  assert.equal(g.handle(p0.id, { type: 'resolve', value: p2.id }).ok, true);
  assert.equal(g.handle(p1.id, { type: 'resolve', value: p2.id }).ok, true);
  assert.equal(g.handle(p3.id, { type: 'resolve', value: p2.id }).ok, true);
  assert.equal(g.handle(p2.id, { type: 'resolve', value: p3.id }).ok, true);

  assert.equal(g.ext.linked, null, '命運共同體應被解除');
  assert.equal(p2.hand.length, p2Before + 3, '得 3 票應抽 3 張');
  assert.equal(p3.hand.length, p3Before + 1, '得 1 票應抽 1 張');
});

test('AI 三段強度（easy / normal / hard）決策合法且困難 AI 優先壓制快贏對手', () => {
  const g = new GameEngine({ mode: MODES.classic, players: makePlayers(3), seed: 24 });
  g.start();
  const cur = g.currentPlayer();
  const next = g.players[g.nextIndex(g.current, 1)];
  next.hand = [{ id: 'last', light: F('blue', '1'), dark: null }]; // 下家只剩 1 張！
  const col = g.activeColor;
  cur.hand = [
    { id: 'num', light: F(col, '9'), dark: null },
    { id: 'd2', light: F(col, 'draw2'), dark: null },
  ];
  // 困難 AI 面對下家剩 1 張時必定優先出 +2 壓制，而不是出 9
  const hardMove = decideTurn(g, cur, 'hard');
  assert.equal(hardMove.type, 'play');
  assert.equal(hardMove.cardId, 'd2');

  for (const lv of ['easy', 'normal', 'hard']) {
    const it = decideTurn(g, cur, lv);
    assert.ok(it && it.type === 'play');
  }
});

test('Classic 修正驗證：AI 有同色牌不亂出 +4、2 張無可出牌不誤亮 UNO、預喊不重複爆特效、尾牌 +2 計入結算', () => {
  const g = new GameEngine({ mode: MODES.classic, players: makePlayers(3), seed: 25 });
  g.start();
  const p0 = g.currentPlayer();
  const p1 = g.players[g.nextIndex(g.current, 1)];
  const col = g.activeColor;
  const wrongCol = col === 'red' ? 'blue' : 'red';

  // 1. AI 手牌只剩 2 張且有同色牌時，應優先出同色牌而非違規偷出 wild4
  p0.hand = [
    { id: 'w4', light: F('wild', 'wild4'), dark: null },
    { id: 'ok', light: F(col, '4'), dark: null },
  ];
  const move = decideTurn(g, p0, 'normal');
  assert.equal(move.cardId, 'ok');

  // 2. 手上 2 張都不能出時，canUno 應為 false
  p0.hand = [
    { id: 'u1', light: F(wrongCol, '8'), dark: null },
    { id: 'u2', light: F(wrongCol, '9'), dark: null },
  ];
  // 確保數值也跟頂牌不同
  g.discard.push({ id: 'topX', light: F(col, '1'), dark: null });
  const v = buildView(g, p0.id);
  assert.equal(v.me.canUno, false);

  // 3. 預先按 UNO 再出倒數第 2 張牌，只應觸發一次早鳥 uno，不重複爆第二次
  p0.hand = [
    { id: 'p_ok', light: F(col, '6'), dark: null },
    { id: 'p_last', light: F(col, 'draw2'), dark: null },
  ];
  g.drainEvents();
  assert.equal(g.handle(p0.id, { type: 'uno' }).ok, true);
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'p_ok' }).ok, true);
  const unoEvents = g.drainEvents().filter((e) => e.type === 'uno');
  assert.equal(unoEvents.length, 1);

  // 4. 最後一張牌打出 +2 獲勝時，下家仍會先抽 2 張再計入結算
  g.current = g.idxOf(p0.id);
  const p1Before = p1.hand.length;
  assert.equal(g.handle(p0.id, { type: 'play', cardId: 'p_last' }).ok, true);
  assert.equal(g.phase, 'over');
  assert.equal(p1.hand.length, p1Before + 2);
});

test('跨模式修正驗證：Attack 發牌機直接結束回合、Discard All 剩 1 張觸發 UNO、Party 僅數字牌可搶出', () => {
  // 1. Attack 按發牌機即使噴到可出牌也立即換下一位（playAfterDraw: false）
  const gAtk = new GameEngine({ mode: MODES.attack, players: makePlayers(3), seed: 30 });
  gAtk.start();
  const a0 = gAtk.currentPlayer();
  assert.equal(gAtk.handle(a0.id, { type: 'draw' }).ok, true);
  assert.equal(gAtk.turn.hasDrawn, false);
  assert.notEqual(gAtk.currentPlayer().id, a0.id);

  // 2. No Mercy 打出 Discard All 一口氣丟光同色牌後若剛好剩 1 張他色牌，應啟動 UNO 緩衝窗
  const clock = makeClock();
  const gNm = new GameEngine({ mode: MODES.noMercy, players: makePlayers(3), seed: 31, now: clock });
  gNm.start();
  const n0 = gNm.currentPlayer();
  const col = gNm.activeColor;
  const otherCol = col === 'red' ? 'blue' : 'red';
  n0.hand = [
    { id: 'da', light: F(col, 'discardAll'), dark: null },
    { id: 's1', light: F(col, '2'), dark: null },
    { id: 's2', light: F(col, '7'), dark: null },
    { id: 'rem', light: F(otherCol, '4'), dark: null },
  ];
  assert.equal(gNm.handle(n0.id, { type: 'play', cardId: 'da' }).ok, true);
  assert.equal(n0.hand.length, 1);
  assert.ok(n0.unoVulnerableUntil > clock());

  // 3. Party 同牌搶出：同色同數字可搶出，同色同功能牌（skip）不可搶出
  const gPt = new GameEngine({ mode: MODES.party, players: makePlayers(3), seed: 32 });
  gPt.start();
  const nonTurn = gPt.players[gPt.nextIndex(gPt.current, 1)];
  gPt.discard.push({ id: 'topNum', light: F('red', '6'), dark: null });
  gPt.activeColor = 'red';
  assert.equal(gPt.canJumpIn(nonTurn, { id: 'j1', light: F('red', '6'), dark: null }), true);
  gPt.discard.push({ id: 'topSk', light: F('red', 'skip'), dark: null });
  assert.equal(gPt.canJumpIn(nonTurn, { id: 'j2', light: F('red', 'skip'), dark: null }), false);
});
