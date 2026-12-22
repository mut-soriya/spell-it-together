'use strict';

const {
  TEAMS,
  CHARACTERS,
  DEFAULT_WORDS,
  TIEBREAKER_WORDS,
  LIMITS,
  TIMINGS,
} = require('./constants');
const {
  generatePin,
  generateToken,
  normalizePin,
  isValidPin,
  validateNickname,
  validateWord,
  validateWordList,
  isValidLetter,
  generateUniqueLayouts,
  pickCharacterForTeam,
  createFreshAlphabet,
  parseIntInRange,
} = require('./utils');

class GameManager {
  constructor(io, store) {
    this.io = io;
    this.store = store;
  }

  // ---------- Helpers ----------

  isHostSocket(room, socketId) {
    if (room.hostSocketId === socketId) return true;
    const player = room.players.get(room.hostPlayerId);
    return Boolean(player && player.socketId === socketId);
  }

  getPlayerBySocket(room, socketId) {
    for (const player of room.players.values()) {
      if (player.socketId === socketId) return player;
    }
    return null;
  }

  getPlayerByNickname(room, nickname) {
    const target = nickname.toLowerCase();
    for (const player of room.players.values()) {
      if (player.nickname.toLowerCase() === target) return player;
    }
    return null;
  }

  getTeamPlayers(room, teamId) {
    const list = [];
    for (const player of room.players.values()) {
      if (player.teamId === teamId) list.push(player);
    }
    return list;
  }

  getAvailableTeamId(room) {
    let bestTeamId = null;
    let bestCount = Infinity;
    for (const team of room.teams) {
      const count = this.getTeamPlayers(room, team.id).length;
      if (count < room.playersPerTeam && count < bestCount) {
        bestCount = count;
        bestTeamId = team.id;
      }
    }
    return bestTeamId;
  }

  getAllTeamMembersSummary(room) {
    return room.teams.map((team) => {
      const members = this.getTeamPlayers(room, team.id).map((p) => ({
        id: p.id,
        nickname: p.nickname,
        character: p.character,
        connected: p.connected,
        isHost: p.id === room.hostPlayerId,
        roundCorrect: p.roundCorrect,
        totalCorrect: p.totalCorrect,
      }));
      return {
        id: team.id,
        name: team.name,
        shortName: team.shortName,
        color: team.color,
        shadow: team.shadow,
        score: team.score,
        maxPlayers: room.playersPerTeam,
        playerCount: members.length,
        members,
      };
    });
  }

  canStartGame(room) {
    if (room.phase !== 'lobby') return false;
    return room.teams.every((team) => this.getTeamPlayers(room, team.id).length >= 1);
  }

  getPublicRoomSnapshot(room) {
    const now = Date.now();
    const teams = this.getAllTeamMembersSummary(room).map((t, idx) => {
      const teamState = room.teams[idx];
      const base = {
        ...t,
        progress: teamState.progress,
        wordLength: room.currentWord ? room.currentWord.length : 0,
        foundLetters: room.phase === 'playing' || room.phase === 'round_result'
          ? teamState.foundLetters.slice()
          : [],
      };
      return base;
    });

    const snapshot = {
      pin: room.pin,
      phase: room.phase,
      teamCount: room.teamCount,
      playersPerTeam: room.playersPerTeam,
      roundTimerSec: room.roundTimerSec,
      totalWords: room.words.length,
      currentRound: room.roundNumber,
      isTieBreaker: room.isTieBreaker,
      canStart: this.canStartGame(room),
      teams,
      hasActiveHost: Boolean(room.hostSocketId || room.hostPlayerId),
    };

    if (room.phase === 'playing') {
      snapshot.roundEndsAt = room.roundEndsAt;
      snapshot.remainingMs = Math.max(0, room.roundEndsAt - now);
      snapshot.wordLength = room.currentWord.length;
    }

    if (room.phase === 'round_result') {
      snapshot.lastRoundResult = room.lastRoundResult;
      snapshot.nextRoundAt = room.nextRoundAt;
      snapshot.remainingMs = Math.max(0, (room.nextRoundAt || now) - now);
    }

    if (room.phase === 'podium') {
      snapshot.podium = this.buildPodiumPayload(room);
    }

    return snapshot;
  }

