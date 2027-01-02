/* GPA Tools saved data: one localStorage entry, `gpatools.v1`, written on every change.
 * Reading never throws: bad or old storage is cleaned up field by field. Text that can't be
 * read at all stays where it is: `unreadable` holds it, nothing is written over it, and the
 * page asks what to do (startFresh() keeps the old text under `gpatools.v1.unreadable`).
 * After every save the summary other tools read is published with
 * OTUSuite.writeGrades. No grade maths here: that is GT's.
 *
 *   { version: 1, settings: { round, target, program, dismissed: [], last }, courses: [course] }
 *
 * A course is grades.js's, plus finalDraft (the typed-in final grade kept while the
 * course is in "From marks" mode) and assume (percent assumed on ungraded work), and
 * aim: the letter its answer is about, when the student chose one. settings.last is the id of the
 * last course opened.
 */
const Store = (function () {
  "use strict";
  const KEY = "gpatools.v1";
  const subs = new Set();
  let data = blank();
  let rev = 0, cache = null;
  let unreadable = null; // saved text that isn't ours to read: see startFresh()

  function blank() { return { version: 1, settings: { round: false, target: null, program: "", dismissed: [], last: "" }, courses: [] }; }
  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36).slice(-4);
  const isObj = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
  const num = (v, d = 0) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(+v) ? +v : d);
  const numOrNull = (v) => (v === null || v === undefined || v === "" ? null : isFinite(+v) ? +v : null);
  const text = (v) => (v === null || v === undefined ? "" : String(v));

  // ── cleaning ──────────────────────────────────────────────────────────────
  function cleanRow(r) {
    r = isObj(r) ? r : {};
    const mp = numOrNull(r.mustPass);
    return {
      id: text(r.id) || uid(),
      name: text(r.name),
      weight: Math.max(0, num(r.weight)),
      count: Math.min(60, Math.max(1, Math.floor(num(r.count, 1)))),
      marks: Array.isArray(r.marks) ? r.marks.slice(0, 200).map(text) : [],
      drop: Math.max(0, Math.floor(num(r.drop))),
      ranks: Array.isArray(r.ranks) ? r.ranks.slice(0, 60).map((x) => Math.max(0, num(x))) : null,
      isFinal: !!r.isFinal,
      mustPass: mp === null || mp <= 0 ? null : mp,
      isBonus: !!r.isBonus,
    };
  }
  function cleanFinal(f) {
    if (!isObj(f)) return null;
    return { letter: text(f.letter).trim(), percent: numOrNull(f.percent) };
  }
  function cleanCourse(c) {
    c = isObj(c) ? c : {};
    const term = text(c.term).trim();
    return {
      id: text(c.id) || uid(),
      code: text(c.code).trim(),
      title: text(c.title),
      term: /^\d{6}$/.test(term) ? term : "",
      credits: Math.max(0, num(c.credits, 3)),
      counts: c.counts !== false,
      final: cleanFinal(c.final),
      finalDraft: cleanFinal(c.finalDraft),
      bonus: num(c.bonus),
      assume: numOrNull(c.assume),
      aim: GT.band(c.aim) ? GT.band(c.aim).letter : null,
      rows: Array.isArray(c.rows) ? c.rows.slice(0, 60).map(cleanRow) : [],
    };
  }
  function clean(o) {
    const out = blank();
    if (!isObj(o)) return out;
    const s = isObj(o.settings) ? o.settings : {};
    out.settings.round = s.round === true;
    out.settings.target = numOrNull(s.target);
    out.settings.program = text(s.program);
    out.settings.dismissed = Array.isArray(s.dismissed) ? s.dismissed.map(text).slice(0, 100) : [];
    out.settings.last = text(s.last);
    const seen = new Set();
    for (const c of Array.isArray(o.courses) ? o.courses : []) {
      const k = cleanCourse(c);
      while (seen.has(k.id)) k.id = uid();
      seen.add(k.id);
      out.courses.push(k);
    }
    return out;
  }

  // ── storage ───────────────────────────────────────────────────────────────
  function read() {
    let raw = null;
    unreadable = null;
    try { raw = localStorage.getItem(KEY); } catch (e) { return blank(); }
    if (!raw) return blank();
    try {
      const o = JSON.parse(raw);
      if (isObj(o)) return clean(o);
    } catch (e) { /* not JSON */ }
    unreadable = raw;
    return blank();
  }
  // Moves the unreadable text aside, without writing over an earlier one, and starts empty.
  // false when there's no room to keep it: then nothing changes.
  function startFresh() {
    if (unreadable === null) return true;
    try {
      let key = KEY + ".unreadable";
      for (let i = 2; localStorage.getItem(key) !== null && localStorage.getItem(key) !== unreadable; i++) key = `${KEY}.unreadable.${i}`;
      localStorage.setItem(key, unreadable);
      localStorage.removeItem(KEY);
    } catch (e) { return false; }
    load();
    return true;
  }
  function write() {
    if (unreadable !== null) return false; // never over text we couldn't read
    try { localStorage.setItem(KEY, JSON.stringify(data)); return true; } catch (e) { return false; }
  }

  // ── derived: every number the pages show, computed once per change ─────────
  function derived() {
    if (cache && cache.rev === rev) return cache;
    const round = data.settings.round;
    const official = GT.gpa(data.courses, { round });
    const proj = GT.gpa(data.courses, { round, projected: true });
    const res = {};
    for (const c of data.courses) res[c.id] = GT.courseResult(c, { round });
    cache = { rev, official, proj, res, round, standing: GT.standing(data.courses, official, proj) };
    return cache;
  }

  // What the other tools read: each course's grade by course code. A finished attempt speaks
  // for its course before one in progress.
  function publish() {
    if (unreadable !== null) return; // the others keep the last grades they were given
    const d = derived();
    const out = {};
    for (const c of data.courses) {
      if (!String(c.code).trim() || c.counts === false || d.standing.current.get(GT.courseKey(c)) !== c.id) continue;
      const r = d.res[c.id];
      if (!r || !r.letter) continue;
      out[GT.normCode(c.code)] = { letter: r.letter, points: r.points, percent: r.percent === undefined ? null : r.percent, final: !!r.complete, term: c.term || "", credits: c.credits };
    }
    try { OTUSuite.writeGrades(out, d.official.gpa); } catch (e) { /* the summary is a courtesy */ }
  }

  // Call after any change to data: saves, publishes, and tells subscribers.
  function commit() {
    rev++;
    const ok = write();
    publish();
    subs.forEach((f) => f(ok));
    return ok;
  }
  function load() { data = read(); rev++; publish(); }
  function replace(next) { data = clean(next); return commit(); }

  // ── helpers ───────────────────────────────────────────────────────────────
  function newRow(o = {}) { return cleanRow({ id: uid(), name: "", weight: 0, count: 1, marks: [""], ...o }); }
  function newCourse(o = {}) { return cleanCourse({ id: uid(), credits: 3, counts: true, rows: [], ...o }); }
  const same = (a, b) => GT.normCode(a) === GT.normCode(b);
  function byCode(code) { return data.courses.filter((c) => c.code && same(c.code, code)); }
  const hasCourseTerm = (term, code) => data.courses.some((c) => c.term === term && c.code && same(c.code, code));

  // A fictional sample: two terms, a typed-in letter, a repeat, a course in progress.
  function sample() {
    const rows = (list) => list.map((r) => newRow(r));
    return [
      newCourse({ code: "DEMO 1010U", title: "Fictional Foundations", term: "202601", final: { letter: "A-", percent: null } }),
      newCourse({ code: "DEMO 1020U", title: "Fictional Methods", term: "202601", final: { letter: "C+", percent: null } }),
      newCourse({
        code: "DEMO 1020U", title: "Fictional Methods (repeat)", term: "202609",
        rows: rows([{ name: "Coursework", weight: 60, marks: ["81"] }, { name: "Final exam", weight: 40, marks: ["76/100"], isFinal: true, mustPass: 50 }]),
      }),
      newCourse({
        code: "DEMO 2010U", title: "Fictional Signals", term: "202609",
        rows: rows([
          { name: "Quizzes", weight: 10, count: 5, drop: 1, marks: ["8/10", "6/10", "9/10", "7/10", ""] },
          { name: "Assignments", weight: 20, count: 3, marks: ["17/20", "85", ""] },
          { name: "Midterms", weight: 30, count: 2, ranks: [20, 10], marks: ["72", "81/100"] },
          { name: "Final exam", weight: 40, marks: [""], isFinal: true, mustPass: 50 },
          { name: "Participation bonus", weight: 3, marks: ["100"], isBonus: true },
        ]),
      }),
    ];
  }

  return { KEY, get data() { return data; }, get unreadable() { return unreadable; }, startFresh, load, commit, replace, subscribe: (f) => subs.add(f), clean, uid, derived, newRow, newCourse, byCode, hasCourseTerm, same, sample };
})();
