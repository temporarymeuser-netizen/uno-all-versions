import { net } from '../net.js';
import { store } from '../store.js';
import { COLOR_NAMES, TEAM_NAMES, formatFace } from '../i18n.js';
import { createCardEl } from './cardView.js';
import {
  askColor, askTarget, askLiarDeclare, showPendingModal,
  showTeammateModal, showRulesModal, showResultsModal, closeModal,
} from './modals.js';
import { showToast } from './toast.js';
import { sound } from '../audio.js';

const hudMode = document.getElementById('hud-mode');
const hudSide = document.getElementById('hud-side');
const hudRoom = document.getElementById('hud-room');
const btnRulesQuick = document.getElementById('btn-rules-quick');
const btnBackLobby = document.getElementById('btn-back-lobby');

const seatsLayer = document.getElementById('seats-layer');
const directionRing = document.getElementById('direction-ring');
const activeColorLabel = document.getElementById('active-color-label');
const stackBadge = document.getElementById('stack-badge');
const drawPileBtn = document.getElementById('draw-pile');
const drawCountEl = document.getElementById('draw-count');
const drawHintEl = document.getElementById('draw-hint');
const discardCardsEl = document.getElementById('discard-cards');
const declaredBanner = document.getElementById('declared-banner');
const declaredText = document.getElementById('declared-text');

const liarBar = document.getElementById('liar-bar');
const liarBarText = document.getElementById('liar-bar-text');
const liarTimerFill = document.getElementById('liar-timer-fill');
const btnLiarChallenge = document.getElementById('btn-liar-challenge');
const btnLiarBelieve = document.getElementById('btn-liar-believe');

const playerDock = document.getElementById('player-dock');
const turnBanner = document.getElementById('turn-banner');
const myAvatarRing = document.getElementById('my-avatar-ring');
const myAvatarImg = document.getElementById('my-avatar-img');
const myRingProgress = document.getElementById('my-ring-progress');
const myTimerSec = document.getElementById('my-timer-sec');
const myNameLabel = document.getElementById('my-name-label');
const myTurnPill = document.getElementById('my-turn-pill');
const btnPassTurn = document.getElementById('btn-pass-turn');
const btnFlexPower = document.getElementById('btn-flex-power');
const btnFaceDown = document.getElementById('btn-facedown-toggle');
const btnTeamPass = document.getElementById('btn-teampass-toggle');
const btnUno = document.getElementById('btn-uno');
const handFan = document.getElementById('hand-fan');

let lastPendingId = null;
let lastResultsKey = null;
let lastMyTurnSerial = -1;
let lastDiscardKey = '';
let lastWinW = window.innerWidth;
let lastWinH = window.innerHeight;
let bannerTimer = null;
let rafId = null;

export function initTable() {
  btnRulesQuick.addEventListener('click', () => {
    if (!store.game) return;
    showRulesModal(store.game.mode.id, store.game.mode.name);
  });

  btnBackLobby.addEventListener('click', () => net.call('room:backToLobby'));

  drawPileBtn.addEventListener('click', () => {
    sound.unlock();
    if (!store.game?.me?.canDraw) return;
    store.selectedCardId = null;
    net.intent({ type: 'draw' });
  });

  btnPassTurn.addEventListener('click', () => {
    net.intent({ type: 'pass' });
  });

  btnUno.addEventListener('click', () => {
    sound.unlock();
    net.intent({ type: 'uno' });
  });

  btnFaceDown.addEventListener('click', () => {
    store.faceDownMode = !store.faceDownMode;
    if (store.faceDownMode) store.teamPassMode = false;
    if (store.game) renderTable(store.game);
  });

  btnFlexPower.addEventListener('click', () => {
    const myPow = store.game?.extras?.power?.[store.meId];
    if (myPow !== 'green') return showToast('能力牌冷卻中（全員翻紅後重置）', 'error');
    store.useFlexMode = !store.useFlexMode;
    if (store.game) renderTable(store.game);
  });

  btnTeamPass.addEventListener('click', () => {
    store.teamPassMode = !store.teamPassMode;
    if (store.teamPassMode) store.faceDownMode = false;
    if (store.game) renderTable(store.game);
  });

  btnLiarChallenge.addEventListener('click', () => {
    net.intent({ type: 'liarChallenge' });
  });

  btnLiarBelieve.addEventListener('click', () => {
    net.intent({ type: 'liarBelieve' });
  });

  window.addEventListener('resize', () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    // 忽略手機瀏覽器網址列收合造成的微小高度變化，避免卡牌重繪抖動
    if (Math.abs(w - lastWinW) < 4 && Math.abs(h - lastWinH) < 90) return;
    lastWinW = w;
    lastWinH = h;
    if (store.game) {
      renderSeats(store.game);
      renderHand(store.game);
    }
  });

  startTimerLoop();
}

