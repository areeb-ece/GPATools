const test = require("node:test");
const assert = require("node:assert/strict");
const GT = require("../js/grades.js");

const near = (a, b, d = 1e-6) => assert.ok(Math.abs(a - b) < d, `${a} ≉ ${b}`);
let n = 0;
const row = (o) => ({ id: "r" + ++n, name: "Item", weight: 0, count: 1, marks: [], drop: 0, ranks: null, isFinal: false, mustPass: null, isBonus: false, ...o });
const course = (rows, o = {}) => ({ id: "c" + ++n, code: "", title: "", term: "", credits: 3, counts: true, final: null, bonus: 0, rows, ...o });

test("letters follow the Ontario Tech scale, with optional rounding", () => {
  assert.equal(GT.letterFor(90).letter, "A+");
  assert.equal(GT.letterFor(89.6).letter, "A");
  assert.equal(GT.letterFor(89.5, true).letter, "A+");
  assert.equal(GT.letterFor(89.49, true).letter, "A");
  assert.equal(GT.letterFor(79.99).letter, "B+");
  assert.equal(GT.letterFor(66.99).letter, "C");
  assert.equal(GT.letterFor(50).points, 1.0);
  assert.equal(GT.letterFor(49.99).letter, "F");
  assert.equal(GT.letterFor(null), null);
  assert.equal(GT.band("a-").points, 3.7);
});

test("marks: percentages, scores, excused, errors", () => {
  assert.deepEqual(GT.parseMark("85"), { value: 85 });
  assert.deepEqual(GT.parseMark("85%"), { value: 85 });
  near(GT.parseMark("21.4/25").value, 85.6);
  near(GT.parseMark("=(21.4/25)*100").value, 85.6);
  near(GT.parseMark("11 / 15").value, 73.333333333);
  assert.deepEqual(GT.parseMark("110"), { value: 110 }); // over 100: extra credit inside the item
  assert.deepEqual(GT.parseMark("120"), { value: 120 });
  assert.deepEqual(GT.parseMark(""), { empty: true });
  assert.deepEqual(GT.parseMark("EX"), { excused: true });
  assert.ok(GT.parseMark("abc").error);
  assert.ok(GT.parseMark("3/0").error);
});

test("a course: weighted sum, bonus row over 100%", () => {
  // rows of mark × weight, plus a 3% bonus row
  const c = course([
    row({ name: "Paper 1", weight: 10, marks: ["90"] }),
    row({ name: "Paper 2", weight: 10, marks: ["80"] }),
    row({ name: "Paper 3", weight: 10, marks: ["70"] }),
    row({ name: "Midterm 1", weight: 25, marks: ["20/25"] }),
    row({ name: "Midterm 2", weight: 25, marks: ["18/25"] }),
    row({ name: "Final", weight: 20, marks: ["65"], isFinal: true }),
    row({ name: "Bonus", weight: 3, marks: ["100"], isBonus: true }),
  ]);
  const r = GT.courseResult(c);
  assert.equal(r.totalW, 100);
  assert.ok(r.weightsOk);
  assert.equal(r.bonusPts, 3);
  // 9 + 8 + 7 + 20 + 18 + 13 = 75, + 3 bonus
  near(r.secured, 78);
  assert.ok(r.complete);
  assert.equal(r.letter, "B+");
  assert.equal(GT.finalTargets(c), null); // nothing left to solve for
});

test("items: equal split, drop lowest, excused, ranked weights", () => {
  const quizzes = GT.rowStats(row({ weight: 10, count: 5, drop: 1, marks: ["10/10", "5/10", "8/10", "9/10", "7/10"] }));
  // best 4 of 5: 100, 90, 80, 70 → 85% of 10
  near(quizzes.earned, 8.5);
  near(quizzes.average, 85);
  assert.ok(quizzes.complete);

  const partial = GT.rowStats(row({ weight: 10, count: 5, drop: 1, marks: ["100", "50"] }));
  near(partial.gradedW, 5); // 2 of the 4 kept items
  near(partial.average, 75);
  near(partial.remainingW, 5);
  assert.ok(!partial.complete);

  const ex = GT.rowStats(row({ weight: 12, count: 4, marks: ["100", "ex", "50", "75"] }));
  near(ex.earned, 9); // three items share the 12%
  assert.ok(ex.complete);

  // "better midterm" 46.875%, "worse midterm" 28.125%, whichever is which
  const mids = GT.rowStats(row({ weight: 75, count: 2, ranks: [46.875, 28.125], marks: ["72", "80"] }));
  near(mids.earned, 0.8 * 46.875 + 0.72 * 28.125);
  assert.equal(mids.weight, 75);
});

