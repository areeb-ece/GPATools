const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const S = require("../js/sheet.js");

const fixture = () => {
  const b = fs.readFileSync(path.join(__dirname, "fixtures", "sample-grades.xlsx"));
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
};

// tiny zip writer so tests can build odd workbooks by hand
function zip(files, deflate) {
  const parts = [], central = [];
  let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const nm = Buffer.from(name), raw = Buffer.from(text);
    const data = deflate ? zlib.deflateRawSync(raw) : raw;
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(zlib.crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22);
    h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(zlib.crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24);
    c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, data);
    central.push(c, nm);
    off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(central);
  const e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(central.length / 2, 8); e.writeUInt16LE(central.length / 2, 10);
  e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  const b = Buffer.concat([...parts, cd, e]);
  return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);
}
const wbFiles = (sheetXml, sst) => ({
  "[Content_Types].xml": "<Types/>",
  "xl/workbook.xml": '<workbook xmlns:r="x"><sheets><sheet name="Tab &amp; One" sheetId="1" r:id="rId1"/></sheets></workbook>',
  "xl/_rels/workbook.xml.rels": '<Relationships><Relationship Id="rId1" Type="t" Target="/xl/worksheets/sheet1.xml"/></Relationships>',
  "xl/sharedStrings.xml": sst || "<sst/>",
  "xl/worksheets/sheet1.xml": `<worksheet><sheetData>${sheetXml}</sheetData></worksheet>`,
});

test("reads the fixture: sheets, merges, strings", async () => {
  const wb = await S.readXlsx(fixture());
  assert.deepEqual(wb.sheets.map((s) => s.name), ["Master Grades Sheet", "Fall 26", "Calc 2", "Phys Lab", "SLC"]);
  const f = wb.sheets[1];
  assert.deepEqual(f.merged.slice().sort(), ["A1:D1", "A17:D17", "F1:I1", "F17:I17", "K1:N1", "K17:N17"].sort());
  assert.equal(f.cells.A1.v, "Psych");
  assert.equal(wb.sheets[0].cells.B2.v, "PHY1010U");
});

test("works formulas out when no value is cached", async () => {
  const c = (await S.readXlsx(fixture())).sheets[2].cells;
  assert.equal(c.C4.f, "375/8/100");
  assert.equal(c.C4.v, 0.46875);
  assert.equal(c.C5.v, 0.28125);
  assert.equal(c.B2.v, (21.4 / 25) * 100);
});

test("evalFormula: arithmetic, refs, SUM, failures", () => {
  const cells = { A1: 2, A2: 3, A3: undefined, B1: "text", C1: null };
  const get = (r) => cells[r];
  const ev = (t) => S.evalFormula(t, get);
  assert.equal(ev("=1+2*3"), 7);
  assert.equal(ev("-(1+2)*3"), -9);
  assert.equal(ev("$A$1*A2"), 6);
  assert.equal(ev("A3+1"), 1);
  assert.equal(ev("SUM(A1:A3)"), 5);
  assert.equal(ev("SUM(A1:B1, 10)"), 12);
  assert.equal(ev("1/0"), null);
  assert.equal(ev("B1+1"), null);
  assert.equal(ev("C1+1"), null);
  assert.equal(ev("AVERAGE(A1:A2)"), null);
  assert.equal(ev("1+"), null);
  assert.equal(ev("Sheet2!A1"), null);
});

test("cycles come out null", async () => {
  const sheet = '<row><c r="A1"><f>B1+1</f></c><c r="B1"><f>A1+1</f></c><c r="C1"><f>1+1</f></c></row>';
  const wb = await S.readXlsx(zip(wbFiles(sheet)));
  const c = wb.sheets[0].cells;
  assert.equal(c.A1.v, null);
  assert.equal(c.B1.v, null);
  assert.equal(c.C1.v, 2);
});

