import { useEffect, useCallback } from 'react';
import useGameStore, { clearSocketHandlers, setSocketHandlers as storeSetSocketHandlers } from './store/game.js';
import socketService from './services/socket.js';
import Menu from './components/Menu';
import GameBoard from './components/GameBoard';
import Toast from './components/Toast';

function App() {
  const { mode, game, notification, setNotification, waitingForOpponent } = useGameStore();

  // 通知は固定レイヤーの Toast で表示。表示時間が来たら消す（kind ごとに長さを変えられる）
  useEffect(() => {
    if (!notification) return;
    const duration = notification.duration || 5000;
    const timer = setTimeout(() => {
      useGameStore.setState({ notification: null });
    }, duration);
    return () => clearTimeout(timer);
  }, [notification]);

  const handleRoomCreated = useCallback((data) => {
    if (data && data.roomCode) {
      useGameStore.setState({
        roomId: data.roomId,
        roomCode: data.roomCode,
        isHost: true,
        isPrivate: Boolean(data.isPrivate),
        playerJoined: false,
        waitingForOpponent: true,
        notification: {
          message: data.isPrivate
            ? 'プライベートルームを作成しました。コードとパスワードを相手に教えて待ちましょう'
            : 'ルームを作成しました。コードを相手に教えて待ちましょう',
          timestamp: Date.now(),
        },
      });
    }
  }, []);

  const handleJoinedRoom = useCallback((data) => {
    if (data && data.roomCode) {
      useGameStore.setState({
        roomId: data.roomId,
        roomCode: data.roomCode,
        isPrivate: Boolean(data.isPrivate),
        opponentName: data.opponentName,
        waitingForOpponent: true,
        playerJoined: false,
        joinError: null,
        notification: { message: `ルーム「${data.roomCode}」に参加しました！`, timestamp: Date.now() },
      });
    }
  }, []);

  const handlePlayerJoined = useCallback((data) => {
    if (data && data.isHost) {
      useGameStore.setState({
        playerJoined: true,
        notification: { message: '相手が参加しました！ゲーム開始できます', timestamp: Date.now() },
      });
    }
  }, []);

  const handleGameStart = useCallback((data) => {
    useGameStore.setState({
      game: data.game,
      myColor: data.myColor,
      opponentName: data.opponentName,
      roomId: data.roomId,
      waitingForOpponent: false,
      playerJoined: false,
      mpMovePending: false,
      notification: { message: 'ゲームスタート！', timestamp: Date.now() },
    });
  }, []);

  const handleMoveApplied = useCallback((data) => {
    if (data && data.newGame) {
      useGameStore.setState({ game: data.newGame, mpMovePending: false, notification: null });
    } else {
      useGameStore.setState({ mpMovePending: false });
    }
  }, []);

  const handleGameEnd = useCallback((data) => {
    useGameStore.setState({
      game: data.game,
      waitingForOpponent: false,
      playerJoined: false,
      mpMovePending: false,
    });
  }, []);

  const handleOpponentLeft = useCallback((data) => {
    useGameStore.setState({
      notification: { message: data?.message || '相手が離脱しました', timestamp: Date.now() },
      multiplayerLeft: true,
      multiplayerLeftMessage: data?.message || '相手が離脱しました',
      mpMovePending: false,
    });
  }, []);

  const handleRoomClosed = useCallback((data) => {
    const { game } = useGameStore.getState();
    // If the game already finished, keep showing the result instead of bouncing to the menu
    if (game && game.gameOver) {
      useGameStore.setState({
        mpMovePending: false,
        notification: { message: data?.message || 'ルームが閉じられました', timestamp: Date.now() },
      });
      return;
    }
    useGameStore.getState().resetMultiplayerState();
    useGameStore.setState({
      mode: 'menu',
      game: null,
      notification: { message: data?.message || 'ルームが閉じられました', timestamp: Date.now() },
    });
  }, []);

  const handleJoinFailed = useCallback((data) => {
    // Keep the failure on the store so the menu can return to the join form
    // (instead of the main menu) and explain what went wrong there.
    useGameStore.getState().resetMultiplayerState();
    useGameStore.setState({
      mode: 'menu',
      joinError: {
        message: data?.message || 'ルームに参加できませんでした',
        reason: data?.reason || 'failed',
        timestamp: Date.now(),
      },
    });
  }, []);

  const handleRoomCreateFailed = useCallback((data) => {
    useGameStore.getState().resetMultiplayerState();
    useGameStore.setState({
      mode: 'menu',
      notification: { message: data?.message || 'ルームを作成できませんでした', timestamp: Date.now() },
    });
  }, []);

  const handleError = useCallback((data) => {
    if (data && data.message) {
      useGameStore.setState({ mpMovePending: false });
      setNotification({ message: data.message, timestamp: Date.now() });
    }
  }, [setNotification]);

  const handleDisconnect = useCallback(() => {
    useGameStore.setState({ connected: false });

    const { mode: currentMode, game: currentGame } = useGameStore.getState();
    if (currentMode === 'multiplayer' && currentGame) {
      useGameStore.setState({
        notification: { message: '接続が切断されました', timestamp: Date.now() },
        multiplayerLeft: true,
        multiplayerLeftMessage: '接続が切断されました',
      });
    } else if (currentMode === 'multiplayer') {
      useGameStore.getState().resetMultiplayerState();
      useGameStore.setState({ mode: 'menu' });
    }
  }, []);

  const handleReconnect = useCallback(() => {
    useGameStore.setState({ connected: true });
  }, []);

  // Register all socket handlers once on mount
  useEffect(() => {
    storeSetSocketHandlers({
      onRoomCreated: handleRoomCreated,
      onJoinedRoom: handleJoinedRoom,
      onPlayerJoined: handlePlayerJoined,
      onGameStart: handleGameStart,
      onMoveApplied: handleMoveApplied,
      onGameEnd: handleGameEnd,
      onOpponentLeft: handleOpponentLeft,
      onRoomClosed: handleRoomClosed,
      onJoinFailed: handleJoinFailed,
      onRoomCreateFailed: handleRoomCreateFailed,
      onError: handleError,
    });

    const socket = socketService.getSocket();
    socket.on('disconnect', handleDisconnect);
    socket.on('reconnect', handleReconnect);

    return () => {
      clearSocketHandlers();
      socket.off('disconnect', handleDisconnect);
      socket.off('reconnect', handleReconnect);
    };
  }, [
    handleRoomCreated, handleJoinedRoom, handlePlayerJoined, handleGameStart,
    handleMoveApplied, handleGameEnd, handleOpponentLeft, handleRoomClosed,
    handleJoinFailed, handleRoomCreateFailed, handleError, handleDisconnect, handleReconnect,
  ]);

  // Menu is shown while in the menu or while waiting in a lobby;
  // the game board is shown once the game has started.
  const shouldShowMenu = mode === 'menu' || waitingForOpponent || !game;

  return (
    <>
      <Toast />
      {shouldShowMenu ? <Menu /> : <GameBoard />}
    </>
  );
}

export default App;
