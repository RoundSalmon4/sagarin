/* Live scores: polls ESPN's public scoreboard for the games currently shown on
   the TV schedule and Game Lines tabs. ESPN sends Access-Control-Allow-Origin:
   *, so the browser can read it directly. Polling stops while neither tab is
   visible, and the prefetched data files remain the source when ESPN cannot be
   reached. */
(function () {
  "use strict";
  var SG = window.SG;

  var SCOREBOARD = "https://site.api.espn.com/apis/site/v2/sports/football/college-football/scoreboard?limit=1000&dates=";
  var ODDS = "https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/events/";
  var POLL_MS = 30000;
  var FETCH_MS = 20000;
  var OLD_FETCH_MS = 5 * 60 * 1000;
  // Start checking a little before kickoff. Past games are checked once to
  // pick up a final score that the weekly data file has not seen yet.
  var AHEAD_MS = 45 * 60 * 1000;

  var scores = {};        // ESPN game id -> record
  var odds = {};          // ESPN game id -> closing line
  var oddsTried = {};
  var tracked = { tv: {}, predictions: {} };
  var lastFetch = {};     // date key -> time of last request
  var inFlight = {};
  var subscribers = [];

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isNaN(n) ? null : n;
  }

  // ESPN files a game under its Eastern date, so ask for that date even when
  // the browser is in another time zone.
  function dateKey(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return null;
    var p = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit"
    }).formatToParts(d).forEach(function (x) { p[x.type] = x.value; });
    return p.year + p.month + p.day;
  }

  function parseEvent(ev) {
    var comp = ev.competitions && ev.competitions[0];
    if (!comp) return null;
    var status = ev.status || comp.status || {};
    var type = status.type || {};
    var home = null;
    var away = null;
    (comp.competitors || []).forEach(function (c) {
      var side = {
        id: c.id === undefined || c.id === null ? null : String(c.id),
        score: num(c.score)
      };
      if (c.homeAway === "home") home = side;
      else if (c.homeAway === "away") away = side;
    });
    return {
      id: String(ev.id),
      state: type.state || "pre",
      completed: !!type.completed,
      period: status.period || 0,
      clock: status.displayClock || "",
      detail: type.shortDetail || type.detail || "",
      away: away,
      home: home
    };
  }

  function sameScore(a, b) {
    var x = a && a.score !== undefined ? a.score : null;
    var y = b && b.score !== undefined ? b.score : null;
    return x === y;
  }

  // Noon UTC of the Eastern date, used only to age a request. A date older
  // than half a day is a final-score check, not live polling.
  function keyTime(key) {
    return Date.UTC(Number(key.slice(0, 4)), Number(key.slice(4, 6)) - 1, Number(key.slice(6, 8)), 12, 0, 0);
  }

  // Resolves to true when this request changed anything, so callers only redraw
  // on real updates.
  function fetchDate(key) {
    if (inFlight[key]) return inFlight[key];
    var now = Date.now();
    var wait = now - keyTime(key) > 12 * 60 * 60 * 1000 ? OLD_FETCH_MS : FETCH_MS;
    if (lastFetch[key] && now - lastFetch[key] < wait) return Promise.resolve(false);
    inFlight[key] = fetch(SCOREBOARD + key, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (json) {
      var dateChanged = false;
      (json.events || []).forEach(function (ev) {
        var rec = parseEvent(ev);
        if (!rec) return;
        var prev = scores[rec.id];
        if (!prev || prev.state !== rec.state || prev.detail !== rec.detail ||
            !sameScore(prev.away, rec.away) || !sameScore(prev.home, rec.home)) {
          dateChanged = true;
        }
        scores[rec.id] = rec;
      });
      lastFetch[key] = Date.now();
      return dateChanged;
    }).catch(function () {
      // Best effort only. The prefetched data still renders, and the throttle
      // keeps a blocked or failing request from firing on every redraw.
      lastFetch[key] = Date.now();
      return false;
    }).then(function (v) {
      delete inFlight[key];
      return v;
    });
    return inFlight[key];
  }

  function panelVisible(id) {
    var panel = document.getElementById(id);
    return !!(panel && !panel.classList.contains("hidden"));
  }

  function activeTab() {
    if (panelVisible("tab-tv")) return "tv";
    if (panelVisible("tab-predictions")) return "predictions";
    return null;
  }

  function datesToFetch() {
    var out = {};
    var now = Date.now();
    Object.keys(tracked).forEach(function (kind) {
      var map = tracked[kind];
      Object.keys(map).forEach(function (id) {
        var g = map[id];
        var rec = scores[id];
        // Final or already known complete needs nothing more.
        if (rec && rec.state === "post") return;
        if (g.completed) return;
        var t = new Date(g.date).getTime();
        if (isNaN(t)) return;
        // A past game is checked once so a final score that the weekly file
        // has not seen yet still reaches the table. A future game waits until
        // close to kickoff.
        if (t <= now || t - now <= AHEAD_MS) out[g.dateKey] = true;
      });
    });
    return Object.keys(out);
  }

  function notify() {
    subscribers.forEach(function (fn) {
      try { fn(); } catch (e) { /* one bad listener must not stop the rest */ }
    });
  }

  function refresh() {
    if (!SG.state.data || document.hidden || !activeTab()) return;
    var dates = datesToFetch();
    if (!dates.length) return;
    Promise.all(dates.map(fetchDate)).then(function (results) {
      for (var i = 0; i < results.length; i++) {
        if (results[i]) { notify(); return; }
      }
    });
  }

  function track(kind, games) {
    var next = {};
    (games || []).forEach(function (g) {
      if (!g || g.id === undefined || g.id === null) return;
      var key = dateKey(g.date);
      if (!key) return;
      next[String(g.id)] = { id: String(g.id), date: g.date, dateKey: key, completed: !!g.completed };
    });
    tracked[kind] = next;
    refresh();
  }

  // The score line for a record: away score first, then the status. Returns a
  // dim dash when the game has no score yet.
  function cell(rec) {
    if (!rec || (rec.state !== "in" && rec.state !== "post")) return '<span class="dim">-</span>';
    var a = rec.away && rec.away.score !== undefined ? rec.away.score : null;
    var h = rec.home && rec.home.score !== undefined ? rec.home.score : null;
    var text = (a === null ? "-" : a) + "-" + (h === null ? "-" : h);
    var status = rec.detail || (rec.state === "in" ? "Live" : "Final");
    var live = rec.state === "in" ? " live" : "";
    return '<span class="score-cell"><span class="score-nums">' + SG.esc(text) + "</span>" +
      '<span class="score-status' + live + '">' + SG.esc(status) + "</span></span>";
  }

  // Find the ESPN game for a matchup. Both teams play once a season, so the
  // closest date is the right one when a name pair somehow appears twice.
  function gameFor(aName, bName) {
    if (!SG.state.sagToEspn || !SG.state.espn) return null;
    var a = SG.state.sagToEspn[aName];
    var b = SG.state.sagToEspn[bName];
    if (!a || !b) return null;
    var want = [String(a.id), String(b.id)].sort().join("|");
    var best = null;
    var bestDiff = Infinity;
    var now = Date.now();
    (SG.state.espn.games || []).forEach(function (g) {
      var pair = [String(g.homeId), String(g.awayId)].sort().join("|");
      if (pair !== want) return;
      var t = new Date(g.date).getTime();
      if (isNaN(t)) return;
      var diff = Math.abs(t - now);
      if (diff < bestDiff) { bestDiff = diff; best = g; }
    });
    return best;
  }

  function of(id) {
    if (id === undefined || id === null) return null;
    return scores[String(id)] || null;
  }

  // The closing line for a finished game. The weekly TV file may have dropped
  // it, so read ESPN's odds endpoint once and cache the result.
  function fetchOdds(id) {
    id = String(id);
    if (odds[id] || oddsTried[id]) return;
    oddsTried[id] = true;
    fetch(ODDS + id + "/competitions/" + id + "/odds", { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (json) {
      var item = json && (json.items || [])[0];
      if (!item || item.spread === null || item.spread === undefined || !item.details) return;
      odds[id] = { details: item.details, spread: Number(item.spread) };
      notify();
    }).catch(function () {
      // Best effort only. The TV line or the Sagarin number still shows.
    });
  }

  function oddsFor(id) {
    if (id === undefined || id === null) return null;
    return odds[String(id)] || null;
  }

  SG.live = {
    track: track,
    of: of,
    cell: cell,
    gameFor: gameFor,
    refresh: refresh,
    oddsFor: oddsFor,
    ensureOdds: fetchOdds,
    onUpdate: function (fn) {
      if (typeof fn === "function") subscribers.push(fn);
    }
  };

  setInterval(function () {
    if (!document.hidden && activeTab()) refresh();
  }, POLL_MS);

  document.addEventListener("visibilitychange", function () {
    if (!document.hidden) refresh();
  });
})();
