/**
 * Socket.io 事件路由與基本限流
 */
export function registerSocketHandlers(io, rooms) {
  io.on('connection', (socket) => {
    let currentRoom = null;
    let currentSeatId = null;

    const reply = (cb, data) => { if (typeof cb === 'function') cb(data); };
    const toast = (msg) => socket.emit('error:toast', { message: msg });

    const leavePrevious = () => {
      if (currentRoom && currentSeatId) {
        currentRoom.leave(currentSeatId);
        currentRoom = null;
        currentSeatId = null;
      }
    };

    socket.on('room:create', ({ name, token } = {}, cb) => {
      if (!token) return reply(cb, { ok: false, error: '缺少識別碼' });
      leavePrevious();
      const room = rooms.create();
      const res = room.join({ token, name, socketId: socket.id });
      if (!res.ok) return reply(cb, res);
      currentRoom = room;
      currentSeatId = res.seat.id;
      reply(cb, { ok: true, code: room.code, meId: res.seat.id });
    });

    socket.on('room:join', ({ code, name, token } = {}, cb) => {
      if (!token) return reply(cb, { ok: false, error: '缺少識別碼' });
      const room = rooms.get(code);
      if (!room) return reply(cb, { ok: false, error: '找不到這個房號' });
      if (currentRoom && currentRoom !== room) leavePrevious();
      const res = room.join({ token, name, socketId: socket.id });
      if (!res.ok) return reply(cb, res);
      currentRoom = room;
      currentSeatId = res.seat.id;
      reply(cb, { ok: true, code: room.code, meId: res.seat.id, reconnected: res.reconnected });
    });

    socket.on('room:leave', (_, cb) => {
      leavePrevious();
      reply(cb, { ok: true });
    });

    socket.on('room:settings', (patch, cb) => {
      if (!currentRoom) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.updateSettings(currentSeatId, patch);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('room:addBot', (_, cb) => {
      if (!currentRoom) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.addBot(currentSeatId);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('room:kick', ({ targetId } = {}, cb) => {
      if (!currentRoom) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.kick(currentSeatId, targetId);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('room:swapSeat', ({ fromIdx, toIdx } = {}, cb) => {
      if (!currentRoom) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.swapSeat(currentSeatId, fromIdx, toIdx);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('room:start', (_, cb) => {
      if (!currentRoom) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.startGame(currentSeatId);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('room:backToLobby', (_, cb) => {
      if (!currentRoom) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.backToLobby(currentSeatId);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('game:intent', (intent, cb) => {
      if (!currentRoom || !currentSeatId) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.applyIntent(currentSeatId, intent);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('game:resync', () => {
      if (!currentRoom || !currentSeatId) return;
      const seat = currentRoom.seatById(currentSeatId);
      if (seat) currentRoom.sendFullStateTo(seat);
    });

    socket.on('chat:emote', (payload, cb) => {
      if (!currentRoom || !currentSeatId) return reply(cb, { ok: false, error: '尚未加入房間' });
      const res = currentRoom.sendEmote(currentSeatId, payload);
      if (!res.ok) toast(res.error);
      reply(cb, res);
    });

    socket.on('disconnect', () => {
      if (currentRoom) currentRoom.disconnect(socket.id);
    });
  });
}
