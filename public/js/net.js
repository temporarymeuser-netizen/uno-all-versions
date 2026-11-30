import { store } from './store.js';

class NetClient {
  constructor() {
    this.socket = null;
    this.handlers = new Map();
  }

  connect() {
    this.socket = window.io({ transports: ['websocket', 'polling'] });
    this.socket.on('connect', () => this.fire('connect'));
    this.socket.on('disconnect', () => this.fire('disconnect'));
    this.socket.on('room:update', (data) => this.fire('room:update', data));
    this.socket.on('room:kicked', (data) => this.fire('room:kicked', data));
    this.socket.on('game:update', (data) => {
      if (data.state?.serverNow) {
        store.clockOffset = data.state.serverNow - Date.now();
      }
      if (!data.resync && store.seq > 0 && data.seq > store.seq + 1) {
        this.socket.emit('game:resync');
      }
      store.seq = data.seq;
      this.fire('game:update', data);
    });
    this.socket.on('game:ended', () => this.fire('game:ended'));
    this.socket.on('chat:emote', (data) => this.fire('chat:emote', data));
    this.socket.on('error:toast', (data) => this.fire('error:toast', data));
  }

  on(ev, fn) {
    if (!this.handlers.has(ev)) this.handlers.set(ev, new Set());
    this.handlers.get(ev).add(fn);
  }

  fire(ev, data) {
    for (const fn of this.handlers.get(ev) || []) fn(data);
  }

  call(ev, payload = {}) {
    return new Promise((resolve) => {
      this.socket.emit(ev, payload, (res) => resolve(res || { ok: false, error: '無回應' }));
    });
  }

  intent(payload) {
    return this.call('game:intent', payload);
  }
}

export const net = new NetClient();
