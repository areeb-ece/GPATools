/* GPA/TOOLS pages: the sidebar, Overview, Course and Program. Everything shown about a
 * grade comes from GT (js/grades.js) through Store.derived(); nothing here does grade
 * maths. DOM is built with createElement and textContent only, so typed text can't turn
 * into markup. Actions that change the app (routing, dialogs, undo) go through App.
 */
const Views = (function () {
  "use strict";

  // ── helpers ───────────────────────────────────────────────────────────────
  function h(tag, props = {}, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k === "vars") for (const [n, x] of Object.entries(v)) el.style.setProperty(n, x);
      else if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    return el;
  }
  const f2 = (x) => String(+(+x).toFixed(2));
  const pct = (x) => (x === null || x === undefined || !isFinite(x) ? "—" : f2(x) + "%");
  // a course mark: never rounded up into a letter it hasn't reached
  const markTxt = (x) => pct(GT.showMark(x, Store.data.settings.round));
  const gpaTxt = (x) => (x === null || x === undefined ? "—" : (+x).toFixed(2));
  const pts = (x) => (x === null || x === undefined ? "—" : (+x).toFixed(1));
  const sr = (t) => h("span", { class: "sr" }, t);
  const termName = (t) => (t ? OTUSuite.termLabel(t) : "Earlier courses");
  const courseName = (c) => c.code || c.title || "Untitled course";
  const termsDesc = (codes) => [...new Set(codes)].sort((a, b) => (a === "" ? 1 : b === "" ? -1 : b.localeCompare(a)));
  const numOrNull = (v) => (v === "" || v === null || v === undefined || !isFinite(+v) ? null : +v);
  let idn = 0;
  const nid = (p) => `${p}-${++idn}`;

  function field(label, control, hint) {
    return h("label", { class: "sd-field" }, h("span", { class: "sd-label", text: label }), control, hint ? h("span", { class: "sd-hint", text: hint }) : null);
  }
  function check(label, input, hint) {
    return h("div", { class: "checkrow" }, h("label", { class: "sd-check" }, input, h("span", { text: label })), hint || null);
  }
  const checkbox = (checked, onchange, extra = {}) => h("input", { type: "checkbox", checked: checked ? true : null, onchange, ...extra });
  const numInput = (value, oninput, extra = {}) => h("input", { class: "sd-input sd-mono sd-small", type: "number", inputmode: "decimal", value: value === null || value === undefined ? "" : String(value), oninput, ...extra });
  const button = (label, onclick, cls = "", extra = {}) => h("button", { type: "button", class: "sd-btn " + cls, onclick, ...extra }, label);

  // The letter as a tag. A grade still in progress is dashed and says "so far", so the
  // difference never rests on colour alone.
  function letterTag(r) {
    if (!r || !r.letter) return h("span", { class: "none", text: "—" });
    if (r.complete) return h("span", { class: "sd-tag letter" }, r.letter);
    return h("span", { class: "sd-tag sd-plain letter proj", title: "So far" }, r.letter, sr(" so far"));
  }

  // ── sidebar ───────────────────────────────────────────────────────────────
  function renderSide(nav, route) {
    const courses = Store.data.courses, d = Store.derived();
    const link = (label, href, current, extra) => h("li", {}, h("a", { href, "aria-current": current ? "page" : null }, ...[].concat(label), extra || null));
    const top = [link("Overview", "#/overview", route.name === "overview")];
    if (OTUSuite.readPrereqFlow()) top.push(link("Program", "#/program", route.name === "program"));
    const parts = [h("ul", { class: "sd-nav" }, ...top)];
    for (const t of termsDesc(courses.map((c) => c.term))) {
      const list = courses.filter((c) => c.term === t);
      parts.push(h("h2", { class: "termhead", id: nid("th") , text: termName(t) }));
      parts.push(h("ul", { class: "sd-nav", "aria-labelledby": parts[parts.length - 1].id },
        ...list.map((c) => link([h("span", { class: c.code ? "code" : "", text: courseName(c) })], "#/course/" + c.id, route.name === "course" && route.id === c.id, letterTag(d.res[c.id])))));
    }
    nav.replaceChildren(...parts);
  }

  // ── overview ──────────────────────────────────────────────────────────────
  function calendarCallouts() {
    const out = [];
    const sched = OTUSuite.readSchedule();
    for (const t of termsDesc(Object.keys(sched.terms))) {
      if (Store.data.settings.dismissed.includes("cal:" + t)) continue;
      const missing = sched.terms[t].courses.filter((c) => !Store.hasCourseTerm(t, c.code));
      if (!missing.length) continue;
      out.push(h("div", { class: "sd-callout callout", role: "group", "aria-label": `${OTUSuite.termLabel(t)} from OTU Calendar` },
        h("strong", { class: "sd-callout-title", text: `${OTUSuite.termLabel(t)} from OTU Calendar` }),
        h("p", { class: "codes" }, missing.map((c) => c.code).join(", ")),
        h("div", { class: "acts" },
          button("Add these courses", () => App.addFromCalendar(t, missing), "sd-primary sd-small"),
          button("Not now", () => App.dismiss("cal:" + t), "sd-ghost sd-small"))));
    }
    return out;
  }
  function prereqCallout() {
    const pf = OTUSuite.readPrereqFlow();
    if (!pf) return null;
    const missing = pf.completed.filter((code) => !Store.byCode(code).length);
    const key = "pf:" + missing.join(",");
    if (!missing.length || Store.data.settings.dismissed.includes(key)) return null;
    return h("div", { class: "sd-callout callout", role: "group", "aria-label": "Completed in PrereqFlow without a grade" },
      h("strong", { class: "sd-callout-title", text: "Completed in PrereqFlow without a grade" }),
      h("p", { class: "codes" }, missing.join(", ")),
      h("div", { class: "acts" },
        button("Add grades", () => App.addFromPrereqFlow(missing, pf), "sd-primary sd-small"),
        button("Not now", () => App.dismiss(key), "sd-ghost sd-small")));
  }

  function termTable(t, list, d) {
    const inProg = list.some((c) => c.counts !== false && d.res[c.id].letter && !d.res[c.id].complete);
    const tg = (inProg ? d.proj : d.official).byTerm[t];
    const rows = list.map((c) => {
      const r = d.res[c.id];
      const excl = d.standing.excluded[c.id];
      const better = excl ? Store.data.courses.find((x) => x.id === excl) : null;
      return h("tr", { class: excl || c.counts === false ? "muted" : "" },
        h("td", { class: "cname" },
          h("a", { href: "#/course/" + c.id }, h("span", { class: c.code ? "code" : "", text: courseName(c) })),
          c.code && c.title ? h("span", { class: "ctitle", text: c.title }) : null,
          !r.complete && r.letter ? h("span", { class: "sd-tag sd-plain", text: "In progress" }) : null,
          r.overweight && !r.complete ? h("span", { class: "sd-tag sd-warn", text: "Weights over 100%" }) : null,
          excl ? h("span", { class: "sd-tag sd-warn", title: `The better attempt counts${better ? ": " + courseName(better) + ", " + termName(better.term) : ""}`, text: "Excluded" }) : null,
          c.counts === false ? h("span", { class: "sd-tag sd-plain", text: "Not counted" }) : null),
        h("td", { class: "sd-num", text: f2(c.credits) }),
        h("td", { class: "sd-num", text: markTxt(r.percent) }),
        h("td", { class: "lt" }, letterTag(r)),
        h("td", { class: "sd-num", text: pts(r.points) }));
    });
    return h("section", { class: "sd-card term", "aria-labelledby": "t-" + (t || "earlier") },
      h("h3", { id: "t-" + (t || "earlier"), text: termName(t) }),
      h("div", { class: "tablewrap" },
        h("table", { class: "sd-table terms" },
          h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Course" }), h("th", { scope: "col", class: "sd-num", text: "Credits" }), h("th", { scope: "col", class: "sd-num", text: "Mark" }), h("th", { scope: "col", text: "Letter" }), h("th", { scope: "col", class: "sd-num", text: "Points" }))),
          h("tbody", {}, rows),
          tg && tg.gpa !== null ? h("tfoot", {}, h("tr", {}, h("th", { scope: "row", colspan: "4", text: inProg ? "Term GPA so far" : "Term GPA" }), h("td", { class: "sd-num", text: gpaTxt(tg.gpa) }))) : null)));
  }

  function overview() {
    const courses = Store.data.courses, d = Store.derived();
    const page = h("div", { class: "page" }, h("h2", { class: "page-title", tabindex: "-1", text: "Overview" }));
    const callouts = [...calendarCallouts(), prereqCallout()].filter(Boolean);
    if (callouts.length) page.append(h("div", { class: "callouts" }, callouts));

    if (!courses.length) {
      const hasSchedule = Object.keys(OTUSuite.readSchedule().terms).length > 0;
      page.append(h("section", { class: "sd-card empty" },
        h("h3", { text: "Add a course to start" }),
        h("p", { text: "Type your marks as you get them (85, 17/20 or ex), set each assessment's weight, and see your mark, what you need on the final, and your cGPA." }),
        h("div", { class: "acts" },
          button("Add course", () => App.addCourse(), "sd-primary"),
          button("Import", () => App.openImport(), ""),
          button("Try the fictional sample", () => App.loadSample(), "")),
        hasSchedule ? null : h("p", { class: "sd-hint" }, "Saved your schedule in ", h("a", { href: OTUSuite.PATHS.calendar }, "OTU Calendar"), "? Importing it there fills this in.")));
      return page;
    }

    const anyProg = courses.some((c) => c.counts !== false && d.proj.counted.has(c.id) && !d.res[c.id].complete);
    page.append(h("section", { class: "sd-card sd-pin1 hero", "aria-label": "cGPA" },
      h("div", { class: "fig" }, h("span", { class: "lbl", text: "cGPA" }), h("b", { class: "big", text: gpaTxt(d.official.gpa) })),
      anyProg ? h("div", { class: "fig" }, h("span", { class: "lbl", text: "Projected" }), h("b", { class: "big proj", text: gpaTxt(d.proj.gpa) })) : null,
      d.official.gpa === null ? h("p", { class: "sd-hint", text: "Your cGPA shows once a course is finished." }) : null));

    for (const t of termsDesc(courses.map((c) => c.term))) page.append(termTable(t, courses.filter((c) => c.term === t), d));

    const round = checkbox(Store.data.settings.round, () => { Store.data.settings.round = round.checked; App.afterEdit(); App.render(); }, { id: "optRound" });
    page.append(h("section", { class: "sd-card options" },
      h("h3", { text: "Rounding" }),
      check("Round to a whole percent before the letter (89.5 → A+)", round,
        h("p", { class: "sd-hint", text: "Ontario Tech's policy doesn't say whether marks are rounded, so it depends on the instructor. This applies to every course." }))));
    return page;
  }

  // ── course ────────────────────────────────────────────────────────────────
  const SEASONS = ["Winter", "Spring/Summer", "Fall"];
  const seasonOfCode = (code) => SEASONS.find((s) => OTUSuite.termCode(s, "2000") === "2000" + String(code).slice(4)) || "";

  function termPicker(course) {
    const m = /^(\d{4})\d{2}$/.exec(course.term);
    const season = h("select", { class: "sd-select sd-small", id: "cTermSeason" },
      h("option", { value: "", text: "No term" }), ...SEASONS.map((s) => h("option", { value: s, text: s, selected: m && seasonOfCode(course.term) === s ? true : null })));
    const year = h("input", { class: "sd-input sd-mono sd-small", id: "cTermYear", type: "number", min: "2000", max: "2100", step: "1", inputmode: "numeric", "aria-label": "Year", value: m ? m[1] : "", disabled: m ? null : true });
    const apply = () => {
      if (!season.value) { course.term = ""; year.disabled = true; year.value = ""; }
      else {
        year.disabled = false;
        if (!year.value) year.value = String(new Date().getFullYear());
        const code = OTUSuite.termCode(season.value, year.value);
        if (code) course.term = code;
      }
      App.afterEdit();
    };
    season.addEventListener("change", apply);
    year.addEventListener("input", apply);
    return h("div", { class: "sd-field term-field" }, h("label", { class: "sd-label", for: "cTermSeason", text: "Term" }),
      h("div", { class: "termrow" }, h("span", { class: "sd-select" }, season), year));
  }

  const STARTERS = [
    { label: "Assignments 30 · Midterm 30 · Final 40", rows: [{ name: "Assignments", weight: 30, count: 4 }, { name: "Midterm", weight: 30 }, { name: "Final", weight: 40, isFinal: true }] },
    { label: "Labs 20 · Quizzes 10 · Midterm 30 · Final 40", rows: [{ name: "Labs", weight: 20, count: 5 }, { name: "Quizzes", weight: 10, count: 5 }, { name: "Midterm", weight: 30 }, { name: "Final", weight: 40, isFinal: true }] },
  ];
  const ORD = ["Best", "2nd best", "3rd best"];
  const ordLabel = (i) => ORD[i] || `${i + 1}th best`;

  function course(course) {
    const round = () => Store.data.settings.round;
    const finalMode = !!course.final;
    const opened = new Set();
    let rowRefs = [];

    // ─ head
    const title = h("h2", { class: "page-title", tabindex: "-1" });
    const code = h("input", { class: "sd-input sd-mono", id: "cCode", type: "text", value: course.code, autocomplete: "off", spellcheck: "false", placeholder: "MATH 1010U",
      oninput: () => { course.code = code.value; App.afterEdit(); },
      onchange: () => { course.code = GT.normCode(code.value); code.value = course.code; App.afterEdit(); } });
    const ttl = h("input", { class: "sd-input", id: "cTitle", type: "text", value: course.title, autocomplete: "off", placeholder: "Calculus I", oninput: () => { course.title = ttl.value; App.afterEdit(); } });
    const credits = h("input", { class: "sd-input sd-mono", id: "cCredits", type: "number", min: "0", step: "0.5", inputmode: "decimal", value: String(course.credits),
      oninput: () => { const v = numOrNull(credits.value); if (v !== null && v >= 0) { course.credits = v; App.afterEdit(); } } });
    const counts = checkbox(course.counts !== false, () => { course.counts = counts.checked; App.afterEdit(); });
    const head = h("section", { class: "sd-card head" },
      h("div", { class: "headgrid" }, field("Course code", code), field("Title", ttl), termPicker(course), field("Credits", credits)),
      h("div", { class: "headfoot" },
        check("Counts toward GPA", counts, h("span", { class: "sd-hint", text: "Turn off for pass/fail and transfer credit." })),
        button("Delete course", () => App.deleteCourse(course), "sd-ghost sd-danger")));

    // ─ mode
    const modeBtn = (m, label) => h("button", { type: "button", role: "radio", "data-mode": m, "aria-checked": String((m === "final") === finalMode), onclick: () => setMode(m) }, label);
    const mode = h("div", { class: "modebar" }, h("div", { class: "sd-seg", role: "radiogroup", "aria-label": "How to enter this course" }, modeBtn("marks", "From marks"), modeBtn("final", "Final grade")));
    function setMode(m) {
      if (m === "final" && !course.final) course.final = course.finalDraft ? { ...course.finalDraft } : { letter: "", percent: null };
      if (m === "marks" && course.final) { course.finalDraft = course.final; course.final = null; }
      Store.commit();
      App.render({ focus: '[data-mode][aria-checked="true"]' });
    }

    // ─ results
    const figs = h("div", { class: "figs" });
    const fail = h("div", { class: "failbox" });
    const assume = h("input", { class: "sd-input sd-mono sd-small", id: "cAssume", type: "number", min: "0", max: "100", step: "any", inputmode: "decimal", value: course.assume === null ? "" : String(course.assume),
      oninput: () => { course.assume = numOrNull(assume.value); App.afterEdit(); } });
    const assumeRow = h("div", { class: "assume" }, h("label", { for: "cAssume", text: "Projected, assuming" }), assume, h("span", { text: "% on the rest" }),
      h("p", { class: "sd-hint", text: "Empty uses your average so far." }));
    const results = h("section", { class: "sd-card res", "aria-labelledby": "resTitle" }, h("h3", { id: "resTitle", text: "Result" }), fail, figs, assumeRow);

    function fillResults(r) {
      const fig = (label, value, note) => h("div", { class: "fig" }, h("span", { class: "lbl", text: label }), h("b", { class: "val", text: value }), note ? h("span", { class: "note", text: note }) : null);
      const items = [];
      if (r.complete) {
        if (r.percent !== null) items.push(fig("Final mark", markTxt(r.percent)));
        items.push(fig("Letter", r.letter || "—"), fig("Points", pts(r.points)));
      } else if (r.overweight) {
        items.push(h("p", { class: "sd-hint", text: "Fix the weights below so they add up to 100%. Your mark shows once they do." }));
      } else if (course.rows.length) {
        items.push(fig("Current", markTxt(r.current), "on the work graded"));
        // with no assumption typed, the projection is the current mark: show it once
        if (markTxt(r.projected) !== markTxt(r.current)) items.push(fig("Projected", markTxt(r.projected), `at ${pct(r.assume)} on the rest`));
        if (r.letter) items.push(fig("Letter so far", r.letter, pts(r.points) + " points"));
        items.push(fig("Range", `${f2(r.secured)}–${markTxt(r.maximum)}`, "if you score 0 or 100 on the rest"));
      } else items.push(h("p", { class: "sd-hint", text: "Add assessments to see your mark." }));
      figs.replaceChildren(...items);
      fail.replaceChildren(...(r.failed.length ? [h("div", { class: "sd-callout sd-danger", role: "alert" },
        `Below the pass mark on ${r.failed.map((f) => `${f.name || "an assessment"} (${f2(f.average)}% < ${f2(f.mustPass)}%)`).join(", ")}: the course is failed`)] : []));
      assumeRow.hidden = finalMode || r.complete || r.overweight || !course.rows.length;
    }

    // ─ final grade mode
    let finalBox = null;
    if (finalMode) {
      const letter = h("select", { class: "sd-select", id: "cLetter", onchange: () => { course.final.letter = letter.value; App.afterEdit(); } },
        h("option", { value: "", text: "Choose a letter" }), ...GT.SCALE.map((b) => h("option", { value: b.letter, selected: course.final.letter === b.letter ? true : null, text: `${b.letter} · ${pts(b.points)}` })));
      const pc = h("input", { class: "sd-input sd-mono", id: "cPercent", type: "number", min: "0", max: "200", step: "any", inputmode: "decimal", value: course.final.percent === null ? "" : String(course.final.percent),
        oninput: () => { course.final.percent = numOrNull(pc.value); App.afterEdit(); } });
      finalBox = h("section", { class: "sd-card finalbox" },
        h("h3", { text: "Final grade" }),
        h("div", { class: "headgrid two" }, field("Letter", h("span", { class: "sd-select" }, letter)), field("Percent (optional)", pc)),
        h("p", { class: "sd-hint", text: "Use the letter on your transcript. Your assessments are kept: switch back to From marks to see them." }));
    }

    // ─ assessments
    const tbody = h("tbody");
    const tfootVal = h("td", { class: "totalcell" });
    const tfootWarn = h("p", { class: "sd-error" });
    const bonusIn = numInput(course.bonus || "", () => { course.bonus = numOrNull(bonusIn.value) || 0; App.afterEdit(); }, { id: "cBonus", step: "any" });
    const table = h("table", { class: "sd-table assess", "aria-label": "Assessments" },
      h("thead", {}, h("tr", {}, ...["Assessment", "Weight %", "Items", "Marks", "Average", "Weighted"].map((t) => h("th", { scope: "col", text: t })), h("th", { scope: "col" }, sr("Actions")))),
      tbody,
      h("tfoot", {}, h("tr", {}, h("th", { scope: "row", text: "Total, without bonus" }), tfootVal, h("td", { colspan: "5" }, tfootWarn))));
    const tableWrap = h("div", { class: "tablewrap" }, table);
    const addBtn = button("Add assessment", () => addRow(), "");
    const starters = h("div", { class: "starters" },
      h("p", { text: "Start from a common split, or add your own." }),
      h("div", { class: "acts" }, STARTERS.map((s) => button(s.label, () => { course.rows = s.rows.map((r) => Store.newRow(r)); Store.commit(); rebuildRows(); }, "")), addBtn.cloneNode(true)));
    starters.lastChild.lastChild.addEventListener("click", () => addRow());
    const assessSec = h("section", { class: "sd-card assessments", "aria-labelledby": "asTitle" },
      h("h3", { id: "asTitle", text: "Assessments" }), starters, tableWrap,
      h("div", { class: "acts" }, addBtn),
      h("div", { class: "bonusrow" }, field("Bonus on the course mark (percentage points)", bonusIn, "Extra credit that isn't an assessment. Or mark an assessment as Bonus in its options.")));

    function addRow() {
      const row = Store.newRow({ name: "" });
      course.rows.push(row);
      Store.commit();
      rebuildRows();
      const ref = rowRefs.find((x) => x.row === row);
      if (ref) ref.name.focus();
    }
    function moveRow(i, d) {
      const j = i + d;
      if (j < 0 || j >= course.rows.length) return;
      const [r] = course.rows.splice(i, 1);
      course.rows.splice(j, 0, r);
      Store.commit();
      rebuildRows();
      const ref = rowRefs.find((x) => x.row === r);
      const b = ref && (d < 0 ? (ref.up.disabled ? ref.down : ref.up) : (ref.down.disabled ? ref.up : ref.down));
      if (b) b.focus();
    }
    function deleteRow(i) {
      const [r] = course.rows.splice(i, 1);
      Store.commit();
      rebuildRows();
      addBtn.focus();
      App.toast(`Deleted ${r.name || "the assessment"}`, { label: "Undo", run: () => { if (!Store.data.courses.includes(course)) return; course.rows.splice(Math.min(i, course.rows.length), 0, r); Store.commit(); App.render(); } });
    }

    // Keeps ranked weights consistent with the items that are kept.
    function syncRanks(row) {
      if (!row.ranks) return;
      const s = GT.rowStats(row);
      if (s.keep < 2) { row.ranks = null; return; }
      if (row.ranks.length !== s.keep) {
        const total = row.ranks.reduce((a, b) => a + b, 0) || row.weight;
        row.ranks = Array.from({ length: s.keep }, () => +(total / s.keep).toFixed(4));
        row.weight = row.ranks.reduce((a, b) => a + b, 0);
      }
    }

    function buildRow(row, i) {
      syncRanks(row);
      const optId = nid("opt"), errId = nid("err");
      const name = h("input", { class: "sd-input sd-small", type: "text", value: row.name, placeholder: "Assessment", autocomplete: "off", oninput: () => { row.name = name.value; App.afterEdit(); } });
      const tags = h("div", { class: "tags" });
      const weight = numInput(row.weight, () => { row.weight = Math.max(0, numOrNull(weight.value) || 0); App.afterEdit(); }, { min: "0", step: "any" });
      const count = numInput(row.count, () => {
        const v = Math.floor(+count.value);
        if (!(v >= 1)) return;
        row.count = Math.min(60, v);
        while (row.marks.length < row.count) row.marks.push("");
        syncRanks(row);
        renderMarks(); renderRanks();
        App.afterEdit();
      }, { min: "1", max: "60", step: "1" });
      const marks = h("div", { class: "marks" });
      const marksErr = h("p", { class: "sd-error", id: errId });
      const avg = h("td", { class: "sd-num", "data-label": "Average" });
      const wtd = h("td", { class: "sd-num", "data-label": "Weighted" });

      function renderMarks() {
        const inputs = [];
        for (let k = 0; k < row.count; k++) {
          const inp = h("input", { class: "sd-input sd-mono sd-small mark", type: "text", inputmode: "text", autocomplete: "off", spellcheck: "false", value: row.marks[k] || "", "data-k": String(k),
            oninput: () => { row.marks[k] = inp.value; App.afterEdit(); },
            onkeydown: (e) => {
              if (e.key !== "Enter" || e.isComposing) return;
              e.preventDefault();
              const all = [...tbody.querySelectorAll("input.mark")];
              const nxt = all[all.indexOf(inp) + 1];
              if (nxt) nxt.focus(); else addBtn.focus();
            } });
          inputs.push(inp);
        }
        marks.replaceChildren(...inputs);
      }

      // options
      const drop = numInput(row.drop || "", () => { row.drop = Math.max(0, Math.floor(numOrNull(drop.value) || 0)); syncRanks(row); renderRanks(); App.afterEdit(); }, { min: "0", step: "1", placeholder: "0" });
      const rankBox = h("div", { class: "ranks" });
      const rankChk = checkbox(false, () => {
        if (rankChk.checked) { const s = GT.rowStats(row); row.ranks = Array.from({ length: s.keep }, () => +(row.weight / s.keep).toFixed(4)); }
        else row.ranks = null;
        renderRanks(); App.afterEdit();
      });
      function renderRanks() {
        const s = GT.rowStats(row);
        const on = !!row.ranks && row.ranks.length === s.keep && s.keep > 1;
        rankChk.checked = on;
        rankChk.disabled = s.keep < 2;
        rankBox.hidden = !on;
        rankBox.replaceChildren(...(on ? [h("p", { class: "sd-hint", text: "Weight of each kept mark, best first." }),
          h("div", { class: "rankgrid" }, row.ranks.map((w, k) => h("label", { class: "sd-field" }, h("span", { class: "sd-label", text: ordLabel(k) }),
            numInput(w, (e) => { row.ranks[k] = Math.max(0, numOrNull(e.target.value) || 0); row.weight = row.ranks.reduce((a, b) => a + b, 0); App.afterEdit(); }, { min: "0", step: "any" }))))] : []));
      }
      const isFinal = checkbox(row.isFinal, () => { row.isFinal = isFinal.checked; App.afterEdit(); });
      const mustMin = numInput(row.mustPass === null ? 50 : row.mustPass, () => { const v = numOrNull(mustMin.value); if (v !== null && v > 0 && mustChk.checked) { row.mustPass = v; App.afterEdit(); } }, { min: "0", max: "100", step: "any", "aria-label": "Pass mark %" });
      const mustChk = checkbox(row.mustPass !== null, () => { row.mustPass = mustChk.checked ? numOrNull(mustMin.value) || 50 : null; mustMin.disabled = !mustChk.checked; App.afterEdit(); });
      const bonusChk = checkbox(row.isBonus, () => { row.isBonus = bonusChk.checked; App.afterEdit(); });
      const optBox = h("div", { class: "optgrid" },
        h("div", { class: "optcol" }, field("Drop the lowest", drop, "Marks dropped don't count."), check("Weight by rank", rankChk, h("span", { class: "sd-hint", text: "The best mark can count for more." })), rankBox),
        h("div", { class: "optcol" }, check("Final exam", isFinal), h("div", { class: "mustrow" }, check("Must pass", mustChk), mustMin, h("span", { text: "%" })), check("Bonus (extra credit, on top of 100%)", bonusChk)));
      const optTr = h("tr", { class: "opts", id: optId, hidden: opened.has(row.id) ? null : true }, h("td", { colspan: "7" }, optBox));
      const optBtn = h("button", { type: "button", class: "sd-btn sd-small sd-icon sd-ghost", "aria-expanded": String(opened.has(row.id)), "aria-controls": optId, onclick: () => {
        const open = optTr.hidden; optTr.hidden = !open; optBtn.setAttribute("aria-expanded", String(open));
        if (open) opened.add(row.id); else opened.delete(row.id);
      } }, "⋯");
      const up = h("button", { type: "button", class: "sd-btn sd-small sd-icon sd-ghost", onclick: () => moveRow(i, -1), disabled: i === 0 ? true : null }, "↑");
      const down = h("button", { type: "button", class: "sd-btn sd-small sd-icon sd-ghost", onclick: () => moveRow(i, 1), disabled: i === course.rows.length - 1 ? true : null }, "↓");
      const del = h("button", { type: "button", class: "sd-btn sd-small sd-icon sd-ghost sd-danger", onclick: () => deleteRow(i) }, "×");

      const tr = h("tr", { class: "arow" },
        h("td", { class: "namecell" }, name, tags),
        h("td", { "data-label": "Weight %" }, weight),
        h("td", { "data-label": "Items" }, count),
        h("td", { class: "markcell", "data-label": "Marks" }, marks, marksErr),
        avg, wtd,
        h("td", { class: "actcell" }, h("div", { class: "rowacts" }, optBtn, up, down, del)));
      renderMarks(); renderRanks();

      function update(s) {
        const nm = row.name || `assessment ${i + 1}`;
        name.setAttribute("aria-label", `Assessment name, row ${i + 1}`);
        weight.setAttribute("aria-label", `Weight (%) of ${nm}`);
        count.setAttribute("aria-label", `Number of items in ${nm}`);
        optBtn.setAttribute("aria-label", `Options for ${nm}`); optBtn.title = "Options";
        up.setAttribute("aria-label", `Move ${nm} up`); down.setAttribute("aria-label", `Move ${nm} down`);
        del.setAttribute("aria-label", `Delete ${nm}`); del.title = "Delete";
        drop.setAttribute("aria-label", `Lowest marks dropped from ${nm}`);
        const active = !!row.ranks && row.ranks.length === s.keep && s.keep > 1;
        weight.readOnly = active;
        if (active) weight.value = f2(s.weight);
        rankChk.disabled = s.keep < 2;
        if (document.activeElement !== mustMin) mustMin.value = row.mustPass === null ? "50" : String(row.mustPass);
        mustChk.checked = row.mustPass !== null; mustMin.disabled = !mustChk.checked;
        isFinal.checked = row.isFinal; bonusChk.checked = row.isBonus;
        const slots = Math.max(1, Math.floor(+row.count || 1)) - s.excused;
        const tg = [];
        if (row.isFinal) tg.push("Final");
        if (row.mustPass !== null) tg.push(`Pass ≥ ${f2(row.mustPass)}`);
        if (row.isBonus) tg.push("Bonus");
        if (slots - s.keep > 0) tg.push(`Best ${s.keep} of ${slots}`);
        if (active) tg.push("Ranked");
        tags.replaceChildren(...tg.map((t) => h("span", { class: "sd-tag sd-plain", text: t })));
        tags.hidden = !tg.length;
        avg.textContent = pct(s.average);
        wtd.textContent = `${f2(s.earned)} / ${f2(s.weight)}`;
        const errs = s.errors;
        const bad = new Set(errs.map((e) => e.item));
        marks.querySelectorAll("input.mark").forEach((inp) => {
          const k = +inp.dataset.k, isBad = bad.has(k);
          inp.setAttribute("aria-label", `Mark ${k + 1} of ${nm}`);
          if (isBad) { inp.setAttribute("aria-invalid", "true"); inp.setAttribute("aria-describedby", errId); }
          else { inp.removeAttribute("aria-invalid"); inp.removeAttribute("aria-describedby"); }
        });
        marksErr.textContent = errs.length ? `Mark ${errs[0].item + 1}: ${errs[0].error}` : "";
      }
      return { row, tr, optTr, name, up, down, update };
    }

    function rebuildRows() {
      rowRefs = course.rows.map((r, i) => buildRow(r, i));
      tbody.replaceChildren(...rowRefs.flatMap((x) => [x.tr, x.optTr]));
      starters.hidden = course.rows.length > 0;
      tableWrap.hidden = !course.rows.length;
      addBtn.hidden = !course.rows.length;
      update();
    }

    // ─ final targets
    const tHead = h("h3", { id: "tgTitle" });
    const mustMin = h("input", { class: "sd-input sd-mono sd-small", id: "tgMin", type: "number", min: "0", max: "100", step: "any", inputmode: "decimal", value: "50", "aria-label": "Pass mark on the final, %",
      oninput: () => { const v = numOrNull(mustMin.value); if (v !== null && v > 0 && mustChk.checked) { finals().forEach((r) => { r.mustPass = v; }); App.afterEdit(); } } });
    const mustChk = checkbox(false, () => { finals().forEach((r) => { r.mustPass = mustChk.checked ? numOrNull(mustMin.value) || 50 : null; }); App.afterEdit(); }, { id: "tgMust" });
    const mustHint = h("p", { class: "sd-hint", text: "Mark an assessment as the final exam first (in its options)." });
    const finals = () => course.rows.filter((r) => r.isFinal && !r.isBonus);
    const tBody = h("tbody");
    const tNote = h("p", { class: "sd-hint" });
    const targets = h("section", { class: "sd-card targets", "aria-labelledby": "tgTitle" }, tHead,
      h("div", { class: "mustbox" }, h("label", { class: "sd-check" }, mustChk, h("span", { text: "The final must be passed to pass the course" })),
        h("span", { class: "mustmin" }, mustMin, h("span", { text: "% minimum" }))),
      mustHint,
      h("div", { class: "tablewrap" }, h("table", { class: "sd-table targets-table" },
        h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Letter" }), h("th", { scope: "col", class: "sd-num", text: "Points" }), h("th", { scope: "col", class: "sd-num", text: "Needed" }))), tBody)),
      tNote);

    function fillTargets() {
      const ft = GT.finalTargets(course, { round: round() });
      targets.hidden = !ft || finalMode;
      if (!ft || finalMode) return;
      tHead.textContent = ft.on === "final" ? "Needed on the final" : "Needed on the work left";
      const fin = finals();
      mustChk.disabled = !fin.length; mustHint.hidden = fin.length > 0;
      mustChk.checked = fin.length > 0 && fin.every((r) => r.mustPass !== null);
      mustMin.disabled = !mustChk.checked;
      const first = fin.find((r) => r.mustPass !== null);
      if (document.activeElement !== mustMin) mustMin.value = first ? String(first.mustPass) : "50";
      tBody.replaceChildren(...ft.targets.map((t) => {
        let cell;
        if (t.status === "secured") cell = h("span", { class: "sd-tag sd-ok", text: "Secured" });
        else if (t.status === "unreachable") cell = h("span", { class: "sd-tag sd-warn", text: "Out of reach" });
        else if (t.status === "failed") cell = h("span", { class: "sd-tag sd-danger", text: "Failed" });
        else cell = [h("span", { text: pct(GT.roundUp(t.needed)) }), t.byFloor ? h("span", { class: "floor", text: "pass mark" }) : null];
        return h("tr", {}, h("td", { class: "lt", text: t.letter }), h("td", { class: "sd-num", text: pts(t.points) }), h("td", { class: "sd-num needed", "data-letter": t.letter }, cell));
      }));
      const bits = [];
      if (ft.othersWeight > 0) bits.push(`Other work left (${f2(ft.othersWeight)}%) assumed at ${pct(ft.assume === null ? 0 : ft.assume)}.`);
      tNote.textContent = bits.join(" ");
      tNote.hidden = !bits.length;
    }

    function update() {
      const d = Store.derived(), r = d.res[course.id];
      title.textContent = courseName(course) === "Untitled course" ? "New course" : courseName(course);
      document.title = `${title.textContent} · GPA Tools`;
      fillResults(r);
      if (!finalMode) {
        rowRefs.forEach((ref, i) => ref.update(r.rows[i]));
        tfootVal.textContent = pct(r.totalW);
        tfootVal.hidden = false;
        tfootWarn.textContent = r.weightsOk ? "" : `Weights add to ${f2(r.totalW)}%, not 100%`;
        tfootWarn.hidden = r.weightsOk;
        table.querySelector("tfoot").hidden = !course.rows.length;
        fillTargets();
      }
    }

    const grid = h("div", { class: "cgrid" }, results, finalMode ? finalBox : assessSec, finalMode ? null : targets);
    const el = h("div", { class: "page coursepage" }, title, head, mode, grid);
    if (!finalMode) rebuildRows(); else update();
    return { el, update };
  }

  // ── program ───────────────────────────────────────────────────────────────
  const semLabel = (s) => (s > 0 ? `Year ${Math.ceil(s / 2)} Sem ${((s - 1) % 2) + 1}` : "Other courses");

  function program() {
    const page = h("div", { class: "page" }, h("h2", { class: "page-title", tabindex: "-1", text: "Program" }));
    const pf = OTUSuite.readPrereqFlow();
    if (!pf) {
      page.append(h("section", { class: "sd-card empty" }, h("p", { text: "Nothing from PrereqFlow is saved in this browser yet. Build your chart or plan there and it shows up here." }),
        h("div", { class: "acts" }, h("a", { class: "sd-btn", href: OTUSuite.PATHS.prereqflow }, "Open PrereqFlow"))));
      return page;
    }
    const d = Store.derived();
    const s = Store.data.settings;
    let prog = s.program || pf.program || pf.programs[0] || "";
    if (pf.programs.length && !pf.programs.includes(prog)) prog = pf.program && pf.programs.includes(pf.program) ? pf.program : pf.programs[0];
    const list = pf.courses.filter((c) => !pf.programs.length || !prog || c.programs.includes(prog));

    const sel = h("select", { class: "sd-select", id: "pgProgram", onchange: () => { s.program = sel.value; Store.commit(); App.render({ focus: "#pgProgram" }); } },
      ...pf.programs.map((p) => h("option", { value: p, text: p, selected: p === prog ? true : null })));
    page.append(h("div", { class: "pgbar" },
      pf.programs.length ? h("div", { class: "sd-field" }, h("label", { class: "sd-label", for: "pgProgram", text: "Program" }), h("span", { class: "sd-select" }, sel)) : null,
      h("a", { class: "sd-btn", href: OTUSuite.PATHS.prereqflow }, "Open PrereqFlow")));

    let leftCredits = 0;
    const statusOf = (pc) => {
      const mine = Store.byCode(pc.code);
      const done = mine.find((c) => d.official.counted.has(c.id)) || mine.find((c) => d.res[c.id].complete);
      if (done) return { kind: "graded", course: done, r: d.res[done.id] };
      const doneInPf = pf.completed.includes(pc.code);
      if (doneInPf) return { kind: "nograde", course: mine[0] || null };
      if (mine.length) { const c = mine[0]; leftCredits += c.credits; return { kind: "progress", course: c, r: d.res[c.id] }; }
      leftCredits += 3;
      return { kind: "left" };
    };

    const bySem = new Map();
    for (const c of list) { const k = c.semester > 0 ? c.semester : 0; if (!bySem.has(k)) bySem.set(k, []); bySem.get(k).push(c); }
    const sems = [...bySem.keys()].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
    if (!sems.length) page.append(h("p", { class: "sd-hint", text: "This program has no courses in PrereqFlow." }));
    for (const k of sems) {
      const rows = bySem.get(k).map((pc) => {
        const st = statusOf(pc);
        let cell;
        if (st.kind === "graded") cell = [letterTag(st.r), h("a", { class: "sd-link", href: "#/course/" + st.course.id, text: "Open" })];
        else if (st.kind === "progress") cell = [st.r.letter ? letterTag(st.r) : h("span", { class: "sd-tag sd-plain", text: "In progress" }), h("a", { class: "sd-link", href: "#/course/" + st.course.id, text: "Open" })];
        else if (st.kind === "nograde") cell = [h("span", { class: "sd-tag sd-warn", text: "Completed in PrereqFlow — no grade" }), button("Add grade", () => App.gradeFromProgram(pc), "sd-small")];
        else cell = h("span", { class: "sd-tag sd-plain", text: "Left" });
        return h("tr", {}, h("td", { class: "cname" }, h("span", { class: "code", text: pc.code }), h("span", { class: "ctitle", text: pc.name })), h("td", { class: "status" }, h("div", { class: "statusrow" }, cell)));
      });
      page.append(h("section", { class: "sd-card term", "aria-labelledby": "sem-" + k },
        h("h3", { id: "sem-" + k, text: semLabel(k) }),
        h("div", { class: "tablewrap" }, h("table", { class: "sd-table terms prog" },
          h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Course" }), h("th", { scope: "col", text: "Status" }))), h("tbody", {}, rows)))));
    }

    // target cGPA
    const out = h("div", { class: "need", "aria-live": "polite" });
    const target = h("input", { class: "sd-input sd-mono", id: "pgTarget", type: "number", min: "0", max: "4.3", step: "0.01", inputmode: "decimal", value: s.target === null ? "" : String(s.target),
      oninput: () => { s.target = numOrNull(target.value); Store.commit(); fillNeed(); } });
    const fillNeed = () => {
      if (s.target === null) { out.replaceChildren(); return; }
      const need = GT.neededGpa(d.official, leftCredits, s.target);
      if (need === null) { out.replaceChildren(h("p", { class: "sd-hint", text: "No courses left to count." })); return; }
      if (need > 4.3 + 1e-9) { out.replaceChildren(h("p", {}, h("span", { class: "sd-tag sd-danger", text: "Out of reach" }), " Even straight A+ on the courses left falls short of this target.")); return; }
      if (need <= 0) { out.replaceChildren(h("p", {}, h("span", { class: "sd-tag sd-ok", text: "Already there" }), " Your cGPA stays above this target whatever you score.")); return; }
      const band = GT.SCALE.slice().reverse().find((b) => b.points >= need - 1e-9);
      out.replaceChildren(h("div", { class: "fig" }, h("span", { class: "lbl", text: "Needed on the courses left" }), h("b", { class: "big", text: gpaTxt(GT.roundUp(need)) })),
        h("p", { class: "sd-hint", text: `That average is about ${band.letter} (${pts(band.points)}).` }));
    };
    page.append(h("section", { class: "sd-card target", "aria-label": "Target cGPA" },
      h("div", { class: "targetrow" }, field("Target cGPA", target, `Credits left: ${f2(leftCredits)}, assuming 3 credits each for courses not started.`), out)));
    fillNeed();
    return page;
  }

  return { h, renderSide, overview, course, program, termName, courseName, f2 };
})();
