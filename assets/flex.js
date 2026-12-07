/*
 * PAC-12 flex week detection.
 *
 * The PAC-12 plays a 13th regular-season game in its final weekend: every team
 * replays a conference opponent it already faced. Those replays count toward
 * overall W-L but not toward conference W-L.
 *
 * Works in the browser (window.SGFlex) and under node (module.exports).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SGFlex = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FLEX_CONF = "PAC-12";

  function dayKey(dateStr) {
    var t = new Date(dateStr);
    if (isNaN(t.getTime())) return String(dateStr || "").slice(0, 10);
    return t.toISOString().slice(0, 10);
  }

  // Conference title games are the same-conference games played on championship
  // weekend (early December). Only those count as title games. ESPN does not
  // include a title game in conference W-L, only in overall W-L.
  function ccgDateInWindow(dateStr) {
    var d = new Date(dateStr || "");
    if (isNaN(d.getTime())) return false;
    return d.getMonth() === 11 && d.getDate() >= 1 && d.getDate() <= 7;
  }

  // Return the conference title games, completed or not. Each entry has the
  // conference, both teams, the game itself, and when completed the real score
  // and winner. Parameters match findFlexGameIds.
  function findCcgGames(games, idToSag, confOf) {
    var out = [];
    if (!games || !idToSag || !confOf) return out;
    games.forEach(function (g) {
      if (!ccgDateInWindow(g.date)) return;
      var h = idToSag[g.homeId];
      var a = idToSag[g.awayId];
      if (!h || !a) return;
      var ch = confOf(h), ca = confOf(a);
      if (!ch || ch !== ca || ch === "I-A IND.") return;
      var home = h.team, away = a.team;
      var completed = !!(g.completed && g.homeScore !== null && g.awayScore !== null);
      var winner = null, loser = null;
      if (completed) {
        if (g.homeScore > g.awayScore) { winner = home; loser = away; }
        else { winner = away; loser = home; }
      }
      out.push({
        id: g.id, game: g, conf: ch,
        home: home, away: away, a: home, b: away,
        completed: completed, homeScore: g.homeScore, awayScore: g.awayScore,
        winner: winner, loser: loser
      });
    });
    return out;
  }

  // Return { gameId: true } for conference title games, completed or not.
  function findCcgGameIds(games, idToSag, confOf) {
    var ids = {};
    findCcgGames(games, idToSag, confOf).forEach(function (m) { ids[m.id] = true; });
    return ids;
  }

  // Return { gameId: true } for the flex week games.
  //
  // games     : ESPN game list
  // idToSag   : ESPN id -> Sagarin team object (needs .team and .conference)
  // confOf    : function (sagTeam) -> merged conference name
  //
  // Only the PAC-12 uses this format. The championship game is the lone PAC-12
  // conference game the following weekend, so the regular-season cutoff is the
  // last day with more than one PAC-12 conference game. Games after that cutoff
  // (the title game) are never flex games.
  function findFlexGameIds(games, idToSag, confOf) {
    var ids = {};
    if (!games || !idToSag || !confOf) return ids;

    var confGames = [];
    games.forEach(function (g) {
      var h = idToSag[g.homeId];
      var a = idToSag[g.awayId];
      if (!h || !a) return;
      var ch = confOf(h);
      var ca = confOf(a);
      if (ch !== ca || ch !== FLEX_CONF) return;
      confGames.push({ game: g, home: h, away: a, day: dayKey(g.date) });
    });
    if (confGames.length < 2) return ids;

    var countByDay = {};
    confGames.forEach(function (x) {
      countByDay[x.day] = (countByDay[x.day] || 0) + 1;
    });
    var cutoff = null;
    Object.keys(countByDay).forEach(function (day) {
      if (countByDay[day] > 1 && (cutoff === null || day > cutoff)) cutoff = day;
    });
    if (cutoff === null) return ids;

    var pairGames = {};
    confGames.forEach(function (x) {
      if (x.day > cutoff) return;
      var key = [x.home.team, x.away.team].sort().join("|");
      (pairGames[key] = pairGames[key] || []).push(x.game);
    });

    Object.keys(pairGames).forEach(function (key) {
      var gs = pairGames[key];
      if (gs.length < 2) return;
      gs.sort(function (a, b) { return new Date(a.date) - new Date(b.date); });
      // Every rematch after the first meeting is a flex game.
      for (var i = 1; i < gs.length; i++) ids[gs[i].id] = true;
    });
    return ids;
  }

  return {
    findFlexGameIds: findFlexGameIds,
    findCcgGames: findCcgGames,
    findCcgGameIds: findCcgGameIds
  };
});