test("in progress: current, secured, maximum, projection", () => {
  const c = course([
    row({ name: "Labs", weight: 20, marks: ["90"] }),
    row({ name: "Midterm", weight: 30, marks: ["70"] }),
    row({ name: "Final", weight: 50, isFinal: true }),
  ], { bonus: 1 });
  const r = GT.courseResult(c);
  assert.ok(!r.complete);
  near(r.current, 78 + 1); // (18 + 21) / 50
  near(r.secured, 40);
  near(r.maximum, 90);
  near(r.projected, 40 + 50 * 0.78);
  assert.equal(r.letter, GT.letterFor(r.projected).letter);
  const flat = GT.courseResult(c, { assume: 60 });
  near(flat.projected, 70);
});

test("final targets, with and without a final that must be passed", () => {
  const rows = [
    row({ name: "Assignments", weight: 30, marks: ["90"] }),
    row({ name: "Midterm", weight: 30, marks: ["85"] }),
    row({ name: "Final", weight: 40, isFinal: true }),
  ];
  const t = GT.finalTargets(course(rows));
  assert.equal(t.on, "final");
  assert.deepEqual(t.names, ["Final"]);
  const by = Object.fromEntries(t.targets.map((x) => [x.letter, x]));
  // secured 27 + 25.5 = 52.5; A+ needs 37.5 of 40 → 93.75
  near(by["A+"].needed, 93.75);
  near(by.A.needed, 81.25);
  assert.equal(by.D.status, "secured");
  assert.equal(by.D.needed, 0);

  const must = GT.finalTargets(course(rows.map((r) => (r.isFinal ? { ...r, mustPass: 50 } : r))));
  const mb = Object.fromEntries(must.targets.map((x) => [x.letter, x]));
  assert.equal(mb.D.needed, 50); // the final's pass mark, not 0
  assert.ok(mb.D.byFloor);
  assert.equal(mb.D.status, "needed");
  near(mb["A+"].needed, 93.75);

  // rounding: 89.5 is enough for an A+
  const rd = GT.finalTargets(course(rows), { round: true });
  near(rd.targets[0].needed, 92.5);

  // out of reach
  const low = GT.finalTargets(course([row({ name: "Mid", weight: 50, marks: ["40"] }), row({ name: "Final", weight: 50, isFinal: true })]));
  assert.equal(low.targets[0].status, "unreachable");
});

test("targets assume the average on other ungraded work; no final → everything left", () => {
  const c = course([
    row({ name: "Labs", weight: 20, count: 2, marks: ["80"] }), // half graded, 80%
    row({ name: "Midterm", weight: 30, marks: ["80"] }),
    row({ name: "Final", weight: 50, isFinal: true }),
  ]);
  const t = GT.finalTargets(c);
  assert.equal(t.othersWeight, 10);
  assert.equal(t.assume, 80);
  // secured 8 + 24 = 32, other lab at 80% → +8 = 40; A (85) needs 45 of 50 → 90
  near(t.targets.find((x) => x.letter === "A").needed, 90);

  const none = GT.finalTargets(course([row({ name: "Quiz", weight: 40, marks: ["50"] }), row({ name: "Project", weight: 60 })]));
  assert.equal(none.on, "remaining");
  near(none.targets.find((x) => x.letter === "B").needed, (73 - 20) / 60 * 100);
});

