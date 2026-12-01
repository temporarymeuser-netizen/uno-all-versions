import { net } from '../net.js';
import { store } from '../store.js';
import { TEAM_NAMES } from '../i18n.js';
import { showToast } from './toast.js';
import { sound } from '../audio.js';

const inputName = document.getElementById('input-name');
const inputCode = document.getElementById('input-code');
const btnCreate = document.getElementById('btn-create');
const btnJoin = document.getElementById('btn-join');
const defaultActions = document.getElementById('entry-default-actions');
const inviteActions = document.getElementById('entry-invite-actions');
const inviteLabel = document.getElementById('invite-code-label');
const btnJoinInvite = document.getElementById('btn-join-invite');
const btnCancelInvite = document.getElementById('btn-cancel-invite');

const lobbyCodeEl = document.getElementById('lobby-code');
const btnCopyLink = document.getElementById('btn-copy-link');
const btnLeaveLobby = document.getElementById('btn-leave-lobby');
const btnAddBot = document.getElementById('btn-add-bot');
const btnStartGame = document.getElementById('btn-start-game');
const lobbySeatCount = document.getElementById('lobby-seat-count');
const lobbySeats = document.getElementById('lobby-seats');
const lobbyModes = document.getElementById('lobby-modes');
const lobbyModeBadge = document.getElementById('lobby-mode-badge');
const lobbyOptions = document.getElementById('lobby-options');
const lobbyStatusText = document.getElementById('lobby-status-text');
const toggleTeams = document.getElementById('toggle-teams');
const selectTeamCount = document.getElementById('select-team-count');
const selectBotLevel = document.getElementById('select-bot-level');

let inviteCode = null;

export function initLobby({ onEnterLobby, onLeaveToEntry }) {
  if (store.name) inputName.value = store.name;

  // 檢查 URL 是否有 ?room=XXXX
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room');
  if (urlRoom) {
    inviteCode = urlRoom.trim().toUpperCase().slice(0, 4);
    inviteLabel.textContent = inviteCode;
    defaultActions.classList.add('hidden');
    inviteActions.classList.remove('hidden');
  }

  const getName = () => {
    const n = inputName.value.trim() || '玩家';
    store.saveName(n);
    return n;
  };

  btnCreate.addEventListener('click', async () => {
    sound.unlock();
    store.seq = 0;
    const res = await net.call('room:create', { name: getName(), token: store.token });
    if (!res.ok) return showToast(res.error, 'error');
    store.meId = res.meId;
    store.saveRoom(res.code);
    history.replaceState(null, '', `/?room=${res.code}`);
    onEnterLobby();
  });

  const doJoin = async (code) => {
    sound.unlock();
    const clean = String(code || '').trim().toUpperCase();
    if (clean.length !== 4) return showToast('請輸入 4 碼房號', 'error');
    store.seq = 0;
    const res = await net.call('room:join', { code: clean, name: getName(), token: store.token });
    if (!res.ok) return showToast(res.error, 'error');
    store.meId = res.meId;
    store.saveRoom(res.code);
    history.replaceState(null, '', `/?room=${res.code}`);
    onEnterLobby();
  };

  btnJoin.addEventListener('click', () => doJoin(inputCode.value));
  btnJoinInvite.addEventListener('click', () => doJoin(inviteCode));
  btnCancelInvite.addEventListener('click', () => {
    inviteCode = null;
    inviteActions.classList.add('hidden');
    defaultActions.classList.remove('hidden');
    history.replaceState(null, '', '/');
  });

  btnLeaveLobby.addEventListener('click', async () => {
    await net.call('room:leave');
    store.lobby = null;
    store.game = null;
    store.seq = 0;
    store.saveRoom('');
    history.replaceState(null, '', '/');
    onLeaveToEntry();
  });

  btnCopyLink.addEventListener('click', async () => {
    const url = `${window.location.origin}/?room=${store.lobby?.code || ''}`;
    try {
      await navigator.clipboard.writeText(url);
      showToast('已複製邀請連結！', 'success');
    } catch {
      window.prompt('請複製以下邀請連結：', url);
    }
  });

  btnAddBot.addEventListener('click', () => net.call('room:addBot'));
  btnStartGame.addEventListener('click', () => net.call('room:start'));

  toggleTeams.addEventListener('change', () => {
    net.call('room:settings', { teams: { enabled: toggleTeams.checked, count: Number(selectTeamCount.value) } });
  });
  selectTeamCount.addEventListener('change', () => {
    net.call('room:settings', { teams: { enabled: toggleTeams.checked, count: Number(selectTeamCount.value) } });
  });
  selectBotLevel.addEventListener('change', () => {
    net.call('room:settings', { botLevel: selectBotLevel.value });
  });

  return { doJoin };
}

