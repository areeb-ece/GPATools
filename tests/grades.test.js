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
  assert.deepEqual(GT.parseMark("146"), { value: 146 }); // over 100: bonus inside the item
  assert.deepEqual(GT.parseMark(""), { empty: true });
  assert.deepEqual(GT.parseMark("EX"), { excused: true });
  assert.ok(GT.parseMark("abc").error);
  assert.ok(GT.parseMark("3/0").error);
});

test("a spreadsheet-style course: weighted sum, bonus row over 100%", () => {
  // like the spreadsheet: rows of mark × value, plus an unnamed 3% bonus row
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
