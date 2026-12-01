function genId(prefix) {
  return crypto.randomUUID
    ? `${prefix}_${crypto.randomUUID()}`
    : `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function getTabId() {
  // window.name 在同分頁 F5 重整時完整保留，但在開新分頁或「複製分頁 (Duplicate Tab)」時必定為空，
  // 搭配 sessionStorage 可同時完美支援「F5 無縫重連原座位」與「同瀏覽器多開分頁模擬多位真人不撞號」。
  if (!window.name || !window.name.startsWith('uno_tab_')) {
    window.name = genId('uno_tab');
  }
  return window.name;
}

const TAB_ID = getTabId();
const TOKEN_KEY = `uno.token.${TAB_ID}`;
const ROOM_KEY = `uno.lastRoom.${TAB_ID}`;
const NAME_KEY = `uno.name.${TAB_ID}`;

function ensureToken() {
  let t = sessionStorage.getItem(TOKEN_KEY);
  if (!t) {
    t = genId('tok');
    sessionStorage.setItem(TOKEN_KEY, t);
  }
  return t;
}

const SCENE_POOL = ['picnic', 'beach', 'casino', 'pirate', 'sakura', 'starlight'];

export const store = {
  token: ensureToken(),
  name: sessionStorage.getItem(NAME_KEY) || localStorage.getItem('uno.name') || '',
  lastRoom: sessionStorage.getItem(ROOM_KEY) || '',
  scene: localStorage.getItem('uno.scene') || 'random',
  activeScene: 'picnic',
  meId: null,
  lobby: null,
  game: null,
  seq: 0,
  // 前端操作狀態
  faceDownMode: false,
  teamPassMode: false,
  useFlexMode: false,
  selectedCardId: null,
  suggestedCardId: null,
  suggestTimer: null,
  clockOffset: 0,

  saveName(name) {
    this.name = name;
    sessionStorage.setItem(NAME_KEY, name);
    localStorage.setItem('uno.name', name);
  },

  saveRoom(code) {
    this.lastRoom = code || '';
    if (code) sessionStorage.setItem(ROOM_KEY, code);
    else sessionStorage.removeItem(ROOM_KEY);
  },

  setScene(id) {
    this.scene = id;
    localStorage.setItem('uno.scene', id);
    if (id === 'random') {
      this.rollRandomScene();
    } else {
      this.activeScene = id;
      document.body.dataset.scene = id;
    }
  },

  rollRandomScene() {
    const candidates = SCENE_POOL.filter((s) => s !== this.activeScene);
    const picked = candidates[Math.floor(Math.random() * candidates.length)] || SCENE_POOL[0];
    this.activeScene = picked;
    document.body.dataset.scene = picked;
    return picked;
  },

  now() {
    return Date.now() + this.clockOffset;
  },
};
