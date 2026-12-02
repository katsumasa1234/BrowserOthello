import { v4 as uuidv4 } from 'uuid';
import { createGame, applyMove, cloneGame } from '../../shared/othello.js';

const BLACK = 1;
const WHITE = 2;

// Generate 6-character room code
function generateRoomCode() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += chars[Math.floor(Math.random() * chars.length)];
  }
  return code;
}

class RoomManager {
  constructor(io) {
    this.io = io;
    // roomId -> { roomId, roomCode, status, hostId, game, playerNames, sockets: Map<socketId, {socket, name, color}> }
    this.rooms = new Map();
    // Matchmaking queue for random matching
    this.matchQueue = [];
  }

  findRoomBySocket(socket) {
    for (const [roomId, room] of this.rooms) {
      if (room.sockets.has(socket.id)) {
        return { roomId, room };
      }
    }
    return null;
  }

  findRoomByCode(roomCode) {
    for (const [roomId, room] of this.rooms) {
      if (room.roomCode === roomCode) {
        return { roomId, room };
      }
    }
    return null;
  }

  // Remove a socket from its room, notify the remaining player, and delete the room.
  // During 'playing' the event is 'opponent-left', during 'waiting' it is 'room-closed'.
  detachSocketFromRoom(socket, message) {
    const found = this.findRoomBySocket(socket);
    if (!found) return;

    const { roomId, room } = found;
    room.sockets.delete(socket.id);
    socket.leave(roomId);

    const other = Array.from(room.sockets.values())[0];
    if (other) {
      // While waiting the room is destroyed (room-closed). While playing OR finished,
      // keep the other player's view intact: 'playing' gets opponent-left,
      // 'finished' also gets opponent-left so the game-over result stays visible.
      const eventName = room.status === 'waiting' ? 'room-closed' : 'opponent-left';
      this.io.to(other.socket.id).emit(eventName, { message });
    }

    this.rooms.delete(roomId);
  }

  createRoom(socket, playerName) {
    // A socket can only be in one room at a time
    this.removeFromQueue(socket);
    this.detachSocketFromRoom(socket, 'ルームが閉じられました');

    const roomCode = generateRoomCode();
    const roomId = uuidv4();

    this.rooms.set(roomId, {
      roomId,
      roomCode,
      status: 'waiting', // waiting, playing, finished
      hostId: socket.id,
      game: null,
      playerNames: [playerName],
      sockets: new Map([[socket.id, { socket, name: playerName, color: BLACK }]]),
    });

    socket.join(roomId);
    socket.emit('room-created', { roomCode, roomId });
  }

  joinRoom(socket, roomCode, playerName) {
    if (this.findRoomBySocket(socket)) {
      socket.emit('join-failed', { message: 'すでに参加しているルームがあります。' });
      return;
    }

    const found = this.findRoomByCode(roomCode);

    if (!found) {
      socket.emit('join-failed', { message: 'ルームが見つかりません。' });
      return;
    }

    const { roomId, room } = found;

    if (room.status !== 'waiting') {
      socket.emit('join-failed', { message: 'ゲームはすでに開始されています。' });
      return;
    }

    if (!room.sockets.has(room.hostId)) {
      // Host is gone - clean up and tell the joiner
      this.rooms.delete(roomId);
      socket.emit('join-failed', { message: 'ホストが切断されました。' });
      return;
    }

    const hostEntry = room.sockets.get(room.hostId);

    room.sockets.set(socket.id, { socket, name: playerName, color: WHITE });
    room.playerNames.push(playerName);

    // Tell host a player joined
    this.io.to(hostEntry.socket.id).emit('player-joined', {
      player: playerName,
      isHost: true,
    });

    // Tell joining player they joined successfully
    socket.join(roomId);
    socket.emit('joined-room', { roomCode, roomId, opponentName: hostEntry.name });
  }

  acceptGame(socket, roomCode) {
    const found = this.findRoomByCode(roomCode);
    if (!found) return;

    const { roomId, room } = found;

    // Only room members may start the game, and only once 2 players are present
    if (room.status !== 'waiting') return;
    if (!room.sockets.has(socket.id)) return;

    const entries = Array.from(room.sockets.values());
    if (entries.length < 2) return;

    // Start game. Map preserves insertion order: host (BLACK) first, guest (WHITE) second.
    room.game = cloneGame(createGame());
    room.status = 'playing';

    const [player1, player2] = entries;

    this.io.to(player1.socket.id).emit('game-start', {
      game: cloneGame(room.game),
      myColor: player1.color,
      opponentName: player2.name,
      roomId,
    });

    this.io.to(player2.socket.id).emit('game-start', {
      game: cloneGame(room.game),
      myColor: player2.color,
      opponentName: player1.name,
      roomId,
    });
  }

