'use strict';

const socket = io();
const DEFAULT_WORDS = ['CAT', 'LOVE', 'STAR', 'CLOUD', 'OCEAN', 'BRIGHT', 'PLANET', 'GARDEN', 'MONKEY', 'DOLPHIN'];
const HOST_STORAGE_KEY = 'spellTogetherHost';
const PLAYER_STORAGE_KEY = 'spellTogetherPlayer';
const { types: CHARACTER_TYPES, variants: CHARACTER_VARIANTS, characters: CHARACTERS } = window.SPELL_CHARACTER_ROSTER;
const DEFAULT_CHARACTER = CHARACTERS[0];

const state = {
  homeMode: 'create',
  room: null,
  settings: null,
  isHost: false,
  player: null,
  layout: [],
  nextLetter: null,
  lockUntil: 0,
  roundEndsAt: null,
  result: null,
  podium: null,
  notice: '',
  noticeIsError: false,
  lastWrongLetter: '',
  reconnectAttempt: '',
  characterChoice: DEFAULT_CHARACTER,
  characterTypeChoice: 'slime',
  joinDraft: null,
  joinPreview: null,
  joinTeamChoice: null,
  joinError: '',
};

const screen = document.getElementById('screen');
const notice = document.getElementById('notice');
const connectionStatus = document.getElementById('connection-status');
const TEAM_COLORS = ['#60A5FA', '#FB923C', '#4ADE80', '#F472B6'];
let mascotId = 0;

function escapeHtml(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}

function safeColor(value) {
  return /^#[0-9a-f]{6}$/i.test(value || '') ? value : '#a78bfa';
}

function showNotice(message, isError = false) {
  state.notice = message || '';
  state.noticeIsError = isError;
  notice.textContent = state.notice;
  notice.classList.toggle('is-visible', Boolean(state.notice));
  notice.classList.toggle('is-error', Boolean(state.notice && isError));
}

function setConnectionStatus(connected) {
  connectionStatus.classList.toggle('is-connected', connected);
  connectionStatus.classList.toggle('is-offline', !connected);
  connectionStatus.innerHTML = `<span class="status-dot"></span>${connected ? 'Connected' : 'Reconnecting'}`;
}

function emitAck(eventName, payload) {
  return new Promise((resolve) => {
    socket.emit(eventName, payload, (response) => resolve(response || { ok: false, error: 'No response from server.' }));
  });
}

function defaultRoomState(response, isHost) {
  state.room = response.room;
  state.isHost = Boolean(isHost);
  state.settings = response.settings || state.settings;
  state.player = response.player || null;
  state.layout = state.player && state.player.layout ? state.player.layout.slice() : [];
  state.nextLetter = state.player && state.player.teamProgress ? state.player.teamProgress.nextLetter : null;
  state.roundEndsAt = response.room && response.room.roundEndsAt ? response.room.roundEndsAt : null;
  state.result = response.room && response.room.lastRoundResult ? response.room.lastRoundResult : null;
  state.podium = response.room && response.room.podium ? response.room.podium : null;
}

function getHostSaved() {
  try { return JSON.parse(sessionStorage.getItem(HOST_STORAGE_KEY) || 'null'); } catch (_err) { return null; }
}

function getPlayerSaved() {
  try { return JSON.parse(sessionStorage.getItem(PLAYER_STORAGE_KEY) || 'null'); } catch (_err) { return null; }
}

function clearSavedRoom() {
  sessionStorage.removeItem(HOST_STORAGE_KEY);
  sessionStorage.removeItem(PLAYER_STORAGE_KEY);
}

