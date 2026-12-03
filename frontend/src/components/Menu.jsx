import { useState, useEffect, useRef } from 'react';
import useGameStore from '../store/game.js';
import './Menu.css';

export default function Menu() {
  const [difficulty, setDifficulty] = useState('medium');
  const [myColor, setMyColor] = useState('BLACK');
  const [playerName, setPlayerName] = useState('');
  const [roomCodeInput, setRoomCodeInput] = useState('');
  const [copied, setCopied] = useState(false);
  const [isPrivate, setIsPrivate] = useState(false);
  const [roomPasswordInput, setRoomPasswordInput] = useState('');
  const [joinPasswordInput, setJoinPasswordInput] = useState('');
  const [copiedPassword, setCopiedPassword] = useState(false);
  // 参加に失敗した直後にメニューへ戻った場合は、参加フォームから再開する
  const [view, setView] = useState(() => (useGameStore.getState().joinError ? 'multiplayer-join' : 'main'));

  const {
    startAIGame,
    startMultiplayerCreate,
    joinMultiplayer,
    findOpponent,
    acceptGame,
    cancelMatchmaking,
    leaveGame,
    roomCode: storeRoomCode,
    waitingForOpponent,
    playerName: storePlayerName,
    playerJoined,
    isHost,
    isPrivate: storeIsPrivate,
    roomPassword: storeRoomPassword,
    joinError,
  } = useGameStore();

  const aiDifficulties = [
    { value: 'easy', label: '初級' },
    { value: 'medium', label: '中級' },
    { value: 'hard', label: '上級' },
    { value: 'expert', label: '最強' },
  ];

  // 選択された難易度の目安（最強は思考時間が長いので先に伝える）
  const difficultyHints = {
    hard: '1手あたり最大1秒で考えます。',
    expert: '終盤は最後まで読む完全読み。1手あたり最大約2.5秒考えます。',
  };

  // プレイヤー名の初期同期（初回の一度だけ）。
  // 毎回同期すると、ルーム作成後にストアへ保存された名前を入力欄から削除できなくなる。
  const nameSyncedRef = useRef(false);
  useEffect(() => {
    if (!nameSyncedRef.current && storePlayerName) {
      nameSyncedRef.current = true;
      setPlayerName(storePlayerName);
    }
  }, [storePlayerName]);

  // 待機画面にいるのにストア側が待機状態でない場合（参加失敗・ルーム閉鎖・キャンセル等）はメニューへ戻る
  useEffect(() => {
    if (view === 'waiting' && !waitingForOpponent) {
      // 参加に失敗した場合は、入力し直せるよう参加フォームへ戻す
      setView(joinError ? 'multiplayer-join' : 'main');
    }
  }, [view, waitingForOpponent, joinError]);

  const clearJoinError = () => {
    if (joinError) useGameStore.setState({ joinError: null });
  };

  const handleCreateRoom = () => {
    if (!playerName.trim()) return;
    if (isPrivate && !roomPasswordInput.trim()) return;
    setView('waiting');
    startMultiplayerCreate(playerName.trim(), { isPrivate, password: roomPasswordInput.trim() });
  };

  const handleJoinRoom = () => {
    if (!playerName.trim() || roomCodeInput.length !== 6) return;
    setView('waiting');
    joinMultiplayer(roomCodeInput.toUpperCase(), playerName.trim(), joinPasswordInput.trim());
  };

  const handleMatchmaking = () => {
    if (!playerName.trim()) return;
    setView('waiting');
    findOpponent(playerName.trim());
  };

  const handleBack = () => {
    // 待機中・ルーム作成中のキャンセルはストア経由でサーバーにも通知する
    if (waitingForOpponent) {
      cancelMatchmaking();
    }
    setView('main');
  };

  const handleHome = () => {
    leaveGame();
    setView('main');
  };

  const handleCopyCode = () => {
    navigator.clipboard.writeText(storeRoomCode).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    }).catch(() => {});
  };

  const handleCopyPassword = () => {
    if (!storeRoomPassword) return;
    navigator.clipboard.writeText(storeRoomPassword).then(() => {
      setCopiedPassword(true);
      setTimeout(() => setCopiedPassword(false), 1500);
    }).catch(() => {});
  };

  const isWaitingView = view === 'waiting' && waitingForOpponent;

  return (
    <div className="menu">
      <h1 className="menu-title">Othello</h1>

      {/* メインメニュー */}
      {view === 'main' && (
        <div className="menu-main">
          <button className="menu-btn" onClick={() => setView('ai')}>
            AI対戦
          </button>
          <button className="menu-btn" onClick={() => setView('multiplayer-options')}>
            マルチプレイ
          </button>
        </div>
      )}

      {/* AI対戦設定 */}
      {view === 'ai' && (
        <div className="menu-section">
          <h2>AI対戦</h2>

          <div className="form-group">
            <label>難易度</label>
            <div className="difficulty-select">
              {aiDifficulties.map((d) => (
                <button
                  key={d.value}
                  className={`diff-btn ${difficulty === d.value ? 'selected' : ''}`}
                  onClick={() => setDifficulty(d.value)}
                >
                  {d.label}
                </button>
              ))}
            </div>
            <div className="form-slot difficulty-slot">
              <span className="hint-sizer">{difficultyHints.expert}</span>
              {difficultyHints[difficulty] && (
                <p className="hint-text">{difficultyHints[difficulty]}</p>
              )}
            </div>
          </div>

          <div className="form-group">
            <label>石の色</label>
            <div className="color-select">
              <button
                className={`color-btn ${myColor === 'BLACK' ? 'selected' : ''}`}
                onClick={() => setMyColor('BLACK')}
              >
                ⚫ 先手（黒）
              </button>
              <button
                className={`color-btn ${myColor === 'WHITE' ? 'selected' : ''}`}
                onClick={() => setMyColor('WHITE')}
              >
                ⚪ 後手（白）
              </button>
            </div>
          </div>

          <div className="menu-actions">
            <button
              className="btn btn-primary"
              onClick={() => startAIGame(difficulty, myColor === 'BLACK' ? 1 : 2)}
            >
              ゲーム開始
            </button>
            <button className="btn btn-secondary" onClick={() => setView('main')}>
              戻る
            </button>
          </div>
        </div>
      )}

      {/* マルチプレイオプション */}
      {view === 'multiplayer-options' && (
        <div className="menu-section">
          <h2>マルチプレイ</h2>

          <div className="form-group">
            <label>プレイヤー名</label>
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="名前を入力（16文字まで）"
              maxLength={16}
            />
          </div>

          <div className="form-group">
            <label className="checkbox-row">
              <input
                type="checkbox"
                checked={isPrivate}
                onChange={(e) => {
                  setIsPrivate(e.target.checked);
                  if (!e.target.checked) setRoomPasswordInput('');
                }}
              />
              <span>プライベートルームにする</span>
            </label>

            {/* プライベートルーム設定：高さを変えないようアニメーションで開閉する */}
            <div className={`private-reveal${isPrivate ? ' open' : ''}`}>
              <div className="private-reveal-inner">
                <input
                  type="text"
                  value={roomPasswordInput}
                  onChange={(e) => setRoomPasswordInput(e.target.value.slice(0, 24))}
                  placeholder="パスワード（1〜24文字）"
                  maxLength={24}
                  className="password-input"
                  tabIndex={isPrivate ? 0 : -1}
                />
                <p className="field-hint">
                  ルームコードに加えて、このパスワードを知る人だけが参加できます。
                </p>
              </div>
            </div>
          </div>

          <div className="menu-actions vertical">
            <button
              className="btn btn-primary"
              onClick={handleCreateRoom}
              disabled={playerName.trim().length === 0 || (isPrivate && roomPasswordInput.trim().length === 0)}
            >
              {isPrivate ? 'プライベートルームを作成する' : 'ルームを作成する'}
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => {
                clearJoinError();
                setView('multiplayer-join');
              }}
            >
              ルームに参加する
            </button>
            <button className="btn btn-matchmaking" onClick={handleMatchmaking}>
              ランダムマッチ
            </button>
          </div>

          <button className="btn-home" onClick={handleHome}>
            ホームに戻る
          </button>
        </div>
      )}

      {/* ルーム参加 */}
      {view === 'multiplayer-join' && (
        <div className="menu-section">
          <h2>ルームに参加</h2>

          <div className="form-group">
            <label>プレイヤー名</label>
            <input
              type="text"
              value={playerName}
              onChange={(e) => setPlayerName(e.target.value)}
              placeholder="名前を入力"
              maxLength={16}
            />
          </div>

          <div className="form-group">
            <label>ルームコード（6桁）</label>
            <input
              type="text"
              value={roomCodeInput}
              onChange={(e) => setRoomCodeInput(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6))}
              placeholder="ABC123"
              maxLength={6}
              className="code-input"
            />
          </div>

          <div className="form-group">
            <label>ルームパスワード</label>
            <input
              type="text"
              value={joinPasswordInput}
              onChange={(e) => setJoinPasswordInput(e.target.value.slice(0, 24))}
              placeholder="プライベートルームの場合のみ入力"
              maxLength={24}
              className="password-input"
            />
            <p className="field-hint">プライベートルームは、コードとパスワードの両方が必要です。</p>
          </div>

          {/* 失敗メッセージは高さを変えないスロット内に表示するので、フォーム全体が動かない */}
          <div className="form-slot form-slot-error" aria-live="assertive">
            {joinError && <p className="form-error">{joinError.message}</p>}
          </div>

          <div className="menu-actions">
            <button
              className="btn btn-primary"
              onClick={handleJoinRoom}
              disabled={playerName.trim().length === 0 || roomCodeInput.length !== 6}
            >
              参加する
            </button>
            <button
              className="btn btn-secondary"
              onClick={() => {
                clearJoinError();
                setView('multiplayer-options');
              }}
            >
              戻る
            </button>
          </div>
        </div>
      )}

      {/* 待機画面（ルーム作成待ち / 参加待ち / マッチング） */}
      {isWaitingView && (
        <div className="menu-section waiting-view">
          {isHost && storeRoomCode && !playerJoined && (
            <>
              <h2>相手を迎えています</h2>
              <div className="room-code-display">
                <p>ルームコード</p>
                <div className="code-box">
                  <span className="code-text">{storeRoomCode}</span>
                  <button className="copy-btn" onClick={handleCopyCode}>
                    {copied ? 'コピーしました' : 'コピー'}
                  </button>
                </div>
                {storeIsPrivate && (
                  <>
                    <p className="room-password-label">
                      <span className="private-badge">🔒 プライベートルーム</span>
                      パスワード
                    </p>
                    <div className="code-box">
                      <span className="code-text password-text">{storeRoomPassword}</span>
                      <button className="copy-btn" onClick={handleCopyPassword}>
                        {copiedPassword ? 'コピーしました' : 'コピー'}
                      </button>
                    </div>
                  </>
                )}
                <p className="hint">このコード{storeIsPrivate ? 'とパスワード' : ''}を相手に伝えてください</p>
              </div>
            </>
          )}

          {isHost && playerJoined && (
            <>
              <h2>準備完了！</h2>
              <div className="room-code-display">
                <p>ルームコード</p>
                <div className="code-box">
                  <span className="code-text">{storeRoomCode}</span>
                </div>
                {storeIsPrivate && (
                  <p className="room-password-label">
                    <span className="private-badge">🔒 プライベートルーム</span>
                  </p>
                )}
              </div>
              <button
                className="btn btn-primary start-game-btn"
                onClick={() => acceptGame(storeRoomCode)}
              >
                ゲーム開始する
              </button>
            </>
          )}

          {!isHost && (
            <>
              <h2>相手を待っています...</h2>
              <p className="info-text">
                {storeRoomCode
                  ? `ルーム「${storeRoomCode}」に接続しました。相手の準備が整えばゲームが始まります`
                  : 'マッチ相手を探しています...'}
              </p>
            </>
          )}

          {isHost && !storeRoomCode && (
            <>
              <h2>ルームを作成中...</h2>
              <p className="info-text">少しお待ちください</p>
            </>
          )}

          <div className="spinner" />

          <button className="btn btn-secondary" onClick={handleBack}>
            キャンセル
          </button>
        </div>
      )}
    </div>
  );
}
