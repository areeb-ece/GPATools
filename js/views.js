/* GPA Tools pages: Overview, Course (with the ruler) and Program. Everything shown about a grade
 * comes from GT (js/grades.js) through Store.derived(); nothing here does grade maths. DOM is
 * built with h() and textContent only, so typed text can't turn into markup. Changes to saved
 * work, routing and dialogs go through App and Dialogs.
 */
const Views = (function () {
  "use strict";
  const { h, s, icon, grade, showLetter, sayLetter } = SuiteUI;

  // ── how things are written ────────────────────────────────────────────────
  const phone = matchMedia("(max-width: 760px)");
  const f2 = (x) => (+x).toFixed(2); // marks, averages, needed marks, GPAs
  const pts = (x) => (+x).toFixed(1);
  const plain = (x) => String(+(+x).toFixed(2)); // a weight, as typed
  const round = () => Store.data.settings.round;
  const mark = (x) => f2(GT.showMark(x, round())); // never rounded up into a letter it hasn't reached
  const an = (l) => (/^[AF]/.test(l) ? "an" : "a");
  const sr = (t) => h("span", { class: "sr", text: t });
  const est = (t) => h("span", { class: "est", text: t });
  const termName = (t) => (t ? OTUSuite.termLabel(t) : "No term");
  const courseName = (c) => c.code || c.title || "Untitled course";
  const button = (label, onclick, cls = "b", extra = {}) => h("button", { type: "button", class: cls, onclick, ...extra }, label);
  const nbsp = (t) => String(t).replace(/ /g, "\u00a0");
  const listOf = (a) => (a.length < 2 ? a.join("") : a.slice(0, -1).join(", ") + " and " + a[a.length - 1]);
  const progName = (p) => String(p).replace(/\s+\d{4}-\d{4}$/, "");
  const itemName = (row, k) => (row.name || "Assessment") + (row.count > 1 ? " " + (k + 1) : "");

  // ── tabs ──────────────────────────────────────────────────────────────────
  // This term's courses: the calendar's term, or, before its courses are here, the latest term
  // with a course still going. Courses with no term show while they're still going.
  function thisTerm() {
    const d = Store.derived(), cs = Store.data.courses, now = OTUSuite.termOf();
    if (cs.some((c) => c.term === now)) return now;
    return cs.filter((c) => c.term && !d.res[c.id].complete).map((c) => c.term).sort().pop() || "";
  }
  function tabCourses() {
    const d = Store.derived(), t = thisTerm();
    return Store.data.courses.filter((c) => (c.term ? c.term === t : !d.res[c.id].complete));
  }
  function renderTabs(nav, route) {
    const link = (label, href, on) => h("a", { href, "aria-current": on ? "page" : null }, label);
    const list = tabCourses();
    // an earlier course opened from the Overview gets a tab while it's open
    const open = route.name === "course" && Store.data.courses.find((c) => c.id === route.id);
    if (open && !list.includes(open)) list.push(open);
    nav.replaceChildren(link("Overview", "#/overview", route.name === "overview"),
      ...(OTUSuite.readPrereqFlow() ? [link("Program", "#/program", route.name === "program")] : []),
      ...list.map((c) => link(h("span", { class: c.code ? "code" : "", text: courseName(c) }), "#/course/" + c.id, open === c)),
      ...(Store.data.courses.length ? [button("Add a course", () => Dialogs.course(null), "", { id: "tabAdd" })] : []));
    const cur = nav.querySelector("[aria-current]");
    if (cur && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = cur.offsetLeft - 120;
  }

  // ── the answer and its ruler ──────────────────────────────────────────────
  // One component for the life of the page: parts move instead of being redrawn, so the needle
  // and the spaces slide, and a press that started before a mark was saved still lands.
  function rulerBox(course, onChange) {
    const say = h("p"), big = h("strong"), tail = h("p", { class: "say" }), sub = h("p", { class: "sub" });
    const hang = h("div", { class: "hang", "aria-hidden": "true" }, say, big, tail, sub);
    const heard = h("p", { class: "sr", "aria-live": "polite", id: "answer" });
    const num = h("div", { class: "num" }, hang, heard);
    const ticks = s("svg", { class: "ticks", "aria-hidden": "true" });
    const bands = new Map();
    for (const b of GT.SCALE.slice().reverse()) {
      if (b.points === 0) { bands.set("F", h("div", { class: "band f", text: "F", "aria-hidden": "true" })); continue; }
      bands.set(b.letter, h("button", { type: "button", class: "band", role: "radio", id: "band" + b.letter, onclick: () => choose(b.letter), onkeydown: keys }, showLetter(b.letter)));
    }
    const needle = h("div", { class: "needle" });
    const rule = h("div", { class: "rule", role: "radiogroup", "aria-label": "Letter to aim for" }, ticks, ...bands.values(), needle);
    const needs = h("div", { class: "needs", "aria-hidden": "true" });

    const floorTxt = h("span"), onRest = h("span", { class: "as" }, "Assumes your other work left goes the same. ", button("Change", () => setAssume(true), "q", { id: "asChange", "aria-label": "Change what’s assumed on your other work left" }));
    const asIn = h("input", { class: "f", id: "asIn", type: "text", inputmode: "decimal", autocomplete: "off", "aria-label": "Mark assumed on your other work left, %" });
    const asTail = h("span"), asErr = h("span", { class: "bad" });
    const typed = h("span", { class: "as" }, "Assumes ", asIn, asTail, " ", button("Use your mark so far", () => { App.change("Assumes your mark so far again.", () => { course.assume = null; }); editing = false; App.redraw("#asChange"); }, "q"), " ", asErr);
    let editing = false;
    function setAssume(focus) { editing = true; onChange(); if (focus) { asIn.focus(); asIn.select(); } }
    asIn.addEventListener("change", () => {
      const v = GT.parseMark(asIn.value);
      if (v.value === undefined || v.value > 100) { asErr.textContent = "Use a percentage from 0 to 100."; asIn.setAttribute("aria-invalid", "true"); return; }
      asErr.textContent = ""; asIn.removeAttribute("aria-invalid");
      if (v.value === course.assume) return;
      App.change(`Your other work left is assumed at ${plain(v.value)}%.`, () => { course.assume = v.value; });
    });
    asIn.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); asIn.blur(); asIn.focus(); } });

    const rows = GT.SCALE.filter((b) => b.points > 0).map((b) => {
      const need = h("td", { class: "r" });
      const tr = h("tr", {}, h("td", {}, button(h("b", { text: showLetter(b.letter) }), () => choose(b.letter), "q", { id: "list" + b.letter, "aria-label": "Aim for " + sayLetter(b.letter) })), h("td", { class: "r", text: pts(b.points) + " points" }), need);
      return { letter: b.letter, tr, need };
    });
    const all = h("details", { class: "all" }, h("summary", { id: "allSum", text: "Every letter as a list" }), h("table", {}, h("tbody", {}, rows.map((r) => r.tr))));
    const line = h("p", {}, floorTxt, onRest, typed);
    const under = h("div", { class: "under" }, line, all);
    const body = h("div", {}, rule, needs, under);
    const el = h("section", { class: "ans", "aria-label": "What you need" }, num, body);

    function choose(l) {
      App.quiet(() => { course.aim = l; });
      onChange();
    }
    function keys(e) {
      const d = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[e.key];
      const shown = [...bands.values()].filter((b) => b.tagName === "BUTTON" && !b.hidden);
      const i = shown.indexOf(e.currentTarget);
      const n = d ? shown[i + d] : e.key === "Home" ? shown[0] : e.key === "End" ? shown[shown.length - 1] : null;
      if (!d && !n) return;
      e.preventDefault();
      if (n) { n.click(); n.focus({ preventScroll: true }); }
    }
    const put = (e, x) => { e.style.setProperty("left", x + "%"); };

    // a statement in the answer's place, with no ruler
    function still(a, b, c, o = {}) {
      num.className = "num still" + (o.stop ? " stop" : "") + (o.pen ? " pen" : "");
      hang.className = "hang";
      say.textContent = a; big.textContent = b; tail.textContent = c; sub.textContent = o.sub || "";
      say.hidden = !a; big.hidden = !b; tail.hidden = !c; sub.hidden = !o.sub;
      heard.textContent = [a, b, c, o.sub].filter(Boolean).join(" ");
      body.hidden = true;
    }

    function update(r, ft) {
      if (r.overweight && !r.entered) { still("", `Your weights add up to ${plain(r.totalW)}%. Take ${plain(r.totalW - 100)}% off and your mark will show`, "", { stop: true }); return null; }
      if (r.failed.length && !r.entered) {
        const f = r.failed[0];
        still("", `You can’t pass this course: ${f.name ? (/^(the|my)\b/i.test(f.name) ? "" : "the ") + f.name.toLowerCase() : "an assessment"} needed ${plain(f.mustPass)}% and you have ${f2(f.average)}%`, "", { stop: true, pen: true });
        return null;
      }
      if (r.complete) {
        const sub = r.entered ? "Typed by you." : "";
        if (!r.letter) still("", "Waiting for your final grade", "", { stop: true });
        else if (r.percent !== null) still("You finished with", mark(r.percent) + "%", `${an(r.letter)} ${showLetter(r.letter)}`, { sub });
        else still(`You finished with ${an(r.letter)}`, showLetter(r.letter), "", { sub });
        return null;
      }
      const ru = GT.ruler(ft);
      if (!ru) { still("", course.rows.length ? "" : "What’s in this course?", "", { stop: true }); return null; }
      body.hidden = false;
      const ph = phone.matches, l = GT.aim(r, course.aim), t = ft.targets.find((x) => x.letter === l);
      const where = ft.on === "final" ? "the final" : "the work left";
      const out = ru.out.includes(l), need = out ? 100 : GT.roundUp(t.needed), sure = !out && need <= 0;
      const X = (v) => ((v - ru.start) / (100 - ru.start)) * 100;
      const at = Math.max(0, X(need));

      // the words and the number
      const keep = l === r.letter;
      num.className = "num" + (out || sure ? " word" : "");
      say.hidden = big.hidden = tail.hidden = false; sub.hidden = true;
      if (sure) { say.textContent = "You have"; big.textContent = `At least ${an(ru.least)} ${showLetter(ru.least)}`; tail.textContent = `whatever you get on ${where}`; }
      else {
        say.textContent = `${keep && !out ? "To keep your" : "To finish with " + an(l)} ${showLetter(l)} you need`;
        if (out) { big.textContent = "Out of reach"; tail.textContent = `100% on ${where} makes ${mark(ft.best)}%`; }
        else { big.replaceChildren(f2(need), h("small", { text: "%" })); tail.textContent = `on ${where}${t.byFloor && ft.on === "final" ? ", its pass mark" : ""}`; }
      }
      heard.textContent = out ? `To finish with ${an(l)} ${sayLetter(l)}: out of reach. ${tail.textContent}.` : sure ? `You have at least ${an(ru.least)} ${sayLetter(ru.least)} ${tail.textContent}.`
        : `To ${keep ? "keep your" : "finish with " + an(l)} ${sayLetter(l)} you need ${f2(need)} percent ${tail.textContent}.`;
      const left = !out && at < 62;
      hang.className = "hang" + (left ? "" : " end");
      hang.style.setProperty("left", left ? at + "%" : "auto");
      hang.style.setProperty("right", left ? "auto" : (out ? 0 : 100 - at) + "%");
      needle.hidden = out;
      put(needle, at);

      // ticks, numbered at each ten
      const marks = [];
      for (let v = ru.start; v <= 100; v++) {
        const x = X(v) + "%", ten = v % 10 === 0;
        if (!ph || ru.start >= 20 || v % 5 === 0) marks.push(s("line", { class: ten ? "ten" : null, x1: x, x2: x, y1: 0, y2: ten ? 20 : v % 5 === 0 ? 14 : 8 }));
        if (ten && v > ru.start && v < 100 && (out || Math.abs(v - need) > (ph ? 4 : 1.6) * ((100 - ru.start) / 60))) marks.push(s("text", { x, y: 36 }, v));
      }
      ticks.replaceChildren(...marks);

      // the spaces
      const by = new Map(ru.spaces.map((x) => [x.letter, x]));
      const shown = ru.spaces.filter((x) => x.letter !== "F");
      const stop = by.has(l) ? l : shown.length ? shown[out ? shown.length - 1 : 0].letter : null;
      for (const [letter, b] of bands) {
        const sp = by.get(letter);
        b.hidden = !sp;
        if (!sp) continue;
        const a = Math.max(0, X(sp.from)), w = X(sp.to) - a;
        put(b, a);
        b.style.setProperty("width", w + "%");
        b.classList.toggle("first", sp === ru.spaces[0]);
        b.classList.toggle("slim", ph && w < 9);
        if (letter === "F") continue;
        b.setAttribute("aria-checked", String(letter === l));
        b.setAttribute("aria-label", `${sayLetter(letter)}, needs ${f2(sp.from)} percent`);
        b.tabIndex = letter === stop ? 0 : -1;
      }
      // the marks they start at: not the answer's, not one on a printed ten, and not two that touch
      let last = -99;
      needs.replaceChildren(...ru.spaces.filter((sp) => {
        if (sp.letter === "F" || sp.letter === l || sp.from <= ru.start || sp.from % 10 === 0) return false;
        const x = X(sp.from);
        if (x - last < (ph ? 12.5 : 4.2)) return false;
        last = x;
        return true;
      }).map((sp) => { const x = X(sp.from); return h("span", { class: x < 4 ? "l" : x > (ph ? 90 : 96) ? "r2" : "", text: f2(sp.from), vars: { left: x + "%" } }); }));

      // the line under it
      const bits = [];
      if (ru.least && !sure) {
        if (ru.sure) bits.push(`You have at least ${an(ru.least)} ${showLetter(ru.least)}.`);
        else if (ft.floor && ft.on === "final") bits.push(`Pass the final and you have at least ${an(ru.least)} ${showLetter(ru.least)}.`);
      }
      if (ru.out.length && ru.out.length < 9) bits.push(`Out of reach: ${ru.out.map(showLetter).join(", ")}.`);
      if (ft.on !== "final" && r.missing > 0) bits.push("One average across everything left, until you add the final.");
      floorTxt.textContent = bits.length ? bits.join(" ") + " " : "";
      const other = ft.othersWeight > 0 && r.current !== null;
      const own = course.assume !== null || (editing && other);
      onRest.hidden = own || !other;
      typed.hidden = !own;
      asTail.textContent = ` % on ${ft.on === "final" ? "your other work left" : "the work left"}.`;
      if (document.activeElement !== asIn) { asIn.value = plain(course.assume !== null ? course.assume : r.assume || 0); asErr.textContent = ""; asIn.removeAttribute("aria-invalid"); }

      // every letter, as a list
      for (const row of rows) {
        const q = ft.targets.find((x) => x.letter === row.letter), v = q.needed === null ? 101 : GT.roundUp(q.needed);
        row.need.textContent = ru.out.includes(row.letter) ? "Out of reach" : v <= 0 ? "You have it" : f2(v) + "%" + (q.byFloor ? ", pass mark" : "");
        row.tr.setAttribute("aria-current", String(row.letter === l));
      }
      return { text: `On ${where}, for ${an(l)} ${showLetter(l)}`, value: out ? "Out of reach" : sure ? "You have it" : f2(need) + "%" };
    }
    return { el, update, rule, body };
  }

  // ── a course ──────────────────────────────────────────────────────────────
  function course(course) {
    const title = h("h1", { class: "page-title", tabindex: "-1" }, ...(course.title ? [course.code ? sr(course.code + ", ") : null, course.title] : [h("span", { class: course.code ? "code" : "", text: courseName(course) })]));
    const head = h("div", { class: "hd" }, title, button("Edit course", () => Dialogs.course(course), "q", { id: "editCourse" }));
    const mini = h("div", { class: "mini", "aria-hidden": "true", hidden: true }, h("span"), h("b"));
    const ruler = rulerBox(course, () => update());
    const numbers = h("dl", { class: "four" });

    // ─ quick entry, on a phone
    const qSel = h("select", { class: "f", id: "qs" });
    const qIn = h("input", { class: "f", id: "qm", "aria-label": "Mark", type: "text", inputmode: "decimal", autocomplete: "off", placeholder: "17/20" });
    const quick = h("form", { class: "quick", novalidate: true, onsubmit: (e) => {
      e.preventDefault();
      if (!qIn.value.trim()) { qIn.focus(); return; }
      const [id, k] = qSel.value.split("|"), row = course.rows.find((x) => x.id === id);
      const v = qIn.value;
      qIn.value = "";
      if (row) setMark(row, +k, v);
    } }, h("label", {}, "Got a mark back?", qSel), h("label", {}, qIn), h("button", { class: "b go", type: "submit" }, "Add"));
    const nums = h("div", { class: "nums" }, quick, numbers);

    // ─ the mark book
    const tbody = h("tbody"), avgHead = h("th", { scope: "col", class: "r" });
    const table = h("table", { class: "book" }, h("thead", {}, h("tr", {}, h("th", { scope: "col", text: "Assessment" }), h("th", { scope: "col", class: "r", text: "Weight, %" }), h("th", { scope: "col", text: "Marks" }), avgHead, h("th", { scope: "col", class: "r", text: "Earned, %" }))), tbody);
    const typedNote = h("p", { class: "note" }, "You typed this course’s final grade, so the marks below don’t change it. ", button("Use the marks", () => App.change("The marks decide the grade again.", () => { course.finalDraft = course.final; course.final = null; }, "#editCourse"), "q", { id: "useMarks" }));
    const acts = h("div", { class: "acts under2" }, button("Add an assessment or bonus", () => Dialogs.row(course, null), "b", { id: "addRow" }), button("Edit the outline", () => Dialogs.outline(course), "q", { id: "editOutline" }));
    const fix = outlineBox(course);

    // ─ saving a mark
    const label = (row, k, v) => `${itemName(row, k)}: ${v === "" ? "cleared" : v === "ex" ? "excused" : v}.`;
    const tidy = (v) => { const t = String(v).trim(); return /^(ex|exc|excused|exempt)$/i.test(t) ? "ex" : t; };
    function setMark(row, k, text) {
      const v = tidy(text);
      if ((row.marks[k] || "") === v) return;
      App.change(label(row, k, v), () => { while (row.marks.length <= k) row.marks.push(""); row.marks[k] = v; });
    }
    function paste(row, k, list) {
      App.change(`${list.length} marks pasted into ${row.name || "the assessment"}.`, () => list.forEach((m, n) => { if (k + n < row.count) { while (row.marks.length <= k + n) row.marks.push(""); row.marks[k + n] = tidy(m); } }));
    }
    const cells = () => [...tbody.querySelectorAll(".cell[data-k]")];
    function nextEmpty(from) {
      const list = cells(), i = list.indexOf(from), after = list.slice(i + 1);
      const n = after.find((c) => !c.value.trim()) || list.slice(0, Math.max(0, i)).find((c) => !c.value.trim()) || after[0] || document.getElementById("addRow");
      if (n) n.focus();
    }
    function cellKeys(e) {
      const c = e.currentTarget, list = cells();
      if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
      if (e.key === "Enter") { e.preventDefault(); nextEmpty(c); return; }
      const edge = (x) => c.selectionStart === c.selectionEnd && c.selectionStart === x, i = list.indexOf(c);
      let n = null;
      if (e.key === "ArrowRight" && edge(c.value.length)) n = list[i + 1];
      else if (e.key === "ArrowLeft" && edge(0)) n = list[i - 1];
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        const rows = refs.map((x) => x.cells), at = rows.findIndex((x) => x.includes(c)), to = rows[at + (e.key === "ArrowDown" ? 1 : -1)];
        if (to) n = to[Math.min(rows[at].indexOf(c), to.length - 1)];
      } else return;
      if (n) { e.preventDefault(); n.focus(); n.select(); }
    }

    let refs = [];
    function buildRow(row) {
      const name = button(row.name || "Assessment", () => Dialogs.row(course, row), "link grab", { id: "n-" + row.id, "aria-label": `${row.name || "Assessment"}, edit and options` });
      const rule = h("small");
      const wText = h("span"), wIn = h("input", { class: "cell w", id: "w-" + row.id, type: "text", inputmode: "decimal", autocomplete: "off", placeholder: " ", "aria-label": `Weight of ${row.name || "the assessment"}, %` });
      const wErr = h("div", { class: "err", id: "we-" + row.id, role: "alert", hidden: true });
      wIn.addEventListener("change", () => {
        const m = /^(\d+(?:\.\d+)?|\.\d+)\s*%?$/.exec(wIn.value.trim());
        if (!m) { wIn.setAttribute("aria-invalid", "true"); wIn.setAttribute("aria-describedby", wErr.id); wErr.textContent = `“${wIn.value.trim()}” isn’t a weight, so it’s still ${plain(row.weight)}%. Use a number such as 10.`; wErr.hidden = false; return; }
        if (+m[1] !== row.weight) App.change(`${row.name || "The assessment"} is ${plain(m[1])}% now.`, () => { const was = row.weight; row.weight = +m[1]; if (row.ranks) row.ranks = was > 0 ? row.ranks.map((x) => +((x * row.weight) / was).toFixed(4)) : null; });
        else update();
      });
      const list = Array.from({ length: row.count }, (_, k) => {
        const c = h("input", { class: "cell", id: `m-${row.id}-${k}`, "data-k": String(k), type: "text", inputmode: "decimal", autocomplete: "off", spellcheck: "false", placeholder: " ", onkeydown: cellKeys,
          oninput: () => { c.dataset.typing = ""; },
          onchange: () => MarkBar.settle(c, () => { delete c.dataset.typing; setMark(row, k, MarkBar.combine(c, c.value)); }),
          onfocus: () => MarkBar.show(c, { name: itemName(row, k), last: lastOutOf(row), save: (v) => setMark(row, k, v), next: () => nextEmpty(c) }),
          onpaste: (e) => {
            const t = e.clipboardData.getData("text").trim().replace(/\s*\/\s*/g, "/").split(/[\s,;]+/).filter(Boolean);
            if (t.length < 2) return;
            e.preventDefault();
            paste(row, k, t);
          } });
        c.setAttribute("aria-label", itemName(row, k));
        return c;
      });
      const err = h("div", { class: "err", id: "e-" + row.id, role: "alert", hidden: true }), note = h("p", { class: "note", hidden: true });
      const avg = h("td", { class: "r av" }), earned = h("td", { class: "r wd" });
      const tr = h("tr", { "data-row": row.id }, h("td", { class: "nm" }, name, rule), h("td", { class: "r wt" }, wText, wIn), h("td", { class: "mk" }, h("div", { class: "cells" }, list), err, note, wErr), avg, earned);
      App.dragRows(name, tr, course, row);

      function up(st, r) {
        const open = r.overweight && !row.isBonus;
        tr.className = (st.marks.length ? "has" : "") + (open ? " open" : "");
        wText.hidden = open; wIn.hidden = !open;
        wText.replaceChildren(plain(st.weight || row.weight), h("span", { class: "pct", text: "%" }));
        if (open && document.activeElement !== wIn) { wIn.value = plain(st.weight || row.weight); wIn.removeAttribute("aria-invalid"); wErr.hidden = true; }
        if (!open) wErr.hidden = true;
        const of = row.count - st.excused, why = [];
        if (of - st.keep > 0) why.push(`Best ${st.keep} of ${of}`);
        if (row.ranks && row.ranks.length === st.keep) why.push(`The best counts ${plain(row.ranks[0])}%, then ${row.ranks.slice(1).map(plain).join(", ")}%`);
        if (row.isFinal && !/final/i.test(row.name)) why.push("The final");
        if (row.mustPass !== null) why.push(`Must pass at ${plain(row.mustPass)}%`);
        if (row.isBonus) why.push("Extra credit, on top of the 100%");
        rule.textContent = why.join(". ");
        rule.hidden = !why.length;
        const bad = new Map(st.errors.map((e) => [e.item, e]));
        list.forEach((c, k) => {
          const v = row.marks[k] || "";
          const t = v === "ex" ? "excused" : v;
          if (c.dataset.typing === undefined && c.value !== t) c.value = t; // never over a mark being typed
          c.classList.toggle("ex", v === "ex");
          c.classList.toggle("long", v.length > 6);
          if (bad.has(k)) { c.setAttribute("aria-invalid", "true"); c.setAttribute("aria-describedby", err.id); } else { c.removeAttribute("aria-invalid"); c.removeAttribute("aria-describedby"); }
        });
        const e = st.errors[0];
        err.hidden = !e;
        err.replaceChildren(...(e ? [h("span", { text: (st.errors.length > 1 ? itemName(row, e.item) + ": " : "") + e.error }), e.fix ? button(`Use ${e.fix}`, () => { setMark(row, e.item, e.fix); list[e.item].focus(); }, "b") : null].filter(Boolean) : []));
        note.hidden = !st.extra.length;
        note.textContent = st.extra.length ? "Over 100, counted as extra credit" : "";
        avg.replaceChildren(...(st.average === null || row.count < 2 ? [] : [h("span", { class: "pct", text: "Average " }), f2(st.average), h("span", { class: "pct", text: "%" })]));
        earned.replaceChildren(...(st.marks.length ? [h("span", { class: "fin", text: f2(st.earned) }), h("span", { class: "pct", text: ` of ${plain(st.weight)}%` })] : [sr(st.excused === row.count ? "Excused" : "No mark yet")]));
      }
      return { row, cells: list, tr, up };
    }
    // "out of" for the next mark in a row: the last score's
    const lastOutOf = (row) => { for (let k = row.marks.length - 1; k >= 0; k--) { const m = /\/\s*(\d+(?:\.\d+)?)/.exec(row.marks[k] || ""); if (m) return m[1]; } return ""; };

    function bonusRow() {
      return h("tr", { class: "has" }, h("td", { class: "nm" }, button("Bonus", () => Dialogs.bonus(course), "link", { id: "flatBonus", "aria-label": "Bonus on the course mark, edit" }), h("small", { text: "Added to the course mark" })), h("td", { class: "r wt" }), h("td", { class: "mk" }), h("td", { class: "r av" }), h("td", { class: "r wd" }, h("span", { class: "fin", text: f2(course.bonus) }), h("span", { class: "pct", text: "%" })));
    }

    refs = course.rows.map(buildRow);
    tbody.append(...refs.map((x) => x.tr), ...(course.bonus ? [bonusRow()] : []));

    function update() {
      const r = Store.derived().res[course.id], ft = GT.finalTargets(course, { round: round() });
      const bar = ruler.update(r, ft);
      mini.hidden = true;
      el.dataset.bar = bar ? "on" : "";
      if (bar) { mini.firstChild.textContent = bar.text; mini.lastChild.textContent = bar.value; }

      // mark so far, projected with its letter, and how much is still open
      const put = (dt, ...dd) => h("div", {}, h("dt", { text: dt }), h("dd", {}, dd));
      const list = [];
      const pc = (v) => mark(v) + "%";
      if (!r.complete && !r.overweight && r.current !== null) {
        const same = mark(r.projected) === mark(r.current), letter = r.letter ? grade(r.letter, false) : null;
        list.push(put("Mark so far", pc(r.current), same ? letter : null));
        if (!same) list.push(put("Projected", est(pc(r.projected)), letter));
        if (round() && !r.failed.length) { const near = Math.round(r.projected); if (near !== +mark(r.projected)) list[list.length - 1].append(h("dd", { class: "why", text: `Rounded to ${near}% for its letter` })); }
        if (!r.failed.length) list.push(put("Can still end between", `${f2(r.secured)} and ${pc(r.maximum)}`));
      } else if (r.complete && !r.entered && r.failed.length) list.push(put("Final mark", pc(r.percent), grade("F", true)));
      else if (r.complete && !r.entered && round() && Math.round(r.percent) !== +mark(r.percent)) list.push(put("Rounded for its letter", `${Math.round(r.percent)}%`));
      numbers.replaceChildren(...list);

      // the next mark to come, on a phone
      const empty = course.rows.flatMap((row) => Array.from({ length: row.count }, (_, k) => [row, k]).filter(([, k]) => !(row.marks[k] || "").trim())).sort((a, b) => a[0].isFinal - b[0].isFinal);
      const was = qSel.value;
      qSel.replaceChildren(...empty.map(([row, k]) => h("option", { value: `${row.id}|${k}`, text: itemName(row, k) })));
      if (empty.some(([row, k]) => `${row.id}|${k}` === was)) qSel.value = was;
      quick.hidden = !empty.length || r.entered || r.overweight;
      nums.hidden = quick.hidden && !list.length;

      refs.forEach((ref, i) => ref.up(r.rows[i], r));
      avgHead.textContent = r.rows.some((x, i) => x.average !== null && course.rows[i].count > 1) ? "Average, %" : "";
      table.hidden = !course.rows.length && !course.bonus;
      typedNote.hidden = !r.entered || !course.rows.length;
      acts.hidden = !course.rows.length;
      fix.el.hidden = r.entered || r.overweight || (r.weightsOk && course.rows.length > 0);
      fix.update(r);
    }
    qIn.addEventListener("focus", () => { const [id, k] = qSel.value.split("|"), row = course.rows.find((x) => x.id === id); if (row) MarkBar.show(qIn, { name: itemName(row, +k), last: lastOutOf(row), save: (v) => { qIn.value = v; }, next: null }); });

    const skip = button("Skip to marks", () => { const c = cells(); const n = c.find((x) => !x.value.trim()) || c[0]; if (n) n.focus(); }, "b mskip", { id: "skipMarks", hidden: !course.rows.length });
    const el = h("div", { class: "course" }, mini, skip, head, ruler.el, nums, typedNote, table, acts, fix.el);
    update();
    const onScroll = () => { mini.hidden = !el.dataset.bar || ruler.rule.getBoundingClientRect().bottom >= 0; };
    return { el, update, onScroll, title: courseName(course) };
  }

  // ── adding what's missing, as lines of text ───────────────────────────────
  const SPLITS = [
    { label: "Assignments 30, Midterm 30, Final 40", text: "Assignments, 30, 4\nMidterm, 30\nFinal, 40, final" },
    { label: "Labs 20, Quizzes 10, Midterm 30, Final 40", text: "Labs, 20, 5\nQuizzes, 10, 5\nMidterm, 30\nFinal, 40, final" },
  ];
  const isFinalName = (n) => /^(the )?final( exam| examination)?$/i.test(n.trim());
  // the line under an outline: what the weights make
  function sumLine(total) {
    const off = +(total - 100).toFixed(2);
    return [h("b", { text: plain(total) + "%" }), Math.abs(off) < 0.05 ? ", that adds up" : off > 0 ? `, take ${plain(off)}% off` : `, ${plain(-off)}% still to find`];
  }
  function outlineBox(course) {
    let base = 0;
    const head = h("label", { for: "ol" }), note = h("p", { text: "One line each: name, weight, how many" });
    const area = h("textarea", { class: "f", id: "ol", spellcheck: "false", placeholder: "Labs, 20, 8\nAssignments, 15, 5\nFinal exam, 35", "aria-describedby": "olsum" });
    const sum = h("p", { id: "olsum", "aria-live": "polite" });
    const add = button("Add these", () => {
      const o = GT.parseOutline(area.value);
      if (!o.rows.length || o.error) { sum.replaceChildren(h("span", { class: "bad", text: o.error || "Type a line first, such as Labs, 20, 8." })); area.focus(); return; }
      addRows(o.rows);
    }, "b go", { id: "oladd" });
    const split = button("Start from a common split", () => SuiteUI.menu(split, SPLITS.map((x) => ({ label: x.label, run: () => {
      if (!course.rows.length) { addRows(GT.parseOutline(x.text).rows); return; }
      const have = new Set(course.rows.map((r) => r.name.trim().toLowerCase()));
      area.value = x.text.split("\n").filter((l) => !have.has(l.split(",")[0].toLowerCase())).join("\n");
      live(); area.focus();
    } }))), "b", { id: "olsplit", "aria-haspopup": "menu", "aria-expanded": "false" });
    function addRows(rows) {
      App.change(`${rows.length} ${rows.length === 1 ? "assessment" : "assessments"} added.`, () => course.rows.push(...rows.map((r) => Store.newRow({ ...r, isFinal: r.isFinal || (!r.isBonus && isFinalName(r.name)), marks: Array(r.count).fill("") }))), "#skipMarks");
    }
    function live() {
      const o = GT.parseOutline(area.value);
      add.textContent = o.rows.length === 1 ? "Add this one" : o.rows.length ? `Add these ${o.rows.length}` : "Add these";
      if (!o.rows.length) sum.replaceChildren();
      else if (o.error) sum.replaceChildren(h("span", { text: o.error }));
      else sum.replaceChildren(...sumLine(base + o.total));
    }
    area.addEventListener("input", live);
    const excused = h("p", { hidden: true });
    const el = h("section", { class: "fix" }, h("h2", {}, head), excused, note, area, h("div", {}, sum, h("div", { class: "acts" }, add, split)));
    return { el, update: (r) => {
      base = r.totalW;
      head.textContent = course.rows.length ? `Add the other ${plain(r.missing)}% from your course outline` : "Add the assessments from your course outline";
      const gone = course.rows.filter((x, i) => !x.isBonus && r.rows[i].excused === x.count && x.weight > 0);
      excused.hidden = !gone.length;
      excused.textContent = gone.length ? `${listOf(gone.map((x) => x.name || "An assessment"))} ${gone.length > 1 ? "are" : "is"} excused, so ${gone.length > 1 ? "their" : "its"} ${plain(gone.reduce((a, x) => a + x.weight, 0))}% has to go somewhere else. Add it to another assessment’s weight.` : "";
      if (area.value) live();
    } };
  }

  // ── overview ──────────────────────────────────────────────────────────────
  function handovers() {
    const out = [], dismissed = Store.data.settings.dismissed;
    const line = (text, ...acts) => out.push(h("div", { class: "hand", role: "group" }, h("p", {}, text), h("div", { class: "acts" }, acts)));
    const sched = OTUSuite.readSchedule();
    for (const t of Object.keys(sched.terms).sort().reverse()) {
      const missing = sched.terms[t].courses.filter((c) => !Store.hasCourseTerm(t, c.code));
      const key = `cal:${t}:${missing.map((c) => c.code).sort().join(",")}`;
      if (!missing.length || dismissed.includes(key)) continue;
      line(`${OTUSuite.termLabel(t)} from OTU Calendar: ${missing.length} ${missing.length === 1 ? "course" : "courses"} you don’t have here`,
        button("Add these courses", () => App.addFromCalendar(t, missing), "b", { "aria-label": `Add these courses: ${missing.map((c) => c.code).join(", ")}` }), button("Not now", () => App.dismiss(key), "q"));
    }
    const pf = OTUSuite.readPrereqFlow();
    if (pf) {
      const missing = pf.completed.filter((code) => !Store.byCode(code).length), key = "pf:" + missing.join(",");
      if (missing.length && !dismissed.includes(key)) line(`Completed in PrereqFlow without a grade: ${missing.map(nbsp).join(", ")}`,
        button("Add grades", () => Dialogs.grades(missing, pf), "b"), button("Not now", () => App.dismiss(key), "q"));
    }
    return out.length ? h("section", { class: "hands", "aria-label": "From your other tools" }, out) : null;
  }

  function overview() {
    const courses = Store.data.courses, d = Store.derived();
    const page = h("div", { class: "overview" }, h("h1", { class: "sr page-title", tabindex: "-1", text: "Overview" }), handovers());
    if (!courses.length) {
      page.append(h("section", { class: "empty" }, h("h2", { text: "What do you need on the final?" }),
        h("p", { text: "Add a course, type your marks as they come back, and see the mark you need for each letter, and your cGPA." }),
        h("div", { class: "acts" }, button("Add a course", () => Dialogs.course(null), "b go", { id: "ovAdd" }), button("Open a backup", () => Dialogs.backup(), "b", { id: "ovOpen" }), button("Try the fictional sample", () => App.loadSample(), "q")),
        Object.keys(OTUSuite.readSchedule().terms).length ? null : h("p", { class: "why" }, "Put your schedule in ", h("a", { href: OTUSuite.PATHS.calendar }, "OTU Calendar"), " and its courses can be added here.")));
      return page;
    }

    const going = courses.some((c) => c.counts !== false && d.proj.counted.has(c.id) && !d.res[c.id].complete);
    const rnd = h("input", { type: "checkbox", id: "optRound", checked: round() || null, onchange: () => App.change(rnd.checked ? "Rounding is on." : "Rounding is off.", () => { Store.data.settings.round = rnd.checked; }, "#optRound") });
    page.append(h("div", { class: "gpa" },
      h("div", {}, h("p", { text: "cGPA" }), d.official.gpa === null ? h("strong", { class: "none", text: "Shows once a course is finished" }) : h("strong", { text: f2(d.official.gpa) })),
      going ? h("div", { class: "pr" }, h("p", { text: "If this term ends as it stands" }), h("strong", { class: "est", text: f2(d.proj.gpa) })) : null,
      h("label", { class: "chk rd" }, rnd, h("span", { text: "Round to a whole percent before the letter" }))));

    const now = thisTerm(), terms = [...new Set(courses.map((c) => c.term))].sort((a, b) => (b === now) - (a === now) || (a === "" ? 1 : b === "" ? -1 : b.localeCompare(a)));
    const finished = terms.filter((t) => t && courses.filter((c) => c.term === t).every((c) => d.res[c.id].complete));
    terms.forEach((t, i) => {
      page.append(termTable(t, courses.filter((c) => c.term === t), d, finished.length === 1 && finished[0] === t));
      if (i === 0) page.lastChild.append(h("div", { class: "acts under2" }, button("Add a course", () => Dialogs.course(null), "b", { id: "ovAdd" })));
    });
    page.append(h("div", { class: "acts under2" }, button("Save a backup", () => App.saveBackup(), "b", { id: "ovSave" }), button("Open a backup", () => Dialogs.backup(), "b", { id: "ovOpen" })));
    return page;
  }

  // why a row doesn't count the way it looks
  function reason(c, d) {
    const r = d.res[c.id];
    if (c.counts === false) return "Not in your cGPA: pass/fail or transfer credit";
    if (!r.complete) return "";
    const other = (test) => Store.data.courses.find((x) => x !== c && x.counts !== false && GT.courseKey(x) === GT.courseKey(c) && test(x));
    const better = d.standing.excluded[c.id] && Store.data.courses.find((x) => x.id === d.standing.excluded[c.id]);
    if (better) return `Not in your cGPA: the ${better.term ? termName(better.term) + " " : "other "}attempt counts`;
    const repeat = other((x) => !d.res[x.id].complete && !d.res[x.id].overweight);
    return repeat ? `Counts until the ${repeat.term && repeat.term !== c.term ? termName(repeat.term) + " " : ""}repeat is finished, then the better attempt does.` : "";
  }

  function termTable(t, list, d, only) {
    const going = list.some((c) => !d.res[c.id].complete);
    const tg = (going ? d.proj : d.official).byTerm[t];
    const anyProj = list.some((c) => c.counts !== false && !d.res[c.id].complete && d.res[c.id].letter);
    const rows = list.map((c) => {
      const r = d.res[c.id], why = reason(c, d), ft = !r.complete && GT.finalTargets(c, { round: round() });
      let need = null, tail = "";
      if (ft && r.letter && !r.failed.length) {
        const l = GT.aim(r, null), x = ft.targets.find((y) => y.letter === l), v = x.needed === null ? 101 : GT.roundUp(x.needed);
        const on = ft.on === "final" ? "on the final" : "on the work left", bits = [];
        if (ft.on !== "final") bits.push("on all the work left");
        if (l !== r.letter) bits.push(`for ${an(l)} ${showLetter(l)}`);
        tail = bits.join(", ");
        need = v > 100 ? [h("span", { class: "pct", text: on + ": " }), h("b", { text: "Out of reach" })] : v <= 0 ? [h("span", { class: "pct", text: on + ": " }), h("b", { text: "Nothing" })] : [h("span", { class: "pct", text: "Needs " }), h("b", { text: f2(v) }), h("span", { class: "pct", text: `% ${on}${l !== r.letter ? ` for ${an(l)} ${showLetter(l)}` : ""}` })];
      }
      const says = r.overweight ? `Weights add up to ${plain(r.totalW)}%` : r.failed.length && !r.complete ? "Can’t be passed: below a pass mark" : why;
      return h("tr", {},
        h("td", { class: "nm" }, h("a", { class: "link" + (c.code ? " code" : ""), href: "#/course/" + c.id, text: courseName(c) }), c.code && c.title ? h("small", { text: c.title }) : null),
        h("td", { class: "r mkk" }, r.percent === null || r.percent === undefined || (!r.letter && !r.complete) ? sr(r.entered ? "No percent typed" : "No mark yet") : r.complete ? h("span", { class: "fin", text: mark(r.percent) }) : est(mark(r.percent))),
        h("td", { class: "lt" }, r.letter ? grade(r.letter, r.complete) : null),
        h("td", { class: "r pt" }, r.letter ? [r.complete ? pts(r.points) : est(pts(r.points)), h("span", { class: "pct", text: " points" })] : null),
        ...(going && !says ? [h("td", { class: "r nf" }, need), h("td", { class: "ex2", text: tail })] : [h("td", { class: "fn", colspan: "2", text: says })]));
    });
    const th = (text, cls) => h("th", { scope: "col", class: cls || null, text });
    const id = "t-" + (t || "none");
    return h("section", { class: "term", "aria-labelledby": id },
      h("h2", { id }, termName(t), tg && tg.gpa !== null && !only && t ? h("span", {}, anyProj ? "Term GPA so far " : "Term GPA ", anyProj ? est(f2(tg.gpa)) : f2(tg.gpa)) : null),
      h("table", { class: "rec" },
        h("thead", {}, h("tr", {}, th("Course"), th(going ? "Projected, %" : "Mark, %", "r"), th(going ? "Letter so far" : "Letter", "lt"), th("Points", "r"), going ? th("Needed on the final to keep it, %", "r") : h("td"), h("td"))),
        h("tbody", {}, rows)));
  }

  // ── program ───────────────────────────────────────────────────────────────
  const semLabel = (n) => (n > 0 ? `Year ${Math.ceil(n / 2)} Sem ${((n - 1) % 2) + 1}` : "Other courses");

  function program() {
    const pf = OTUSuite.readPrereqFlow();
    if (!pf) return h("div", { class: "empty" }, h("h1", { class: "page-title", tabindex: "-1", text: "Program" }), h("p", { text: "This page lists your program’s courses from PrereqFlow. Nothing is saved there yet." }), h("a", { class: "b go", href: OTUSuite.PATHS.prereqflow }, "Open PrereqFlow"));
    const d = Store.derived(), st = Store.data.settings;
    let prog = st.program || pf.program || pf.programs[0] || "";
    if (pf.programs.length && !pf.programs.includes(prog)) prog = pf.program && pf.programs.includes(pf.program) ? pf.program : pf.programs[0];
    const semIn = (c) => +(c.semesters && c.semesters[prog]) || c.semester || 0;
    const list = pf.courses.filter((c) => !pf.programs.length || !prog || c.programs.includes(prog));

    const pick = h("button", { type: "button", class: "pick", id: "pgPick", "aria-haspopup": "menu", "aria-expanded": "false", onclick: () => SuiteUI.menu(pick, pf.programs.map((p) => ({ label: progName(p), checked: p === prog, run: () => { App.quiet(() => { st.program = p; }); App.render({ focus: "#pgPick" }); } })), { start: true }) }, progName(prog) || "Your program", icon("down"));
    const page = h("div", { class: "program" }, h("div", { class: "hd" }, h("h1", { class: "page-title", tabindex: "-1" }, pf.programs.length > 1 ? pick : progName(prog) || "Your program")));

    // elective slots nothing has been chosen for
    const slots = new Map();
    for (const n of pf.slots[prog] || []) slots.set(n, (slots.get(n) || 0) + 1);
    for (const c of list) if (c.electiveIn.includes(prog)) { const n = semIn(c); if (slots.get(n)) slots.set(n, slots.get(n) - 1); }
    const open = [...slots.values()].reduce((a, b) => a + b, 0);

    // ─ the target
    const out = h("strong"), lead = h("p", { text: "Average needed on the courses left" });
    const target = h("input", { class: "f", id: "pgTarget", type: "text", inputmode: "decimal", autocomplete: "off", value: st.target === null ? "" : f2(st.target), "aria-describedby": "pgBad" });
    const bad = h("p", { class: "bad", id: "pgBad" });
    const how = h("p", { class: "how" });
    const fill = () => {
      const p = GT.programNeeds(Store.data.courses, list, open, pf.completed, st.target, { round: round() });
      const again = [...p.repeating.map((c) => `your ${nbsp(c)} repeat in place of its F`), ...p.failed.map((c) => `${nbsp(c)} again in place of its F`)];
      how.textContent = `Counts ${p.uneven ? "courses not started" : "every course"} as 3 credits${again.length ? `, and ${listOf(again)}` : ""}.`;
      out.className = ""; lead.hidden = out.hidden = how.hidden = st.target === null;
      if (st.target === null) return;
      if (p.needed === null) { out.className = "word"; out.textContent = "No courses left"; how.hidden = true; }
      else if (p.needed > 4.3 + 1e-9) { out.className = "word"; out.textContent = "Out of reach"; }
      else if (p.needed <= 0) { out.className = "word"; out.textContent = "You’re already there"; }
      else out.textContent = f2(GT.roundUp(p.needed));
    };
    target.addEventListener("change", () => {
      const t = target.value.trim(), v = t === "" ? null : /^\d+(\.\d+)?$/.test(t) ? +t : NaN;
      if (v !== null && !(v >= 0 && v <= 4.3)) { target.setAttribute("aria-invalid", "true"); bad.textContent = "Use a GPA from 0 to 4.30."; return; }
      target.removeAttribute("aria-invalid"); bad.textContent = "";
      if (v === st.target) return;
      App.change(v === null ? "Target cGPA cleared." : `Target cGPA is ${f2(v)}.`, () => { st.target = v; }, "#pgTarget");
    });
    target.addEventListener("keydown", (e) => { if (e.key === "Enter") { target.blur(); target.focus(); } });
    page.append(h("div", { class: "tgt" }, h("label", {}, "Target cGPA", target), h("div", { "aria-live": "polite" }, lead, out), how), bad);
    fill();

    // ─ the semesters
    const bySem = new Map();
    for (const c of list) { const n = semIn(c); if (!bySem.has(n)) bySem.set(n, []); bySem.get(n).push(c); }
    for (const [n, k] of slots) if (k > 0 && !bySem.has(n)) bySem.set(n, []);
    const last = Math.max(0, ...bySem.keys());
    for (let n = 1; n <= last; n++) if (!bySem.has(n)) bySem.set(n, []);
    const sems = [...bySem.keys()].sort((a, b) => (a === 0 ? 1 : b === 0 ? -1 : a - b));
    const item = (pc) => {
      const mine = Store.byCode(pc.code);
      const done = mine.find((c) => d.official.counted.has(c.id)) || mine.find((c) => d.res[c.id].complete && d.res[c.id].letter);
      const c = done || mine.find((x) => d.res[x.id].letter) || mine[0];
      const name = c ? h("a", { class: "link code", href: "#/course/" + c.id, text: pc.code }) : h("span", { class: "code", text: pc.code });
      const r = c && d.res[c.id];
      const state = r && r.letter ? grade(r.letter, r.complete, true)
        : pf.completed.includes(pc.code) ? button("Completed, no grade", () => (c ? Dialogs.course(c) : Dialogs.grades([pc.code], pf)), "q", { id: "g-" + pc.code.replace(/\W/g, ""), "aria-label": `${pc.code} is completed, no grade: add one` })
          : sr(c ? ", no mark yet" : ", not started");
      return h("li", {}, name, state);
    };
    page.append(h("div", { class: "years", vars: { "--cols": String(Math.max(1, Math.ceil(last / 2))) } }, sems.map((n) => h("section", { class: n ? "" : "other" }, h("h2", { text: semLabel(n) }),
      h("ul", {}, bySem.get(n).slice().sort((a, b) => a.electiveIn.includes(prog) - b.electiveIn.includes(prog) || a.code.localeCompare(b.code)).map(item), Array.from({ length: slots.get(n) || 0 }, () => h("li", {}, "Elective")))))));
    return page;
  }

  // ── saved marks that can't be read ────────────────────────────────────────
  function unreadable() {
    return h("section", { class: "empty" }, h("h1", { class: "page-title", tabindex: "-1", text: "Your saved marks are here, but this page can’t read them." }), h("p", { text: "Nothing has been deleted." }),
      h("div", { class: "acts" }, button("Save the file as it is", () => App.saveUnreadable(), "b go"), button("Try again", () => App.retryLoad(), "b"), button("Start fresh, and keep the old file", () => App.startFresh(), "b")));
  }

  return { renderTabs, overview, course, program, unreadable, thisTerm, tabCourses, termName, courseName, sumLine, isFinalName, plain, f2, pts, button, phone };
})();