  getPrivatePlayerState(room, player) {
    if (!player) return null;
    const team = room.teams[player.teamId];
    const now = Date.now();
    const state = {
      playerId: player.id,
      nickname: player.nickname,
      character: player.character,
      teamId: player.teamId,
      isHost: player.id === room.hostPlayerId,
      lockRemainingMs: Math.max(0, (player.lockUntil || 0) - now),
      lockUntil: player.lockUntil || 0,
      roundCorrect: player.roundCorrect,
      totalCorrect: player.totalCorrect,
    };

    if (room.phase === 'playing' && team) {
      const nextLetter = team.progress < room.currentWord.length
        ? room.currentWord[team.progress]
        : null;
      state.teamProgress = {
        teamId: team.id,
        progress: team.progress,
        wordLength: room.currentWord.length,
        foundLetters: team.foundLetters.slice(),
        nextIndex: team.progress,
        nextLetter,
      };
      state.layout = player.layout ? player.layout.slice() : [];
    }

    return state;
  }

  // Host-safe lobby settings (ONLY sent to host; never includes unstarted words for players!)
  getHostSettingsSnapshot(room) {
    return {
      teamCount: room.teamCount,
      playersPerTeam: room.playersPerTeam,
      roundTimerSec: room.roundTimerSec,
      wordCount: room.words.length,
      wordList: room.phase === 'lobby' ? room.words.slice() : undefined,
    };
  }

  buildRoundMvps(room) {
    return Array.from(room.players.values())
      .filter((p) => p.roundCorrect > 0)
      .sort((a, b) => b.roundCorrect - a.roundCorrect || a.nickname.localeCompare(b.nickname))
      .slice(0, 5)
      .map((p) => ({
        playerId: p.id,
        nickname: p.nickname,
        teamId: p.teamId,
        character: p.character,
        count: p.roundCorrect,
      }));
  }

  buildOverallMvps(room) {
    return Array.from(room.players.values())
      .filter((p) => p.totalCorrect > 0)
      .sort((a, b) => b.totalCorrect - a.totalCorrect || a.nickname.localeCompare(b.nickname))
      .slice(0, 5)
      .map((p) => ({
        playerId: p.id,
        nickname: p.nickname,
        teamId: p.teamId,
        character: p.character,
        count: p.totalCorrect,
      }));
  }

  buildPlayerStandings(room) {
    const ranked = Array.from(room.players.values()).sort(
      (a, b) => b.totalCorrect - a.totalCorrect || a.nickname.localeCompare(b.nickname)
    );
    const standings = [];
    for (let index = 0; index < ranked.length; index++) {
      const player = ranked[index];
      const previous = standings[index - 1];
      const rank = index === 0
        ? 1
        : (player.totalCorrect === ranked[index - 1].totalCorrect ? previous.rank : index + 1);
      standings.push({
        rank,
        playerId: player.id,
        nickname: player.nickname,
        character: player.character,
        teamId: player.teamId,
        teamName: room.teams[player.teamId].name,
        teamColor: room.teams[player.teamId].color,
        lettersFound: player.totalCorrect,
      });
    }
    return standings;
  }

  buildPodiumPayload(room) {
    const ranked = this.getAllTeamMembersSummary(room).sort(
      (a, b) => b.score - a.score || a.id - b.id
    );
    const topScore = ranked.length > 0 ? ranked[0].score : 0;
    const tiedTopTeams = ranked.filter((t) => t.score === topScore);
    const isTiedTop = tiedTopTeams.length > 1;

    const standings = [];
    for (let i = 0; i < ranked.length; i++) {
      const item = ranked[i];
      const rank = i === 0
        ? 1
        : (item.score === ranked[i - 1].score ? standings[i - 1].rank : i + 1);
      standings.push({ ...item, rank });
    }

    return {
      standings,
      isTiedTop,
      tiedTopTeamIds: isTiedTop ? tiedTopTeams.map((t) => t.id) : [],
      topScore,
      mvps: this.buildOverallMvps(room),
      playerStandings: this.buildPlayerStandings(room),
      hasPlayedTieBreaker: room.tieBreakerCount > 0,
      tieBreakerCount: room.tieBreakerCount,
    };
  }

  broadcastRoomUpdate(room) {
    const snapshot = this.getPublicRoomSnapshot(room);
    this.io.to(room.pin).emit('room:state', snapshot);
  }

  assignAndEmitTeamLayouts(room, teamId) {
    const team = room.teams[teamId];
    if (!team) return;
    const connectedOrAllPlayers = this.getTeamPlayers(room, teamId);
    const layouts = generateUniqueLayouts(team.remainingLetters, connectedOrAllPlayers.length);
    const nextLetter = team.progress < room.currentWord.length
      ? room.currentWord[team.progress]
      : null;

    connectedOrAllPlayers.forEach((player, idx) => {
      player.layout = layouts[idx];
      if (player.connected && player.socketId) {
        this.io.to(player.socketId).emit('game:layout', {
          roundNumber: room.roundNumber,
          teamId: team.id,
          layout: player.layout.slice(),
          progress: team.progress,
          wordLength: room.currentWord.length,
          foundLetters: team.foundLetters.slice(),
          nextIndex: team.progress,
          nextLetter,
        });
      }
    });
  }

