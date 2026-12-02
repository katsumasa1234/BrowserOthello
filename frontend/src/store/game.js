import { create } from 'zustand';
import { createGame, cloneGame, applyMove } from '../engine/othello.js';
import { getAIMove } from '../ai/ai.js';
import socketService from '../services/socket.js';

const BLACK = 1;
const WHITE = 2;

// Direct socket reference - no getter indirection
const socket = socketService.getSocket();

// Track all socket listeners for cleanup
const registeredListeners = [];

export function clearSocketHandlers() {
  registeredListeners.forEach(({ eventName, handler }) => {
    socket.off(eventName, handler);
  });
  registeredListeners.length = 0;
}

export function setSocketHandlers(handlers) {
  const eventMap = {
    onRoomCreated: 'room-created',
    onJoinedRoom: 'joined-room',
    onPlayerJoined: 'player-joined',
    onGameStart: 'game-start',
    onMoveApplied: 'move-applied',
    onGameEnd: 'game-end',
    onError: 'error',
    onOpponentLeft: 'opponent-left',
    onRoomClosed: 'room-closed',
    onJoinFailed: 'join-failed',
    onRoomCreateFailed: 'room-create-failed',
  };

  for (const [handlerName, eventName] of Object.entries(eventMap)) {
    const handler = handlers[handlerName];
    if (handler) {
      socket.off(eventName); // remove existing first
      socket.on(eventName, handler);
      registeredListeners.push({ eventName, handler });
    }
  }
}

// Helper: ensure socket is connected, wait up to 10 seconds
function connectSocketAndWait() {
  return new Promise((resolve, reject) => {
    if (socket.connected) {
      resolve(socket);
      return;
    }

    socket.connect();

    const timeout = setTimeout(() => {
      cleanup();
      reject(new Error('接続がタイムアウトしました'));
    }, 10000);

    function onConnect() {
      clearTimeout(timeout);
      cleanup();
      resolve(socket);
    }

    function onError(err) {
      clearTimeout(timeout);
      cleanup();
      reject(err);
    }

    function cleanup() {
      socket.off('connect', onConnect);
      socket.off('connect_error', onError);
    }

    socket.once('connect', onConnect);
    socket.once('connect_error', onError);
  });
}

const useGameStore = create((set, get) => ({
  game: null,
  mode: 'menu',
  difficulty: 'medium',
  myColor: BLACK,
  roomId: null,
  roomCode: null,
  isHost: false,
  isPrivate: false, // host created a password-protected room
  roomPassword: null, // kept locally so the waiting screen can show it back to the host
  joinError: null, // last join failure ({ message, reason }) so the join form can explain it
  opponentName: null,
  playerJoined: false, // host: has opponent joined?
  waitingForOpponent: false,
  playerName: '',
  notification: null,
  multiplayerLeft: false, // multiplayer session ended (opponent left / disconnect)
  multiplayerLeftMessage: null,
  mpMovePending: false, // true while waiting for the server to confirm a move
  aiThinking: false,   // true while the AI is computing a move (expert level can take seconds)
  connected: socket.connected,

  setNotification: (notif) => set({ notification: notif }),

  setWaitingForOpponent: (value) => set({ waitingForOpponent: value }),

  resetMultiplayerState: () => {
    set({
      roomId: null,
      roomCode: null,
      isHost: false,
      isPrivate: false,
      roomPassword: null,
      joinError: null,
      opponentName: null,
      playerJoined: false,
      waitingForOpponent: false,
      multiplayerLeft: false,
      multiplayerLeftMessage: null,
      mpMovePending: false,
    });
  },

  startAIGame: (difficulty, color = BLACK) => {
    cancelAiSearch(); // abandon a search left over from a previous game
    set({
      mode: 'ai',
      game: cloneGame(createGame()),
      difficulty,
      myColor: color,
      notification: null,
      waitingForOpponent: false,
      roomId: null,
      roomCode: null,
      multiplayerLeft: false,
      multiplayerLeftMessage: null,
      mpMovePending: false,
    });

    if (color === WHITE) {
      setTimeout(() => aiMove(), 500);
    }
  },

  startMultiplayerCreate: async (playerName, options = {}) => {
    const isPrivate = Boolean(options.isPrivate);
    const password = isPrivate ? String(options.password || '').trim().slice(0, 24) : '';

    set({
      playerName,
      isHost: true,
      isPrivate,
      roomPassword: isPrivate ? password : null,
      joinError: null,
      waitingForOpponent: true,
      notification: null,
      roomId: null,
      roomCode: null,
      opponentName: null,
      playerJoined: false,
      multiplayerLeft: false,
      multiplayerLeftMessage: null,
      mpMovePending: false,
    });
    try {
      const sock = await connectSocketAndWait();

      set({ mode: 'multiplayer' });

      sock.emit('create-room', { playerName, isPrivate, password });
    } catch (err) {
      set({
        waitingForOpponent: false,
        mode: 'menu',
        notification: { message: '接続エラー: サーバーに接続できません', timestamp: Date.now() },
      });
    }
  },

  joinMultiplayer: async (roomCode, playerName, password = '') => {
    set({
      playerName,
      roomCode,
      isPrivate: false,
      roomPassword: String(password || '').trim().slice(0, 24) || null,
      joinError: null,
      isHost: false,
      waitingForOpponent: true,
      notification: null,
      multiplayerLeft: false,
      multiplayerLeftMessage: null,
      mpMovePending: false,
    });
    try {
      const sock = await connectSocketAndWait();

      set({ mode: 'multiplayer' });

      sock.emit('join-room', { roomCode, playerName, password: String(password || '').trim() });
    } catch (err) {
      set({
        waitingForOpponent: false,
        mode: 'menu',
        notification: { message: '接続エラー: サーバーに接続できません', timestamp: Date.now() },
      });
    }
  },

  findOpponent: async (playerName) => {
    set({
      playerName,
      isHost: false,
      isPrivate: false,
      roomPassword: null,
      joinError: null,
      waitingForOpponent: true,
      roomId: null,
      roomCode: null,
      notification: null,
      multiplayerLeft: false,
      multiplayerLeftMessage: null,
      mpMovePending: false,
    });
    try {
      const sock = await connectSocketAndWait();

      set({ mode: 'multiplayer' });

      sock.emit('find-opponent', { playerName });
    } catch (err) {
      set({
        waitingForOpponent: false,
        mode: 'menu',
        notification: { message: '接続エラー: サーバーに接続できません', timestamp: Date.now() },
      });
    }
  },

  acceptGame: async (roomCode) => {
    try {
      const sock = await connectSocketAndWait();
      sock.emit('accept-game', { roomCode });
    } catch (err) {
      set({ notification: { message: '接続に失敗しました', timestamp: Date.now() } });
    }
  },

  // Called from lobby / waiting screens
  cancelMatchmaking: () => {
    if (socket.connected) {
      socket.emit('cancel-matchmaking');
      socket.emit('leave-room');
    }
    get().resetMultiplayerState();
    set({ mode: 'menu', notification: { message: 'マッチングをキャンセルしました', timestamp: Date.now() } });
  },

  placeStone: (row, col) => {
    const state = get();
    if (!state.game || state.game.gameOver) return;

    if (state.mode === 'ai') {
      if (state.game.currentPlayer !== state.myColor) return;
      const isValid = state.game.validMoves.some(m => m.row === row && m.col === col);
      if (!isValid) return;

      const newGame = applyMove(state.game, { row, col });
      useGameStore.setState({ game: cloneGame(newGame), notification: null });

      // AI's turn
      if (newGame.currentPlayer !== state.myColor && !newGame.gameOver) {
        setTimeout(() => aiMove(), 300);
      }
    } else {
      // Multiplayer mode - send to server
      if (state.mpMovePending || !socket.connected) return;
      if (state.game.currentPlayer !== state.myColor) return;

      const isValid = state.game.validMoves.some(m => m.row === row && m.col === col);
      if (!isValid) return;

      set({ mpMovePending: true });
      socket.emit('place-stone', {
        roomId: state.roomId,
        move: { row, col },
      });
    }
  },

  // Return to the main menu from any state
  leaveGame: () => {
    const state = get();
    cancelAiSearch(); // stop any AI search that is still running

    if (state.mode === 'multiplayer' && socket.connected) {
      socket.emit('leave-room');
    }
    state.resetMultiplayerState();
    set({
      mode: 'menu',
      game: null,
      notification: null,
    });
  },

  clearNotification: () => set({ notification: null }),
}));

