/*
 * Playoff format catalog.
 *
 * Single source of truth for the playoff formats the site supports. Removing a
 * format (for example the 12-team field once the 2026-27 season ends) is meant
 * to be mechanical: drop its entry below, then delete the code tagged
 * "[12-TEAM ONLY]" (see docs/removing-a-playoff-format.md).
 *
 * Fields:
 *   id                    numeric seed count used in the UI and data.
 *   label                 button / option text.
 *   seeds                 number of teams in the field.
 *   conferenceTitleGames  whether conference title games feed the field.
 *   byeSeeds              how many top seeds get a first-round bye.
 *   firstRoundHosts       seeds that host a first-round game.
 *   resultSources         data files that only apply to this format.
 *
 * Works in the browser (window.PlayoffFormats) and under node.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.PlayoffFormats = factory();
  }
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  var FORMATS = {
    "12": {
      id: 12,
      label: "12 team (current)",
      seeds: 12,
      conferenceTitleGames: true,
      byeSeeds: 4,
      firstRoundHosts: [5, 6, 7, 8],
      rounds: ["First Round", "Quarterfinal", "Semifinal", "Championship"],
      resultSources: ["data/sim-12", "data/cfp-fields.json"]
    },
    "24": {
      id: 24,
      label: "24 team (from 2027)",
      seeds: 24,
      conferenceTitleGames: false,
      byeSeeds: 8,
      firstRoundHosts: [9, 10, 11, 12, 13, 14, 15, 16],
      rounds: ["First Round", "Second Round", "Quarterfinal", "Semifinal", "Championship"],
      resultSources: ["data/sim-24", "data/cfp-fields.json"]
    }
  };

  // Order the UI shows the formats in. Removing a format is one entry here plus
  // its object above.
  var ORDER = ["12", "24"];

  return {
    formats: FORMATS,
    order: ORDER,
    default: ORDER[0],
    get: function (id) { return FORMATS[String(id)] || null; }
  };
});