  emitHostNotification(room) {
    if (room.hostSocketId) {
      this.io.to(room.hostSocketId).emit('room:hostStatus', {
        isHost: true,
        settings: this.getHostSettingsSnapshot(room),
      });
    }
    const hostPlayer = room.players.get(room.hostPlayerId);
    if (hostPlayer && hostPlayer.connected && hostPlayer.socketId) {
      this.io.to(hostPlayer.socketId).emit('room:hostStatus', {
        isHost: true,
        settings: this.getHostSettingsSnapshot(room),
      });
    }
  }

  clearRoundTimers(room) {
    if (room.roundTimer) {
      clearTimeout(room.roundTimer);
      room.roundTimer = null;
    }
    if (room.nextRoundTimer) {
      clearTimeout(room.nextRoundTimer);
      room.nextRoundTimer = null;
    }
  }

  // ---------- Room Lifecycle ----------

  createRoom(socket, payload = {}) {
    const teamCount = parseIntInRange(
      payload.teamCount === undefined ? 2 : payload.teamCount,
      LIMITS.MIN_TEAMS,
      LIMITS.MAX_TEAMS
    );
    if (teamCount === null) {
      return { ok: false, error: 'Team count must be 2, 3, or 4.' };
    }

    const playersPerTeam = parseIntInRange(
      payload.playersPerTeam === undefined ? 5 : payload.playersPerTeam,
      LIMITS.MIN_PLAYERS_PER_TEAM,
      LIMITS.MAX_PLAYERS_PER_TEAM
    );
    if (playersPerTeam === null) {
      return { ok: false, error: 'Players per team must be 1 to 10.' };
    }

    const roundTimerSec = parseIntInRange(
      payload.roundTimerSec === undefined ? LIMITS.DEFAULT_ROUND_TIMER_SEC : payload.roundTimerSec,
      LIMITS.MIN_ROUND_TIMER_SEC,
      LIMITS.MAX_ROUND_TIMER_SEC
    );
    if (roundTimerSec === null) {
      return {
        ok: false,
        error: `Timer must be ${LIMITS.MIN_ROUND_TIMER_SEC} to ${LIMITS.MAX_ROUND_TIMER_SEC} seconds.`,
      };
    }

    let words = DEFAULT_WORDS.slice();
    if (payload.wordList !== undefined && payload.wordList !== null) {
      const wordRes = validateWordList(payload.wordList);
      if (!wordRes.ok) return wordRes;
      words = wordRes.words;
    }

    const pin = generatePin(this.store.rooms);
    const hostToken = generateToken();
    const now = Date.now();

    const room = {
      pin,
      hostToken,
      hostSocketId: socket.id,
      hostPlayerId: null,
      hostDisconnectTimer: null,
      phase: 'lobby',
      teamCount,
      playersPerTeam,
      roundTimerSec,
      words,
      usedWords: new Set(),
      wordIndex: -1,
      roundNumber: 0,
      isTieBreaker: false,
      tieBreakerCount: 0,
      currentWord: '',
      roundEndsAt: null,
      nextRoundAt: null,
      lastRoundResult: null,
      roundTimer: null,
      nextRoundTimer: null,
      lastActivityAt: now,
      teams: TEAMS.slice(0, teamCount).map((t) => ({
        ...t,
        score: 0,
        progress: 0,
        foundLetters: [],
        remainingLetters: createFreshAlphabet(),
      })),
      players: new Map(), // playerId -> player
    };

    // Leave any previous room this socket was in
    this.handleLeave(socket);

    this.store.setRoom(room);
    socket.join(pin);
    this.store.bindSocket(socket.id, pin, 'host');

    const response = {
      ok: true,
      pin,
      hostToken,
      isHost: true,
      room: this.getPublicRoomSnapshot(room),
      settings: this.getHostSettingsSnapshot(room),
    };

    this.broadcastRoomUpdate(room);
    return response;
  }

