# GPA Tools

A grade and GPA calculator for Ontario Tech students, right in your browser.

**Live:** [areeb-ece.github.io/GPATools](https://areeb-ece.github.io/GPATools/)

## Table of Contents

- [About](#about)
- [Screenshots](#screenshots)
- [Features](#features)
- [Technologies](#technologies)
- [Setup](#setup)
- [Usage](#usage)
- [Project Status](#project-status)
- [Author](#author)
- [License](#license)

## About

GPA Tools works out where your marks stand. It shows what each course is worth so far, what you need on the final for each letter grade, and your term GPA and cGPA. It follows the layout of the grade spreadsheet I used to keep: rows of assessments, each with a mark and a weight, with bonus rows that go past 100%. It can also import that spreadsheet. It's part of a small suite with [PrereqFlow](https://areeb-ece.github.io/prereqflow/) and [OTU Calendar](https://areeb-ece.github.io/otucalendar/): your timetable creates the courses, and your grades show up on your prerequisite chart. It's a static site with no build step and no server, and your grades never leave the browser.

## Screenshots

![A course page with its result (current mark, letter so far, range) above the assessments table, where quizzes are typed as scores and the best 4 of 5 count](docs/images/screenshot.webp)

![The final exam targets: the mark needed on the final for each letter, with the final required to be passed at 50%](docs/images/targets.webp)

## Features

- Courses as rows of assessments, as in a spreadsheet
  - Weight, number of items, and one mark per item, typed as `85`, `85%`, `17/20` or `ex` (excused)
  - Best *n* of *m* (drop the lowest marks) and weight by rank (the better midterm counts more)
  - Bonus marks: an assessment marked as extra credit (on top of 100%), or a flat bonus on the course mark
  - A warning when the weights don't add up to 100%
- Results: current mark on graded work, a projection (your average, or a percentage you choose, on the rest), and the range from scoring 0 to 100 on what's left
- Final exam targets: the mark needed on the final for A+ (4.3), A (4.0), A- (3.7) and every other passing letter
  - A final that must be passed on its own: no target goes below its pass mark (50% by default), and a failed final fails the course
  - With no final marked, the mark needed on everything still ungraded
- Term GPA and cGPA on Ontario Tech's scale, weighted by credit hours
  - A repeated course counts once in the cGPA: the attempt with the higher grade (the other is marked Excluded)
  - A projected cGPA that includes courses in progress
  - Optional rounding to a whole percent before the letter (89.5 → A+)
  - Courses can be left out of the GPA (pass/fail, transfer credit)
- Final grades typed straight in (a letter, with an optional percentage) for past courses
- Import
  - Your term's courses from OTU Calendar
  - A grade spreadsheet (`.xlsx`): course tables with *Assessment / Mark / Value* columns and a master sheet of letter grades
  - A `.json` backup saved from GPA Tools
- Program page (from PrereqFlow): every course in your program by semester, graded, in progress, completed without a grade, or left; and the average needed on the courses left to reach a target cGPA
- Delete with Undo; everything is saved in this browser as you type

### The OTU Tools suite

The three tools are served from the same address, so they share the browser's `localStorage`. Each tool writes only its own entries and reads the others'. Nothing is sent over the network. `js/suite.js` defines the shared entries and is copied unchanged into all three repos.

| Entry | Written by | Read by | Holds |
| --- | --- | --- | --- |
| `otu.schedule.v1` | OTU Calendar | GPA Tools | each imported term's course codes, titles, CRNs and schedule types |
| `otu.grades.v1` | GPA Tools | PrereqFlow | one grade per course code (the attempt that counts), final or in progress, and the cGPA |
| `prereqflow.session.v2`, `prereqflow.plan.v1` | PrereqFlow | GPA Tools | the chart's courses and programs, and the completed and goal courses |

GPA Tools keeps its own data under `gpatools.v1`. The shared settings (theme, accent, sky) are under `design.settings`, as on every site at areeb-ece.github.io.

## Technologies

- JavaScript, HTML, CSS (no framework, no build step)
- No runtime dependencies (`package.json` lists none); app version 1.0.0
- Spreadsheet import is self-written: a ZIP reader using the browser's `DecompressionStream`, plus an XML cell reader and a small formula evaluator
- Fonts: mononoki (Matthias Tellen, SIL Open Font License 1.1, in `assets/fonts/`) and Libre Franklin (from the shared `/design/` files)
- Dev/test: Node's built-in test runner (`node --test`), Playwright 1.56.1 with Chromium (installed with `--no-save`, used by CI), Python 3 with openpyxl (only to regenerate the spreadsheet test fixture)
- Node 22 (used by CI)

### How it's put together

```text
index.html                 page, Content Security Policy, shared design links
css/style.css              this page's layout and parts, using the shared tokens only
js/grades.js               the grade engine: marks, letters, targets, GPA and repeats (pure, no DOM)
js/suite.js                the data shared with OTU Calendar and PrereqFlow (same file in all three repos)
js/sheet.js                .xlsx reader and spreadsheet → courses
js/store.js                saved data (gpatools.v1) and the grades published for the other tools
js/views.js                sidebar, Overview, Course and Program pages
js/app.js                  routing, header actions, import dialog, toast with Undo
js/theme.js                offline fallback: links assets/design/ and restores light/dark
assets/design/             offline copy of the shared tokens.css and ui.css (never edited)
scripts/make-fixture.py    builds the fictional spreadsheet in tests/fixtures/
tests/*.test.js            unit tests (node --test)
tests/browser-check.js     end-to-end check in Chromium (Playwright)
tests/serve.js             serves the site at /GPATools/ as GitHub Pages does
```

## Setup

### Prerequisites

- Node 22 (to serve the site locally and run the tests) or any static file server
- A current Chromium-based browser, Firefox or Safari
- Playwright 1.56.1 with Chromium, only for the browser check

### Run locally

```bash
git clone https://github.com/areeb-ece/GPATools.git
cd GPATools
npm run serve      # http://127.0.0.1:8080/GPATools/
```

There is no build step. You can also open `index.html` from disk. Then the shared design files can't load, so the page uses its own copy in `assets/design/` and your system fonts.

To publish your own copy, turn on GitHub Pages for the repository (Settings → Pages → deploy from the `main` branch, root folder).

### Tests

```bash
npm test
npm i --no-save playwright@1.56.1
npx playwright install chromium
npm run test:browser
```

To check against the real shared design, point `DESIGN_DIR` at the portfolio's design folder:

```bash
DESIGN_DIR=../areeb-ece.github.io/public/design npm run test:browser
```

To rebuild the fictional spreadsheet used by the importer's tests:

```bash
python3 scripts/make-fixture.py
```

## Usage

1. Add a course, or import one. Courses can come from OTU Calendar (import your schedule there first), from your grade spreadsheet, or from a backup.
2. Add its assessments from the course outline: a name, a weight and the number of items. Then type marks as they come back.
3. Open an assessment's options (⋯) to mark it as the final exam, require a pass mark on it, drop the lowest marks, weight by rank, or make it extra credit.
4. Read **Needed on the final** to see the mark you need on the final for each letter.
5. When a course is over, switch it to **Final grade** and pick the letter from your transcript.

Your grades are kept in this browser only. Use **Save .json** to keep a backup or to move them to another browser.

## Project Status

Version 1.0.0, in use. Not an official Ontario Tech tool: check your marks against what your instructors post and your transcript.

## Author

areeb: [areeb-ece.github.io](https://areeb-ece.github.io/) · [GitHub](https://github.com/areeb-ece)

## License

MIT. See [LICENSE](LICENSE). mononoki is under the SIL Open Font License 1.1 ([assets/fonts/OFL-mononoki.txt](assets/fonts/OFL-mononoki.txt)).
