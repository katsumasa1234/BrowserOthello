import { useEffect, useMemo, useRef, useState } from 'react';
import useGameStore from '../store/game.js';
import './GameBoard.css';

const BOARD_SIZE = 8;
const BLACK = 1;
const WHITE = 2;

export default function GameBoard() {
  const {
    game, myColor, mode, playerName, opponentName, leaveGame,
    multiplayerLeft, multiplayerLeftMessage, mpMovePending, aiThinking,
  } = useGameStore();

  // Diff the board each time the game state changes, for placement animations.
  // StrictMode renders twice in dev, so the diff is cached per game object -
  // otherwise the second render sees no change and dev never animates (prod did).
  const prevRef = useRef({ game: null, cells: new Set(), board: null });
  const changedCells = useMemo(() => {
    const prev = prevRef.current;
    if (prev.game === game) return prev.cells;
    const cells = new Set();
    if (prev.board && game) {
      for (let r = 0; r < BOARD_SIZE; r++) {
        for (let c = 0; c < BOARD_SIZE; c++) {
          if (prev.board[r][c] !== game.board[r][c]) {
            cells.add(`${r}-${c}`);
          }
        }
      }
    }
    prevRef.current = { game, cells, board: game ? game.board : null };
    return cells;
  }, [game]);

  // パスの表示。置けるマスが無い側は手番が飛ぶ（暗黙のパス）ので、
  // passCounts が増えた瞬間だけフラッシュと通知を出す。新しいゲームではカウントを戻す。
  const passSeenRef = useRef(0);
  const [passFlash, setPassFlash] = useState(null);

  useEffect(() => {
    if (!game) {
      passSeenRef.current = 0;
      return;
    }
    if (!game.moveHistory || game.moveHistory.length === 0) passSeenRef.current = 0;

    const counts = game.passCounts || { [BLACK]: 0, [WHITE]: 0 };
    const total = counts[BLACK] + counts[WHITE];

    if (total > passSeenRef.current && game.passedBy) {
      const mine = game.passedBy === myColor;
      const who = mine ? 'あなた' : (mode === 'ai' ? 'AI' : '相手');
      useGameStore.getState().setNotification({
        kind: 'pass',
        message: `${who}がパスしました`,
        duration: 4000,
      });
      setPassFlash({ mine, key: total });
    }
    passSeenRef.current = total;
  }, [game, myColor, mode]);

  useEffect(() => {
    if (!passFlash) return;
    const timer = setTimeout(() => setPassFlash(null), 1700);
    return () => clearTimeout(timer);
  }, [passFlash]);

  if (!game) return null;

  const isMyTurn = game.currentPlayer === myColor && !game.gameOver;
  const isAI = mode === 'ai' && game.currentPlayer !== myColor;
  const waitingForServer = mode === 'multiplayer' && mpMovePending;

  // プレイヤー名の決定
  const myName = playerName || 'You';
  const oppName = opponentName || (mode === 'multiplayer' ? 'Opponent' : 'AI');

  const blackName = myColor === BLACK ? myName : oppName;
  const whiteName = myColor === WHITE ? myName : oppName;

  const handleCellClick = (row, col) => {
    if (!isMyTurn || isAI || waitingForServer) return;
    const canPlace = game.validMoves.some(m => m.row === row && m.col === col);
    if (canPlace) {
      useGameStore.getState().placeStone(row, col);
    }
  };

  const renderCell = (row, col) => {
    const value = game.board[row][col];
    const isValidMove = isMyTurn && !waitingForServer &&
      game.validMoves.some(m => m.row === row && m.col === col);
    const isLastMove = game.lastMove?.row === row && game.lastMove?.col === col;

    // The cell always keeps its green background; the stone is rendered as a child element
    let cellClass = 'cell';
    if (isValidMove) cellClass += ' valid-move';
    if (isLastMove) cellClass += ' last-move';

    const hasStone = value === BLACK || value === WHITE;
    // 回転・拡大は「石」だけに掛ける。セルに掛けると盤の緑のマス目まで回転して見える
    const isNew = hasStone && changedCells.has(`${row}-${col}`);

    return (
      <div
        key={`${row}-${col}`}
        className={cellClass}
        onClick={() => handleCellClick(row, col)}
        aria-label={`${row + 1}行目 ${col + 1}列目, ${value === BLACK ? '黒' : value === WHITE ? '白' : '空'}`}
      >
        {hasStone && (
          <div
            key={`${value}-${isNew}`}
            className={`stone ${value === BLACK ? 'black-stone' : 'white-stone'}${isNew ? ' just-placed' : ''}`}
          />
        )}
      </div>
    );
  };

  const blackCount = game.score[BLACK];
  const whiteCount = game.score[WHITE];
  const passCounts = game.passCounts || { [BLACK]: 0, [WHITE]: 0 };

  // ゲーム結果のテキスト
  let resultClass = 'draw-text';
  let resultText = '引き分けです！';
  if (game.gameOver) {
    if (game.winner === myColor) {
      resultClass = 'win-text';
      resultText = '勝ちました！';
    } else if (game.winner !== null && game.winner !== undefined) {
      resultClass = 'lose-text';
      resultText = '負けました...';
    }
  }

  const showDisconnectBanner = multiplayerLeft && !game.gameOver;

  return (
    <div className="game-board">
      {/* Header */}
      <div className="board-header">
        {/* 切断・離脱バナー（マルチプレイ）: 固定レイヤーなので盤を押し下げない */}
        {showDisconnectBanner && (
          <div className="disconnect-banner">
            <span>{multiplayerLeftMessage || '相手が接続を切断しました'}</span>
            <button className="btn btn-leave" onClick={leaveGame}>メニューに戻る</button>
          </div>
        )}

        {/* Mode info */}
        <div className="mode-info">
          {mode === 'ai' && (
            <span className="mode-badge ai-mode">AI対戦</span>
          )}
          {mode === 'multiplayer' && (
            <span className="mode-badge mp-mode">マルチプレイ</span>
          )}
        </div>

        {/* Score */}
        <div className="score-display">
          <div className={`player-score ${!game.gameOver && game.currentPlayer === BLACK ? 'active' : ''}`}>
            <span className="stone-icon black" aria-hidden="true" />
            <span className="count">{blackCount}</span>
            <span className="player-name">{blackName}</span>
            {passCounts[BLACK] > 0 && (
              <span className="pass-badge" title="パスした回数">パス {passCounts[BLACK]}</span>
            )}
          </div>
          <span className="vs">VS</span>
          <div className={`player-score ${!game.gameOver && game.currentPlayer === WHITE ? 'active' : ''}`}>
            <span className="stone-icon white" aria-hidden="true" />
            <span className="count">{whiteCount}</span>
            <span className="player-name">{whiteName}</span>
            {passCounts[WHITE] > 0 && (
              <span className="pass-badge" title="パスした回数">パス {passCounts[WHITE]}</span>
            )}
          </div>
        </div>

        {/* Turn indicator */}
        <div className={`turn-indicator${isAI && aiThinking ? ' thinking' : ''}`}>
          {game.gameOver ? (
            <span className="game-over">ゲーム終了！</span>
          ) : showDisconnectBanner ? (
            '対戦相手がいなくなりました'
          ) : waitingForServer ? (
            '手を送信中...'
          ) : isMyTurn ? (
            <>
              <span className={`turn-dot ${myColor === BLACK ? 'black' : 'white'}`} aria-hidden="true" />
              あなたのターンです
            </>
          ) : (
            <>
              <span className={`turn-dot ${game.currentPlayer === BLACK ? 'black' : 'white'}`} aria-hidden="true" />
              {isAI ? 'AIが考えています...' : '相手のターンです'}
            </>
          )}
        </div>
      </div>

      {/* Board */}
      <div className="board-container">
        <div className="board">
          {Array.from({ length: BOARD_SIZE * BOARD_SIZE }, (_, i) =>
            renderCell(Math.floor(i / BOARD_SIZE), i % BOARD_SIZE)
          )}
        </div>

        {/* パスのフラッシュ：盤に重ねて表示するので、周囲のレイアウトは動かない */}
        {passFlash && (
          <div className={`pass-flash${passFlash.mine ? ' mine' : ''}`} key={passFlash.key} aria-hidden="true">
            <span className="pass-flash-title">パス</span>
            <span className="pass-flash-sub">
              {passFlash.mine ? 'あなたに置けるマスがありません' : '相手に置けるマスがありません'}
            </span>
          </div>
        )}
      </div>

      {/* ゲーム終了オーバーレイ */}
      {game.gameOver && (
        <div className="game-over-overlay">
          <div className="game-over-card">
            <h2>ゲーム終了</h2>
            <p className={`game-result ${resultClass}`}>{resultText}</p>
            <div className="final-score">
              <div className={`final-player ${game.winner === BLACK ? 'winner' : ''}`}>
                <span className="stone-icon black large" aria-hidden="true" />
                <span className="final-name">{blackName}</span>
                <span className="final-count">{blackCount}</span>
              </div>
              <div className={`final-player ${game.winner === WHITE ? 'winner' : ''}`}>
                <span className="stone-icon white large" aria-hidden="true" />
                <span className="final-name">{whiteName}</span>
                <span className="final-count">{whiteCount}</span>
              </div>
            </div>

            {(passCounts[BLACK] > 0 || passCounts[WHITE] > 0) && (
              <p className="final-pass">
                パス：黒 {passCounts[BLACK]} 回 / 白 {passCounts[WHITE]} 回
              </p>
            )}

            <div className="game-over-actions">
              <button className="btn btn-primary" onClick={leaveGame}>
                メニューに戻る
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer: 切断バナー（固定表示）に「メニューに戻る」があるので、重複するボタンは伏せる。
          消すのではなく伏せるだけにして、盤の位置が動かないようにする。 */}
      <div className={`board-footer${showDisconnectBanner ? ' banner-open' : ''}`}>
        <button className="btn btn-secondary" onClick={leaveGame}>
          終了する
        </button>
      </div>
    </div>
  );
}
