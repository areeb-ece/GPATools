/* End-to-end check in a real browser (needs Playwright: `npm i --no-save playwright@1.56.1`).
 * Serves the site at /GPATools/ as GitHub Pages does and asserts: no script errors, no
 * Content Security Policy violations, no request leaves the page's own files, no sideways
 * scrolling at laptop or phone width; the sample loads; marks typed as scores update the
 * average and the weighted mark; "the final must be passed" sets the pass-mark target; a
 * typed-in final grade completes a course; OTU Calendar and PrereqFlow data show up and
 * can be added; otu.grades.v1 is written; everything survives a reload; deletes can be
 * undone; backups round-trip; bad storage doesn't crash the page. Screenshots go to
 * test-results/screenshots/.
 *
 * The shared theme, settings panel and night sky live in the portfolio repo
 * (areeb-ece.github.io, public/design/). Without them the page must fall back to its own
 * copy (assets/design/) and its light/dark switch, which is what runs by default. To
 * check the real thing:
 *   DESIGN_DIR=../areeb-ece.github.io/public/design npm run test:browser */
const fs = require("node:fs");
const path = require("node:path");
const assert = require("node:assert/strict");
const { serve, ROOT, BASE_PATH } = require("./serve.js");
const { chromium } = require("playwright");

const SHOTS = path.join(ROOT, "test-results", "screenshots");
fs.mkdirSync(SHOTS, { recursive: true });

