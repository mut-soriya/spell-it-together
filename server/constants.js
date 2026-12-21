'use strict';

const TEAMS = [
  { id: 0, name: 'Team Blue', shortName: 'Blue', color: '#60A5FA', shadow: '#2563EB' },
  { id: 1, name: 'Team Orange', shortName: 'Orange', color: '#FB923C', shadow: '#C2410C' },
  { id: 2, name: 'Team Green', shortName: 'Green', color: '#4ADE80', shadow: '#15803D' },
  { id: 3, name: 'Team Pink', shortName: 'Pink', color: '#F472B6', shadow: '#BE185D' },
];

const CHARACTERS = [
  'slime',
  'cat',
  'robot',
  'ghost',
  'alien',
  'dino',
  'bunny',
  'monster',
];

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');

// 10 default words, short to long, strictly no repeated letters
const DEFAULT_WORDS = [
  'CAT',
  'LOVE',
  'STAR',
  'CLOUD',
  'OCEAN',
  'BRIGHT',
  'PLANET',
  'GARDEN',
  'MONKEY',
  'DOLPHIN',
];

// Backup tie-breaker pool, strictly no repeated letters
const TIEBREAKER_WORDS = [
  'THUNDER',
  'COMPLEX',
  'JOURNEY',
  'VICTORY',
  'CRYSTAL',
  'WINTER',
  'FALCON',
  'SPARK',
  'BRIDGE',
  'WONDER',
];

const LIMITS = {
  MIN_TEAMS: 2,
  MAX_TEAMS: 4,
  MIN_PLAYERS_PER_TEAM: 1,
  MAX_PLAYERS_PER_TEAM: 10,
  MIN_NICKNAME_LEN: 2,
  MAX_NICKNAME_LEN: 12,
  MIN_ROUND_TIMER_SEC: 10,
  MAX_ROUND_TIMER_SEC: 120,
  DEFAULT_ROUND_TIMER_SEC: 30,
  MIN_WORDS: 1,
  MAX_WORDS: 30,
  MIN_WORD_LEN: 2,
  MAX_WORD_LEN: 12,
  PIN_LENGTH: 6,
};

const TIMINGS = {
  WRONG_LOCK_MS: 2000,
  RECONNECT_GRACE_MS: 30000,
  ROUND_RESULT_MS: 5000,
  ROOM_IDLE_TTL_MS: 2 * 60 * 60 * 1000, // 2 hours
  CLEANUP_INTERVAL_MS: 60 * 1000,       // sweep every 1 min
  PICK_MIN_INTERVAL_MS: 120,            // per-player rate limit
  PICK_MAX_PER_SECOND: 8,
};

module.exports = {
  TEAMS,
  CHARACTERS,
  ALPHABET,
  DEFAULT_WORDS,
  TIEBREAKER_WORDS,
  LIMITS,
  TIMINGS,
};
