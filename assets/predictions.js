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

  // The Site column already shows the home team, so the cells stay a fixed
  // logo plus name and every row lines up. The ranking lives in its own column.
  function favCell(p) {
    return SG.teamLink(p.favorite, SG.teamLogo(p.favorite) + SG.esc(SG.teamFull(p.favorite)));
  }
  function dogCell(p) {
    return SG.teamLink(p.underdog, SG.teamLogo(p.underdog) + SG.esc(SG.teamFull(p.underdog)));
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
  function dogRankVal(p) {
    var r = SG.apRank(p.underdog);
    return (r === null || r === undefined) ? Infinity : r;
  }
  function dogRankCell(p) {
    var r = SG.apRank(p.underdog);
    return r ? '<span class="ap-badge">' + SG.esc(SG.rankLabel()) + " " + r + "</span>" : '<span class="dim">-</span>';
  }
  function siteCell(p) { return SG.esc(p.neutral ? "Neutral" : (p.home ? "at " + p.home : "")); }

  // The plain-language pick: the favorite and the predicted margin.
  function pickCell(p) {
    if (p.pred === null || p.pred === undefined) return '<span class="dim">-</span>';
    return SG.esc(p.favorite) + " by " + SG.fmt(Math.abs(p.pred), 1);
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
    { key: "dogRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: dogRankVal, cell: dogRankCell },
    { key: "underdog", label: "Underdog", cls: "left", type: "str", cell: dogCell },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (p) { return p.neutral ? "Neutral" : (p.home || ""); }, cell: siteCell }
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
    { key: "dogRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: dogRankVal, cell: dogRankCell },
    { key: "underdog", label: "Underdog", cls: "left", type: "str", cell: dogCell },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (p) { return p.neutral ? "Neutral" : (p.home || ""); }, cell: siteCell },
    { key: "pick", label: "Sagarin line", cls: "left", type: "str", cell: pickCell, value: function (p) { return p.pred; } },
    { key: "winPctFav", label: "Win%", cell: winPctCell, value: function (p) { return p.winPct; } },
    { key: "projScore", label: "Home-Away", cls: "left", type: "str", cell: projScoreCell, value: function (p) { return p.homeScore; } },
    { key: "total", label: "Total", cell: function (p) { return SG.fmt(p.total, 1); }, value: function (p) { return p.total; } }
  ];

  var EIGEN_COLUMNS = [
    { key: "num", label: "#", cls: "left", index: true },
    { key: "favRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: favRankVal, cell: favRankCell },
    { key: "favorite", label: "Favorite", cls: "left", type: "str", cell: favCell },
    { key: "dogRank", label: "AP", cls: "left poll-col", type: "num", defaultDir: 1, value: dogRankVal, cell: dogRankCell },
    { key: "underdog", label: "Underdog", cls: "left", type: "str", cell: dogCell },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (p) { return p.home || ""; }, cell: siteCell },
    { key: "spread", label: "Spread" },
    { key: "odds", label: "Odds" },
    { key: "pct", label: "Pct%" }
  ];

  var NOTES = {
    regular: "Sagarin's line for each game: the favorite, the predicted margin (PREDICTOR), the favorite's win chance, the projected score with the home team first, and the projected total. Turn on Show rating detail for every rating margin and moneyline.",
    regularDetail: "Every Sagarin rating's predicted margin (RATING, PREDICTOR, GOLDEN_MEAN, RECENT, STRONG_RECENT), the moneyline and win chance, the projected home and away scores and total, the home margin, and the adjusted win chance and moneyline.",
    experimental: "The same predictions adjusted for how each team performs at home and away.",
    eigenvector: "A separate rating built from a team-vs-team matrix. Columns: spread, moneyline to 100, and model confidence."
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
    // The ranking columns follow whichever poll is active (CFP or AP).
    columns.forEach(function (c) {
      if (c.key === "favRank" || c.key === "dogRank") c.label = SG.rankLabel();
    });
    var all = currentRows();
    fillConf();
    var map = teamMap();
    var rows = all.filter(function (p) {
      if (!inScope(p, map)) return false;
      var q = search.trim().toLowerCase();
      if (!q) return true;
      return p.favorite.toLowerCase().indexOf(q) !== -1 || p.underdog.toLowerCase().indexOf(q) !== -1;
    });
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

