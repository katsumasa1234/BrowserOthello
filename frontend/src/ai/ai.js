import { applyMove, getValidMoves } from '../engine/othello.js';

const BLACK = 1;
const WHITE = 2;

// Position weights - corner and edge positions are valuable
const POSITION_WEIGHTS = [
  [100, -20, 10,  5,  5, 10, -20, 100],
  [-20, -50, -2, -2, -2, -2, -50, -20],
  [ 10,  -2,  5,  1,  1,  5,  -2,  10],
  [  5,  -2,  1,  1,  1,  1,  -2,   5],
  [  5,  -2,  1,  1,  1,  1,  -2,   5],
  [ 10,  -2,  5,  1,  1,  5,  -2,  10],
  [-20, -50, -2, -2, -2, -2, -50, -20],
  [100, -20, 10,  5,  5, 10, -20, 100]
];

/**
 * Evaluate the board from `player`'s perspective (higher is better)
 */
export function evaluateBoard(board, player) {
  const opponent = player === BLACK ? WHITE : BLACK;
  let score = 0;

  // Positional weights
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      if (board[r][c] === player) {
        score += POSITION_WEIGHTS[r][c];
      } else if (board[r][c] === opponent) {
        score -= POSITION_WEIGHTS[r][c];
      }
    }
  }

  // Mobility (number of valid moves)
  score += 5 * getValidMoves(board, player).length;
  score -= 5 * getValidMoves(board, opponent).length;

  return score;
}

/**
 * Minimax with alpha-beta pruning. (used by 'medium')
 * The maximizing side is whoever's turn it is in `game` and matches `player`.
 */
export function minimax(game, depth, alpha, beta, player) {
  if (depth === 0 || game.gameOver) {
    return evaluateBoard(game.board, player);
  }

  const moves = game.validMoves;

  // No moves for the side to move: pass the turn and continue searching
  if (moves.length === 0) {
    const next = game.currentPlayer === BLACK ? WHITE : BLACK;
    const passGame = {
      ...game,
      currentPlayer: next,
      validMoves: getValidMoves(game.board, next),
    };
    return minimax(passGame, depth - 1, alpha, beta, player);
  }

  const isMaximizing = game.currentPlayer === player;
  const sortedMoves = [...moves].sort((a, b) =>
    POSITION_WEIGHTS[b.row][b.col] - POSITION_WEIGHTS[a.row][a.col]
  );

  if (isMaximizing) {
    let maxEval = -Infinity;
    for (const move of sortedMoves) {
      const newGame = applyMove(game, move);
      const eval_ = minimax(newGame, depth - 1, alpha, beta, player);
      maxEval = Math.max(maxEval, eval_);
      alpha = Math.max(alpha, eval_);
      if (beta <= alpha) break;
    }
    return maxEval;
  }

  let minEval = Infinity;
  for (const move of sortedMoves) {
    const newGame = applyMove(game, move);
    const eval_ = minimax(newGame, depth - 1, alpha, beta, player);
    minEval = Math.min(minEval, eval_);
    beta = Math.min(beta, eval_);
    if (beta <= alpha) break;
  }
  return minEval;
}

// =====================================================================
// Fast bitboard engine (BigInt) used by 'hard' and 'expert'.
// Bit (r*8 + c) corresponds to row r, column c.
// =====================================================================
const N = 64n;
const ONE = 1n;
const ALL64 = 0xFFFFFFFFFFFFFFFFn;
const NOT_A = ALL64 & ~0x0101010101010101n; // no file a
const NOT_H = ALL64 & ~0x8080808080808080n; // no file h
const NOT_1 = ALL64 & ~0xFFn;              // no rank 1 (top row, bits 0-7)
const NOT_8 = ALL64 & ~(0xFFn << 56n);     // no rank 8 (bottom row, bits 56-63)

const shiftDir = (x, d) => {
  switch (d) {
    case 0: return (x & NOT_A) >> 1n;          // W
    case 1: return (x & NOT_H) << 1n;          // E
    case 2: return (x & NOT_1) >> 8n;          // N
    case 3: return (x & NOT_8) << 8n;          // S
    case 4: return ((x & NOT_A) & NOT_1) >> 9n;  // NW
    case 5: return ((x & NOT_H) & NOT_1) >> 7n;  // NE
    case 6: return ((x & NOT_A) & NOT_8) << 7n;  // SW
    case 7: return ((x & NOT_H) & NOT_8) << 9n;  // SE
    default: return 0n;
  }
};