  placeStone(socket, roomId, move) {
    const room = this.rooms.get(roomId);
    if (!room || room.status !== 'playing' || !room.game) {
      console.log('[place-stone] room not found/playing', { roomId, status: room?.status });
      return;
    }

    const myEntry = room.sockets.get(socket.id);
    if (!myEntry) {
      console.log('[place-stone] socket not in room', { roomId, code: room.roomCode, socketId: socket.id, members: [...room.sockets.keys()] });
      return;
    }

    // Turn validation: a player may only move on their own turn
    if (myEntry.color !== room.game.currentPlayer) {
      console.log('[place-stone] wrong turn', { code: room.roomCode, socketId: socket.id, myColor: myEntry.color, currentPlayer: room.game.currentPlayer, moveCount: room.game.moveHistory.length });
      socket.emit('error', { message: '今はあなたの番ではありません。' });
      return;
    }

    // Move validation
    const isValid = room.game.validMoves.some(m => m.row === move.row && m.col === move.col);
    if (!isValid) {
      socket.emit('error', { message: 'その場所は合法な手ではありません。' });
      return;
    }

    const newGame = applyMove(room.game, move);
    room.game = newGame;

    // Send updated game state to both players
    this.io.to(roomId).emit('move-applied', {
      move,
      player: myEntry.color,
      newGame: cloneGame(newGame),
    });

    // Game over?
    if (newGame.gameOver) {
      room.status = 'finished';

      // Winner is determined by disc color, not by who moved last
      let winnerName = null;
      if (newGame.winner) {
        for (const entry of room.sockets.values()) {
          if (entry.color === newGame.winner) {
            winnerName = entry.name;
            break;
          }
        }
      }

      this.io.to(roomId).emit('game-end', {
        game: cloneGame(newGame),
        winner: newGame.winner,
        winnerName: winnerName || '引き分け',
        scores: newGame.score,
      });
    }
  }

  leaveRoom(socket) {
    this.detachSocketFromRoom(socket, '相手がゲームから離脱しました');
  }

  handleDisconnect(socket) {
    // Remove from matchmaking queue
    this.removeFromQueue(socket);
    // Remove from any room and notify the opponent
    this.detachSocketFromRoom(socket, '相手が接続を切断しました');
  }

  findOpponent(socket, playerName) {
    // Save playerName on socket for future use
    if (playerName) {
      socket.data.playerName = playerName;
    }

    // Avoid duplicate queue entries
    this.removeFromQueue(socket);

    // Add to matching queue
    this.matchQueue.push({ socket, name: playerName || 'Player' });

    // Try to find a match in the queue
    if (this.matchQueue.length >= 2) {
      const player1 = this.matchQueue.shift();
      const player2 = this.matchQueue.shift();

      // Create a new room for the matched players
      const roomCode = generateRoomCode();
      const roomId = uuidv4();

      this.rooms.set(roomId, {
        roomId,
        roomCode,
        status: 'waiting',
        hostId: player1.socket.id,
        game: null,
        playerNames: [player1.name, player2.name],
        sockets: new Map([
          [player1.socket.id, { socket: player1.socket, name: player1.name, color: BLACK }],
          [player2.socket.id, { socket: player2.socket, name: player2.name, color: WHITE }],
        ]),
      });

      // Join both players to the room
      player1.socket.join(roomId);
      player2.socket.join(roomId);

      // Notify host (player1)
      player1.socket.emit('room-created', { roomCode, roomId });

      // Notify host that the second player has joined
      player1.socket.emit('player-joined', {
        player: player2.name,
        isHost: true,
      });

      // Notify joiner (player2)
      player2.socket.emit('joined-room', { roomCode, roomId, opponentName: player1.name });
    }
  }

  removeFromQueue(socket) {
    const idx = this.matchQueue.findIndex(entry => entry.socket.id === socket.id);
    if (idx !== -1) {
      this.matchQueue.splice(idx, 1);
    }
  }
}

export default RoomManager;