// Module-level AI move function uses getState() which is available on the created store.
// The search itself runs in a Web Worker: the strongest level spends up to a few
// seconds per move, and off the main thread the board/animations never freeze.
let aiWorker = null;
let aiSearchId = 0;

function getAiWorker() {
  if (aiWorker) return aiWorker;
  try {
    aiWorker = new Worker(new URL('../ai/ai.worker.js', import.meta.url), { type: 'module' });
  } catch {
    aiWorker = null; // Worker unavailable -> search on the main thread
  }
  return aiWorker;
}

// Drop any in-flight search (new game started, board left, ...)
function cancelAiSearch() {
  aiSearchId++;
  if (aiWorker) {
    aiWorker.terminate();
    aiWorker = null;
  }
  useGameStore.setState({ aiThinking: false });
}

function aiMove() {
  const state = useGameStore.getState();
  const { game, mode, myColor, difficulty } = state;
  if (!game || mode !== 'ai' || game.gameOver) return;

  const aiColor = myColor === BLACK ? WHITE : BLACK;
  if (game.currentPlayer !== aiColor) return;

  const searchId = ++aiSearchId;
  useGameStore.setState({ aiThinking: true });

  const applyAiMove = (move) => {
    if (searchId !== aiSearchId) return; // stale answer, the game has moved on
    useGameStore.setState({ aiThinking: false });

    const cur = useGameStore.getState();
    // The game may have changed (new game, left, game over) while thinking
    if (!cur.game || cur.mode !== 'ai' || cur.game.gameOver || cur.game.currentPlayer !== aiColor) return;
    if (!move) return;

    const newGame = applyMove(cur.game, move);
    useGameStore.setState({ game: cloneGame(newGame), notification: null });

    // If AI played and now it's again the AI's turn (auto-pass by opponent), keep going
    if (newGame.currentPlayer === aiColor && !newGame.gameOver) {
      setTimeout(() => aiMove(), 300);
    }
  };

  const worker = getAiWorker();
  if (!worker) {
    applyAiMove(getAIMove(game, aiColor, difficulty));
    return;
  }

  worker.onmessage = (event) => {
    if (event.data?.searchId === searchId) applyAiMove(event.data.move);
  };
  worker.onerror = () => {
    // Worker failed to load/run - search on the main thread instead
    if (aiWorker === worker) {
      worker.terminate();
      aiWorker = null;
    }
    applyAiMove(getAIMove(game, aiColor, difficulty));
  };

  // One tick first so the "thinking" state reaches the screen before the search runs
  setTimeout(() => worker.postMessage({ searchId, game, player: aiColor, difficulty }), 30);
}

export default useGameStore;
