/* Predictions_with_Totals_and_Moneylines: the regular block, the experimental
   home/away block, and the eigenvector block. */
(function () {
  "use strict";
  var SG = window.SG;

  var sortState = { regular: { key: "num", dir: 1 }, experimental: { key: "num", dir: 1 }, eigenvector: { key: "num", dir: 1 } };
  var currentSet = "regular";
  var search = "";
  var conf = "";
  var group = "";
  var showDetail = false;

  // The Site column already shows the home team. The favorite's rank sits in
  // the sortable ranking column, and the underdog's rank leads its own cell, so
  // the badge is in front of the team on both sides. The rank slot has a fixed
  // width, so the logos line up whether or not a team is ranked.
  function favCell(p) {
    return SG.teamLink(p.favorite, SG.teamLogo(p.favorite) + SG.esc(SG.teamFull(p.favorite)));
  }
  function dogCell(p) {
    return SG.teamLink(p.underdog, SG.apBadge(p.underdog) + SG.teamLogo(p.underdog) + SG.esc(SG.teamFull(p.underdog)));
  }

  // Favorite team's poll rank, used by the sortable ranking column. Unranked
  // games sort last.
  function favRankVal(p) {
    var r = SG.apRank(p.favorite);
    return (r === null || r === undefined) ? Infinity : r;
  }
  function favRankCell(p) {
    var r = SG.apRank(p.favorite);
    return r ? '<span class="ap-badge">' + SG.esc(SG.rankLabel()) + " " + r + "</span>" : '<span class="dim">-</span>';
  }

  // ESPN game for a prediction row, used by the live score column.
  function liveGame(p) {
    return SG.live && SG.live.gameFor ? SG.live.gameFor(p.favorite, p.underdog) : null;
  }

  // The live record wins once ESPN has it. Otherwise fall back to a score the
  // weekly fetch already saved for a completed game.
  function liveRecord(p) {
    var g = liveGame(p);
    if (!g || !SG.live) return null;
    var rec = SG.live.of(g.id);
    if (rec && (rec.state === "in" || rec.state === "post")) return rec;
    if (g.completed && g.homeScore !== null && g.homeScore !== undefined &&
        g.awayScore !== null && g.awayScore !== undefined) {
      return {
        state: "post", detail: "Final",
        away: { score: g.awayScore }, home: { score: g.homeScore }
      };
    }
    return null;
  }

  // The table reads favorite then underdog, so show the score in that order
  // even though the ESPN record stores it by home and away.
  function scoreParts(p) {
    var g = liveGame(p);
    var rec = SG.live ? liveRecord(p) : null;
    if (!g || !rec || !SG.state.sagToEspn) return null;
    var et = SG.state.sagToEspn[p.favorite];
    if (!et) return null;
    var favHome = String(g.homeId) === String(et.id);
    var fav = favHome ? (rec.home && rec.home.score) : (rec.away && rec.away.score);
    var dog = favHome ? (rec.away && rec.away.score) : (rec.home && rec.home.score);
    return {
      rec: rec,
      fav: fav,
      dog: dog,
      text: (fav === null || fav === undefined ? "-" : fav) + "-" + (dog === null || dog === undefined ? "-" : dog)
    };
  }

  function scoreCell(p) {
    var s = scoreParts(p);
    if (!s) return '<span class="dim">-</span>';
    var live = s.rec.state === "in" ? " live" : "";
    var status = s.rec.detail || (s.rec.state === "in" ? "Live" : "Final");
    return '<span class="score-cell"><span class="score-nums">' + SG.esc(s.text) + "</span>" +
      '<span class="score-status' + live + '">' + SG.esc(status) + "</span></span>";
  }

  function scoreVal(p) {
    var s = scoreParts(p);
    return s ? s.text : "";
  }

  // ESPN's TV file for the same game, which carries the betting line.
  function tvGameFor(p) {
    var g = liveGame(p);
    if (!g || !SG.state.tv) return null;
    var games = SG.state.tv.games || [];
    for (var i = 0; i < games.length; i++) {
      if (String(games[i].id) === String(g.id)) return games[i];
    }
    return null;
  }

  // The actual line as posted by ESPN. The spread is the home team's line:
  // negative means the home team is favored, positive means the away team is.
  // A finished game uses the closing number from ESPN's odds endpoint, because
  // the weekly TV file may have dropped the line by the time the game ends.
  function marketLine(p) {
    var g = liveGame(p);
    var rec = SG.live ? liveRecord(p) : null;
    var final = rec && rec.state === "post";
    var closing = final && g && SG.live && SG.live.oddsFor ? SG.live.oddsFor(g.id) : null;
    if (closing) return { spread: closing.spread, text: closing.details };
    if (final && g && SG.live && SG.live.ensureOdds) SG.live.ensureOdds(g.id);
    var tv = tvGameFor(p);
    var spread = tv && tv.spread !== null && tv.spread !== undefined ? Number(tv.spread) : NaN;
    if (!tv || isNaN(spread)) return null;
    return {
      spread: spread,
      text: tv.details || (spread < 0 ? "-" : "+") + Math.abs(spread)
    };
  }

  // The Sagarin model line, graded with the same cover terms as the ESPN line.
  function sagLineInfo(p) {
    var v = (p.pred !== null && p.pred !== undefined) ? p.pred : p.spread;
    if (v === null || v === undefined || isNaN(Number(v))) return null;
    return { spread: Math.abs(Number(v)), market: false };
  }

  // The ESPN line used for the first cover result.
  function lineInfo(p) {
    var m = marketLine(p);
    if (!m) return null;
    return { text: m.text, spread: m.spread, favHome: m.spread < 0, market: true };
  }

  // Covered when the favorite beats the number, no cover when it does not,
  // push when the margin lands exactly on the line.
  function coverBadge(p, info) {
    var s = scoreParts(p);
    if (!s || s.rec.state !== "post" || !info.spread) return "";
    var fav;
    var dog;
    if (info.market) {
      var home = s.rec.home && s.rec.home.score;
      var away = s.rec.away && s.rec.away.score;
      if (home === null || home === undefined || away === null || away === undefined) return "";
      fav = info.favHome ? home : away;
      dog = info.favHome ? away : home;
    } else {
      fav = s.fav;
      dog = s.dog;
    }
    if (fav === null || fav === undefined || dog === null || dog === undefined) return "";
    var margin = Number(fav) - Number(dog);
    var line = Math.abs(info.spread);
    var kind = margin > line ? "cover" : (margin < line ? "no-cover" : "push");
    var label = kind === "cover" ? "Covered" : (kind === "no-cover" ? "No cover" : "Push");
    return ' <span class="line-result ' + kind + '" title="' +
      SG.esc("Actual margin " + margin + ", line " + SG.fmt(line, 1)) + '">' + label + "</span>";
  }

  function lineCell(p) {
    var info = lineInfo(p);
    if (!info) return '<span class="dim">No line</span>';
    return SG.esc(info.text) + coverBadge(p, info);
  }

  function lineVal(p) {
    var info = lineInfo(p);
    return info ? info.text : "";
  }

  function siteCell(p) { return SG.esc(p.neutral ? "Neutral" : (p.home ? "at " + p.home : "")); }

  // The plain-language pick: the favorite and the predicted margin.
  function pickCell(p) {
    if (p.pred === null || p.pred === undefined) return '<span class="dim">-</span>';
    var info = sagLineInfo(p);
    return SG.esc(p.favorite) + " by " + SG.fmt(Math.abs(p.pred), 1) +
      (info ? coverBadge(p, info) : "");
  }

  // Projected score, home team first (the site column says who is home).
  function projScoreCell(p) {
    if (p.homeScore === null || p.homeScore === undefined || p.awayScore === null || p.awayScore === undefined) {
      return '<span class="dim">-</span>';
    }
    return SG.fmt(p.homeScore, 1) + " - " + SG.fmt(p.awayScore, 1);
  }

  function winPctCell(p) {
    return (p.winPct === null || p.winPct === undefined) ? '<span class="dim">-</span>' : p.winPct + "%";
  }

  var MARGIN_COLUMNS = [
    { key: "rating", label: "Rating" },
    { key: "pred", label: "Pred" },
    { key: "golden", label: "Golden" },
    { key: "recent", label: "Recent" },
    { key: "strong", label: "Strong" }
  ];

  var REGULAR_COLUMNS = [
    { key: "num", label: "#", cls: "left", index: true },
    { key: "favRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: favRankVal, cell: favRankCell },
    { key: "favorite", label: "Favorite", cls: "left", type: "str", cell: favCell },
    { key: "underdog", label: "Underdog", cls: "left team-head", type: "str", cell: dogCell },
    { key: "score", label: "Score (Fav-Dog)", cls: "left score-col", type: "str", value: scoreVal, cell: scoreCell },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (p) { return p.neutral ? "Neutral" : (p.home || ""); }, cell: siteCell },
    { key: "market", label: "Line", cls: "left", type: "str", value: lineVal, cell: lineCell }
  ].concat(MARGIN_COLUMNS, [
    { key: "money", label: "MONEY" },
    { key: "winPct", label: "WIN%" },
    { key: "homeScore", label: "home" },
    { key: "awayScore", label: "away" },
    { key: "total", label: "TOTAL" },
    { key: "hMargin", label: "HMARG" },
    { key: "altWinPct", label: "WIN% (adj)" },
    { key: "altMoney", label: "MONEY (adj)" }
  ]);

  // Plain-language view for the default tab: who plays, the pick, the win
  // chance, the projected score and the total. The full rating margins and
  // moneylines are behind the "Show rating detail" toggle.
  var SIMPLE_COLUMNS = [
    { key: "num", label: "#", cls: "left", index: true },
    { key: "favRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: favRankVal, cell: favRankCell },
    { key: "favorite", label: "Favorite", cls: "left", type: "str", cell: favCell },
    { key: "underdog", label: "Underdog", cls: "left team-head", type: "str", cell: dogCell },
    { key: "score", label: "Score (Fav-Dog)", cls: "left score-col", type: "str", value: scoreVal, cell: scoreCell },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (p) { return p.neutral ? "Neutral" : (p.home || ""); }, cell: siteCell },
    { key: "market", label: "Line", cls: "left", type: "str", value: lineVal, cell: lineCell },
    { key: "pick", label: "Sagarin line", cls: "left", type: "str", cell: pickCell, value: function (p) { return p.pred; } },
    { key: "winPctFav", label: "Win%", cell: winPctCell, value: function (p) { return p.winPct; } },
    { key: "projScore", label: "Home-Away", cls: "left", type: "str", cell: projScoreCell, value: function (p) { return p.homeScore; } },
    { key: "total", label: "Total", cell: function (p) { return SG.fmt(p.total, 1); }, value: function (p) { return p.total; } }
  ];

  var EIGEN_COLUMNS = [
    { key: "num", label: "#", cls: "left", index: true },
    { key: "favRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: favRankVal, cell: favRankCell },
    { key: "favorite", label: "Favorite", cls: "left", type: "str", cell: favCell },
    { key: "underdog", label: "Underdog", cls: "left team-head", type: "str", cell: dogCell },
    { key: "score", label: "Score (Fav-Dog)", cls: "left score-col", type: "str", value: scoreVal, cell: scoreCell },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (p) { return p.home || ""; }, cell: siteCell },
    { key: "market", label: "Line", cls: "left", type: "str", value: lineVal, cell: lineCell },
    { key: "spread", label: "Spread" },
    { key: "odds", label: "Odds" },
    { key: "pct", label: "Pct%" }
  ];

  var NOTES = {
    regular: "Sagarin's line for each game: the favorite, the predicted margin (PREDICTOR), the favorite's win chance, the projected score with the home team first, and the projected total. The Score column fills in from ESPN while a game is in progress, favorite score first. The Line column shows the ESPN number (the closing number once a game is final), or No line when ESPN has no number, and marks Covered, No cover, or Push. The Sagarin line column does the same against the model number. Turn on Show rating detail for every rating margin and moneyline.",
    regularDetail: "Every Sagarin rating's predicted margin (RATING, PREDICTOR, GOLDEN_MEAN, RECENT, STRONG_RECENT), the moneyline and win chance, the projected home and away scores and total, the home margin, and the adjusted win chance and moneyline. The Score column fills in from ESPN while a game is in progress, favorite score first. The Line column shows the ESPN number (the closing number once a game is final), or No line when ESPN has no number, and marks Covered, No cover, or Push.",
    experimental: "The same predictions adjusted for how each team performs at home and away. The Score and Line columns fill in from ESPN once the game is underway.",
    eigenvector: "A separate rating built from a team-vs-team matrix. Columns: spread, moneyline to 100, and model confidence. The Score and Line columns fill in from ESPN once the game is underway."
  };

  function register() {
    SG.state.modules.predictions = { init: init, render: render };
  }

  function currentRows() {
    if (!SG.state.data || !SG.state.data.predictions) return [];
    return SG.state.data.predictions[currentSet] || [];
  }

  // The predictions name their teams the same way the ratings table does, so
  // the ratings list gives us the conference and the group for each side.
  function teamMap() {
    var m = {};
    (SG.state.data ? SG.state.data.teams : []).forEach(function (t) { m[t.team] = t; });
    return m;
  }

  // Conferences that actually show up in the current block, so the picker
  // never offers a conference with no games in it.
  function fillConf() {
    var sel = document.getElementById("predConf");
    if (!sel || !SG.state.data) return;
    var cur = sel.value;
    var map = teamMap();
    var seen = {};
    currentRows().forEach(function (p) {
      [map[p.favorite], map[p.underdog]].forEach(function (t) {
        if (t && t.conference) seen[t.conference] = true;
      });
    });
    sel.innerHTML = '<option value="">All conferences</option>';
    SG.state.data.conferences.forEach(function (c) {
      if (!seen[c.name]) return;
      var o = document.createElement("option");
      o.value = c.name;
      o.textContent = c.name;
      sel.appendChild(o);
    });
    sel.value = cur || "";
  }

  // A game shows up when either side matches the filter, the same way the TV
  // tab treats its group and conference filters.
  function inScope(p, map) {
    var a = map[p.favorite];
    var b = map[p.underdog];
    if (conf && (!a || a.conference !== conf) && (!b || b.conference !== conf)) return false;
    if (group) {
      var ga = a ? SG.confGroup(a) : "";
      var gb = b ? SG.confGroup(b) : "";
      if (ga !== group && gb !== group) return false;
    }
    return true;
  }

  function render() {
    if (!SG.state.data || !SG.state.data.predictions) return;
    var table = document.getElementById("predTable");
    var columns = currentSet === "eigenvector"
      ? EIGEN_COLUMNS
      : (showDetail ? REGULAR_COLUMNS : SIMPLE_COLUMNS);
    // The ranking column follows whichever poll is active (CFP or AP).
    columns.forEach(function (c) { if (c.key === "favRank") c.label = SG.rankLabel(); });
    var all = currentRows();
    fillConf();
    var map = teamMap();
    var rows = all.filter(function (p) {
      if (!inScope(p, map)) return false;
      var q = search.trim().toLowerCase();
      if (!q) return true;
      return p.favorite.toLowerCase().indexOf(q) !== -1 || p.underdog.toLowerCase().indexOf(q) !== -1;
    });
    if (SG.live) {
      SG.live.track("predictions", rows.map(function (p) {
        var g = SG.live.gameFor(p.favorite, p.underdog);
        return g ? { id: g.id, date: g.date, completed: g.completed } : null;
      }).filter(Boolean));
    }
    var sort = sortState[currentSet];
    var sorted = SG.sortRows(rows, columns, sort);
    SG.buildHead(table, columns, sort, function (key) {
      SG.toggleSort(sort, key, columns);
      render();
    });
    SG.fillBody(table, columns, sorted);
    document.getElementById("predCount").textContent =
      rows.length === all.length ? rows.length + " games" : rows.length + " of " + all.length + " games";
    document.getElementById("predNote").textContent =
      (currentSet === "regular" && showDetail) ? NOTES.regularDetail : NOTES[currentSet];
  }

  function init() {
    SG.$$("#predSet .seg").forEach(function (seg) {
      seg.addEventListener("click", function () {
        currentSet = seg.dataset.set;
        SG.$$("#predSet .seg").forEach(function (s) { s.classList.toggle("active", s === seg); });
        fillConf();
        render();
      });
    });
    if (SG.live) {
      SG.live.onUpdate(function () {
        if (!document.getElementById("tab-predictions").classList.contains("hidden")) render();
      });
    }
    var box = document.getElementById("predSearch");
    box.addEventListener("input", function (e) { search = e.target.value; render(); });
    document.getElementById("predConf").addEventListener("change", function (e) { conf = e.target.value; render(); });
    document.getElementById("predGroup").addEventListener("change", function (e) { group = e.target.value; render(); });
    var detailBox = document.getElementById("predDetail");
    if (detailBox) {
      detailBox.addEventListener("change", function (e) {
        showDetail = e.target.checked;
        // Reset the sort so it does not point at a column the other view lacks.
        sortState[currentSet] = { key: "num", dir: 1 };
        render();
      });
    }
    fillConf();
    render();
  }

  register();
})();