test("a failed must-pass final fails the course", () => {
  const c = course([
    row({ name: "Coursework", weight: 60, marks: ["100"] }),
    row({ name: "Final", weight: 40, marks: ["45"], isFinal: true, mustPass: 50 }),
  ]);
  const r = GT.courseResult(c);
  near(r.secured, 78);
  assert.equal(r.letter, "F");
  assert.equal(r.failed[0].name, "Final");
});

test("a final grade typed in wins over marks", () => {
  const c = course([row({ name: "Final", weight: 100, marks: ["40"] })], { final: { letter: "B", percent: null } });
  const r = GT.courseResult(c);
  assert.ok(r.entered && r.complete);
  assert.equal(r.points, 3.0);
  assert.equal(GT.courseResult(course([], { final: { letter: "", percent: 81 } })).letter, "A-");
  assert.equal(GT.finalTargets(c), null);
});

test("cGPA: credit-weighted, repeats count only when better", () => {
  // the registrar's worked example (its first total says 29.0, but its rows add to 30.0,
  // and its second table's 66.9 only adds up with 30.0)
  const fall = ["B+", "C", "A-", "D", "F"].map((l, i) => course([], { code: ["MATH 1010U", "PHY 1010U", "CHEM 1010U", "BUSI 1000U", "SSCI 1000U"][i], term: "202009", final: { letter: l } }));
  let g = GT.gpa(fall);
  near(g.gpa, 30 / 15);
  const winter = [["MATH 1020U", "B+"], ["PHY 1020U", "C"], ["CHEM 1020U", "A-"], ["BUSI 2000U", "D"], ["ssci1000u", "C+"]].map(([code, l]) => course([], { code, term: "202101", final: { letter: l } }));
  g = GT.gpa([...fall, ...winter]);
  near(g.quality, 66.9);
  near(g.credits, 27);
  assert.equal(Object.keys(g.excluded).length, 1);
  assert.equal(g.excluded[fall[4].id], winter[4].id);
  // a term's GPA counts every grade received that term
  near(g.byTerm["202009"].gpa, 30 / 15);

  // a worse retake doesn't replace the better grade
  const first = course([], { code: "MATH 1850U", term: "202509", final: { letter: "B" } });
  const retake = course([], { code: "MATH 1850U", term: "202601", final: { letter: "C" } });
  g = GT.gpa([first, retake]);
  near(g.gpa, 3.0);
  assert.ok(g.counted.has(first.id));

  // without codes, attempts match by title; credits weight the average
  const a = course([], { title: "Lin Alg", final: { letter: "D" }, credits: 3 });
  const b = course([], { title: "lin  alg", final: { letter: "A-" }, credits: 3 });
  const lab = course([], { title: "Lab", final: { letter: "A+" }, credits: 1 });
  near(GT.gpa([a, b, lab]).gpa, (3 * 3.7 + 4.3) / 4);

  // not counted, and in-progress only when projected
  const pf = course([], { title: "Co-op", final: { letter: "A" }, counts: false });
  const now = course([row({ weight: 50, marks: ["80"] }), row({ weight: 50 })], { title: "Now" });
  near(GT.gpa([a, pf, now]).gpa, 1.0);
  near(GT.gpa([a, pf, now], { projected: true }).gpa, (1.0 + 3.7) / 2);
});

test("needed GPA on the credits left", () => {
  near(GT.neededGpa({ quality: 30, credits: 12 }, 12, 3.0), 3.5);
  assert.equal(GT.neededGpa({ quality: 30, credits: 12 }, 0, 3.0), null);
});

test("course codes normalize as PrereqFlow's do", () => {
  assert.equal(GT.normCode("phy1010u"), "PHY 1010U");
  assert.equal(GT.normCode(" ENGR  1015U "), "ENGR 1015U");
  assert.equal(GT.courseKey({ code: "PHY1010U" }), GT.courseKey({ code: "PHY 1010U" }));
});

