// Owner (2026-12-01, ADR-0063 PROPOSED): leagues and ranked play are hidden on the web
// for now: no Leagues page or tab, no league cards, no ranked windows in the lobbies,
// no ranked-window push. One switch, kept so they come back by flipping it. What runs
// behind them (league points, the windows' grouping) is unchanged.
export const LEAGUES_AND_RANKED_SHOWN: boolean = false;
