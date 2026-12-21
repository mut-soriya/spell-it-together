'use strict';

const crypto = require('crypto');
const { ALPHABET, CHARACTERS, LIMITS } = require('./constants');

function generatePin(existingPins) {
  for (let i = 0; i < 1000; i++) {
    const pin = String(crypto.randomInt(100000, 1000000));
    if (!existingPins || !existingPins.has(pin)) {
      return pin;
    }
  }
  throw new Error('Unable to generate unique room PIN');
}

function generateToken() {
  return crypto.randomBytes(16).toString('hex');
}

function normalizePin(raw) {
  if (typeof raw !== 'string' && typeof raw !== 'number') return '';
  return String(raw).replace(/\s+/g, '');
}

function isValidPin(pin) {
  return /^\d{6}$/.test(pin);
}

function normalizeNickname(raw) {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\s+/g, ' ');
}

function validateNickname(raw) {
  const nickname = normalizeNickname(raw);
  if (nickname.length < LIMITS.MIN_NICKNAME_LEN || nickname.length > LIMITS.MAX_NICKNAME_LEN) {
    return {
      ok: false,
      error: `Nickname must be ${LIMITS.MIN_NICKNAME_LEN} to ${LIMITS.MAX_NICKNAME_LEN} characters.`,
    };
  }
  // Allow readable characters; reject control characters
  if (/[\u0000-\u001F\u007F]/.test(nickname)) {
    return { ok: false, error: 'Nickname contains invalid characters.' };
  }
  return { ok: true, nickname };
}

function hasRepeatedLetters(word) {
  const seen = new Set();
  for (const ch of word) {
    if (seen.has(ch)) return true;
    seen.add(ch);
  }
  return false;
}

function validateWord(raw) {
  if (typeof raw !== 'string') {
    return { ok: false, error: 'Each word must be text.' };
  }
  const word = raw.trim().toUpperCase();
  if (!/^[A-Z]+$/.test(word)) {
    return { ok: false, error: `Word "${raw.trim()}" must contain only letters A–Z.` };
  }
  if (word.length < LIMITS.MIN_WORD_LEN || word.length > LIMITS.MAX_WORD_LEN) {
    return {
      ok: false,
      error: `Word "${word}" must be ${LIMITS.MIN_WORD_LEN} to ${LIMITS.MAX_WORD_LEN} letters long.`,
    };
  }
  if (hasRepeatedLetters(word)) {
    return {
      ok: false,
      error: `Word "${word}" cannot have repeated letters.`,
    };
  }
  return { ok: true, word };
}

function validateWordList(rawList) {
  if (!Array.isArray(rawList)) {
    return { ok: false, error: 'Word list must be an array of words.' };
  }
  if (rawList.length < LIMITS.MIN_WORDS || rawList.length > LIMITS.MAX_WORDS) {
    return {
      ok: false,
      error: `Word list must have ${LIMITS.MIN_WORDS} to ${LIMITS.MAX_WORDS} words.`,
    };
  }
  const words = [];
  const seen = new Set();
  for (const item of rawList) {
    const res = validateWord(item);
    if (!res.ok) return res;
    if (seen.has(res.word)) {
      return { ok: false, error: `Duplicate word "${res.word}" is not allowed.` };
    }
    seen.add(res.word);
    words.push(res.word);
  }
  return { ok: true, words };
}

function isValidLetter(raw) {
  if (typeof raw !== 'string') return false;
  return /^[A-Z]$/.test(raw.trim().toUpperCase());
}

function shuffleArray(arr) {
  const copy = arr.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = crypto.randomInt(0, i + 1);
    const tmp = copy[i];
    copy[i] = copy[j];
    copy[j] = tmp;
  }
  return copy;
}

function arraysEqual(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function generateUniqueLayouts(letters, count) {
  const layouts = [];
  for (let i = 0; i < count; i++) {
    let candidate = shuffleArray(letters);
    if (letters.length > 1) {
      let attempts = 0;
      while (attempts < 12 && layouts.some((existing) => arraysEqual(existing, candidate))) {
        candidate = shuffleArray(letters);
        attempts++;
      }
      // Absolute fallback if RNG collided repeatedly on 2-letter remaining array
      if (layouts.some((existing) => arraysEqual(existing, candidate))) {
        candidate = candidate.slice(1).concat(candidate[0]);
      }
    }
    layouts.push(candidate);
  }
  return layouts;
}

function pickCharacterForTeam(existingCharacters) {
  const counts = new Map();
  for (const ch of CHARACTERS) counts.set(ch, 0);
  for (const ch of existingCharacters) {
    counts.set(ch, (counts.get(ch) || 0) + 1);
  }
  let minCount = Infinity;
  for (const c of counts.values()) {
    if (c < minCount) minCount = c;
  }
  const candidates = CHARACTERS.filter((ch) => counts.get(ch) === minCount);
  return candidates[crypto.randomInt(0, candidates.length)];
}

function createFreshAlphabet() {
  return ALPHABET.slice();
}

function parseIntInRange(val, min, max) {
  if (typeof val === 'boolean' || val === null || val === undefined || val === '') return null;
  const num = Number(val);
  if (!Number.isInteger(num) || num < min || num > max) return null;
  return num;
}

module.exports = {
  generatePin,
  generateToken,
  normalizePin,
  isValidPin,
  normalizeNickname,
  validateNickname,
  hasRepeatedLetters,
  validateWord,
  validateWordList,
  isValidLetter,
  shuffleArray,
  generateUniqueLayouts,
  pickCharacterForTeam,
  createFreshAlphabet,
  parseIntInRange,
};