test("a course's own assume stands in for opts.assume", () => {
  const c = { id: "a", code: "X 1", rows: [{ id: "r", name: "Work", weight: 50, count: 1, marks: ["80"] }, { id: "s", name: "Final", weight: 50, count: 1, marks: [""] }], assume: 60 };
  assert.equal(GT.courseResult(c).projected, 70);
  assert.equal(GT.courseResult(c, { assume: 100 }).projected, 90);
  assert.equal(GT.courseResult({ ...c, assume: null }).projected, 80);
});

test("weights under 100%: the rest is work still to come, so the course isn't finished", () => {
  const c = course([row({ name: "Midterm", weight: 30, marks: ["90"] })], { code: "FICT 1010U" });
  const r = GT.courseResult(c);
  assert.ok(!r.weightsOk && !r.complete);
  assert.equal(r.missing, 70);
  assert.equal(r.remaining, 70);
  near(r.current, 90);
  near(r.secured, 27);
  near(r.maximum, 97);
  near(r.projected, 90);
  near(r.percent, 90);
  assert.equal(r.letter, "A+");
  near(GT.courseResult(c, { assume: 60 }).projected, 27 + 42);

  // the targets solve for what isn't listed yet
  const t = GT.finalTargets(c);
  assert.equal(t.on, "remaining");
  assert.equal(t.weight, 70);
  near(t.targets.find((x) => x.letter === "A+").needed, 90);
  near(t.targets.find((x) => x.letter === "A").needed, (58 / 70) * 100);

  // it stays out of the cGPA and counts only in the projection
  assert.equal(GT.gpa([c]).gpa, null);
  near(GT.gpa([c], { projected: true }).gpa, 4.3);

  // listing the rest finishes it
  const done = GT.courseResult({ ...c, rows: [...c.rows, row({ weight: 70, marks: ["80"] })] });
  assert.ok(done.complete);
  near(done.percent, 83);
});

test("weights under 100% with a final: what isn't listed is other work at the average", () => {
  const c = course([row({ name: "Midterm", weight: 30, marks: ["80"] }), row({ name: "Final", weight: 40, isFinal: true })]);
  const t = GT.finalTargets(c);
  assert.equal(t.on, "final");
  assert.equal(t.weight, 40);
  assert.equal(t.othersWeight, 30);
  // 24 secured + 24 on the unlisted 30% = 48; A (85) needs 37 of 40
  near(t.targets.find((x) => x.letter === "A").needed, 92.5);
});

test("weights under 100%: no weight typed, only bonus, everything excused", () => {
  const none = GT.courseResult(course([row({ marks: ["90"] })])); // used to read "0%, F"
  assert.ok(!none.complete);
  assert.equal(none.letter, null);
  const bonus = GT.courseResult(course([row({ weight: 3, marks: ["100"], isBonus: true })]));
  assert.ok(!bonus.complete);
  assert.equal(bonus.letter, null);
  // an assessment that's fully excused drops out: its weight has to go somewhere else
  const ex = GT.courseResult(course([row({ weight: 95, marks: ["80"] }), row({ weight: 5, marks: ["ex"] })]));
  assert.equal(ex.missing, 5);
  assert.ok(!ex.complete);
});

test("weights over 100%: never finished, no letter, no targets", () => {
  const c = course([row({ weight: 70, marks: ["90"] }), row({ weight: 60, marks: ["90"] })], { code: "FICT 1010U" });
  const r = GT.courseResult(c);
  assert.ok(r.overweight && !r.weightsOk && !r.complete);
  for (const k of ["projected", "maximum", "percent", "letter", "points"]) assert.equal(r[k], null, k);
  assert.equal(GT.gpa([c]).gpa, null);
  assert.equal(GT.gpa([c], { projected: true }).gpa, null);
  const open = course([row({ weight: 70, marks: ["90"] }), row({ weight: 60, isFinal: true })]);
  assert.equal(GT.finalTargets(open), null);
  // a bonus row may go past 100
  assert.ok(GT.courseResult(course([row({ weight: 100, marks: ["90"] }), row({ weight: 5, marks: ["100"], isBonus: true })])).complete);
});

