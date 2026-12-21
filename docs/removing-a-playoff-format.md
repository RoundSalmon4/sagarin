# Removing a playoff format

The site supports two playoff formats: the current 12-team field and the
24-team field starting in 2027. The 12-team field is scheduled to be dropped
after the 2026-27 season.

Everything that is specific to one format is tagged with a searchable marker:

- `[12-TEAM ONLY]` in code and HTML
- the format list in `assets/formats.js`

To remove a format, delete its entry in `assets/formats.js`, then delete the
code carrying that format's marker. The steps below cover the 12-team format.

## 1. Format catalog

`assets/formats.js`

- Delete the `"12"` entry from `FORMATS`.
- Remove `"12"` from `ORDER`.

`SG.DEFAULT_FORMAT` then becomes `"24"` automatically. The predictor, the TV
watch score and the Sim Deep Dive all read the default from this file, so no
other default needs editing.

## 2. Page markup

`index.html`

- Remove the `data-format="12"` button from `#playoffFormat`.
- Remove the `<option value="12">` from `#simdeepFormat`.
- Remove the "Projected conference championships" heading and `#ccgBoard`
  block (the 24-team config sets `conferenceTitleGames: false`).

## 3. Playoff predictor

`assets/playoff.js`

Delete the functions below (they are marked `[12-TEAM ONLY]`):

- `ccgOutcomes`, `getActualCcgs`, `getCcgGameIds`, `ccgResult`,
  `ccgMatchups`, `renderCcg`, and the `NEUTRAL_CCG` table.
- `actualField` is already generalized: it reads the format's published field
  and returns `null` until a field with that seed count exists.

Remove the 12-team branches:

- In `fieldFromRecords`, the `if (is12 && ccgs)` champion block.
- In `runOnce`, the `if (Number(format) === 12)` bracket.
- In `staticBracket`, the `if (Number(format) === 12)` bracket.
- In `buildField` / `render` / `renderBubble`, the `ccgOutcomes` and
  `ccgMatchups` calls and the `renderCcg(...)` call.
- In `render`, the `is12` note strings and the `fieldIsSet()` helper (with the
  bubble now always a projection, the note reverts to the simulated-season
  wording).

Keep `FIELD_FORMATS`-independent helpers: `projectedRecords`, `simContext`,
`conferenceOrder`, `titleTeams`, `fieldFromRecords` (24 branch),
`resume` scoring, and the shared `play` engine.

## 4. Data loading

`assets/core.js`

- Remove the `data/sim-12-<method>.json` entry from `loadAll()`.
- Remove `SG.state.sim12` / `sim12Method` and the `sim12Changed` comparisons.

`assets/tv.js`

- Remove the `[12-TEAM ONLY]` published-field block (`ctx.actualField`).
- Remove the 12-team first-round matchup block.
- The watch-score sim now follows `SG.DEFAULT_FORMAT`; no change needed once
  the catalog drops 12.

## 5. Sim Deep Dive

`assets/simdeep.js`

- Remove `options12` and `roundOrder12`.
- Remove the `format === "12"` branch in the round-reached logic.

## 6. Scripts and data

`scripts/run-sim.js`

- Change the format loop from `[12, 24]` to `[24]`.
- Delete `data/sim-12-*.json` and stop refitting 12-team data.
- `data/cfp-fields.json` holds the committee's field; `actualField` now reads
  the active format's seed count, so the 24-team field uses it once a 24-entry
  field is published.

## 7. Verify

- Both the Playoff Predictor and Sim Deep Dive load with no console errors.
- The bubble table shows for the remaining format.
- The TV watch score still uses the simulation.
- Run `node --check` on every edited `assets/*.js` file and
  `scripts/run-sim.js`.
