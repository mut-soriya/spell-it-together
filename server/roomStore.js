'use strict';

const { TIMINGS } = require('./constants');

class RoomStore {
  constructor() {
    this.rooms = new Map(); // pin -> room
    this.socketIndex = new Map(); // socketId -> { pin, role: 'host' | 'player', playerId? }
    this.cleanupTimer = null;
  }

  startCleanupLoop(onExpire) {
    if (this.cleanupTimer) return;
    this.cleanupTimer = setInterval(() => {
      this.sweepExpired(onExpire);
    }, TIMINGS.CLEANUP_INTERVAL_MS);
    if (typeof this.cleanupTimer.unref === 'function') {
      this.cleanupTimer.unref();
    }
  }

  stopCleanupLoop() {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  sweepExpired(onExpire) {
    const now = Date.now();
    for (const [pin, room] of this.rooms.entries()) {
      if (now - room.lastActivityAt >= TIMINGS.ROOM_IDLE_TTL_MS) {
        if (typeof onExpire === 'function') {
          onExpire(room);
        }
        this.deleteRoom(pin);
      }
    }
  }

  hasPin(pin) {
    return this.rooms.has(pin);
  }

  getRoom(pin) {
    return this.rooms.get(pin) || null;
  }

  setRoom(room) {
    this.rooms.set(room.pin, room);
  }

  touchRoom(room) {
    if (room) {
      room.lastActivityAt = Date.now();
    }
  }

  deleteRoom(pin) {
    const room = this.rooms.get(pin);
    if (!room) return;
    if (room.roundTimer) {
      clearTimeout(room.roundTimer);
      room.roundTimer = null;
    }
    if (room.nextRoundTimer) {
      clearTimeout(room.nextRoundTimer);
      room.nextRoundTimer = null;
    }
    if (room.hostDisconnectTimer) {
      clearTimeout(room.hostDisconnectTimer);
      room.hostDisconnectTimer = null;
    }
    for (const player of room.players.values()) {
      if (player.disconnectTimer) {
        clearTimeout(player.disconnectTimer);
        player.disconnectTimer = null;
      }
      if (player.socketId) {
        this.socketIndex.delete(player.socketId);
      }
    }
    if (room.hostSocketId) {
      this.socketIndex.delete(room.hostSocketId);
    }
    this.rooms.delete(pin);
  }

  bindSocket(socketId, pin, role, playerId = null) {
    this.socketIndex.set(socketId, { pin, role, playerId });
  }

  unbindSocket(socketId) {
    this.socketIndex.delete(socketId);
  }

  getSocketMeta(socketId) {
    return this.socketIndex.get(socketId) || null;
  }

  getCount() {
    return this.rooms.size;
  }
}

module.exports = { RoomStore };
