function ensureToken() {
  let t = localStorage.getItem('uno.token');
  if (!t) {
    t = (crypto.randomUUID ? crypto.randomUUID() : `t_${Date.now()}_${Math.random().toString(36).slice(2)}`);
    localStorage.setItem('uno.token', t);
  }
  return t;
}

const SCENE_POOL = ['picnic', 'beach', 'casino', 'pirate', 'sakura', 'starlight'];

export const store = {
  token: ensureToken(),
  name: localStorage.getItem('uno.name') || '',
  lastRoom: localStorage.getItem('uno.lastRoom') || '',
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
    localStorage.setItem('uno.name', name);
  },

  saveRoom(code) {
    this.lastRoom = code || '';
    if (code) localStorage.setItem('uno.lastRoom', code);
    else localStorage.removeItem('uno.lastRoom');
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
