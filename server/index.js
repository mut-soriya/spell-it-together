'use strict';

const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');

const { RoomStore } = require('./roomStore');
const { GameManager } = require('./gameLogic');

const PORT = Number(process.env.PORT) || 3000;
const HOST = process.env.HOST || '0.0.0.0';
const PUBLIC_DIR = path.join(__dirname, '..', 'public');

function createAppServer(options = {}) {
  const app = express();
  const server = http.createServer(app);
  const io = new Server(server, {
    cors: options.cors || undefined,
  });

  const store = new RoomStore();
  const game = new GameManager(io, store);

  store.startCleanupLoop((room) => {
    io.to(room.pin).emit('room:expired', {
      message: 'This room expired after 2 hours of inactivity.',
    });
  });

  app.disable('x-powered-by');
  app.use(express.static(PUBLIC_DIR));

  // Lightweight health endpoint for Render/Railway
  app.get('/health', (_req, res) => {
    res.status(200).json({
      ok: true,
      service: 'spell-it-together',
      rooms: store.getCount(),
      uptimeSec: Math.floor(process.uptime()),
    });
  });

  // Never expose room words or player layouts via HTTP
  app.get('/', (_req, res) => {
    res.sendFile(path.join(PUBLIC_DIR, 'index.html'));
  });

  app.get('/characters.js', (_req, res) => {
    res.sendFile(path.join(__dirname, '..', 'shared', 'characters.js'));
  });

  const safeAck = (cb, result) => {
    if (typeof cb === 'function') {
      cb(result);
    }
  };

  io.on('connection', (socket) => {
    socket.on('room:create', (payload, cb) => {
      try {
        safeAck(cb, game.createRoom(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not create room.' });
      }
    });

    socket.on('room:updateSettings', (payload, cb) => {
      try {
        safeAck(cb, game.updateSettings(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not update settings.' });
      }
    });

    socket.on('room:preview', (payload, cb) => {
      try {
        safeAck(cb, game.previewRoom(payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not find that room.' });
      }
    });

    socket.on('room:join', (payload, cb) => {
      try {
        safeAck(cb, game.joinRoom(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not join room.' });
      }
    });

    socket.on('room:rejoinHost', (payload, cb) => {
      try {
        safeAck(cb, game.rejoinHost(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not rejoin as host.' });
      }
    });

    socket.on('player:switchTeam', (payload, cb) => {
      try {
        safeAck(cb, game.switchTeam(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not switch team.' });
      }
    });

    socket.on('player:chooseCharacter', (payload, cb) => {
      try {
        safeAck(cb, game.chooseCharacter(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Could not change character.' });
      }
    });

    socket.on('game:start', (_payload, cb) => {
      try {
        // Support client calling emit('game:start', cb) or emit('game:start', {}, cb)
        const callback = typeof _payload === 'function' ? _payload : cb;
        safeAck(callback, game.startGame(socket));
      } catch (err) {
        const callback = typeof _payload === 'function' ? _payload : cb;
        safeAck(callback, { ok: false, error: 'Could not start game.' });
      }
    });

    socket.on('game:pick', (payload, cb) => {
      try {
        safeAck(cb, game.handlePick(socket, payload || {}));
      } catch (err) {
        safeAck(cb, { ok: false, error: 'Invalid pick.' });
      }
    });

    socket.on('game:tieBreaker', (payload, cb) => {
      try {
        const isFn = typeof payload === 'function';
        const data = isFn ? {} : (payload || {});
        const callback = isFn ? payload : cb;
        safeAck(callback, game.startTieBreaker(socket, data));
      } catch (err) {
        const callback = typeof payload === 'function' ? payload : cb;
        safeAck(callback, { ok: false, error: 'Could not start tie-breaker.' });
      }
    });

    socket.on('game:playAgain', (_payload, cb) => {
      try {
        const callback = typeof _payload === 'function' ? _payload : cb;
        safeAck(callback, game.playAgain(socket));
      } catch (err) {
        const callback = typeof _payload === 'function' ? _payload : cb;
        safeAck(callback, { ok: false, error: 'Could not restart game.' });
      }
    });

    socket.on('room:leave', (_payload, cb) => {
      try {
        game.handleLeave(socket);
        const callback = typeof _payload === 'function' ? _payload : cb;
        safeAck(callback, { ok: true });
      } catch (err) {
        const callback = typeof _payload === 'function' ? _payload : cb;
        safeAck(callback, { ok: false, error: 'Could not leave room.' });
      }
    });

    socket.on('disconnect', () => {
      try {
        game.handleDisconnect(socket);
      } catch (_err) {
        // Ignore cleanup errors on already-closed sockets
      }
    });
  });

  function close() {
    store.stopCleanupLoop();
    for (const pin of Array.from(store.rooms.keys())) {
      store.deleteRoom(pin);
    }
    return new Promise((resolve) => {
      io.close(() => {
        server.close(() => resolve());
      });
    });
  }

  return { app, server, io, store, game, close };
}

if (require.main === module) {
  const { server } = createAppServer();
  server.listen(PORT, HOST, () => {
    console.log(`Spell It Together server listening on http://localhost:${PORT}`);
  });
}

module.exports = { createAppServer };