test("weights rounded to two decimals still make 100%", () => {
  const even = (n, weight) => GT.courseResult(course(Array.from({ length: n }, () => row({ weight, marks: ["80"] }))));
  for (const [n, w] of [[3, 33.33], [6, 16.67], [7, 14.29], [12, 8.33]]) assert.ok(even(n, w).complete, `${n} × ${w}`);
  assert.ok(!even(3, 33.3).complete); // 99.9: a decimal is missing
  assert.ok(!even(1, 99.99).complete);
});

test("a typed final grade counts as finished whatever the weights say", () => {
  for (const weights of [[30], [70, 60]]) {
    const c = course(weights.map((weight) => row({ weight, marks: ["90"] })), { final: { letter: "B", percent: null } });
    const r = GT.courseResult(c);
    assert.ok(r.entered && r.complete);
    assert.equal(r.letter, "B");
    near(GT.gpa([c]).gpa, 3.0);
  }
});

test("needed marks round up to the next hundredth, exact values stay", () => {
  const c = (mark) => course([row({ name: "Work", weight: 40, marks: ["81"] }), row({ name: "Final", weight: 60, marks: [mark], isFinal: true })]);
  const need = GT.finalTargets(c("")).targets.find((x) => x.letter === "A-").needed;
  assert.equal(GT.roundUp(need), 79.34);
  assert.equal(GT.courseResult(c("79.33")).letter, "B+");
  assert.equal(GT.courseResult(c("79.34")).letter, "A-");
  // every hundredth is itself, also with the noise a calculation leaves
  for (let i = 0; i <= 10000; i++) {
    const x = i / 100;
    assert.equal(GT.roundUp(x), x);
    assert.equal(GT.roundUp(x + 1e-12), x);
    assert.equal(GT.roundUp((x * 0.4) / 0.4), x);
  }
  // whatever the split and the marks, scoring the number shown earns the letter
  for (const round of [false, true]) for (let w = 5; w <= 95; w += 7) for (let m = 41; m <= 99; m += 3) {
    const rows = (f) => course([row({ weight: 100 - w, marks: [String(m)] }), row({ weight: w, marks: [f], isFinal: true })]);
    for (const t of GT.finalTargets(rows(""), { round }).targets) {
      if (t.status !== "needed") continue;
      const got = GT.courseResult(rows(String(GT.roundUp(t.needed))), { round });
      assert.ok(got.points >= t.points, `${t.letter} with ${w}% left after ${m}`);
    }
  }
});

test("best n of m: a mark still to come can replace a worse one", () => {
  const quiz = (marks) => row({ name: "Quizzes", weight: 20, count: 5, drop: 1, marks });
  const fin = (o) => row({ name: "Final", weight: 80, isFinal: true, ...o });
  const four = ["80", "40", "80", "80", ""];
  const r = GT.courseResult(course([quiz(four), fin()]));
  near(r.secured, 14);
  near(r.maximum, 17 + 80); // the fifth quiz at 100 replaces the 40
  assert.equal(r.maximum, GT.courseResult(course([quiz(four.slice(0, 4).concat("100")), fin({ marks: ["100"] })])).percent);
  near(GT.courseResult(course([quiz(four), fin()]), { assume: 100 }).projected, r.maximum);
  // a low assumption doesn't pull a kept mark down
  near(GT.courseResult(course([quiz(four), fin()]), { assume: 0 }).projected, 14);

  // not out of reach while the fifth quiz can still lift it: 85 needs 5 of 7 left points
  const c = course([row({ weight: 75, marks: ["92"] }), row({ name: "Quizzes", weight: 25, count: 5, drop: 1, marks: ["60", "20", "60", "60", ""] })]);
  assert.ok(GT.courseResult(c).complete); // blank and dropped: it counts as skipped
  const open = course([row({ weight: 60, marks: ["80"] }), row({ weight: 30, count: 2, ranks: [20, 10], marks: ["60", ""] }), row({ weight: 10 })]);
  const t = GT.finalTargets(open);
  for (const x of t.targets.filter((x) => x.status === "needed")) {
    const m = String(GT.roundUp(x.needed));
    const got = GT.courseResult({ ...open, rows: open.rows.map((q) => ({ ...q, marks: q.marks.length ? q.marks.map((k) => k || m) : [m] })) });
    assert.ok(got.points >= x.points, `${x.letter} at ${m}`);
  }
  // 48 + 100 × 20% + 60 × 10% + 10 = 84: an A- is within reach, an A isn't
  near(GT.courseResult(open).maximum, 84);
  assert.equal(t.targets.find((x) => x.letter === "A-").status, "needed");
  assert.equal(t.targets.find((x) => x.letter === "A").status, "unreachable");
});