function characterSvg(character, color) {
  const variant = CHARACTER_VARIANTS[character];
  const species = variant ? variant.typeId : character;
  const fill = safeColor(variant ? variant.color : color);
  const gradientId = `mascot-gradient-${++mascotId}`;
  const outline = 'stroke="#21183e" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"';
  const eye = (x, y, pupilX) => `<ellipse cx="${x}" cy="${y}" rx="9" ry="11" fill="#fff" ${outline}/><ellipse cx="${pupilX}" cy="${y + 1}" rx="4" ry="6" fill="#21183e"/><circle cx="${pupilX + 1}" cy="${y - 2}" r="1.7" fill="#fff"/>`;
  const shapes = {
    slime: `<path d="M15 65c0-21 12-39 33-39s33 18 33 39c0 12-8 19-21 19H36c-13 0-21-7-21-19Z" fill="url(#${gradientId})" ${outline}/><path d="M29 30c6-7 14-10 22-10" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".6"/>${eye(36, 52, 38)}${eye(60, 52, 62)}<circle cx="27" cy="66" r="5" fill="#ff91a4" opacity=".8"/><circle cx="69" cy="66" r="5" fill="#ff91a4" opacity=".8"/><path d="M41 68q7 9 14 0" fill="none" ${outline}/><circle cx="48" cy="15" r="6" fill="#fff" opacity=".75"/><circle cx="48" cy="15" r="3" fill="${fill}"/>`,
    cat: `<path d="m17 39 2-24 19 13h20l19-13 2 24c8 7 11 17 8 29-3 14-15 20-35 20S20 82 17 68c-3-12 0-22 8-29Z" fill="url(#${gradientId})" ${outline}/><path d="m25 25 2 20 15-12Zm46 0-2 20-15-12Z" fill="#ffd7e4" ${outline}/>${eye(36, 53, 38)}${eye(60, 53, 62)}<path d="m43 68 5 4 5-4-5-4Z" fill="#f57b99" ${outline}/><path d="M48 72q-4 8-11 3m11-3q4 8 11 3M25 67l12 2m-11 4 10-1m35-5-12 2m11 4-10-1" fill="none" ${outline}/><circle cx="29" cy="65" r="4" fill="#ff91a4" opacity=".8"/><circle cx="67" cy="65" r="4" fill="#ff91a4" opacity=".8"/>`,
    robot: `<path d="M48 15V8m-8 1h16" fill="none" ${outline}/><circle cx="48" cy="7" r="5" fill="#fde047" ${outline}/><rect x="17" y="22" width="62" height="60" rx="19" fill="url(#${gradientId})" ${outline}/><rect x="25" y="32" width="46" height="36" rx="13" fill="#fff" opacity=".88" ${outline}/>${eye(39, 48, 40)}${eye(57, 48, 58)}<path d="M41 61q7 6 14 0" fill="none" ${outline}/><circle cx="29" cy="73" r="4" fill="#fb7185"/><circle cx="67" cy="73" r="4" fill="#fde047"/><path d="m48 73 4 3-4 3-4-3Z" fill="#7c3aed"/>`,
    ghost: `<path d="M17 78V43c0-20 12-33 31-33s31 13 31 33v35L66 69l-18 13-18-13Z" fill="url(#${gradientId})" ${outline}/><path d="M27 27c6-8 13-12 21-12" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".7"/>${eye(37, 45, 39)}${eye(59, 45, 61)}<ellipse cx="48" cy="63" rx="6" ry="7" fill="#21183e"/><path d="M44 76q4 3 8 0" fill="none" stroke="#fff" stroke-width="3" stroke-linecap="round"/><circle cx="25" cy="57" r="3" fill="#ff91a4"/><circle cx="71" cy="57" r="3" fill="#ff91a4"/><path d="m76 17 2 5 5 2-5 2-2 5-2-5-5-2 5-2Z" fill="#fde047" ${outline}/>`,
    alien: `<path d="M48 12V6m-7 5 7 6 7-6" fill="none" ${outline}/><path d="M13 50c0-25 14-39 35-39s35 14 35 39c0 22-14 36-35 36S13 72 13 50Z" fill="url(#${gradientId})" ${outline}/><path d="M28 34c6-7 13-10 21-10" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round" opacity=".65"/><ellipse cx="36" cy="49" rx="8" ry="13" fill="#21183e"/><ellipse cx="60" cy="49" rx="8" ry="13" fill="#21183e"/><ellipse cx="34" cy="45" rx="3" ry="5" fill="#fff"/><ellipse cx="58" cy="45" rx="3" ry="5" fill="#fff"/><path d="M40 68q8 8 16 0" fill="none" ${outline}/><circle cx="24" cy="62" r="4" fill="#ff91a4"/><circle cx="72" cy="62" r="4" fill="#ff91a4"/><circle cx="48" cy="78" r="3" fill="#fde047"/>`,
    dino: `<path d="m16 54 8-28 12 11 9-21 12 21 17-5 7 20-7 21-16 12H39L27 74Z" fill="url(#${gradientId})" ${outline}/><path d="m24 37 9 8-10 1Zm16-12 8 12-13-3Zm16 11 8 7-12 1Z" fill="#fde047" ${outline}/><path d="M31 70c9 7 24 8 34 0" fill="#fff" opacity=".3" ${outline}/>${eye(56, 49, 58)}<circle cx="39" cy="59" r="3" fill="#21183e"/><path d="M54 68q8 5 14-1" fill="none" ${outline}/><path d="m71 56 6 2-5 3" fill="#21183e"/>`,
    bunny: `<path d="M31 43C15 14 18 4 29 9c9 4 15 21 19 31 4-11 11-27 20-31 11-5 14 5-2 34" fill="url(#${gradientId})" ${outline}/><path d="M29 17c3 2 8 11 12 22m26-21c-4 4-8 12-11 21" fill="none" stroke="#ffd7e4" stroke-width="7" stroke-linecap="round"/><ellipse cx="48" cy="59" rx="33" ry="28" fill="url(#${gradientId})" ${outline}/>${eye(36, 54, 38)}${eye(60, 54, 62)}<ellipse cx="48" cy="68" rx="5" ry="4" fill="#f57b99" ${outline}/><path d="M48 71v5m0 0q-5 7-10 0m10 0q5 7 10 0" fill="none" ${outline}/><circle cx="27" cy="67" r="4" fill="#ff91a4"/><circle cx="69" cy="67" r="4" fill="#ff91a4"/>`,
    monster: `<path d="M19 33 12 20l19 5c10-7 24-7 34 0l19-5-7 18c5 8 5 20 1 29-6 12-18 17-30 17S24 79 18 67c-4-9-4-24 1-34Z" fill="url(#${gradientId})" ${outline}/><path d="m18 27-4-3m68 3 4-3" stroke="#fff" stroke-width="5" stroke-linecap="round"/><ellipse cx="48" cy="47" rx="17" ry="19" fill="#fff" ${outline}/><ellipse cx="52" cy="47" rx="7" ry="9" fill="#21183e"/><circle cx="55" cy="43" r="3" fill="#fff"/><path d="M33 67q15 16 30 0" fill="#fff" ${outline}/><path d="m43 69 5 8 5-8" fill="#ff91a4" ${outline}/><circle cx="27" cy="59" r="4" fill="#ff91a4"/><circle cx="69" cy="59" r="4" fill="#ff91a4"/>`,
  };
  const badge = variant ? `<g class="avatar-badge"><circle cx="75" cy="23" r="11" fill="#21183e" stroke="#fff" stroke-width="2"/><text x="75" y="27" fill="${fill}" text-anchor="middle" font-size="11" font-weight="900">${escapeHtml(variant.mark)}</text></g>` : '';
  return `<span class="avatar avatar-${shapes[species] ? species : 'slime'}" aria-hidden="true"><svg class="mascot-svg" viewBox="0 0 96 96" focusable="false" aria-hidden="true"><defs><linearGradient id="${gradientId}" x1="0" y1="0" x2=".8" y2="1"><stop offset="0" stop-color="#fff" stop-opacity=".48"/><stop offset=".38" stop-color="${fill}"/><stop offset="1" stop-color="${fill}" stop-opacity=".88"/></linearGradient></defs><ellipse cx="48" cy="87" rx="25" ry="5" fill="#08051b" opacity=".2"/>${shapes[species] || shapes.slime}${badge}</svg></span>`;
}

function renderCharacterVariants(typeId, selected, lobby = false) {
  const type = CHARACTER_TYPES.find((item) => item.id === typeId) || CHARACTER_TYPES[0];
  const attribute = lobby ? 'data-lobby-character-choice' : 'data-character-choice';
  return type.variants.map((variant) => {
    const isSelected = variant.id === selected;
    return `<button class="character-choice ${isSelected ? 'is-selected' : ''}" type="button" ${attribute}="${variant.id}" aria-pressed="${isSelected}" style="--character-color:${safeColor(variant.color)}">${characterSvg(variant.id)}<span>${escapeHtml(variant.name)}</span></button>`;
  }).join('');
}

function renderCharacterPicker(selected, lobby = false) {
  const selectedVariant = CHARACTER_VARIANTS[selected] || CHARACTER_VARIANTS[DEFAULT_CHARACTER];
  const typeId = state.characterTypeChoice || selectedVariant.typeId;
  const typeTabs = CHARACTER_TYPES.map((type) => {
    const isSelected = type.id === typeId;
    const sample = type.variants[0];
    return `<button class="character-type-choice ${isSelected ? 'is-selected' : ''}" type="button" data-character-type-choice="${type.id}" aria-pressed="${isSelected}" title="${type.name}">${characterSvg(sample.id)}<span>${type.name}</span></button>`;
  }).join('');
  return `<div class="character-picker" data-character-picker="${lobby ? 'lobby' : 'join'}" role="group" aria-label="Choose a character type"><div class="character-type-tabs">${typeTabs}</div><div class="character-options" role="group" aria-label="Character variants">${renderCharacterVariants(typeId, selected, lobby)}</div></div>`;
}

function bindCharacterPicker(picker, onSelect) {
  const lobby = picker.dataset.characterPicker === 'lobby';
  const variantAttribute = lobby ? 'data-lobby-character-choice' : 'data-character-choice';
  const bindVariants = () => {
    for (const button of picker.querySelectorAll(`[${variantAttribute}]`)) {
      button.addEventListener('click', () => {
        const character = button.getAttribute(variantAttribute);
        onSelect(character);
      });
    }
  };
  for (const button of picker.querySelectorAll('[data-character-type-choice]')) {
    button.addEventListener('click', () => {
      state.characterTypeChoice = button.dataset.characterTypeChoice;
      for (const typeButton of picker.querySelectorAll('[data-character-type-choice]')) {
        const selected = typeButton === button;
        typeButton.classList.toggle('is-selected', selected);
        typeButton.setAttribute('aria-pressed', String(selected));
      }
      picker.querySelector('.character-options').innerHTML =
        renderCharacterVariants(state.characterTypeChoice, state.characterChoice, lobby);
      bindVariants();
    });
  }
  bindVariants();
}

