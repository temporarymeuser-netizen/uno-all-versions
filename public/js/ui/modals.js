import { COLOR_NAMES, VALUE_META, TEAM_NAMES, MODE_RULES, formatFace } from '../i18n.js';
import { createCardEl } from './cardView.js';

const backdrop = document.getElementById('modal-backdrop');
const box = document.getElementById('modal-box');

let currentCloseable = true;

backdrop.addEventListener('click', (e) => {
  if (e.target === backdrop && currentCloseable) closeModal();
});

export function closeModal() {
  backdrop.classList.add('hidden');
  box.classList.remove('modal-wide');
  box.innerHTML = '';
}

function openModal(html, { closeable = true, wide = false } = {}) {
  currentCloseable = closeable;
  box.classList.toggle('modal-wide', !!wide);
  box.innerHTML = html;
  backdrop.classList.remove('hidden');
}

/** 選色彈窗（淺面紅黃藍綠 / 深面粉青橙紫） */
export function askColor(colors, title = '選擇顏色', sub = '請指定接下來的出牌顏色') {
  return new Promise((resolve) => {
    openModal(
      `<h3 class="modal-title">${title}</h3>
       <p class="modal-sub">${sub}</p>
       <div class="color-picker-grid">
         ${colors.map((c) => `<button class="color-btn c-${c}" data-color="${c}">${COLOR_NAMES[c] || c}</button>`).join('')}
       </div>`,
      { closeable: true },
    );
    box.querySelectorAll('.color-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.dataset.color;
        closeModal();
        resolve(val);
      });
    });
    const onCancel = (e) => {
      if (e.target === backdrop) { backdrop.removeEventListener('click', onCancel); resolve(null); }
    };
    backdrop.addEventListener('click', onCancel);
  });
}

/** 選目標玩家彈窗（7 換牌 / 指定 +2 / 強制換牌） */
export function askTarget(players, title = '選擇目標玩家', sub = '請點擊要指定的玩家') {
  return new Promise((resolve) => {
    openModal(
      `<h3 class="modal-title">${title}</h3>
       <p class="modal-sub">${sub}</p>
       <div class="target-list">
         ${players.map((p) => `
           <button class="target-btn" data-id="${p.id}">
             <span>${p.name}${p.team != null ? `（${TEAM_NAMES[p.team]}）` : ''}</span>
             <span class="badge">${p.count} 張</span>
           </button>`).join('')}
       </div>`,
      { closeable: true },
    );
    box.querySelectorAll('.target-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.id;
        closeModal();
        resolve(id);
      });
    });
    const onCancel = (e) => {
      if (e.target === backdrop) { backdrop.removeEventListener('click', onCancel); resolve(null); }
    };
    backdrop.addEventListener('click', onCancel);
  });
}

/** Liar 蓋牌宣告彈窗：只開放目前合法可宣告的牌面 */
export function askLiarDeclare(state) {
  return new Promise((resolve) => {
    const decl = state.mode.declarable;
    const top = state.topFace;
    const activeColor = state.activeColor;
    let selectedColor = activeColor || decl.colors[0];
    let selectedValue = null;

    const isLegal = (color, value) => {
      if (state.stack) return value === 'wild4' || (value === 'draw2' && state.stack.min <= 2);
      if (value === 'wild' || value === 'wild4') return true;
      if (color === activeColor) return true;
      return top && value === top.value;
    };

    const render = () => {
      openModal(
        `<h3 class="modal-title">蓋牌吹牛宣告</h3>
         <p class="modal-sub">選擇你要口頭宣告的牌面（必須符合目前出牌規則，其他玩家有 4 秒可抓包！）</p>
         <div class="color-picker-grid" style="grid-template-columns:repeat(4,1fr);gap:8px;">
           ${decl.colors.map((c) => `
             <button class="color-btn c-${c}" data-c="${c}" style="height:42px;font-size:14px;opacity:${selectedColor === c ? 1 : 0.45};transform:${selectedColor === c ? 'scale(1.04)' : 'none'}">${COLOR_NAMES[c]}</button>
           `).join('')}
         </div>
         <div class="decl-values-grid">
           ${decl.values.map((v) => {
             const wild = v === 'wild' || v === 'wild4';
             const ok = isLegal(wild ? 'wild' : selectedColor, v);
             const label = VALUE_META[v]?.corner || v;
             return `<button class="decl-chip${selectedValue === v ? ' selected' : ''}" data-v="${v}" ${ok ? '' : 'disabled style="opacity:0.25;cursor:not-allowed"'}>${label}</button>`;
           }).join('')}
         </div>
         <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:16px;">
           <button id="decl-cancel" class="btn btn-ghost">取消</button>
           <button id="decl-confirm" class="btn btn-accent" ${selectedValue ? '' : 'disabled'}>確認蓋牌出牌</button>
         </div>`,
        { closeable: true },
      );

      box.querySelectorAll('[data-c]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedColor = b.dataset.c;
          if (selectedValue && selectedValue !== 'wild' && selectedValue !== 'wild4' && !isLegal(selectedColor, selectedValue)) {
            selectedValue = null;
          }
          render();
        });
      });
      box.querySelectorAll('[data-v]').forEach((b) => {
        b.addEventListener('click', () => {
          selectedValue = b.dataset.v;
          render();
        });
      });
      box.querySelector('#decl-cancel')?.addEventListener('click', () => { closeModal(); resolve(null); });
      box.querySelector('#decl-confirm')?.addEventListener('click', () => {
        if (!selectedValue) return;
        const wild = selectedValue === 'wild' || selectedValue === 'wild4';
        closeModal();
        resolve({ color: wild ? 'wild' : selectedColor, value: selectedValue });
      });
    };
    render();
  });
}