function startTimerLoop() {
  if (rafId) cancelAnimationFrame(rafId);
  const tick = () => {
    const g = store.game;
    if (g && g.phase === 'playing') {
      const now = store.now();
      // 自己的回合環形倒數光圈 + 剩餘秒數
      const RING_CIRC = 182.2;
      if (g.me?.isTurn && !g.me.blocked && g.turn?.deadline) {
        const total = Math.max(1000, g.turn.deadline - g.turn.startedAt);
        const leftMs = Math.max(0, g.turn.deadline - now);
        const pct = Math.max(0, Math.min(1, leftMs / total));
        myRingProgress.style.strokeDashoffset = String(RING_CIRC * (1 - pct));
        const sec = Math.ceil(leftMs / 1000);
        myTimerSec.textContent = String(sec);
        myAvatarRing.classList.toggle('urgent', sec <= 7);
      } else {
        myRingProgress.style.strokeDashoffset = String(RING_CIRC);
        myAvatarRing.classList.remove('urgent');
      }
      // Liar 4 秒倒數條
      if (g.liar?.deadline) {
        const left = Math.max(0, g.liar.deadline - now);
        const pct = Math.max(0, Math.min(1, left / 4000));
        liarTimerFill.style.transform = `scaleX(${pct})`;
      }
    }
    rafId = requestAnimationFrame(tick);
  };
  rafId = requestAnimationFrame(tick);
}