/** All legal moves for `me` (BigInt bitboard). */
function bbLegalMoves(me, opp) {
  let moves = 0n;
  for (let d = 0; d < 8; d++) {
    let candidates = shiftDir(me, d) & opp;
    let flood = candidates;
    for (let i = 0; i < 5; i++) {
      candidates = shiftDir(candidates, d) & opp;
      flood |= candidates;
    }
    moves |= shiftDir(flood, d) & ~me & ~opp;
  }
  return moves & ALL64;
}

/** Stones flipped if `me` plays the square whose bit is `p`. 0n means the move is illegal. */
function bbFlips(me, opp, p) {
  if ((me | opp) & p) return 0n;
  let flips = 0n;
  for (let d = 0; d < 8; d++) {
    let cur = shiftDir(p, d) & opp;
    let line = 0n;
    while (cur) {
      const nxt = shiftDir(cur, d);
      if (nxt & me) { line |= cur; flips |= line; break; }
      if (!(nxt & opp)) break;
      line |= cur;
      cur = nxt;
    }
  }
  return flips;
}

const popcount = (x) => {
  let c = 0;
  while (x) { x &= x - 1n; c++; }
  return c;
};

const bitIndices = (mask) => {
  const out = [];
  while (mask) {
    const lsb = mask & -mask;
    out.push(Number(lsb.toString(2).length) - 1);
    mask ^= lsb;
  }
  return out;
};

// Stronger positional table for the bitboard evaluator (flat, bit r*8+c)
const FLAT_WEIGHTS = new Int16Array(POSITION_WEIGHTS.flat());

// One bit per square, and the squares pre-sorted by positional value so move
// ordering never allocates or sorts inside the search.
const BIT = Array.from({ length: 64 }, (_, i) => ONE << BigInt(i));
const SQUARE_ORDER = Array.from({ length: 64 }, (_, i) => i).sort((a, b) => FLAT_WEIGHTS[b] - FLAT_WEIGHTS[a]);

const CORNER_BITS = BIT[0] | BIT[7] | BIT[56] | BIT[63];

/** Static evaluation for the side to move. */
function bbEvaluate(me, opp) {
  let pos = 0;
  for (const sq of SQUARE_ORDER) {
    const bit = BIT[sq];
    if (me & bit) pos += FLAT_WEIGHTS[sq];
    else if (opp & bit) pos -= FLAT_WEIGHTS[sq];
  }

  const myMob = popcount(bbLegalMoves(me, opp));
  const opMob = popcount(bbLegalMoves(opp, me));

  // Corners are worth much more than their share of the positional table.
  const corners = popcount(me & CORNER_BITS) - popcount(opp & CORNER_BITS);

  // Frontier discs (touching empty squares) are easy for the opponent to flip.
  const empties = ~(me | opp) & ALL64;
  let touch = 0n;
  for (let d = 0; d < 8; d++) touch |= shiftDir(empties, d);
  const frontier = popcount(me & touch) - popcount(opp & touch);

  return 2 * pos + 8 * (myMob - opMob) + 30 * corners - 4 * frontier;
}

// Math.log2 on BigInt is not allowed; helper to get the index of a single-bit BigInt
function bitFromLsb(b) {
  let idx = 0;
  while (b > 1n) { b >>= 1n; idx++; }
  return idx;
}

// Search state (reset per search call)
let tt = new Map();
let egtt = new Map();
let deadline = 0;
let aborted = false;
let nodeCount = 0;

const TT_LIMIT = 60000;
// The endgame table wants to hold the whole subtree, so it gets a bigger cap.
const EGTT_LIMIT = 150000;

/** Game-over score: the side with more discs wins (disc difference for the mover). */
function terminalScore(me, opp) {
  return popcount(me) - popcount(opp);
}

