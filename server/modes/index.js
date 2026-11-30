import classic from './classic.js';
import noMercy from './noMercy.js';
import flip from './flip.js';
import allWild from './allWild.js';
import liar from './liar.js';
import teams from './teams.js';
import attack from './attack.js';
import flex from './flex.js';
import party from './party.js';
import dare from './dare.js';

export const MODES = {
  classic,
  noMercy,
  flip,
  flex,
  allWild,
  party,
  teams,
  dare,
  attack,
  liar,
};

export function getMode(id) {
  return MODES[id] || null;
}

export function listModesForLobby() {
  return Object.values(MODES).map((m) => ({
    id: m.id,
    name: m.name,
    tagline: m.tagline,
    badge: m.badge,
    accent: m.accent,
    minPlayers: m.minPlayers,
    maxPlayers: m.maxPlayers,
    defaultTeams: m.defaultTeams || null,
    defaults: m.defaults,
    comingSoon: false,
  }));
}