/** 伺服器 Pending 互動彈窗（+4 質疑 / 顏色輪盤 / Flip 選色） */
export function showPendingModal(state, onResolve) {
  const pend = state.pending;
  if (!pend) return;
  if (pend.kind === 'chooseColor' || pend.kind === 'roulette') {
    const title = pend.kind === 'roulette' ? '◎ 顏色輪盤' : '選擇翻面後的顏色';
    const sub = pend.kind === 'roulette' ? '請選一種顏色，你必須翻牌直到出現該顏色！' : '翻面後的頂牌為萬用牌，請指定顏色';
    openModal(
      `<h3 class="modal-title">${title}</h3>
       <p class="modal-sub">${sub}</p>
       <div class="color-picker-grid">
         ${state.colors.map((c) => `<button class="color-btn c-${c}" data-c="${c}">${COLOR_NAMES[c] || c}</button>`).join('')}
       </div>`,
      { closeable: false },
    );
    box.querySelectorAll('.color-btn').forEach((b) => {
      b.addEventListener('click', () => { closeModal(); onResolve(b.dataset.c); });
    });
  } else if (pend.kind === 'challenge4') {
    const offender = state.players.find((p) => p.id === pend.data.offenderId)?.name || '上家';
    openModal(
      `<h3 class="modal-title">萬用 +4 質疑</h3>
       <p class="modal-sub"><strong>${offender}</strong> 對你打出了萬用 +4！你覺得他手上其實有同色牌嗎？<br/>質疑成功：對方改抽 4 張；質疑失敗：你改抽 6 張。</p>
       <div style="display:flex;gap:10px;justify-content:flex-end;">
         <button id="ch-accept" class="btn btn-secondary">認命抽 4 張</button>
         <button id="ch-fight" class="btn btn-danger">提出質疑！</button>
       </div>`,
      { closeable: false },
    );
    box.querySelector('#ch-accept')?.addEventListener('click', () => { closeModal(); onResolve('accept'); });
    box.querySelector('#ch-fight')?.addEventListener('click', () => { closeModal(); onResolve('challenge'); });
  } else if (pend.kind === 'pointTaken') {
    const others = state.players.filter((p) => p.id !== state.me?.id && !p.eliminated);
    openModal(
      `<h3 class="modal-title">👆 全員指認！</h3>
       <p class="modal-sub">6 秒內指認一位玩家！每被指 1 票就要抽 1 張（上限 5 張），並同步解除場上的命運共同體。</p>
       <div class="target-list">
         ${others.map((p) => `
           <button class="target-btn" data-id="${p.id}">
             <span>${p.name}</span>
             <span class="badge">${p.count} 張</span>
           </button>`).join('')}
       </div>`,
      { closeable: false },
    );
    box.querySelectorAll('.target-btn').forEach((b) => {
      b.addEventListener('click', () => { closeModal(); onResolve(b.dataset.id); });
    });
  } else if (pend.kind === 'dareChoice') {
    const pr = pend.data.prompt;
    openModal(
      `<h3 class="modal-title">🎲 大冒險挑戰！</h3>
       <p class="modal-sub">你被指定接受以下 <strong>${pr.kind}</strong> 挑戰，或是直接罰抽 <strong>${pend.data.penalty}</strong> 張牌：</p>
       <div class="invite-banner" style="margin-bottom:16px;font-weight:800;line-height:1.5;">「${pr.text}」</div>
       <div style="display:flex;gap:10px;justify-content:flex-end;">
         <button id="dare-draw" class="btn btn-secondary">認命罰抽 ${pend.data.penalty} 張</button>
         <button id="dare-accept" class="btn btn-primary">接受挑戰！</button>
       </div>`,
      { closeable: false },
    );
    box.querySelector('#dare-draw')?.addEventListener('click', () => { closeModal(); onResolve('draw'); });
    box.querySelector('#dare-accept')?.addEventListener('click', () => { closeModal(); onResolve('accept'); });
  } else if (pend.kind === 'darePerform') {
    const pr = pend.data.prompt;
    openModal(
      `<h3 class="modal-title">🎤 挑戰進行中（${pr.kind}）</h3>
       <div class="invite-banner" style="margin:12px 0 18px;font-weight:800;font-size:16px;line-height:1.5;">「${pr.text}」</div>
       <p class="modal-sub">完成後點擊「我完成了！」，其他玩家有 5 秒可驗證。</p>
       <div style="display:flex;gap:10px;justify-content:flex-end;">
         <button id="dare-giveup" class="btn btn-ghost">放棄（罰抽 ${pend.data.penalty} 張）</button>
         <button id="dare-done" class="btn btn-primary">我完成了！</button>
       </div>`,
      { closeable: false },
    );
    box.querySelector('#dare-giveup')?.addEventListener('click', () => { closeModal(); onResolve('giveup'); });
    box.querySelector('#dare-done')?.addEventListener('click', () => { closeModal(); onResolve('done'); });
  } else if (pend.kind === 'dareVeto') {
    const targetName = state.players.find((p) => p.id === pend.data.targetId)?.name || '玩家';
    openModal(
      `<h3 class="modal-title">⚖️ 大冒險驗證</h3>
       <p class="modal-sub"><strong>${targetName}</strong> 宣告已完成「${pend.data.prompt.text}」，你覺得過關嗎？</p>
       <div style="display:flex;gap:10px;justify-content:flex-end;">
         <button id="dare-veto" class="btn btn-danger">不算！👎</button>
         <button id="dare-ok" class="btn btn-primary">通過 👍（免罰抽）</button>
       </div>`,
      { closeable: false },
    );
    box.querySelector('#dare-veto')?.addEventListener('click', () => { closeModal(); onResolve('veto'); });
    box.querySelector('#dare-ok')?.addEventListener('click', () => { closeModal(); onResolve('approve'); });
  }
}