function negamaxImpl(me, opp, depth, alpha, beta) {
  if (aborted) return 0;
  if ((++nodeCount & 4095) === 0 && Date.now() > deadline) { aborted = true; return 0; }

  if (depth <= 0) return bbEvaluate(me, opp);

  const key = (me << 64n) | opp; // unique key for the two bitboards
  const ttHit = tt.get(key);
  let first = -1;
  if (ttHit !== undefined) {
    if (ttHit.depth >= depth) {
      if (ttHit.flag === 0) return ttHit.value;
      if (ttHit.flag === 1 && ttHit.value >= beta) return ttHit.value;
      if (ttHit.flag === 2 && ttHit.value <= alpha) return ttHit.value;
    }
    first = ttHit.move; // the move that was best here before: search it first (better cutoffs)
  }

  let moves = bbLegalMoves(me, opp);
  if (moves === 0n) {
    if (bbLegalMoves(opp, me) === 0n) return terminalScore(me, opp);
    return -negamaxImpl(opp, me, depth - 1, -beta, -alpha); // pass
  }

  // Remaining squares are visited in positional order, so no per-node sorting
  let best = -Infinity;
  let bestSq = -1;
  const origAlpha = alpha;

  if (first >= 0 && moves & BIT[first]) {
    const bit = BIT[first];
    const f = bbFlips(me, opp, bit);
    best = -negamaxImpl(opp & ~f, (me | bit) | f, depth - 1, -beta, -alpha);
    bestSq = first;
    if (best > alpha) alpha = best;
  }

  for (const sq of SQUARE_ORDER) {
    if (sq === first) continue;
    const bit = BIT[sq];
    if (!(moves & bit)) continue;
    const f = bbFlips(me, opp, bit);
    const me2 = (me | bit) | f;
    const opp2 = opp & ~f;
    const val = -negamaxImpl(opp2, me2, depth - 1, -beta, -alpha);
    if (val > best) { best = val; bestSq = sq; }
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  // Deeper entries win, and every stored entry remembers its best move so the
  // next visit can order it first.
  if (!aborted && bestSq >= 0 && (ttHit === undefined ? tt.size < TT_LIMIT : ttHit.depth <= depth)) {
    const flag = best <= origAlpha ? 2 : best >= beta ? 1 : 0;
    tt.set(key, { depth, value: best, flag, move: bestSq });
  }
  return best;
}

/** Exact endgame solver: returns the final disc difference for the side to move under perfect play. */
function solveEndgame(me, opp, alpha, beta) {
  if (aborted) return 0;
  if ((++nodeCount & 4095) === 0 && Date.now() > deadline) { aborted = true; return 0; }

  const origAlpha = alpha;
  const key = (me << 64n) | opp;
  const hit = egtt.get(key);
  let first = -1;
  if (hit !== undefined) {
    if (hit.flag === 0) return hit.value;
    if (hit.flag === 1 && hit.value >= beta) return hit.value;
    if (hit.flag === 2 && hit.value <= alpha) return hit.value;
    first = hit.move; // search the previously best move here first: far more cutoffs
  }

  const moves = bbLegalMoves(me, opp);
  if (moves === 0n) {
    let value;
    if (bbLegalMoves(opp, me) === 0n) value = popcount(me) - popcount(opp);
    else value = -solveEndgame(opp, me, -beta, -alpha);
    if (!aborted && egtt.size < EGTT_LIMIT) {
      egtt.set(key, { value, flag: value <= origAlpha ? 2 : value >= beta ? 1 : 0 });
    }
    return value;
  }

  let best = -Infinity;
  let bestSq = -1;

  if (first >= 0 && moves & BIT[first]) {
    const bit = BIT[first];
    const f = bbFlips(me, opp, bit);
    best = -solveEndgame(opp & ~f, (me | bit) | f, -beta, -alpha);
    bestSq = first;
    if (best > alpha) alpha = best;
  }

  for (const sq of SQUARE_ORDER) {
    if (sq === first) continue;
    const bit = BIT[sq];
    if (!(moves & bit)) continue;
    const f = bbFlips(me, opp, bit);
    const val = -solveEndgame(opp & ~f, (me | bit) | f, -beta, -alpha);
    if (val > best) { best = val; bestSq = sq; }
    if (val > alpha) alpha = val;
    if (alpha >= beta) break;
  }

  if (!aborted && egtt.size < EGTT_LIMIT) {
    egtt.set(key, { value: best, flag: best <= origAlpha ? 2 : best >= beta ? 1 : 0, move: bestSq });
  }
  return best;
}

const ENDGAME_PLY = 10; // default: solve exactly when the board has <= this many empty squares

/**
 * Bitboard search for 'hard'/'expert'.
 * Returns the best move as { row, col }.
 */
function bbGetBestMove(board, player, { maxDepth, budgetMs, endgamePly = ENDGAME_PLY }) {
  let me = 0n, opp = 0n;
  for (let r = 0; r < 8; r++) {
    for (let c = 0; c < 8; c++) {
      const v = board[r][c];
      if (v === 0) continue;
      const bit = ONE << BigInt(r * 8 + c);
      if (v === player) me |= bit; else opp |= bit;
    }
  }

  const rootMoves = bbLegalMoves(me, opp);
  if (rootMoves === 0n) return null;
  const empties = 64 - popcount(me) - popcount(opp);
  const order = bitIndices(rootMoves).sort((a, b) => FLAT_WEIGHTS[b] - FLAT_WEIGHTS[a]);

  // Exact endgame: read to the very end and pick the move that maximises the final disc difference
  if (empties <= endgamePly) {
    egtt = new Map();
    deadline = Date.now() + budgetMs;
    aborted = false;
    nodeCount = 0;

    let bestMove = order[0];
    let bestVal = -Infinity;
    let alpha = -Infinity;
    for (const sq of order) {
      const bit = BIT[sq];
      const f = bbFlips(me, opp, bit);
      // The child position is the opponent's turn, so negate: solveEndgame scores for the side to move
      const val = -solveEndgame(opp & ~f, (me | bit) | f, -Infinity, -alpha);
      if (aborted) break; // out of time: keep the best move found so far
      if (val > bestVal) { bestVal = val; bestMove = sq; }
      if (val > alpha) alpha = val;
    }
    egtt = new Map();
    return { row: Math.floor(bestMove / 8), col: bestMove % 8 };
  }

  // Iterative deepening with a time budget
  tt = new Map();
  deadline = Date.now() + budgetMs;
  aborted = false;
  nodeCount = 0;

  let bestMove = order[0];
  for (let depth = 2; depth <= maxDepth && !aborted; depth++) {
    let iterBest = null;
    let iterBestVal = -Infinity;
    let alpha = -Infinity;
    for (const sq of order) {
      if (aborted || Date.now() > deadline) { aborted = true; break; }
      const bit = BIT[sq];
      const f = bbFlips(me, opp, bit);
      const val = -negamaxImpl(opp & ~f, (me | bit) | f, depth - 1, -Infinity, -alpha);
      if (val > iterBestVal) { iterBestVal = val; iterBest = sq; }
      if (val > alpha) alpha = val;
    }
    if (!aborted && iterBest !== null) {
      bestMove = iterBest;
      order.sort((a, b) => (a === bestMove ? -1 : b === bestMove ? 1 : FLAT_WEIGHTS[b] - FLAT_WEIGHTS[a]));
    }
  }
  tt = new Map();
  return { row: Math.floor(bestMove / 8), col: bestMove % 8 };
}

// Difficulty settings for the bitboard engine
// endgamePly: solve the endgame exactly when the board has <= this many empty squares
export const BB_CONFIGS = {
  hard: { maxDepth: 8, budgetMs: 900 },
  // 最強: deeper search, a larger time budget and an exact finish. Measured per
  // move: 1.8s on average (up to the 2.5s budget) in the mid game, ~0.5s from 15
  // empty squares on (exact solve), under 0.1s in the last 13.
  expert: { maxDepth: 14, budgetMs: 2500, endgamePly: 15 },
};

/**
 * Get AI move based on difficulty level
 * @param {object} game - current game state
 * @param {number} player - AI player (1=BLACK or 2=WHITE)
 * @param {string} difficulty - 'easy', 'medium', 'hard', 'expert'
 * @returns {object|null} { row, col } of chosen move
 */
export function getAIMove(game, player, difficulty = 'medium') {
  const moves = game.validMoves;

  if (moves.length === 0) return null;

  // Easy: random valid move
  if (difficulty === 'easy') {
    return moves[Math.floor(Math.random() * moves.length)];
  }

  // Hard / Expert: fast bitboard search
  if (BB_CONFIGS[difficulty]) {
    const move = bbGetBestMove(game.board, player, BB_CONFIGS[difficulty]);
    if (move && moves.some(m => m.row === move.row && m.col === move.col)) {
      return move;
    }
    return moves[0];
  }

  // Medium: shallow minimax with a bit of randomness for variety
  const depth = 3;
  let bestMove = null;
  let bestScore = -Infinity;

  const sortedMoves = [...moves].sort((a, b) => {
    const scoreA = POSITION_WEIGHTS[a.row][a.col];
    const scoreB = POSITION_WEIGHTS[b.row][b.col];
    return scoreB - scoreA + (Math.random() * 20 - 10);
  });

  for (const move of sortedMoves) {
    const newGame = applyMove(game, move);
    const score = minimax(newGame, depth - 1, -Infinity, Infinity, player);

    if (score > bestScore) {
      bestScore = score;
      bestMove = move;
    }
  }

  return bestMove || moves[0];
}