test("hand-built workbook: deflate, rich text, entities, shared formulas, cached values", async () => {
  const sst = '<sst><si><t>Plain</t></si><si><r><t>Rich </t></r><r><rPr/><t xml:space="preserve">&amp; text</t></r></si></sst>';
  const sheet =
    '<row r="1"><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c><c r="C1" s="1"/></row>' +
    '<row r="2"><c r="A2"><v>4</v></c><c r="B2"><f t="shared" ref="B2:B3" si="0">A2*2</f><v>8</v></c>' +
    '<c r="B3"><f t="shared" si="0"/><v>10</v></c><c r="C2" t="inlineStr"><is><t>in line</t></is></c>' +
    '<c r="D2" t="str"><f>"x"</f><v>x</v></c><c r="E2" t="b"><v>1</v></c></row>';
  for (const deflate of [false, true]) {
    const wb = await S.readXlsx(zip(wbFiles(sheet, sst), deflate));
    const s = wb.sheets[0];
    assert.equal(s.name, "Tab & One");
    assert.equal(s.cells.A1.v, "Plain");
    assert.equal(s.cells.B1.v, "Rich & text");
    assert.equal(s.cells.C1, undefined);
    assert.deepEqual(s.cells.B2, { v: 8, f: "A2*2" });
    assert.deepEqual(s.cells.B3, { v: 10, f: null });
    assert.equal(s.cells.C2.v, "in line");
    assert.equal(s.cells.D2.v, "x");
    assert.equal(s.cells.E2.v, 1);
  }
});

test("errors on bad input", async () => {
  await assert.rejects(S.readXlsx(new TextEncoder().encode("hello, not a zip at all, just text").buffer), { message: "That isn't an .xlsx file." });
  await assert.rejects(S.readXlsx(new ArrayBuffer(0)), { message: "That isn't an .xlsx file." });
  await assert.rejects(S.readXlsx(zip({ "a.txt": "hi" })), { message: "That isn't an .xlsx file." });
  await assert.rejects(S.readXlsx(zip(wbFiles(""))), { message: "This spreadsheet is empty." });
});

const find = (courses, title) => courses.filter((c) => c.title === title);

test("toCourses: blocks, titles and counts", async () => {
  const { courses } = S.toCourses(await S.readXlsx(fixture()));
  const withRows = courses.filter((c) => c.rows.length);
  assert.equal(withRows.length, 9);
  assert.deepEqual(withRows.map((c) => c.title).sort(), ["Art", "Bio", "Calc 2", "Math", "Math (2)", "Phys Lab", "Psych", "SLC", "Stats"].sort());
  const math = find(courses, "Math")[0];
  assert.equal(math.from, "Fall 26 › Math");
  assert.deepEqual(math.rows.map((r) => [r.name, r.weight]), [["Quizzes", 20], ["Midterm", 30], ["Final Exam", 50]]);
  assert.deepEqual(math.rows.map((r) => r.marks[0]), ["85", "70", ""]);
  assert.deepEqual([math.credits, math.counts, math.term, math.bonus, math.final], [3, true, "202609", 0, null]);
  assert.deepEqual([math.rows[0].count, math.rows[0].drop, math.rows[0].ranks, math.rows[0].mustPass], [1, 0, null, null]);
  assert.match(math.id, /^c/);
  assert.match(math.rows[0].id, /^r/);
});

test("toCourses: formulas, weights and marks", async () => {
  const { courses, notes } = S.toCourses(await S.readXlsx(fixture()));
  const c = find(courses, "Calc 2")[0];
  assert.equal(c.from, "Calc 2");
  assert.deepEqual(c.rows.map((r) => r.weight), [10, 5, 46.875, 28.125, 10]);
  assert.deepEqual(c.rows.map((r) => r.marks[0]), ["21.4/25", "0", "45/60", "88.25", ""]);
  assert.deepEqual(c.rows.map((r) => r.isFinal), [false, false, false, false, true]);
  assert.ok(notes.includes("Calc 2: Readiness is 0 — clear it if it isn't graded yet."));
});