/* The bar above a phone's keyboard. The number pad often has no slash, so a mark out of 20 takes
 * two fields: the mark, in its own place, and "out of" here, filled from the last mark in the row. */
const MarkBar = (function () {
  "use strict";
  const { h } = SuiteUI;
  const touch = matchMedia("(pointer: coarse) and (max-width: 760px)");
  let bar = null, field = null, opts = null, raw = "";

  // "17" out of 20 → "17/20", unless it can't be a score out of that: 85 out of 20 is a percentage
  function join(v, of) {
    const t = String(v).trim();
    if (!/^\d+(\.\d+)?$/.test(t) || !/^\d+(\.\d+)?$/.test(of) || !(+of > 0) || +t > +of * (GT.MOST / 100)) return t;
    return `${t}/${of}`;
  }
  const outOf = () => (bar ? bar.querySelector("#kbOf").value.trim() : "");
  // what the field means, with the bar's "out of"
  function combine(el, v) { return bar && field === el ? join(v, outOf()) : v; }
  // A mark is saved as its field is left, unless that's only to fill in "out of": then the two are
  // saved together, by the bar.
  function settle(el, save) {
    if (!bar || field !== el) { save(); return; }
    setTimeout(() => { if (!bar || field !== el || document.activeElement !== bar.querySelector("#kbOf")) save(); }, 0);
  }
  function paint() {
    if (!bar) return;
    const t = join(raw, outOf()), m = GT.parseMark(t);
    bar.querySelector("output").textContent = m.value === undefined || t === "" ? "" : `= ${m.value.toFixed(2)}%`;
  }
  function place() {
    const v = window.visualViewport;
    if (bar && v) bar.style.setProperty("bottom", Math.max(0, innerHeight - v.height - v.offsetTop) + "px");
  }
  function show(el, o) {
    if (!touch.matches) return;
    hide();
    field = el; opts = o; raw = /^\d+(\.\d+)?$/.test(el.value.trim()) ? el.value.trim() : "";
    const score = /^(\d+(?:\.\d+)?)\/(\d+(?:\.\d+)?)$/.exec(el.value.trim());
    if (score) raw = score[1];
    const of = h("input", { class: "f", id: "kbOf", type: "text", inputmode: "decimal", autocomplete: "off", value: score ? score[2] : el.value.trim() ? "" : o.last, oninput: paint,
      onblur: () => { if (raw && opts) { delete field.dataset.typing; opts.save(join(raw, outOf())); } } });
    const hold = (e) => e.preventDefault(); // pressing a button here keeps the keyboard up
    bar = h("div", { class: "keybar", role: "group", "aria-label": `${o.name}, mark options` }, h("label", {}, "out of", of), h("output", { for: el.id + " kbOf" }),
      h("button", { type: "button", class: "b", onpointerdown: hold, onclick: () => { const f = field, done = opts; f.value = ""; raw = ""; done.save("ex"); if (done.next) done.next(); else hide(); } }, "Excused"),
      o.next ? h("button", { type: "button", class: "b go", onpointerdown: hold, onclick: () => { const done = opts; if (document.activeElement === of) of.blur(); done.next(); } }, "Next") : null);
    document.body.append(bar);
    el.addEventListener("input", typed);
    paint(); place();
  }
  function typed() { raw = field.value.trim(); paint(); }
  function hide() { if (field) field.removeEventListener("input", typed); if (bar) bar.remove(); bar = field = opts = null; }
  addEventListener("focusout", () => setTimeout(() => { const a = document.activeElement; if (bar && a !== field && !bar.contains(a)) hide(); }, 0));
  if (window.visualViewport) { visualViewport.addEventListener("resize", place); visualViewport.addEventListener("scroll", place); }
  return { show, hide, combine, settle };
})();