  updateSettings(socket, payload = {}) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta) return { ok: false, error: 'Not in a room.' };
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!this.isHostSocket(room, socket.id)) {
      return { ok: false, error: 'Only the host can change room settings.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Settings can only be edited in the lobby.' };
    }

    if (payload.roundTimerSec !== undefined) {
      const roundTimerSec = parseIntInRange(
        payload.roundTimerSec,
        LIMITS.MIN_ROUND_TIMER_SEC,
        LIMITS.MAX_ROUND_TIMER_SEC
      );
      if (roundTimerSec === null) {
        return {
          ok: false,
          error: `Timer must be ${LIMITS.MIN_ROUND_TIMER_SEC} to ${LIMITS.MAX_ROUND_TIMER_SEC} seconds.`,
        };
      }
      room.roundTimerSec = roundTimerSec;
    }

    if (payload.wordList !== undefined) {
      const wordRes = validateWordList(payload.wordList);
      if (!wordRes.ok) return wordRes;
      room.words = wordRes.words;
    }

    this.store.touchRoom(room);
    this.broadcastRoomUpdate(room);
    this.emitHostNotification(room);

    return {
      ok: true,
      room: this.getPublicRoomSnapshot(room),
      settings: this.getHostSettingsSnapshot(room),
    };
  }

  previewRoom(payload = {}) {
    const pin = normalizePin(payload.pin);
    if (!isValidPin(pin)) {
      return { ok: false, error: 'Enter a valid 6-digit PIN.' };
    }
    const room = this.store.getRoom(pin);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the PIN and try again.' };
    }
    return {
      ok: true,
      pin,
      phase: room.phase,
      teamCount: room.teamCount,
      teams: room.teams.map((team) => ({
        id: team.id,
        name: team.name,
        shortName: team.shortName,
        color: team.color,
        playerCount: this.getTeamPlayers(room, team.id).length,
        maxPlayers: room.playersPerTeam,
      })),
    };
  }

  joinRoom(socket, payload = {}) {
    const pin = normalizePin(payload.pin);
    if (!isValidPin(pin)) {
      return { ok: false, error: 'Enter a valid 6-digit PIN.' };
    }

    const room = this.store.getRoom(pin);
    if (!room) {
      return { ok: false, error: 'Room not found. Check the PIN and try again.' };
    }

    const nickRes = validateNickname(payload.nickname);
    if (!nickRes.ok) return nickRes;
    const nickname = nickRes.nickname;

    const existing = this.getPlayerByNickname(room, nickname);

    // Rejoin flow: allow reconnecting within 30s if disconnected (same PIN + nickname, or matching sessionToken)
    if (existing) {
      const tokenMatch = payload.sessionToken && payload.sessionToken === existing.sessionToken;
      if (!existing.connected || tokenMatch) {
        // Detach from any previous room first
        if (this.store.getSocketMeta(socket.id)?.pin !== pin) {
          this.handleLeave(socket);
        }
        if (existing.disconnectTimer) {
          clearTimeout(existing.disconnectTimer);
          existing.disconnectTimer = null;
        }
        if (existing.socketId && existing.socketId !== socket.id) {
          this.store.unbindSocket(existing.socketId);
        }
        existing.socketId = socket.id;
        existing.connected = true;
        existing.disconnectedAt = null;
        socket.join(pin);
        this.store.bindSocket(socket.id, pin, 'player', existing.id);
        this.store.touchRoom(room);

        this.broadcastRoomUpdate(room);
        const privateState = this.getPrivatePlayerState(room, existing);
        if (room.phase === 'playing') {
          this.io.to(socket.id).emit('game:layout', {
            roundNumber: room.roundNumber,
            teamId: existing.teamId,
            layout: existing.layout.slice(),
            ...privateState.teamProgress,
          });
        }
        return {
          ok: true,
          rejoined: true,
          pin,
          sessionToken: existing.sessionToken,
          isHost: existing.id === room.hostPlayerId,
          player: privateState,
          room: this.getPublicRoomSnapshot(room),
          settings: existing.id === room.hostPlayerId ? this.getHostSettingsSnapshot(room) : undefined,
        };
      }
      return { ok: false, error: 'That nickname is already taken in this room.' };
    }

    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Game has already started. Rejoin with your previous nickname if you disconnected.' };
    }

    const requestedTeamId = payload.teamId === undefined || payload.teamId === null || payload.teamId === ''
      ? null
      : parseIntInRange(payload.teamId, 0, TEAMS.length - 1);
    if (payload.teamId !== undefined && payload.teamId !== null && payload.teamId !== '' && requestedTeamId === null) {
      return { ok: false, error: 'Invalid team.' };
    }
    if (requestedTeamId !== null && requestedTeamId >= room.teamCount) {
      return { ok: false, error: 'That team is not available in this room.' };
    }
    const teamId = requestedTeamId === null ? this.getAvailableTeamId(room) : requestedTeamId;
    if (teamId === null) {
      return { ok: false, error: 'This room is full.' };
    }
    if (this.getTeamPlayers(room, teamId).length >= room.playersPerTeam) {
      return { ok: false, error: 'That team is full.' };
    }

    const existingChars = this.getTeamPlayers(room, teamId).map((p) => p.character);
    const character = payload.character === undefined
      ? pickCharacterForTeam(existingChars)
      : payload.character;
    if (!CHARACTERS.includes(character)) {
      return { ok: false, error: 'Choose a valid character.' };
    }

    // Leave any previous room this socket was in
    this.handleLeave(socket);
    const playerId = generateToken();
    const sessionToken = generateToken();

    const player = {
      id: playerId,
      sessionToken,
      socketId: socket.id,
      nickname,
      character,
      teamId,
      connected: true,
      disconnectedAt: null,
      disconnectTimer: null,
      layout: [],
      lockUntil: 0,
      roundCorrect: 0,
      totalCorrect: 0,
      lastPickAt: 0,
      pickTimestamps: [],
    };

    room.players.set(playerId, player);
    socket.join(pin);
    this.store.bindSocket(socket.id, pin, 'player', playerId);
    this.store.touchRoom(room);

    this.broadcastRoomUpdate(room);

    return {
      ok: true,
      rejoined: false,
      pin,
      sessionToken,
      isHost: false,
      player: this.getPrivatePlayerState(room, player),
      room: this.getPublicRoomSnapshot(room),
    };
  }

  rejoinHost(socket, payload = {}) {
    const pin = normalizePin(payload.pin);
    if (!isValidPin(pin)) return { ok: false, error: 'Invalid PIN.' };
    const room = this.store.getRoom(pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!payload.hostToken || payload.hostToken !== room.hostToken) {
      return { ok: false, error: 'Invalid host credentials.' };
    }

    if (room.hostDisconnectTimer) {
      clearTimeout(room.hostDisconnectTimer);
      room.hostDisconnectTimer = null;
    }
    if (room.hostSocketId && room.hostSocketId !== socket.id) {
      this.store.unbindSocket(room.hostSocketId);
    }
    room.hostSocketId = socket.id;
    room.hostPlayerId = null;
    socket.join(pin);
    this.store.bindSocket(socket.id, pin, 'host');
    this.store.touchRoom(room);
    this.broadcastRoomUpdate(room);

    return {
      ok: true,
      pin,
      isHost: true,
      room: this.getPublicRoomSnapshot(room),
      settings: this.getHostSettingsSnapshot(room),
    };
  }

  switchTeam(socket, payload = {}) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta || meta.role !== 'player') {
      return { ok: false, error: 'Join as a player to switch teams.' };
    }
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Cannot switch teams after the game starts.' };
    }

    const player = room.players.get(meta.playerId);
    if (!player) return { ok: false, error: 'Player not found.' };

    const targetTeamId = parseIntInRange(payload.teamId, 0, room.teamCount - 1);
    if (targetTeamId === null) {
      return { ok: false, error: 'Invalid team.' };
    }
    if (player.teamId === targetTeamId) {
      return { ok: true, player: this.getPrivatePlayerState(room, player), room: this.getPublicRoomSnapshot(room) };
    }
    const currentCount = this.getTeamPlayers(room, targetTeamId).length;
    if (currentCount >= room.playersPerTeam) {
      return { ok: false, error: 'That team is full.' };
    }

    player.teamId = targetTeamId;
    this.store.touchRoom(room);
    this.broadcastRoomUpdate(room);

    return {
      ok: true,
      player: this.getPrivatePlayerState(room, player),
      room: this.getPublicRoomSnapshot(room),
    };
  }

  chooseCharacter(socket, payload = {}) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta || meta.role !== 'player') {
      return { ok: false, error: 'Join as a player to choose a character.' };
    }
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Characters can only be changed in the lobby.' };
    }

    const player = room.players.get(meta.playerId);
    if (!player) return { ok: false, error: 'Player not found.' };
    if (!CHARACTERS.includes(payload.character)) {
      return { ok: false, error: 'Choose a valid character.' };
    }

    player.character = payload.character;
    this.store.touchRoom(room);
    this.broadcastRoomUpdate(room);

    return {
      ok: true,
      player: this.getPrivatePlayerState(room, player),
      room: this.getPublicRoomSnapshot(room),
    };
  }

  // ---------- Game Flow ----------

  startGame(socket) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta) return { ok: false, error: 'Not in a room.' };
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!this.isHostSocket(room, socket.id)) {
      return { ok: false, error: 'Only the host can start the game.' };
    }
    if (room.phase !== 'lobby') {
      return { ok: false, error: 'Game has already started.' };
    }
    if (!this.canStartGame(room)) {
      return { ok: false, error: 'Every team needs at least 1 player to start.' };
    }

    this.store.touchRoom(room);
    room.usedWords = new Set();
    room.wordIndex = 0;
    room.roundNumber = 0;
    room.isTieBreaker = false;
    room.tieBreakerCount = 0;
    room.lastRoundResult = null;
    for (const team of room.teams) {
      team.score = 0;
    }
    for (const player of room.players.values()) {
      player.totalCorrect = 0;
      player.roundCorrect = 0;
      player.lockUntil = 0;
    }

    this.startRound(room, room.words[0], false);
    return { ok: true };
  }

  startRound(room, word, isTieBreaker = false) {
    this.clearRoundTimers(room);

    room.phase = 'playing';
    room.isTieBreaker = isTieBreaker;
    room.roundNumber += 1;
    room.currentWord = word;
    room.usedWords.add(word);
    room.lastRoundResult = null;
    room.nextRoundAt = null;
    room.roundEndsAt = Date.now() + room.roundTimerSec * 1000;

    for (const team of room.teams) {
      team.progress = 0;
      team.foundLetters = [];
      team.remainingLetters = createFreshAlphabet();
    }
    for (const player of room.players.values()) {
      player.roundCorrect = 0;
      player.lockUntil = 0;
    }

    this.broadcastRoomUpdate(room);

    // Emit round start announcement WITHOUT leaking any future words
    this.io.to(room.pin).emit('game:roundStart', {
      roundNumber: room.roundNumber,
      totalWords: room.words.length,
      wordLength: room.currentWord.length,
      roundEndsAt: room.roundEndsAt,
      roundTimerSec: room.roundTimerSec,
      isTieBreaker,
    });

    // Send each player ONLY their own shuffled layout + their team's next letter
    for (const team of room.teams) {
      this.assignAndEmitTeamLayouts(room, team.id);
    }

    room.roundTimer = setTimeout(() => {
      if (room.phase !== 'playing') return;
      this.finishRound(room, null, 'timeout');
    }, room.roundTimerSec * 1000);
  }

  handlePick(socket, payload = {}) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta || meta.role !== 'player') {
      return { ok: false, error: 'Only players can pick letters.' };
    }
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (room.phase !== 'playing') {
      return { ok: false, error: 'Round is not active.' };
    }

    const player = room.players.get(meta.playerId);
    if (!player || !player.connected) {
      return { ok: false, error: 'Player not found.' };
    }

    const now = Date.now();

    // Per-player rate limiting
    if (now - player.lastPickAt < TIMINGS.PICK_MIN_INTERVAL_MS) {
      return { ok: false, error: 'Too fast! Wait a moment.', code: 'RATE_LIMIT' };
    }
    player.pickTimestamps = player.pickTimestamps.filter((ts) => now - ts < 1000);
    if (player.pickTimestamps.length >= TIMINGS.PICK_MAX_PER_SECOND) {
      return { ok: false, error: 'Too many picks. Slow down.', code: 'RATE_LIMIT' };
    }
    player.lastPickAt = now;
    player.pickTimestamps.push(now);

    // Check wrong-pick lock (only affects this player)
    if (now < player.lockUntil) {
      return {
        ok: false,
        error: 'Locked! Try again soon.',
        code: 'LOCKED',
        lockRemainingMs: player.lockUntil - now,
        lockUntil: player.lockUntil,
      };
    }

    if (!isValidLetter(payload.letter)) {
      return { ok: false, error: 'Invalid letter.' };
    }
    const letter = payload.letter.trim().toUpperCase();

    const team = room.teams[player.teamId];
    if (!team) return { ok: false, error: 'Team not found.' };

    const expectedLetter = room.currentWord[team.progress];
    if (!expectedLetter) {
      return { ok: false, error: 'Word already completed.' };
    }

    this.store.touchRoom(room);

    // WRONG pick: lock only this player for 2 seconds
    if (letter !== expectedLetter) {
      player.lockUntil = now + TIMINGS.WRONG_LOCK_MS;
      const wrongPayload = {
        letter,
        lockMs: TIMINGS.WRONG_LOCK_MS,
        lockUntil: player.lockUntil,
      };
      this.io.to(player.socketId).emit('game:pickWrong', wrongPayload);
      return { ok: true, correct: false, ...wrongPayload };
    }

    // CORRECT pick: advance team progress, remove letter from team's remaining letters
    team.progress += 1;
    team.foundLetters.push(letter);
    team.remainingLetters = team.remainingLetters.filter((l) => l !== letter);
    player.roundCorrect += 1;
    player.totalCorrect += 1;

    // Broadcast progress to everyone (without revealing next letter to opposing teams!)
    this.io.to(room.pin).emit('game:teamProgress', {
      teamId: team.id,
      progress: team.progress,
      wordLength: room.currentWord.length,
      foundLetters: team.foundLetters.slice(),
      pickedBy: player.nickname,
      pickedById: player.id,
      letter,
    });

    // Did this team complete the word?
    if (team.progress >= room.currentWord.length) {
      team.score += 1;
      this.finishRound(room, team.id, 'completed');
      return { ok: true, correct: true, completed: true, letter };
    }

    // Otherwise, re-shuffle remaining letters independently for every teammate
    this.assignAndEmitTeamLayouts(room, team.id);
    return { ok: true, correct: true, completed: false, letter };
  }

  finishRound(room, winnerTeamId, reason) {
    this.clearRoundTimers(room);

    room.phase = 'round_result';
    room.nextRoundAt = Date.now() + TIMINGS.ROUND_RESULT_MS;

    const mvps = this.buildRoundMvps(room);
    const winnerTeam = winnerTeamId !== null ? room.teams[winnerTeamId] : null;

    room.lastRoundResult = {
      roundNumber: room.roundNumber,
      totalWords: room.words.length,
      word: room.currentWord,
      isTieBreaker: room.isTieBreaker,
      reason, // 'completed' | 'timeout'
      winnerTeamId,
      winnerTeamName: winnerTeam ? winnerTeam.name : null,
      winnerTeamColor: winnerTeam ? winnerTeam.color : null,
      scores: room.teams.map((t) => ({
        id: t.id,
        name: t.name,
        color: t.color,
        score: t.score,
      })),
      mvps,
      nextRoundInMs: TIMINGS.ROUND_RESULT_MS,
      nextRoundAt: room.nextRoundAt,
    };

    this.broadcastRoomUpdate(room);
    this.io.to(room.pin).emit('game:roundResult', room.lastRoundResult);

    room.nextRoundTimer = setTimeout(() => {
      if (room.phase !== 'round_result') return;
      if (room.isTieBreaker) {
        this.showPodium(room);
        return;
      }
      const nextIndex = room.wordIndex + 1;
      if (nextIndex < room.words.length) {
        room.wordIndex = nextIndex;
        this.startRound(room, room.words[nextIndex], false);
      } else {
        this.showPodium(room);
      }
    }, TIMINGS.ROUND_RESULT_MS);
  }

  showPodium(room) {
    this.clearRoundTimers(room);
    room.phase = 'podium';
    room.nextRoundAt = null;
    const podium = this.buildPodiumPayload(room);
    this.broadcastRoomUpdate(room);
    this.io.to(room.pin).emit('game:podium', podium);
  }

  startTieBreaker(socket, payload = {}) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta) return { ok: false, error: 'Not in a room.' };
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!this.isHostSocket(room, socket.id)) {
      return { ok: false, error: 'Only the host can start a tie-breaker.' };
    }
    if (room.phase !== 'podium') {
      return { ok: false, error: 'Tie-breaker is only available from the final podium.' };
    }

    const podium = this.buildPodiumPayload(room);
    if (!podium.isTiedTop) {
      return { ok: false, error: 'There is no tie for first place.' };
    }

    let word = '';
    if (payload.word) {
      const res = validateWord(payload.word);
      if (!res.ok) return res;
      word = res.word;
    } else {
      const available = TIEBREAKER_WORDS.filter((w) => !room.usedWords.has(w));
      if (available.length === 0) {
        return { ok: false, error: 'No unused tie-breaker words left. Enter a custom word.' };
      }
      word = available[Math.floor(Math.random() * available.length)];
    }

    room.tieBreakerCount += 1;
    this.store.touchRoom(room);
    this.startRound(room, word, true);
    return { ok: true };
  }

  playAgain(socket) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta) return { ok: false, error: 'Not in a room.' };
    const room = this.store.getRoom(meta.pin);
    if (!room) return { ok: false, error: 'Room not found.' };
    if (!this.isHostSocket(room, socket.id)) {
      return { ok: false, error: 'Only the host can restart the game.' };
    }
    if (room.phase !== 'podium') {
      return { ok: false, error: 'Play again is available after the game finishes.' };
    }

    this.clearRoundTimers(room);
    room.phase = 'lobby';
    room.wordIndex = -1;
    room.roundNumber = 0;
    room.isTieBreaker = false;
    room.tieBreakerCount = 0;
    room.currentWord = '';
    room.roundEndsAt = null;
    room.nextRoundAt = null;
    room.lastRoundResult = null;
    room.usedWords = new Set();

    for (const team of room.teams) {
      team.score = 0;
      team.progress = 0;
      team.foundLetters = [];
      team.remainingLetters = createFreshAlphabet();
    }
    for (const player of room.players.values()) {
      player.layout = [];
      player.lockUntil = 0;
      player.roundCorrect = 0;
      player.totalCorrect = 0;
    }

    this.store.touchRoom(room);
    this.broadcastRoomUpdate(room);
    this.emitHostNotification(room);
    return { ok: true, room: this.getPublicRoomSnapshot(room) };
  }

  // ---------- Disconnect & Host Migration ----------

  promoteNewHost(room, excludePlayerId = null) {
    const candidates = Array.from(room.players.values()).filter(
      (p) => p.connected && p.id !== excludePlayerId
    );
    if (candidates.length === 0) {
      room.hostSocketId = null;
      room.hostPlayerId = null;
      return null;
    }
    const nextHost = candidates[0];
    room.hostSocketId = null;
    room.hostPlayerId = nextHost.id;
    this.io.to(nextHost.socketId).emit('room:hostStatus', {
      isHost: true,
      promoted: true,
      settings: this.getHostSettingsSnapshot(room),
    });
    this.io.to(room.pin).emit('room:hostChanged', {
      hostPlayerId: nextHost.id,
      hostNickname: nextHost.nickname,
    });
    this.broadcastRoomUpdate(room);
    return nextHost;
  }

  handleLeave(socket) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta) return;

    const room = this.store.getRoom(meta.pin);
    this.store.unbindSocket(socket.id);
    socket.leave(meta.pin);

    if (!room) return;

    if (meta.role === 'host' && room.hostSocketId === socket.id) {
      room.hostSocketId = null;
      if (room.hostDisconnectTimer) {
        clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = null;
      }
      this.promoteNewHost(room);
      if (!room.hostPlayerId && room.players.size === 0) {
        this.store.deleteRoom(room.pin);
      }
      return;
    }

    if (meta.role === 'player' && meta.playerId) {
      const player = room.players.get(meta.playerId);
      if (!player) return;
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
        player.disconnectTimer = null;
      }
      const wasHost = player.id === room.hostPlayerId;
      room.players.delete(player.id);
      if (wasHost) {
        this.promoteNewHost(room, player.id);
      }
      this.broadcastRoomUpdate(room);
      if (!room.hostSocketId && !room.hostPlayerId && room.players.size === 0) {
        this.store.deleteRoom(room.pin);
      }
    }
  }

  handleDisconnect(socket) {
    const meta = this.store.getSocketMeta(socket.id);
    if (!meta) return;

    const room = this.store.getRoom(meta.pin);
    this.store.unbindSocket(socket.id);
    if (!room) return;

    // Dedicated host disconnected: immediately pass hosting to a connected player if any
    if (meta.role === 'host' && room.hostSocketId === socket.id) {
      room.hostSocketId = null;
      if (room.hostDisconnectTimer) {
        clearTimeout(room.hostDisconnectTimer);
        room.hostDisconnectTimer = null;
      }
      this.promoteNewHost(room);
      this.broadcastRoomUpdate(room);
      return;
    }

    // Player disconnected: hold slot for 30s so they can rejoin with PIN + nickname
    if (meta.role === 'player' && meta.playerId) {
      const player = room.players.get(meta.playerId);
      if (!player || player.socketId !== socket.id) return;

      player.connected = false;
      player.disconnectedAt = Date.now();
      player.socketId = null;

      if (player.id === room.hostPlayerId) {
        this.promoteNewHost(room, player.id);
      }

      if (player.disconnectTimer) clearTimeout(player.disconnectTimer);
      player.disconnectTimer = setTimeout(() => {
        player.disconnectTimer = null;
        if (!player.connected) {
          room.players.delete(player.id);
          this.broadcastRoomUpdate(room);
          if (!room.hostSocketId && !room.hostPlayerId && room.players.size === 0) {
            this.store.deleteRoom(room.pin);
          }
        }
      }, TIMINGS.RECONNECT_GRACE_MS);

      this.broadcastRoomUpdate(room);
    }
  }
}

module.exports = { GameManager };