test("a pass mark isn't failed while a mark still to come can reach it", () => {
  const tests = (marks) => row({ name: "Tests", weight: 40, count: 3, drop: 1, marks, mustPass: 50 });
  const open = row({ name: "Final", weight: 60, isFinal: true });
  assert.equal(GT.courseResult(course([tests(["40", "40", ""]), open])).failed.length, 0);
  assert.equal(GT.courseResult(course([tests(["40", "40", "40"]), open])).failed.length, 1);
  assert.equal(GT.courseResult(course([tests(["40", "40", ""]), { ...open, marks: ["90"] }])).letter, "F"); // the course is over
});

test("a repeat in progress doesn't replace the grade already earned", () => {
  const first = course([], { code: "FICT 1020U", term: "202601", final: { letter: "C+" } });
  const again = (m) => course([row({ weight: 10, marks: [m] }), row({ weight: 90 })], { code: "FICT 1020U", term: "202609" });
  for (const m of ["90", "20"]) {
    const now = again(m);
    const s = GT.standing([first, now]);
    assert.deepEqual(s.excluded, {});
    assert.equal(s.current.get("c:FICT 1020U"), first.id);
  }
  const better = course([], { code: "FICT 1020U", term: "202609", final: { letter: "A" } });
  const s = GT.standing([first, better]);
  assert.equal(s.excluded[first.id], better.id);
  assert.equal(s.current.get("c:FICT 1020U"), better.id);
  const only = again("90");
  assert.equal(GT.standing([only]).current.get("c:FICT 1020U"), only.id);
});

test("a mark is never shown as reaching a letter it hasn't", () => {
  assert.equal(GT.showMark(79.998), 79.99);
  assert.equal(GT.showMark(79.99800000000001), 79.99);
  assert.equal(GT.showMark(80), 80);
  assert.equal(GT.showMark(76.666666667), 76.67);
  assert.equal(GT.showMark(89.498), 89.5); // below an A+ either way
  assert.equal(GT.showMark(89.498, true), 89.49); // rounding on: 89.5 would be an A+
  assert.equal(GT.showMark(null), null);
});

test("a course with no marks yet: the targets are on everything left, not out of reach", () => {
  const rows = [row({ name: "Assignments", weight: 30, count: 4 }), row({ name: "Midterm", weight: 30 }), row({ name: "Final", weight: 40, isFinal: true })];
  const t = GT.finalTargets(course(rows));
  // there's no average to assume on the other 60%, and assuming 0 made even a D impossible
  assert.equal(t.on, "remaining");
  assert.equal(t.weight, 100);
  for (const [l, min] of [["A+", 90], ["A", 85], ["D", 50]]) {
    const x = t.targets.find((y) => y.letter === l);
    assert.equal(x.status, "needed", l);
    near(x.needed, min);
  }
  // the final's pass mark still holds
  const must = GT.finalTargets(course(rows.map((r) => (r.isFinal ? { ...r, mustPass: 60 } : r))));
  near(must.targets.find((y) => y.letter === "D").needed, 60);
  // with an assumption typed, or nothing but the final left, it's the final again
  assert.equal(GT.finalTargets(course(rows, { assume: 80 })).on, "final");
  assert.equal(GT.finalTargets(course([row({ name: "Final", weight: 100, isFinal: true })])).on, "final");
});

