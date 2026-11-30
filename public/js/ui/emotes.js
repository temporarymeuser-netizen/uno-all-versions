import { net } from '../net.js';
import { store } from '../store.js';
import { sound } from '../audio.js';

const EMOTES = [
  { icon: '😂', label: '嘲笑', text: '笑死！', tone: 'laugh' },
  { icon: '😭', label: '哭哭', text: '嗚嗚嗚…', tone: 'cry' },
  { icon: '😈', label: '挑釁', text: '放馬過來！', tone: 'taunt' },
  { icon: '😡', label: '生氣', text: '太過分了！', tone: 'angry' },
  { icon: '😱', label: '驚呆', text: '不是吧？！', tone: 'shock' },
  { icon: '😎', label: '得意', text: '小意思～', tone: 'cool' },
  { icon: '🙏', label: '拜託', text: '別害我！', tone: 'plead' },
  { icon: '👏', label: '漂亮', text: '出得好！', tone: 'clap' },
];

const PHRASES = [
  { icon: '⏱️', text: '快點出牌啦！', tone: 'taunt' },
  { icon: '😈', text: '這張送你吃！', tone: 'taunt' },
  { icon: '😭', text: '太狠了吧…', tone: 'cry' },
  { icon: '😂', text: '笑死，剛好有！', tone: 'laugh' },
  { icon: '🆘', text: '隊友救我！', tone: 'plead' },
  { icon: '😎', text: '這把穩了！', tone: 'cool' },
  { icon: '🤨', text: '你確定沒說謊？', tone: 'taunt' },
  { icon: '👏', text: '漂亮！好球！', tone: 'clap' },
];

const btnEmote = document.getElementById('btn-emote');
const popover = document.getElementById('emote-popover');
const emoteGrid = document.getElementById('emote-grid');
const phraseList = document.getElementById('phrase-list');
const customForm = document.getElementById('emote-custom-form');
const customInput = document.getElementById('emote-custom-input');
const bubbleLayer = document.getElementById('bubble-layer');

const activeBubbles = new Map();

export function initEmotes() {
  // 表情格子
  emoteGrid.innerHTML = '';
  for (const e of EMOTES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'emote-btn';
    b.innerHTML = `<span class="e-ico">${e.icon}</span><span class="e-lbl">${e.label}</span>`;
    b.addEventListener('click', () => sendEmote({ icon: e.icon, text: e.text, tone: e.tone }));
    emoteGrid.appendChild(b);
  }

  // 快捷語錄
  phraseList.innerHTML = '';
  for (const p of PHRASES) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'phrase-btn';
    b.textContent = `${p.icon} ${p.text}`;
    b.addEventListener('click', () => sendEmote({ icon: p.icon, text: p.text, tone: p.tone }));
    phraseList.appendChild(b);
  }

  // 分頁切換
  popover.querySelectorAll('.emote-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      popover.querySelectorAll('.emote-tab').forEach((t) => t.classList.toggle('active', t === tab));
      const isEmoji = tab.dataset.tab === 'emoji';
      emoteGrid.classList.toggle('hidden', !isEmoji);
      phraseList.classList.toggle('hidden', isEmoji);
    });
  });

  // 自訂短訊
  customForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const text = customInput.value.trim();
    if (!text) return;
    customInput.value = '';
    sendEmote({ icon: '💬', text, tone: 'chat' });
  });

  // 開關面板
  btnEmote.addEventListener('click', (e) => {
    e.stopPropagation();
    sound.unlock();
    popover.classList.toggle('hidden');
  });

  document.addEventListener('click', (e) => {
    if (!popover.classList.contains('hidden') && !popover.contains(e.target) && e.target !== btnEmote) {
      popover.classList.add('hidden');
    }
  });
}

function sendEmote(payload) {
  popover.classList.add('hidden');
  net.call('chat:emote', payload);
}

/** 在發送者頭像旁（或自己手牌上方）彈出動態表情氣泡 */
export function showEmoteBubble(msg) {
  sound.emote(msg.tone);

  const prev = activeBubbles.get(msg.playerId);
  if (prev) { clearTimeout(prev.timer); prev.el.remove(); }

  const el = document.createElement('div');
  el.className = `emote-bubble tone-${msg.tone || 'chat'}`;
  el.innerHTML = `${msg.icon ? `<span class="b-ico">${msg.icon}</span>` : ''}${msg.text ? `<span class="b-txt"></span>` : ''}`;
  if (msg.text) el.querySelector('.b-txt').textContent = msg.text;

  // 計算氣泡錨點位置
  let x = window.innerWidth / 2;
  let y = window.innerHeight - 190;
  let below = false;

  if (msg.playerId === store.meId) {
    const dock = document.querySelector('.dock-controls');
    if (dock) {
      const r = dock.getBoundingClientRect();
      x = r.left + r.width / 2;
      y = r.top - 10;
    }
  } else {
    const pod = document.querySelector(`.seat-pod[data-player-id="${msg.playerId}"]`);
    if (pod) {
      const r = pod.getBoundingClientRect();
      x = Math.max(96, Math.min(window.innerWidth - 96, r.left + r.width / 2));
      if (r.top < 110) {
        y = r.bottom + 10;
        below = true;
      } else {
        y = r.top - 8;
      }
    }
  }

  if (below) el.classList.add('below');
  el.style.left = `${x}px`;
  el.style.top = `${y}px`;
  bubbleLayer.appendChild(el);

  const timer = setTimeout(() => {
    el.classList.add('leaving');
    setTimeout(() => {
      el.remove();
      if (activeBubbles.get(msg.playerId)?.el === el) activeBubbles.delete(msg.playerId);
    }, 300);
  }, 3000);

  activeBubbles.set(msg.playerId, { el, timer });
}
