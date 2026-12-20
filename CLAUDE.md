# CLAUDE.md

GPA Tools: a static, no-build web tool in areeb's family of tools (`areeb-ece.github.io`,
`prereqflow`, `otucalendar`, `LaplaceAnalyser`). Served at
https://areeb-ece.github.io/GPATools/. `PRODUCT.md` says who it is for and what it promises.

## Layout

- `js/grades.js`: the pure grade engine (global `GT`, also `require`-able). Every mark,
  letter, target and GPA shown comes from here. Header comment has the data model.
- `js/suite.js`: the localStorage contract shared by the three tools (`OTUSuite`). It is
  copied byte-identical into `otucalendar` and `prereqflow`: never edit it here alone.
- `js/sheet.js`: the .xlsx importer (`GTSheet`), pure.
- `js/store.js`: saved data (`gpatools.v1`), cleaning of bad storage, publishing
  `otu.grades.v1` after every change.
- `js/views.js`: sidebar, Overview, Course, Program pages. `js/app.js`: routing, header
  actions, toasts, the import dialog, links to the other tools.

## Hard rules

- **No build step, no framework, no dependencies in `package.json`.** Classic scripts
  (globals), no modules. `package.json` is CommonJS because `grades.js` and `suite.js` use
  `module.exports`.
- **The UI does no grade maths.** If a number is needed, add it to `grades.js` with a test.
- **The look comes from the shared design files** (`areeb-ece.github.io/public/design/`,
  served at `/design/`). `css/style.css` uses their tokens only: no raw colours, sizes or
  durations. `assets/design/` is an offline copy; refresh it when the master changes,
  never edit it.
- **CSP stays strict** (`index.html`, same as OTU Calendar): no inline scripts or styles, no
  `style` attributes (set dynamic styles with `el.style.setProperty`), no network. Build
  DOM with `h()` / `createElement` and `textContent`, never `innerHTML` with user text.
- **Never lose work.** Everything persists to `gpatools.v1` on every change; deleting a
  course or an assessment shows a toast with Undo; unreadable storage is kept under
  `gpatools.v1.unreadable` and never crashes the page.
- **Status is never colour alone.** A grade still in progress is a dashed tag with "so far"
  for screen readers; failed, secured and out of reach are words.
- WCAG 2.2 AA: full keyboard use, visible focus, works at 360px wide, respects reduced
  motion and the shared Animations switch.
- **Tests before commits:** `npm test`, then `npm run test:browser` offline and with
  `DESIGN_DIR` pointing at the portfolio's `public/design`.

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