test("courses with no code and no title aren't repeats of each other", () => {
  const blank = (id, letter) => ({ ...course([], { final: { letter, percent: null } }), id, code: "", title: " " });
  const g = GT.gpa([blank("a", "A"), blank("b", "D")]);
  near(g.gpa, 2.5);
  assert.deepEqual(g.excluded, {});
});

test("a mark over 120 is kept but not counted, with the likely fix", () => {
  const slip = GT.parseMark("855");
  assert.equal(slip.value, undefined);
  assert.equal(slip.fix, "85.5");
  assert.equal(slip.error, "855% is over 120, so it isn’t counted.");
  assert.equal(GT.parseMark("25/20").error, "25/20 is 125%. That's over 120, so it isn’t counted.");
  assert.equal(GT.parseMark("146").value, undefined);
  const s = GT.rowStats(row({ weight: 20, count: 3, marks: ["855", "80", "110"] }));
  assert.equal(s.graded, 2);
  near(s.average, 95);
  assert.deepEqual(s.errors.map((e) => [e.item, e.fix]), [[0, "85.5"]]);
  assert.deepEqual(s.extra, [2]);
});

// MATH 1020U from the design: every number on its page
const calc2 = () => course([
  row({ name: "Quizzes", weight: 10, count: 5, drop: 1, marks: ["8/10", "6/10", "9/10", "", ""] }),
  row({ name: "Assignments", weight: 20, count: 4, marks: ["17/20", "85", "", ""] }),
  row({ name: "Labs", weight: 15, count: 5, marks: ["9.5/10", "10/10", "ex", "", ""] }),
  row({ name: "Midterm", weight: 20, marks: ["72"] }),
  row({ name: "Participation", weight: 5 }),
  row({ name: "Final exam", weight: 30, isFinal: true, mustPass: 50 }),
]);

test("the ruler: MATH 1020U's letters, from the pass mark up", () => {
  const ft = GT.finalTargets(calc2());
  const r = GT.ruler(ft);
  assert.equal(r.start, 40);
  assert.deepEqual(r.spaces.map((s) => [s.letter, s.from, s.to]), [["F", 0, 50], ["B-", 50, 55.21], ["B", 55.21, 68.54], ["B+", 68.54, 78.54], ["A-", 78.54, 95.21], ["A", 95.21, 100]]);
  assert.deepEqual(r.out, ["A+"]);
  assert.equal(r.least, "B-");
  assert.equal(r.sure, false); // only by passing the final
  const res = GT.courseResult(calc2());
  assert.equal(res.current.toFixed(2), "79.92");
  assert.equal(res.projected.toFixed(2), "80.41");
  assert.deepEqual([res.secured.toFixed(2), res.maximum.toFixed(2)], ["35.96", "91.96"]);
});

test("the ruler: one average on everything left, nothing in reach, and a letter already sure", () => {
  const part = GT.ruler(GT.finalTargets(course([row({ name: "Midterm", weight: 30, marks: ["90"] })])));
  assert.equal(part.start, 20);
  assert.deepEqual(part.spaces.map((s) => s.letter), ["F", "D", "C", "C+", "B-", "B", "B+", "A-", "A", "A+"]);
  assert.equal(part.spaces[1].from, 32.86);

  const gone = GT.finalTargets(course([row({ weight: 80, marks: ["10"] }), row({ weight: 20, isFinal: true })]));
  assert.deepEqual(GT.ruler(gone).spaces, [{ letter: "F", from: 0, to: 100 }]);
  assert.equal(GT.ruler(gone).least, null);
  assert.equal(gone.best, 28);

  const sure = GT.ruler(GT.finalTargets(course([row({ weight: 80, marks: ["95"] }), row({ weight: 20, isFinal: true })])));
  assert.equal(sure.least, "B");
  assert.ok(sure.sure);
  assert.equal(sure.spaces[0].letter, "B"); // no F: 76 is earned already

  // a mark on the boundary earns the letter of its space
  const c = calc2();
  for (const s of GT.ruler(GT.finalTargets(c)).spaces.slice(1)) {
    const filled = { ...c, rows: c.rows.map((x) => (x.isFinal ? { ...x, marks: [String(s.from)] } : x)) };
    assert.equal(GT.courseResult(filled, { assume: 79.9166666667 }).letter, s.letter);
  }
  const failed = GT.finalTargets(course([row({ weight: 50, marks: ["30"], mustPass: 50 }), row({ weight: 50 })]));
  assert.ok(failed.failed);
  assert.equal(GT.ruler(failed), null);
});

