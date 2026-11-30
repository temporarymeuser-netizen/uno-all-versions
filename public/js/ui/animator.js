import { createCardEl } from './cardView.js';
import { sound } from '../audio.js';
import { formatFace, COLOR_NAMES } from '../i18n.js';
import { showToast } from './toast.js';
import { store } from '../store.js';

const animLayer = document.getElementById('anim-layer');
const fxLayer = document.getElementById('fx-layer');
const tableStage = document.getElementById('table-stage');
const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function rectOf(el) {
  if (!el) return { left: window.innerWidth / 2, top: window.innerHeight / 2, width: 80, height: 120 };
  return el.getBoundingClientRect();
}

function getPlayerAnchor(playerId) {
  if (playerId === store.meId) return document.getElementById('hand-fan');
  return document.querySelector(`.seat-pod[data-player-id="${playerId}"]`) || document.getElementById('seats-layer');
}

function getCardStartAnchor(playerId, cardId) {
  if (playerId === store.meId && cardId) {
    const slot = document.querySelector(`.hand-slot[data-card-id="${cardId}"]`);
    if (slot) return slot;
  }
  return getPlayerAnchor(playerId);
}

/** FLIP 弧線飛牌動畫（使用 getBoundingClientRect + Web Animations API） */
export function flyCard(card, fromEl, toEl, { side = 'light', duration = 380, back = false } = {}) {
  if (reducedMotion()) return Promise.resolve();
  const r1 = rectOf(fromEl);
  const r2 = rectOf(toEl);
  const node = createCardEl(back ? null : card, { side, size: 'md' });
  node.classList.add('flying-card');
  animLayer.appendChild(node);

  const sx = r1.left + r1.width / 2 - 46;
  const sy = r1.top + r1.height / 2 - 69;
  const ex = r2.left + r2.width / 2 - 46;
  const ey = r2.top + r2.height / 2 - 69;
  const mx = (sx + ex) / 2;
  const my = Math.min(sy, ey) - 52;
  const rot = (Math.random() - 0.5) * 18;

  const anim = node.animate(
    [
      { transform: `translate3d(${sx}px, ${sy}px, 0) scale(0.85) rotate(0deg)`, opacity: 0.95 },
      { transform: `translate3d(${mx}px, ${my}px, 0) scale(1.06) rotate(${rot * 0.6}deg)`, opacity: 1, offset: 0.55 },
      { transform: `translate3d(${ex}px, ${ey}px, 0) scale(1) rotate(${rot}deg)`, opacity: 1 },
    ],
    { duration, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
  );
  return anim.finished.catch(() => {}).finally(() => node.remove());
}

export function showFxBurst(big, sub = '', color = '#facc15', shake = false) {
  const box = document.createElement('div');
  box.className = 'fx-burst';
  box.style.setProperty('--fx-color', color);
  box.innerHTML = `<div class="fx-big">${big}</div>${sub ? `<div class="fx-sub">${sub}</div>` : ''}`;
  fxLayer.appendChild(box);
  if (shake && !reducedMotion()) {
    tableStage.classList.remove('shake-screen');
    void tableStage.offsetWidth;
    tableStage.classList.add('shake-screen');
  }
  setTimeout(() => box.remove(), 1200);
}

export function spawnConfetti() {
  if (reducedMotion()) return;
  const palette = ['#ef4444', '#facc15', '#22c55e', '#3b82f6', '#ec4899', '#a855f7'];
  for (let i = 0; i < 48; i++) {
    const c = document.createElement('div');
    c.className = 'confetti-piece';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = palette[i % palette.length];
    c.style.setProperty('--dur', `${2.1 + Math.random() * 1.6}s`);
    c.style.animationDelay = `${Math.random() * 0.5}s`;
    fxLayer.appendChild(c);
    setTimeout(() => c.remove(), 4200);
  }
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function nameOf(state, id) {
  return state?.players?.find((p) => p.id === id)?.name || '玩家';
}

/** 依序播放伺服器事件動畫，播完後再交由主迴圈套用最新畫面 */
export async function runEvents(events, nextState) {
  if (!events?.length) return;
  const drawPileEl = document.getElementById('draw-pile');
  const discardEl = document.getElementById('discard-pile');
  const side = nextState?.side || 'light';

  for (const ev of events) {
    switch (ev.type) {
      case 'deal': {
        sound.shuffle();
        if (!reducedMotion()) {
          const jobs = [];
          const order = ev.order || [];
          const rounds = Math.min(3, ev.handSize || 3);
          for (let r = 0; r < rounds; r++) {
            for (let i = 0; i < order.length; i++) {
              const target = getPlayerAnchor(order[i]);
              jobs.push(sleep((r * order.length + i) * 45).then(() => flyCard(null, drawPileEl, target, { duration: 300, back: true })));
            }
          }
          await Promise.all(jobs);
        }
        break;
      }

      case 'play': {
        sound.playCard();
        const fromEl = getCardStartAnchor(ev.playerId, ev.card?.id);
        await flyCard(ev.card, fromEl, discardEl, { side, duration: 340, back: ev.faceDown });
        break;
      }

      case 'draw': {
        sound.drawCard();
        const toEl = getPlayerAnchor(ev.playerId);
        const visualCount = Math.min(ev.cards?.length || 1, 5);
        const jobs = [];
        for (let i = 0; i < visualCount; i++) {
          jobs.push(sleep(i * 65).then(() => flyCard(null, drawPileEl, toEl, { duration: 280, back: true })));
        }
        await Promise.all(jobs);
        break;
      }

      case 'teamPass': {
        sound.playCard();
        const fromEl = getPlayerAnchor(ev.from);
        const toEl = getPlayerAnchor(ev.to);
        await flyCard(ev.card, fromEl, toEl, { side, duration: 420, back: !ev.card?.light });
        showToast(`${nameOf(nextState, ev.from)} 傳了一張牌給 ${nameOf(nextState, ev.to)}`, 'info');
        break;
      }

      case 'suggest': {
        if (ev.to === store.meId) {
          store.suggestedCardId = ev.cardId;
          clearTimeout(store.suggestTimer);
          store.suggestTimer = setTimeout(() => { store.suggestedCardId = null; }, 5000);
          showToast(`隊友 ${nameOf(nextState, ev.from)} 建議你出亮起來的那張牌！`, 'success');
        }
        break;
      }

      case 'flip': {
        sound.flip();
        const wave = document.createElement('div');
        wave.className = 'fx-flip-wave';
        fxLayer.appendChild(wave);
        setTimeout(() => wave.remove(), 900);
        showFxBurst('FLIP!', ev.side === 'dark' ? '切換至深面暗黑模式' : '切換回淺面明亮模式', '#a855f7', true);
        await sleep(320);
        break;
      }

      case 'fx': {
        if (ev.kind === 'reverse') {
          sound.reverse();
          showFxBurst('⇄ 反轉', ev.direction > 0 ? '改為順時針' : '改為逆時針', '#38bdf8');
        } else if (ev.kind === 'skip' || ev.kind === 'skip2') {
          sound.skip();
          showFxBurst(ev.kind === 'skip2' ? '⊘×2' : '⊘ 跳過', `${nameOf(nextState, ev.playerId)} 被跳過`, '#f59e0b');
        } else if (ev.kind === 'skipAll') {
          sound.skip();
          showFxBurst('⊘⊘ 全跳', `${nameOf(nextState, ev.playerId)} 再出一回合！`, '#a855f7');
        } else if (ev.kind === 'draw' || ev.kind === 'stack' || ev.kind === 'stackTake') {
          if (ev.pending) {
            sound.reverse();
            showFxBurst('⚡ 萬用 +4！', `等待 ${nameOf(nextState, ev.playerId)} 選擇接受或質疑…`, '#facc15');
          } else {
            sound.heavyHit();
            const label = ev.kind === 'stack' ? `累計 +${ev.total}` : `+${ev.amount}`;
            const sub = ev.kind === 'stack' ? '可疊加更大抽牌牌！' : `${nameOf(nextState, ev.playerId)} 罰抽 ${ev.amount} 張`;
            showFxBurst(label, sub, '#ef4444', (ev.total || ev.amount) >= 4);
          }
        } else if (ev.kind === 'discardAll') {
          sound.playCard();
          showFxBurst('✦ 全丟', `一口氣丟掉 ${ev.count} 張同色牌`, '#22c55e');
        } else if (ev.kind === 'drawColor') {
          sound.heavyHit();
          showFxBurst('抽到指定色', `${nameOf(nextState, ev.playerId)} 必須抽到 ${COLOR_NAMES[ev.color] || ev.color}`, '#ec4899', true);
        } else if (ev.kind === 'roulette') {
          sound.heavyHit();
          showFxBurst('◎ 顏色輪盤', `${nameOf(nextState, ev.playerId)} 請選色翻牌！`, '#f97316', true);
        } else if (ev.kind === 'flexAll') {
          sound.heavyHit();
          showFxBurst('⚡ 彈性全體 +1', `${nameOf(nextState, ev.playerId)} 啟動能力牌！其餘全員抽 1 張`, '#10b981', true);
        } else if (ev.kind === 'linked') {
          sound.reverse();
          showFxBurst('🔗 命運共同體', `${nameOf(nextState, ev.a)} 與 ${nameOf(nextState, ev.b)} 綁定同步抽牌！`, '#6366f1');
        } else if (ev.kind === 'linkedDraw') {
          showToast(`🔗 命運共同體觸發！${nameOf(nextState, ev.to)} 同步抽 ${ev.amount} 張`, 'info');
        } else if (ev.kind === 'dareSkip') {
          sound.penalty();
          showFxBurst('🎲 放棄挑戰', `${nameOf(nextState, ev.playerId)} 罰抽 ${ev.amount} 張`, '#f97316');
        }
        break;
      }

      case 'launcher': {
        drawPileEl.classList.remove('launcher-firing');
        void drawPileEl.offsetWidth;
        drawPileEl.classList.add('launcher-firing');
        setTimeout(() => drawPileEl.classList.remove('launcher-firing'), 900);
        if (ev.total === 0) {
          sound.launcherBlank();
          showFxBurst('💨 空發！', `${nameOf(nextState, ev.playerId)} 幸運躲過一劫（0 張）`, '#14b8a6');
        } else if (ev.total >= 3) {
          sound.launcherBurst(ev.total);
          showFxBurst(`💥 暴擊 +${ev.total}！`, `發牌機狂噴 ${ev.total} 張給 ${nameOf(nextState, ev.playerId)}！`, '#ef4444', true);
        } else {
          sound.launcherBurst(ev.total);
          showFxBurst(`⚡ 發牌機 +${ev.total}`, `${nameOf(nextState, ev.playerId)} 噴出 ${ev.total} 張`, '#14b8a6');
        }
        await sleep(360);
        break;
      }

      case 'powerReset': {
        sound.flip();
        showFxBurst('⚡ 能力牌重置！', '全員能力牌已恢復綠面可用', '#10b981');
        break;
      }

      case 'pointResult': {
        sound.heavyHit();
        const names = (ev.topIds || []).map((id) => nameOf(nextState, id)).join('、');
        showFxBurst('👆 指認揭曉！', `${names} 最高票，罰抽 ${ev.penalty} 張！`, '#6366f1', true);
        break;
      }

      case 'dareResult': {
        if (ev.passed) {
          sound.uno();
          showFxBurst('🎉 挑戰過關！', `${nameOf(nextState, ev.targetId)} 免除罰抽！`, '#22c55e');
        } else {
          sound.penalty();
          showFxBurst('👎 挑戰未過！', `${nameOf(nextState, ev.targetId)} 罰抽 ${ev.penalty} 張`, '#ef4444', true);
        }
        break;
      }

      case 'swap': {
        sound.reverse();
        showFxBurst('⇆ 交換手牌', `${nameOf(nextState, ev.a)} ⇄ ${nameOf(nextState, ev.b)}`, '#f59e0b');
        break;
      }

      case 'rotate': {
        sound.shuffle();
        showFxBurst('0 全員傳牌', ev.direction > 0 ? '順時針交換手牌！' : '逆時針交換手牌！', '#38bdf8');
        break;
      }

      case 'challenge4': {
        if (ev.guilty) {
          sound.uno();
          showFxBurst('🚨 質疑成功！', `${nameOf(nextState, ev.offenderId)} 手上有同色牌偷出 +4，改罰抽 4 張！`, '#22c55e', true);
        } else {
          sound.heavyHit();
          showFxBurst('💥 質疑失敗 +6！', `${nameOf(nextState, ev.offenderId)} 清白！${nameOf(nextState, ev.challengerId)} 罰抽 6 張`, '#ef4444', true);
        }
        await sleep(360);
        break;
      }

      case 'uno': {
        sound.uno();
        if (ev.early) {
          showToast(`🔔 ${nameOf(nextState, ev.playerId)} 預先喊了 UNO！`, 'success');
        } else {
          showFxBurst('UNO!', `${nameOf(nextState, ev.playerId)} 只剩一張牌！`, '#facc15', true);
        }
        break;
      }

      case 'caught': {
        sound.penalty();
        showFxBurst('抓包！', `${nameOf(nextState, ev.target)} 忘記喊 UNO，罰抽 ${ev.amount} 張`, '#ef4444', true);
        break;
      }

      case 'liarReveal': {
        if (ev.lied) {
          sound.penalty();
          showFxBurst('說謊抓包！', `${nameOf(nextState, ev.playerId)} 實際出了 ${formatFace(ev.card?.light)}，罰抽懲罰牌！`, '#ec4899', true);
        } else {
          sound.uno();
          showFxBurst('冤枉好人！', `${nameOf(nextState, ev.playerId)} 真的出了 ${formatFace(ev.declared)}，${nameOf(nextState, ev.challengerId)} 罰抽！`, '#22c55e');
        }
        await sleep(360);
        break;
      }

      case 'eliminate': {
        sound.heavyHit();
        showFxBurst('OUT 淘汰！', `${nameOf(nextState, ev.playerId)} 手牌達 25 張出局`, '#dc2626', true);
        break;
      }

      case 'turn': {
        if (ev.playerId === store.meId) sound.myTurn();
        break;
      }

      case 'win': {
        sound.win();
        spawnConfetti();
        break;
      }
    }
  }
}