test("toCourses: bonus rows", async () => {
  const { courses } = S.toCourses(await S.readXlsx(fixture()));
  const lab = find(courses, "Phys Lab")[0];
  assert.deepEqual(lab.rows.map((r) => [r.name, r.weight, r.isBonus]), [["Labs", 50, false], ["Exam", 50, false], ["Bonus", 3, true]]);
  const slc = find(courses, "SLC")[0];
  assert.deepEqual(slc.rows.map((r) => r.isBonus), [false, false, true]);
  assert.equal(slc.rows[2].name, "SLC Bonus");
});

test("toCourses: a blank name that isn't over 100% is Unnamed", async () => {
  const sheet =
    '<row r="1"><c r="A1" t="inlineStr"><is><t>Assessment</t></is></c><c r="B1" t="inlineStr"><is><t>Mark</t></is></c><c r="C1" t="inlineStr"><is><t>Value</t></is></c></row>' +
    '<row r="2"><c r="A2" t="inlineStr"><is><t>Exam</t></is></c><c r="B2"><v>50</v></c><c r="C2"><v>0.6</v></c></row>' +
    '<row r="3"><c r="B3"><v>50</v></c><c r="C3"><v>0.4</v></c></row>';
  const { courses } = S.toCourses(await S.readXlsx(zip(wbFiles(sheet))));
  assert.equal(courses[0].title, "Tab & One");
  assert.deepEqual(courses[0].rows.map((r) => [r.name, r.isBonus]), [["Exam", false], ["Unnamed", false]]);
});

test("toCourses: master sheet", async () => {
  const { courses, notes } = S.toCourses(await S.readXlsx(fixture()));
  const phys = find(courses, "Physics 1")[0];
  assert.equal(phys.code, "PHY 1010U");
  assert.deepEqual(phys.final, { letter: "A", percent: 87.5 });
  assert.equal(phys.from, "Master Grades Sheet row 2");
  assert.equal(phys.rows.length, 0);
  const lin = find(courses, "Lin Alg (attempt 2)")[0];
  assert.deepEqual([lin.code, lin.final.letter], ["", "B+"]);
  assert.equal(find(courses, "Calc 1")[0].final.percent, 82.5);
  assert.equal(find(courses, "Chem").length, 0);
  assert.ok(notes.some((n) => n.includes('"Chem"') && n.includes("no letter")));
  // the GPA SCHEME table is not read as courses
  assert.equal(courses.filter((c) => c.final).length, 4);
  assert.equal(courses.filter((c) => c.title === "A+").length, 0);
});

test("toCourses: a block matching a master row", async () => {
  const wbk = await S.readXlsx(fixture());
  // Psych is a name-only master row: in progress, but takes the row's code
  const psych = find(S.toCourses(wbk).courses, "Psych")[0];
  assert.equal(psych.final, null);
  assert.equal(psych.code, "PSYC 1000U");
  // give Psych a letter: the block joins the master course and the letter wins
  wbk.sheets[0].cells.C5 = { v: "B-", f: null };
  const { courses } = S.toCourses(wbk);
  const joined = find(courses, "Psych");
  assert.equal(joined.length, 1);
  assert.equal(joined[0].final.letter, "B-");
  assert.equal(joined[0].rows.length, 3);
  assert.equal(joined[0].from, "Master Grades Sheet row 5");
});

test("toCourses: duplicate titles add a note", async () => {
  const { notes } = S.toCourses(await S.readXlsx(fixture()));
  assert.ok(notes.some((n) => n.startsWith("Fall 26:") && n.includes('"Math (2)"')));
});

test("toCourses: nothing recognisable", async () => {
  const wb = await S.readXlsx(zip(wbFiles('<row r="1"><c r="A1"><v>5</v></c></row>')));
  const r = S.toCourses(wb);
  assert.equal(r.courses.length, 0);
  assert.equal(r.notes.length, 1);
});

test("a sheet named for a term puts its courses in that term", () => {
  assert.equal(S.termFromName("Fall 26"), "202609");
  assert.equal(S.termFromName("winter 2027"), "202701");
  assert.equal(S.termFromName("Spring/Summer 27"), "202705");
  assert.equal(S.termFromName("Calc 2"), "");
});
