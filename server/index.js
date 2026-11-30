import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server } from 'socket.io';
import { RoomManager } from './rooms/RoomManager.js';
import { registerSocketHandlers } from './net/socketHandlers.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.resolve(__dirname, '..', 'public');

export function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use('/assets', express.static(path.join(PUBLIC_DIR, 'assets'), { maxAge: '7d' }));
  app.use(express.static(PUBLIC_DIR, { maxAge: 0, etag: true }));
  app.get('/health', (_, res) => res.json({ ok: true }));

  const server = http.createServer(app);
  const io = new Server(server, {
    cors: { origin: '*' },
    pingInterval: 20000,
    pingTimeout: 20000,
  });
  const rooms = new RoomManager(io);
  registerSocketHandlers(io, rooms);

  return { app, server, io, rooms };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT) || 3000;
  const host = process.env.HOST || '0.0.0.0';
  const { server } = createServer();
  server.listen(port, host, () => {
    console.log(`UNO 伺服器已啟動：http://localhost:${port}`);
  });
}
