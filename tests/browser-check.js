/* End-to-end check in a real browser (needs Playwright: `npm i --no-save playwright@1.56.1`).
 * Serves the site at /GPATools/ as GitHub Pages does and asserts: no script errors, no
 * Content Security Policy violations, no request leaves the page's own files, no sideways
 * scrolling at laptop, phone or 320px width; the sample loads; marks typed as scores update the
 * average and what's earned; the ruler, its letters and the assumption work by mouse and keyboard;
 * marks over 120 wait for a fix; "must be passed" sets the pass mark; a typed-in final grade
 * completes a course; OTU Calendar and PrereqFlow data show up and can be added; otu.grades.v1 is
 * written; everything survives a reload; every change can be undone; backups round-trip; saved
 * marks that can't be read are kept, never taken for a first visit. Screenshots go to
 * test-results/screenshots/. */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { serve, ROOT, BASE_PATH } = require("./serve.js");
const { chromium } = require("playwright");

const SHOTS = path.join(ROOT, "test-results", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const { server, origin } = await serve();
  const base = origin + BASE_PATH;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

  // A page with watchers on errors, CSP violations and requests; `clean` asserts none fired.
  async function open(viewport, seed, o = {}) {
    const context = await browser.newContext({ viewport, acceptDownloads: true, reducedMotion: "reduce", ...o });
    await context.clock.setFixedTime(new Date("2026-10-15T12:00:00"));
    if (seed) {
      // runs before the page's own scripts, once per browser context (not on reloads)
      await context.addInitScript((s) => {
        if (localStorage.getItem("__seeded")) return;
        localStorage.setItem("__seeded", "1");
        for (const [k, v] of Object.entries(s)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
      }, seed);
    }
    const page = await context.newPage();
    const errors = [], outside = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("request", (r) => {
      const u = r.url();
      if (u.startsWith("data:") || u.startsWith("blob:")) return;
      if (!u.startsWith(base)) outside.push(u); // not even /design/ on the same site
    });
    await page.addInitScript(() => {
      window.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
    });
    page.setDefaultTimeout(15000);
    await page.goto(base);
    await page.waitForSelector(".page-title");
    const clean = async (what) => {
      assert.deepEqual(errors, [], `${what}: script errors`);
      assert.deepEqual(await page.evaluate(() => window.__csp), [], `${what}: CSP violations`);
      assert.deepEqual(outside, [], `${what}: requests leaving the tool`);
      const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(wide[0] <= wide[1] + 1, `${what} scrolls sideways: ${wide}`);
      const nameless = await page.evaluate(() => [...document.querySelectorAll("button, a, input, select, textarea")].filter((e) => e.checkVisibility() && !(e.getAttribute("aria-label") || e.textContent.trim() || (e.labels && e.labels.length))).map((e) => e.outerHTML));
      assert.deepEqual(nameless, [], `${what}: controls without a name`);
      const ids = await page.evaluate(() => { const all = [...document.querySelectorAll("[id]")].map((e) => e.id); return all.filter((x, i) => all.indexOf(x) !== i); });
      assert.deepEqual(ids, [], `${what}: repeated ids`);
      assert.equal(await page.locator("button:disabled").count(), 0, `${what}: disabled buttons`);
    };
    return { page, context, clean };
  }
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: false });
  const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("gpatools.v1")));
  const grades = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("otu.grades.v1")));
  const text = (loc) => loc.first().textContent().then((t) => t.replace(/\s+/g, " ").trim());
  const tab = (page, label) => page.locator("#tabs a", { hasText: label }).first();
  const row = (page, name) => page.locator("tr[data-row]").filter({ has: page.getByRole("button", { name: `${name}, edit and options`, exact: true }) });
  const cell = (page, name, k) => row(page, name).locator(".cell[data-k]").nth(k);
  const answer = (page) => text(page.locator("#answer"));
  const numbers = (page) => text(page.locator(".four"));
  const focused = (page) => page.evaluate(() => document.activeElement.id);
  const type = async (loc, v) => { await loc.fill(v); await loc.press("Tab"); };
  const ready = (page) => page.waitForSelector(".course");

  // a course through the dialog
  async function addCourse(page, code, more) {
    await page.click("#tabAdd");
    await page.waitForSelector("#cCode");
    await page.fill("#cCode", code);
    if (more) await more();
    await page.click("dialog button[type=submit]");
    await ready(page);
  }

  const SCHEDULE = { format: "otu-schedule", version: 1, terms: { 202609: { courses: [{ code: "MATH 1010U", title: "Calculus I", crns: ["1"], kinds: ["Lecture"] }, { code: "PHY 1010U", title: "Physics I", crns: ["2"], kinds: ["Lecture"] }] } } };
  const PF = {
    "prereqflow.session.v2": { data: { programs: ["Fictional Engineering", "Other program"], filter: "Fictional Engineering", electives: { slots: { "Fictional Engineering": [2] } }, courses: [
      { code: "MATH 1010U", name: "Calculus I", semester: 1, programs: ["Fictional Engineering"] },
      { code: "PHY 1010U", name: "Physics I", semester: 1, programs: ["Fictional Engineering"] },
      { code: "MATH 1020U", name: "Calculus II", semester: 2, programs: ["Fictional Engineering"] },
      { code: "ENGR 3010U", name: "Elsewhere", semester: 3, programs: ["Other program"] }] } },
    "prereqflow.plan.v1": { completed: ["MATH 1010U"], goals: [] },
  };
  // MATH 1020U as the design shows it
  const R = (id, name, weight, marks, o) => ({ id, name, weight, count: marks.length, drop: 0, ranks: null, isFinal: false, mustPass: null, isBonus: false, marks, ...o });
  const CALC = { version: 1, settings: { round: false, target: null, program: "", dismissed: [] }, courses: [{ id: "m", code: "MATH 1020U", title: "Calculus II", term: "202609", credits: 3, counts: true, bonus: 0, assume: null, final: null, rows: [
    R("q", "Quizzes", 10, ["8/10", "6/10", "9/10", "", ""], { drop: 1 }), R("a", "Assignments", 20, ["17/20", "85", "", ""]), R("l", "Labs", 15, ["9.5/10", "10/10", "ex", "", ""]),
    R("t", "Midterm", 20, ["72"]), R("p", "Participation", 5, [""]), R("f", "Final exam", 30, [""], { isFinal: true, mustPass: 50 })] }] };

  const sections = {
    async laptop() {
      const { page, clean } = await open({ width: 1280, height: 800 });
      assert.ok(await page.isVisible("text=Try the fictional sample"), "empty state");
      assert.ok(await page.isVisible("text=Put your schedule in"), "quiet calendar hint");
      assert.ok(await page.getByRole("switch", { name: "Dark" }).isVisible(), "light/dark switch shown");
      assert.equal(await page.evaluate(() => localStorage.getItem("design.settings")), null, "the theme isn't written until the switch is pressed");
      await clean("empty state");

      await page.click("text=Try the fictional sample");
      await page.waitForSelector(".gpa");
      assert.match(await text(page.locator(".gpa strong")), /^\d\.\d\d$/, "cGPA from the sample");
      assert.ok(await page.isVisible(".gpa .est"), "projected cGPA while a course is going");
      assert.ok(await page.isVisible("td:has-text('Not in your cGPA: the Fall 2026 attempt counts')"), "the repeated course's earlier attempt says why it doesn't count");
      assert.ok(await page.isVisible("h2:has-text('Fall 2026')") && await page.isVisible("h2:has-text('Winter 2026')"), "term labels, not codes");
      assert.equal(await page.locator("body").evaluate((b) => /20260[19]/.test(b.innerText)), false, "no raw term codes shown");
      await clean("overview");
      await shot(page, "overview");

      let g = await grades(page);
      assert.equal(g.format, "otu-grades");
      assert.equal(g.courses["DEMO 1010U"].letter, "A-");
      assert.equal(g.courses["DEMO 1010U"].final, true);
      assert.equal(g.courses["DEMO 2010U"].final, false, "a course still going is published as not final");
      assert.equal(g.courses["DEMO 1020U"].term, "202609", "the repeat that counts is published");
      assert.equal(typeof g.cgpa, "number");

      // the course that's going
      await tab(page, "DEMO 2010U").click();
      await ready(page);
      for (const [name, re] of [["the dropped mark", /Best 4 of 5/], ["ranked marks", /The best counts/], ["extra credit", /Extra credit, on top of the 100%/], ["the pass mark", /Must pass at 50%/]]) assert.match(await text(page.locator(".book")), re, name);
      assert.match(await answer(page), /you need \d+\.\d\d percent on the final/, "the answer");
      assert.ok(await page.isVisible("radiogroup, [role=radiogroup]"), "the ruler");
      await clean("course");
      await shot(page, "course");

      // Enter in a mark moves to the next empty one
      const marks = page.locator(".cell[data-k]");
      const empties = await marks.evaluateAll((l) => l.filter((c) => !c.value).map((c) => c.id));
      await marks.first().focus();
      await page.keyboard.press("Enter");
      assert.equal(await focused(page), empties[0], "Enter moves to the next empty mark");
      // arrows move between marks
      await marks.first().focus();
      await page.keyboard.press("End"); await page.keyboard.press("ArrowRight");
      assert.equal(await focused(page), await marks.nth(1).getAttribute("id"), "right arrow at the end of a mark");

      // reload keeps everything, and opens the course used last
      await page.reload();
      await ready(page);
      assert.ok(await tab(page, "DEMO 2010U").isVisible(), "the sample survived a reload");
      await page.evaluate(() => { location.hash = ""; });
      await page.reload();
      await ready(page);
      assert.equal(await page.locator("#tabs [aria-current]").textContent(), "DEMO 2010U", "opens on the course used last");

      // delete + undo
      await page.click("#editCourse");
      await page.click("#cDelete");
      assert.equal(await tab(page, "DEMO 2010U").count(), 0, "deleted");
      await page.click(".slip button");
      assert.ok(await tab(page, "DEMO 2010U").isVisible(), "undo restored it");
      await clean("delete and undo");

      // a new course: typed scores, the final's pass mark
      await page.click("#tabAdd");
      await page.waitForSelector("#cCode");
      assert.equal(await focused(page), "cCode", "focus on the code");
      await page.click("dialog button[type=submit]");
      assert.match(await text(page.locator("#dlgErr")), /Type a course code or a title/);
      await page.fill("#cCode", "test 1000u");
      await page.click("dialog button[type=submit]");
      await ready(page);
      assert.equal((await store(page)).courses.pop().code, "TEST 1000U", "code tidied");
      await page.click("#olsplit");
      await page.click(".menu .it:has-text('Assignments 30, Midterm 30, Final 40')");
      await page.waitForSelector("tr[data-row]");
      await type(cell(page, "Assignments", 0), "17/20");
      assert.match(await text(row(page, "Assignments").locator(".av")), /85\.00/, "average from 17/20");
      assert.match(await text(row(page, "Assignments").locator(".wd")), /^6\.38/, "earned from 17/20");
      await type(cell(page, "Assignments", 1), "banana");
      assert.equal(await cell(page, "Assignments", 1).getAttribute("aria-invalid"), "true", "bad mark flagged");
      assert.match(await text(row(page, "Assignments").locator(".err")), /Use 85, 17\/20 or ex for excused/, "bad mark explained");
      await type(cell(page, "Assignments", 1), "");
      assert.equal(await cell(page, "Assignments", 1).getAttribute("aria-invalid"), null);
      // the final must be passed: a D goes from already sure to the pass mark
      await page.click("#allSum");
      const need = (l) => text(page.locator(".all tr").filter({ has: page.locator(`[id="list${l}"]`) }).locator("td").last());
      assert.match(await need("D"), /You have it/, "a D is sure before a pass mark");
      await row(page, "Final").getByRole("button", { name: /^Final/ }).click();
      assert.equal(await page.isChecked("#rFinal"), true, "the split's final is the final exam");
      await page.check("#rMust");
      assert.equal(await page.inputValue("#rPass"), "50");
      await page.click("dialog button[type=submit]");
      assert.match(await text(row(page, "Final").locator(".nm")), /Must pass at 50%/, "the final shows its pass mark");
      await page.click("#allSum");
      assert.match(await need("D"), /^50\.00%, pass mark/, "a D needs the pass mark");
      // weights under 100
      await row(page, "Midterm").getByRole("button", { name: /^Midterm/ }).click();
      await page.fill("#rWeight", "25");
      await page.click("dialog button[type=submit]");
      assert.ok(await page.isVisible("h2:has-text('Add the other 5% from your course outline')"), "weights warning");
      await page.keyboard.press("Control+z");
      assert.equal(await page.isVisible("h2:has-text('Add the other')"), false, "Ctrl Z puts the weight back");
      // rows: ranked weights, move, delete + undo
      await row(page, "Assignments").getByRole("button", { name: /^Assignments/ }).click();
      await page.check("#rRank");
      assert.equal(await page.locator(".rankgrid input").count(), 4, "one weight for each mark that counts");
      await page.keyboard.press("Escape");
      await row(page, "Midterm").getByRole("button", { name: /^Midterm/ }).click();
      await page.click("#rUp");
      const names = () => page.locator("tr[data-row] .grab").allTextContents();
      assert.deepEqual(await names(), ["Midterm", "Assignments", "Final"], "moved up");
      await row(page, "Final").getByRole("button", { name: /^Final/ }).click();
      await page.click("#rDelete");
      assert.deepEqual(await names(), ["Midterm", "Assignments"], "assessment deleted");
      await page.click(".slip button");
      assert.deepEqual(await names(), ["Midterm", "Assignments", "Final"], "assessment restored");
      // dragging a name moves its row, and doesn't open it
      const from = await row(page, "Final").locator(".grab").boundingBox(), to = await row(page, "Midterm").boundingBox();
      await page.mouse.move(from.x + 8, from.y + 8); await page.mouse.down();
      await page.mouse.move(to.x + 30, to.y + 20, { steps: 6 }); await page.mouse.move(to.x + 30, to.y + 4); await page.mouse.up();
      await page.waitForFunction(() => document.querySelector("tr[data-row] .grab").textContent === "Final");
      assert.equal(await page.locator("dialog[open]").count(), 0);
      g = await grades(page);
      assert.ok(g.courses["TEST 1000U"], "the new course is published by code");
      await clean("new course");

      // a course half set up is still going: the weight not listed is work still to come
      const cgpa = (await grades(page)).cgpa;
      await addCourse(page, "TEST 3000U");
      await page.fill("#ol", "Midterm, 30");
      assert.match(await text(page.locator("#olsum")), /30%, 70% still to find/);
      await page.click("#oladd");
      await type(cell(page, "Midterm", 0), "90");
      assert.match(await numbers(page), /Mark so far90\.00%/, "90 on the only mark reads 90.00%");
      assert.equal(await page.locator(".four .g.sofar").count(), 1, "the letter is so far, not final");
      assert.match(await numbers(page), /27\.00 and 97\.00%/, "the range covers the weight not listed");
      assert.doesNotMatch(await answer(page), /finished/);
      assert.match(await answer(page), /on the work left/, "the answer is about the weight not listed");
      g = await grades(page);
      assert.deepEqual([g.courses["TEST 3000U"].letter, g.courses["TEST 3000U"].percent, g.courses["TEST 3000U"].final], ["A+", 90, false], "published as still going");
      assert.equal(g.cgpa, cgpa, "it isn't in the cGPA");

      // over 100%: no mark, no letter, nothing published
      await page.click("#addRow");
      await page.fill("#rName", "Essay"); await page.fill("#rWeight", "80");
      await page.click("dialog button[type=submit]");
      await type(cell(page, "Essay", 0), "90");
      assert.match(await answer(page), /Your weights add up to 110%\. Take 10% off/, "asks for the weights to be fixed");
      assert.equal(await page.isVisible(".four dd"), false, "no mark, letter or range");
      assert.equal(await page.isVisible("[role=radiogroup]"), false, "no ruler until the weights are fixed");
      g = await grades(page);
      assert.equal(g.courses["TEST 3000U"], undefined, "no grade is published");
      assert.equal(g.cgpa, cgpa);
      await shot(page, "weights-over-100");
      await tab(page, "Overview").click();
      await page.waitForSelector(".gpa");
      assert.ok(await page.isVisible("tr:has-text('TEST 3000U') >> text=Weights add up to 110%"), "Overview says why there's no mark");
      await clean("weights over 100%");
      await tab(page, "TEST 3000U").click();
      await ready(page);

      // fixed in the mark book: finished; and a typed final grade is finished whatever the weights say
      const weight = (n) => row(page, n).locator(".cell.w");
      await type(weight("Essay"), "abc");
      assert.match(await text(row(page, "Essay").locator(".err").last()), /isn’t a weight, so it’s still 80%/);
      await type(weight("Essay"), "70");
      assert.match(await answer(page), /You finished with 90\.00% an A\+/, "finished once the weights make 100%");
      assert.equal((await grades(page)).courses["TEST 3000U"].final, true);
      const essay = async (w) => { await row(page, "Essay").getByRole("button", { name: /^Essay/ }).click(); await page.fill("#rWeight", String(w)); await page.click("dialog button[type=submit]"); };
      await essay(80);
      const typeFinal = async (l) => { await page.click("#editCourse"); await page.check("#cFinal"); await page.selectOption("#cLetter", l); await page.click("dialog button[type=submit]"); };
      await typeFinal("A-");
      g = await grades(page);
      assert.deepEqual([g.courses["TEST 3000U"].letter, g.courses["TEST 3000U"].final], ["A-", true], "the typed grade is published as final");
      assert.match(await answer(page), /You finished with an A− Typed by you/);

      // the needed mark is rounded up, so scoring it is enough
      await page.click("#useMarks");
      await type(weight("Midterm"), "40");
      await type(weight("Essay"), "60");
      await type(cell(page, "Midterm", 0), "81");
      await type(cell(page, "Essay", 0), "");
      await page.click("#allSum");
      assert.match(await need("A-"), /^79\.34%$/, "A- needs 79.34%");
      await type(cell(page, "Essay", 0), "79.34");
      assert.match(await answer(page), /an A−$/, "79.34 earns the A-");
      await type(cell(page, "Essay", 0), "79.33");
      assert.match(await answer(page), /79\.99% a B\+/, "a B+ never reads 80%");

      // a repeat still going: the grade already earned stands, here and in PrereqFlow
      const recode = async (c) => { await page.click("#editCourse"); await page.fill("#cCode", c); await page.click("dialog button[type=submit]"); };
      await recode("DEMO 1010U");
      await type(cell(page, "Essay", 0), "");
      g = await grades(page);
      assert.deepEqual([g.courses["DEMO 1010U"].letter, g.courses["DEMO 1010U"].final], ["A-", true], "the finished attempt is published");
      await tab(page, "Overview").click();
      await page.waitForSelector(".gpa");
      assert.equal(await page.locator("tr:has-text('DEMO 1010U') >> text=Not in your cGPA").count(), 0, "neither attempt is left out yet");
      assert.equal(await page.locator("tr:has-text('DEMO 1010U') >> text=repeat is finished").count(), 1, "the finished one says when that changes");
      await tab(page, "DEMO 1010U").click();
      await ready(page);
      await recode("TEST 3000U");
      await clean("weights and needed marks");

      // a final grade typed in from the start
      await addCourse(page, "TEST 2000U", async () => { await page.check("#cFinal"); await page.selectOption("#cLetter", "B+"); });
      assert.match(await answer(page), /You finished with a B\+/, "a typed letter completes the course");
      assert.equal(await page.locator(".g.sofar").count(), 0, "a final letter isn't marked so far");
      g = await grades(page);
      assert.equal(g.courses["TEST 2000U"].letter, "B+");
      assert.equal(g.courses["TEST 2000U"].final, true);
      await page.click("#editCourse"); await page.check("#cMarks"); await page.click("dialog button[type=submit]");
      await page.click("#editCourse"); await page.check("#cFinal");
      assert.equal(await page.inputValue("#cLetter"), "B+", "the typed grade is kept when switching back and forth");
      await page.keyboard.press("Escape");
      await clean("typed final grade");

      // backups: focus returns, a file round-trips, and it shows what it would change first
      await tab(page, "Overview").click();
      await page.click("#ovOpen");
      assert.ok(await page.isVisible("dialog[open]"), "backup dialog");
      await page.keyboard.press("Escape");
      assert.equal(await focused(page), "ovOpen", "focus returns to the opener");
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#ovSave")]);
      assert.match(dl.suggestedFilename(), /^gpatools-backup-2026-10-15\.json$/);
      const file = path.join(ROOT, "test-results", "backup.json");
      await dl.saveAs(file);
      const backup = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.ok(backup.courses.length >= 6);
      await page.click("#ovOpen");
      await page.setInputFiles("#impJson", file);
      await page.waitForSelector("text=You already have every course in this backup");
      assert.equal(await page.locator("dialog button:has-text('Add what')").count(), 0, "nothing to add");
      // one course more in the file: only that one comes in
      const more = { ...backup, courses: [...backup.courses, { ...backup.courses[0], id: "zz", code: "TEST 9000U" }] };
      await page.setInputFiles("#impJson", { name: "b.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(more)) });
      await page.waitForSelector("dialog li:has-text('TEST 9000U')");
      await page.click("button:has-text('Add what’s missing')");
      assert.equal((await store(page)).courses.length, backup.courses.length + 1, "merging a backup adds nothing twice");
      await page.click("#ovOpen");
      await page.setInputFiles("#impJson", file);
      await page.click("button:has-text('Replace everything')");
      assert.equal((await store(page)).courses.length, backup.courses.length);
      await page.click(".slip button");
      assert.equal((await store(page)).courses.length, backup.courses.length + 1, "replacing can be undone");
      await page.click("#ovOpen");
      for (const bad of ["[1,2", "[1,2]", '{"a":1}']) {
        await page.setInputFiles("#impJson", { name: "x.json", mimeType: "application/json", buffer: Buffer.from(bad) });
        await page.waitForSelector("dialog .bad:has-text('x.json isn’t a GPA Tools backup')");
      }
      await page.keyboard.press("Escape");
      await clean("backups");
      await page.context().close();
    },

    // ── the ruler and the mark book, on the design's own course ──
    async ruler() {
      const { page, clean } = await open({ width: 1440, height: 900 }, { "gpatools.v1": CALC });
      await tab(page, "MATH 1020U").click();
      await ready(page);
      assert.equal(await answer(page), "To keep your A minus you need 78.54 percent on the final.");
      assert.match(await numbers(page), /Mark so far79\.92%Projected80\.41%A−.*Can still end between35\.96 and 91\.96%/);
      assert.match(await text(page.locator(".under")), /Pass the final and you have at least a B−\. Out of reach: A\+\./);
      const at = () => page.evaluate(() => { const r = document.querySelector(".rule").getBoundingClientRect(), n = document.querySelector(".needle").getBoundingClientRect(), h = document.querySelector(".hang").getBoundingClientRect(); return { needle: (n.left + n.width / 2 - r.left) / r.width, in: h.left >= r.left - 1 && h.right <= r.right + 1, touch: Math.min(Math.abs(h.left - n.left), Math.abs(h.right - n.right)) }; });
      let p = await at();
      assert.ok(Math.abs(p.needle - (78.54 - 40) / 60) < 0.004, "the needle is at the needed mark");
      assert.ok(p.in && p.touch < 4, "the answer stands at the needle");
      // choosing a letter
      await page.click('[id="bandB"]');
      assert.equal(await answer(page), "To finish with a B you need 55.21 percent on the final.");
      assert.equal(await page.getAttribute('[id="bandB"]', "aria-checked"), "true");
      p = await at();
      assert.ok(p.in && p.touch < 4, "the answer moves with it");
      await page.keyboard.press("ArrowRight");
      assert.equal(await focused(page), "bandB+", "arrow keys move along the ruler");
      assert.match(await answer(page), /68\.54 percent/);
      await page.keyboard.press("End");
      assert.match(await answer(page), /finish with an A you need 95\.21 percent/);
      await page.click("#allSum");
      await page.click('[id="listA+"]');
      assert.match(await answer(page), /A plus: out of reach\. 100% on the final makes 86\.44%/);
      await clean("out of reach");
      await page.reload(); await ready(page);
      assert.match(await answer(page), /A plus: out of reach/, "the chosen letter is kept");
      assert.equal(await page.locator(".band:not([hidden])[tabindex='0']").count(), 1, "the ruler can still be reached by Tab");
      await page.click("#allSum"); await page.click('[id="listA-"]');
      // the assumption on the other work
      await page.click("#asChange");
      assert.equal(await focused(page), "asIn");
      await page.keyboard.type("100");
      await page.keyboard.press("Enter");
      assert.match(await answer(page), /keep your A minus you need|finish with an A minus you need/);
      assert.doesNotMatch(await answer(page), /78\.54/);
      assert.equal((await store(page)).courses[0].assume, 100);
      await page.keyboard.press("Tab");
      await page.click("button:has-text('Use your mark so far')");
      assert.match(await answer(page), /78\.54/);
      assert.equal(await focused(page), "asChange");

      // saving one mark as a press on another control begins: that press still lands
      await cell(page, "Quizzes", 3).fill("10/10");
      await page.click("#addRow");
      assert.ok(await page.isVisible("dialog[open] #rName"), "the press that ends typing still works");
      await page.keyboard.press("Escape");
      assert.equal((await store(page)).courses[0].rows[0].marks[3], "10/10");

      // over 120 waits for a fix; over 100 counts
      await type(cell(page, "Midterm", 0), "855");
      assert.match(await text(row(page, "Midterm").locator(".err")), /855% is over 120, so it isn’t counted\./);
      assert.match(await text(row(page, "Midterm").locator(".wd")), /No mark yet/);
      await row(page, "Midterm").locator("button:has-text('Use 85.5')").click();
      assert.equal(await cell(page, "Midterm", 0).inputValue(), "85.5");
      assert.match(await text(row(page, "Midterm").locator(".wd")), /17\.10/);
      await type(cell(page, "Midterm", 0), "110");
      assert.match(await text(row(page, "Midterm").locator(".note")), /counted as extra credit/);
      await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z"); await page.keyboard.press("Control+z");
      assert.equal(await cell(page, "Midterm", 0).inputValue(), "72", "undone, step by step");
      // several marks pasted
      await cell(page, "Assignments", 0).focus();
      await page.evaluate(() => { const d = new DataTransfer(); d.setData("text", "18 / 20\t90\tex\n70"); document.activeElement.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); });
      assert.deepEqual((await store(page)).courses[0].rows[1].marks, ["18/20", "90", "ex", "70"]);
      // a mark still being typed when the page goes away
      await cell(page, "Participation", 0).fill("95");
      await page.reload(); await ready(page);
      assert.equal(await cell(page, "Participation", 0).inputValue(), "95", "a half-typed mark survives leaving");

      // the outline as text keeps the marks
      await page.click("#editOutline");
      const o = await page.inputValue("#oText");
      assert.match(o, /^Quizzes, 10, 5, best 4$/m);
      assert.match(o, /^Final exam, 30, final, pass 50$/m);
      await page.fill("#oText", o.replace("Participation, 5", "Participation, 3\nReading, 2"));
      assert.match(await text(page.locator("#oSum")), /100%, that adds up/);
      await page.click("dialog button[type=submit]");
      const rows = (await store(page)).courses[0].rows;
      assert.deepEqual(rows.map((r) => [r.name, r.weight, r.marks[0]]), [["Quizzes", 10, "8/10"], ["Assignments", 20, "18/20"], ["Labs", 15, "9.5/10"], ["Midterm", 20, "72"], ["Participation", 3, "95"], ["Reading", 2, ""], ["Final exam", 30, ""]]);
      // a bonus on the course mark
      await page.click("#addRow"); await page.click("#rFlat"); await page.fill("#bPts", "2"); await page.click("dialog button[type=submit]");
      assert.equal((await store(page)).courses[0].bonus, 2);
      assert.ok(await page.isVisible("#flatBonus"));
      await page.keyboard.press("Control+z");
      // a failed pass mark
      await type(cell(page, "Final exam", 0), "40");
      assert.match(await answer(page), /You can’t pass this course: the final exam needed 50% and you have 40\.00%/);
      await clean("failed pass mark");
      await page.keyboard.press("Control+z");
      // rounding
      await tab(page, "Overview").click();
      await page.check("#optRound");
      assert.equal((await store(page)).settings.round, true);
      // light and dark
      await page.click(".sw");
      assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem("design.settings")).theme), "dark");
      assert.equal(await page.evaluate(() => getComputedStyle(document.body).colorScheme || getComputedStyle(document.documentElement).colorScheme), "dark");
      await clean("dark");
      await page.context().close();
    },

    // ── bad storage ──
    async storage() {
      // not ours to read: kept where it is until the student decides
      for (const bad of ["{not json", "[1,2]"]) {
        const { page, clean } = await open({ width: 1280, height: 800 }, { "gpatools.v1": bad, "otu.grades.v1": { format: "otu-grades", version: 1, cgpa: 3, courses: {} } });
        assert.match(await text(page.locator("h1")), /Your saved marks are here, but this page can’t read them\./);
        assert.equal(await page.locator("text=Try the fictional sample").count(), 0, "never looks like a first visit");
        await clean("unreadable storage");
        await page.click("text=Try again");
        const raw = () => page.evaluate(() => [localStorage.getItem("gpatools.v1"), localStorage.getItem("gpatools.v1.unreadable"), (JSON.parse(localStorage.getItem("otu.grades.v1")) || {}).cgpa]);
        assert.deepEqual(await raw(), [bad, null, 3], "nothing is written over it, here or for the other tools");
        const [dl] = await Promise.all([page.waitForEvent("download"), page.click("text=Save the file as it is")]);
        assert.equal(fs.readFileSync(await dl.path(), "utf8"), bad);
        await page.click("text=Start fresh, and keep the old file");
        assert.ok(await page.isVisible("text=Try the fictional sample"));
        assert.equal((await raw())[1], bad, "a copy is kept");
        await page.context().close();
      }
      // ours, with bad fields: cleaned up, and the page works
      const { page, clean } = await open({ width: 1280, height: 800 }, { "gpatools.v1": JSON.stringify({ courses: [null, 5, { rows: "x", final: 3, term: 9 }, { id: "a", rows: [null, { marks: 7, count: "x" }] }], settings: 4 }) });
      await clean("bad fields");
      await addCourse(page, "TEST 1000U");
      await clean("bad fields, new course");
      // storage that stops saving says so
      await page.evaluate(() => { Storage.prototype.setItem = () => { throw new Error("full"); }; });
      await page.click("#olsplit"); await page.click(".menu .it >> nth=0");
      await page.waitForSelector("text=This browser isn’t saving your marks");
      await page.context().close();
    },

    // ── OTU Calendar ──
    async calendar() {
      const { page, clean } = await open({ width: 1280, height: 800 }, { "otu.schedule.v1": SCHEDULE });
      assert.ok(await page.isVisible("text=Fall 2026 from OTU Calendar: 2 courses you don’t have here"), "calendar line");
      assert.ok(!(await page.isVisible("text=Put your schedule in")), "no hint when a schedule is saved");
      await page.click("button:has-text('Not now')");
      assert.equal(await page.locator(".hand").count(), 0);
      await page.click(".slip button");
      await page.getByRole("button", { name: "Add these courses: MATH 1010U, PHY 1010U" }).click();
      assert.ok(await tab(page, "MATH 1010U").isVisible(), "courses added");
      assert.equal(await page.locator(".hand").count(), 0, "the line is gone");
      assert.ok(await page.isVisible("h2:has-text('Fall 2026')"));
      assert.ok(await page.isVisible("text=Calculus I"), "with their titles");
      await clean("calendar");
      await page.context().close();
    },

    // ── PrereqFlow ──
    async prereqflow() {
      const { page, clean } = await open({ width: 1280, height: 800 }, PF);
      assert.ok(await page.isVisible("text=Completed in PrereqFlow without a grade: MATH 1010U"), "prereqflow line");
      assert.ok(await page.isVisible("text=Put your schedule in"), "quiet calendar hint");
      await tab(page, "Program").click();
      await page.waitForSelector("#pgTarget");
      assert.ok(await page.isVisible("h2:has-text('Year 1 Sem 1')") && await page.isVisible("h2:has-text('Year 1 Sem 2')"), "semester labels");
      assert.equal(await page.locator(".years li", { hasText: "ENGR 3010U" }).count(), 0, "other programs' courses are left out");
      assert.equal(await page.locator(".years li", { hasText: "Elective" }).count(), 1, "open elective slots are listed");
      assert.ok(await page.isVisible("button:has-text('Completed, no grade')"));
      await page.fill("#pgTarget", "3.5"); await page.keyboard.press("Enter");
      assert.match(await text(page.locator(".tgt")), /Average needed on the courses left3\.50/, "needed average");
      await page.fill("#pgTarget", "9"); await page.keyboard.press("Enter");
      assert.ok(await page.isVisible("text=Use a GPA from 0 to 4.30."));
      await page.fill("#pgTarget", "3.5"); await page.keyboard.press("Enter");
      await shot(page, "program");
      await clean("program");
      await page.click("button:has-text('Completed, no grade')");
      await page.selectOption("dialog select", "A");
      await page.click("dialog button[type=submit]");
      assert.equal(await page.locator("text=Completed, no grade").count(), 0, "graded now");
      const c = (await store(page)).courses[0];
      assert.deepEqual([c.code, c.title, c.final.letter], ["MATH 1010U", "Calculus I", "A"], "title from PrereqFlow");
      // the other program
      await page.click("#pgPick"); await page.click(".menu .it:has-text('Other program')");
      assert.ok(await page.isVisible("text=ENGR 3010U"));
      await tab(page, "Overview").click();
      assert.equal(await page.locator("text=Completed in PrereqFlow without a grade").count(), 0, "the line is gone once graded");
      await page.context().close();
    },
    async addGrades() {
      const { page, clean } = await open({ width: 1280, height: 800 }, PF);
      await page.click("button:has-text('Add grades')");
      assert.ok(await page.isVisible("dialog[open] label:has-text('MATH 1010U')"));
      await page.click("dialog button[type=submit]");
      assert.ok(await page.isVisible("text=Choose a letter first."));
      await page.selectOption("dialog select", "B");
      await page.click("dialog button[type=submit]");
      assert.match(await text(page.locator(".gpa strong")), /^3\.00$/);
      await clean("add grades");
      await page.context().close();
    },

    // ── phone ──
    async phone() {
      const { page, clean } = await open({ width: 390, height: 844 }, PF, { hasTouch: true, isMobile: true });
      await page.click("text=Try the fictional sample");
      await page.waitForSelector(".gpa");
      await clean("phone overview");
      await shot(page, "phone");
      await tab(page, "DEMO 2010U").click();
      await ready(page);
      await clean("phone course");
      await shot(page, "phone-course");
      const tight = await page.evaluate(() => [...document.querySelectorAll(".cell")].every((i) => i.getBoundingClientRect().right <= innerWidth));
      assert.ok(tight, "marks stay on screen");
      const small = await page.evaluate(() => [...document.querySelectorAll("main button, main .cell, main select, .tabs a")].filter((e) => e.checkVisibility() && !e.closest(".band, .rule, .err, .mskip") && !e.classList.contains("mskip")).filter((e) => e.getBoundingClientRect().height < 27).map((e) => e.textContent || e.id));
      assert.deepEqual(small, [], "targets are big enough");
      // quick entry
      const opt = await page.locator("#qs option:checked").textContent();
      await page.fill("#qm", "18/20");
      await page.click(".quick button");
      assert.ok((await store(page)).courses.some((c) => c.rows.some((r) => r.marks.includes("18/20"))), `quick entry saved ${opt}`);
      assert.notEqual(await page.locator("#qs option:checked").textContent(), opt, "and moved to the next mark");
      // the bar above the keyboard
      const empty = page.locator(".cell[data-k]:placeholder-shown").first(), id = await empty.getAttribute("id");
      await empty.focus();
      await page.waitForSelector(".keybar");
      await page.keyboard.type("17");
      await page.focus("#kbOf");
      assert.ok(!(await store(page)).courses.some((c) => c.rows.some((r) => r.marks.includes("17"))), "not saved as 17% on the way to out of");
      await page.fill("#kbOf", "20");
      assert.match(await text(page.locator(".keybar output")), /85\.00%/);
      await page.click(".keybar button:has-text('Next')");
      assert.equal(await page.inputValue(`[id="${id}"]`), "17/20", "two fields make one score");
      await page.click(".keybar button:has-text('Excused')");
      assert.ok((await store(page)).courses.some((c) => c.rows.some((r) => r.marks.includes("ex"))));
      await page.evaluate(() => document.activeElement.blur());
      await page.waitForSelector(".keybar", { state: "detached" });
      // the answer stays as one line once the ruler is gone
      await page.evaluate(() => scrollTo(0, 900));
      await page.waitForSelector(".mini:not([hidden])");
      await tab(page, "Program").click();
      await page.waitForSelector("#pgTarget");
      await clean("phone program");
      await page.context().close();
    },
    // ── every page at the smallest width, and where the layout changes ──
    async widths() {
      for (const width of [320, 760, 761, 1024, 1180]) {
        const { page, clean } = await open({ width, height: 700 }, { ...PF, "gpatools.v1": CALC, "otu.schedule.v1": SCHEDULE });
        for (const where of ["overview", "course/m", "program"]) {
          await page.evaluate((h) => { location.hash = "#/" + h; }, where);
          await page.waitForTimeout(60);
          await clean(`${where} at ${width}`);
        }
        if (width === 1024) { await page.evaluate(() => { location.hash = "#/course/m"; }); await ready(page); await shot(page, "course-1024"); }
        await page.context().close();
      }
    },
  };

  const only = process.argv.slice(2);
  const results = await Promise.all(Object.entries(sections).filter(([n]) => !only.length || only.includes(n)).map(async ([name, run]) => {
    try { await run(); return null; } catch (e) { return [name, e]; }
  }));
  const failed = results.filter(Boolean);
  for (const [name, e] of failed) console.error(`✗ ${name}\n`, e);
  await browser.close();
  server.close();
  if (!failed.length) console.log("browser check passed");
  process.exit(failed.length ? 1 : 0);
})();
