/**
 * 組隊管理：分隊、隊友可見性、隊伍判定。
 * 座位交錯分隊（seat % teamCount），4 人 2 隊時隊友自然坐對面。
 */
export const TEAM_NAMES = ['紅隊', '藍隊', '綠隊', '黃隊'];

export class TeamManager {
  constructor(players, cfg) {
    const count = Math.max(2, Math.min(4, Number(cfg?.count) || 2));
    this.enabled = !!cfg?.enabled && players.length >= count * 2;
    this.count = this.enabled ? count : 0;
    this.players = players;
    players.forEach((p, i) => { p.team = this.enabled ? i % count : null; });
  }

  sameTeam(a, b) {
    if (!this.enabled || !a || !b) return false;
    return a.team === b.team;
  }

  teammates(p) {
    if (!this.enabled) return [];
    return this.players.filter((o) => o !== p && o.team === p.team);
  }

  /** viewer 是否能看到 target 的手牌 */
  canSee(viewer, target) {
    if (!viewer || !target) return false;
    return viewer === target || this.sameTeam(viewer, target);
  }

  /** 尚未全員淘汰的隊伍 */
  aliveTeams() {
    const set = new Set();
    for (const p of this.players) if (!p.eliminated) set.add(p.team);
    return [...set];
  }

  info() {
    if (!this.enabled) return { enabled: false, count: 0, names: [] };
    return { enabled: true, count: this.count, names: TEAM_NAMES.slice(0, this.count) };
  }
}
