/* GPA Tools grade engine. Pure functions, no DOM, no storage: shared by the page and the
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
  // → { value: percent } | { excused: true } | { empty: true } | { error, over?, fix? }
  // Over 100 and up to 120 counts, as extra credit. Over 120 is taken for a slip of the
  // keyboard and isn't counted: fix is the mark it probably was (855 → 85.5).
  const MOST = 120;
  function checked(value, typed) {
    if (value <= MOST + EPS) return { value };
    const digits = /^(\d{3})%?$/.exec(typed);
    return { over: value, error: `${typed.replace(/%$/, "")}${typed.includes("/") ? ` is ${+value.toFixed(2)}%. That's` : "% is"} over ${MOST}, so it isn’t counted.`, fix: digits ? String(+digits[1] / 10) : null };
  }
  function parseMark(text) {
    let t = String(text === null || text === undefined ? "" : text).trim();
    if (t === "") return { empty: true };
    if (/^(ex|exc|excused|exempt)$/i.test(t)) return { excused: true };
    t = t.replace(/^=/, "").replace(/\s+/g, "");
    let m;
    if ((m = /^\(?(\d+(?:\.\d+)?|\.\d+)\/(\d+(?:\.\d+)?|\.\d+)\)?(?:\*100)?$/.exec(t))) {
      const b = +m[2];
      if (b <= 0) return { error: "The score is out of 0." };
      return checked(clean((+m[1] / b) * 100), t);
    }
    if ((m = /^(\d+(?:\.\d+)?|\.\d+)%?$/.exec(t))) return checked(+m[1], t);
    return { error: "Use 85, 17/20 or ex for excused." };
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
      errors: parsed.map((p, i) => (p.error ? { item: i, error: p.error, fix: p.fix || null } : null)).filter(Boolean),
      extra: parsed.map((p, i) => (p.value > 100 + EPS ? i : -1)).filter((i) => i >= 0), // over 100: extra credit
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
      best: clean(at(100)), // the final mark if the subject scores 100
      failed: r.failed.length > 0,
      targets,
    };
  }

  // The targets as a ruler: which letter each mark on the final earns. Letters that need no more
  // than a better one fold into it (they'd all need the pass mark, or nothing).
  //   { start, spaces: [{ letter, from, to }], least: "B-" | null, sure, out: ["A+"] }
  // from is rounded up to the hundredth, as shown. start is the ten below the first useful mark,
  // so a little of F is left. least is the letter the lowest useful mark gives; sure when it's
  // already earned whatever the mark is.
  function ruler(targets) {
    if (!targets || targets.failed) return null;
    const spaces = [], out = [];
    let hi = 100;
    for (const t of targets.targets) {
      if (t.status === "unreachable" || t.needed === null || roundUp(t.needed) > 100) { out.push(t.letter); continue; }
      const from = roundUp(t.needed);
      if (from < hi || !spaces.length) { spaces.unshift({ letter: t.letter, from, to: hi }); hi = from; }
      if (t.byFloor || from <= 0) break;
    }
    const low = spaces[0];
    if (hi > 0) spaces.unshift({ letter: "F", from: 0, to: hi });
    const first = spaces[0].to;
    return { start: first >= 100 ? 0 : Math.max(0, Math.floor((first - 8) / 10) * 10), spaces, least: low ? low.letter : null, sure: !!low && low.from <= 0, out };
  }

  // The letter the answer is about: the one chosen for this course, else the one it's at now,
  // else a D for a course at F or with no marks yet.
  function aim(result, chosen) {
    const now = result && result.letter && result.letter !== "F" ? result.letter : "D";
    const b = chosen && band(chosen);
    return b && b.points > 0 ? b.letter : now;
  }

  // ── a course outline as text ──────────────────────────────────────────────
  // One assessment a line: name, weight, how many, then any of: best 4 · ranked 20/10 · final ·
  // pass 50 · bonus. Commas, semicolons or tabs between them.
  //   → { rows: [{ name, weight, count, drop, ranks, isFinal, mustPass, isBonus }], total, error }
  // error names the first line that can't be read.
  function parseOutline(text) {
    const rows = [];
    let error = null;
    const fail = (m) => { if (!error) error = m; };
    for (const line of String(text || "").split(/\r?\n/)) {
      if (!line.trim()) continue;
      const parts = line.split(/[,;\t]/).map((x) => x.trim()).filter((x, i) => x !== "" || i === 0);
      const row = { name: parts.shift() || "", weight: 0, count: 1, drop: 0, ranks: null, isFinal: false, mustPass: null, isBonus: false };
      const nm = row.name || "A line";
      const w = /^(\d+(?:\.\d+)?|\.\d+)\s*%?$/.exec(parts[0] || "");
      if (!row.name) fail("Every line starts with a name, such as Labs, 20, 8.");
      if (!w) { fail(`${nm} needs a weight, such as 10.`); rows.push(row); continue; }
      row.weight = +w[1];
      parts.shift();
      const c = /^(\d+)$/.exec(parts[0] || "");
      if (c) { row.count = Math.min(60, Math.max(1, +c[1])); parts.shift(); }
      for (const p of parts) {
        let m;
        if ((m = /^best\s+(\d+)$/i.exec(p))) { if (+m[1] >= 1 && +m[1] <= row.count) row.drop = row.count - +m[1]; else fail(`${nm}: best ${m[1]} needs at least ${m[1]} marks.`); }
        else if ((m = /^ranked\s+([\d.]+(?:\s*\/\s*[\d.]+)+)$/i.exec(p))) row.ranks = m[1].split("/").map(Number);
        else if (/^final$/i.test(p)) row.isFinal = true;
        else if ((m = /^pass\s+(\d+(?:\.\d+)?)\s*%?$/i.exec(p)) && +m[1] > 0) row.mustPass = +m[1];
        else if (/^bonus$/i.test(p)) row.isBonus = true;
        else fail(`${nm}: “${p}” isn’t one of best 4, final, pass 50 or bonus.`);
      }
      if (row.ranks) {
        if (row.ranks.length === row.count - row.drop && Math.abs(row.ranks.reduce((a, b) => a + b, 0) - row.weight) < 0.01) { /* they fit */ }
        else { row.ranks = null; fail(`${nm}: the ranked weights need one for each mark that counts, adding up to ${row.weight}.`); }
      }
      rows.push(row);
    }
    return { rows, total: clean(rows.reduce((a, r) => a + (r.isBonus ? 0 : r.weight), 0)), error };
  }
  function formatOutline(rows) {
    return (rows || []).map((r) => {
      const count = Math.max(1, Math.floor(num(r.count, 1))), drop = Math.min(count - 1, Math.floor(num(r.drop)));
      const out = [String(r.name || "").replace(/[,;\t]/g, " ").trim(), String(clean(num(r.weight)))];
      if (count > 1) out.push(String(count));
      if (drop > 0) out.push("best " + (count - drop));
      if (Array.isArray(r.ranks) && r.ranks.length === count - drop && r.ranks.length > 1) out.push("ranked " + r.ranks.map((x) => clean(num(x))).join("/"));
      if (r.isFinal) out.push("final");
      if (r.mustPass) out.push("pass " + r.mustPass);
      if (r.isBonus) out.push("bonus");
      return out.join(", ");
    }).join("\n");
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

  // ── a program and a target cGPA ───────────────────────────────────────────
  // What the courses left in a program have to average for a cGPA of target.
  //   list: [{ code }] the program's courses; slots: electives not chosen yet;
  //   completed: [codes] passed, by PrereqFlow's account, without a grade here.
  // A course is done once it has a finished grade that isn't an F. One that was failed is still
  // left: it's taken again, and the better attempt counts in place of the F. Courses not started
  // count as 3 credits.
  //   → { credits, needed, failed: [codes], repeating: [codes], uneven }
  // uneven: some course left has other than 3 credits.
  function programNeeds(courses, list, slots, completed, target, opts = {}) {
    const official = gpa(courses, opts);
    const done = new Set((completed || []).map(normCode));
    const drop = new Set(), failed = [], repeating = [];
    let credits = 3 * num(slots), uneven = false;
    for (const { code } of list) {
      const k = normCode(code), mine = courses.filter((c) => c.code && c.counts !== false && normCode(c.code) === k);
      const best = mine.find((c) => official.counted.has(c.id));
      const r = best && courseResult(best, opts);
      if (r && r.points > 0) continue;
      if (!best && done.has(k)) continue;
      const open = mine.find((c) => !courseResult(c, opts).complete);
      if (best) { drop.add(best.id); (open ? repeating : failed).push(k); }
      const cr = open ? num(open.credits, 3) : best ? num(best.credits, 3) : 3;
      if (cr !== 3) uneven = true;
      credits += cr;
    }
    const kept = drop.size ? gpa(courses.filter((c) => !drop.has(c.id)), opts) : official;
    return { credits: clean(credits), needed: target === null || target === undefined ? null : neededGpa(kept, credits, target), failed, repeating, uneven };
  }

  return { ruler, aim, parseOutline, formatOutline, programNeeds, MOST, SCALE, roundUp, showMark, standing, letterFor, band, parseMark, rowStats, courseResult, finalTargets, normCode, courseKey, gpa, neededGpa };
});
