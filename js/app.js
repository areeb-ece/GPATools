/* GPA/TOOLS app shell: routing, the header's actions, toasts, the import dialog, and the
 * links to PrereqFlow and OTU Calendar. Pages are in views.js, saved data in store.js,
 * grade maths in grades.js.
 */
const App = (function () {
  "use strict";
  const { h } = Views;
  const $ = (s, r = document) => r.querySelector(s);
  let current = null; // the course page on screen: { update }
  let warnedSave = false;
  let ignoreHash = null; // a hash we set ourselves after drawing the page directly
  function setHash(hash) { if (location.hash !== hash) { ignoreHash = hash; location.hash = hash; } }

  // ── routing ───────────────────────────────────────────────────────────────
  function route() {
    const parts = location.hash.replace(/^#\/?/, "").split("/");
    const name = parts[0] || "overview";
    if (name === "course" && parts[1] && Store.data.courses.some((c) => c.id === parts[1])) return { name, id: parts[1] };
    if (name === "program") return { name };
    return { name: "overview" };
  }
  // Redraws the page and the sidebar. opts.focus: a selector to focus afterwards;
  // opts.title: move focus to the page title (after navigating).
  function render(opts = {}) {
    const r = route();
    const page = $("#page");
    let view;
    current = null;
    if (r.name === "course") { const v = Views.course(Store.data.courses.find((c) => c.id === r.id)); current = v; view = v.el; }
    else if (r.name === "program") view = Views.program();
    else view = Views.overview();
    page.replaceChildren(view);
    Views.renderSide($("#nav"), r);
    if (r.name !== "course") document.title = (r.name === "program" ? "Program" : "Overview") + " · GPA Tools";
    const f = opts.focus ? $(opts.focus) : opts.title ? $(".page-title", page) : null;
    if (f) f.focus({ preventScroll: false });
    if (opts.title) page.scrollTop = 0;
  }
  function afterEdit() {
    const ok = Store.commit();
    Views.renderSide($("#nav"), route());
    if (current) current.update();
    if (!ok && !warnedSave) { warnedSave = true; toast("Couldn't save: this browser's storage is full or blocked. Use Save .json to keep a copy."); }
  }
  function go(hash) {
    if (location.hash === hash) render({ title: true });
    else location.hash = hash;
  }
  function closeSide() { $("#side").classList.remove("open"); $("#sideToggle").setAttribute("aria-expanded", "false"); }

  // ── toast ─────────────────────────────────────────────────────────────────
  let toastTimer = 0, toastClear = 0;
  function toast(msg, action, ms = 7000) {
    const t = $("#toast");
    clearTimeout(toastTimer); clearTimeout(toastClear);
    t.replaceChildren(h("span", { text: msg }));
    if (action) t.append(h("button", { type: "button", onclick: () => { hideToast(); action.run(); } }, action.label));
    t.setAttribute("data-open", "");
    toastTimer = setTimeout(hideToast, ms);
  }
  function hideToast() {
    const t = $("#toast");
    t.removeAttribute("data-open");
    clearTimeout(toastClear);
    toastClear = setTimeout(() => { if (!t.hasAttribute("data-open")) t.replaceChildren(); }, 400);
  }

  // ── actions ───────────────────────────────────────────────────────────────
  function addCourse() {
    const c = Store.newCourse({ term: OTUSuite.termOf() });
    Store.data.courses.push(c);
    Store.commit();
    closeSide();
    setHash("#/course/" + c.id);
    render({ focus: "#cCode" });
  }
  function deleteCourse(c) {
    const i = Store.data.courses.indexOf(c);
    if (i < 0) return;
    Store.data.courses.splice(i, 1);
    Store.commit();
    setHash("#/overview");
    render({ title: true });
    toast(`Deleted ${Views.courseName(c) === "Untitled course" ? "the course" : Views.courseName(c)}`, { label: "Undo", run: () => {
      Store.data.courses.splice(Math.min(i, Store.data.courses.length), 0, c);
      Store.commit();
      render();
    } });
  }
  function addFromCalendar(term, list, quiet) {
    for (const k of list) Store.data.courses.push(Store.newCourse({ code: k.code, title: k.title, term, credits: 3, rows: [] }));
    Store.commit();
    render();
    if (!quiet) toast(`Added the ${OTUSuite.termLabel(term)} courses from OTU Calendar`);
  }
  function addFromPrereqFlow(codes, pf) {
    let first = null;
    for (const code of codes) {
      const pc = pf.courses.find((x) => x.code === code);
      const c = Store.newCourse({ code, title: pc ? pc.name : "", term: "", final: { letter: "", percent: null } });
      Store.data.courses.push(c);
      first = first || c;
    }
    Store.commit();
    if (first) go("#/course/" + first.id);
  }
  function gradeFromProgram(pc) {
    let c = Store.byCode(pc.code)[0];
    if (!c) {
      c = Store.newCourse({ code: pc.code, title: pc.name, term: "", final: { letter: "", percent: null } });
      Store.data.courses.push(c);
      Store.commit();
    }
    go("#/course/" + c.id);
  }
  function dismiss(key) {
    Store.data.settings.dismissed.push(key);
    Store.commit();
    render();
  }
  function loadSample() {
    Store.data.courses.push(...Store.sample());
    Store.commit();
    render({ title: true });
  }
  function saveJson() {
    const blob = new Blob([JSON.stringify(Store.data, null, 2) + "\n"], { type: "application/json" });
    const a = h("a", { href: URL.createObjectURL(blob), download: "gpatools-backup.json" });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Saved gpatools-backup.json. Keep it somewhere safe; Import brings it back.", null, 5000);
  }

  // ── import dialog ─────────────────────────────────────────────────────────
  function fileWell(id, accept, onFile, label) {
    const input = h("input", { class: "sr", type: "file", id, accept, onchange: () => { if (input.files[0]) onFile(input.files[0]); input.value = ""; } });
    const well = h("label", { class: "sd-drop", for: id,
      ondragover: (e) => { e.preventDefault(); well.setAttribute("data-over", ""); },
      ondragleave: () => well.removeAttribute("data-over"),
      ondrop: (e) => { e.preventDefault(); well.removeAttribute("data-over"); if (e.dataTransfer.files[0]) onFile(e.dataTransfer.files[0]); } },
      input, h("span", {}, h("b", { text: label }), " or drop it here"));
    return well;
  }

  function calendarPanel(close) {
    const sched = OTUSuite.readSchedule();
    const terms = Object.keys(sched.terms).sort().reverse();
    if (!terms.length) return h("div", { class: "ipanel" }, h("p", { text: "No schedule is saved yet. Import your schedule in OTU Calendar and its courses show up here." }),
      h("div", { class: "acts" }, h("a", { class: "sd-btn", href: OTUSuite.PATHS.calendar }, "Open OTU Calendar")));
    const boxes = [];
    const groups = terms.map((t) => h("fieldset", { class: "sd-fieldset" }, h("legend", { text: OTUSuite.termLabel(t) }),
      ...sched.terms[t].courses.map((c) => {
        const have = Store.hasCourseTerm(t, c.code);
        const inp = h("input", { type: "checkbox", checked: have ? null : true, disabled: have ? true : null });
        boxes.push({ t, c, inp, have });
        return h("label", { class: "sd-check" }, inp, h("span", {}, h("span", { class: "code", text: c.code }), c.title ? " " + c.title : "", have ? h("span", { class: "sd-tag sd-plain", text: "Added" }) : null));
      })));
    const add = h("button", { type: "button", class: "sd-btn sd-primary", onclick: () => {
      for (const t of terms) {
        const picked = boxes.filter((b) => b.t === t && !b.have && b.inp.checked).map((b) => b.c);
        if (picked.length) addFromCalendar(t, picked, true);
      }
      close();
      toast("Added the courses from OTU Calendar");
    } }, "Add courses");
    if (boxes.every((b) => b.have)) add.disabled = true;
    return h("div", { class: "ipanel" }, ...groups, h("div", { class: "acts" }, add));
  }

  function sheetPanel(close) {
    const out = h("div", { class: "ipreview", "aria-live": "polite" });
    async function read(file) {
      out.replaceChildren(h("p", { class: "sd-hint", text: "Reading…" }));
      let parsed;
      try {
        const wb = await GTSheet.readXlsx(await file.arrayBuffer());
        parsed = GTSheet.toCourses(wb);
      } catch (e) {
        out.replaceChildren(h("p", { class: "sd-error", role: "alert", text: (e && e.message) || "That file couldn't be read." }));
        return;
      }
      const list = parsed.courses || [];
      if (!list.length) { out.replaceChildren(h("p", { class: "sd-error", role: "alert", text: "No courses were found in that file." }), ...(parsed.notes || []).map((n) => h("p", { class: "sd-hint", text: n }))); return; }
      const boxes = list.map((c) => {
        const inp = h("input", { type: "checkbox", checked: true });
        const what = c.final && c.final.letter ? c.final.letter : `${(c.rows || []).length} assessments`;
        return { c, inp, el: h("label", { class: "sd-check pick" }, inp, h("span", {}, h("span", { class: "code", text: c.code || c.title || "Untitled course" }), c.code && c.title ? " " + c.title : "", h("span", { class: "from", text: ` ${c.from || ""}` }), h("span", { class: "sd-tag sd-plain", text: what }))) };
      });
      const add = h("button", { type: "button", class: "sd-btn sd-primary", onclick: () => {
        const have = new Set(Store.data.courses.map((c) => c.id));
        const picked = Store.clean({ courses: boxes.filter((b) => b.inp.checked).map((b) => b.c) }).courses;
        if (!picked.length) return;
        for (const c of picked) { if (have.has(c.id)) c.id = Store.uid(); Store.data.courses.push(c); }
        Store.commit();
        close();
        setHash("#/overview");
        render({ title: true });
        toast("Added the courses from the spreadsheet");
      } }, "Add selected");
      out.replaceChildren(...boxes.map((b) => b.el), ...(parsed.notes || []).map((n) => h("p", { class: "sd-hint", text: n })), h("div", { class: "acts" }, add));
    }
    return h("div", { class: "ipanel" }, fileWell("impXlsx", ".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", read, "Choose an .xlsx file"), out);
  }

  function backupPanel(close) {
    const out = h("div", { class: "ipreview", "aria-live": "polite" });
    async function read(file) {
      let parsed;
      try {
        const o = JSON.parse(await file.text());
        if (!o || typeof o !== "object" || !Array.isArray(o.courses)) throw new Error("bad");
        parsed = Store.clean(o);
      } catch (e) {
        out.replaceChildren(h("p", { class: "sd-error", role: "alert", text: "That isn't a GPA Tools backup. Choose a file saved with Save .json." }));
        return;
      }
      const replace = () => {
        const was = JSON.parse(JSON.stringify(Store.data));
        Store.replace(parsed);
        close(); setHash("#/overview"); render({ title: true });
        toast("Replaced everything with the backup", { label: "Undo", run: () => { Store.replace(was); render(); } });
      };
      const merge = () => {
        const have = new Set(Store.data.courses.map((c) => c.id));
        Store.data.courses.push(...parsed.courses.filter((c) => !have.has(c.id)));
        Store.commit();
        close(); render({ title: true });
        toast("Merged the courses from the backup");
      };
      out.replaceChildren(h("p", { text: "Merge adds the courses you don't have yet. Replace swaps everything here for the backup." }),
        h("div", { class: "acts" }, h("button", { type: "button", class: "sd-btn sd-primary", onclick: merge }, "Merge"), h("button", { type: "button", class: "sd-btn", onclick: replace }, "Replace everything")));
    }
    return h("div", { class: "ipanel" }, fileWell("impJson", ".json,application/json", read, "Choose a .json backup"), out);
  }

  function openImport(tab) {
    const opener = document.activeElement;
    const dlg = h("dialog", { class: "sd-dialog import", "aria-labelledby": "impTitle" });
    const close = () => dlg.close();
    const defs = [{ id: "cal", label: "OTU Calendar", make: calendarPanel }];
    if (window.GTSheet && GTSheet.readXlsx && GTSheet.toCourses) defs.push({ id: "xlsx", label: "Spreadsheet (.xlsx)", make: sheetPanel });
    defs.push({ id: "json", label: "Backup (.json)", make: backupPanel });
    const hasSchedule = Object.keys(OTUSuite.readSchedule().terms).length > 0;
    let sel = defs.find((d) => d.id === tab) ? tab : hasSchedule ? "cal" : defs[1].id;
    const tabs = defs.map((d) => ({ d, panel: h("div", { role: "tabpanel", id: "ip-" + d.id, "aria-labelledby": "it-" + d.id }, d.make(close)),
      btn: h("button", { type: "button", class: "sd-tab", role: "tab", id: "it-" + d.id, "aria-controls": "ip-" + d.id, onclick: () => pick(d.id), onkeydown: (e) => {
        const i = defs.indexOf(d), n = e.key === "ArrowRight" ? i + 1 : e.key === "ArrowLeft" ? i - 1 : e.key === "Home" ? 0 : e.key === "End" ? defs.length - 1 : null;
        if (n === null) return;
        e.preventDefault(); pick(defs[(n + defs.length) % defs.length].id, true);
      } }, d.label) }));
    function pick(id, focus) {
      sel = id;
      tabs.forEach((t) => { const on = t.d.id === id; t.btn.setAttribute("aria-selected", String(on)); t.btn.tabIndex = on ? 0 : -1; t.panel.hidden = !on; if (on && focus) t.btn.focus(); });
    }
    dlg.append(
      h("header", {}, h("h2", { id: "impTitle", text: "Import" }), h("button", { type: "button", class: "sd-x", "aria-label": "Close", onclick: close }, "×")),
      h("div", { class: "sd-body" }, h("div", { class: "sd-tabs", role: "tablist", "aria-label": "Where to import from" }, tabs.map((t) => t.btn)), tabs.map((t) => t.panel)));
    dlg.addEventListener("click", (e) => { if (e.target === dlg) close(); });
    dlg.addEventListener("close", () => { dlg.remove(); if (opener && document.contains(opener)) opener.focus(); });
    document.body.append(dlg);
    pick(sel);
    dlg.showModal();
    tabs.find((t) => t.d.id === sel).btn.focus();
  }

  // ── start ─────────────────────────────────────────────────────────────────
  function init() {
    Store.load();
    $("#btnAdd").addEventListener("click", addCourse);
    $("#btnImport").addEventListener("click", () => openImport());
    $("#btnSave").addEventListener("click", saveJson);
    $("#sideToggle").addEventListener("click", () => {
      const open = $("#side").classList.toggle("open");
      $("#sideToggle").setAttribute("aria-expanded", String(open));
    });
    $("#nav").addEventListener("click", (e) => { if (e.target.closest("a")) closeSide(); });
    addEventListener("hashchange", () => { closeSide(); if (ignoreHash === location.hash) { ignoreHash = null; return; } ignoreHash = null; render({ title: true }); });
    // another tool or tab changed something we read or save
    OTUSuite.onChange((key) => { if (key !== OTUSuite.KEYS.grades) render(); });
    addEventListener("storage", (e) => { if (e.key === Store.KEY || e.key === null) { Store.load(); render(); } });

    if (!(window.SiteDesign && SiteDesign.open)) {
      const b = $("#btnTheme");
      const set = (t) => {
        document.documentElement.dataset.theme = t;
        try { localStorage.setItem("gpatools.theme", t); } catch (e) { /* not saved */ }
        b.textContent = t === "light" ? "Dark" : "Light";
      };
      b.hidden = false;
      b.textContent = document.documentElement.dataset.theme === "light" ? "Dark" : "Light";
      b.addEventListener("click", () => set(document.documentElement.dataset.theme === "light" ? "dark" : "light"));
    }
    render();
  }

  return { init, render, afterEdit, go, toast, addCourse, deleteCourse, addFromCalendar, addFromPrereqFlow, gradeFromProgram, dismiss, loadSample, openImport };
})();
App.init();
