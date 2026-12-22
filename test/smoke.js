'use strict';

const assert = require('assert');
const { io: ioClient } = require('socket.io-client');
const { createAppServer } = require('../server/index');
const { DEFAULT_WORDS, TIEBREAKER_WORDS, TIMINGS } = require('../server/constants');
const { types: CHARACTER_TYPES, characters: CHARACTERS } = require('../shared/characters');
const { hasRepeatedLetters, validateWordList } = require('../server/utils');

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function connect(url) {
  return new Promise((resolve, reject) => {
    const s = ioClient(url, { transports: ['websocket'], reconnection: false });
    s.once('connect', () => resolve(s));
    s.once('connect_error', reject);
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

function onceEvent(socket, event, timeoutMs = 4000) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error(`Timed out waiting for ${event}`)), timeoutMs);
    socket.once(event, (data) => {
      clearTimeout(t);
      resolve(data);
    });
  });
}

async function main() {
  // 1. Validate default and tie-breaker word lists
  assert.strictEqual(DEFAULT_WORDS.length, 10, 'Default word list must have 10 words');
  for (const w of [...DEFAULT_WORDS, ...TIEBREAKER_WORDS]) {
    assert.strictEqual(hasRepeatedLetters(w), false, `Word has repeated letters: ${w}`);
    assert.match(w, /^[A-Z]+$/, `Word must be A-Z only: ${w}`);
  }
  assert.strictEqual(validateWordList(['APPLE']).ok, false, 'Must reject repeated letters');
  assert.strictEqual(validateWordList(['CAT', 'DOG']).ok, true, 'Must accept valid words');
  assert.strictEqual(CHARACTER_TYPES.length, 8);
  assert.ok(CHARACTER_TYPES.every((type) => type.variants.length >= 5), 'Every character type needs at least five variants');
  assert.strictEqual(CHARACTERS.length, 40, 'Roster should expose five variants for all eight types');
  assert.strictEqual(CHARACTERS.length, new Set(CHARACTERS).size, 'Character IDs must be unique');

  // Speed up round result transition only inside test? Keep real server defaults and test fast word list.
  const { server, store, close } = createAppServer();
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  const sockets = [];
  const makeClient = async () => {
    const c = await connect(baseUrl);
    sockets.push(c);
    return c;
  };

  try {
    // 2. Check /health endpoint
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.strictEqual(healthRes.status, 200);
    const health = await healthRes.json();
    assert.strictEqual(health.ok, true);
    assert.strictEqual(health.service, 'spell-it-together');
    console.log('✓ /health endpoint works');

    const homeRes = await fetch(`${baseUrl}/`);
    assert.strictEqual(homeRes.status, 200);
    const homeHtml = await homeRes.text();
    assert.match(homeHtml, /\/styles\.css/);
    assert.match(homeHtml, /\/app\.js/);
    assert.match(homeHtml, /\/characters\.js/);
    for (const asset of ['/app.js', '/styles.css', '/characters.js']) {
      const assetRes = await fetch(`${baseUrl}${asset}`);
      assert.strictEqual(assetRes.status, 200, `${asset} must be served`);
    }
    console.log('✓ Frontend app shell and static assets are served');

    // 3. Host creates room (2 teams, 2 players/team, 2 short words, 10s timer)
    const host = await makeClient();
    const badCreate = await emitAck(host, 'room:create', { teamCount: 5, playersPerTeam: 2 });
    assert.strictEqual(badCreate.ok, false);

    const createRes = await emitAck(host, 'room:create', {
      teamCount: 2,
      playersPerTeam: 3,
      roundTimerSec: 10,
      wordList: ['CAT', 'DOG'],
    });
    assert.strictEqual(createRes.ok, true);
    assert.match(createRes.pin, /^\d{6}$/);
    const pin = createRes.pin;
    console.log(`✓ Room created with PIN ${pin}`);

    // 4. Preview team choices, then validate and join
    const p1 = await makeClient();
    const previewRes = await emitAck(p1, 'room:preview', { pin: `${pin.slice(0, 3)} ${pin.slice(3)}` });
    assert.strictEqual(previewRes.ok, true);
    assert.strictEqual(previewRes.teams.length, 2);
    assert.strictEqual(previewRes.teams[0].playerCount, 0);
    assert.strictEqual(JSON.stringify(previewRes).includes('CAT'), false);
    const missingPreview = await emitAck(p1, 'room:preview', { pin: 'bad' });
    assert.strictEqual(missingPreview.ok, false);

    const shortNick = await emitAck(p1, 'room:join', { pin, nickname: 'A' });
    assert.strictEqual(shortNick.ok, false);
    const longNick = await emitAck(p1, 'room:join', { pin, nickname: 'ABCDEFGHIJKLM' });
    assert.strictEqual(longNick.ok, false);

    const j1 = await emitAck(p1, 'room:join', {
      pin: `${pin.slice(0, 3)} ${pin.slice(3)}`,
      nickname: 'Dalin',
      teamId: 0,
      character: 'cat_tiger',
    });
    assert.strictEqual(j1.ok, true);
    assert.strictEqual(j1.player.teamId, 0);
    assert.strictEqual(j1.player.character, 'cat_tiger');

    const p2 = await makeClient();
    const dupNick = await emitAck(p2, 'room:join', { pin, nickname: 'dalin' });
    assert.strictEqual(dupNick.ok, false, 'Duplicate nickname (case-insensitive) must be rejected');

    const j2 = await emitAck(p2, 'room:join', { pin, nickname: 'Soriya', teamId: 1, character: 'robot_bolt' });
    assert.strictEqual(j2.ok, true);
    assert.strictEqual(j2.player.teamId, 1);
    assert.strictEqual(j2.player.character, 'robot_bolt');

    const p3 = await makeClient();
    const j3 = await emitAck(p3, 'room:join', { pin, nickname: 'Sophea', teamId: 0, character: 'dino_rex' });
    assert.strictEqual(j3.ok, true);
    assert.strictEqual(j3.player.teamId, 0);

    // Ensure players never received the unstarted word list
    assert.strictEqual(j1.settings, undefined);
    assert.strictEqual(j1.room.words, undefined);
    assert.strictEqual(j1.room.currentWord, undefined);
    assert.strictEqual(JSON.stringify(j1.room).includes('CAT'), false);
    assert.strictEqual(JSON.stringify(j1.room).includes('DOG'), false);
    console.log('✓ Nickname rules, PIN normalization, team balance & no word leaks verified');

    // 5. Team switching + start validation (every team needs >= 1 player) + full team guard
    const switchRes = await emitAck(p2, 'player:switchTeam', { teamId: 0 });
    assert.strictEqual(switchRes.ok, true);
    const p4 = await makeClient();
    const joinFullTeam = await emitAck(p4, 'room:join', { pin, nickname: 'Extra', teamId: 0 });
    assert.strictEqual(joinFullTeam.ok, false, 'Cannot join a full preferred team');
    const fullCheck = await emitAck(p4, 'room:join', { pin, nickname: 'Extra' });
    assert.strictEqual(fullCheck.ok, true);
    assert.strictEqual(fullCheck.player.teamId, 1, 'Auto-assign should fill empty Team Orange');
    const switchIntoFull = await emitAck(p4, 'player:switchTeam', { teamId: 0 });
    assert.strictEqual(switchIntoFull.ok, false, 'Cannot switch into a full team');
    await emitAck(p4, 'room:leave', {});

    const blockedStart = await emitAck(host, 'game:start', {});
    assert.strictEqual(blockedStart.ok, false, 'Cannot start when Team Orange is empty');

    const switchBack = await emitAck(p2, 'player:switchTeam', { teamId: 1 });
    assert.strictEqual(switchBack.ok, true);
    const characterRes = await emitAck(p2, 'player:chooseCharacter', { character: 'alien_comet' });
    assert.strictEqual(characterRes.ok, true);
    assert.strictEqual(characterRes.player.character, 'alien_comet');
    const invalidCharacter = await emitAck(p2, 'player:chooseCharacter', { character: 'not-a-character' });
    assert.strictEqual(invalidCharacter.ok, false);
    console.log('✓ Team switching, full-team guard and start guard verified');

    // 6. Start game & verify unique per-player layouts on Team Blue (p1 and p3)
    const l1Promise = onceEvent(p1, 'game:layout');
    const l3Promise = onceEvent(p3, 'game:layout');
    const l2Promise = onceEvent(p2, 'game:layout');
    const roundStartPromise = onceEvent(host, 'game:roundStart');

    const startRes = await emitAck(host, 'game:start', {});
    assert.strictEqual(startRes.ok, true);

    const [l1, l3, l2, rs] = await Promise.all([l1Promise, l3Promise, l2Promise, roundStartPromise]);
    assert.strictEqual(l1.layout.length, 26);
    assert.strictEqual(l3.layout.length, 26);
    assert.notDeepStrictEqual(l1.layout, l3.layout, 'Teammates must have distinct shuffled layouts');
    assert.strictEqual(l1.nextLetter, 'C');
    assert.strictEqual(rs.word, undefined, 'roundStart must not leak full word');
    assert.strictEqual(JSON.stringify(rs).includes('CAT'), false);
    const lateCharacterChange = await emitAck(p2, 'player:chooseCharacter', { character: 'robot_bolt' });
    assert.strictEqual(lateCharacterChange.ok, false, 'Characters cannot be changed after game start');
    console.log('✓ Per-player distinct layouts and hidden word verified');

    // 7. Wrong pick locks ONLY picking player for 2s; teammate unaffected
    const wrongPromise = onceEvent(p1, 'game:pickWrong');
    const wrongRes = await emitAck(p1, 'game:pick', { letter: 'Z' });
    assert.strictEqual(wrongRes.ok, true);
    assert.strictEqual(wrongRes.correct, false);
    const wrongEvt = await wrongPromise;
    assert.strictEqual(wrongEvt.lockMs, TIMINGS.WRONG_LOCK_MS);

    await sleep(160);
    const lockedRes = await emitAck(p1, 'game:pick', { letter: 'C' });
    assert.strictEqual(lockedRes.ok, false);
    assert.strictEqual(lockedRes.code, 'LOCKED');

    // Rate limit check on p3
    const firstFast = emitAck(p3, 'game:pick', { letter: 'C' });
    const secondFast = emitAck(p3, 'game:pick', { letter: 'A' });
    const [rFast1, rFast2] = await Promise.all([firstFast, secondFast]);
    assert.strictEqual(rFast1.ok, true);
    assert.strictEqual(rFast1.correct, true);
    assert.strictEqual(rFast2.ok, false);
    assert.strictEqual(rFast2.code, 'RATE_LIMIT');

    // After correct pick 'C', remaining letters should be 25 and re-shuffled
    await sleep(160);
    const nextL1 = onceEvent(p1, 'game:layout');
    const nextL3 = onceEvent(p3, 'game:layout');
    const aRes = await emitAck(p3, 'game:pick', { letter: 'A' });
    assert.strictEqual(aRes.ok, true);
    assert.strictEqual(aRes.correct, true);
    const [l1After, l3After] = await Promise.all([nextL1, nextL3]);
    assert.strictEqual(l1After.layout.length, 24);
    assert.strictEqual(l3After.layout.length, 24);
    assert.strictEqual(l1After.layout.includes('C'), false);
    assert.strictEqual(l1After.layout.includes('A'), false);
    assert.notDeepStrictEqual(l1After.layout, l3After.layout);
    console.log('✓ Wrong-pick isolation, rate limit, letter removal & re-shuffle verified');

    // 8. Invalid events are safely ignored
    const invalidRes = await emitAck(p3, 'game:pick', { letter: '123' });
    assert.strictEqual(invalidRes.ok, false);
    const invalidNull = await emitAck(p3, 'game:pick', null);
    assert.strictEqual(invalidNull.ok, false);
    console.log('✓ Invalid events safely rejected');

    // 9. Complete round 1 ("CAT") -> Team Blue scores 1
    await sleep(160);
    const rr1Promise = onceEvent(host, 'game:roundResult');
    const tRes = await emitAck(p3, 'game:pick', { letter: 'T' });
    assert.strictEqual(tRes.completed, true);
    const rr1 = await rr1Promise;
    assert.strictEqual(rr1.word, 'CAT');
    assert.strictEqual(rr1.winnerTeamId, 0);
    assert.strictEqual(rr1.scores[0].score, 1);
    assert.strictEqual(rr1.mvps[0].nickname, 'Sophea');
    assert.strictEqual(rr1.mvps[0].count, 3);
    console.log('✓ Round win, scoring & MVP verified');

    // 10. Player disconnect + rejoin within 30s
    const oldSocketId = p1.id;
    p1.disconnect();
    await sleep(120);
    const p1Back = await makeClient();
    const rejoinRes = await emitAck(p1Back, 'room:join', { pin, nickname: 'Dalin' });
    assert.strictEqual(rejoinRes.ok, true);
    assert.strictEqual(rejoinRes.rejoined, true);
    assert.notStrictEqual(p1Back.id, oldSocketId);
    assert.strictEqual(rejoinRes.player.teamId, 0);
    console.log('✓ Disconnect slot reservation & rejoin verified');

    // 11. Wait for round 2 ("DOG"), let Team Orange win -> 1-1 tie -> podium -> tie-breaker!
    const r2Start = onceEvent(p2, 'game:layout', 7000);
    await r2Start;
    await emitAck(p2, 'game:pick', { letter: 'D' });
    await sleep(160);
    await emitAck(p2, 'game:pick', { letter: 'O' });
    await sleep(160);
    const rr2Promise = onceEvent(host, 'game:roundResult');
    await emitAck(p2, 'game:pick', { letter: 'G' });
    const rr2 = await rr2Promise;
    assert.strictEqual(rr2.winnerTeamId, 1);
    assert.strictEqual(rr2.scores[0].score, 1);
    assert.strictEqual(rr2.scores[1].score, 1);

    const podium = await onceEvent(host, 'game:podium', 7000);
    assert.strictEqual(podium.isTiedTop, true);
    assert.strictEqual(podium.standings[0].rank, 1);
    assert.strictEqual(podium.standings[1].rank, 1);
    assert.strictEqual(podium.playerStandings.length, 3);
    assert.strictEqual(podium.playerStandings[0].nickname, 'Sophea');
    assert.strictEqual(podium.playerStandings[0].lettersFound, 3);
    assert.strictEqual(podium.playerStandings[1].rank, 1);
    console.log('✓ Podium & tie detection verified');

    // 12. Start tie-breaker word
    const tbStart = onceEvent(p2, 'game:layout');
    const tbRes = await emitAck(host, 'game:tieBreaker', { word: 'WIN' });
    assert.strictEqual(tbRes.ok, true);
    const tbLayout = await tbStart;
    assert.strictEqual(tbLayout.wordLength, 3);
    assert.strictEqual(tbLayout.nextLetter, 'W');

    // Finish tie-breaker
    await emitAck(p2, 'game:pick', { letter: 'W' });
    await sleep(160);
    await emitAck(p2, 'game:pick', { letter: 'I' });
    await sleep(160);
    const tbResultP = onceEvent(host, 'game:roundResult');
    await emitAck(p2, 'game:pick', { letter: 'N' });
    const tbResult = await tbResultP;
    assert.strictEqual(tbResult.isTieBreaker, true);
    assert.strictEqual(tbResult.winnerTeamId, 1);

    const finalPodium = await onceEvent(host, 'game:podium', 7000);
    assert.strictEqual(finalPodium.isTiedTop, false);
    assert.strictEqual(finalPodium.standings[0].id, 1);
    assert.strictEqual(finalPodium.playerStandings[0].nickname, 'Soriya');
    assert.strictEqual(finalPodium.playerStandings[0].lettersFound, 6);
    console.log('✓ Tie-breaker round verified');

    // 13. Play again resets to lobby
    const playAgainRes = await emitAck(host, 'game:playAgain', {});
    assert.strictEqual(playAgainRes.ok, true);
    assert.strictEqual(playAgainRes.room.phase, 'lobby');
    assert.strictEqual(playAgainRes.room.teams[0].score, 0);
    assert.strictEqual(playAgainRes.room.teams[1].score, 0);
    console.log('✓ Play again reset verified');

    // 14. Host migration when host leaves
    const hostChangedP = onceEvent(p2, 'room:hostChanged');
    await emitAck(host, 'room:leave', {});
    const hostChanged = await hostChangedP;
    assert.ok(hostChanged.hostPlayerId);
    console.log(`✓ Host migrated to ${hostChanged.hostNickname}`);

    // 15. Room idle cleanup test (2 hours TTL)
    const room = store.getRoom(pin);
    room.lastActivityAt = Date.now() - (2 * 60 * 60 * 1000 + 1000);
    let expiredFired = false;
    store.sweepExpired(() => { expiredFired = true; });
    assert.strictEqual(expiredFired, true);
    assert.strictEqual(store.getRoom(pin), null);
    console.log('✓ 2-hour room inactivity cleanup verified');

    console.log('\nALL STEP 1 SMOKE TESTS PASSED');
  } finally {
    for (const s of sockets) {
      if (s.connected) s.disconnect();
    }
    await close();
  }
}

main().catch((err) => {
  console.error('Smoke test FAILED:', err);
  process.exit(1);
});
