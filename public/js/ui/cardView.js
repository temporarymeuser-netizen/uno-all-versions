import { VALUE_META } from '../i18n.js';

function buildFaceEl(face, roleClass, isDarkSide = false) {
  const el = document.createElement('div');
  if (!face) {
    el.className = `face ${roleClass}`;
    el.innerHTML = `<span class="uno-mark">UNO</span>`;
    return el;
  }
  const meta = VALUE_META[face.value] || { glyph: face.value, corner: face.value, sub: '' };
  el.className = `face ${roleClass} c-${face.color}${isDarkSide && face.color === 'wild' ? ' dark-wild' : ''}`;
  const flexRibbon = face.color2 ? `<span class="flex-color2 c-${face.color2}" title="雙色彈性牌"></span>` : '';
  const powerBadge = face.flipPower ? `<span class="power-flip-ico" title="打出可翻轉自身能力牌">⟳</span>` : '';
  el.innerHTML = `
    ${flexRibbon}
    ${powerBadge}
    <span class="corner tl">${meta.corner}</span>
    <div class="face-oval"></div>
    <div class="face-center">
      <span>${meta.glyph}</span>
      ${meta.sub ? `<span class="face-sub">${meta.sub}</span>` : ''}
    </div>
    <span class="corner br">${meta.corner}</span>
  `;
  return el;
}

/**
 * 建立 UNO 卡牌 DOM（支援 3D Flip 雙面與卡背）
 * @param {object|null} card  { id, light, dark, hidden }
 * @param {object} opts       { side: 'light'|'dark', size: ''|'xs'|'sm'|'md', showBack?: bool }
 */
export function createCardEl(card, opts = {}) {
  const side = opts.side || 'light';
  const el = document.createElement('div');
  el.className = `card${opts.size ? ` card-${opts.size}` : ''}`;
  if (card?.id) el.dataset.cardId = card.id;

  const inner = document.createElement('div');
  inner.className = 'card-inner';

  if (!card || card.hidden || (!card.light && !card.dark)) {
    el.classList.add('card-back');
    inner.appendChild(buildFaceEl(null, 'face-back'));
    el.appendChild(inner);
    return el;
  }

  // Flip 雙面卡：front 放 light，back 放 dark（透過 .show-back 做 3D 翻轉）
  if (card.dark && card.light) {
    el.classList.add('two-sided');
    inner.appendChild(buildFaceEl(card.light, 'face-front', false));
    inner.appendChild(buildFaceEl(card.dark, 'face-back', true));
    if (side === 'dark') el.classList.add('show-back');
  } else if (card.light) {
    if (opts.showBack) {
      el.classList.add('card-back');
      inner.appendChild(buildFaceEl(null, 'face-back'));
    } else {
      inner.appendChild(buildFaceEl(card.light, 'face-front', false));
    }
  } else if (card.dark) {
    // 只有 dark 面（Flip 對手反面可見）
    inner.appendChild(buildFaceEl(card.dark, 'face-front', true));
  }

  el.appendChild(inner);
  return el;
}
