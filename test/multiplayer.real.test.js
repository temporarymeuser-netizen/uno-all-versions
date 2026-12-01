import test from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { createServer } from '../server/index.js';
import { F } from '../server/engine/Card.js';

const makeCard = (id, color, value) => ({ id, light: F(color, value), dark: null });

function emitAck(socket, event, payload = {}) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function waitEvent(socket, event, pred = null, timeoutMs = 6000) {
  return new Promise((resolve, reject) => {
    const onMsg = (data) => {
      if (!pred || pred(data)) {
        clearTimeout(t);
        socket.off(event, onMsg);
        resolve(data);
      }
    };
    const t = setTimeout(() => {
      socket.off(event, onMsg);
      reject(new Error(`timeout waiting ${event}`));
    }, timeoutMs);
    socket.on(event, onMsg);
  });
}

async function startTestServer() {
  const { server, io, rooms } = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const clients = [];

  async function connectHuman(name, token = `tok_${name}_${Math.random().toString(36).slice(2, 8)}`) {
    const sock = ioc(url, { transports: ['websocket'], forceNew: true, reconnection: false });
    const holder = {
      name,
      token,
      sock,
      meId: null,
      lobby: null,
      game: null,
      eventsLog: [],
      emotes: [],
    };
    sock.on('room:update', (d) => { holder.lobby = d; holder.meId = d.meId; });
    sock.on('game:update', (d) => {
      holder.game = d.state;
      if (d.events?.length) holder.eventsLog.push(...d.events);
    });
    sock.on('chat:emote', (m) => holder.emotes.push(m));
    await waitEvent(sock, 'connect');
    clients.push(holder);
    return holder;
  }

  async function cleanup() {
    for (const c of clients) c.sock.close();
    rooms.close();
    io.disconnectSockets(true);
    io.close();
    server.closeAllConnections?.();
    server.close();
  }

  return { url, rooms, connectHuman, cleanup };
}

/** 驗證防作弊遮蔽（非組隊模式）：任何玩家都不能看到其他真人的手牌牌面或抽牌內容 */
function assertStrictPrivacy(holder) {
  const st = holder.game;
  assert.ok(st, `${holder.name} should have state`);
  assert.ok(Array.isArray(st.me.hand), `${holder.name} should see own hand array`);
  for (const c of st.me.hand) {
    assert.ok(c.light, `${holder.name} own card must have light face`);
  }
  for (const p of st.players) {
    if (p.id === holder.meId) continue;
    assert.equal(p.visible, false, `Opponent ${p.name} should not be visible to ${holder.name}`);
    assert.equal(p.hand, null, `Opponent ${p.name} hand must be null for ${holder.name}`);
  }
  const sumHands = st.players.reduce((s, p) => s + p.count, 0);
  assert.equal(st.drawCount + st.discardCount + sumHands, st.totalCards, 'Total card conservation violated');
}

function pickLegalIntent(st) {
  if (st.pending) {
    const pend = st.pending;
    const myVoteNeeded = pend.multi
      ? (pend.voters?.includes(st.me.id) && !pend.voted?.includes(st.me.id))
      : pend.playerId === st.me.id;
    if (!myVoteNeeded) return null;
    if (pend.kind === 'color') return { type: 'resolve', value: st.colors[0] };
    if (pend.kind === 'challenge4') return { type: 'resolve', value: 'accept' };
    if (pend.kind === 'pointTaken') {
      const other = st.players.find((p) => p.id !== st.me.id && !p.eliminated);
      return { type: 'resolve', value: other.id };
    }
    if (pend.kind === 'dareChoice') return { type: 'resolve', value: 'done' };
    if (pend.kind === 'dareVeto') return { type: 'resolve', value: 'approve' };
  }
  if (!st.me?.isTurn || st.me.blocked) return null;
  const playable = st.me.hand.find((c) => c.playable);
  if (playable) {
    const it = { type: 'play', cardId: playable.id };
    if (playable.needs?.includes('color')) it.color = st.colors[0];
    if (playable.needs?.includes('target')) {
      it.targetId = st.players.find((p) => p.id !== st.me.id && !p.eliminated).id;
    }
    if (st.me.hand.length === 2) it.sayUno = true;
    return it;
  }
  if (st.me.canDraw) return { type: 'draw' };
  if (st.me.canPass) return { type: 'pass' };
  return null;
}

