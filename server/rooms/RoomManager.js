/**
 * RoomManager：建立房號、查詢房間、定期清理閒置房間。
 */
import { Room } from './Room.js';

const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // 排除 0/O/1/I
const IDLE_MS = 10 * 60 * 1000;

export class RoomManager {
  constructor(io) {
    this.io = io;
    this.rooms = new Map();
    this.gc = setInterval(() => this.cleanup(), 60_000);
    this.gc.unref?.();
  }

  genCode() {
    let code;
    do {
      code = '';
      for (let i = 0; i < 4; i++) code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
    } while (this.rooms.has(code));
    return code;
  }

  create() {
    const code = this.genCode();
    const room = new Room(code, this.io);
    this.rooms.set(code, room);
    return room;
  }

  get(code) {
    if (!code) return null;
    return this.rooms.get(String(code).trim().toUpperCase()) || null;
  }

  cleanup() {
    const now = Date.now();
    for (const [code, room] of this.rooms) {
      if (room.humanCount() === 0 && now - room.lastActivity > IDLE_MS) {
        room.stopTimers();
        this.rooms.delete(code);
      }
    }
  }

  close() {
    clearInterval(this.gc);
    for (const room of this.rooms.values()) room.stopTimers();
    this.rooms.clear();
  }
}
