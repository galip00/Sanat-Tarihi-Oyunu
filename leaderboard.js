/**
 * leaderboard.js
 * Leaderboard manager using localStorage.
 * Scores are stored per-date so each day starts fresh.
 */

const Leaderboard = (() => {
  const STORAGE_KEY = 'dac_leaderboard';
  const MAX_ENTRIES = 20;

  /** Returns all leaderboard data (object keyed by date) */
  function _load() {
    try {
      return JSON.parse(localStorage.getItem(STORAGE_KEY)) || {};
    } catch {
      return {};
    }
  }

  function _save(data) {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  /**
   * Add an entry for a specific date.
   * @param {string} date    — ISO date string "YYYY-MM-DD"
   * @param {string} nickname
   * @param {number} score   — 0..3
   * @returns {{ rank: number, entry: object }}
   */
  function addEntry(date, nickname, score) {
    const data = _load();
    if (!data[date]) data[date] = [];

    const entry = {
      nickname: nickname.trim().slice(0, 20) || 'Anonymous',
      score,
      timestamp: Date.now(),
    };

    data[date].push(entry);

    // Sort: highest score first, then earliest timestamp
    data[date].sort((a, b) =>
      b.score !== a.score ? b.score - a.score : a.timestamp - b.timestamp
    );

    // Cap at MAX_ENTRIES
    if (data[date].length > MAX_ENTRIES) data[date].length = MAX_ENTRIES;

    _save(data);

    const rank = data[date].findIndex(e => e.timestamp === entry.timestamp) + 1;
    return { rank, entry };
  }

  /**
   * Get all entries for a given date, sorted.
   * @param {string} date
   * @returns {Array<{nickname, score, timestamp}>}
   */
  function getEntries(date) {
    const data = _load();
    return data[date] || [];
  }

  /** Format a timestamp into a readable time string */
  function formatTime(ts) {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  return { addEntry, getEntries, formatTime };
})();