test('真多人連線 1：4 位真人進房、權限控管、全場防作弊遮蔽、完整打完一局並「再來一局」', async () => {
  const ctx = await startTestServer();
  try {
    const [h0, h1, h2, h3, outsider] = await Promise.all([
      ctx.connectHuman('艾文'),
      ctx.connectHuman('小美'),
      ctx.connectHuman('阿哲'),
      ctx.connectHuman('佳佳'),
      ctx.connectHuman('路人'),
    ]);

    const created = await emitAck(h0.sock, 'room:create', { name: h0.name, token: h0.token });
    assert.equal(created.ok, true);
    const code = created.code;

    for (const h of [h1, h2, h3]) {
      const r = await emitAck(h.sock, 'room:join', { code, name: h.name, token: h.token });
      assert.equal(r.ok, true);
      assert.equal(r.reconnected, false);
    }

    // 非房主不能偷改設定、踢人或開局
    assert.equal((await emitAck(h1.sock, 'room:settings', { modeId: 'noMercy' })).ok, false);
    assert.equal((await emitAck(h2.sock, 'room:kick', { targetId: h3.meId })).ok, false);
    assert.equal((await emitAck(h3.sock, 'room:start', {})).ok, false);

    // 房主開局
    const allDeals = Promise.all([h0, h1, h2, h3].map((h) => waitEvent(h.sock, 'game:update')));
    assert.equal((await emitAck(h0.sock, 'room:start', {})).ok, true);
    await allDeals;

    // 遊戲中途第 5 位真人嘗試闖入應被拒絕
    const lateJoin = await emitAck(outsider.sock, 'room:join', { code, name: outsider.name, token: outsider.token });
    assert.equal(lateJoin.ok, false);

    const players = [h0, h1, h2, h3];
    for (const h of players) assertStrictPrivacy(h);

    // 4 位真人實際輪流出牌直到分出勝負
    let steps = 0;
    while (h0.game.phase === 'playing' && steps < 600) {
      steps++;
      let acted = false;
      for (const h of players) {
        const it = pickLegalIntent(h.game);
        if (it) {
          const updates = Promise.all(players.map((p) => waitEvent(p.sock, 'game:update')));
          const res = await emitAck(h.sock, 'game:intent', it);
          assert.equal(res.ok, true, `${h.name} intent ${JSON.stringify(it)} failed: ${res.error}`);
          await updates;
          for (const v of players) {
            assertStrictPrivacy(v);
            // 檢查其他人的抽牌事件必須被遮蔽
            for (const ev of v.eventsLog) {
              if (ev.type === 'draw' && ev.playerId !== v.meId) {
                for (const c of ev.cards) {
                  assert.equal(c.light, null, 'Opponent drawn card face leaked in event!');
                }
              }
            }
            v.eventsLog.length = 0;
          }
          acted = true;
          break;
        }
      }
      assert.ok(acted, `Stuck at step ${steps}`);
    }

    assert.equal(h0.game.phase, 'over');
    assert.ok(h0.game.winner?.by, 'Should have a winner');

    // 房主點擊「再來一局」：4 位真人同步收到新一局 deal 事件並重置為 7 張牌
    const round2Deals = Promise.all(players.map((p) => waitEvent(p.sock, 'game:update', (d) => d.events?.some((e) => e.type === 'deal'))));
    assert.equal((await emitAck(h0.sock, 'room:start', {})).ok, true);
    await round2Deals;
    for (const h of players) {
      assert.equal(h.game.phase, 'playing');
      assert.equal(h.game.me.hand.length, 7);
    }
  } finally {
    await ctx.cleanup();
  }
});

