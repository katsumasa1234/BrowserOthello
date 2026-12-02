// Runs the AI search off the main thread. The strongest levels use a
// time-budgeted search (up to a couple of seconds per move), so keeping it
// out of the UI thread prevents the board and animations from freezing.
import { getAIMove } from './ai.js';

self.onmessage = (event) => {
  const { searchId, game, player, difficulty } = event.data;
  const move = getAIMove(game, player, difficulty);
  self.postMessage({ searchId, move });
};