/** 查看隊友手牌與建議出牌 */
export function showTeammateModal(mate, side, onSuggest) {
  openModal(
    `<h3 class="modal-title">隊友 ${mate.name} 的手牌（${mate.hand.length} 張）</h3>
     <p class="modal-sub">點擊任一張牌可對隊友送出「建議出牌」發光提示！</p>
     <div id="mate-cards-wrap" class="mate-cards-wrap"></div>
     <div style="display:flex;justify-content:flex-end;">
       <button id="mate-close" class="btn btn-secondary">關閉</button>
     </div>`,
    { closeable: true, wide: true },
  );
  const wrap = box.querySelector('#mate-cards-wrap');
  for (const c of mate.hand) {
    const btn = document.createElement('button');
    btn.className = 'mate-card-btn';
    btn.title = `建議隊友出 ${formatFace(side === 'dark' && c.dark ? c.dark : c.light)}`;
    btn.appendChild(createCardEl(c, { side, size: 'sm' }));
    btn.addEventListener('click', () => {
      onSuggest(mate.id, c.id);
      closeModal();
    });
    wrap.appendChild(btn);
  }
  box.querySelector('#mate-close')?.addEventListener('click', closeModal);
}

export const SCENES = [
  { id: 'random',    name: '🎲 隨機場景（每局換）', img: null },
  { id: 'picnic',    name: '☀️ 陽光野餐', img: '/assets/table-light.jpg' },
  { id: 'beach',     name: '🏖️ 熱帶沙灘', img: '/assets/table-beach.jpg' },
  { id: 'casino',    name: '🎰 星光賭城', img: '/assets/table-casino.jpg' },
  { id: 'pirate',    name: '🏴‍☠️ 海盜甲板', img: '/assets/table-pirate.jpg' },
  { id: 'sakura',    name: '🌸 櫻花庭園', img: '/assets/table-sakura.jpg' },
  { id: 'starlight', name: '🌙 奇幻星夜', img: '/assets/table-dark.jpg' },
];