test('真多人連線 2：4 真人 2v2 組隊模式（隊友手牌透視、建議出牌私密通道、跨真人傳牌遮蔽）', async () => {
  const ctx = await startTestServer();
  try {
    const [h0, h1, h2, h3] = await Promise.all([
      ctx.connectHuman('藍隊A'),
      ctx.connectHuman('紅隊A'),
      ctx.connectHuman('藍隊B'),
      ctx.connectHuman('紅隊B'),
    ]);
    const created = await emitAck(h0.sock, 'room:create', { name: h0.name, token: h0.token });
    for (const h of [h1, h2, h3]) {
      await emitAck(h.sock, 'room:join', { code: created.code, name: h.name, token: h.token });
    }
    await emitAck(h0.sock, 'room:settings', { modeId: 'teams' });

    const deals = Promise.all([h0, h1, h2, h3].map((h) => waitEvent(h.sock, 'game:update')));
    assert.equal((await emitAck(h0.sock, 'room:start', {})).ok, true);
    await deals;

    // 驗證交錯分隊：h0 & h2 同隊（隊友可見手牌），對敵隊 h1 & h3 嚴格遮蔽
    const h2InH0 = h0.game.players.find((p) => p.id === h2.meId);
    const h1InH0 = h0.game.players.find((p) => p.id === h1.meId);
    assert.equal(h2InH0.visible, true);
    assert.equal(h2InH0.hand.length, 7);
    assert.ok(h2InH0.hand[0].light, 'Teammate card face must be visible');
    assert.equal(h1InH0.visible, false);
    assert.equal(h1InH0.hand, null, 'Opponent hand must still be null in Teams mode');

    // 清空事件紀錄，測試 h0 對隊友 h2 發送「建議出牌」：只有 h0/h2 收得到，敵隊 h1/h3 絕不能收到
    for (const h of [h0, h1, h2, h3]) h.eventsLog.length = 0;
    const targetCardId = h2InH0.hand[0].id;
    const upd1 = Promise.all([h0, h1, h2, h3].map((h) => waitEvent(h.sock, 'game:update')));
    const sugRes = await emitAck(h0.sock, 'game:intent', { type: 'suggest', toId: h2.meId, cardId: targetCardId });
    assert.equal(sugRes.ok, true);
    await upd1;

    assert.equal(h2.eventsLog.some((e) => e.type === 'suggest' && e.cardId === targetCardId), true, 'Teammate must receive suggest');
    assert.equal(h1.eventsLog.some((e) => e.type === 'suggest'), false, 'Opponent h1 must NOT see suggest');
    assert.equal(h3.eventsLog.some((e) => e.type === 'suggest'), false, 'Opponent h3 must NOT see suggest');

    // 測試當前回合真人傳牌給真人隊友（teamPass）：隊友收到真牌面，敵隊只收到遮蔽卡背
    for (const h of [h0, h1, h2, h3]) h.eventsLog.length = 0;
    const actors = [h0, h1, h2, h3];
    const cur = actors.find((h) => h.game.me.isTurn);
    const mateId = cur.game.me.mates[0];
    const mate = actors.find((h) => h.meId === mateId);
    const opps = actors.filter((h) => h !== cur && h !== mate);
    const passCardId = cur.game.me.hand[0].id;

    const upd2 = Promise.all(actors.map((h) => waitEvent(h.sock, 'game:update')));
    const passRes = await emitAck(cur.sock, 'game:intent', { type: 'teamPass', toId: mateId, cardId: passCardId });
    assert.equal(passRes.ok, true);
    await upd2;

    assert.equal(cur.game.me.hand.length, 6);
    assert.equal(mate.game.me.hand.length, 8);
    assert.ok(mate.game.me.hand.some((c) => c.id === passCardId), 'Teammate received the exact passed card');
    const mateEv = mate.eventsLog.find((e) => e.type === 'teamPass');
    assert.ok(mateEv?.card?.light, 'Teammate sees passed card face');
    for (const opp of opps) {
      const oppEv = opp.eventsLog.find((e) => e.type === 'teamPass');
      assert.equal(oppEv?.card?.light, null, 'Opponent must NOT see passed card face');
    }
  } finally {
    await ctx.cleanup();
  }
});

