const test = require("node:test");
const assert = require("node:assert/strict");
const S = require("../js/suite.js");

function memory() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), m };
}

test("term labels and codes", () => {
  assert.equal(S.termLabel("202609"), "Fall 2026");
  assert.equal(S.termLabel("202701"), "Winter 2027");
  assert.equal(S.termLabel("202705"), "Spring/Summer 2027");
  assert.equal(S.termLabel(""), "No term");
  assert.equal(S.termCode("fall", 2026), "202609");
  assert.equal(S.termCode("nope", 2026), "");
  assert.equal(S.termOf(new Date(2026, 11, 20)), "202609");
  assert.equal(S.termOf(new Date(2027, 0, 5)), "202701");
});

test("schedule: saved per term, merged by course code, forgotten", () => {
  const st = memory();
  S.use(st);
  S.saveScheduleTerm("202609", [
    { code: "math1010u", title: "Calculus I", crn: "40001", kind: "Lecture" },
    { code: "MATH 1010U", title: "Calculus I", crn: "40002", kind: "Tutorial" },
    { code: "PHY 1010U", title: "Physics I", crn: "40003", kind: "Lecture" },
  ]);
  S.saveScheduleTerm("202701", [{ code: "MATH 1020U", title: "Calculus II", crn: "50001", kind: "Lecture" }]);
  const s = S.readSchedule();
  assert.deepEqual(Object.keys(s.terms).sort(), ["202609", "202701"]);
  assert.deepEqual(s.terms["202609"].courses[0], { code: "MATH 1010U", title: "Calculus I", crns: ["40001", "40002"], kinds: ["Lecture", "Tutorial"] });
  // re-importing a term replaces it
  S.saveScheduleTerm("202609", [{ code: "ENGR 1015U", title: "Intro", crn: "1" }]);
  assert.equal(S.readSchedule().terms["202609"].courses.length, 1);
  S.forgetSchedule("202609");
  assert.deepEqual(Object.keys(S.readSchedule().terms), ["202701"]);
  S.forgetSchedule();
  assert.equal(st.getItem(S.KEYS.schedule), null);
  // junk is ignored
  st.setItem(S.KEYS.schedule, "{not json");
  assert.deepEqual(S.readSchedule(), { terms: {} });
  st.setItem(S.KEYS.schedule, JSON.stringify({ terms: { bad: { courses: [] }, "202609": { courses: [{ code: "" }, 5] } } }));
  assert.deepEqual(S.readSchedule(), { terms: {} });
});

test("grades round-trip", () => {
  S.use(memory());
  S.writeGrades({ "MATH 1010U": { letter: "B+", points: 3.3, percent: 79, final: true, term: "202609", credits: 3 }, "PHY 1010U": { letter: "A", points: 4, percent: null, final: false, term: "202609", credits: 3 } }, 3.65);
  const g = S.readGrades();
  assert.equal(g.cgpa, 3.65);
  assert.equal(g.courses["MATH 1010U"].letter, "B+");
  assert.equal(g.courses["PHY 1010U"].final, false);
  S.writeGrades({});
  assert.deepEqual(S.readGrades(), { cgpa: null, courses: {} });
});

test("PrereqFlow's saved chart and plan are read, not written", () => {
  const st = memory();
  S.use(st);
  assert.equal(S.readPrereqFlow(), null);
  st.setItem(S.KEYS.pfSession, JSON.stringify({ savedAt: 1, data: { programs: ["Electrical Engineering 2026-2027"], filter: "Electrical Engineering 2026-2027", courses: [{ code: "ELEE 2200U", name: "Circuits", semester: 3, programs: ["Electrical Engineering 2026-2027"] }] } }));
  st.setItem(S.KEYS.pfPlan, JSON.stringify({ completed: ["math1010u"], goals: ["ELEE 2200U"] }));
  const p = S.readPrereqFlow();
  assert.equal(p.program, "Electrical Engineering 2026-2027");
  assert.equal(p.courses[0].semester, 3);
  assert.deepEqual(p.completed, ["MATH 1010U"]);
  assert.deepEqual(p.goals, ["ELEE 2200U"]);
  assert.deepEqual(p.slots, {});
  // elective slots, and the courses chosen for them
  st.setItem(S.KEYS.pfSession, JSON.stringify({ data: { programs: ["P"], filter: "P", electives: { slots: { P: [7, "8", "x"], Q: 5 } }, courses: [{ code: "ENGR 4000U", semester: 7, programs: ["P"], electiveIn: ["P"] }] } }));
  const e = S.readPrereqFlow();
  assert.deepEqual(e.slots, { P: [7, 8] });
  assert.deepEqual(e.courses[0].electiveIn, ["P"]);
});
