/* GPA Tools app shell: routing, tabs, every change to saved work (with its undo), backups, and
 * the links to PrereqFlow and OTU Calendar. Pages are in views.js, dialogs in dialogs.js, saved
 * data in store.js, grade maths in grades.js.
 */
const App = (function () {
  "use strict";
  const { h } = SuiteUI;
  const $ = (q, r = document) => r.querySelector(q);
  let current = null; // the course page on screen: { update, onScroll }
  let failing = false; // the browser isn't saving

  // ── routing ───────────────────────────────────────────────────────────────
  // With no address of its own the page opens on the course used last, unless its term is over
  // or it's finished.
  function route() {
    const parts = location.hash.replace(/^#\/?/, "").split("/"), cs = Store.data.courses;
    if (parts[0] === "course" && cs.some((c) => c.id === parts[1])) return { name: "course", id: parts[1] };
    if (parts[0] === "program" || parts[0] === "overview") return { name: parts[0] };
    if (!parts[0]) {
      const c = cs.find((x) => x.id === Store.data.settings.last);
      if (c && Views.tabCourses().includes(c) && !Store.derived().res[c.id].complete && (!c.term || c.term >= OTUSuite.termOf())) return { name: "course", id: c.id };
    }
    return { name: "overview" };
  }

  // Redraws the page and the tabs. Focus goes to opts.focus (a selector), to the page's title
  // (opts.title, after navigating), or back to what had it.
  function render(opts = {}) {
    const page = $("#page"), had = document.activeElement && document.activeElement.id;
    MarkBar.hide();
    if (Store.unreadable !== null) {
      current = null;
      $("#tabs").replaceChildren();
      page.replaceChildren(Views.unreadable());
      document.title = "GPA Tools";
      return;
    }
    const r = route();
    current = null;
    let el;
    if (r.name === "course") {
      current = Views.course(Store.data.courses.find((c) => c.id === r.id));
      el = current.el;
      document.title = current.title + " · GPA Tools";
      if (Store.data.settings.last !== r.id) quiet(() => { Store.data.settings.last = r.id; });
    } else {
      el = r.name === "program" ? Views.program() : Views.overview();
      document.title = (r.name === "program" ? "Program" : "Overview") + " · GPA Tools";
    }
    page.replaceChildren(...(failing ? [warning()] : []), el);
    Views.renderTabs($("#tabs"), r);
    const f = opts.focus ? $(opts.focus) : opts.title ? $(".page-title", page) : had ? document.getElementById(had) : null;
    if (f) f.focus({ preventScroll: !!opts.title || !opts.focus });
    if (opts.title) scrollTo(0, 0);
    if (current) current.onScroll();
  }
  const redraw = (focus) => render({ focus });
  function go(hash) {
    if (location.hash === hash) render({ title: true });
    else location.hash = hash;
  }

  // ── changing saved work ───────────────────────────────────────────────────
  // Every change goes through here: saved at once, shown, and undoable. With a focus selector
  // (or null) the whole page is redrawn; without one, only the numbers on it are.
  function change(text, edit, focus) {
    const was = JSON.stringify(Store.data);
    edit();
    save();
    SuiteUI.undo(text, () => { Store.replace(JSON.parse(was)); render({ focus: typeof focus === "string" ? focus : undefined }); });
    if (focus === undefined) later(refresh); else render({ focus });
  }
  // a choice about the view, not about the work: saved, with nothing to undo
  function quiet(edit) { edit(); save(); }
  function save() {
    const ok = Store.commit();
    if (!ok !== failing) { failing = !ok; const old = $(".hand.warn"); if (old) old.remove(); if (failing) $("#page").prepend(warning()); }
  }
  const warning = () => h("div", { class: "hand warn", role: "alert" }, h("p", { class: "bad", text: "This browser isn’t saving your marks: its storage is full or blocked." }), h("div", { class: "acts" }, Views.button("Save a backup", saveBackup, "b")));
  function refresh() {
    if (!current) { render(); return; }
    current.update();
    Views.renderTabs($("#tabs"), route());
    current.onScroll();
  }
  // Saving a mark happens as its field is left, which is often a press on something else. What's
  // on screen waits for that press to finish, so it can't move from under the pointer.
  let down = false, waiting = null;
  addEventListener("pointerdown", () => { down = true; }, true);
  for (const t of ["pointerup", "pointercancel"]) addEventListener(t, () => { down = false; setTimeout(() => { const f = waiting; waiting = null; if (f) f(); }, 0); }, true);
  function later(f) { if (down) waiting = f; else f(); }
  // a mark still being typed when the page goes away is saved too
  function flush() {
    const a = document.activeElement;
    if (a && a.id === "kbOf") a.dispatchEvent(new Event("blur"));
    if (a && a.matches && a.matches(".cell") && a.dataset.typing !== undefined) a.dispatchEvent(new Event("change"));
  }
  addEventListener("pagehide", flush);
  document.addEventListener("visibilitychange", () => { if (document.hidden) flush(); });

  // ── actions ───────────────────────────────────────────────────────────────
  function deleteCourse(c) {
    change(`${Views.courseName(c)} deleted.`, () => { Store.data.courses.splice(Store.data.courses.indexOf(c), 1); }, null);
    go("#/overview");
  }
  function addFromCalendar(term, list) {
    change(`${list.length} ${list.length === 1 ? "course" : "courses"} added from OTU Calendar.`, () => Store.data.courses.push(...list.map((k) => Store.newCourse({ code: k.code, title: k.title, term, credits: 3 }))), ".page-title");
  }
  const dismiss = (key) => change("Hidden until something changes there.", () => { const d = Store.data.settings.dismissed; d.push(key); if (d.length > 100) d.shift(); }, ".page-title");
  const loadSample = () => change("The fictional sample is here.", () => Store.data.courses.push(...Store.sample()), ".page-title");
  const stamp = () => { const d = new Date(), p = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`; };
  function saveBackup() {
    SuiteUI.download(`gpatools-backup-${stamp()}.json`, JSON.stringify(Store.data, null, 2) + "\n", "application/json");
    SuiteUI.say("Backup saved to your downloads.");
  }
  function saveUnreadable() { SuiteUI.download("gpatools-saved-marks.txt", Store.unreadable, "text/plain"); }
  function retryLoad() { Store.load(); render({ title: true }); if (Store.unreadable !== null) SuiteUI.say("Still can’t read them."); }
  function startFresh() {
    if (Store.startFresh()) render({ title: true });
    else SuiteUI.say("There’s no room to keep the old file here. Save it first, then try again.");
  }

  // Dragging an assessment by its name moves its row. A press that doesn't move opens it.
  function dragRows(handle, tr, course, row) {
    handle.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || e.pointerType === "touch" || course.rows.length < 2) return;
      const y0 = e.clientY, body = tr.parentElement;
      let to = null;
      const rows = () => [...body.querySelectorAll("tr[data-row]")];
      const clear = () => rows().forEach((x) => x.classList.remove("before", "after", "held"));
      const move = (ev) => {
        if (to === null && Math.abs(ev.clientY - y0) < 8) return;
        const all = rows();
        to = all.filter((x) => { const b = x.getBoundingClientRect(); return ev.clientY > b.top + b.height / 2; }).length;
        clear();
        tr.classList.add("held");
        if (to < all.length) all[to].classList.add("before"); else all[all.length - 1].classList.add("after");
      };
      const up = () => {
        removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", stop);
        clear();
        if (to === null) return;
        addEventListener("click", (c) => { c.preventDefault(); c.stopPropagation(); }, { capture: true, once: true });
        const from = course.rows.indexOf(row), at = to > from ? to - 1 : to;
        setTimeout(() => { if (at !== from) change(`${row.name || "The assessment"} moved.`, () => { course.rows.splice(from, 1); course.rows.splice(at, 0, row); }, "#n-" + row.id); }, 0);
      };
      const stop = () => { to = null; up(); };
      addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", stop);
    });
    handle.addEventListener("dragstart", (e) => e.preventDefault());
  }

  // ── start ─────────────────────────────────────────────────────────────────
  function init() {
    Store.load();
    $("#skip").addEventListener("click", (e) => { e.preventDefault(); $("#main").focus(); scrollTo(0, 0); });
    addEventListener("hashchange", () => render({ title: true }));
    addEventListener("scroll", () => { if (current) current.onScroll(); }, { passive: true });
    Views.phone.addEventListener("change", () => render());
    // another tool or tab changed something we read or save. What was undoable here is out of date
    // once another tab has saved over it.
    OTUSuite.onChange((key) => { if (key !== OTUSuite.KEYS.grades) render(); });
    addEventListener("storage", (e) => { if (e.key === Store.KEY || e.key === null) { SuiteUI.clearUndo(); Store.load(); render(); } });
    render();
  }

  return { init, render, redraw, go, change, quiet, refresh, deleteCourse, addFromCalendar, dismiss, loadSample, saveBackup, saveUnreadable, retryLoad, startFresh, dragRows };
})();
App.init();