test('真多人連線 3：毫秒級並發競態（同牌搶出 Jump-in、Liar 多人搶抓包、UNO 搶抓、多人同時投票）', async () => {
  const ctx = await startTestServer();
  try {
    const [h0, h1, h2, h3] = await Promise.all([
      ctx.connectHuman('玩家0'),
      ctx.connectHuman('玩家1'),
      ctx.connectHuman('玩家2'),
      ctx.connectHuman('玩家3'),
    ]);
    const all = [h0, h1, h2, h3];
    const created = await emitAck(h0.sock, 'room:create', { name: h0.name, token: h0.token });
    for (const h of [h1, h2, h3]) {
      await emitAck(h.sock, 'room:join', { code: created.code, name: h.name, token: h.token });
    }
    const room = ctx.rooms.get(created.code);

    // ── (A) Party 模式：3 位真人同時毫秒級搶出（Speed Play Jump-in）──
    await emitAck(h0.sock, 'room:settings', { modeId: 'party' });
    await emitAck(h0.sock, 'room:start', {});
    const gParty = room.engine;
    gParty.current = 0;
    const topCard = makeCard('top_r7', 'red', 7);
    gParty.discard.push(topCard);
    gParty.activeColor = 'red';
    gParty.totalCards += 4;
    for (const [idx, h] of [[1, h1], [2, h2], [3, h3]]) {
      const jumpCard = makeCard(`jmp_${idx}`, 'red', 7);
      gParty.players[idx].hand.push(jumpCard);
      h.jumpCardId = jumpCard.id;
    }
    room.broadcastGame();
    await new Promise((r) => setTimeout(r, 40));

    const jumpResults = await Promise.all([
      emitAck(h1.sock, 'game:intent', { type: 'play', cardId: h1.jumpCardId }),
      emitAck(h2.sock, 'game:intent', { type: 'play', cardId: h2.jumpCardId }),
      emitAck(h3.sock, 'game:intent', { type: 'play', cardId: h3.jumpCardId }),
    ]);
    const jumpSuccesses = jumpResults.filter((r) => r.ok);
    const jumpFailures = jumpResults.filter((r) => !r.ok);
    assert.ok(jumpSuccesses.length >= 1, 'At least one jump-in must succeed');
    assertStrictPrivacy(h0);
    // 測試對同一個玩家連點兩次同一張牌，必定只有 1 次成功
    const dupCard = makeCard('dup_r7', 'red', 7);
    const nonCurrentIdx = (gParty.current + 2) % 4;
    gParty.players[nonCurrentIdx].hand.push(dupCard);
    gParty.totalCards += 1;
    const dupHolder = all[nonCurrentIdx];
    const dupRes = await Promise.all([
      emitAck(dupHolder.sock, 'game:intent', { type: 'play', cardId: 'dup_r7' }),
      emitAck(dupHolder.sock, 'game:intent', { type: 'play', cardId: 'dup_r7' }),
    ]);
    assert.equal(dupRes.filter((r) => r.ok).length, 1, 'Double-clicking same jump-in card must succeed exactly once');
    assert.equal(dupRes.filter((r) => !r.ok).length, 1);

    // ── (B) Party 模式：Point Taken 4 位真人同時投票 ──
    await emitAck(h0.sock, 'room:backToLobby', {});
    await emitAck(h0.sock, 'room:start', {});
    const gVote = room.engine;
    gVote.current = 0;
    const ptCard = makeCard('pt_1', 'red', 'pointTaken');
    gVote.players[0].hand.push(ptCard);
    gVote.discard.push(makeCard('top_r1', 'red', 1));
    gVote.activeColor = 'red';
    gVote.totalCards += 2;
    assert.equal((await emitAck(h0.sock, 'game:intent', { type: 'play', cardId: 'pt_1' })).ok, true);
    assert.equal(gVote.pending?.kind, 'pointTaken');

    const voteRes = await Promise.all([
      emitAck(h0.sock, 'game:intent', { type: 'resolve', value: h1.meId }),
      emitAck(h1.sock, 'game:intent', { type: 'resolve', value: h2.meId }),
      emitAck(h2.sock, 'game:intent', { type: 'resolve', value: h1.meId }),
      emitAck(h3.sock, 'game:intent', { type: 'resolve', value: h1.meId }),
    ]);
    assert.equal(voteRes.every((r) => r.ok), true, 'All 4 simultaneous human votes must be accepted');
    assert.equal(gVote.pending, null, 'Multi-vote pending must resolve immediately after 4th vote');

    // ── (C) Liar 模式：3 位真人同時按「抓包！」──
    await emitAck(h0.sock, 'room:backToLobby', {});
    await emitAck(h0.sock, 'room:settings', { modeId: 'liar' });
    await emitAck(h0.sock, 'room:start', {});
    const gLiar = room.engine;
    gLiar.current = 0;
    gLiar.discard.push(makeCard('liar_top', 'blue', 5));
    gLiar.activeColor = 'blue';
    const lieCard = makeCard('lie_g9', 'green', 9);
    gLiar.players[0].hand = [lieCard, makeCard('keep_1', 'yellow', 2)];
    gLiar.totalCards = gLiar.drawPile.length + gLiar.discard.length + gLiar.players.reduce((s, p) => s + p.hand.length, 0);

    const playLie = await emitAck(h0.sock, 'game:intent', {
      type: 'play',
      cardId: 'lie_g9',
      faceDown: true,
      declare: { color: 'blue', value: '5' },
    });
    assert.equal(playLie.ok, true);
    assert.ok(gLiar.liar, 'Liar challenge window must be open');

    const challRes = await Promise.all([
      emitAck(h1.sock, 'game:intent', { type: 'liarChallenge' }),
      emitAck(h2.sock, 'game:intent', { type: 'liarChallenge' }),
      emitAck(h3.sock, 'game:intent', { type: 'liarChallenge' }),
    ]);
    assert.equal(challRes.filter((r) => r.ok).length, 1, 'Exactly ONE challenger wins the race');
    assert.equal(challRes.filter((r) => !r.ok).length, 2, 'Other 2 challengers get clean rejection');
    // 說謊者收回原牌（恢復為 2 張）+ 只罰抽 1 次 +4 = 6 張（絕不會被扣 3 次變 14 張）
    assert.equal(gLiar.players[0].hand.length, 6, 'Liar must only be penalized once (+4)');

    // ── (D) Classic 模式：2 位真人同時抓忘記喊 UNO ──
    await emitAck(h0.sock, 'room:backToLobby', {});
    await emitAck(h0.sock, 'room:settings', { modeId: 'classic' });
    await emitAck(h0.sock, 'room:start', {});
    const gUno = room.engine;
    gUno.current = 0;
    gUno.discard.push(makeCard('uno_top', 'red', 3));
    gUno.activeColor = 'red';
    gUno.players[0].hand = [makeCard('u_play', 'red', 8), makeCard('u_last', 'blue', 1)];
    gUno.totalCards = gUno.drawPile.length + gUno.discard.length + gUno.players.reduce((s, p) => s + p.hand.length, 0);

    assert.equal((await emitAck(h0.sock, 'game:intent', { type: 'play', cardId: 'u_play', sayUno: false })).ok, true);
    assert.equal(gUno.players[0].hand.length, 1);
    assert.ok(gUno.players[0].unoVulnerableUntil > Date.now());

    const catchRes = await Promise.all([
      emitAck(h1.sock, 'game:intent', { type: 'catch', targetId: h0.meId }),
      emitAck(h2.sock, 'game:intent', { type: 'catch', targetId: h0.meId }),
    ]);
    assert.equal(catchRes.filter((r) => r.ok).length, 1, 'Exactly ONE UNO catch succeeds');
    assert.equal(gUno.players[0].hand.length, 3, 'Victim draws +2 penalty only once');
    void jumpFailures;
  } finally {
    await ctx.cleanup();
  }
});

