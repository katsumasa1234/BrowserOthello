import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';
import RoomManager from './services/RoomManager.js';

const app = express();
const server = http.createServer(app);

const io = new Server(server, {
  cors: {
    origin: (origin, callback) => {
      // Allow requests with no origin (like mobile apps or curl requests)
      if (!origin) return callback(null, true);
      // Allow localhost and configured frontend origins
      if (origin.startsWith('http://localhost') || origin.startsWith('http://127.0.0.1')) {
        return callback(null, true);
      }
      // Allow same-origin requests
      callback(null, true);
    },
    methods: ['GET', 'POST'],
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

app.use(cors());
app.use(express.json());

const roomManager = new RoomManager(io);

// Middleware to log connection attempts
io.use((socket, next) => {
  console.log(`Connection attempt: ${socket.id}`);
  next();
});

io.on('connection', (socket) => {
  console.log('User connected:', socket.id);

  socket.on('create-room', ({ playerName, isPrivate, password } = {}) => {
    roomManager.createRoom(socket, playerName, { isPrivate, password });
  });

  socket.on('join-room', ({ roomCode, playerName, password } = {}) => {
    roomManager.joinRoom(socket, roomCode, playerName, password);
  });

  socket.on('accept-game', ({ roomCode }) => {
    roomManager.acceptGame(socket, roomCode);
  });

  socket.on('place-stone', ({ roomId, move }) => {
    roomManager.placeStone(socket, roomId, move);
  });

  socket.on('leave-room', () => {
    roomManager.leaveRoom(socket);
  });

  socket.on('find-opponent', ({ playerName }) => {
    roomManager.findOpponent(socket, playerName);
  });

  socket.on('cancel-matchmaking', () => {
    roomManager.removeFromQueue(socket);
  });

  socket.on('disconnect', () => {
    console.log('User disconnected:', socket.id);
    roomManager.handleDisconnect(socket);
  });
});

// Health check
app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// Root: friendly hint (this port is API/WebSocket only, the game UI is served elsewhere)
app.get('/', (req, res) => {
  res.type('html').send(`
    <div style="font-family:sans-serif;max-width:520px;margin:60px auto;padding:24px;border-radius:12px;background:#e8f4f8;color:#2c3e50;">
      <h2>Othello ゲームサーバー</h2>
      <p>このポート（5000）はAPI・WebSocket専用です。ゲーム画面はここではありません。</p>
      <p>ブラウザでは <b>フロントエンドのアドレス</b>（開発時は <a href="http://localhost:3000">http://localhost:3000</a>）を開いてください。</p>
    </div>
  `);
});

const PORT = process.env.PORT || 5000;

// Only listen if this is the main module
if (process.env.NODE_ENV !== 'test') {
  server.listen(PORT, () => {
    console.log(`Server running on port ${PORT}`);
  });
}

export { app, server, io };
