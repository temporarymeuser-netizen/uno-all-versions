import { F, LIGHT_COLORS } from '../engine/Card.js';
import { baseMode, extendMode } from './base.js';

const COLOR_VALUES = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', 'skip', 'reverse', 'draw2'];
const WILD_VALUES = ['wild', 'wild4'];

export default extendMode(baseMode, {
  id: 'liar',
  name: 'UNO 吹牛版',
  tagline: '蓋牌宣告唬人！4 秒不卡節奏抓包窗，說謊 +4、冤枉 +2',
  badge: '心機',
  accent: '#ec4899',
  allowFaceDown: true,
  defaults: {
    challenge4: false,
    liarWindowMs: 4000,
    liarLiePenalty: 4,
    liarFalsePenalty: 2,
  },

  declarable() {
    return { colors: LIGHT_COLORS, values: [...COLOR_VALUES, ...WILD_VALUES] };
  },

  buildDeclaredFace(g, decl) {
    if (!decl || typeof decl.value !== 'string') return null;
    if (WILD_VALUES.includes(decl.value)) return F('wild', decl.value);
    if (LIGHT_COLORS.includes(decl.color) && COLOR_VALUES.includes(decl.value)) {
      return F(decl.color, decl.value);
    }
    return null;
  },
});
