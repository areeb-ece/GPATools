/* GPA/TOOLS grade engine. Pure functions, no DOM, no storage: shared by the page and the
 * tests (node --test). Everything the page shows about a mark, a letter, a target or a
 * GPA comes from here.
 *
 * A course is a list of assessments: each has a name, a
 * weight (percent of the course), a number of items (quizzes, labs...) and one mark per
 * item. A mark is typed as a percentage ("85", "85%"), a score ("17/20") or "ex"
 * (excused: that item doesn't count and the others share its weight).
 *
 *   course = {
 *     id, code: "MATH 1020U", title, term: "202701" | "", credits: 3, counts: true,
 *     final: { letter: "B+", percent: 79 } | null,  // a final grade typed in; wins over marks
 *     bonus: 0,                                     // flat bonus, in course percentage points
 *     assume: null,                                 // percent assumed on ungraded work (default: your average so far)
 *     rows: [{
 *       id, name: "Quizzes", weight: 10, count: 5, marks: ["8/10", "", ...],
 *       drop: 0,          // lowest marks dropped (best count - drop count)
 *       ranks: null,      // [30, 15]: weights by rank, best mark first (they replace an even split)
 *       isFinal: false,   // the final exam: the target table solves for it
 *       mustPass: null,   // 50: below this on this assessment, the course is failed
 *       isBonus: false,   // extra credit: its weight is on top of the course's 100
 *     }]
 *   }
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GT = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  // Ontario Tech's undergraduate scale (Grading System and Academic Standing Policy,
  // ACD 1510). The percentages are the policy's guideline for converting marks.
  const SCALE = [
    { letter: "A+", min: 90, points: 4.3 },
    { letter: "A", min: 85, points: 4.0 },
    { letter: "A-", min: 80, points: 3.7 },
    { letter: "B+", min: 77, points: 3.3 },
    { letter: "B", min: 73, points: 3.0 },
    { letter: "B-", min: 70, points: 2.7 },
    { letter: "C+", min: 67, points: 2.3 },
    { letter: "C", min: 60, points: 2.0 },
    { letter: "D", min: 50, points: 1.0 },
    { letter: "F", min: 0, points: 0 },
  ];
  const EPS = 1e-9;
  const clean = (x) => Math.round(x * 1e9) / 1e9; // keep 0.1 + 0.2 from reading as 0.30000000000000004
  // A mark that's needed, as shown: up to the next hundredth, so reaching the number shown
  // always earns the letter. The allowance keeps 81.25 from becoming 81.26 through float error.
  const roundUp = (x) => Math.ceil(x * 100 - 1e-7) / 100 + 0; // + 0: never -0
  const num = (v, d = 0) => (typeof v === "number" && isFinite(v) ? v : typeof v === "string" && v.trim() !== "" && isFinite(+v) ? +v : d);

  // ── letters ───────────────────────────────────────────────────────────────
  // round: the mark is rounded to a whole percent first (89.5 → 90 → A+), as many
  // instructors do. The policy doesn't say, so it's a setting.
  function letterFor(percent, round) {
    if (percent === null || percent === undefined || !isFinite(percent)) return null;
    const p = round ? Math.round(clean(percent)) : clean(percent);
    return SCALE.find((b) => p >= b.min - EPS) || SCALE[SCALE.length - 1];
  }
  // A mark as shown: to the nearest hundredth, unless that would read as a letter it hasn't
  // reached (79.998 is a B+, so it shows as 79.99 and not 80).
  function showMark(percent, round) {
    if (percent === null || percent === undefined || !isFinite(percent)) return null;
    const near = Math.round(clean(percent) * 100) / 100;
    return letterFor(near, round).min > letterFor(percent, round).min ? Math.floor(percent * 100 + 1e-7) / 100 : near;
  }
  function band(letter) {
    const l = String(letter || "").trim().toUpperCase().replace(/\s+/g, "");
    return SCALE.find((b) => b.letter === l) || null;
  }

  // ── marks ─────────────────────────────────────────────────────────────────
  // → { value: percent } | { excused: true } | { empty: true } | { error }
  function parseMark(text) {
    let t = String(text === null || text === undefined ? "" : text).trim();
    if (t === "") return { empty: true };
    if (/^(ex|exc|excused|exempt)$/i.test(t)) return { excused: true };
    t = t.replace(/^=/, "").replace(/\s+/g, "");
    let m;
    if ((m = /^\(?(\d+(?:\.\d+)?|\.\d+)\/(\d+(?:\.\d+)?|\.\d+)\)?(?:\*100)?$/.exec(t))) {
      const b = +m[2];
      if (b <= 0) return { error: "The score is out of 0." };
      return { value: clean((+m[1] / b) * 100) };
    }
    if ((m = /^(\d+(?:\.\d+)?|\.\d+)%?$/.exec(t))) return { value: +m[1] };
    return { error: "Type a percentage (85), a score (17/20) or ex (excused)." };
  }

  // ── one assessment row ────────────────────────────────────────────────────
  function rowStats(row) {
    const count = Math.max(1, Math.floor(num(row.count, 1)));
    const weight = Math.max(0, num(row.weight));
    const marks = Array.from({ length: count }, (_, i) => (row.marks && row.marks[i] !== undefined ? row.marks[i] : ""));
    const parsed = marks.map(parseMark);
    const excused = parsed.filter((p) => p.excused).length;
    const slots = count - excused; // items that count
    const drop = Math.max(0, Math.min(Math.floor(num(row.drop)), Math.max(0, slots - 1)));
    const keep = slots - drop;
    const eff = slots > 0 ? weight : 0; // a row with every item excused drops out of the course
    // ranked weights (best mark gets the first) only when they fit the items kept
    const ranks = Array.isArray(row.ranks) && row.ranks.length === keep && keep > 1 ? row.ranks.map((w) => Math.max(0, num(w))) : null;
    const itemW = (i) => (ranks ? ranks[i] : keep > 0 ? eff / keep : 0);
    const graded = parsed.filter((p) => p.value !== undefined).map((p) => p.value).sort((a, b) => b - a);
    const used = graded.slice(0, keep);
    const worth = (list) => list.slice(0, keep).reduce((a, v, i) => a + (v * itemW(i)) / 100, 0);
    const earned = worth(used);
    const gradedW = used.reduce((a, _, i) => a + itemW(i), 0);
    // items with no mark yet, also when enough others are graded: a better one still replaces
    // the worst kept mark, and moves the ranked weights
    const open = slots - graded.length;
    // what the row earns if every item with no mark yet scores x
    const at = (x) => clean(open > 0 ? worth([...graded, ...Array(open).fill(x)].sort((a, b) => b - a)) : earned);
    const rowW = ranks ? ranks.reduce((a, b) => a + b, 0) : eff;
    return {
      weight: rowW,
      earned: clean(earned),
      gradedW: clean(gradedW),
      remainingW: clean(Math.max(0, rowW - gradedW)),
      average: gradedW > EPS ? clean((earned / gradedW) * 100) : null,
      complete: keep === 0 || used.length >= keep,
      errors: parsed.map((p, i) => (p.error ? { item: i, error: p.error } : null)).filter(Boolean),
      graded: used.length, keep, excused, open, marks: graded, at,
    };
  }

  // ── one course ────────────────────────────────────────────────────────────
  // opts.round: round to a whole percent before the letter.
  // opts.assume: the percentage assumed on ungraded work for the projection (default:
  // the average on graded work so far).
  // Weights under 100%: the part not listed yet counts as work still to come, so the course
  // can't finish on the assessments typed so far. Over 100%: no mark means anything until the
  // weights are fixed, so there is no projection and no letter.
  function courseResult(course, opts = {}) {
    const round = !!opts.round;
    const rows = Array.isArray(course.rows) ? course.rows : [];
    const stats = rows.map(rowStats);
    let totalW = 0, earnedCore = 0, gradedCore = 0, earnedBonus = 0;
    rows.forEach((r, i) => {
      const s = stats[i];
      if (r.isBonus) earnedBonus += s.earned;
      else { totalW += s.weight; earnedCore += s.earned; gradedCore += s.gradedW; }
    });
    const flat = num(course.bonus);
    const bonusPts = clean(earnedBonus + flat);
    // each weight may be rounded to two decimals: 33.33 × 3 and 16.67 × 6 still make 100
    const slack = 0.005 * rows.filter((r) => !r.isBonus).length + EPS;
    const weightsOk = rows.length === 0 || Math.abs(totalW - 100) <= slack;
    const overweight = !weightsOk && totalW > 100;
    const missing = weightsOk || overweight ? 0 : clean(100 - totalW); // weight not listed yet
    const remaining = clean(Math.max(0, totalW - gradedCore) + missing);
    const coreAvg = gradedCore > EPS ? clean((earnedCore / gradedCore) * 100) : null;
    // the assumption comes from opts (the caller's) or else the course's own (course.assume)
    const given = opts.assume !== undefined && opts.assume !== null ? opts.assume : course.assume;
    const assume = given !== undefined && given !== null && given !== "" && isFinite(given) ? +given : coreAvg;
    const secured = clean(earnedCore + bonusPts);
    // the final mark if everything left scores x
    const at = (x) => clean(rows.reduce((a, r, i) => a + (r.isBonus ? 0 : stats[i].at(x)), 0) + (missing * x) / 100 + bonusPts);
    const done = weightsOk && rows.length > 0 && remaining < 0.005 && stats.every((s, i) => rows[i].isBonus || s.complete);
    // below a pass mark, unless the course isn't over and a mark still to come can reach it
    const canPass = (r, s) => !done && s.open > 0 && s.weight > EPS && (s.at(100) / s.weight) * 100 >= num(r.mustPass) - EPS;
    const failed = rows
      .map((r, i) => ({ r, s: stats[i] }))
      .filter(({ r, s }) => !r.isBonus && r.mustPass !== null && r.mustPass !== undefined && r.mustPass !== "" && s.complete && s.average !== null && s.average < num(r.mustPass) - EPS && !canPass(r, s))
      .map(({ r, s }) => ({ id: r.id, name: r.name, average: s.average, mustPass: num(r.mustPass) }));

    const res = {
      rows: stats,
      totalW: clean(totalW),
      weightsOk,
      overweight,
      missing,
      bonusPts,
      current: coreAvg === null ? null : clean(coreAvg + bonusPts), // the mark on work graded so far
      secured, // the final mark if everything left scores 0
      maximum: overweight ? null : at(100), // ...if everything left scores 100
      remaining,
      projected: assume === null || overweight ? null : at(assume),
      assume,
      failed,
      errors: stats.some((s) => s.errors.length),
      entered: false,
    };
    const fin = course.final || null;
    const finBand = fin && band(fin.letter);
    const finPct = fin && fin.percent !== null && fin.percent !== undefined && fin.percent !== "" && isFinite(+fin.percent) ? +fin.percent : null;
    if (finBand || finPct !== null) {
      // a final grade typed in: the transcript's letter wins over any marks
      res.entered = true;
      res.complete = true;
      res.percent = finPct;
      res.grade = finBand || letterFor(finPct, round);
    } else {
      res.complete = done;
      res.percent = res.complete ? secured : res.projected;
      res.grade = overweight ? null : failed.length ? SCALE[SCALE.length - 1] : letterFor(res.percent, round);
    }
    res.letter = res.grade ? res.grade.letter : null;
    res.points = res.grade ? res.grade.points : null;
    return res;
  }

  // ── final exam targets ────────────────────────────────────────────────────
  // What the final (or, with no final marked, everything still to come, listed or not) needs
  // for each letter. Other ungraded work is assumed at opts.assume (default: the average so far);
  // ungraded bonus counts for nothing. A final with mustPass can't go below that mark.
  function finalTargets(course, opts = {}) {
    if (course.final && (band(course.final.letter) || (course.final.percent !== null && course.final.percent !== undefined && course.final.percent !== ""))) return null;
    const round = !!opts.round;
    const r = courseResult(course, opts);
    if (r.complete || r.overweight) return null; // nothing left, or the weights need fixing first
    const rows = course.rows || [];
    const open = rows.map((row, i) => ({ row, s: r.rows[i] })).filter(({ row, s }) => !row.isBonus && s.open > 0 && s.weight > EPS);
    if (!open.length && r.missing <= EPS) return null;
    let finals = open.filter(({ row, s }) => row.isFinal && s.remainingW > EPS);
    // nothing graded and nothing assumed: there's no mark to put on the other work, so the
    // question is what everything left needs
    if (r.assume === null && (finals.length < open.length || r.missing > EPS)) finals = [];
    const subject = finals.length ? finals : open;
    const others = finals.length ? open.filter((o) => !finals.includes(o)) : [];
    // weight not listed yet is other work when there's a final to solve for
    const subjW = subject.reduce((a, { s }) => a + s.remainingW, 0) + (finals.length ? 0 : r.missing);
    const otherW = others.reduce((a, { s }) => a + s.remainingW, 0) + (finals.length ? r.missing : 0);
    const assume = r.assume === null ? 0 : r.assume;
    // the final mark if the subject scores x: straight lines between the marks it already has,
    // because past each of those x starts to replace it (best n of m) or outrank it
    const base = r.secured - open.reduce((a, { s }) => a + s.earned, 0) + others.reduce((a, { s }) => a + s.at(assume), 0) + (finals.length ? (r.missing * assume) / 100 : 0);
    const at = (x) => base + subject.reduce((a, { s }) => a + s.at(x), 0) + (finals.length ? 0 : (r.missing * x) / 100);
    const knots = [...new Set([0, ...subject.flatMap(({ s }) => s.marks), 100])].filter((x) => x >= 0 && x <= 100).sort((a, b) => a - b);
    const solve = (goal) => {
      const k = knots.findIndex((x) => at(x) >= goal - EPS);
      if (k < 0) return Infinity; // not even with 100
      if (k === 0) return 0;
      const lo = knots[k - 1], hi = knots[k];
      return lo + ((goal - at(lo)) / (at(hi) - at(lo))) * (hi - lo);
    };
    // the subject's pass mark: on the part still to come, the mark needed overall on that
    // assessment (a final is normally one item, so it's the same number)
    const floor = subject.reduce((m, { row }) => (row.mustPass !== null && row.mustPass !== undefined && row.mustPass !== "" ? Math.max(m, num(row.mustPass)) : m), 0);
    const targets = SCALE.filter((b) => b.points > 0).map((b) => {
      const goal = b.min - (round ? 0.5 : 0);
      const raw = solve(goal);
      const needed = clean(Math.max(raw, floor));
      let status = "needed";
      if (r.failed.length) status = "failed";
      else if (needed > 100 + EPS) status = "unreachable";
      else if (raw <= EPS && floor === 0) status = "secured";
      return { letter: b.letter, points: b.points, min: b.min, needed: isFinite(needed) ? needed : null, byFloor: floor > 0 && floor >= raw, status };
    });
    return {
      on: finals.length ? "final" : "remaining",
      names: subject.map(({ row }) => row.name),
      weight: clean(subjW),
      othersWeight: clean(otherW),
      assume: r.assume,
      floor: floor || null,
      targets,
    };
  }

  // ── codes and terms ───────────────────────────────────────────────────────
  function normCode(s) {
    const m = String(s || "").trim().match(/^([A-Za-z]{2,5})\s*(\d{3,4})([A-Za-z]?)$/);
    return m ? `${m[1].toUpperCase()} ${m[2]}${(m[3] || "").toUpperCase()}` : String(s || "").trim().toUpperCase().replace(/\s+/g, " ");
  }
  // attempts of the same course share a key: the code, or the title when there's no code. With
  // neither, a course is only itself.
  const courseKey = (c) => {
    if (String(c.code || "").trim()) return "c:" + normCode(c.code);
    const title = String(c.title || "").trim().toLowerCase().replace(/\s+/g, " ");
    return title ? "t:" + title : "i:" + c.id;
  };

  // ── GPA ───────────────────────────────────────────────────────────────────
  // Quality points = credit hours × grade points; GPA = quality points ÷ credit hours.
  // Repeats: of all attempts at one course, only the one with the most grade points
  // counts toward the cGPA (a tie goes to the later attempt); the others are excluded,
  // like an "E" on the transcript. A term's GPA counts every grade received that term.
  // projected: also count courses in progress at their projected letter.
  function gpa(courses, opts = {}) {
    const projected = !!opts.projected;
    const order = (a, b) => String(a.c.term || "").localeCompare(String(b.c.term || "")) || a.i - b.i;
    const graded = [];
    courses.forEach((c, i) => {
      if (c.counts === false) return;
      const r = courseResult(c, opts);
      if (!r.grade || (!r.complete && !projected)) return;
      if (!r.complete && r.percent === null) return;
      graded.push({ c, r, i, credits: Math.max(0, num(c.credits, 3)) });
    });
    graded.sort(order);
    const best = new Map();
    for (const g of graded) {
      const k = courseKey(g.c), cur = best.get(k);
      if (!cur || g.r.points >= cur.r.points) best.set(k, g);
    }
    const counted = new Set([...best.values()].map((g) => g.c.id));
    const excluded = {};
    for (const g of graded) if (!counted.has(g.c.id)) excluded[g.c.id] = best.get(courseKey(g.c)).c.id;
    const sum = (list) => {
      let qp = 0, cr = 0;
      for (const g of list) { qp += g.credits * g.r.points; cr += g.credits; }
      return { gpa: cr > 0 ? clean(qp / cr) : null, credits: clean(cr), quality: clean(qp) };
    };
    const terms = {};
    for (const g of graded) (terms[g.c.term || ""] = terms[g.c.term || ""] || []).push(g);
    const byTerm = {};
    for (const t of Object.keys(terms)) byTerm[t] = sum(terms[t]);
    return { ...sum(graded.filter((g) => counted.has(g.c.id))), counted, excluded, byTerm };
  }

  // Repeats as they stand: `excluded` holds only finished attempts replaced by a better
  // finished one, and `current` the attempt each course's grade comes from (by courseKey).
  // An attempt in progress speaks for a course only until there's a finished grade: its
  // projected letter isn't earned yet, so it can't push out one that is.
  function standing(courses, official = gpa(courses), projected = gpa(courses, { projected: true })) {
    const current = new Map();
    for (const set of [projected.counted, official.counted]) for (const c of courses) if (set.has(c.id)) current.set(courseKey(c), c.id);
    return { excluded: official.excluded, current };
  }

  // The average grade points needed on `credits` more credit hours to finish at `target`.
  function neededGpa(current, credits, target) {
    if (!(credits > 0)) return null;
    const qp = current && current.quality ? current.quality : 0;
    const cr = current && current.credits ? current.credits : 0;
    return clean((target * (cr + credits) - qp) / credits);
  }

  return { SCALE, roundUp, showMark, standing, letterFor, band, parseMark, rowStats, courseResult, finalTargets, normCode, courseKey, gpa, neededGpa };
});