test('真多人連線 4：房主遊戲中斷線 -> 房主即時轉移 + AI 自動代打不卡局 -> 原 Token 重連奪回控制權 + 表情限流', async () => {
  const ctx = await startTestServer();
  try {
    const [h0, h1, h2] = await Promise.all([
      ctx.connectHuman('原房主'),
      ctx.connectHuman('二號真人'),
      ctx.connectHuman('三號真人'),
    ]);
    const created = await emitAck(h0.sock, 'room:create', { name: h0.name, token: h0.token });
    const code = created.code;
    await emitAck(h1.sock, 'room:join', { code, name: h1.name, token: h1.token });
    await emitAck(h2.sock, 'room:join', { code, name: h2.name, token: h2.token });

    // 測試表情廣播與 1.2s 防洗版限流
    const emoteReceived = Promise.all([h0, h1, h2].map((h) => waitEvent(h.sock, 'chat:emote')));
    assert.equal((await emitAck(h1.sock, 'chat:emote', { icon: '😂', text: '哈囉大家！', tone: 'laugh' })).ok, true);
    await emoteReceived;
    assert.equal(h0.emotes.length, 1);
    assert.equal(h2.emotes[0].text, '哈囉大家！');
    assert.equal((await emitAck(h1.sock, 'chat:emote', { icon: '😂', text: '連發洗版', tone: 'laugh' })).ok, false, 'Spam emote within 1.2s must be blocked');

    // 開局並將當前回合設為原房主 h0（給一張必定可直接出的紅 4，避免隨機抽到 +4 觸發 h1 質疑視窗）
    await emitAck(h0.sock, 'room:start', {});
    const room = ctx.rooms.get(code);
    room.engine.discard.push(makeCard('ft_top', 'red', 3));
    room.engine.activeColor = 'red';
    room.engine.players[0].hand.push(makeCard('ft_r4', 'red', 4));
    room.engine.totalCards += 2;
    room.engine.startTurn(0);
    room.broadcastGame();
    await new Promise((r) => setTimeout(r, 40));

    const versionBefore = room.engine.version;

    // 原房主 h0 突然斷線！驗證：
    // 1. h1 立即收到 room:update 成為新房主 (hostId === h1.meId)
    // 2. AI 在 ~2.6 秒內自動幫斷線的 h0 出牌推進回合，不會讓 h1/h2 乾等 22 秒超時
    const hostTransferP = waitEvent(h1.sock, 'room:update', (d) => d.hostId === h1.meId);
    const botTakeoverP = waitEvent(h1.sock, 'game:update', (d) => d.state.version > versionBefore, 4500);
    h0.sock.disconnect();

    const newLobby = await hostTransferP;
    assert.equal(newLobby.hostId, h1.meId, 'Host must immediately fail over to online h1');
    const h0Seat = newLobby.seats.find((s) => s.id === h0.meId);
    assert.equal(h0Seat.connected, false, 'h0 seat should show disconnected');

    await botTakeoverP;
    assert.ok(room.engine.version > versionBefore, 'BotController must automatically play for disconnected human');

    // 原房主 h0 用同一個 token 重連！驗證：回到原座位、拿回手牌，且重連後輪到 h0 時 AI 絕不會搶出牌
    const h0Re = await ctx.connectHuman(h0.name, h0.token);
    const resyncP = waitEvent(h0Re.sock, 'game:update', (d) => d.resync === true);
    const rejoin = await emitAck(h0Re.sock, 'room:join', { code, name: h0.name, token: h0.token });
    assert.equal(rejoin.ok, true);
    assert.equal(rejoin.reconnected, true);
    assert.equal(rejoin.meId, h0.meId);
    await resyncP;

    // 把回合交給剛重連的 h0Re，等 2.7 秒確認 AI 不會偷幫已上線的真人出牌
    room.engine.startTurn(0);
    room.broadcastGame();
    room.bots.scheduledVersion = -1;
    room.bots.schedule();
    const versionRe = room.engine.version;
    await new Promise((r) => setTimeout(r, 2700));
    assert.equal(room.engine.version, versionRe, 'AI must NOT act for a human after they reconnected!');

    // 測試新房主 h1 主動按「離開房間」(room:leave)，房主立即轉交給在線真人 (h0)，且返回大廳後 h1 座位自動清除
    const hostTransferLeaveP = waitEvent(h2.sock, 'room:update', (d) => d.hostId === h0.meId);
    assert.equal((await emitAck(h1.sock, 'room:leave', {})).ok, true);
    await hostTransferLeaveP;
    assert.equal(room.hostId, h0.meId);

    assert.equal((await emitAck(h0Re.sock, 'room:backToLobby', {})).ok, true);
    assert.equal(room.seats.some((s) => s.id === h1.meId), false, 'Voluntarily left player should be pruned on backToLobby');

    // 測試全體真人斷線後，h2 率先重連時自動接任房主，確保房間永遠不會沒有房主
    h0Re.sock.disconnect();
    h2.sock.disconnect();
    await new Promise((r) => setTimeout(r, 50));
    const h2Re = await ctx.connectHuman(h2.name, h2.token);
    const h2Rejoin = await emitAck(h2Re.sock, 'room:join', { code, name: h2.name, token: h2.token });
    assert.equal(h2Rejoin.ok, true);
    assert.equal(room.hostId, h2.meId, 'First human to reconnect to an all-offline room becomes host');
  } finally {
    await ctx.cleanup();
  }
});
