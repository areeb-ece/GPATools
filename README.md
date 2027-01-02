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

GPA Tools answers the question most students have: what do I need on the final? Type your marks as they come back, and the answer stands on a ruler at the mark it names, with every other letter and the mark it starts at beside it. It also works out your term GPA and cGPA. It's one of a set of three tools with [PrereqFlow](https://areeb-ece.github.io/prereqflow/) and [OTU Calendar](https://areeb-ece.github.io/otucalendar/): your timetable creates the courses, and your grades show up on your prerequisite map. It's a static site with no build step and no server, and your grades never leave the browser.

## Screenshots

![A course page: to keep an A− you need 78.54% on the final, marked on a ruler whose spaces are the letters those marks would earn, above a mark book of quizzes, assignments, labs, a midterm and the final](docs/images/screenshot.webp)

![The overview: the cGPA, what it becomes if the term ends as it stands, and each term's courses with the mark needed on the final to keep each letter](docs/images/overview.webp)

## Features

- The mark you need on the final for the letter you're at, or for any other: choose it on the ruler or from a list
  - A final that must be passed on its own: no letter needs less than its pass mark, and a failed final fails the course
  - With no final marked, the average needed on everything left
  - What's assumed on your other work left: your mark so far, or a percentage you choose
- A mark book for each course
  - Marks typed as `85`, `85%`, `17/20` or `ex` (excused), or several pasted at once. Enter goes to the next empty one
  - Best *n* of *m*, and best marks that count for more (the better midterm, say)
  - Extra credit: an assessment on top of the 100%, or points on the course mark
  - A mark over 120 isn't counted until it's fixed, with the likely fix (`855` → 85.5)
  - Weights that don't make 100%: under, the rest counts as work still to come; over, no mark shows until they're fixed
  - The whole outline as lines of text (`Quizzes, 10, 5, best 4`), typed, pasted or edited
- Your mark so far, a projection, and the range you can still end in
- Term GPA and cGPA on Ontario Tech's scale, weighted by credits
  - A repeated course counts once: the better finished attempt
  - What your cGPA becomes if the term ends as it stands
  - Optional rounding to a whole percent before the letter (89.5 → A+)
  - Courses can be left out of the cGPA (pass/fail, transfer credit)
- Final grades typed straight in (a letter, with an optional percentage) for past courses
- Program page (from PrereqFlow): your program by semester with your letters, and the average needed on the courses left to reach a target cGPA
- Undo for every change, also with `Ctrl Z`. Everything is saved in this browser as you type
- Backups: save a `.json`, and see what opening one would change before it does
- Light and dark, full keyboard use, and a bar for "out of" above a phone's keyboard

### The OTU Tools suite

The three tools are served from the same address, so they share the browser's `localStorage`. Each tool writes only its own entries and reads the others'. Nothing is sent over the network. `js/suite.js` defines the shared entries and is copied unchanged into all three repos.

| Entry | Written by | Read by | Holds |
| --- | --- | --- | --- |
| `otu.schedule.v1` | OTU Calendar | GPA Tools | each imported term's course codes, titles, CRNs and schedule types |
| `otu.grades.v1` | GPA Tools | PrereqFlow | one grade per course code (the attempt that counts), final or so far, and the cGPA |
| `prereqflow.session.v2`, `prereqflow.plan.v1` | PrereqFlow | GPA Tools | the map's courses, programs and elective slots, and the completed and goal courses |

GPA Tools keeps its own data under `gpatools.v1`. Light or dark is the `theme` field of `design.settings`, shared by every site at areeb-ece.github.io.

## Technologies

- JavaScript, HTML, CSS (no framework, no build step)
- No runtime dependencies (`package.json` lists none); app version 1.0.0
- Font: Roboto Serif (SIL Open Font License 1.1, in `assets/fonts/`)
- Dev/test: Node's built-in test runner (`node --test`), Playwright 1.56.1 with Chromium (installed with `--no-save`, used by CI)
- Node 22 (used by CI)

### How it's put together

```text
index.html                 page and Content Security Policy
css/suite.css              the set's look: type, colours, buttons, dialogs (same file in all three repos)
css/style.css              this tool's own: the ruler, the mark book, the pages
js/grades.js               the grade engine: marks, letters, targets, GPA and repeats (pure, no DOM)
js/suite.js                the data shared with OTU Calendar and PrereqFlow (same file in all three repos)
js/suite-ui.js             undo, menus, dialogs, how a grade is drawn (same file in all three repos)
js/theme.js                light or dark, before the page draws (same file in all three repos)
js/store.js                saved data (gpatools.v1) and the grades published for the other tools
js/views.js                Overview, Course and Program pages, and the ruler
js/dialogs.js              adding and editing courses, assessments and outlines; opening a backup
js/app.js                  routing, tabs, saving and undo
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

There is no build step. You can also open `index.html` from disk. The links to the other tools only work on the published site.

To publish your own copy, turn on GitHub Pages for the repository (Settings → Pages → deploy from the `main` branch, root folder).

### Tests

```bash
npm test
npm i --no-save playwright@1.56.1
npx playwright install chromium
npm run test:browser
```

## Usage

1. Add a course. If your schedule is in OTU Calendar, its courses can be added in one press.
2. Type its assessments from the course outline, one line each: `Labs, 20, 8` is eight labs worth 20% together. A line called Final or Final exam is taken as the final.
3. Type marks as they come back, and read what you need on the final. Press another letter on the ruler to see what it needs.
4. Press an assessment's name to change its weight, drop the lowest marks, set a pass mark or make it extra credit.
5. When a course is over, use **Edit course** to type the final grade from your transcript.

Your grades are kept in this browser only. Use **Save a backup** on the Overview to keep a copy or to move them to another browser.

## Project Status

Version 1.0.0, in use. Not an official Ontario Tech tool: check your marks against what your instructors post and your transcript.

## Author

areeb: [areeb-ece.github.io](https://areeb-ece.github.io/) · [GitHub](https://github.com/areeb-ece)

## License

MIT. See [LICENSE](LICENSE). Roboto Serif is under the SIL Open Font License 1.1 ([assets/fonts/OFL-RobotoSerif.txt](assets/fonts/OFL-RobotoSerif.txt)).
