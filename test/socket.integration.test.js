import test from 'node:test';
import assert from 'node:assert/strict';
import { io as ioc } from 'socket.io-client';
import { createServer } from '../server/index.js';

function emitAck(socket, event, payload) {
  return new Promise((resolve) => socket.emit(event, payload, resolve));
}

function waitEvent(socket, event, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`timeout waiting ${event}`)), timeoutMs);
    socket.once(event, (data) => { clearTimeout(t); resolve(data); });
  });
}

test('Socket 整合：建房、加 Bot、切換模式、開局與斷線重連回原座位', async () => {
  const { server, io, rooms } = createServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const url = `http://127.0.0.1:${port}`;
  const token = 'test-token-reconnect-1';

  const c1 = ioc(url, { transports: ['websocket'], reconnection: false });
  await waitEvent(c1, 'connect');

  try {
    const created = await emitAck(c1, 'room:create', { name: '艾文', token });
    assert.equal(created.ok, true);
    assert.equal(created.code.length, 4);

    assert.equal((await emitAck(c1, 'room:addBot', {})).ok, true);
    assert.equal((await emitAck(c1, 'room:addBot', {})).ok, true);
    assert.equal((await emitAck(c1, 'room:addBot', {})).ok, true);

    const setRes = await emitAck(c1, 'room:settings', { modeId: 'flip', botLevel: 'hard', teams: { enabled: true, count: 2 } });
    assert.equal(setRes.ok, true);

    const gameUpdateP = waitEvent(c1, 'game:update');
    const startRes = await emitAck(c1, 'room:start', {});
    assert.equal(startRes.ok, true);
    const first = await gameUpdateP;
    assert.equal(first.state.mode.id, 'flip');
    assert.equal(first.state.teams.enabled, true);
    assert.equal(first.state.me.hand.length, 7);

    // 模擬斷線後用同一個 token 重連
    c1.disconnect();
    const c2 = ioc(url, { transports: ['websocket'], reconnection: false });
    await waitEvent(c2, 'connect');
    const resyncP = waitEvent(c2, 'game:update');
    const rejoined = await emitAck(c2, 'room:join', { code: created.code, name: '艾文', token });
    assert.equal(rejoined.ok, true);
    assert.equal(rejoined.reconnected, true);
    assert.equal(rejoined.meId, created.meId);
    const synced = await resyncP;
    assert.equal(synced.state.me.id, created.meId);
    c2.disconnect();
  } finally {
    c1.close();
    rooms.close();
    io.disconnectSockets(true);
    io.close();
    server.closeAllConnections?.();
    server.close();
  }
});
