# Spell It Together — Socket.io Contract

HTTP routes:
- `GET /` — serves `public/index.html`
- `GET /health` — `{ ok: true, service: "spell-it-together", rooms, uptimeSec }`

All client-to-server events accept an optional Socket.io ack callback `(res) => {}` returning `{ ok: true, ... }` or `{ ok: false, error: "..." }`.

## Client → Server Events

| Event | Payload | Who | Notes |
|---|---|---|---|
| `room:create` | `{ teamCount: 2\|3\|4, playersPerTeam: 1..10, roundTimerSec?: 10..120, wordList?: string[] }` | Host | Returns `{ ok, pin, hostToken, isHost, room, settings }`. Default: 10 unique-letter words, 30s timer. |
| `room:updateSettings` | `{ roundTimerSec?, wordList? }` | Host (lobby) | Validates no repeated letters, A–Z only, 2–12 chars. |
| `room:preview` | `{ pin }` | Anyone | Returns `{ ok, pin, phase, teamCount, teams: [{ id, name, shortName, color, playerCount, maxPlayers }] }` so joining players can choose a valid team. Does not join the room or reveal words. |
| `room:join` | `{ pin, nickname, teamId?, character?, sessionToken? }` | Player | Strips spaces from PIN. Nickname 2–12 chars, unique (case-insensitive). Optionally chooses a team and character ID from the shared roster; otherwise the server balances the player and picks a character. Rejoins within 30s if disconnected. Returns `{ ok, rejoined, pin, sessionToken, isHost, player, room }`. |
| `room:rejoinHost` | `{ pin, hostToken }` | Host | Reclaims host if room has no active host. |
| `player:switchTeam` | `{ teamId }` | Player (lobby) | Moves player if target team has an open slot. |
| `player:chooseCharacter` | `{ character }` | Player (lobby) | Changes the player to one of 40 mascots: five variants for each of eight species. |
| `game:start` | `{}` | Host (lobby) | Requires at least 1 player on every team. |
| `game:pick` | `{ letter }` | Player (playing) | Server checks rate limit (120ms min / 8 per sec) and wrong-pick 2s lock. |
| `game:tieBreaker` | `{ word? }` | Host (podium) | Only when top teams are tied. Picks unused server word or validates custom `word`. |
| `game:playAgain` | `{}` | Host (podium) | Resets scores/progress/MVPs and returns room to lobby. |
| `room:leave` | `{}` | Any | Leaves room cleanly (passes host immediately if host leaves). |

## Server → Client Events

| Event | Audience | Payload |
|---|---|---|
| `room:state` | Room | Public room snapshot (`pin`, `phase`, `teamCount`, `playersPerTeam`, `roundTimerSec`, `totalWords`, `currentRound`, `isTieBreaker`, `canStart`, `teams`, `roundEndsAt?`, `lastRoundResult?`, `podium?`). **Never** includes unstarted words, `nextLetter`, or any player's letter layout. |
| `room:hostStatus` | Host only | `{ isHost: true, promoted?, settings }` (`settings.wordList` only during `lobby`). |
| `room:hostChanged` | Room | `{ hostPlayerId, hostNickname }` |
| `room:expired` | Room | `{ message }` (after 2 hours idle). |
| `game:roundStart` | Room | `{ roundNumber, totalWords, wordLength, roundEndsAt, roundTimerSec, isTieBreaker }` |
| `game:layout` | Single player only | `{ roundNumber, teamId, layout, progress, wordLength, foundLetters, nextIndex, nextLetter }` |
| `game:teamProgress` | Room | `{ teamId, progress, wordLength, foundLetters, pickedBy, pickedById, letter }` |
| `game:pickWrong` | Picking player only | `{ letter, lockMs: 2000, lockUntil }` |
| `game:roundResult` | Room | `{ roundNumber, totalWords, word, isTieBreaker, reason: "completed"\|"timeout", winnerTeamId, winnerTeamName, winnerTeamColor, scores, mvps, nextRoundInMs, nextRoundAt }` |
| `game:podium` | Room | `{ standings, playerStandings, isTiedTop, tiedTopTeamIds, topScore, mvps, hasPlayedTieBreaker, tieBreakerCount }` (`playerStandings` ranks every player by total correct letters; ties share ranks). |