(async () => {
  const { server, origin, design } = await serve();
  const base = origin + BASE_PATH;
  const browser = await chromium.launch(process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {});

  // A page with watchers on errors, CSP violations and requests; `clean` asserts none fired.
  async function open(viewport, seed) {
    const context = await browser.newContext({ viewport, acceptDownloads: true });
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
    page.on("request", (r) => { if (!r.url().startsWith(origin) && !r.url().startsWith("data:") && !r.url().startsWith("blob:")) outside.push(r.url()); });
    await page.addInitScript(() => {
      window.__csp = [];
      document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.violatedDirective + " " + e.blockedURI));
    });
    page.setDefaultTimeout(15000);
    await page.goto(base);
    await page.waitForSelector(".page-title");
    if (design) await page.evaluate(() => window.SiteDesign && window.SiteDesign.set({ motion: false }));
    const clean = async (what) => {
      assert.deepEqual(errors, [], `${what}: script errors`);
      assert.deepEqual(await page.evaluate(() => window.__csp), [], `${what}: CSP violations`);
      assert.deepEqual(outside, [], `${what}: requests leaving the site`);
      const wide = await page.evaluate(() => [document.documentElement.scrollWidth, innerWidth]);
      assert.ok(wide[0] <= wide[1] + 1, `${what} scrolls sideways: ${wide}`);
    };
    return { page, context, clean };
  }
  const shot = (page, name) => page.screenshot({ path: path.join(SHOTS, name + ".png"), fullPage: false });
  const store = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("gpatools.v1")));
  const grades = (page) => page.evaluate(() => JSON.parse(localStorage.getItem("otu.grades.v1")));
  const text = (loc) => loc.first().textContent().then((t) => t.replace(/\s+/g, " ").trim());
  const navLink = (page, label) => page.locator("#nav a", { hasText: label }).first();
  const row = (page, name) => page.locator("tr.arow").filter({ has: page.locator(`input[value="${name}"]`) });

  const SCHEDULE = { format: "otu-schedule", version: 1, terms: { 202609: { courses: [{ code: "MATH 1010U", title: "Calculus I", crns: ["1"], kinds: ["Lecture"] }, { code: "PHY 1010U", title: "Physics I", crns: ["2"], kinds: ["Lecture"] }] } } };
  const PF = {
    "prereqflow.session.v2": { data: { programs: ["Fictional Engineering"], filter: "Fictional Engineering", courses: [
      { code: "MATH 1010U", name: "Calculus I", semester: 1, programs: ["Fictional Engineering"] },
      { code: "PHY 1010U", name: "Physics I", semester: 1, programs: ["Fictional Engineering"] },
      { code: "MATH 1020U", name: "Calculus II", semester: 2, programs: ["Fictional Engineering"] },
      { code: "ENGR 3010U", name: "Elsewhere", semester: 3, programs: ["Other program"] }] } },
    "prereqflow.plan.v1": { completed: ["MATH 1010U"], goals: [] },
  };

  let failed = false;
  try {
    // ── laptop ──
    {
      const { page, clean } = await open({ width: 1280, height: 800 });
      assert.ok(await page.isVisible("text=Try the fictional sample"), "empty state");
      if (design) {
        assert.ok(await page.isVisible("#designSettings, .sd-gear"), "shared settings button");
        assert.ok(await page.isHidden("#btnTheme"), "fallback switch hidden");
      } else assert.ok(await page.isVisible("#btnTheme"), "fallback switch shown");
      await clean("empty state");

      await page.click("text=Try the fictional sample");
      await page.waitForSelector(".hero .big");
      assert.notEqual(await text(page.locator(".hero .big")), "—", "cGPA from the sample");
      assert.ok(await page.isVisible(".hero .big.proj"), "projected cGPA while a course is in progress");
      assert.ok(await page.isVisible(".sd-tag:has-text('Excluded')"), "the repeated course's earlier attempt is excluded");
      assert.ok(await page.isVisible("h3:has-text('Fall 2026')") && await page.isVisible("h3:has-text('Winter 2026')"), "term labels, not codes");
      assert.equal(await page.locator("body").evaluate((b) => /20260[19]/.test(b.innerText)), false, "no raw term codes shown");
      await clean("overview");
      await shot(page, "overview");

      let g = await grades(page);
      assert.equal(g.format, "otu-grades");
      assert.equal(g.courses["DEMO 1010U"].letter, "A-");
      assert.equal(g.courses["DEMO 1010U"].final, true);
      assert.equal(g.courses["DEMO 2010U"].final, false, "in progress is published as not final");
      assert.equal(g.courses["DEMO 1020U"].term, "202609", "the repeat that counts is published");
      assert.equal(typeof g.cgpa, "number");

      // the in-progress course
      await navLink(page, "DEMO 2010U").click();
      await page.waitForSelector("table.assess");
      assert.ok(await page.isVisible(".sd-tag:has-text('Best 4 of 5')"), "drop tag");
      assert.ok(await page.isVisible(".sd-tag:has-text('Ranked')"), "ranked tag");
      assert.ok(await page.isVisible(".sd-tag:has-text('Bonus')"), "bonus tag");
      assert.ok(await page.isVisible(".sd-tag:has-text('Pass ≥ 50')"), "pass tag");
      assert.ok(await page.isVisible("h3:has-text('Needed on the final')"), "final targets");
      assert.ok(await page.isVisible("text=Out of reach") || await page.isVisible("text=Secured") || (await page.locator(".needed").count()) > 0, "target rows");
      await clean("course");
      await shot(page, "course");

      // Enter in a mark moves to the next mark
      const firstMark = page.locator("input.mark").first();
      await firstMark.focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.evaluate(() => document.activeElement.dataset.k), "1", "Enter moves to the next mark");

      // reload keeps everything
      await page.reload();
      await page.waitForSelector("table.assess");
      assert.ok(await navLink(page, "DEMO 2010U").isVisible(), "the sample survived a reload");

      // delete + undo
      await page.click("text=Delete course");
      assert.equal(await navLink(page, "DEMO 2010U").count(), 0, "deleted");
      await page.click("#toast button:has-text('Undo')");
      assert.ok(await navLink(page, "DEMO 2010U").isVisible(), "undo restored it");
      await clean("delete and undo");

      // a new course: typed scores, the final's pass mark
      await page.click("#btnAdd");
      await page.waitForSelector("#cCode");
      assert.equal(await page.evaluate(() => document.activeElement.id), "cCode", "focus on the code");
      await page.fill("#cCode", "test 1000u");
      await page.press("#cCode", "Tab");
      assert.equal(await page.inputValue("#cCode"), "TEST 1000U", "code normalised on blur");
      await page.click("button:has-text('Assignments 30 · Midterm 30 · Final 40')");
      const asg = row(page, "Assignments");
      await asg.locator("input.mark").first().fill("17/20");
      assert.match(await text(asg.locator('td[data-label="Average"]')), /85%/, "average from 17/20");
      assert.match(await text(asg.locator('td[data-label="Weighted"]')), /^6\.38 \/ 30$/, "weighted from 17/20");
      await asg.locator("input.mark").nth(1).fill("banana");
      assert.equal(await asg.locator("input.mark").nth(1).getAttribute("aria-invalid"), "true", "bad mark flagged");
      assert.ok(await asg.locator(".sd-error").isVisible(), "bad mark explained");
      await asg.locator("input.mark").nth(1).fill("");
      const dRow = page.locator("table.targets-table tr", { hasText: /^D/ });
      assert.match(await text(dRow.locator("td.needed")), /Secured/, "D is secured before a pass mark");
      // the final exam row is the one tagged Final
      assert.ok(await row(page, "Final").locator(".sd-tag:has-text('Final')").isVisible());
      await page.check("#tgMust");
      assert.match(await text(dRow.locator("td.needed")), /^50%/, "D needs the pass mark");
      assert.ok(await page.isVisible(".sd-tag:has-text('Pass ≥ 50')"), "final tagged with its pass mark");
      // weights warning
      await row(page, "Midterm").locator('td[data-label="Weight %"] input').fill("25");
      assert.ok(await page.isVisible("text=Weights add to 95%, not 100%"), "weights warning");
      await row(page, "Midterm").locator('td[data-label="Weight %"] input').fill("30");
      // rows: options, move, delete + undo
      await row(page, "Midterm").locator("button[aria-expanded]").click();
      assert.ok(await page.locator("tr.opts:not([hidden]) >> text=Weight by rank").isVisible(), "row options");
      await row(page, "Midterm").locator("button:has-text('↑')").click();
      assert.equal(await page.locator("tr.arow input[placeholder='Assessment']").nth(0).inputValue(), "Midterm", "moved up");
      await page.locator("tr.arow").nth(2).locator("button:has-text('×')").click();
      assert.equal(await page.locator("tr.arow").count(), 2, "row deleted");
      await page.click("#toast button:has-text('Undo')");
      assert.equal(await page.locator("tr.arow").count(), 3, "row restored");
      g = await grades(page);
      assert.ok(g.courses["TEST 1000U"], "the new course is published by code");
      await clean("new course");

      // a course half set up is in progress: the weight not listed is work still to come
      const cgpa = (await grades(page)).cgpa;
      await page.click("#btnAdd");
      await page.waitForSelector("#cCode");
      await page.fill("#cCode", "TEST 3000U");
      const add = async (name, weight, mark) => {
        await page.locator("button:visible", { hasText: "Add assessment" }).click();
        const r = page.locator("tr.arow").last();
        await r.locator("input[placeholder='Assessment']").fill(name);
        await r.locator('td[data-label="Weight %"] input').fill(weight);
        await r.locator("input.mark").fill(mark);
        return r;
      };
      await add("Midterm", "30", "90");
      const res = () => text(page.locator(".res"));
      assert.match(await res(), /Current90%/, "90 on the only mark reads 90%");
      assert.match(await res(), /Letter so farA\+/, "the letter is so far, not final");
      assert.match(await res(), /27–97%/, "the range covers the weight not listed");
      assert.doesNotMatch(await res(), /Final mark/);
      assert.ok(await page.isVisible("h3:has-text('Needed on the work left')"), "targets for the weight not listed");
      g = await grades(page);
      assert.deepEqual([g.courses["TEST 3000U"].letter, g.courses["TEST 3000U"].percent, g.courses["TEST 3000U"].final], ["A+", 90, false], "published as in progress");
      assert.equal(g.cgpa, cgpa, "it isn't in the cGPA");

      // over 100%: no mark, no letter, nothing published
      const extra = await add("Essay", "80", "90");
      assert.match(await res(), /add up to 100%/, "asks for the weights to be fixed");
      assert.doesNotMatch(await res(), /Final mark|Letter|Range/);
      assert.equal(await page.locator("h3:has-text('Needed on')").isVisible(), false, "no targets until the weights are fixed");
      g = await grades(page);
      assert.equal(g.courses["TEST 3000U"], undefined, "no grade is published");
      assert.equal(g.cgpa, cgpa);
      await page.click("#nav a:has-text('Overview')");
      await page.waitForSelector(".hero");
      assert.ok(await page.isVisible("tr:has-text('TEST 3000U') >> text=Weights over 100%"), "Overview says why there's no mark");
      await clean("weights over 100%");
      await shot(page, "weights-over-100");
      await navLink(page, "TEST 3000U").click();
      await page.waitForSelector("table.assess");

      // fixed: finished; and a typed final grade is finished whatever the weights say
      await extra.locator('td[data-label="Weight %"] input').fill("70");
      assert.match(await res(), /Final mark90%/, "finished once the weights make 100%");
      assert.equal((await grades(page)).courses["TEST 3000U"].final, true);
      await extra.locator('td[data-label="Weight %"] input').fill("80");
      await page.click('[data-mode="final"]');
      await page.selectOption("#cLetter", "A-");
      g = await grades(page);
      assert.deepEqual([g.courses["TEST 3000U"].letter, g.courses["TEST 3000U"].final], ["A-", true], "the typed grade is published as final");

      // the needed mark is rounded up, so scoring it is enough
      await page.click('[data-mode="marks"]');
      const mid = page.locator("tr.arow").first();
      await mid.locator('td[data-label="Weight %"] input').fill("40");
      await mid.locator("input.mark").fill("81");
      await extra.locator('td[data-label="Weight %"] input').fill("60");
      await extra.locator("input.mark").fill("");
      assert.match(await text(page.locator('.targets-table [data-letter="A-"]')), /^79\.34%$/, "A- needs 79.34%");
      await extra.locator("input.mark").fill("79.34");
      assert.match(await res(), /LetterA-/, "79.34 earns the A-");
      await extra.locator("input.mark").fill("79.33");
      assert.match(await res(), /Final mark79\.99%LetterB\+/, "a B+ never reads 80%");

      // a repeat in progress: the grade already earned stands, here and in PrereqFlow
      await page.fill("#cCode", "DEMO 1010U");
      await page.press("#cCode", "Tab");
      await extra.locator("input.mark").fill("");
      g = await grades(page);
      assert.deepEqual([g.courses["DEMO 1010U"].letter, g.courses["DEMO 1010U"].final], ["A-", true], "the finished attempt is published");
      await page.click("#nav a:has-text('Overview')");
      await page.waitForSelector(".hero");
      assert.equal(await page.locator("tr:has-text('DEMO 1010U') >> text=Excluded").count(), 0, "neither attempt is excluded yet");
      await page.locator("#nav a", { hasText: "DEMO 1010U" }).first().click();
      await page.waitForSelector("table.assess");
      await page.fill("#cCode", "TEST 3000U");
      await page.press("#cCode", "Tab");
      await clean("weights and needed marks");

      // final grade mode
      await page.click("#btnAdd");
      await page.waitForSelector("#cCode");
      await page.fill("#cCode", "TEST 2000U");
      await page.click('[data-mode="final"]');
      await page.selectOption("#cLetter", "B+");
      assert.match(await text(page.locator(".res")), /LetterB\+/, "typed letter completes the course");
      assert.equal(await page.locator("#nav a", { hasText: "TEST 2000U" }).locator(".proj").count(), 0, "a final letter isn't marked so far");
      g = await grades(page);
      assert.equal(g.courses["TEST 2000U"].letter, "B+");
      assert.equal(g.courses["TEST 2000U"].final, true);
      await page.click('[data-mode="marks"]');
      await page.click('[data-mode="final"]');
      assert.equal(await page.inputValue("#cLetter"), "B+", "the typed grade is kept when switching back and forth");
      await clean("final grade mode");

      // import dialog: focus returns, backup round-trips
      await page.click("#btnImport");
      assert.ok(await page.isVisible("dialog.import"), "import dialog");
      await page.keyboard.press("Escape");
      assert.equal(await page.evaluate(() => document.activeElement.id), "btnImport", "focus returns to the opener");
      const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#btnSave")]);
      const file = path.join(ROOT, "test-results", "backup.json");
      await dl.saveAs(file);
      const backup = JSON.parse(fs.readFileSync(file, "utf8"));
      assert.ok(backup.courses.length >= 6);
      await page.click("#btnImport");
      await page.click("#it-json");
      await page.setInputFiles("#impJson", file);
      await page.click("button:has-text('Merge')");
      assert.equal((await store(page)).courses.length, backup.courses.length, "merging a backup adds nothing twice");
      await page.click("#btnImport");
      await page.click("#it-json");
      await page.setInputFiles("#impJson", { name: "x.json", mimeType: "application/json", buffer: Buffer.from("[1,2") });
      await page.waitForSelector("dialog .sd-error:not(:empty)");
      await page.keyboard.press("Escape");
      await clean("import");
      await page.context().close();
    }

    // ── corrupt storage doesn't crash ──
    for (const bad of ["{not json", JSON.stringify({ courses: [null, 5, { rows: "x", final: 3, term: 9 }, { id: "a", rows: [null, { marks: 7, count: "x" }] }], settings: 4 })]) {
      const { page, clean } = await open({ width: 1280, height: 800 }, { "gpatools.v1": bad });
      await page.waitForSelector(".page-title");
      await clean("corrupt storage");
      assert.ok(await page.isVisible("#btnAdd"));
      await page.click("#btnAdd");
      await page.waitForSelector("#cCode");
      await clean("corrupt storage, new course");
      await page.context().close();
    }

    // ── OTU Calendar ──
    {
      const { page, clean } = await open({ width: 1280, height: 800 }, { "otu.schedule.v1": SCHEDULE });
      assert.ok(await page.isVisible("text=Fall 2026 from OTU Calendar"), "calendar callout");
      assert.ok(await page.isVisible("text=MATH 1010U, PHY 1010U"));
      assert.ok(!(await page.isVisible("text=Saved your schedule in")), "no hint when a schedule is saved");
      await page.click("button:has-text('Add these courses')");
      assert.ok(await navLink(page, "MATH 1010U").isVisible(), "courses added");
      assert.equal(await page.locator(".callout").count(), 0, "callout gone");
      assert.ok(await page.isVisible("h3:has-text('Fall 2026')"));
      // the import dialog lists them as added
      await page.click("#btnImport");
      assert.ok(await page.locator("dialog input[type=checkbox]:disabled").count() >= 2, "added courses are disabled in the dialog");
      await page.keyboard.press("Escape");
      await clean("calendar");
      await page.context().close();
    }

    // ── PrereqFlow ──
    {
      const { page, clean } = await open({ width: 1280, height: 800 }, PF);
      assert.ok(await page.isVisible("text=Completed in PrereqFlow without a grade"), "prereqflow callout");
      assert.ok(await navLink(page, "Program").isVisible(), "Program in the sidebar");
      assert.ok(await page.isVisible("text=Saved your schedule in"), "quiet calendar hint");
      await navLink(page, "Program").click();
      await page.waitForSelector("#pgTarget");
      assert.ok(await page.isVisible("h3:has-text('Year 1 Sem 1')") && await page.isVisible("h3:has-text('Year 1 Sem 2')"), "semester labels");
      assert.equal(await page.locator("h3:has-text('Elsewhere')").count(), 0);
      assert.equal(await page.locator("td", { hasText: "ENGR 3010U" }).count(), 0, "other programs' courses are left out");
      assert.ok(await page.isVisible("text=Completed in PrereqFlow — no grade"));
      await page.fill("#pgTarget", "3.5");
      assert.ok(await page.isVisible("text=Needed on the courses left"), "needed average");
      await shot(page, "program");
      await clean("program");
      await page.click("button:has-text('Add grade')");
      await page.waitForSelector('[data-mode="final"][aria-checked="true"]');
      assert.equal(await page.inputValue("#cCode"), "MATH 1010U");
      assert.equal(await page.inputValue("#cTitle"), "Calculus I", "title from PrereqFlow");
      await page.selectOption("#cLetter", "A");
      await navLink(page, "Program").click();
      await page.waitForSelector("#pgTarget");
      assert.equal(await page.locator("text=Completed in PrereqFlow — no grade").count(), 0, "graded now");
      await navLink(page, "Overview").click();
      assert.equal(await page.locator("text=Completed in PrereqFlow without a grade").count(), 0, "callout gone once graded");
      await page.context().close();
    }
    {
      const { page, clean } = await open({ width: 1280, height: 800 }, PF);
      await page.click("button:has-text('Add grades')");
      await page.waitForSelector('[data-mode="final"][aria-checked="true"]');
      assert.match(page.url(), /#\/course\//, "opens the first added course");
      await clean("add grades");
      await page.context().close();
    }

    // ── phone ──
    {
      const { page, clean } = await open({ width: 390, height: 844 }, PF);
      await page.click("text=Try the fictional sample");
      await page.waitForSelector(".hero .big");
      await clean("phone overview");
      await shot(page, "phone");
      assert.ok(await page.isHidden("#nav"), "the list folds away on a phone");
      await page.click("#sideToggle");
      assert.equal(await page.getAttribute("#sideToggle", "aria-expanded"), "true");
      await navLink(page, "DEMO 2010U").click();
      await page.waitForSelector("table.assess");
      assert.ok(await page.isHidden("#nav"), "the list folds again after choosing");
      await clean("phone course");
      await shot(page, "phone-course");
      const tight = await page.evaluate(() => [...document.querySelectorAll("input.mark")].every((i) => i.getBoundingClientRect().right <= innerWidth));
      assert.ok(tight, "marks stay on screen");
      await navLink(page, "Program").count();
      await page.click("#sideToggle");
      await navLink(page, "Program").click();
      await page.waitForSelector("#pgTarget");
      await clean("phone program");
      await page.context().close();
    }
    // ── a small laptop, where the grid folds into cards ──
    {
      const { page, clean } = await open({ width: 1024, height: 700 });
      await page.click("text=Try the fictional sample");
      await navLink(page, "DEMO 2010U").click();
      await page.waitForSelector("table.assess");
      await clean("1024 course");
      await shot(page, "course-1024");
      await page.context().close();
    }
    console.log(`browser check passed (${design ? "shared design" : "offline fallback design"})`);
  } catch (e) {
    failed = true;
    console.error(e);
  } finally {
    await browser.close();
    server.close();
  }
  process.exit(failed ? 1 : 0);
})();