/** 牌桌場景選擇彈窗 */
export function showSceneModal(currentScene, onSelect) {
  openModal(
    `<h3 class="modal-title">🎨 選擇牌桌場景</h3>
     <p class="modal-sub">可指定喜愛的主題，或選「🎲 隨機場景」讓每局開局自動隨機切換（Flip 深面時會自動切換為奇幻星夜）。</p>
     <div class="scene-grid">
       ${SCENES.map((s) => `
         <button class="scene-card${s.id === currentScene ? ' selected' : ''}" data-scene="${s.id}">
           <div class="scene-thumb" style="${s.img ? `background-image:url('${s.img}')` : 'background:linear-gradient(135deg,#f43f5e,#f59e0b,#10b981,#3b82f6,#8b5cf6);display:flex;align-items:center;justify-content:center;font-size:34px;'}">${s.img ? '' : '🎲'}</div>
           <div class="scene-meta">
             <span>${s.name}</span>
             ${s.id === currentScene ? '<span class="scene-check">✓</span>' : ''}
           </div>
         </button>`).join('')}
     </div>
     <div style="display:flex;justify-content:flex-end;">
       <button id="scene-close" class="btn btn-secondary">關閉</button>
     </div>`,
    { closeable: true, wide: true },
  );
  box.querySelectorAll('.scene-card').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelect(btn.dataset.scene);
      closeModal();
    });
  });
  box.querySelector('#scene-close')?.addEventListener('click', closeModal);
}

/** 玩法說明彈窗 */
export function showRulesModal(modeId, modeName) {
  const lines = MODE_RULES[modeId] || ['標準 UNO 規則'];
  openModal(
    `<h3 class="modal-title">${modeName}・規則說明</h3>
     <ul style="padding-left:20px;line-height:1.7;color:var(--text);margin:10px 0 18px;">
       ${lines.map((l) => `<li>${l}</li>`).join('')}
     </ul>
     <div style="display:flex;justify-content:flex-end;">
       <button id="rules-close" class="btn btn-primary">知道了</button>
     </div>`,
    { closeable: true },
  );
  box.querySelector('#rules-close')?.addEventListener('click', closeModal);
}

/** 勝敗結算彈窗 */
export function showResultsModal(state, isHost, { onPlayAgain, onBackLobby, onLeaveRoom }) {
  const w = state.winner;
  const title = w?.team != null
    ? `🏆 ${TEAM_NAMES[w.team]} 獲勝！`
    : `🏆 ${state.players.find((p) => p.id === w?.by)?.name || '玩家'} 獲勝！`;
  const sub = w?.reason === 'lastStanding' ? '其餘玩家皆已淘汰，最終存活者奪冠！' : '率先出完所有手牌！';
  openModal(
    `<h3 class="modal-title">${title}</h3>
     <p class="modal-sub">${sub}</p>
     <table class="results-table">
       <thead><tr><th>玩家</th><th>狀態</th><th>剩餘牌</th><th>手牌點數</th></tr></thead>
       <tbody>
         ${(state.results || []).map((r) => `
           <tr class="${r.winner ? 'win-row' : ''}">
             <td>${r.name}${r.team != null ? ` (${TEAM_NAMES[r.team]})` : ''}</td>
             <td>${r.winner ? '👑 勝' : (r.eliminated ? '淘汰' : '—')}</td>
             <td>${r.cards} 張</td>
             <td>${r.points} 分</td>
           </tr>`).join('')}
       </tbody>
     </table>
     <div style="display:flex;gap:10px;justify-content:flex-end;align-items:center;flex-wrap:wrap;">
       ${isHost
         ? `<button id="res-lobby" class="btn btn-secondary">返回大廳</button>
            <button id="res-again" class="btn btn-primary">再來一局</button>`
         : `<span class="hint-text" style="margin-right:auto;">等待房主開新局或返回大廳…</span>
            <button id="res-leave" class="btn btn-ghost">離開房間</button>`}
     </div>`,
    { closeable: false },
  );
  box.querySelector('#res-lobby')?.addEventListener('click', () => { onBackLobby?.(); });
  box.querySelector('#res-again')?.addEventListener('click', () => { onPlayAgain?.(); });
  box.querySelector('#res-leave')?.addEventListener('click', () => { onLeaveRoom?.(); });
}
