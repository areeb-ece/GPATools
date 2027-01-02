/* GPA Tools dialogs: entering things only. A course, an assessment, the whole outline as text, a
 * flat bonus, grades for courses PrereqFlow calls completed, and opening a backup. Each one saves
 * as a single change with one undo, through App.change. */
const Dialogs = (function () {
  "use strict";
  const { h, field, check, dialog, showLetter } = SuiteUI;
  const { button, plain, courseName } = Views;
  const text = (id, value, extra = {}) => h("input", { class: "f", id, type: "text", autocomplete: "off", value: value === null || value === undefined ? "" : String(value), ...extra });
  const num = (id, value, extra = {}) => text(id, value, { inputmode: "decimal", ...extra });
  const box = (id, on, onchange, type = "checkbox", extra = {}) => h("input", { type, id, checked: !!on || null, onchange, ...extra });
  const read = (el) => { const t = el.value.trim().replace(/%$/, "").trim(); return t === "" ? null : /^(\d+(\.\d+)?|\.\d+)$/.test(t) ? +t : NaN; };
  const cancel = (close) => button("Cancel", () => close(), "b");
  const letters = (id, value, extra = {}) => h("select", { class: "f", id, ...extra }, h("option", { value: "", text: "No letter yet" }), GT.SCALE.map((b) => h("option", { value: b.letter, selected: value === b.letter || null, text: `${showLetter(b.letter)}, ${b.points.toFixed(1)} points` })));
  // marks a field as wrong, says why under the form, and goes to it
  function wrong(out, el, message) {
    out.textContent = message;
    if (el) { el.setAttribute("aria-invalid", "true"); el.setAttribute("aria-describedby", out.id); el.addEventListener("input", () => el.removeAttribute("aria-invalid"), { once: true }); el.focus(); }
    return false;
  }
  const errorLine = () => h("p", { class: "bad", id: "dlgErr", role: "alert" });

  // ── a course ──────────────────────────────────────────────────────────────
  const SEASONS = ["Winter", "Spring/Summer", "Fall"];
  function course(c) {
    const isNew = !c;
    const now = c ? c.term : OTUSuite.termOf();
    const season = now ? SEASONS.find((x) => OTUSuite.termCode(x, "2000") === "2000" + now.slice(4)) || "" : "";
    const code = text("cCode", c && c.code, { spellcheck: "false", placeholder: "MATH 1010U" });
    const title = text("cTitle", c && c.title, { placeholder: "Calculus I" });
    const sea = h("select", { class: "f", id: "cSeason" }, h("option", { value: "", text: "No term" }), SEASONS.map((x) => h("option", { value: x, text: x, selected: x === season || null })));
    const year = num("cYear", now ? now.slice(0, 4) : new Date().getFullYear(), { inputmode: "numeric", maxlength: "4" });
    const yearField = field("Year", year);
    const credits = num("cCredits", c ? plain(c.credits) : 3);
    const counts = box("cOut", c && c.counts === false);
    const fin = (c && (c.final || c.finalDraft)) || { letter: "", percent: null };
    const isFinal = !!(c && c.final);
    const marksR = box("cMarks", !isFinal, () => swap(), "radio", { name: "how", value: "marks" }), finalR = box("cFinal", isFinal, () => swap(), "radio", { name: "how", value: "final" });
    const letter = letters("cLetter", fin.letter), percent = num("cPercent", fin.percent);
    const typed = h("div", { class: "row" }, field("Letter on your transcript", letter), field("Percent, if you know it", percent));
    const swap = () => { typed.hidden = !finalR.checked; };
    const noYear = () => { yearField.hidden = !sea.value; };
    sea.addEventListener("change", noYear);
    swap(); noYear();
    const err = errorLine();
    const d = dialog({
      title: isNew ? "Add a course" : "Edit course", key: isNew ? "course-new" : "course-" + c.id,
      body: [h("div", { class: "row" }, field("Course code", code), field("Credits", credits)), field("Title", title), h("div", { class: "row" }, field("Term", sea), yearField),
        h("fieldset", { class: "list2" }, h("legend", { class: "sr", text: "Where the grade comes from" }), check("Work it out from marks", marksR), check("Type the final grade", finalR)), typed,
        check("Leave it out of the cGPA (pass/fail or transfer credit)", counts), err],
      foot: [h("button", { class: "b go", type: "submit" }, isNew ? "Add this course" : "Save"), button("Cancel", () => d.close(), "b"), isNew ? null : button("Delete course", () => { d.close(true); App.deleteCourse(c); }, "b end", { id: "cDelete" })],
      submit: () => {
        const cd = GT.normCode(code.value), ti = title.value.trim(), cr = read(credits), pc = read(percent);
        if (!cd && !ti) return wrong(err, code, "Type a course code or a title.");
        if (cr === null || !(cr >= 0 && cr <= 30)) return wrong(err, credits, "Credits is a number, such as 3.");
        let term = "";
        if (sea.value) { term = OTUSuite.termCode(sea.value, year.value.trim()); if (!term) return wrong(err, year, "Year is four digits, such as 2027."); }
        if (finalR.checked && pc !== null && !(pc >= 0 && pc <= GT.MOST)) return wrong(err, percent, `Percent is a number from 0 to ${GT.MOST}.`);
        const final = { letter: letter.value, percent: pc };
        const into = (x) => {
          Object.assign(x, { code: cd, title: ti, term, credits: cr, counts: !counts.checked });
          if (finalR.checked) x.final = final; else { if (letter.value || pc !== null) x.finalDraft = final; x.final = null; }
        };
        if (isNew) {
          const n = Store.newCourse({});
          into(n);
          setTimeout(() => { App.change(`${courseName(n)} added.`, () => Store.data.courses.push(n), null); App.go("#/course/" + n.id); }, 0);
        } else setTimeout(() => App.change(`${courseName(c)} saved.`, () => into(c), "#editCourse"), 0);
        return true;
      },
    });
  }

  // ── an assessment ─────────────────────────────────────────────────────────
  function row(c, r) {
    const isNew = !r, was = r || Store.newRow({});
    const name = text("rName", was.name, { placeholder: "Quizzes" });
    const weight = num("rWeight", isNew ? "" : plain(was.weight)), count = num("rCount", was.count, { inputmode: "numeric" });
    const best = num("rBest", was.drop ? was.count - was.drop : "", { inputmode: "numeric", placeholder: "all" });
    const final = box("rFinal", was.isFinal), must = box("rMust", was.mustPass !== null, () => { mustAt.hidden = !must.checked; }), bonus = box("rBonus", was.isBonus);
    const at = num("rPass", was.mustPass === null ? 50 : plain(was.mustPass), { "aria-label": "Pass mark, %" }), mustAt = h("span", { class: "withfield" }, at, "%");
    mustAt.hidden = was.mustPass === null;
    const ranked = box("rRank", !!was.ranks, () => ranks()), rankBox = h("div", { class: "rankgrid" });
    const ORD = ["Best", "2nd best", "3rd best"];
    let kept = was.ranks ? was.ranks.map(plain) : [];
    const keep = () => { const n = read(count), b = read(best); const t = n >= 1 ? Math.min(60, Math.floor(n)) : 1; return b >= 1 ? Math.min(t, Math.floor(b)) : t; };
    function ranks() {
      const n = keep(), old = [...rankBox.querySelectorAll("input")].map((x) => x.value), on = ranked.checked && n > 1;
      if (old.length) kept = old;
      rankBox.hidden = !on;
      rankLine.hidden = n < 2;
      if (!on) { rankBox.replaceChildren(); return; }
      const even = (read(weight) || 0) / n;
      rankBox.replaceChildren(...Array.from({ length: n }, (_, i) => field(`${ORD[i] || `${i + 1}th best`} mark, %`, num("rk" + i, kept.length === n ? kept[i] : plain(even)))));
    }
    const rankLine = check("The best marks count for more", ranked);
    count.addEventListener("input", ranks); best.addEventListener("input", ranks);
    ranks();
    const err = errorLine();
    const i = isNew ? -1 : c.rows.indexOf(r);
    const move = (to) => { d.close(true); App.change(`${r.name || "The assessment"} moved.`, () => { c.rows.splice(i, 1); c.rows.splice(to, 0, r); }, "#n-" + r.id); };
    const d = dialog({
      title: isNew ? "Add an assessment" : r.name || "Assessment", key: isNew ? "row-new-" + c.id : "row-" + r.id,
      body: [field("Name", name), h("div", { class: "row" }, field("Weight, %", weight), field("How many", count), field("Best of them that count", best)), rankLine, rankBox,
        h("div", { class: "list2" }, check("This is the final exam", final), h("div", { class: "withfield" }, check("It must be passed on its own, at", must), mustAt), check("Extra credit, on top of the 100%", bonus)),
        isNew ? h("p", {}, button("Add points to the course mark instead", () => { d.close(); bonusPoints(c); }, "q", { id: "rFlat" })) : c.rows.length > 1 ? h("div", { class: "acts" }, i > 0 ? button("Move up", () => move(i - 1), "b", { id: "rUp" }) : null, i < c.rows.length - 1 ? button("Move down", () => move(i + 1), "b", { id: "rDown" }) : null) : null, err],
      foot: [h("button", { class: "b go", type: "submit" }, isNew ? "Add it" : "Save"), button("Cancel", () => d.close(), "b"), isNew ? null : button("Delete", () => { d.close(true); App.change(`${r.name || "The assessment"} deleted.`, () => { c.rows.splice(c.rows.indexOf(r), 1); }, "#addRow"); }, "b end", { id: "rDelete" })],
      submit: () => {
        const w = read(weight), n = read(count), b = read(best), p = read(at);
        const nm = name.value.trim();
        if (!nm) return wrong(err, name, "Give it a name, such as Quizzes.");
        if (!ranked.checked || keep() < 2) { if (w === null || !(w >= 0 && w <= 1000)) return wrong(err, weight, "Weight is a number, such as 10."); }
        if (!(n >= 1 && n <= 60) || n % 1) return wrong(err, count, "How many is a whole number from 1 to 60.");
        if (b !== null && (!(b >= 1 && b <= n) || b % 1)) return wrong(err, best, `Use a whole number from 1 to ${n}, or leave it empty to count them all.`);
        if (must.checked && !(p > 0 && p <= 100)) return wrong(err, at, "The pass mark is a percentage, such as 50.");
        const next = { name: nm, weight: w, count: n, drop: b === null ? 0 : n - b, ranks: null, isFinal: final.checked, mustPass: must.checked ? p : null, isBonus: bonus.checked };
        if (ranked.checked && keep() > 1) {
          const els = [...rankBox.querySelectorAll("input")], vs = els.map(read), k = vs.findIndex((v) => v === null || !(v >= 0));
          if (k >= 0) return wrong(err, els[k], "Each weight is a number, such as 20.");
          next.ranks = vs; next.weight = +vs.reduce((x, y) => x + y, 0).toFixed(4);
        }
        setTimeout(() => {
          if (isNew) { const x = Store.newRow({ ...next, marks: Array(n).fill("") }); App.change(`${nm} added.`, () => c.rows.push(x), "#n-" + x.id); }
          else App.change(`${nm} saved.`, () => { Object.assign(r, next); while (r.marks.length < n) r.marks.push(""); }, "#n-" + r.id);
        }, 0);
        return true;
      },
    });
  }

  function bonusPoints(c) {
    const pt = num("bPts", c.bonus ? plain(c.bonus) : ""), err = errorLine();
    const d = dialog({
      title: "Bonus on the course mark", key: "bonus-" + c.id,
      body: [field("Percentage points to add", pt), err],
      foot: [h("button", { class: "b go", type: "submit" }, c.bonus ? "Save" : "Add it"), button("Cancel", () => d.close(), "b"), c.bonus ? button("Delete", () => { d.close(true); App.change("Bonus deleted.", () => { c.bonus = 0; }, "#addRow"); }, "b end") : null],
      submit: () => {
        const v = read(pt);
        if (v === null || !(v > 0 && v <= 100)) return wrong(err, pt, "Use a number of points, such as 2.");
        setTimeout(() => App.change(`Bonus of ${plain(v)} added to the course mark.`, () => { c.bonus = v; }, "#flatBonus"), 0);
        return true;
      },
    });
  }

  // ── the whole outline as text ─────────────────────────────────────────────
  function outline(c) {
    const area = h("textarea", { class: "f outline", id: "oText", spellcheck: "false", "aria-describedby": "oSum dlgErr" });
    area.value = GT.formatOutline(c.rows);
    const sum = h("p", { id: "oSum", "aria-live": "polite" }), err = errorLine();
    const live = () => { const o = GT.parseOutline(area.value); sum.replaceChildren(...(o.error ? [o.error] : o.rows.length ? Views.sumLine(o.total) : [])); };
    area.addEventListener("input", () => { err.textContent = ""; live(); });
    live();
    const d = dialog({
      title: "Edit the outline", key: "outline-" + c.id,
      body: [h("p", {}, "One line each: name, weight, how many. Then, if it applies: best 4, ranked 20/10, final, pass 50 or bonus."), area, sum, err],
      foot: [h("button", { class: "b go", type: "submit" }, "Save"), button("Cancel", () => d.close(), "b")],
      submit: () => {
        const o = GT.parseOutline(area.value);
        if (o.error) return wrong(err, area, o.error);
        // each line keeps the marks of the assessment with its name, else of the one in its place
        const left = c.rows.slice(), same = (a, b) => a.trim().toLowerCase() === b.trim().toLowerCase();
        const found = o.rows.map((x) => { const k = left.findIndex((r) => same(r.name, x.name)); return k < 0 ? null : left.splice(k, 1)[0]; });
        const rows = o.rows.map((x, i) => {
          const old = found[i] || (o.rows.length === c.rows.length && left.includes(c.rows[i]) ? left.splice(left.indexOf(c.rows[i]), 1)[0] : null);
          if (!old) return Store.newRow({ ...x, isFinal: x.isFinal || (!x.isBonus && Views.isFinalName(x.name)), marks: Array(x.count).fill("") });
          return { ...old, ...x, marks: [...old.marks, ...Array(Math.max(0, x.count - old.marks.length)).fill("")] };
        });
        setTimeout(() => App.change("Outline saved.", () => { c.rows = rows; }, "#editOutline"), 0);
        return true;
      },
    });
  }

  // ── grades for courses PrereqFlow calls completed ─────────────────────────
  function grades(codes, pf) {
    const names = new Map(pf.courses.map((x) => [x.code, x.name]));
    const rows = codes.map((code, i) => ({ code, sel: letters("g" + i, "") }));
    const err = errorLine();
    const d = dialog({
      title: codes.length === 1 ? `Grade for ${codes[0]}` : "Grades for completed courses",
      body: [h("div", { class: "grades" }, rows.map((r) => h("label", {}, h("span", {}, h("span", { class: "code", text: r.code }), names.get(r.code) && names.get(r.code) !== r.code ? " " + names.get(r.code) : ""), r.sel))), err],
      foot: [h("button", { class: "b go", type: "submit" }, codes.length === 1 ? "Add the grade" : "Add these grades"), button("Cancel", () => d.close(), "b")],
      submit: () => {
        const got = rows.filter((r) => r.sel.value);
        if (!got.length) return wrong(err, rows[0].sel, "Choose a letter first.");
        setTimeout(() => App.change(`${got.length === 1 ? got[0].code + " added" : got.length + " grades added"}.`, () => Store.data.courses.push(...got.map((r) => Store.newCourse({ code: r.code, title: names.get(r.code) && names.get(r.code) !== r.code ? names.get(r.code) : "", term: "", final: { letter: r.sel.value, percent: null } }))), "h1"), 0);
        return true;
      },
    });
  }

  // ── opening a backup ──────────────────────────────────────────────────────
  function backup() {
    const out = h("div", { class: "list2", "aria-live": "polite" });
    const input = h("input", { class: "f", type: "file", id: "impJson", accept: ".json,application/json" });
    let parsed = null;
    const foot = h("div", { class: "acts" });
    const d = dialog({ title: "Open a backup", body: [field("A file saved with Save a backup", input), out], foot: [foot] });
    foot.append(button("Cancel", () => d.close(), "b"));
    async function load(file) {
      parsed = null;
      try {
        const o = JSON.parse(await file.text());
        if (!o || typeof o !== "object" || !Array.isArray(o.courses)) throw new Error("not ours");
        parsed = Store.clean(o);
      } catch (e) {
        out.replaceChildren(h("p", { class: "bad", role: "alert", text: `${file.name} isn’t a GPA Tools backup. Choose a file whose name starts with gpatools-backup.` }));
        foot.replaceChildren(button("Cancel", () => d.close(), "b"));
        return;
      }
      const have = new Set(Store.data.courses.map((c) => c.id));
      const add = parsed.courses.filter((c) => !have.has(c.id)), kept = parsed.courses.length - add.length, mine = Store.data.courses.length;
      const names = (list) => list.map((c) => h("li", {}, h("span", { class: "code", text: courseName(c) }), c.term ? ", " + Views.termName(c.term) : ""));
      const line = (t) => h("p", { text: t });
      out.replaceChildren(...(add.length ? [line(mine ? "Adding would bring in:" : "In this backup:"), h("ul", { class: "list2" }, names(add))] : [line(mine ? "You already have every course in this backup." : "This backup has no courses.")]),
        ...(mine && add.length && kept ? [line(`The other ${kept} ${kept === 1 ? "is" : "are"} here already and would stay as ${kept === 1 ? "it is" : "they are"}.`)] : []),
        ...(mine ? [line(`Replacing would swap your ${mine} ${mine === 1 ? "course" : "courses"} for the ${parsed.courses.length} in the backup.`)] : []));
      const merge = button("Add what’s missing", () => { d.close(true); App.change(`${add.length} ${add.length === 1 ? "course" : "courses"} added from the backup.`, () => Store.data.courses.push(...add), "h1"); }, "b go");
      const replace = button(mine ? "Replace everything" : "Open it", () => { d.close(true); App.change(mine ? "Everything replaced with the backup." : "Backup opened.", () => Store.replace(parsed), "h1"); }, mine ? "b" : "b go");
      foot.replaceChildren(...[mine && add.length ? merge : null, replace, button("Cancel", () => d.close(), "b")].filter(Boolean));
    }
    input.addEventListener("change", () => { if (input.files[0]) load(input.files[0]); });
    d.el.addEventListener("dragover", (e) => e.preventDefault());
    d.el.addEventListener("drop", (e) => { e.preventDefault(); if (e.dataTransfer.files[0]) load(e.dataTransfer.files[0]); });
  }

  return { course, row, bonus: bonusPoints, outline, grades, backup };
})();
