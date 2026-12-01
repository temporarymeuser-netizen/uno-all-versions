import { net } from './net.js';
import { store } from './store.js';
import { sound } from './audio.js';
import { showToast } from './ui/toast.js';
import { initLobby, renderLobby } from './ui/lobby.js';
import { initTable, renderTable } from './ui/table.js';
import { runEvents } from './ui/animator.js';
import { closeModal, showSceneModal, SCENES } from './ui/modals.js';
import { initEmotes, showEmoteBubble } from './ui/emotes.js';

const views = {
  entry: document.getElementById('view-entry'),
  lobby: document.getElementById('view-lobby'),
  table: document.getElementById('view-table'),
};

function showView(name) {
  Object.entries(views).forEach(([k, el]) => el.classList.toggle('active', k === name));
}

// 音效開關同步
function syncSoundIcons() {
  document.querySelectorAll('.sound-toggle').forEach((btn) => {
    btn.textContent = sound.muted ? '🔇' : '🔊';
  });
}
document.querySelectorAll('.sound-toggle').forEach((btn) => {
  btn.addEventListener('click', () => {
    sound.toggle();
    syncSoundIcons();
  });
});
syncSoundIcons();

// 套用儲存的牌桌場景並綁定切換按鈕
store.setScene(store.scene);
const sceneLabel = (id) => SCENES.find((s) => s.id === id)?.name || id;
document.querySelectorAll('.scene-toggle').forEach((btn) => {
  btn.addEventListener('click', () => {
    showSceneModal(store.scene, (id) => {
      store.setScene(id);
      if (id === 'random') showToast(`🎲 已開啟隨機場景（目前：${sceneLabel(store.activeScene)}）`, 'success');
      else showToast(`已切換至 ${sceneLabel(id)}`, 'success');
    });
  });
});

// 動畫佇列：確保事件依序播完才套用最新畫面，不跳格
let animChain = Promise.resolve();

const lobbyApi = initLobby({
  onEnterLobby: () => showView('lobby'),
  onLeaveToEntry: () => {
    closeModal();
    showView('entry');
  },
});
initTable();
initEmotes();

net.on('connect', async () => {
  // 重新整理後自動重連原房間（僅當該分頁先前已在同一房間時）
  const params = new URLSearchParams(window.location.search);
  const urlRoom = params.get('room')?.trim().toUpperCase();
  const targetRoom = urlRoom && store.lastRoom === urlRoom ? urlRoom : (!urlRoom && store.lastRoom ? store.lastRoom : null);
  if (targetRoom && store.name) {
    const res = await net.call('room:join', { code: targetRoom, name: store.name, token: store.token });
    if (res.ok) {
      store.meId = res.meId;
      if (res.reconnected) showToast(`已自動重連至房間 ${res.code}`, 'success');
      if (!store.game) showView('lobby');
    } else {
      store.saveRoom('');
    }
  }
});

net.on('disconnect', () => {
  if (store.lobby) {
    showToast('連線中斷，正在嘗試自動重連…', 'error');
  }
});

net.on('room:update', (data) => {
  const prevHost = store.lobby?.hostId;
  renderLobby(data);
  if (views.table.classList.contains('active') && store.game) {
    // 遊戲中若有玩家斷線／重連或房主轉移，即時更新牌桌狀態與結算按鈕
    if (prevHost && prevHost !== data.hostId && data.hostId === store.meId) {
      showToast('👑 原房主已離線，你已成為新房主！', 'info');
    }
    renderTable(store.game);
  } else if (!data.inGame && !views.table.classList.contains('active')) {
    showView('lobby');
  }
});

net.on('room:kicked', ({ reason }) => {
  showToast(reason || '你已離開房間', 'error');
  store.lobby = null;
  store.game = null;
  store.seq = 0;
  store.saveRoom('');
  history.replaceState(null, '', '/');
  closeModal();
  showView('entry');
});

net.on('game:update', ({ state, events }) => {
  animChain = animChain.then(async () => {
    const isNewDeal = events?.some((e) => e.type === 'deal');
    if (isNewDeal && store.scene === 'random') {
      const picked = store.rollRandomScene();
      showToast(`🎲 本局隨機場景：${sceneLabel(picked)}`, 'info');
    }
    if (!views.table.classList.contains('active') || isNewDeal) {
      closeModal();
      showView('table');
      renderTable(state);
      if (events?.length) await runEvents(events, state);
      return;
    }
    if (events?.length) await runEvents(events, state);
    renderTable(state);
  });
});

net.on('game:ended', () => {
  store.game = null;
  store.seq = 0;
  closeModal();
  showView('lobby');
});

net.on('chat:emote', (msg) => showEmoteBubble(msg));
net.on('error:toast', ({ message }) => showToast(message, 'error'));

net.connect();
void lobbyApi;