export function renderTable(state) {
  store.game = state;
  const isHost = store.lobby?.hostId === store.meId;

  // 主題與色系同步（Flip 淺／深面 + 當前顏色光暈）
  document.body.dataset.side = state.side || 'light';
  document.body.dataset.color = state.activeColor || 'wild';

  // HUD
  hudMode.textContent = state.mode.name;
  hudRoom.textContent = `#${store.lobby?.code || '----'}`;
  hudSide.classList.toggle('hidden', !state.mode.twoSided);
  hudSide.textContent = state.side === 'dark' ? '🌙 深面' : '☀️ 淺面';
  btnBackLobby.classList.toggle('hidden', !isHost);

  // 方向環與中央狀態
  directionRing.classList.toggle('cw', state.direction >= 0);
  directionRing.classList.toggle('ccw', state.direction < 0);
  activeColorLabel.textContent = state.mode.usesColor ? (COLOR_NAMES[state.activeColor] || '萬用') : '全萬用';
  if (state.stack) {
    stackBadge.textContent = `累計 +${state.stack.total}`;
    stackBadge.classList.remove('hidden');
  } else {
    stackBadge.classList.add('hidden');
  }

  // 牌庫（Attack 模式變身發牌機）
  drawCountEl.textContent = state.drawCount;
  const canDraw = !!state.me?.canDraw;
  drawPileBtn.classList.toggle('can-draw', canDraw);
  drawPileBtn.classList.toggle('launcher-mode', !!state.mode.hasLauncher);
  drawHintEl.classList.toggle('hidden', !canDraw);
  drawHintEl.textContent = state.stack
    ? `吃 +${state.stack.total}`
    : (state.mode.hasLauncher ? '按發牌機！' : '抽牌');

  // 棄牌堆（Keyed 比對：沒變動時不清空重建 DOM，避免手機閃爍抖動）
  const topCards = state.discardTop.slice(-4);
  const discardKey = `${topCards.map((c) => `${c.id}:${!!c.hidden}`).join(',')}|${state.side}|${state.activeColor}|${state.topFace?.color}`;
  if (discardKey !== lastDiscardKey) {
    lastDiscardKey = discardKey;
    discardCardsEl.innerHTML = '';
    topCards.forEach((c, idx) => {
      const el = createCardEl(c, { side: state.side, size: 'md' });
      const isTop = idx === topCards.length - 1;
      const f = isTop ? state.topFace : (state.side === 'dark' && c.dark ? c.dark : c.light);
      if (isTop && f?.color === 'wild' && state.activeColor && state.mode.usesColor) {
        el.classList.add(`chosen-${state.activeColor}`);
      }
      const seed = (c.id?.charCodeAt(0) || idx) % 15 - 7;
      el.style.transform = `rotate(${seed * 1.8}deg)`;
      el.style.zIndex = String(idx + 1);
      discardCardsEl.appendChild(el);
    });
  }

  if (state.declared) {
    declaredBanner.classList.remove('hidden');
    declaredText.textContent = formatFace(state.declared);
  } else {
    declaredBanner.classList.add('hidden');
  }

  // Liar 4 秒抓包浮動列
  if (state.liar && state.liar.canChallenge) {
    const liarName = state.players.find((p) => p.id === state.liar.playerId)?.name || '玩家';
    liarBarText.textContent = `${liarName} 蓋牌宣告了「${formatFace(state.liar.declared)}」`;
    btnLiarBelieve.disabled = !!state.liar.believed;
    btnLiarBelieve.textContent = state.liar.believed ? '已相信' : '相信';
    liarBar.classList.remove('hidden');
  } else {
    liarBar.classList.add('hidden');
  }

  // 對手座位與自己手牌
  renderSeats(state);
  renderControls(state);
  renderHand(state);

  // Pending 彈窗（單人決定或多人同時投票）
  const pend = state.pending;
  const needMyPending = pend && (
    pend.multi
      ? (pend.voters?.includes(store.meId) && !pend.voted?.includes(store.meId))
      : pend.playerId === store.meId
  );
  if (needMyPending) {
    if (lastPendingId !== pend.id) {
      lastPendingId = pend.id;
      showPendingModal(state, (value) => net.intent({ type: 'resolve', value }));
    }
  } else if (lastPendingId !== null) {
    lastPendingId = null;
    closeModal();
  }

  // 結算畫面（支援房主中途離線轉移後新房主即時出現「再來一局／返回大廳」按鈕，非房主亦可隨時離開）
  if (state.phase === 'over' && state.winner) {
    const key = `${state.version}:${state.winner.by}:${isHost}`;
    if (lastResultsKey !== key) {
      lastResultsKey = key;
      showResultsModal(state, isHost, {
        onPlayAgain: () => net.call('room:start'),
        onBackLobby: () => net.call('room:backToLobby'),
        onLeaveRoom: async () => {
          await net.call('room:leave');
          store.lobby = null;
          store.game = null;
          store.seq = 0;
          store.saveRoom('');
          history.replaceState(null, '', '/');
          closeModal();
          document.querySelectorAll('.view').forEach((el) => el.classList.toggle('active', el.id === 'view-entry'));
        },
      });
    }
  } else if (lastResultsKey !== null) {
    lastResultsKey = null;
    if (!needMyPending) closeModal();
  }
}

const AVATAR_STYLES = [
  { bg: 'linear-gradient(145deg,#fef08a,#f59e0b)', hair: '#a855f7', skin: '#f5c29b', shirt: '#ec4899' },
  { bg: 'linear-gradient(145deg,#93c5fd,#3b82f6)', hair: '#5b3a29', skin: '#fbd3b0', shirt: '#e2e8f0' },
  { bg: 'linear-gradient(145deg,#86efac,#22c55e)', hair: '#3b2416', skin: '#c68658', shirt: '#f97316' },
  { bg: 'linear-gradient(145deg,#fda4af,#f43f5e)', hair: '#1e293b', skin: '#f7c9a6', shirt: '#38bdf8' },
  { bg: 'linear-gradient(145deg,#c4b5fd,#8b5cf6)', hair: '#b45309', skin: '#fdd9b8', shirt: '#4ade80' },
  { bg: 'linear-gradient(145deg,#67e8f9,#06b6d4)', hair: '#0f172a', skin: '#e6b18a', shirt: '#facc15' },
];

