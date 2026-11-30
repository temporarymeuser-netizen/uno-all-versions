import { baseMode, extendMode } from './base.js';

export default extendMode(baseMode, {
  id: 'teams',
  name: 'UNO 團體版',
  tagline: '預設 2v2 組隊，互看隊友手牌、限次傳牌與建議出牌',
  badge: '組隊',
  accent: '#0ea5e9',
  minPlayers: 4,
  defaultTeams: { enabled: true, count: 2 },
  defaults: {
    teamPass: true,
    passLimit: 3,
  },
});
