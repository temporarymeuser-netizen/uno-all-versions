import { baseMode, extendMode } from './base.js';

export default extendMode(baseMode, {
  id: 'classic',
  name: 'UNO 經典版',
  tagline: '標準 108 張牌，支援 +4 質疑、可選疊加與搶出',
  badge: '經典',
  accent: '#ef4444',
});