function avatarSvg(seat) {
  const s = AVATAR_STYLES[seat % AVATAR_STYLES.length];
  return `<svg viewBox="0 0 64 64" aria-hidden="true">
    <ellipse cx="32" cy="60" rx="22" ry="15" fill="${s.shirt}" />
    <path d="M16 28 C16 12, 48 12, 48 28 C50 38, 46 42, 44 38 L20 38 C18 42, 14 38, 16 28 Z" fill="${s.hair}" />
    <circle cx="32" cy="30" r="14" fill="${s.skin}" />
    <path d="M18 26 C20 14, 44 14, 46 26 C40 20, 26 20, 18 26 Z" fill="${s.hair}" />
    <circle cx="27" cy="30" r="2.2" fill="#1e293b" />
    <circle cx="37" cy="30" r="2.2" fill="#1e293b" />
    <circle cx="27.7" cy="29.3" r="0.8" fill="#fff" />
    <circle cx="37.7" cy="29.3" r="0.8" fill="#fff" />
    <path d="M27 36 Q32 41 37 36" stroke="#7c2d12" stroke-width="2.2" stroke-linecap="round" fill="none" />
  </svg>`;
}

function renderSeats(state) {
  seatsLayer.innerHTML = '';
  const meIdx = Math.max(0, state.players.findIndex((p) => p.id === store.meId));
  const others = [];
  for (let i = 1; i < state.players.length; i++) {
    others.push(state.players[(meIdx + i) % state.players.length]);
  }
  const n = others.length;
  if (!n) {
    seatsLayer.className = 'seats-layer';
    return;
  }

  const isMobile = window.innerWidth < 640;
  const isShort = window.innerHeight < 520;
  const mobileCrowd = isMobile && n >= 4; // 5～12 人手機緊湊頂部座位列
  const crowdTier = n >= 7 ? 'crowd-lg' : (n >= 4 ? 'crowd-md' : '');

  if (mobileCrowd) {
    seatsLayer.className = `seats-layer mobile-crowd-grid ${n >= 7 ? 'cols-4' : 'cols-3'}`;
  } else {
    seatsLayer.className = `seats-layer${crowdTier ? ` ${crowdTier}` : ''}`;
  }

  others.forEach((p, idx) => {
    let cx = 50;
    let cy = 20;
    if (!mobileCrowd) {
      if (isMobile) {
        // 2～4 人手機直向：交錯排列不重疊（相容 360x780 小手機高度）
        if (n === 3) {
          const tri = [{ x: 22, y: 35 }, { x: 50, y: 11 }, { x: 78, y: 35 }];
          cx = tri[idx].x;
          cy = tri[idx].y;
        } else if (n === 2) {
          cx = idx === 0 ? 28 : 72;
          cy = 18;
        } else {
          cx = 50;
          cy = 15;
        }
      } else {
        // 桌面／iPad：依人數調整馬蹄鐵展開角度與半徑（5～12 人向兩側下方延伸，完全不互撞）
        const t = n === 1 ? 0.5 : idx / (n - 1);
        const startPi = n >= 7 ? 1.12 : (n >= 4 ? 1.04 : 0.94);
        const spanPi = n >= 7 ? 1.24 : (n >= 4 ? 1.08 : 0.88);
        const angle = Math.PI * (startPi - t * spanPi);
        const rx = window.innerWidth < 920 ? (n >= 4 ? 40 : 37) : (n >= 7 ? 43 : (isShort ? 40 : 41));
        const ry = n >= 7 ? 40 : (isShort ? 40 : 39);
        const centerY = n >= 7 ? 53 : (isShort ? 46 : 49);
        cx = 50 + Math.cos(angle) * rx;
        cy = centerY - Math.sin(angle) * ry;
      }
    }

    const posClass = !isMobile
      ? (cx < 32 ? ' pos-left' : (cx > 68 ? ' pos-right' : ' pos-top'))
      : '';
    const pod = document.createElement('div');
    pod.className = `seat-pod${posClass}${p.id === state.currentId ? ' active' : ''}${p.eliminated ? ' eliminated' : ''}${p.visible ? ' teammate' : ''}`;
    pod.dataset.playerId = p.id;
    if (!mobileCrowd) {
      pod.style.left = `${cx}%`;
      pod.style.top = `${cy}%`;
    }

    const avStyle = AVATAR_STYLES[p.seat % AVATAR_STYLES.length];
    const countClass = p.count === 1 ? 'uno-warn' : (state.mercyLimit && p.count >= state.mercyLimit - 5 ? 'danger' : '');
    const pow = state.extras?.power?.[p.id];
    const isLinked = state.extras?.linked?.includes(p.id);
    const lobbySeat = store.lobby?.seats?.find((s) => s.id === p.id);
    const isOffline = lobbySeat && !lobbySeat.isBot && !lobbySeat.connected;
    const subParts = [
      isOffline ? '離線·AI代打' : (p.isBot && !isMobile && n < 7 ? 'AI' : null),
      p.team != null ? `<span class="team-dot t${p.team}"></span>${mobileCrowd && n >= 7 ? '' : TEAM_NAMES[p.team]}` : null,
      pow ? `<span class="power-dot ${pow}" title="能力牌"></span>` : null,
      isLinked ? (mobileCrowd ? '🔗' : '🔗綁定') : null,
      p.visible ? (isMobile || n >= 7 ? '看牌' : '點看手牌') : null,
    ].filter(Boolean).join(' · ');

    pod.innerHTML = `
      <div class="seat-card">
        ${p.saidUno && p.count === 1 ? '<span class="pod-uno-tag">UNO!</span>' : ''}
        <div class="pod-avatar" style="background:${avStyle.bg}">${avatarSvg(p.seat)}</div>
        <div class="pod-info">
          <div class="pod-name">${p.name}</div>
          <div class="pod-sub">${p.eliminated ? '淘汰' : (subParts || '玩家')}</div>
        </div>
        <div class="pod-count ${countClass}">${p.count}</div>
      </div>
    `;

    // 手牌預覽（手機 5+ 人或桌面 8+ 人非隊友時隱藏大卡背，保持牌桌清爽）
    const showMiniHand = !p.eliminated && p.count > 0 && !mobileCrowd && (n < 7 || p.visible);
    if (showMiniHand) {
      const mini = document.createElement('div');
      mini.className = `pod-mini-hand${p.visible ? ' mate-hand' : ''}`;
      const maxCards = p.visible
        ? (n >= 7 ? 4 : (n >= 4 || isMobile ? 5 : 8))
        : (n >= 4 || isMobile ? 4 : 6);
      const showN = Math.min(p.count, maxCards);
      const size = p.visible ? 'mate' : 'opp';
      for (let k = 0; k < showN; k++) {
        const cardData = p.hand && p.hand[k] ? p.hand[k] : null;
        mini.appendChild(createCardEl(cardData, { side: state.side, size }));
      }
      if (p.visible && p.hand) {
        mini.addEventListener('click', () => {
          showTeammateModal(p, state.side, (toId, cardId) => {
            net.intent({ type: 'suggest', toId, cardId });
            showToast(`已建議隊友 ${p.name} 出牌！`, 'success');
          });
        });
      }
      pod.appendChild(mini);
    }

    if (p.vulnerable) {
      const catchBtn = document.createElement('button');
      catchBtn.className = 'btn-catch';
      catchBtn.textContent = '抓！沒喊 UNO';
      catchBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        net.intent({ type: 'catch', targetId: p.id });
      });
      pod.appendChild(catchBtn);
    }

    if (p.visible && p.hand && !p.eliminated) {
      pod.querySelector('.seat-card').addEventListener('click', () => {
        showTeammateModal(p, state.side, (toId, cardId) => {
          net.intent({ type: 'suggest', toId, cardId });
          showToast(`已建議隊友 ${p.name} 出牌！`, 'success');
        });
      });
    }

    seatsLayer.appendChild(pod);
  });
}

