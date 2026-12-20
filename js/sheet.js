/* GPA/TOOLS spreadsheet importer. Reads a student's grade workbook (.xlsx) and turns it
 * into courses in the format of grades.js. No DOM, no dependencies, no eval: the page and
 * the tests (node --test) share it.
 *
 * What it reads
 *  - Course tables. A header row reads "Assessment", "Mark", "Value" (and maybe "Weighted").
 *    A sheet can hold many tables, side by side and stacked. A table's title is the text
 *    just above its "Assessment" cell (a merged title cell counts); with none, the sheet's
 *    name is the title. Rows run down until "Final Average" or "Check Total" in the first
 *    column, three blank rows in a row, or the next "Assessment" header.
 *  - Each row: name, mark, value. Value is a fraction of 1 (0.1 is 10%); above 1 it is
 *    already a percent. Rows with an empty, zero or non-numeric value are template spares
 *    and are skipped. A mark written as =(21.4/25)*100 is kept as "21.4/25".
 *  - A master sheet: a header row with "Course" and "Letter Grade" (optionally "Course Code"
 *    and "GPA"; a header-less number column right after GPA is the percent). A row with a
 *    letter is a finished course. A table with the same title as a master row joins it.
 *    The letter stays the grade: the rows are history. Tables with no master row are
 *    courses in progress.
 *
 * Marks and weights stay strings and percents, as grades.js expects. The importer can't
 * know how many items an assessment has, drops, ranks or must-pass rules, so it leaves
 * the defaults (count 1, drop 0, ranks null, mustPass null).
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) module.exports = factory();
  else root.GTSheet = factory();
})(typeof self !== "undefined" ? self : this, function () {
  "use strict";

  const NOT_XLSX = "That isn't an .xlsx file.";
  const EMPTY = "This spreadsheet is empty.";
  const LETTERS = ["A+", "A", "A-", "B+", "B", "B-", "C+", "C", "D", "F"];

  // ── small helpers ─────────────────────────────────────────────────────────
  const colIndex = (s) => s.split("").reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
  function colName(i) {
    let s = "";
    for (i += 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  }
  function parseRef(ref) {
    const m = /^\$?([A-Za-z]{1,3})\$?(\d+)$/.exec(ref);
    return m ? { col: colIndex(m[1].toUpperCase()), row: +m[2] } : null;
  }
  const refOf = (row, col) => colName(col) + row;
  const rid = (p) => p + Math.random().toString(36).slice(2, 10);
  // 5-line copy of GT.normCode so this file never needs GT at load time
  function normCode(s) {
    const m = String(s || "").trim().match(/^([A-Za-z]{2,5})\s*(\d{3,4})([A-Za-z]?)$/);
    return m ? `${m[1].toUpperCase()} ${m[2]}${(m[3] || "").toUpperCase()}` : String(s || "").trim().toUpperCase().replace(/\s+/g, " ");
  }

  // ── XML bits (regex only: DOMParser doesn't exist in Node) ────────────────
  function unxml(s) {
    return s.replace(/&(#x[0-9a-fA-F]+|#\d+|lt|gt|amp|quot|apos);/g, (m, e) => {
      if (e[0] === "#") {
        const code = e[1] === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        try { return String.fromCodePoint(code); } catch (_) { return m; }
      }
      return { lt: "<", gt: ">", amp: "&", quot: '"', apos: "'" }[e];
    });
  }
  function attrs(s) {
    const out = {};
    const re = /([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g;
    let m;
    while ((m = re.exec(s))) out[m[1]] = unxml(m[2] !== undefined ? m[2] : m[3]);
    return out;
  }
  // all <t> text inside a fragment (plain text or rich-text runs), phonetic hints left out
  function textOf(xml) {
    xml = xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "");
    let out = "";
    const re = /<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g;
    let m;
    while ((m = re.exec(xml))) out += m[1] ? unxml(m[1]) : "";
    return out;
  }

  // ── zip ───────────────────────────────────────────────────────────────────
  async function inflateRaw(bytes) {
    const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }
  // → { "xl/workbook.xml": () => Promise<string>, ... }
  function readZip(buf) {
    const bytes = new Uint8Array(buf);
    const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 65535); i--) {
      if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
    }
    if (eocd < 0) throw new Error(NOT_XLSX);
    const count = dv.getUint16(eocd + 10, true);
    let p = dv.getUint32(eocd + 16, true);
    const dec = new TextDecoder("utf-8");
    const files = {};
    for (let n = 0; n < count; n++) {
      if (p + 46 > bytes.length || dv.getUint32(p, true) !== 0x02014b50) throw new Error(NOT_XLSX);
      const method = dv.getUint16(p + 10, true);
      const csize = dv.getUint32(p + 20, true);
      const nameLen = dv.getUint16(p + 28, true);
      const extraLen = dv.getUint16(p + 30, true);
      const commentLen = dv.getUint16(p + 32, true);
      const local = dv.getUint32(p + 42, true);
      const name = dec.decode(bytes.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + extraLen + commentLen;
      files[name] = async () => {
        if (local + 30 > bytes.length || dv.getUint32(local, true) !== 0x04034b50) throw new Error(NOT_XLSX);
        const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
        const raw = bytes.subarray(start, start + csize);
        if (method === 0) return dec.decode(raw);
        if (method === 8) return dec.decode(await inflateRaw(raw));
        throw new Error(NOT_XLSX);
      };
    }
    return files;
  }

  // ── formulas: numbers, + - * /, parentheses, cell refs, SUM(range) ────────
  // getCell(ref) → number | string for a filled cell, undefined for an empty one (counts
  // as 0), null when its value can't be worked out. Returns a number, or null.
  function evalFormula(text, getCell) {
    const FAIL = {};
    const fail = () => { throw FAIL; };
    const src = String(text || "").replace(/^\s*=/, "");
    const toks = [];
    const re = /\s*(?:([A-Za-z_][A-Za-z0-9_.]*)(?=\s*\()|(\$?[A-Za-z]{1,3}\$?\d+)|(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|([-+*\/(),:]))/y;
    let pos = 0;
    while (pos < src.length && src.slice(pos).trim() !== "") {
      re.lastIndex = pos;
      const m = re.exec(src);
      if (!m) return null;
      pos = re.lastIndex;
      toks.push(m[1] ? { k: "fn", v: m[1].toUpperCase() } : m[2] ? { k: "ref", v: m[2] } : m[3] ? { k: "num", v: parseFloat(m[3]) } : { k: "op", v: m[4] });
    }
    let i = 0;
    const peek = () => toks[i];
    const isOp = (v) => peek() && peek().k === "op" && peek().v === v;
    const cellNum = (ref) => {
      const v = getCell(ref.replace(/\$/g, "").toUpperCase());
      if (v === undefined || v === "") return 0;
      if (typeof v !== "number" || !isFinite(v)) fail();
      return v;
    };
    function expr() {
      let a = term();
      while (isOp("+") || isOp("-")) { const op = toks[i++].v; const b = term(); a = op === "+" ? num(a) + num(b) : num(a) - num(b); }
      return a;
    }
    function term() {
      let a = unary();
      while (isOp("*") || isOp("/")) {
        const op = toks[i++].v;
        const b = num(unary());
        if (op === "/" && b === 0) fail();
        a = op === "*" ? num(a) * b : num(a) / b;
      }
      return a;
    }
    function unary() {
      if (isOp("-")) { i++; return -num(unary()); }
      if (isOp("+")) { i++; return num(unary()); }
      return primary();
    }
    const num = (x) => (typeof x === "number" ? x : fail());
    function primary() {
      const t = toks[i++];
      if (!t) fail();
      if (t.k === "num") return t.v;
      if (t.k === "ref") {
        if (isOp(":")) {
          i++;
          const e = toks[i++];
          if (!e || e.k !== "ref") fail();
          return range(t.v, e.v);
        }
        return cellNum(t.v);
      }
      if (t.k === "op" && t.v === "(") {
        const v = expr();
        if (!isOp(")")) fail();
        i++;
        return v;
      }
      if (t.k === "fn" && t.v === "SUM" && isOp("(")) {
        i++;
        let total = 0;
        if (!isOp(")")) {
          for (;;) {
            const v = expr();
            total += Array.isArray(v) ? v.reduce((s, x) => s + x, 0) : v;
            if (isOp(",")) { i++; continue; }
            break;
          }
        }
        if (!isOp(")")) fail();
        i++;
        return total;
      }
      return fail();
    }
    // a range is only valid inside SUM, and there it ignores empty and text cells
    function range(a, b) {
      const p = parseRef(a), q = parseRef(b);
      if (!p || !q) fail();
      const vals = [];
      for (let r = Math.min(p.row, q.row); r <= Math.max(p.row, q.row); r++)
        for (let c = Math.min(p.col, q.col); c <= Math.max(p.col, q.col); c++) {
          const v = getCell(refOf(r, c));
          if (v === null) fail();
          if (typeof v === "number") vals.push(v);
        }
      return vals;
    }
    try {
      if (!toks.length) return null;
      const v = expr();
      if (i < toks.length || typeof v !== "number" || !isFinite(v)) return null;
      return v;
    } catch (e) {
      if (e === FAIL) return null;
      throw e;
    }
  }

  // ── workbook ──────────────────────────────────────────────────────────────
  function parseSheet(xml, shared) {
    const cells = {};
    const re = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
    let m;
    while ((m = re.exec(xml))) {
      const a = attrs(m[1]);
      const body = m[2];
      if (!a.r || body === undefined) continue; // self-closing: empty cell
      const fm = /<f\b([^>]*?)(?:\/>|>([\s\S]*?)<\/f>)/.exec(body);
      const f = fm && fm[2] !== undefined && fm[2] !== "" ? unxml(fm[2]) : null;
      const vm = /<v\b[^>]*?(?:\/>|>([\s\S]*?)<\/v>)/.exec(body);
      const raw = vm && vm[1] !== undefined ? unxml(vm[1]) : null;
      let v = null;
      if (a.t === "inlineStr") v = textOf(body);
      else if (raw !== null) {
        if (a.t === "s") v = shared[+raw] !== undefined ? shared[+raw] : null;
        else if (a.t === "str") v = raw;
        else if (a.t === "b") v = raw === "1" ? 1 : 0;
        else if (a.t === "e") v = null;
        else v = raw.trim() !== "" && isFinite(+raw) ? +raw : null;
      }
      if (v === null && f === null) continue;
      cells[a.r.toUpperCase()] = { v, f };
    }
    const merged = [];
    const mre = /<mergeCell\b([^>]*?)\/?>/g;
    while ((m = mre.exec(xml))) { const a = attrs(m[1]); if (a.ref) merged.push(a.ref); }
    // files without cached values: work formulas out ourselves
    const state = {};
    const resolve = (ref) => {
      const c = cells[ref];
      if (!c) return undefined;
      if (c.v !== null || c.f === null) return c.v;
      if (state[ref] === 1) return null; // cycle
      if (state[ref] === 2) return c.v;
      state[ref] = 1;
      const v = evalFormula(c.f, resolve);
      state[ref] = 2;
      c.v = v;
      return v;
    };
    for (const ref of Object.keys(cells)) resolve(ref);
    return { cells, merged };
  }

  async function readXlsx(arrayBuffer) {
    let files;
    try { files = readZip(arrayBuffer); } catch (e) { throw new Error(NOT_XLSX); }
    if (!files["xl/workbook.xml"]) throw new Error(NOT_XLSX);
    const read = async (name) => (files[name] ? files[name]() : "");
    let wb, rels, sst;
    try {
      wb = await read("xl/workbook.xml");
      rels = await read("xl/_rels/workbook.xml.rels");
      sst = await read("xl/sharedStrings.xml");
    } catch (e) { throw new Error(NOT_XLSX); }
    const targets = {};
    for (const m of rels.matchAll(/<Relationship\b([^>]*?)\/?>/g)) {
      const a = attrs(m[1]);
      if (a.Id && a.Target) targets[a.Id] = a.Target.startsWith("/") ? a.Target.slice(1) : "xl/" + a.Target.replace(/^\.\//, "");
    }
    const shared = [];
    for (const m of sst.matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)) shared.push(m[1] ? textOf(m[1]) : "");
    const sheets = [];
    for (const m of wb.matchAll(/<sheet\b([^>]*?)\/?>/g)) {
      const a = attrs(m[1]);
      const path = targets[a["r:id"] || a.id];
      if (!a.name || !path || !files[path]) continue;
      let parsed;
      try { parsed = parseSheet(await files[path](), shared); } catch (e) { throw new Error(NOT_XLSX); }
      sheets.push({ name: a.name, cells: parsed.cells, merged: parsed.merged });
    }
    if (!sheets.length || sheets.every((s) => !Object.keys(s.cells).length)) throw new Error(EMPTY);
    return { sheets };
  }

  // ── workbook → courses ────────────────────────────────────────────────────
  const clean4 = (x) => Math.round(x * 1e4) / 1e4;
  const clean6 = (x) => Math.round(x * 1e6) / 1e6;
  const MARK_FRACTION = /^\(?\s*([\d.]+)\s*\/\s*([\d.]+)\s*\)?\s*\*\s*100$/;

  // A sheet named for a term ("Fall 26", "Winter 2027", "Spring/Summer 27") puts its
  // courses in that term, as a Banner code ("202609").
  function termFromName(name) {
    const m = /^\s*(fall|winter|spring(?:\s*\/\s*summer)?|summer)\s*'?\s*(\d{2}|\d{4})\s*$/i.exec(String(name || ""));
    if (!m) return "";
    const y = m[2].length === 2 ? "20" + m[2] : m[2];
    const s = m[1].toLowerCase();
    return y + (s === "fall" ? "09" : s === "winter" ? "01" : "05");
  }

  function toCourses(workbook) {
    const notes = [];
    const courses = [];
    const sheets = workbook.sheets || [];

    const cellAt = (sh, r, c) => sh.cells[refOf(r, c)];
    const textAt = (sh, r, c) => {
      const x = cellAt(sh, r, c);
      return x && x.v !== null && x.v !== undefined ? String(x.v).trim() : "";
    };
    const numAt = (sh, r, c) => {
      const x = cellAt(sh, r, c);
      if (!x) return null;
      if (typeof x.v === "number") return x.v;
      if (typeof x.v === "string" && x.v.trim() !== "" && isFinite(+x.v)) return +x.v;
      return null;
    };
    const empty = (sh, r, c) => { const x = cellAt(sh, r, c); return !x || x.v === null || x.v === ""; };
    const low = (s) => s.trim().toLowerCase().replace(/\s+/g, " ");

    // title: text right above the header, or a merged range covering that spot
    function titleAbove(sh, r, c) {
      if (r > 1) {
        const t = textAt(sh, r - 1, c);
        if (t && !/^(final average|check total|assessment)$/i.test(t)) return t;
        for (const ref of sh.merged) {
          const [a, b] = ref.split(":");
          const p = parseRef(a), q = parseRef(b || a);
          if (p && q && r - 1 >= p.row && r - 1 <= q.row && c >= p.col && c <= q.col) {
            const t2 = textAt(sh, p.row, p.col);
            if (t2) return t2;
          }
        }
      }
      return sh.name;
    }

    // ── master sheet ──
    const master = []; // { title, code, final, from, rows: [] }
    const nameOnly = {}; // lower title → code, for master rows with no letter
    for (const sh of sheets) {
      let head = null;
      for (const ref of Object.keys(sh.cells)) {
        const p = parseRef(ref);
        if (!p || low(textAt(sh, p.row, p.col)) !== "course") continue;
        for (let c = 0; c < 60; c++) if (low(textAt(sh, p.row, c)) === "letter grade") { head = { row: p.row, course: p.col, letter: c }; break; }
        if (head) break;
      }
      if (!head) continue;
      const find = (label) => { for (let c = 0; c < 60; c++) if (low(textAt(sh, head.row, c)) === label) return c; return -1; };
      const codeCol = find("course code");
      const gpaCol = find("gpa");
      const pctCol = gpaCol >= 0 && empty(sh, head.row, gpaCol + 1) ? gpaCol + 1 : -1;
      const last = Math.max(...Object.keys(sh.cells).map((k) => (parseRef(k) || { row: 0 }).row));
      for (let r = head.row + 1; r <= last; r++) {
        const name = textAt(sh, r, head.course);
        if (!name) continue;
        const letter = textAt(sh, r, head.letter).toUpperCase().replace(/\s+/g, "");
        const code = codeCol >= 0 && textAt(sh, r, codeCol) ? normCode(textAt(sh, r, codeCol)) : "";
        if (!letter) {
          if (gpaCol >= 0 && !empty(sh, r, gpaCol)) notes.push(`${sh.name}: "${name}" has a GPA but no letter grade, so it was skipped.`);
          else nameOnly[low(name)] = code;
          continue;
        }
        if (!LETTERS.includes(letter)) {
          notes.push(`${sh.name}: "${name}" has the letter "${textAt(sh, r, head.letter)}", which isn't on the scale, so it was skipped.`);
          continue;
        }
        const pct = pctCol >= 0 ? numAt(sh, r, pctCol) : null;
        master.push({ title: name, code, final: { letter, percent: pct }, from: `${sh.name} row ${r}`, rows: [] });
      }
      break; // one master sheet
    }

    // ── course blocks ──
    const blocks = [];
    sheets.forEach((sh, si) => {
      const heads = [];
      for (const ref of Object.keys(sh.cells)) {
        const p = parseRef(ref);
        if (!p || low(textAt(sh, p.row, p.col)) !== "assessment") continue;
        if (low(textAt(sh, p.row, p.col + 1)) === "mark" && low(textAt(sh, p.row, p.col + 2)) === "value") heads.push(p);
      }
      heads.sort((a, b) => a.row - b.row || a.col - b.col);
      const seen = {};
      for (const h of heads) {
        const base = titleAbove(sh, h.row, h.col);
        const key = low(base);
        seen[key] = (seen[key] || 0) + 1;
        let title = base;
        if (seen[key] > 1) {
          title = `${base} (${seen[key]})`;
          notes.push(`${sh.name}: a second "${base}" block was imported as "${title}". Untick it in the preview if it's a what-if copy.`);
        }
        blocks.push({ sh, si, h, base, title, rows: readRows(sh, h) });
      }
    });

    function readRows(sh, h) {
      const cand = [];
      let blanks = 0;
      const last = Math.max(...Object.keys(sh.cells).map((k) => (parseRef(k) || { row: 0 }).row));
      for (let r = h.row + 1; r <= last; r++) {
        const name = textAt(sh, r, h.col);
        if (/^(final average|check total)\b/i.test(name) || low(name) === "assessment") break;
        if (!name && empty(sh, r, h.col + 1) && empty(sh, r, h.col + 2)) {
          if (++blanks >= 3) break;
          continue;
        }
        blanks = 0;
        const value = numAt(sh, r, h.col + 2);
        if (value === null || value === 0) continue;
        // a spare template row: no name and no mark, only a weight
        if (!name && empty(sh, r, h.col + 1)) continue;
        cand.push({ r, name, value, mark: cellAt(sh, r, h.col + 1) });
      }
      const total = cand.reduce((s, x) => s + x.value, 0);
      const without = cand.filter((x) => x.name).reduce((s, x) => s + x.value, 0);
      const bonusBlank = total > 1.001 && without <= 1.001;
      return cand.map((x) => {
        const weight = clean6((x.value > 1 ? x.value : x.value * 100));
        let name = x.name, isBonus = /bonus/i.test(name);
        if (!name) { name = bonusBlank ? "Bonus" : "Unnamed"; isBonus = bonusBlank; }
        return {
          id: rid("r"), name, weight, count: 1, marks: [markOf(x.mark)], drop: 0, ranks: null,
          isFinal: /final/i.test(name) && !/final average/i.test(name), mustPass: null, isBonus,
        };
      });
    }
    function markOf(c) {
      if (!c) return "";
      if (c.f) { const m = MARK_FRACTION.exec(c.f.trim()); if (m) return `${m[1]}/${m[2]}`; }
      if (typeof c.v === "number") return String(clean4(c.v));
      if (typeof c.v === "string") return c.v.trim();
      return "";
    }

    // ── combine ──
    for (const m of master) courses.push(m);
    for (const b of blocks) {
      const hit = master.find((m) => !m.rows.length && low(m.title) === low(b.title));
      const course = hit || {
        title: b.title, code: nameOnly[low(b.title)] || "", final: null,
        from: b.sh.name === b.title ? b.title : `${b.sh.name} › ${b.title}`, rows: [],
        term: termFromName(b.sh.name),
      };
      course.rows = b.rows;
      if (!hit) courses.push(course);
      const zeros = b.rows.filter((r) => r.marks[0] === "0").map((r) => r.name);
      if (zeros.length) notes.push(`${course.title}: ${zeros.join(", ")} ${zeros.length === 1 ? "is" : "are"} 0 — clear ${zeros.length === 1 ? "it" : "them"} if ${zeros.length === 1 ? "it isn't" : "they aren't"} graded yet.`);
    }
    if (!courses.length) notes.push("No course tables or master grades sheet were found in this file.");

    return {
      courses: courses.map((c) => ({
        id: rid("c"), code: c.code, title: c.title, term: c.term || "", credits: 3, counts: true,
        final: c.final, bonus: 0, rows: c.rows, from: c.from,
      })),
      notes,
    };
  }

  return { readXlsx, toCourses, evalFormula, termFromName };
});