function renderHome() {
  const isCreate = state.homeMode === 'create';
  screen.innerHTML = `
    <section class="setup-layout screen-enter">
      <div class="setup-copy">
        <p class="eyebrow">Real-time team spelling</p>
        <h1>Spell it<br><span>together.</span></h1>
        <p>${isCreate ? 'Pick the number of teams and players per team. Then invite everyone with your room PIN.' : 'Enter the PIN from your host and choose a nickname to join the game.'}</p>
        <div class="hero-chips"><span class="chip">Play from any device</span><span class="chip">2–4 teams</span></div>
        <div class="mascot-showcase" aria-hidden="true">
          ${characterSvg('slime_comet')}
          ${characterSvg('cat_galaxy')}
          ${characterSvg('dino_spike')}
          ${characterSvg('monster_gloop')}
        </div>
      </div>
      <section class="card setup-card">
        <div class="mode-switch" role="group" aria-label="Choose room action">
          <button class="mode-button ${isCreate ? 'is-selected' : ''}" type="button" data-home-mode="create" aria-pressed="${isCreate}">Create room</button>
          <button class="mode-button ${!isCreate ? 'is-selected' : ''}" type="button" data-home-mode="join" aria-pressed="${!isCreate}">Join room</button>
        </div>
        ${isCreate ? `
          <h2>Create a room</h2>
          <p class="setup-intro">Choose the teams and get your PIN.</p>
          <form id="create-form">
            <div class="field">
              <span class="field-label">Number of teams</span>
              <div class="choice-row" role="group" aria-label="Number of teams">
                ${[2, 3, 4].map((n) => `<button class="choice-pill ${n === 2 ? 'is-selected' : ''}" type="button" data-team-count-choice="${n}" aria-pressed="${n === 2}">${n} teams</button>`).join('')}
              </div>
              <input id="team-count" name="teamCount" type="hidden" value="2">
            </div>
            <div class="field">
              <span class="field-label">Players per team</span>
              <div class="choice-grid" role="group" aria-label="Players per team">
                ${Array.from({ length: 10 }, (_, i) => `<button class="choice-pill ${i === 4 ? 'is-selected' : ''}" type="button" data-player-count-choice="${i + 1}" aria-pressed="${i === 4}">${i + 1}v${i + 1}</button>`).join('')}
              </div>
              <input id="players-count" name="playersPerTeam" type="hidden" value="5">
            </div>
            <div class="setup-summary" id="create-summary" aria-live="polite">2 teams: 5v5 · 10 players needed</div>
            <div class="field-row setup-options">
              <div class="field"><label for="create-timer">Time per word</label><select id="create-timer" name="roundTimerSec">${[10, 15, 20, 30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${n === 30 ? 'selected' : ''}>${n} sec</option>`).join('')}</select></div>
              <div class="setup-stats"><span>Word list</span><strong>10 words</strong><small>Unique letters · editable</small></div>
            </div>
            <details class="word-editor">
              <summary>Edit word list</summary>
              <div class="field"><label for="create-words">One word per line</label><textarea id="create-words" name="wordList" spellcheck="false">${DEFAULT_WORDS.join('\n')}</textarea><small>2–12 letters · A–Z only · no repeated letters</small></div>
            </details>
            <button class="btn btn-block" type="submit">Create room and get PIN <span aria-hidden="true">→</span></button>
            <p id="create-error" class="error-message" aria-live="polite"></p>
          </form>
        ` : `
          <h2>Join the game room</h2>
          <p class="setup-intro">Enter the PIN from your host.</p>
          <form id="join-form">
            <div class="field"><label for="join-pin">Room PIN</label><input id="join-pin" name="pin" inputmode="numeric" autocomplete="one-time-code" maxlength="7" value="${escapeHtml(state.joinDraft ? state.joinDraft.pin : '')}" placeholder="e.g. 482 913" required></div>
            <div class="field"><label for="join-nickname">Nickname</label><input id="join-nickname" name="nickname" minlength="2" maxlength="12" autocomplete="nickname" value="${escapeHtml(state.joinDraft ? state.joinDraft.nickname : '')}" placeholder="2–12 characters" required></div>
            <button class="btn btn-block" type="submit">Choose team &amp; character <span aria-hidden="true">→</span></button>
            <p id="join-error" class="error-message" aria-live="polite"></p>
          </form>
          <p class="setup-footnote">Play from any device, anywhere.</p>
        `}
      </section>
    </section>
    ${state.joinPreview ? renderJoinDialog() : ''}`;

  for (const button of screen.querySelectorAll('[data-home-mode]')) {
    button.addEventListener('click', () => {
      state.homeMode = button.dataset.homeMode;
      render();
    });
  }
  for (const button of screen.querySelectorAll('[data-team-count-choice]')) {
    button.addEventListener('click', () => {
      screen.querySelectorAll('[data-team-count-choice]').forEach((choice) => {
        const selected = choice === button;
        choice.classList.toggle('is-selected', selected);
        choice.setAttribute('aria-pressed', String(selected));
      });
      document.getElementById('team-count').value = button.dataset.teamCountChoice;
      updateCreateSummary();
    });
  }
  for (const button of screen.querySelectorAll('[data-player-count-choice]')) {
    button.addEventListener('click', () => {
      screen.querySelectorAll('[data-player-count-choice]').forEach((choice) => {
        const selected = choice === button;
        choice.classList.toggle('is-selected', selected);
        choice.setAttribute('aria-pressed', String(selected));
      });
      document.getElementById('players-count').value = button.dataset.playerCountChoice;
      updateCreateSummary();
    });
  }
  const createForm = document.getElementById('create-form');
  if (createForm) createForm.addEventListener('submit', createRoom);
  const joinForm = document.getElementById('join-form');
  if (joinForm) {
    joinForm.addEventListener('submit', previewJoin);
    document.getElementById('join-pin').addEventListener('input', (event) => {
      event.target.value = event.target.value.replace(/\D/g, '').slice(0, 6);
    });
  }
  if (state.joinPreview) bindJoinDialog();
}

function renderJoinDialog() {
  const preview = state.joinPreview;
  const teams = preview.teams.map((team) => {
    const full = team.playerCount >= team.maxPlayers;
    const selected = team.id === state.joinTeamChoice;
    return `<button class="join-team-choice ${selected ? 'is-selected' : ''}" type="button" data-join-team-choice="${team.id}" aria-pressed="${selected}" ${full ? 'disabled' : ''} style="--team-color:${safeColor(team.color)}"><span class="team-choice-name"><i></i><strong>${escapeHtml(team.name)}</strong></span><span class="team-choice-capacity">${full ? 'Team full' : `${team.playerCount} / ${team.maxPlayers} players`}</span>${selected ? '<span class="team-choice-check" aria-hidden="true">✓</span>' : ''}</button>`;
  }).join('');
  const character = CHARACTER_VARIANTS[state.characterChoice] || CHARACTER_VARIANTS[DEFAULT_CHARACTER];
  const openTeams = preview.teams.some((team) => team.playerCount < team.maxPlayers);
  return `<div class="join-modal-backdrop" data-join-backdrop>
    <section class="join-modal screen-enter" role="dialog" aria-modal="true" aria-labelledby="join-modal-title" aria-describedby="join-modal-description">
      <header class="join-modal-header"><div><span class="modal-kicker">PLAYER SETUP · ROOM ${escapeHtml(preview.pin)}</span><h2 id="join-modal-title">Choose your side</h2></div><button class="modal-close" type="button" data-close-join aria-label="Close player setup">×</button></header>
      <p id="join-modal-description" class="join-modal-intro">Pick your team, then find a mascot that fits your style.</p>
      <div class="join-step-heading"><span class="step-number">1</span><div><strong>Choose your team</strong><small>Switch teams later from the lobby.</small></div></div>
      <div class="join-team-choices">${teams}</div>
      <div class="join-step-heading character-step-heading"><span class="step-number">2</span><div><strong>Choose your character</strong><small>8 species · 5 styles in every species.</small></div></div>
      <div class="join-character-picker">${renderCharacterPicker(state.characterChoice)}</div>
      <p class="join-picked-character">Selected: <strong id="join-picked-character">${escapeHtml(`${character.typeName} · ${character.name}`)}</strong></p>
      <p id="join-confirm-error" class="error-message" aria-live="polite">${escapeHtml(state.joinError)}</p>
      ${openTeams ? '' : '<p class="room-full-note">This room is full. Ask the host for an open slot.</p>'}
      <div class="join-modal-actions"><button id="confirm-join" class="btn btn-block" type="button" ${state.joinTeamChoice === null || !openTeams ? 'disabled' : ''}>Join the game <span aria-hidden="true">→</span></button><button class="text-button" type="button" data-close-join>Back</button></div>
    </section>
  </div>`;
}

function bindJoinDialog() {
  const backdrop = screen.querySelector('[data-join-backdrop]');
  document.body.classList.add('has-join-modal');
  document.documentElement.classList.add('has-join-modal');
  window.scrollTo(0, 0);
  const closeButtons = screen.querySelectorAll('[data-close-join]');
  const closeDialog = () => {
    state.joinPreview = null;
    state.joinTeamChoice = null;
    state.joinError = '';
    document.body.classList.remove('has-join-modal');
    document.documentElement.classList.remove('has-join-modal');
    document.removeEventListener('keydown', closeJoinDialogOnEscape);
    render();
  };
  for (const button of closeButtons) button.addEventListener('click', closeDialog);
  backdrop.addEventListener('click', (event) => {
    if (event.target === backdrop) closeDialog();
  });
  document.removeEventListener('keydown', closeJoinDialogOnEscape);
  document.addEventListener('keydown', closeJoinDialogOnEscape);

  for (const button of screen.querySelectorAll('[data-join-team-choice]')) {
    button.addEventListener('click', () => {
      state.joinTeamChoice = Number(button.dataset.joinTeamChoice);
      for (const choice of screen.querySelectorAll('[data-join-team-choice]')) {
        const selected = choice === button;
        choice.classList.toggle('is-selected', selected);
        choice.setAttribute('aria-pressed', String(selected));
        const check = choice.querySelector('.team-choice-check');
        if (selected && !check) choice.insertAdjacentHTML('beforeend', '<span class="team-choice-check" aria-hidden="true">✓</span>');
        else if (!selected && check) check.remove();
      }
      document.getElementById('confirm-join').disabled = false;
    });
  }

  const picker = screen.querySelector('[data-character-picker="join"]');
  bindCharacterPicker(picker, (characterId) => {
    state.characterChoice = characterId;
    const variant = CHARACTER_VARIANTS[characterId];
    document.getElementById('join-picked-character').textContent = `${variant.typeName} · ${variant.name}`;
    for (const button of picker.querySelectorAll('[data-character-choice]')) {
      const selected = button.dataset.characterChoice === characterId;
      button.classList.toggle('is-selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
  });
  document.getElementById('confirm-join').addEventListener('click', completeJoin);
  const firstTeam = screen.querySelector('[data-join-team-choice]:not(:disabled)');
  (firstTeam || screen.querySelector('[data-close-join]')).focus({ preventScroll: true });
}

function closeJoinDialogOnEscape(event) {
  if (event.key !== 'Escape' || !state.joinPreview) return;
  state.joinPreview = null;
  state.joinTeamChoice = null;
  state.joinError = '';
  document.body.classList.remove('has-join-modal');
  document.documentElement.classList.remove('has-join-modal');
  document.removeEventListener('keydown', closeJoinDialogOnEscape);
  render();
}

function updateCreateSummary() {
  const teams = Number(document.getElementById('team-count').value);
  const players = Number(document.getElementById('players-count').value);
  const total = teams * players;
  document.getElementById('create-summary').textContent =
    `${teams} teams: ${Array(teams).fill(players).join('v')} · ${total} players needed`;
}

function renderSlots(team) {
  const slots = [];
  for (const player of team.members) {
    slots.push(`<div class="player-slot ${player.connected ? '' : 'disconnected'}">${characterSvg(player.character, team.color)}<span class="player-name">${escapeHtml(player.nickname)}</span>${player.isHost ? '<span class="host-tag">Host</span>' : ''}${!player.connected ? '<span class="offline-tag">Away</span>' : ''}</div>`);
  }
  for (let i = team.playerCount; i < team.maxPlayers; i++) {
    slots.push('<div class="player-slot empty">Open player slot</div>');
  }
  return slots.join('');
}

function renderTeamCard(team, lobby = false) {
  const color = safeColor(team.color);
  return `<article class="team-card" style="--team-color:${color}">
    <div class="team-head"><div class="team-name"><span class="team-dot"></span>${escapeHtml(team.name)}</div><span class="slot-count">${team.playerCount}/${team.maxPlayers}${lobby ? ' players' : ` · ${team.score} pts`}</span></div>
    ${lobby
      ? `<div class="slots">${renderSlots(team)}</div>`
      : `<div class="progress-track" role="progressbar" aria-label="${escapeHtml(team.name)} progress" aria-valuemin="0" aria-valuemax="${team.wordLength || 0}" aria-valuenow="${team.progress || 0}"><div class="progress-fill" style="width:${team.wordLength ? Math.min(100, (team.progress / team.wordLength) * 100) : 0}%"></div></div><div class="progress-label"><span>${team.progress || 0} of ${team.wordLength || 0} letters</span><span class="last-picker">${escapeHtml(team.lastPicker || '')}</span></div>`}
  </article>`;
}

function renderLobby() {
  const room = state.room;
  const ownTeam = state.player ? state.player.teamId : -1;
  if (state.player) {
    const selectedCharacter = CHARACTER_VARIANTS[state.player.character];
    if (selectedCharacter) {
      state.characterChoice = state.player.character;
      state.characterTypeChoice = selectedCharacter.typeId;
    }
  }
  const playerCount = room.teams.reduce((sum, team) => sum + team.playerCount, 0);
  const settings = state.settings || {};
  const hostControls = state.isHost ? `
    <section class="panel">
      <h2>Game settings</h2>
      <p class="small">Choose how long each word lasts and edit the word list. Every word must use unique A–Z letters.</p>
      <div class="field"><label for="lobby-timer">Seconds per word</label><select id="lobby-timer">${[10, 15, 20, 30, 45, 60, 90, 120].map((n) => `<option value="${n}" ${Number(settings.roundTimerSec) === n ? 'selected' : ''}>${n} seconds</option>`).join('')}</select></div>
      <div class="field"><label for="lobby-words">Words (${settings.wordCount || 0})</label><textarea id="lobby-words" spellcheck="false" aria-describedby="word-hint">${escapeHtml((settings.wordList || DEFAULT_WORDS).join('\n'))}</textarea><small id="word-hint">One word per line · 2–12 letters · no repeated letters</small></div>
      <button id="save-settings" class="btn btn-secondary btn-block" type="button">Save game settings</button>
      <div class="lobby-actions"><button id="start-game" class="btn btn-block" type="button" ${room.canStart ? '' : 'disabled'}>Start the game <span aria-hidden="true">→</span></button><span class="hint center">${room.canStart ? 'All teams are ready!' : 'At least one player must join every team.'}</span></div>
    </section>` : `
    <section class="panel">
      <h2>Waiting for the host</h2>
      <p>You're in! Pick a team with an open slot, then get ready to spell together.</p>
      <div class="settings-summary"><span class="chip">${room.roundTimerSec}s per word</span><span class="chip">${room.totalWords} words</span></div>
    </section>`;

  const playerControls = state.player ? `
    <section class="panel">
      <h3>Make it yours</h3>
      <p class="small">Change your team or character any time before the game begins.</p>
      ${renderTeamPicker(ownTeam)}
      <div class="field"><span class="field-label">Your character</span>${renderCharacterPicker(state.player.character, true)}</div>
    </section>` : '';

  screen.innerHTML = `
    <section class="screen-enter">
      <div class="room-topline">
        <div><p class="eyebrow">${state.isHost ? 'Big-screen lobby' : 'You made it!'}</p><h1 style="font-size:clamp(1.7rem,4vw,2.7rem);margin:0">Lobby</h1></div>
        <div class="room-pin" aria-label="Room PIN ${escapeHtml(room.pin)}"><span>ROOM PIN</span><strong>${escapeHtml(room.pin)}</strong></div>
      </div>
      <div class="lobby-layout">
        <section>
          <div class="settings-summary"><span class="chip">${room.teamCount} teams</span><span class="chip">${room.playersPerTeam} slots each</span><span class="chip">${playerCount} joined</span></div>
          <div class="lobby-teams">${room.teams.map((team) => renderTeamCard(team, true)).join('')}</div>
          <p class="hint center" style="margin-top:16px">Share the PIN with your players to fill the teams.</p>
        </section>
        <aside>
          ${hostControls}
          ${playerControls}
          <button id="leave-room" class="text-button" type="button">Leave room</button>
        </aside>
      </div>
    </section>`;

  const saveButton = document.getElementById('save-settings');
  if (saveButton) saveButton.addEventListener('click', saveSettings);
  const startButton = document.getElementById('start-game');
  if (startButton) startButton.addEventListener('click', startGame);
  const leaveButton = document.getElementById('leave-room');
  if (leaveButton) leaveButton.addEventListener('click', leaveRoom);
  for (const select of screen.querySelectorAll('[data-team-choice]')) {
    select.addEventListener('change', switchTeam);
  }
  const characterPicker = screen.querySelector('[data-character-picker="lobby"]');
  if (characterPicker) bindCharacterPicker(characterPicker, chooseCharacter);
}

function renderTeamPicker(ownTeam) {
  if (!state.player) return '';
  const choices = state.room.teams.map((team) => {
    const full = team.playerCount >= team.maxPlayers && team.id !== ownTeam;
    return `<option value="${team.id}" ${team.id === ownTeam ? 'selected' : ''} ${full ? 'disabled' : ''}>${escapeHtml(team.shortName)} · ${team.playerCount}/${team.maxPlayers}${full ? ' (full)' : ''}</option>`;
  }).join('');
  return `<div class="field"><label for="team-choice">Switch to team</label><select id="team-choice" data-team-choice ${state.room.phase !== 'lobby' ? 'disabled' : ''}>${choices}</select></div>`;
}

async function chooseCharacter(character) {
  const response = await emitAck('player:chooseCharacter', { character });
  if (!response.ok) {
    showNotice(response.error, true);
    return;
  }
  state.player = response.player;
  state.room = response.room;
  state.characterChoice = response.player.character;
  state.characterTypeChoice = (CHARACTER_VARIANTS[response.player.character] || CHARACTER_VARIANTS[DEFAULT_CHARACTER]).typeId;
  showNotice('Character changed! Looking good.');
  render();
}

function renderGame() {
  const room = state.room;
  const ownTeam = state.player ? room.teams[state.player.teamId] : null;
  const progressTeam = ownTeam || room.teams[0];
  const wordLength = (state.player && state.player.teamProgress && state.player.teamProgress.wordLength)
    || progressTeam.wordLength
    || room.wordLength
    || 0;
  const foundLetters = state.player && state.player.teamProgress
    ? state.player.teamProgress.foundLetters
    : (progressTeam.foundLetters || []);
  const progress = state.player && state.player.teamProgress
    ? state.player.teamProgress.progress
    : (progressTeam.progress || 0);
  const tileMarkup = Array.from({ length: wordLength }, (_, index) => {
    if (foundLetters[index]) return `<span class="word-tile found">${escapeHtml(foundLetters[index])}</span>`;
    if (state.player && ownTeam && index === progress) return '<span class="word-tile next" aria-label="Next letter tile">?</span>';
    return '<span class="word-tile unknown" aria-label="Unknown letter">·</span>';
  }).join('');
  const instruction = state.player
    ? `Find the next letter: <strong style="color:var(--yellow)">${escapeHtml(state.nextLetter || '?')}</strong>`
    : 'Watch the teams race to spell the word!';
  const locked = Date.now() < state.lockUntil;
  const keys = state.player
    ? state.layout.map((letter) => `<button class="letter-key ${letter === state.lastWrongLetter && locked ? 'wrong-key' : ''}" type="button" data-letter="${escapeHtml(letter)}" aria-label="Pick letter ${escapeHtml(letter)}" ${locked ? 'disabled' : ''}>${escapeHtml(letter)}</button>`).join('')
    : '<div class="host-watch"><div><strong>Host view</strong><span>Players use their own phones or browser tabs to pick letters.</span></div></div>';

  screen.innerHTML = `
    <section class="screen-enter">
      <div class="game-meta">
        <div><p class="eyebrow" style="margin-bottom:4px">${room.isTieBreaker ? 'Tie-breaker round' : escapeHtml(ownTeam ? ownTeam.name : `Room ${room.pin}`)}</p><div class="round-label">Round ${room.currentRound} of ${room.totalWords}${ownTeam ? ` · ${room.teamCount} teams` : ''}</div></div>
        <div id="game-timer" class="timer" aria-label="Time remaining">⏱ <span>--</span></div>
      </div>
      <div class="game-layout">
        <section class="game-panel progress-panel"><p class="game-panel-title">Team progress</p>${room.teams.map((team) => `<div class="progress-team" style="--team-color:${safeColor(team.color)}"><div class="progress-label"><span>${escapeHtml(team.shortName)}</span><span>${team.progress || 0}/${team.wordLength || wordLength || '?'}</span></div><div class="progress-track"><div class="progress-fill" style="width:${team.wordLength ? Math.min(100, (team.progress / team.wordLength) * 100) : 0}%"></div></div><div class="last-picker">${escapeHtml(team.lastPicker || '')}</div></div>`).join('')}</section>
        <section class="game-panel word-panel">
          <p class="eyebrow">Spell it together</p>
          <div class="word-tiles" aria-label="${state.player ? 'Your team word progress' : 'Word progress'}">${tileMarkup}</div>
          <p class="word-instruction">${instruction}</p>
          <span class="word-hint">${state.player ? `Your team · ${escapeHtml(ownTeam.shortName)}` : 'Keep an eye on every team'}</span>
        </section>
        <section class="game-panel letter-panel">
          <p class="game-panel-title">${state.player ? 'Only you see this letter order' : 'Players’ letter boards'}</p>
          ${state.player ? `<div id="letter-grid" class="letter-grid ${locked ? 'is-locked' : ''}">${keys}</div><p id="pick-feedback" class="game-note">${locked ? `Locked for ${Math.ceil((state.lockUntil - Date.now()) / 1000)}s — try again soon.` : 'A wrong pick locks only you for 2 seconds.'}</p>` : keys}
        </section>
      </div>
      <div class="center" style="margin-top:20px"><button id="leave-room" class="text-button" type="button">Leave room</button></div>
    </section>`;

  for (const button of screen.querySelectorAll('[data-letter]')) {
    button.addEventListener('click', () => pickLetter(button.dataset.letter));
  }
  const leaveButton = document.getElementById('leave-room');
  if (leaveButton) leaveButton.addEventListener('click', leaveRoom);
  updateClock();
}

function renderResult() {
  const result = state.result || state.room.lastRoundResult;
  if (!result) {
    screen.innerHTML = '<div class="empty-state"><h1>Round complete!</h1><p>Getting the results ready…</p></div>';
    return;
  }
  const title = result.winnerTeamName ? `${escapeHtml(result.winnerTeamName)} wins!` : 'Time’s up!';
  const message = result.winnerTeamName
    ? 'That was some team spelling!'
    : 'No points this time. Get ready for the next word!';
  const mvps = result.mvps || [];
  const mvp = mvps.length ? mvps[0] : null;
  screen.innerHTML = `
    <section class="result-wrap screen-enter">
      <article class="panel result-card">
        <div class="confetti" aria-hidden="true">${Array.from({ length: 32 }, (_, i) => `<i style="left:${(i * 37) % 100}%;--confetti-color:${['#fde047','#60a5fa','#4ade80','#f472b6','#fb923c'][i % 5]};animation-delay:${(i % 8) * -.4}s"></i>`).join('')}</div>
        <p class="eyebrow">${result.isTieBreaker ? 'Tie-breaker result' : `Round ${result.roundNumber} complete`}</p>
        <h1>${title}</h1>
        <p>${message}</p>
        <div class="result-word">${escapeHtml(result.word)}</div>
        <div class="result-scores">${result.scores.map((team) => `<div class="score-chip" style="border-color:${safeColor(team.color)}66">${escapeHtml(team.name)} · ${team.score} pt${team.score === 1 ? '' : 's'}</div>`).join('')}</div>
        ${mvp ? `<div class="mvp-feature"><span class="mvp-crown" aria-hidden="true">★</span>${characterSvg(mvp.character, TEAM_COLORS[mvp.teamId])}<div class="mvp-copy"><span class="mvp-title">Round MVP</span><strong>${escapeHtml(mvp.nickname)}</strong><span class="mvp-achievement">${mvp.count} letter${mvp.count === 1 ? '' : 's'} found · ${escapeHtml(result.scores.find((team) => team.id === mvp.teamId)?.name || '')}</span></div></div>${mvps.length > 1 ? `<div class="mvp-runner-ups"><span>Also on the board</span>${mvps.slice(1).map((player) => `<span>${escapeHtml(player.nickname)} <b>${player.count}</b></span>`).join('')}</div>` : ''}` : '<p class="small">No letters found this round — next one is yours!</p>'}
        <p id="result-countdown" class="hint" style="margin:18px 0 0">Next round loading…</p>
      </article>
    </section>`;
  updateClock();
}

function renderPodium() {
  const podium = state.podium || state.room.podium;
  if (!podium) {
    screen.innerHTML = '<div class="empty-state"><h1>Final scores</h1><p>Loading team standings…</p></div>';
    return;
  }
  const leaders = podium.standings.filter((team) => team.rank === 1);
  const heading = podium.isTiedTop ? 'It’s a tie!' : `${escapeHtml(leaders[0] ? leaders[0].name : 'The team')} takes the crown!`;
  const playerStandings = podium.playerStandings || [];
  const tieActions = state.isHost && podium.isTiedTop ? `
    <form id="tie-form" class="tie-form">
      <label class="sr-only" for="tie-word">Optional tie-breaker word</label>
      <input id="tie-word" class="tie-input" type="text" minlength="2" maxlength="12" pattern="[A-Za-z]+" placeholder="Custom word (optional)">
      <button class="btn btn-small" type="submit">Tie-breaker</button>
    </form>` : '';
  screen.innerHTML = `
    <section class="podium-wrap screen-enter">
      <p class="eyebrow">Final podium</p><h1>${heading}</h1>
      <p>${podium.isTiedTop ? 'The top teams are level. Play a tie-breaker or keep this result.' : 'What an incredible game. Here’s where every team finished.'}</p>
      <div class="podium-list">${podium.standings.map((team) => `<article class="standing" style="--team-color:${safeColor(team.color)}"><span class="rank-number">${team.rank === 1 ? '★' : team.rank}</span><span class="standing-name">${escapeHtml(team.name)}</span><span class="standing-score">${team.score} pt${team.score === 1 ? '' : 's'}</span></article>`).join('')}</div>
      ${playerStandings.length ? `<section class="player-leaderboard" aria-labelledby="player-leaderboard-title"><div class="leaderboard-heading"><span class="leaderboard-trophy" aria-hidden="true">🏆</span><div><p class="eyebrow">Every letter counts</p><h2 id="player-leaderboard-title">Player leaderboard</h2></div></div><div class="leaderboard-scroll"><table><thead><tr><th scope="col">Rank</th><th scope="col">Player</th><th scope="col">Team</th><th scope="col">Letters found</th></tr></thead><tbody>${playerStandings.map((player) => `<tr><td><span class="leaderboard-rank">${player.rank === 1 ? '★' : player.rank}</span></td><td><span class="leaderboard-player">${characterSvg(player.character, player.teamColor)}<strong>${escapeHtml(player.nickname)}</strong></span></td><td><span class="leaderboard-team"><i style="--team-color:${safeColor(player.teamColor)}"></i>${escapeHtml(player.teamName)}</span></td><td class="leaderboard-score">${player.lettersFound}</td></tr>`).join('')}</tbody></table></div></section>` : ''}
      ${podium.mvps && podium.mvps.length ? `<p class="eyebrow">Top letter finders</p><div class="top-finders">${podium.mvps.slice(0, 3).map((player, index) => `<div class="top-finder">${characterSvg(player.character, TEAM_COLORS[player.teamId])}<div><strong>${index + 1}. ${escapeHtml(player.nickname)}</strong><span>${player.count} letters</span></div></div>`).join('')}</div>` : ''}
      ${state.isHost ? `<div class="podium-actions">${tieActions}<button id="play-again" class="btn" type="button">Play again</button></div>` : '<p class="hint">The host can start another game when you’re ready.</p>'}
      <div class="center" style="margin-top:18px"><button id="leave-room" class="text-button" type="button">Leave room</button></div>
    </section>`;
  const tieForm = document.getElementById('tie-form');
  if (tieForm) tieForm.addEventListener('submit', startTieBreaker);
  const playAgainButton = document.getElementById('play-again');
  if (playAgainButton) playAgainButton.addEventListener('click', playAgain);
  const leaveButton = document.getElementById('leave-room');
  if (leaveButton) leaveButton.addEventListener('click', leaveRoom);
}

function render() {
  showNotice(state.notice, state.noticeIsError);
  if (!state.room) {
    renderHome();
    return;
  }
  if (state.room.phase === 'playing') renderGame();
  else if (state.room.phase === 'round_result') renderResult();
  else if (state.room.phase === 'podium') renderPodium();
  else renderLobby();
}

async function createRoom(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const wordList = String(form.get('wordList') || DEFAULT_WORDS.join('\n'))
    .split(/\r?\n/)
    .map((word) => word.trim())
    .filter(Boolean);
  const response = await emitAck('room:create', {
    teamCount: Number(form.get('teamCount')),
    playersPerTeam: Number(form.get('playersPerTeam')),
    roundTimerSec: Number(form.get('roundTimerSec')),
    wordList,
  });
  if (!response.ok) {
    document.getElementById('create-error').textContent = response.error;
    return;
  }
  sessionStorage.removeItem(PLAYER_STORAGE_KEY);
  sessionStorage.setItem(HOST_STORAGE_KEY, JSON.stringify({ pin: response.pin, hostToken: response.hostToken }));
  defaultRoomState(response, true);
  showNotice('Room created! Share the PIN with your players.');
  render();
}

async function previewJoin(event) {
  event.preventDefault();
  const form = new FormData(event.currentTarget);
  const nickname = String(form.get('nickname') || '').trim();
  const pin = String(form.get('pin') || '').replace(/\s/g, '');
  const response = await emitAck('room:preview', { pin });
  if (!response.ok) {
    document.getElementById('join-error').textContent = response.error;
    return;
  }
  state.joinDraft = { pin: response.pin, nickname };
  state.joinPreview = response;
  state.joinTeamChoice = null;
  state.joinError = '';
  if (!CHARACTER_VARIANTS[state.characterChoice]) state.characterChoice = DEFAULT_CHARACTER;
  state.characterTypeChoice = CHARACTER_VARIANTS[state.characterChoice].typeId;
  render();
}

async function completeJoin() {
  if (!state.joinDraft || state.joinTeamChoice === null) return;
  const response = await emitAck('room:join', {
    ...state.joinDraft,
    teamId: state.joinTeamChoice,
    character: state.characterChoice,
  });
  if (!response.ok) {
    state.joinError = response.error;
    document.getElementById('join-confirm-error').textContent = response.error;
    return;
  }
  state.joinPreview = null;
  state.joinDraft = null;
  state.joinTeamChoice = null;
  state.joinError = '';
  document.body.classList.remove('has-join-modal');
  document.documentElement.classList.remove('has-join-modal');
  sessionStorage.removeItem(HOST_STORAGE_KEY);
  sessionStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify({
    pin: response.pin,
    nickname: response.player.nickname,
    sessionToken: response.sessionToken,
  }));
  defaultRoomState(response, response.isHost);
  state.characterChoice = response.player.character;
  state.characterTypeChoice = (CHARACTER_VARIANTS[state.characterChoice] || CHARACTER_VARIANTS[DEFAULT_CHARACTER]).typeId;
  showNotice(response.rejoined ? `Welcome back, ${response.player.nickname}!` : `You’re in, ${response.player.nickname}!`);
  render();
}

async function saveSettings() {
  const words = document.getElementById('lobby-words').value.split(/\r?\n/).map((word) => word.trim()).filter(Boolean);
  const response = await emitAck('room:updateSettings', {
    roundTimerSec: Number(document.getElementById('lobby-timer').value),
    wordList: words,
  });
  if (!response.ok) {
    showNotice(response.error, true);
    return;
  }
  state.settings = response.settings;
  state.room = response.room;
  showNotice('Settings saved. Your room is ready.');
  render();
}

async function switchTeam(event) {
  const response = await emitAck('player:switchTeam', { teamId: Number(event.currentTarget.value) });
  if (!response.ok) showNotice(response.error, true);
  else {
    state.player = response.player;
    state.room = response.room;
    showNotice('You switched teams!');
    render();
  }
}

async function startGame() {
  const response = await emitAck('game:start', {});
  if (!response.ok) showNotice(response.error, true);
}

async function pickLetter(letter) {
  if (!state.player || Date.now() < state.lockUntil) return;
  const response = await emitAck('game:pick', { letter });
  if (!response.ok) {
    if (response.code === 'LOCKED') {
      state.lockUntil = response.lockUntil || (Date.now() + (response.lockRemainingMs || 1000));
      render();
    } else if (response.code !== 'RATE_LIMIT') {
      showNotice(response.error, true);
    }
    return;
  }
  if (!response.correct) {
    state.lockUntil = response.lockUntil;
    state.lastWrongLetter = letter;
    render();
  }
}

async function startTieBreaker(event) {
  event.preventDefault();
  const word = document.getElementById('tie-word').value.trim();
  const response = await emitAck('game:tieBreaker', word ? { word } : {});
  if (!response.ok) showNotice(response.error, true);
}

async function playAgain() {
  const response = await emitAck('game:playAgain', {});
  if (!response.ok) showNotice(response.error, true);
  else {
    state.room = response.room;
    state.result = null;
    state.podium = null;
    state.layout = [];
    showNotice('New game ready! The teams are still here.');
    render();
  }
}

async function leaveRoom() {
  await emitAck('room:leave', {});
  clearSavedRoom();
  state.room = null;
  state.player = null;
  state.settings = null;
  state.isHost = false;
  state.layout = [];
  state.result = null;
  state.podium = null;
  showNotice('You left the room.');
  render();
}

function updateClock() {
  if (!state.room) return;
  if (state.room.phase === 'playing') {
    const timer = document.querySelector('#game-timer span');
    if (timer) {
      const remaining = Math.max(0, (state.roundEndsAt || state.room.roundEndsAt || Date.now()) - Date.now());
      const seconds = Math.ceil(remaining / 1000);
      timer.textContent = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
      const timerCard = timer.closest('.timer');
      if (timerCard) timerCard.classList.toggle('is-urgent', remaining <= 10000);
    }
    const feedback = document.getElementById('pick-feedback');
    const grid = document.getElementById('letter-grid');
    if (feedback && grid) {
      const remaining = Math.max(0, state.lockUntil - Date.now());
      const isLocked = remaining > 0;
      feedback.textContent = isLocked ? `Locked for ${Math.ceil(remaining / 1000)}s — try again soon.` : 'A wrong pick locks only you for 2 seconds.';
      grid.classList.toggle('is-locked', isLocked);
      for (const key of grid.querySelectorAll('.letter-key')) key.disabled = isLocked;
    }
  } else if (state.room.phase === 'round_result') {
    const countdown = document.getElementById('result-countdown');
    if (countdown && state.room.nextRoundAt) {
      countdown.textContent = `Next round in ${Math.max(1, Math.ceil((state.room.nextRoundAt - Date.now()) / 1000))}s…`;
    }
  }
}

function updateFloaterLetters() {
  const root = document.getElementById('floaters');
  const letters = 'SPELLTOGETHER';
  for (let i = 0; i < 13; i++) {
    const floater = document.createElement('span');
    floater.className = 'floater';
    floater.textContent = letters[i];
    floater.style.left = `${(i * 17 + 5) % 100}%`;
    floater.style.animationDelay = `${-(i * 1.65)}s`;
    floater.style.animationDuration = `${14 + ((i * 7) % 11)}s`;
    root.appendChild(floater);
  }
}

socket.on('connect', async () => {
  setConnectionStatus(true);
  if (!state.room) {
    const host = getHostSaved();
    const player = getPlayerSaved();
    if (host && host.pin && host.hostToken && state.reconnectAttempt !== socket.id) {
      state.reconnectAttempt = socket.id;
      const response = await emitAck('room:rejoinHost', host);
      if (response.ok) {
        defaultRoomState(response, true);
        showNotice('Host connection restored.');
        render();
      } else {
        sessionStorage.removeItem(HOST_STORAGE_KEY);
      }
    } else if (player && player.pin && player.nickname && state.reconnectAttempt !== socket.id) {
      state.reconnectAttempt = socket.id;
      const response = await emitAck('room:join', player);
      if (response.ok) {
        defaultRoomState(response, response.isHost);
        sessionStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify({
          pin: response.pin, nickname: response.player.nickname, sessionToken: response.sessionToken,
        }));
        showNotice('Connection restored. Welcome back!');
        render();
      } else if (response.error.includes('already started')) {
        showNotice(response.error, true);
      } else {
        clearSavedRoom();
      }
    }
  }
});

socket.on('disconnect', () => setConnectionStatus(false));
socket.on('connect_error', () => setConnectionStatus(false));

socket.on('room:state', (room) => {
  state.room = room;
  if (room.roundEndsAt) state.roundEndsAt = room.roundEndsAt;
  if (room.lastRoundResult) state.result = room.lastRoundResult;
  if (room.podium) state.podium = room.podium;
  if (state.player && room.teams[state.player.teamId]) {
    const team = room.teams[state.player.teamId];
    state.player.teamProgress = {
      teamId: team.id,
      progress: team.progress,
      wordLength: team.wordLength,
      foundLetters: team.foundLetters || [],
    };
  }
  render();
});

socket.on('room:hostStatus', (payload) => {
  state.isHost = true;
  state.settings = payload.settings || state.settings;
  if (state.player) state.player.isHost = true;
  render();
});

socket.on('room:hostChanged', (payload) => {
  state.isHost = Boolean(state.player && state.player.playerId === payload.hostPlayerId);
  if (state.player) state.player.isHost = state.isHost;
  showNotice(`${payload.hostNickname} is now hosting.`);
  render();
});

socket.on('room:expired', (payload) => {
  clearSavedRoom();
  state.room = null;
  state.player = null;
  state.isHost = false;
  showNotice(payload.message || 'This room has expired.', true);
  render();
});

socket.on('game:roundStart', (payload) => {
  state.roundEndsAt = payload.roundEndsAt;
  state.result = null;
  state.podium = null;
  state.layout = [];
  state.nextLetter = null;
  state.lockUntil = 0;
  if (state.room) {
    state.room.currentRound = payload.roundNumber;
    state.room.totalWords = payload.totalWords;
    state.room.isTieBreaker = payload.isTieBreaker;
    state.room.roundEndsAt = payload.roundEndsAt;
    state.room.wordLength = payload.wordLength;
  }
  render();
});

socket.on('game:layout', (payload) => {
  state.layout = payload.layout || [];
  state.nextLetter = payload.nextLetter || null;
  state.lockUntil = 0;
  state.lastWrongLetter = '';
  if (state.player) {
    state.player.teamId = payload.teamId;
    state.player.teamProgress = {
      teamId: payload.teamId,
      progress: payload.progress,
      wordLength: payload.wordLength,
      foundLetters: payload.foundLetters || [],
      nextIndex: payload.nextIndex,
      nextLetter: payload.nextLetter,
    };
  }
  render();
});

socket.on('game:teamProgress', (payload) => {
  if (!state.room || !state.room.teams[payload.teamId]) return;
  const team = state.room.teams[payload.teamId];
  team.progress = payload.progress;
  team.wordLength = payload.wordLength;
  team.foundLetters = payload.foundLetters;
  team.lastPicker = `✦ ${payload.pickedBy} found ${payload.letter}`;
  if (state.player && state.player.teamId === payload.teamId && state.player.teamProgress) {
    state.player.teamProgress.progress = payload.progress;
    state.player.teamProgress.foundLetters = payload.foundLetters;
    state.player.teamProgress.wordLength = payload.wordLength;
  }
  render();
});

socket.on('game:pickWrong', (payload) => {
  state.lockUntil = payload.lockUntil;
  state.lastWrongLetter = payload.letter;
  render();
});

socket.on('game:roundResult', (result) => {
  state.result = result;
  if (state.room) {
    state.room.phase = 'round_result';
    state.room.lastRoundResult = result;
    state.room.nextRoundAt = result.nextRoundAt;
  }
  render();
});

socket.on('game:podium', (podium) => {
  state.podium = podium;
  if (state.room) {
    state.room.phase = 'podium';
    state.room.podium = podium;
  }
  render();
});

updateFloaterLetters();
render();
setInterval(updateClock, 250);