function renderControls(state) {
  const me = state.me;
  if (!me) return;

  if (!me.isTurn) {
    store.faceDownMode = false;
    store.teamPassMode = false;
  }

  const curName = state.players.find((p) => p.id === state.currentId)?.name || '';
  const myPlayer = state.players.find((p) => p.id === store.meId);
  const activeMyTurn = me.isTurn && !me.blocked;

  // 自己角色頭像與名牌
  if (myPlayer) {
    const avStyle = AVATAR_STYLES[myPlayer.seat % AVATAR_STYLES.length];
    myAvatarImg.style.background = avStyle.bg;
    myAvatarImg.innerHTML = avatarSvg(myPlayer.seat);
    myNameLabel.textContent = myPlayer.name;
  }

  // 輪到自己出牌時：底部金光 + 頭像倒數光環 + 流光橫幅
  playerDock.classList.toggle('is-my-turn', activeMyTurn);
  myAvatarRing.classList.toggle('active', activeMyTurn);
  myTimerSec.classList.toggle('hidden', !activeMyTurn);
  myTurnPill.textContent = activeMyTurn
    ? (me.canPass ? '抽到可出的牌！點牌打出或按「保留不出」' : '輪到你出牌！')
    : (me.isTurn ? me.blocked : `輪到 ${curName}`);
  myTurnPill.classList.toggle('my-turn', activeMyTurn);

  if (activeMyTurn && state.turn?.serial !== lastMyTurnSerial) {
    lastMyTurnSerial = state.turn.serial;
    turnBanner.classList.add('hidden');
    void turnBanner.offsetWidth;
    turnBanner.classList.remove('hidden');
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => turnBanner.classList.add('hidden'), 1400);
  }

  btnPassTurn.classList.toggle('hidden', !me.canPass);

  // Flex 能力牌按鈕
  const myPow = state.extras?.power?.[store.meId];
  if (myPow) {
    btnFlexPower.classList.remove('hidden');
    if (myPow !== 'green') store.useFlexMode = false;
    btnFlexPower.className = `btn btn-sm ${myPow === 'green' ? 'btn-flex-green' : 'btn-flex-red'}${store.useFlexMode ? ' btn-flex-on' : ''}`;
    btnFlexPower.textContent = myPow === 'green'
      ? (store.useFlexMode ? '⚡ 啟動彈性：開' : '⚡ 能力牌：綠')
      : '🔴 能力牌：冷卻';
  } else {
    btnFlexPower.classList.add('hidden');
    store.useFlexMode = false;
  }

  // Liar 蓋牌吹牛切換
  btnFaceDown.classList.toggle('hidden', !me.canFaceDown);
  btnFaceDown.textContent = store.faceDownMode ? '蓋牌吹牛：開' : '蓋牌吹牛：關';

  // Teams 傳牌切換
  btnTeamPass.classList.toggle('hidden', !me.canTeamPass);
  btnTeamPass.textContent = store.teamPassMode
    ? '取消傳牌（請點選要傳的牌）'
    : `傳牌給隊友 (${myPlayer?.passesLeft ?? 0})`;

  // UNO 按鈕
  btnUno.disabled = !me.canUno;
  btnUno.classList.toggle('ready', !!me.canUno);
}