export function renderLobby(data) {
  store.lobby = data;
  store.meId = data.meId;
  const isHost = data.hostId === data.meId;

  lobbyCodeEl.textContent = data.code;
  const curMode = data.modes.find((m) => m.id === data.modeId);
  lobbyModeBadge.textContent = curMode?.name || data.modeId;
  lobbySeatCount.textContent = `${data.seats.length}/${curMode?.maxPlayers || 10}`;

  document.querySelectorAll('#view-lobby .host-only').forEach((el) => el.classList.toggle('hidden', !isHost));
  document.querySelectorAll('#view-lobby .host-only-input').forEach((el) => { el.disabled = !isHost; });

  toggleTeams.checked = !!data.teams.enabled;
  selectTeamCount.value = String(data.teams.count || 2);
  selectTeamCount.classList.toggle('hidden', !data.teams.enabled);
  if (data.botLevel) selectBotLevel.value = data.botLevel;

  // 座位列表
  lobbySeats.innerHTML = '';
  data.seats.forEach((s, i) => {
    const row = document.createElement('div');
    row.className = `seat-row${s.team != null ? ` team-${s.team}` : ''}`;
    const initials = s.name.slice(0, 2).toUpperCase();
    const tags = [
      s.id === data.hostId ? '👑 房主' : null,
      s.isBot ? '🤖 AI' : (s.connected ? '在線' : '斷線'),
      s.team != null ? TEAM_NAMES[s.team] : null,
    ].filter(Boolean).join(' · ');

    row.innerHTML = `
      <div class="seat-avatar" style="background:hsl(${s.avatarHue},68%,46%)">${initials}</div>
      <div class="seat-meta">
        <div class="seat-name">${s.name}${s.id === data.meId ? ' <span class="badge">你</span>' : ''}</div>
        <div class="seat-tags">${tags}</div>
      </div>
      ${isHost ? `
        <div class="seat-btns">
          ${i > 0 ? `<button data-up="${i}" title="上移">↑</button>` : ''}
          ${i < data.seats.length - 1 ? `<button data-down="${i}" title="下移">↓</button>` : ''}
          ${s.id !== data.hostId ? `<button data-kick="${s.id}" title="移除">✕</button>` : ''}
        </div>` : ''}
    `;
    lobbySeats.appendChild(row);
  });

  if (isHost) {
    lobbySeats.querySelectorAll('[data-up]').forEach((b) => {
      b.addEventListener('click', () => net.call('room:swapSeat', { fromIdx: Number(b.dataset.up), toIdx: Number(b.dataset.up) - 1 }));
    });
    lobbySeats.querySelectorAll('[data-down]').forEach((b) => {
      b.addEventListener('click', () => net.call('room:swapSeat', { fromIdx: Number(b.dataset.down), toIdx: Number(b.dataset.down) + 1 }));
    });
    lobbySeats.querySelectorAll('[data-kick]').forEach((b) => {
      b.addEventListener('click', () => net.call('room:kick', { targetId: b.dataset.kick }));
    });
  }

  // 模式卡片
  lobbyModes.innerHTML = '';
  for (const m of data.modes) {
    const card = document.createElement('button');
    card.className = `mode-card${m.id === data.modeId ? ' selected' : ''}${m.comingSoon ? ' coming-soon' : ''}`;
    card.style.setProperty('--mode-accent', m.accent || '#f43f5e');
    card.disabled = m.comingSoon || !isHost;
    card.innerHTML = `
      <div class="mode-card-top">
        <span class="mode-card-name">${m.name}</span>
        <span class="mode-card-badge">${m.comingSoon ? '即將推出' : m.badge}</span>
      </div>
      <div class="mode-card-desc">${m.tagline}</div>
    `;
    if (!m.comingSoon && isHost) {
      card.addEventListener('click', () => net.call('room:settings', { modeId: m.id }));
    }
    lobbyModes.appendChild(card);
  }

  // 規則微調
  lobbyOptions.innerHTML = '';
  const toggles = [
    { key: 'stacking', label: '懲罰疊加（+2/+4…）' },
    { key: 'jumpIn', label: '同牌搶出（Jump-in）' },
    { key: 'drawUntilPlayable', label: '抽到能出為止' },
    { key: 'challenge4', label: '萬用 +4 可質疑' },
  ];
  for (const t of toggles) {
    const wrap = document.createElement('label');
    wrap.className = 'switch';
    wrap.innerHTML = `<input type="checkbox" ${data.options[t.key] ? 'checked' : ''} ${isHost ? '' : 'disabled'} /><span class="slider"></span><span>${t.label}</span>`;
    wrap.querySelector('input').addEventListener('change', (e) => {
      net.call('room:settings', { options: { [t.key]: e.target.checked } });
    });
    lobbyOptions.appendChild(wrap);
  }

  // 底部狀態提示
  const minNeeded = Math.max(curMode?.minPlayers || 2, data.teams.enabled ? data.teams.count * 2 : 2);
  if (data.seats.length < minNeeded) {
    lobbyStatusText.textContent = `至少需要 ${minNeeded} 位玩家才可開局（目前 ${data.seats.length} 人，可加入 AI 機器人）`;
    btnStartGame.disabled = true;
  } else {
    lobbyStatusText.textContent = isHost ? '準備就緒！點擊右側開始遊戲' : '人數已齊，等待房主開始遊戲…';
    btnStartGame.disabled = false;
  }
}
