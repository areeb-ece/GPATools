# CLAUDE.md

GPA Tools: a static, no-build web tool in areeb's family of tools (`areeb-ece.github.io`,
`prereqflow`, `otucalendar`, `LaplaceAnalyser`). Served at
https://areeb-ece.github.io/GPATools/. `PRODUCT.md` says who it is for and what it promises.

## Layout

- `js/grades.js`: the pure grade engine (global `GT`, also `require`-able). Every mark,
  letter, target and GPA shown comes from here. Header comment has the data model.
- `js/suite.js`: the localStorage contract shared by the three tools (`OTUSuite`). It is
  copied byte-identical into `otucalendar` and `prereqflow`: never edit it here alone.
- `js/store.js`: saved data (`gpatools.v1`), cleaning of bad storage, publishing
  `otu.grades.v1` after every change.
- `js/suite-ui.js`: what the three pages share on screen (switch, undo slip, menus, dialogs, how
  a grade is drawn). `js/theme.js`: sets light or dark before the page draws.
- `js/views.js`: Overview, Course and Program pages, the ruler and the phone mark bar.
  `js/dialogs.js`: everything typed in a dialog. `js/app.js`: routing, tabs, saving with undo,
  backups, links to the other tools.

## Hard rules

- **No build step, no framework, no dependencies in `package.json`.** Classic scripts
  (globals), no modules. `package.json` is CommonJS because `grades.js` and `suite.js` use
  `module.exports`.
- **The UI does no grade maths.** If a number is needed, add it to `grades.js` with a test.
- **CSP stays strict** (`index.html`, same as OTU Calendar): no inline scripts or styles, no
  `style` attributes (set dynamic styles with `el.style.setProperty`), no network. Build
  DOM with `h()` / `createElement` and `textContent`, never `innerHTML` with user text.
- **Never lose work.** Everything persists to `gpatools.v1` on every change; deleting a
  course or an assessment can be undone; storage that can't be read stays where it is, gets its
  own page and a copy under `gpatools.v1.unreadable`, and never looks like a first visit.
- **Status is never colour alone.** A grade so far is a dashed letter, spoken with "so far";
  failed and out of reach are words.
- WCAG 2.2 AA: full keyboard use, visible focus, works at 320px wide, respects reduced motion.
- **Tests before commits:** `npm test`, then `npm run test:browser`.

## Design rules (the set)

PrereqFlow, OTU Calendar and GPA Tools are one set: three printed sheets from one press.
The full rules are in `areeb-ece/design-overhaul`, `design-briefs/proposals/otu-suite/`.

- **Ink is settled, pencil is not.** A final grade, a completed course and an earned mark are
  solid ink. A grade so far, a projection and an assumption are dashed, italic and grey.
- **Own copy, nothing loaded from elsewhere.** `css/suite.css`, `js/suite-ui.js`, `js/theme.js`,
  `js/suite.js` and the two fonts in `assets/fonts/` are byte-identical in the three repos:
  change one, copy it to the other two. The site never loads `/design/`.
- **Tokens only.** Colours, sizes, spacing and durations come from the tokens in
  `css/suite.css` (repeated as fallbacks at the top of `css/style.css`). GPA Tools has no colours of its
  own.
- **One typeface, Roboto Serif, at the tool's own width.** No code face. Nothing is set in
  capitals or small capitals. Arrows, ticks and chevrons are inline SVG.
- **Square sheets.** 2 px radius, no shadows; layers are separated by an ink rule.
- **Light and dark:** `localStorage` `design.settings` is shared by every site. Write only its
  `theme` field, as `"light"` or `"dark"`, and only when the switch is pressed. With no saved
  choice, follow the system.
- **Say a fact once per screen,** where it's used. Don't explain an obvious control. What a
  shape shows instead of a word is still spoken.
- **No disabled buttons, no hover-only facts, one main button per screen.** A button that can't
  act yet says what's missing and goes there.
- **Every change to saved work has Undo,** with no timer, and `Ctrl Z` outside a text field.
- **The same words in all three:** `MATH 1020U`, `Winter 2027`, `Year 1 Sem 2`, `A−` with a real
  minus (stored data keeps `A-`). A final F is the correcting-pen red; an F so far never is.
  Words not to use: available, locked, left, secured, excluded, in progress, tier.
- Motion: `--fast` for hover, `--move` for anything that changes place, none with reduced motion.

### GPA Tools' own

- **A mark book with a ruler on top.** The answer stands on the ruler, at the mark it names. The
  ruler's uneven spaces are the letters those marks would earn.
- **Four kinds of number, four forms:** earned is upright and heavy; so far is upright and
  regular; projected or assumed is italic pencil with a dashed underline; needed is the widest
  and largest on the page.
- Marks, averages and needed marks always have two places, points one, GPAs two. A needed mark is
  rounded up to the next hundredth, and a mark never shows as a letter it hasn't reached.

## Display rules

No inferable bloat in the UI or in exports (image, SVG, PDF, print, text). Displayed
text is bloat if any of these apply:

1. **Inferable from the view:** it restates what the viewer can already see or count on
   the same screen or export (totals of visible cards, per-column counts, "7 to go" next
   to a list of those 7).
2. **Not about this view:** it describes data that isn't shown (whole-sheet totals on an
   export of the goal path). Any number that stays is computed from exactly what that
   view displays.
3. **Trivia:** it doesn't help the user decide or do anything (link, card or machine
   counts, layout mode, generation dates and timestamps).
4. **Raw internal format:** an internal code where a human label exists ("1-1" →
   "Year 1 Sem 1", "202701" → "Winter 2027").
5. **Duplicate:** the same fact twice on one view. Keep the one in the most useful place.

Test for every candidate: given what's still visible, would the user lose anything they
need if it were gone? If not, leave it out.

Keep: legends and keys, a status label that is the only non-colour cue for that status,
titles, and any fact the user needs that appears nowhere else on the view. Useful text
in the wrong place gets moved, not deleted.