function renderHand(state) {
  const me = state.me;
  if (!me || !me.hand.length) {
    handFan.innerHTML = '';
    return;
  }

  const cards = me.hand;
  const n = cards.length;
  const isMobile = window.innerWidth < 640;
  const isFinePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const cardW = isMobile ? 68 : 88;
  const sidePad = isMobile ? 44 : 36;
  const maxSpan = Math.max(110, Math.min(window.innerWidth - sidePad, 860) - cardW);
  const step = n > 1 ? Math.min(cardW * 0.62, maxSpan / (n - 1)) : 0;
  const totalW = step * (n - 1);
  const maxAngle = isMobile ? Math.min(9, n * 1.0) : Math.min(24, n * 2.2);

  // Keyed DOM：重用既有 .hand-slot 節點，避免每次狀態同步清空重建造成手機卡牌抖動閃爍
  const existing = new Map();
  for (const ch of [...handFan.children]) {
    if (ch.dataset.cardId) existing.set(ch.dataset.cardId, ch);
  }
  const keepIds = new Set(cards.map((c) => c.id));
  for (const [id, el] of existing) {
    if (!keepIds.has(id)) el.remove();
  }

  cards.forEach((c, idx) => {
    const norm = n > 1 ? (idx / (n - 1)) * 2 - 1 : 0;
    const x = Math.round((-totalW / 2 + idx * step - cardW / 2) * 10) / 10;
    const angle = Math.round(norm * maxAngle * 10) / 10;
    const arcY = Math.round(Math.abs(norm) * Math.abs(norm) * (isMobile ? 12 : 22) * 10) / 10;

    const canClick = store.faceDownMode
      ? me.canFaceDown
      : (store.teamPassMode ? me.canTeamPass : c.playable);

    const isSelected = store.selectedCardId === c.id;
    const popOffset = canClick ? -14 : 6;
    const baseTransform = `translate3d(${x}px, ${arcY + popOffset}px, 0) rotate(${angle}deg)`;
    const liftTransform = `translate3d(${x}px, -34px, 0) rotate(0deg) scale(1.12)`;

    let slot = existing.get(c.id);
    if (!slot) {
      slot = document.createElement('div');
      slot.dataset.cardId = c.id;
      slot.appendChild(createCardEl(c, { side: state.side }));

      slot.addEventListener('pointerenter', (e) => {
        if (isFinePointer && e.pointerType === 'mouse') {
          slot.style.transform = slot._liftTransform || liftTransform;
        }
      });
      slot.addEventListener('pointerleave', (e) => {
        if (isFinePointer && e.pointerType === 'mouse' && store.selectedCardId !== slot.dataset.cardId) {
          slot.style.transform = slot._baseTransform || baseTransform;
        }
      });
      slot.addEventListener('click', (e) => {
        e.stopPropagation();
        sound.unlock();
        if (!slot._canClick || !store.game) return;
        const curCard = slot._cardRef;
        if (!isFinePointer && store.selectedCardId !== curCard.id) {
          store.selectedCardId = curCard.id;
          renderHand(store.game);
          return;
        }
        store.selectedCardId = null;
        handleCardPlay(store.game, curCard);
      });
      handFan.appendChild(slot);
    } else {
      // Flip 雙面卡切換淺／深面時直接翻轉既有 DOM，觸發流暢 3D 翻牌動畫
      const cardEl = slot.firstElementChild;
      if (cardEl?.classList.contains('two-sided')) {
        cardEl.classList.toggle('show-back', state.side === 'dark');
      }
      // 確保 DOM 順序與手牌一致
      if (handFan.children[idx] !== slot) {
        handFan.insertBefore(slot, handFan.children[idx] || null);
      }
    }

    slot._cardRef = c;
    slot._canClick = canClick;
    slot._baseTransform = baseTransform;
    slot._liftTransform = liftTransform;
    slot.className = `hand-slot${canClick ? ' playable' : ' dimmed'}${isSelected ? ' selected' : ''}${store.suggestedCardId === c.id ? ' suggested' : ''}`;
    slot.style.zIndex = String(idx + 1);
    slot.style.transform = isSelected ? liftTransform : baseTransform;
  });
}

