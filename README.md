# Spell It Together

A real-time team spelling game for desktop and mobile browsers. The server owns the room, word, letter sequence, timer, validation, and scores; a player can only submit a letter pick.

## Run locally

Requirements: Node.js 18 or newer.

```powershell
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000). The server listens on port `3000` by default; set `PORT` to override it. The health endpoint is `/health`.

## Quick four-tab test

1. Start the server and open `http://localhost:3000` in four browser tabs (or separate browser profiles).
2. In tab 1, create a room with 2 teams and at least 2 slots per team. Share the displayed PIN.
3. In tabs 2–4, enter that PIN and three different nicknames. Choose a team and a character in the join popup; both can be changed again in the lobby.
4. In tab 1, save the default word list or leave it unchanged. Start the game once both teams have a player.
5. In a player tab, select the highlighted next letter from that player's shuffled grid. The first default word is `CAT`. Teammates share progress, while every player gets a different letter order.
6. Try an incorrect letter to verify that only that player is locked briefly. Finish a word to see the round result and scores. The host can play again from the final podium.

Automated server/game-flow test:

```powershell
npm run test:smoke
```

The smoke test checks room validation, privacy, team assignment, shuffled layouts, scoring, rate limits, reconnects, tie-breakers, host migration, and idle cleanup using Socket.io clients.

## Game flow

- Hosts create a room and configure 2–4 teams, 1–10 player slots per team, a 10–120 second timer, and 1–30 words.
- Players join by six-digit PIN and unique 2–12 character nickname, choose a team and a mascot from eight species with five variants each, and can change either while in the lobby. Players can reconnect for 30 seconds if disconnected.
- Reconnect credentials are saved in per-tab session storage, so multiple player/host tabs in the same browser do not reuse each other's identity.
- Every correct pick advances that player's team. A wrong pick locks only the picker for two seconds. Picks are rate-limited on the server.
- A completed word awards one point. If time runs out, no team scores. Round results remain on screen for five seconds.
- Final standings include a ranked score table for every player (correct letters found), team scores, and top letter finders. If the leading teams are tied, the host can start a server-selected or optional custom tie-breaker.
- Rooms are held in memory and removed after two hours without activity.

## Project structure

```text
server/
  constants.js     Team colors, default words, and game limits
  gameLogic.js     Authoritative room and game state
  index.js         Express, Socket.io events, and HTTP endpoints
  roomStore.js     In-memory rooms and expiry cleanup
  utils.js         Validation, PINs, and private layout helpers
shared/
  characters.js    Shared mascot species and variant catalog
public/
  index.html       App shell
  app.js           Plain JavaScript Socket.io client and screens
  styles.css       Responsive styling and reduced-motion support
test/
  smoke.js         Local Socket.io integration smoke test
EVENTS.md          Socket.io event contract
```

## Deploy

The app serves the frontend and Socket.io from the same Node process. Configure a **single running instance**: room state is intentionally in memory, so multiple replicas do not share rooms and restarting the instance clears them. Allow WebSocket connections and use the platform's assigned `PORT`.

### Render

1. Create a **Web Service** from this repository.
2. Select Node as the runtime.
3. Set **Build Command** to `npm install` and **Start Command** to `npm start`.
4. Set the health check path to `/health` if available.
5. Keep the service to one instance; redeploys/restarts clear active rooms.

### Railway

1. Create a Railway project from the repository (or deploy the repository with the Railway CLI).
2. Use `npm install` as the build command if one is needed and `npm start` as the start command.
3. Generate a public domain and configure `/health` as the health-check path if desired.
4. Keep one replica. Railway supplies `PORT`; the server reads it automatically.

## Privacy and security notes

- The full word is only disclosed in the round-result event after the round ends. Lobby word lists are only sent to the host.
- Each player's shuffled letter layout is sent only to that player's socket. Other teams never receive the next letter.
- Room settings, team changes, word completion, and scores are validated and decided on the server.