test("what the answer aims for: the letter chosen, the one you're at, or a D", () => {
  assert.equal(GT.aim({ letter: "A-" }, null), "A-");
  assert.equal(GT.aim({ letter: "F" }, null), "D");
  assert.equal(GT.aim({ letter: null }, null), "D");
  assert.equal(GT.aim({ letter: "A-" }, "B"), "B");
  assert.equal(GT.aim({ letter: "A-" }, "F"), "A-");
  assert.equal(GT.aim({ letter: "A-" }, "junk"), "A-");
});

test("an outline as text goes in and comes back out", () => {
  const o = GT.parseOutline("Labs, 20, 8\nQuizzes, 10%, 5, best 4\nMidterms\t30\t2\tranked 20/10\n\nFinal exam, 40, final, pass 50\nExtra, 3, bonus");
  assert.equal(o.error, null);
  assert.equal(o.total, 100);
  assert.deepEqual(o.rows.map((r) => [r.name, r.weight, r.count, r.drop, r.isFinal, r.mustPass, r.isBonus]), [["Labs", 20, 8, 0, false, null, false], ["Quizzes", 10, 5, 1, false, null, false], ["Midterms", 30, 2, 0, false, null, false], ["Final exam", 40, 1, 0, true, 50, false], ["Extra", 3, 1, 0, false, null, true]]);
  assert.deepEqual(o.rows[2].ranks, [20, 10]);
  assert.deepEqual(GT.parseOutline(GT.formatOutline(o.rows)), o);
  assert.equal(GT.parseOutline("Labs").error, "Labs needs a weight, such as 10.");
  assert.equal(GT.parseOutline("Labs, ten").error, "Labs needs a weight, such as 10.");
  assert.match(GT.parseOutline("Labs, 20, 2, best 4").error, /best 4/);
  assert.match(GT.parseOutline("Labs, 20, 2, wrst 1").error, /wrst 1/);
  assert.match(GT.parseOutline("Tests, 30, 2, ranked 20/5").error, /adding up to 30/);
  assert.deepEqual(GT.parseOutline("  \n").rows, []);
});

test("a program's target: a failed course is taken again, and its F leaves the average", () => {
  const fin = (code, letter, o) => course([], { code, final: { letter, percent: null }, term: "202609", ...o });
  const mine = [fin("A 1000U", "A"), fin("B 1000U", "B"), fin("C 1000U", "A-"), fin("D 1000U", "F"), fin("E 1000U", "B+")];
  const repeat = course([row({ weight: 50, marks: ["69.8"] }), row({ weight: 50, isFinal: true })], { code: "D 1000U", term: "202701" });
  const list = ["A 1000U", "B 1000U", "C 1000U", "D 1000U", "E 1000U", ...Array.from({ length: 33 }, (_, i) => `Z ${2000 + i}U`)].map((code) => ({ code }));
  const p = GT.programNeeds([...mine, repeat], list, 3, [], 3.5);
  assert.equal(p.credits, 37 * 3);
  near(p.needed, 3.5); // (3.5 × 41 − 14) ÷ 37
  assert.deepEqual(p.repeating, ["D 1000U"]);
  assert.equal(p.uneven, false);
  // not started again yet: still one to take
  assert.deepEqual(GT.programNeeds(mine, list, 3, [], 3.5).failed, ["D 1000U"]);
  // passed by PrereqFlow's account, no grade here: nothing to count either way
  assert.equal(GT.programNeeds(mine, list, 3, ["z 2000u"], 3.5).credits, 36 * 3);
  // nothing left
  assert.equal(GT.programNeeds([fin("A 1000U", "A")], [{ code: "A 1000U" }], 0, [], 3).needed, null);
});