async function handleCardPlay(state, card) {
  // 1. Teams 傳牌模式
  if (store.teamPassMode) {
    store.teamPassMode = false;
    const mates = state.players.filter((p) => state.me.mates.includes(p.id));
    let toId = mates[0]?.id;
    if (mates.length > 1) {
      toId = await askTarget(mates, '選擇要傳牌的隊友', '此操作將消耗本回合與 1 次傳牌額度');
      if (!toId) return renderTable(state);
    }
    await net.intent({ type: 'teamPass', cardId: card.id, toId });
    return;
  }

  // 2. Liar 蓋牌吹牛模式
  if (store.faceDownMode) {
    const declare = await askLiarDeclare(state);
    store.faceDownMode = false;
    if (!declare) return renderTable(state);
    let color = null;
    if (declare.value === 'wild' || declare.value === 'wild4') {
      color = await askColor(state.colors, '選擇宣告的萬用顏色');
      if (!color) return renderTable(state);
    }
    await net.intent({ type: 'play', cardId: card.id, faceDown: true, declare, color });
    return;
  }

  // 3. 一般出牌
  const intent = { type: 'play', cardId: card.id };
  if (store.useFlexMode) {
    intent.useFlex = true;
    store.useFlexMode = false;
  }
  if (card.needs?.includes('color')) {
    const color = await askColor(state.colors);
    if (!color) return;
    intent.color = color;
  }
  if (card.needs?.includes('target')) {
    const targets = state.players.filter((p) => p.id !== store.meId && !p.eliminated);
    const targetId = await askTarget(targets);
    if (!targetId) return;
    intent.targetId = targetId;
  }
  await net.intent(intent);
}
