/* TV schedule: upcoming games with kickoff time and TV listing, plus a
   "games to watch" ranking built from the Sagarin ratings, the AP poll and the
   betting line. Reads the prefetched data/tv-games.json. */
(function () {
  "use strict";
  var SG = window.SG;

  var scope = SG.rankLabel() === "CFP" ? "cfp" : "ap";        // all | ap | conf | team (switches to cfp when CFP is active)
  var group = "";          // "" | P4 | G6 | IND
  var conf = "";
  var search = "";
  var sort = { key: "watch", dir: -1 };
  var tz = "";             // "" = browser local, else ET | CT | MT | PT

  var TZ = { ET: "America/New_York", CT: "America/Chicago", MT: "America/Denver", PT: "America/Los_Angeles" };

  // Kickoff windows are defined as static periods in the selected time zone
  // (or the browser's local time zone if none is selected). Games move
  // dynamically into which block they belong to when the time zone changes.
  var WINDOWS = [
    { key: "early", label: "Early afternoon", start: 11, end: 15 },
    { key: "afternoon", label: "Afternoon", start: 15, end: 19 },
    { key: "evening", label: "Evening", start: 19, end: 22 },
    { key: "late", label: "Late night", start: 22, end: 28 }
  ];

  var METHOD = "predictor";
  var curCtx = null;

  // Playoff stakes by bracket round. The 12-team bracket goes first round,
  // quarterfinals, semifinals, championship. The 24-team bracket adds a second
  // round between the first round and the quarterfinals.
  var PLAYOFF_STAKES = {
    "First Round": 0.55,
    "Second Round": 0.62,
    "Quarterfinal": 0.7,
    "Semifinal": 0.85,
    "Championship": 1
  };

  function games() {
    return (SG.state.tv && SG.state.tv.games) || [];
  }

  function sag(id) {
    return SG.state.espnIdToSag && SG.state.espnIdToSag[id];
  }

  function teamName(id, fallback) {
    var st = sag(id);
    return st ? st.team : (fallback || "");
  }

  // A bowl or playoff slot whose teams are not decided yet. These have no
  // matchup to judge, so they get no watch score.
  function isTbdName(n) {
    return !n || /^(TBD|TBA)$/i.test(String(n).trim());
  }

  function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

  var RIVALRY = (function () {
    var set = {};
    (window.Rivalries || []).forEach(function (p) {
      set[[SG.normalizeName(p[0]), SG.normalizeName(p[1])].sort().join("|")] = true;
    });
    return set;
  })();

  function isRivalry(a, b) {
    if (!a || !b) return false;
    return !!RIVALRY[[SG.normalizeName(a), SG.normalizeName(b)].sort().join("|")];
  }

  // Field and bubble come from the predictor simulation. Field membership
  // follows the playoff format: the highest simulated team in each P4
  // conference, the top G6 team, then the highest-probability remaining teams
  // to fill the format's field. Bubble teams are the remaining teams at 5% or better,
  // plus the three G6 teams with the most simulated field probability.
  // Without a simulation file, fall back to the deterministic projection.
  function context() {
    var ctx = { field: {}, bubble: {}, divisionStandings: {}, prob: {} };
    if (!SG.state.data) return ctx;

    var byTeam = {};
    SG.state.data.teams.forEach(function (t) { byTeam[t.team] = t; });

    // Watch scoring reads the simulation for the default playoff format from
    // assets/formats.js (method-specific files, e.g. data/sim-24-predictor.json).
    var watchFormat = SG.DEFAULT_FORMAT || "12";
    var fmt = SG.FORMATS ? SG.FORMATS.get(watchFormat) : null;
    var seedsCount = fmt ? fmt.seeds : 12;
    var byeSeeds = fmt ? fmt.byeSeeds : 4;
    var roundNames = (fmt && fmt.rounds) || ["First Round", "Quarterfinal", "Semifinal", "Championship"];
    var sim = watchFormat === "12"
      ? (SG.state.sim12Method || SG.state.sim12)
      : (SG.state.sim24Method || SG.state.sim24);
    if (sim && sim.field && sim.n) {
      Object.keys(sim.field).forEach(function (name) {
        if (byTeam[name]) ctx.prob[name] = sim.field[name] / sim.n;
      });

      function add(name) {
        if (name && byTeam[name] && !ctx.field[name]) ctx.field[name] = true;
      }
      function bestIn(pred) {
        var best = null, bestCount = -1;
        Object.keys(ctx.prob).forEach(function (name) {
          if (!pred(byTeam[name])) return;
          if (sim.field[name] > bestCount) { best = name; bestCount = sim.field[name]; }
        });
        return best;
      }

      // Auto bids: the top simulated team in each P4 conference and the top G6 team.
      SG.P4.forEach(function (conf) {
        add(bestIn(function (t) { return SG.mergeConf(t.conference) === conf; }));
      });
      add(bestIn(function (t) { return SG.G6.indexOf(SG.mergeConf(t.conference)) !== -1; }));

      // At-large spots: highest simulated field probability remaining.
      var rest = Object.keys(ctx.prob).sort(function (x, y) { return ctx.prob[y] - ctx.prob[x]; });
      for (var i = 0; i < rest.length && Object.keys(ctx.field).length < seedsCount; i++) add(rest[i]);

      // Bubble: outside the field, 5% or better, plus the three best G6 teams.
      Object.keys(ctx.prob).forEach(function (name) {
        var p = ctx.prob[name];
        if (!ctx.field[name] && p >= 0.05 && p <= 0.5) ctx.bubble[name] = true;
      });
      var g6Bubble = Object.keys(ctx.prob).filter(function (name) {
        return !ctx.field[name] && !ctx.bubble[name] &&
          SG.G6.indexOf(SG.mergeConf(byTeam[name].conference)) !== -1;
      }).sort(function (x, y) { return ctx.prob[y] - ctx.prob[x]; }).slice(0, 3);
      g6Bubble.forEach(function (name) { ctx.bubble[name] = true; });
    } else if (SG.playoffField) {
      var f = SG.playoffField(watchFormat, METHOD);
      ((f && f.seeds) || []).forEach(function (t) { if (t) ctx.field[t.team] = true; });
      var ranked = (f && f.atLarge) || [];
      var n = 0;
      for (var j = 0; j < ranked.length && n < 20; j++) {
        if (!ctx.field[ranked[j].team]) { ctx.bubble[ranked[j].team] = true; n++; }
      }
    }

    // Add division standings from playoff module
    if (SG.state.modules && SG.state.modules.playoff && SG.state.modules.playoff.divisionStandings) {
      ctx.divisionStandings = SG.state.modules.playoff.divisionStandings(METHOD);
    }

    // Actual CCG matchups (conference championship games) from projected standings.
    // Store both exact matchup keys (for precise labeling) and top-2 teams per
    // conference (for robust labeling when tiebreakers differ from the model).
    var ccgSet = {};
    var ccgTop2 = {};
    var standings = SG.projectedStandings ? SG.projectedStandings(METHOD) : null;
    if (standings && standings.ccgs) {
      Object.keys(standings.ccgs).forEach(function(conf) {
        var m = standings.ccgs[conf].matchup;
        if (m && m.a && m.b) {
          var key = [SG.normalizeName(m.a.team), SG.normalizeName(m.b.team)].sort().join("|");
          ccgSet[key] = true;
          ccgTop2[conf] = [m.a.team, m.b.team];
        }
      });
    }
    // Playoff first-round matchups from the projected field. The lower half of
    // the seeds hosts the corresponding top-half seed.
    var playoffSet = {};
    var pf = SG.playoffField ? SG.playoffField(watchFormat, METHOD) : null;
    if (pf && pf.seeds) {
      for (var s = byeSeeds + 1; s <= seedsCount - byeSeeds; s++) {
        var t1 = pf.seeds[s], t2 = pf.seeds[seedsCount - (s - byeSeeds) + 1];
        if (t1 && t2) {
          var key = [SG.normalizeName(t1.team), SG.normalizeName(t2.team)].sort().join("|");
          playoffSet[key] = true;
        }
      }
    }
    // Once the committee's field is published, record which teams are in it.
    // Postseason tags should come from this, not from the stale simulation
    // field. The published field matches the active format's seed count.
    ctx.actualField = null;
    var fields = SG.state.cfpFields;
    var season = SG.state.data && SG.state.data.meta && SG.state.data.meta.season;
    if (fields && fields.seasons && fields.seasons[String(season)]) {
      var entry = fields.seasons[String(season)];
      if (entry.field && entry.field.length === seedsCount) {
        ctx.actualField = {};
        entry.field.forEach(function (f) { ctx.actualField[f.team] = true; });
      }
    }
    ctx.ccgMatchups = ccgSet;
    ctx.ccgTop2 = ccgTop2;
    ctx.playoffMatchups = playoffSet;

    // Actual playoff round for each postseason game. The round sizes come from
    // the active format, so date order assigns the round for 12 or 24 teams
    // without hard-coding dates. Only games between two teams in the published
    // field count.
    ctx.playoffRounds = {};
    if (ctx.actualField && SG.state.tv && SG.state.tv.games) {
      var cfpGames = SG.state.tv.games.filter(function (g) {
        if (g.seasonType !== 3) return false;
        var an = SG.state.espnIdToSag && SG.state.espnIdToSag[g.awayId];
        var hn = SG.state.espnIdToSag && SG.state.espnIdToSag[g.homeId];
        return !!(an && hn && ctx.actualField[an.team] && ctx.actualField[hn.team]);
      }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
      var roundSizes = {
        "First Round": (seedsCount - byeSeeds) / 2,
        "Second Round": byeSeeds,
        "Quarterfinal": 4,
        "Semifinal": 2,
        "Championship": 1
      };
      var idx = 0;
      roundNames.forEach(function (round) {
        var count = roundSizes[round] || 0;
        for (var k = 0; k < count && idx < cfpGames.length; k++, idx++) {
          var g = cfpGames[idx];
          var an = SG.state.espnIdToSag[g.awayId];
          var hn = SG.state.espnIdToSag[g.homeId];
          var key = [SG.normalizeName(an.team), SG.normalizeName(hn.team)].sort().join("|");
          ctx.playoffRounds[key] = round;
        }
      });
    }

    return ctx;
  }

  function tier(v) {
    return v >= 75 ? "Must watch" : v >= 55 ? "Worth watching" : v >= 35 ? "On the radar" : "Background";
  }

  // 0-100 watch score. Weights and shapes are set from published work rather
  // than taste:
  //   - closeness 0.35. The market line is the sharpest single predictor of the
  //     margin (Simple ACR 2022: closing line Brier .1871 vs Sagarin .1940), so
  //     when a line is posted we use it as-is, and when we only have Sagarin we
  //     shrink the signal toward a coin flip because it is the noisier estimate.
  //   - playoff stakes 0.25, from the projected field and the bubble.
  //   - conference championship implications 0.10. Games whose result changes
  //     who plays in the conference title game (division winners in the Sun
  //     Belt, top two everywhere else).
  //   - team quality 0.15, combined Sagarin rating.
  //   - rivalry 0.10. Rivalry nudges outcomes only slightly (favorites win about
  //     3.6 points less often, Cox et al. 2026) and the market mostly prices it.
  // The score is divided by the sum of the weights that apply to the game, so
  // it always lands on a 0-100 scale. Games without CCG implications drop that
  // component and scale the remaining four, and its share is redistributed.
  function score(g, ctx) {
    try {
    var a = sag(g.awayId);
    var b = sag(g.homeId);
    var na = a ? a.team : (g.awayName || "");
    var nb = b ? b.team : (g.homeName || "");
    if (isTbdName(na) || isTbdName(nb)) {
      return { value: -1, reason: "", tier: "", known: false };
    }
    var edge = SG.homeEdge(METHOD);

    var fromMarket = g.spread !== null && g.spread !== undefined;
    var margin;
    if (fromMarket) {
      margin = Math.abs(g.spread);
    } else {
      var model = modelLine(g);
      margin = model ? model.margin : null;
    }
    var closeness;
    if (margin === null) {
      closeness = 0.35;
    } else {
      closeness = 1 / (1 + Math.pow(margin / 10, 2));
      if (!fromMarket) closeness = 0.5 + (closeness - 0.5) * 0.8;
    }

    var avg = (a && b) ? (a[METHOD] + b[METHOD]) / 2 : null;
    var quality = avg === null ? 0.3 : clamp((avg - 55) / 40, 0, 1);

    // Once the committee has published the field, the simulated field is stale.
    // Use the real field for membership so a bowl team that was merely projected
    // into the field does not get an elimination or bubble tag.
    var isPost = g.seasonType === 3;
    var useActual = isPost && !!ctx.actualField;
    var inA = useActual ? !!ctx.actualField[na] : !!ctx.field[na];
    var inB = useActual ? !!ctx.actualField[nb] : !!ctx.field[nb];
    var bubA = useActual ? false : !!ctx.bubble[na];
    var bubB = useActual ? false : !!ctx.bubble[nb];
    var inFieldA = inA, inFieldB = inB;
    var stakes = 0;

    // --- Playoff stakes ---
    // Field and bubble status already include the playoff format (auto bids
    // plus at-large spots) from the predictor simulation.
    if (inFieldA && inFieldB) {
      if (!bubA && !bubB) {
        stakes = 0.3; // Both locks - minimal field impact
      } else if (bubA && bubB) {
        stakes = 0.55; // Both bubble - winner likely gets in
      } else {
        stakes = 0.75; // One lock, one bubble
      }
    } else if ((inFieldA && bubB) || (inFieldB && bubA)) {
      stakes = 0.75;
    } else if (bubA && bubB) {
      stakes = 0.55;
    } else if (inFieldA || inFieldB) {
      stakes = 0.4;
    } else if (bubA || bubB) {
      stakes = 0.25;
    } else {
      stakes = 0.05;
    }

    // Top-4 seed bonus: if either team has non-trivial top-4 chance and game affects seeding
    if (a && b && inFieldA && inFieldB && !bubA && !bubB) {
      // Both locks - check top-4 implications from sim data (only if sim has run)
      var sim = (SG.state.modules && SG.state.modules.playoff && SG.state.modules.playoff.view && SG.state.modules.playoff.view.sim) ? SG.state.modules.playoff.view.sim : null;
      if (sim && sim.debugRuns) {
        var teamA = na, teamB = nb;
        var top4A = 0, top4B = 0;
        sim.debugRuns.forEach(function(run) {
          var entryA = run.field.find(function(f) { return f.team === na; });
          var entryB = run.field.find(function(f) { return f.team === nb; });
          if (entryA && entryA.seed <= 4) top4A++;
          if (entryB && entryB.seed <= 4) top4B++;
        });
        top4A = top4A / sim.n;
        top4B = top4B / sim.n;
        if ((top4A > 0.1 || top4B > 0.1)) {
          // Non-trivial top-4 chance - game could affect top-4 seeding
          stakes = Math.min(1, stakes + 0.3);
        }
      }
    }
    // Top-4 seed bonus applied above; stakes set accordingly

    // Conference championship implications: does the result change who plays
    // in the conference title game? Uses merged conference names so the two
    // Sun Belt divisions are treated as one conference.
    var ccgImplications = 0;
    if (a && b) {
      var confA = SG.mergeConf(a.conference);
      var confB = SG.mergeConf(b.conference);
      if (confA === confB) ccgImplications = ccgImpact(g, na, nb, confA, ctx);
    }

    var rival = isRivalry(na, nb) ? 1 : 0;

    // Actual conference championship game or playoff game take priority over
    // implications labels. A CCG game is an actual title game, not just one
    // with CCG implications. A playoff game is a CFP bracket game.
    // CCG detection matches either the exact projected matchup, or (more
    // robustly) both teams being the projected top-2 of the same conference.
    // This handles cases where the conference tiebreakers differ from the model.
    var isCCGGame = false, isPlayoffGame = false, playoffRound = null;
    if (a && b) {
      var gKey = [SG.normalizeName(na), SG.normalizeName(nb)].sort().join("|");
      // Exact matchup from projected standings
      if (ctx.ccgMatchups && ctx.ccgMatchups[gKey] && g.week === 14) isCCGGame = true;
      // Robust: both teams are projected top-2 of the same conference in CCG week
      if (!isCCGGame && g.week === 14 && ctx.ccgTop2) {
        Object.keys(ctx.ccgTop2).forEach(function(conf) {
          var top2 = ctx.ccgTop2[conf];
          if (top2 && top2.length === 2) {
            var n1 = SG.normalizeName(top2[0]);
            var n2 = SG.normalizeName(top2[1]);
            if ((n1 === SG.normalizeName(na) && n2 === SG.normalizeName(nb)) ||
                (n1 === SG.normalizeName(nb) && n2 === SG.normalizeName(na))) {
              isCCGGame = true;
            }
          }
        });
      }
      // Playoff round from the published field. In the postseason ESPN restarts
      // weeks at 1, so use seasonType as well as the week guard. The projected
      // first-round map is a fallback when the field has not been published.
      if (isPost && ctx.playoffRounds && ctx.playoffRounds[gKey]) {
        isPlayoffGame = true;
        playoffRound = ctx.playoffRounds[gKey];
      } else if (ctx.playoffMatchups && ctx.playoffMatchups[gKey] && (g.week >= 15 || isPost)) {
        isPlayoffGame = true;
        playoffRound = "First Round";
      }
    }

    // Conference championship games between two playoff locks still carry
    // seeding and first-round-bye implications even though neither team's
    // field status is at stake. Bump stakes up from the "both locks"
    // baseline so a #1 vs #3 CCG isn't scored like a meaningless lock
    // matchup.
    if (isCCGGame && inFieldA && inFieldB && !bubA && !bubB && stakes < 0.6) {
      stakes = 0.6;
    }

    // Playoff games get progressively larger stakes as the bracket narrows.
    if (isPlayoffGame && PLAYOFF_STAKES[playoffRound] !== undefined) {
      stakes = Math.max(stakes, PLAYOFF_STAKES[playoffRound]);
    }

    // Component weights. Every game is divided by the sum of the weights that
    // apply to it, so a perfect game scores exactly 100 whether or not the
    // conference-title component is in play.
    // An actual conference championship game always gets the CCG component even
    // though its result does not change who plays in it (they are already the
    // two participants).
    var hasCCG = ccgImplications > 0 || isCCGGame;
    var ccgWeight = isCCGGame ? 1 : ccgImplications;
    var W = { closeness: 0.35, stakes: 0.25, quality: 0.15, rival: 0.10, ccg: 0.10 };
    // The championship gets its own, heavier stakes component.
    var stakesWeight = playoffRound === "Championship" ? 0.35 : W.stakes;
    var totalWeight = W.closeness + stakesWeight + W.quality + W.rival;
    var weighted = W.closeness * closeness + stakesWeight * stakes + W.quality * quality + W.rival * rival;
    if (hasCCG) {
      totalWeight += W.ccg;
      weighted += W.ccg * ccgWeight;
    }
    var value = Math.round(100 * weighted / totalWeight);

    // Postseason bowl games have no playoff stakes to watch: the field is set.
    // Keep their labels to matchup quality, closeness and rivalry.
    var reason;
    if (isPlayoffGame) {
      if (playoffRound === "Championship") reason = "National Championship";
      else if (playoffRound === "Semifinal") reason = "Playoff Semifinal";
      else if (playoffRound === "Quarterfinal") reason = "Playoff Quarterfinal";
      else if (playoffRound === "Second Round") reason = "Playoff Second Round";
      else reason = "Playoff Game";
    }
    else if (isCCGGame) reason = "Conference Championship";
    else if (isPost) {
      if (rival) reason = "Rivalry";
      else if (closeness > 0.6) reason = "Toss-up";
      else if (a && b && SG.apRank(na) && SG.apRank(nb)) reason = "Ranked matchup";
      else if (quality > 0.8) reason = "Quality teams";
      else reason = "";
    } else if (ccgImplications > 0 && rival) reason = "Rivalry, CCG implications";
    else if (ccgImplications > 0) reason = "CCG implications";
    else if (inFieldA && inFieldB && rival) reason = "Rivalry, playoff stakes";
    else if (inFieldA && inFieldB) reason = "Playoff clash";
    else if (rival) reason = "Rivalry";
    else if ((inA || inB) && closeness > 0.5) reason = "Elimination watch";
    else if (bubA && bubB) reason = "Bubble watch";
    else if (closeness > 0.6) reason = "Toss-up";
    else if (a && b && SG.apRank(na) && SG.apRank(nb)) reason = "Ranked matchup";
    else if (quality > 0.8) reason = "Quality teams";
    else reason = "";
    return { value: value, reason: reason, tier: tier(value), known: true };
    } catch (e) {
      console.error("Score calculation error:", e);
      return { value: 0, reason: "Error", tier: tier(0) };
    }
  }

  function inScope(g) {
    var a = sag(g.awayId), b = sag(g.homeId);
    if (group && (a ? SG.confGroup(a) : "") !== group && (b ? SG.confGroup(b) : "") !== group) return false;
    if (scope === "all") return true;
    if (scope === "ap" || scope === "cfp") return !!(a && SG.apRank(a.team)) || !!(b && SG.apRank(b.team));
    if (scope === "conf") {
      if (!conf) return true;
      return (a && SG.mergeConf(a.conference) === conf) || (b && SG.mergeConf(b.conference) === conf);
    }
    if (scope === "team") {
      if (!search) return true;
      var q = search.toLowerCase();
      return teamName(g.awayId, g.awayName).toLowerCase().indexOf(q) !== -1 ||
        teamName(g.homeId, g.homeName).toLowerCase().indexOf(q) !== -1;
    }
    return true;
  }

  // ============ CCG implications ============
  // The watch score only cares whether a result changes who plays in the
  // conference title game. Build the projected participants from the projected
  // records once with each team winning, then compare the two sets. Division
  // winners meet in the Sun Belt; other conferences send their top two.

  function conferenceRecords(conf, ctx) {
    var out = {};
    var groups = ctx.divisionStandings && ctx.divisionStandings[conf];
    if (!groups) return out;
    Object.keys(groups).forEach(function (div) {
      groups[div].teams.forEach(function (t) {
        out[t.team] = {
          team: t.team, cw: t.cw, cl: t.cl, ow: t.ow, ol: t.ol,
          rating: t.rating, predictor: t.predictor,
          goldenMean: t.goldenMean, recent: t.recent, strongRecent: t.strongRecent
        };
      });
    });
    return out;
  }

  function ccgScore(rec) {
    var cwp = (rec.cw + rec.cl) ? rec.cw / (rec.cw + rec.cl) : 0;
    var owp = (rec.ow + rec.ol) ? rec.ow / (rec.ow + rec.ol) : 0;
    var rating = rec[METHOD] || rec.rating || 0;
    return cwp * 1e6 + owp * 1e3 + rating;
  }

  function topTeams(list, count) {
    return list.slice().sort(function (x, y) { return ccgScore(y) - ccgScore(x); }).slice(0, count);
  }

  function ccgParticipants(conf, recs, ctx) {
    var groups = ctx.divisionStandings && ctx.divisionStandings[conf];
    if (!groups) return [];
    var keys = Object.keys(groups);
    if (keys.length >= 2) {
      return keys.map(function (div) {
        var list = groups[div].teams.map(function (t) { return recs[t.team] || t; });
        var top = topTeams(list, 1)[0];
        return top ? top.team : null;
      }).filter(Boolean);
    }
    var all = [];
    keys.forEach(function (div) {
      groups[div].teams.forEach(function (t) { all.push(recs[t.team] || t); });
    });
    return topTeams(all, 2).map(function (t) { return t.team; });
  }

  // Share of the projected title-game field that changes when this game
  // happens. 0 means the result does not affect the participants.
  function ccgImpact(g, na, nb, conf, ctx) {
    var base = conferenceRecords(conf, ctx);
    if (!base[na] || !base[nb]) return 0;
    var a = sag(g.awayId), b = sag(g.homeId);
    if (!a || !b) return 0;

    // Projected records already include this game. Remove its projected result
    // first so both forced outcomes start from the same pre-game baseline.
    var edge = SG.homeEdge(METHOD);
    var homeWins = (b[METHOD] - a[METHOD] + (g.neutral ? 0 : edge)) >= 0;
    var projWinner = homeWins ? nb : na;
    var projLoser = homeWins ? na : nb;
    if (base[projWinner]) { base[projWinner].cw -= 1; base[projWinner].ow -= 1; }
    if (base[projLoser]) { base[projLoser].cl -= 1; base[projLoser].ol -= 1; }

    function variant(winner, loser) {
      var rec = {};
      Object.keys(base).forEach(function (name) {
        var r = base[name];
        rec[name] = {
          team: name, cw: r.cw, cl: r.cl, ow: r.ow, ol: r.ol,
          rating: r.rating, predictor: r.predictor,
          goldenMean: r.goldenMean, recent: r.recent, strongRecent: r.strongRecent
        };
      });
      if (rec[winner]) { rec[winner].cw += 1; rec[winner].ow += 1; }
      if (rec[loser]) { rec[loser].cl += 1; rec[loser].ol += 1; }
      return ccgParticipants(conf, rec, ctx);
    }

    var aWin = variant(na, nb);
    var bWin = variant(nb, na);
    var total = Math.max(aWin.length, bWin.length, 1);
    var same = 0;
    aWin.forEach(function (name) { if (bWin.indexOf(name) !== -1) same++; });
    return (total - same) / total;
  }

  // The earliest week that still has games left to play. The data file carries a
  // couple of weeks so this keeps working as one week rolls into the next.
  function upcomingWeek() {
    var ws = games().filter(function (g) { return !g.completed && g.week !== null && g.week !== undefined; })
      .map(function (g) { return g.week; });
    return ws.length ? Math.min.apply(null, ws) : null;
  }

  // A game is done for the watch board once the prefetched data says final or
  // ESPN's live record does. The schedule table keeps showing the final score;
  // only the recommendations move on to the next games.
  function isFinal(g) {
    if (g.completed) return true;
    var rec = SG.live && SG.live.of(g.id);
    return !!(rec && rec.state === "post");
  }

  function filtered() {
    var wk = upcomingWeek();
    return games().filter(function (g) {
      if (g.completed) return false;
      if (wk !== null && g.week !== wk) return false;
      return inScope(g);
    });
  }

  function fmtWhen(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return iso;
    var opts = { weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit" };
    if (tz) opts.timeZone = TZ[tz];
    return d.toLocaleString(undefined, opts);
  }

  function etHour(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return 12;
    var s = d.toLocaleString("en-US", { timeZone: "America/New_York", hour: "2-digit", hour12: false });
    return parseInt(s, 10) % 24;
  }

  function localHourInTz(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return etHour(iso);
    var tzid = tz ? TZ[tz] : undefined;
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tzid,
      hour: "2-digit",
      hour12: false
    }).formatToParts(d);
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === "hour") {
        return parseInt(parts[i].value, 10) % 24;
      }
    }
    return etHour(iso);
  }

  function windowOf(iso) {
    var h = localHourInTz(iso);
    if (h >= 22 || h < 4) return "late";
    if (h < 15) return "early";
    if (h < 19) return "afternoon";
    return "evening";
  }

  // Team name with logo and poll badge, no link. Used by the schedule table.
  function teamPlain(name) {
    if (!name) return "";
    return SG.apBadge(name) + SG.teamLogo(name) + '<span class="team-name">' + SG.esc(SG.teamFull(name)) + "</span>";
  }

  // Card team: ranking badge, then the logo, then the short name. The badge is
  // omitted entirely for unranked teams so no empty slot is left on the line.
  function teamCard(name) {
    if (!name) return "";
    var rank = SG.apRank ? SG.apRank(name) : null;
    var badge = rank
      ? '<span class="ap-badge">' + SG.esc(SG.rankLabel()) + " " + rank + "</span>"
      : "";
    return badge + SG.teamLogo(name) + '<span class="team-name">' + SG.esc(SG.teamShort(name)) + "</span>";
  }

  // Watch score colour, cold to hot. Stops are anchored so the common 35-75
  // range spreads across teal, amber and orange instead of bunching into one
  // colour: blue (cold) -> teal -> amber -> orange -> red (hot).
  var SCORE_STOPS = [
    { v: 0, c: [59, 130, 246] },
    { v: 35, c: [20, 184, 166] },
    { v: 55, c: [245, 158, 11] },
    { v: 75, c: [249, 115, 22] },
    { v: 100, c: [220, 38, 38] }
  ];
  function scoreColor(v) {
    v = Math.max(0, Math.min(100, v));
    for (var i = 1; i < SCORE_STOPS.length; i++) {
      var a = SCORE_STOPS[i - 1], b = SCORE_STOPS[i];
      if (v <= b.v) {
        var t = b.v === a.v ? 0 : (v - a.v) / (b.v - a.v);
        var r = Math.round(a.c[0] + (b.c[0] - a.c[0]) * t);
        var g = Math.round(a.c[1] + (b.c[1] - a.c[1]) * t);
        var bl = Math.round(a.c[2] + (b.c[2] - a.c[2]) * t);
        return "rgb(" + r + "," + g + "," + bl + ")";
      }
    }
    return "rgb(220,38,38)";
  }

  function scoreBadge(v) {
    return '<span class="watch-score" style="background:' + scoreColor(v) + ';color:#fff">' + v + "</span>";
  }

  function teamCell(id, fallback) {
    return teamPlain(teamName(id, fallback));
  }

  // One watch card, shared by every kickoff window so the cards look the same.
  // The whole card opens the head-to-head matchup when both teams are rated.
  // Each team gets its own line so a long name cannot wrap the fixture.
  function watchCard(g) {
    var s = score(g, curCtx);
    var away = teamName(g.awayId, g.awayName);
    var home = teamName(g.homeId, g.homeName);
    var meta = [SG.esc(fmtWhen(g.date)), g.tv ? SG.esc(g.tv) : "", g.details ? SG.esc(g.details) : ""]
      .filter(function (x) { return x; }).join(' <span class="watch-sep">/</span> ');
    var playable = h2hEnabled(g);
    var attrs = playable
      ? ' class="watch-card clickable" data-away="' + SG.esc(away) + '" data-home="' + SG.esc(home) +
        '" role="button" tabindex="0" title="Open head to head"'
      : ' class="watch-card"';
    return "<article" + attrs + ">" +
      '<div class="watch-head">' + scoreBadge(s.value) +
      '<span class="watch-tier">' + SG.esc(s.tier) + "</span>" +
      (s.reason ? '<span class="watch-tag">' + SG.esc(s.reason) + "</span>" : "") + "</div>" +
      '<div class="watch-match">' +
      '<span class="watch-team">' + teamCard(away) + "</span>" +
      '<span class="watch-vs">' + (g.neutral ? "vs" : "at") + "</span>" +
      '<span class="watch-team">' + teamCard(home) + "</span>" +
      "</div>" + liveLine(g) +
      '<div class="watch-meta">' + meta + "</div></article>";
  }

  // Sagarin's model line for a game. Used for the watch score and shown in the
  // table when ESPN has not posted a betting line.
  function modelLine(g) {
    var a = sag(g.awayId), b = sag(g.homeId);
    if (!a || !b) return null;
    var edge = SG.homeEdge(METHOD);
    var spread = (b[METHOD] + (g.neutral ? 0 : edge)) - a[METHOD];
    return { favorite: spread >= 0 ? b.team : a.team, margin: Math.abs(spread) };
  }

  // The live record wins once ESPN has it. Otherwise fall back to a score the
  // weekly fetch already saved for a completed game.
  function liveRecord(g) {
    var rec = SG.live ? SG.live.of(g.id) : null;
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

  // The live line for a watch card: the score plus the clock while the game is
  // in progress, or just the final.
  function liveLine(g) {
    var rec = liveRecord(g);
    if (!rec) return "";
    var a = rec.away && rec.away.score !== undefined ? rec.away.score : null;
    var h = rec.home && rec.home.score !== undefined ? rec.home.score : null;
    var text = (a === null ? "-" : a) + "-" + (h === null ? "-" : h);
    var head = rec.state === "in" ? '<span class="live-dot"></span>LIVE' : "Final";
    var clock = rec.state === "in" && rec.detail ? ' <span class="watch-clock">' + SG.esc(rec.detail) + "</span>" : "";
    return '<div class="watch-live">' + head + ' <span class="watch-live-score">' + SG.esc(text) + "</span>" + clock + "</div>";
  }

  var COLUMNS = [
    { key: "week", label: "Wk", cls: "left" },
    { key: "date", label: "Kickoff", cls: "left", type: "str", cell: function (g) { return SG.esc(fmtWhen(g.date)); } },
    { key: "tv", label: "TV", cls: "left tv-col", type: "str", cell: function (g) { return g.tv ? SG.esc(g.tv) : '<span class="dim">TBD</span>'; } },
    { key: "away", label: "Away", cls: "left team-head", type: "str", value: function (g) { return teamName(g.awayId, g.awayName); }, cell: function (g) { return teamCell(g.awayId, g.awayName); } },
    { key: "home", label: "Home", cls: "left team-head", type: "str", value: function (g) { return teamName(g.homeId, g.homeName); }, cell: function (g) { return teamCell(g.homeId, g.homeName); } },
    { key: "score", label: "Score", cls: "left score-col", type: "str", value: function (g) { var r = liveRecord(g); return r && r.away && r.home ? String(r.away.score) + "-" + String(r.home.score) : ""; }, cell: function (g) { var r = liveRecord(g); return r && SG.live ? SG.live.cell(r) : '<span class="dim">-</span>'; } },
    { key: "site", label: "Site", cls: "left", type: "str", value: function (g) { return g.city || g.venue || ""; }, cell: function (g) {
      var s = g.city || g.venue || "";
      if (!s) return '<span class="dim">-</span>';
      return (g.neutral ? '<span class="dim">N </span>' : "") + SG.esc(s);
    } },
    { key: "line", label: "Line", cls: "left", type: "str", value: function (g) { return g.details || ""; }, cell: function (g) {
      if (g.details) return SG.esc(g.details);
      if (g.spread !== null && g.spread !== undefined) return SG.esc(String(g.spread));
      var m = modelLine(g);
      if (!m) return '<span class="dim">-</span>';
      return '<span class="dim">Sag </span>' + SG.esc(m.favorite) + " -" + SG.fmt(m.margin, 1);
    } },
    { key: "watchReason", label: "Vibe", cls: "left", type: "str", value: function (g) { var s = score(g, curCtx); return s.known ? (s.reason || "") : ""; }, cell: function (g) { var s = score(g, curCtx); if (!s.known) return '<span class="dim">-</span>'; return s.reason ? '<span class="watch-tag">' + SG.esc(s.reason) + "</span>" : '<span class="dim">-</span>'; } },
    { key: "watch", label: "Watch", cls: "watch-col", value: function (g) { return score(g, curCtx).value; }, cell: function (g) { var s = score(g, curCtx); return s.known ? scoreBadge(s.value) : '<span class="dim">-</span>'; } }
  ];

  function h2hEnabled(g) {
    var away = teamName(g.awayId, g.awayName);
    var home = teamName(g.homeId, g.homeName);
    return !!(SG.teamByName(away) && SG.teamByName(home));
  }

  function localTime(iso) {
    var d = iso instanceof Date ? iso : new Date(iso);
    if (isNaN(d.getTime())) return "";
    var opts = { hour: "numeric", minute: "2-digit" };
    if (tz) opts.timeZone = TZ[tz];
    return d.toLocaleString(undefined, opts);
  }

  function windowRange(w, refIso) {
    return localTime(tzWallInstant(refIso, w.start)) + " - " + localTime(tzWallInstant(refIso, w.end));
  }

  function tzWallInstant(refIso, hour) {
    var ref = refIso instanceof Date ? refIso : new Date(refIso);
    var tzid = tz ? TZ[tz] : undefined;
    var p = {};
    new Intl.DateTimeFormat("en-US", {
      timeZone: tzid, year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", hour12: false
    }).formatToParts(ref).forEach(function (x) { p[x.type] = x.value; });
    var y = +p.year, mo = +p.month, d = +p.day, mi = +p.minute;
    var dayOff = Math.floor(hour / 24), h = ((hour % 24) + 24) % 24;
    if (tzid) {
      var wallMs = Date.UTC(y, mo - 1, d + dayOff, h, 0, 0);
      var gp = {};
      new Intl.DateTimeFormat("en-US", {
        timeZone: tzid, year: "numeric", month: "2-digit", day: "2-digit",
        hour: "2-digit", minute: "2-digit", hour12: false
      }).formatToParts(new Date(wallMs)).forEach(function (x) { gp[x.type] = x.value; });
      return new Date(wallMs + (wallMs - Date.UTC(+gp.year, +gp.month - 1, +gp.day, (+gp.hour) % 24, +gp.minute, 0)));
    }
    var wall = new Date(y, mo - 1, d + dayOff, h, 0, 0);
    wall.setSeconds(0, 0);
    return wall;
  }

  // Show the best few games in each kickoff window so the picks are spread
  // across the day instead of piling into one slot.
  var PER_WINDOW = 3;

  function getDayOfWeek(iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var tzid = tz ? TZ[tz] : undefined;
    var parts = new Intl.DateTimeFormat("en-US", {
      timeZone: tzid,
      weekday: "long"
    }).formatToParts(d);
    for (var i = 0; i < parts.length; i++) {
      if (parts[i].type === "weekday") return parts[i].value;
    }
    return "";
  }

  function renderWatch(list) {
    var box = document.getElementById("tvWatch");
    if (!box) return;
    // Once a recommendation goes final, pick the next best game in its window.
    // Slots with a TBD matchup have no watch score, so leave those out too.
    list = list.filter(function (g) { return !isFinal(g) && score(g, curCtx).known; });
    if (!list.length) { box.innerHTML = '<p class="note">No upcoming games match the filters.</p>'; return; }
    var watchSort = document.getElementById("tvSort") && document.getElementById("tvSort").value === "kickoff";

    // Group by day of week
    var byDay = {};
    list.forEach(function (g) {
      var day = getDayOfWeek(g.date) || "Unknown";
      (byDay[day] = byDay[day] || []).push(g);
    });

    var html = "";

    // 1. Non-Saturday games section (all non-Saturday games)
    var nonSaturdayGames = [];
    ["Friday", "Thursday", "Wednesday", "Tuesday", "Monday", "Sunday", "Unknown"].forEach(function (day) {
      if (byDay[day] && byDay[day].length) {
        nonSaturdayGames.push.apply(nonSaturdayGames, byDay[day]);
      }
    });

    if (nonSaturdayGames.length) {
      var arr = nonSaturdayGames.slice().sort(function (a, b) {
        return score(b, curCtx).value - score(a, curCtx).value;
      });
      // Minimum score threshold of 35
      arr = arr.filter(function (g) { return score(g, curCtx).value >= 35; });
      arr = arr.slice(0, PER_WINDOW);
      if (watchSort) {
        arr.sort(function (a, b) {
          if (a.date !== b.date) return a.date < b.date ? -1 : 1;
          return score(b, curCtx).value - score(a, curCtx).value;
        });
      }
      html += '<div class="watch-window"><h4 class="watch-window-title">Non-Saturday games</h4><div class="watch-grid">';
      html += arr.map(watchCard).join("");
      html += "</div></div>";
    }

    // 2. Saturday games grouped by kickoff windows
    var saturdayGames = byDay["Saturday"] || [];
    if (saturdayGames.length) {
      var byWin = {};
      saturdayGames.forEach(function (g) {
        var w = windowOf(g.date);
        (byWin[w] = byWin[w] || []).push(g);
      });
      WINDOWS.forEach(function (w) {
        var all = byWin[w.key] || [];
        if (!all.length) return;
        var arr = all.slice().sort(function (a, b) {
          return score(b, curCtx).value - score(a, curCtx).value;
        });
        // Minimum score threshold of 35
        arr = arr.filter(function (g) { return score(g, curCtx).value >= 35; });
        arr = arr.slice(0, PER_WINDOW);
        if (watchSort) {
          arr.sort(function (a, b) {
            if (a.date !== b.date) return a.date < b.date ? -1 : 1;
            return score(b, curCtx).value - score(a, curCtx).value;
          });
        }
        var ref = all.slice().sort(function (a, b) { return a.date < b.date ? -1 : 1; })[0].date;
        html += '<div class="watch-window"><h4 class="watch-window-title">' + SG.esc(w.label) +
          ' <span class="dim">' + SG.esc(windowRange(w, ref)) + "</span></h4><div class=\"watch-grid\">";
        html += arr.map(watchCard).join("");
        html += "</div></div>";
      });
    }

    box.innerHTML = html;
  }

  function render() {
    if (!SG.state.data) return;
    var table = document.getElementById("tvTable");
    if (!table) return;
    if (!SG.state.tv) {
      document.getElementById("tvCount").textContent = "";
      document.getElementById("tvNote").textContent = "TV data is not loaded yet. It is refreshed by the Action each week.";
      document.getElementById("tvWatch").innerHTML = "";
      table.tBodies[0].innerHTML = "";
      return;
    }
    var list = filtered();
    curCtx = context();
    if (SG.live) SG.live.track("tv", list);
    var sorted = SG.sortRows(list, COLUMNS, sort);
    SG.buildHead(table, COLUMNS, sort, function (key) {
      SG.toggleSort(sort, key, COLUMNS);
      render();
    });
    SG.fillBody(table, COLUMNS, sorted);
    // Mark rows whose two teams can open a head-to-head, and carry the teams on
    // the row so a click anywhere on it opens the matchup.
    var body = table.tBodies[0];
    for (var ri = 0; ri < sorted.length && ri < body.rows.length; ri++) {
      var g = sorted[ri], tr = body.rows[ri];
      if (h2hEnabled(g)) {
        tr.classList.add("clickable");
        tr.setAttribute("data-away", teamName(g.awayId, g.awayName));
        tr.setAttribute("data-home", teamName(g.homeId, g.homeName));
        tr.title = "Open head to head";
      }
    }
    document.getElementById("tvCount").textContent = list.length + " games";
    document.getElementById("tvNote").textContent = "Upcoming ESPN games. Sort by watchability or kickoff, filter by group, conference or team, pick a time zone. Games to watch picks the best games per window. The Score column fills in from ESPN while a game is in progress. When ESPN has no betting line, the Sagarin model line (Sag ...) is shown and used for the closeness part of the watch score. Watch score = close game + team rating + playoff impact + conference title impact (12-team format) + rivalry.";
    renderWatch(list);
  }

  function fillConf() {
    var sel = document.getElementById("tvConf");
    if (!sel || !SG.state.data) return;
    var cur = sel.value;
    sel.innerHTML = '<option value="">All conferences</option>';
    var seen = {};
    SG.state.data.conferences.forEach(function (c) {
      var n = SG.mergeConf(c.name);
      if (seen[n]) return;
      seen[n] = true;
      var o = document.createElement("option");
      o.value = n;
      o.textContent = n;
      sel.appendChild(o);
    });
    sel.value = cur || "";
  }

  function syncScope() {
    document.getElementById("tvConf").classList.toggle("hidden", scope !== "conf");
    document.getElementById("tvSearch").classList.toggle("hidden", scope !== "team");
  }

  function init() {
    fillConf();
    syncScope();
    if (SG.live) {
      SG.live.onUpdate(function () {
        if (!document.getElementById("tab-tv").classList.contains("hidden")) render();
      });
    }
    SG.$$("#tvScope .seg").forEach(function (seg) {
      seg.addEventListener("click", function () {
        scope = seg.dataset.scope;
        SG.$$("#tvScope .seg").forEach(function (s) { s.classList.toggle("active", s === seg); });
        syncScope();
        render();
      });
    });
    document.getElementById("tvConf").addEventListener("change", function (e) { conf = e.target.value; render(); });
    document.getElementById("tvGroup").addEventListener("change", function (e) { group = e.target.value; render(); });
    document.getElementById("tvSearch").addEventListener("input", function (e) { search = e.target.value.trim(); render(); });
    document.getElementById("tvSort").addEventListener("change", function (e) {
      sort = e.target.value === "kickoff" ? { key: "date", dir: 1 } : { key: "watch", dir: -1 };
      render();
    });
    document.getElementById("tvTz").addEventListener("change", function (e) { tz = e.target.value; render(); });

    // The whole watch card and the whole schedule row open the head-to-head
    // matchup. Delegate once so repeated renders do not stack handlers.
    function openFrom(el) {
      if (!el) return;
      var a = el.getAttribute("data-away"), b = el.getAttribute("data-home");
      if (a && b) SG.openMatchup(a, b);
    }
    var watchBox = document.getElementById("tvWatch");
    if (watchBox) {
      watchBox.addEventListener("click", function (e) {
        var card = e.target.closest ? e.target.closest(".watch-card.clickable") : null;
        if (!card) return;
        e.preventDefault();
        openFrom(card);
      });
    }
    var tableBox = document.getElementById("tvTable");
    if (tableBox) {
      tableBox.addEventListener("click", function (e) {
        var tr = e.target.closest ? e.target.closest("tr.clickable") : null;
        if (!tr) return;
        e.preventDefault();
        openFrom(tr);
      });
    }
    render();
  }

  SG.state.modules.tv = {
    init: init,
    render: function () { fillConf(); render(); }
  };
})();
