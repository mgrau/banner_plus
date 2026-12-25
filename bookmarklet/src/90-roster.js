/* ---- The roster ------------------------------------------------------------
 *
 * The middle pane, in two forms of the same list. Photos when you are
 * recognising faces; a sortable table with resizable columns when you are
 * reading — scanning majors, checking who is a senior, pulling an email.
 *
 * Both support the same two gestures: pick one student to open on the right,
 * and select a set to act on. Shift-click selects a run in either. The table
 * also sweeps a run by dragging across rows; the grid does not, because its
 * cards are drag handles for adding students to a group.
 */

/* Shift-click selects every student from the last one touched to this one,
 * in the order on screen — the table's sort, or the grid's order. "Touched"
 * is the last ticked, opened, or stepped to with the arrow keys, so opening a
 * student and shift-clicking another selects the two and everyone between.
 *
 * The run takes the state the clicked student is changing to, as Gmail does:
 * shift-clicking a selected student clears the run instead. It does not open
 * the student, because a shift-click is about the selection. */
var selAnchor = null;

function selectRun(s, want) {
  var to = shownOrder.indexOf(s), from = shownOrder.indexOf(selAnchor);
  if (to < 0) return;
  if (from < 0) from = to;
  var lo = Math.min(from, to), hi = Math.max(from, to);
  for (var i = lo; i <= hi; i++) S.sel[shownOrder[i].key] = want;
  selAnchor = s;
}

// The browser selects the text between the two clicks otherwise.
function noShiftTextSelect(node) {
  node.addEventListener("mousedown", function (ev) { if (ev.shiftKey) ev.preventDefault(); });
}

/* Dragging students to a group.
 *
 * In the grid the whole card is the handle. It was the photograph alone, which
 * is defensible — a photo is the most object-like part of a card — and wrong
 * in practice: the target was a third of what looks like one object, and a
 * drag that starts on the name simply does nothing, which reads as the feature
 * not existing.
 *
 * In the table a selected row is the handle, and so is every thumbnail. A row
 * already owns a drag gesture for range-selection, and one element cannot
 * mean two things at once, so the row's state decides: drag from a selected
 * row and the selection goes to a group, drag from an unselected one and you
 * sweep a run of rows, the way Gmail and Finder split it. The thumbnail
 * stays a handle on every row so one unselected student can still go
 * without being selected first.
 *
 * Dragging a selected student carries the whole selection; dragging an
 * unselected one carries just that student, the way a file manager behaves. */
function dragPayload(s) {
  var sel = S.students.filter(function (x) { return S.sel[x.key]; });
  var carry = (S.sel[s.key] && sel.length) ? sel : [s];
  return carry.map(function (x) { return { uin: x.uin, name: x.name }; })
              .filter(function (x) { return x.uin; });
}

function makeDragHandle(node, s) {
  node.draggable = true;
  node.addEventListener("dragstart", function (ev) {
    var carry = dragPayload(s);
    ev.dataTransfer.effectAllowed = "copy";
    try {
      ev.dataTransfer.setData("application/x-bc-students", JSON.stringify(carry));
      ev.dataTransfer.setData("text/plain",
        carry.map(function (x) { return x.uin; }).join(" "));
    } catch (e) {}
    dragCarry = carry;                 // dataTransfer is unreadable during dragover
    document.body.setAttribute("data-bc-dragging", String(carry.length));
  });
  node.addEventListener("dragend", function () {
    dragCarry = null;
    document.body.removeAttribute("data-bc-dragging");
    renderSide();
  });
}

var dragCarry = null;

/* The students in the order the roster last drew them, and each one's node,
 * for stepping through records with the arrow keys. Kept from the drawing
 * rather than worked out again, so the table's sort is followed for free. */
var shownOrder = [];

function selectedStudents() {
  var out = S.students.filter(function (s) { return S.sel[s.key]; });
  return out.length ? out : S.students;
}

/* ---- Filters ---------------------------------------------------------------
 *
 * Behind a Filter button beside Photos and Table, because most views are
 * read unfiltered and a permanent row of controls is in the way of reading
 * them. The button counts the filters that are on, so a hidden filter never
 * looks like the whole roster.
 *
 * Opened, a row of buttons, one per field in filterFields(). Each
 * opens a short list of the values that occur in this view, with how many
 * students hold each, so there is nothing to type and no value to guess that
 * matches nobody. The counts are over the whole view rather than what the
 * other filters left, so ticking one field never makes another's list jump.
 *
 * The open menu is state, not a node: renderMain redraws the pane on every
 * tick, and the menu is drawn again open rather than closing under the cursor.
 */
var filterOpen = null;
var filterShown = false;    // the row of filter buttons, under the heading
var filterLoading = null;   // {d, t} while registrations load for the filter

function applyFilters() {
  var term = curTerm();
  S.students = filterActive(S.filter).length
    ? S.everyone.filter(function (s) { return passesFilters(s, S.filter, term); })
    : S.everyone;
  // A hidden student stays out of whatever the selection is used for next.
  if (S.students.length < S.everyone.length) {
    var shown = {};
    S.students.forEach(function (s) { shown[s.key] = 1; });
    Object.keys(S.sel).forEach(function (k) { if (!shown[k]) delete S.sel[k]; });
  }
}

/* "Registered for" reads registration history, which a roster does not carry.
 * It is fetched for the whole view the first time that menu opens, not when
 * the roster loads: most views never ask, and eighty histories to show one
 * face would be slow for no reason. Once fetched it is cached per student. */
function loadFilterHistories() {
  // Asked once each: the table asks on every draw, and a student whose
  // answer came back with neither a history nor an error must not loop it.
  // A group's students are fillIn's to load: until the search has found
  // them there is no handle to ask with.
  var need = S.everyone.filter(function (s) {
    return !s.history && !s.historyError && !s.historyAsked && !s.fromGroup;
  });
  if (!need.length || filterLoading) return;
  need.forEach(function (s) { s.historyAsked = true; });
  filterLoading = { d: 0, t: need.length };
  taskBegin("Loading registrations… 0/" + need.length);
  hydrate(need, curTerm(), function (d, t) {
    filterLoading = { d: d, t: t };
    prog("Loading registrations… " + d + "/" + t, d, t);
  }, false).then(function () {
    filterLoading = null;
    idle(need.length + " registration" + (need.length === 1 ? "" : "s") + " loaded");
    /* Drawn again even if another class has been opened since. Its table or
     * its charts asked for registrations while this was busy, were turned
     * away, and nothing else would ask for them again. */
    redrawKeepingPlace();
  });
}

function filterLabel(f) {
  return f.key === "course" ? f.label + " " + curLabel() : f.label;
}

function filterBar() {
  var bar = el("div", { "data-bc-filter": "1", style: {
    display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap",
    margin: "-2px 0 10px", fontSize: "12px" } });
  filterFields().forEach(function (f) {
    var picked = Object.keys(S.filter[f.key] || {});
    var on = picked.length > 0;
    var wrap = el("div", { style: { position: "relative" } });
    var b = el("button", {
      text: filterLabel(f) + (on ? ": " + (picked.length <= 2 ? picked.join(", ")
                                                              : picked.length + " picked") : "") +
            " ▾",
      style: {
        padding: "4px 10px", borderRadius: "14px", cursor: "pointer", font: "inherit",
        fontSize: "12px", border: "1px solid " + (on ? "#2a78d6" : "#c7d0dd"),
        background: on ? "#e7f0fd" : (filterOpen === f.key ? "#f4f6fa" : "#fff"),
        color: on ? "#1d5fae" : "#41556f", fontWeight: on ? "600" : "400" } });
    b.onclick = function () {
      filterOpen = filterOpen === f.key ? null : f.key;
      if (filterOpen && f.history) loadFilterHistories();
      renderMain();
    };
    wrap.appendChild(b);
    if (filterOpen === f.key) wrap.appendChild(filterMenu(f));
    bar.appendChild(wrap);
  });
  if (filterActive(S.filter).length) {
    var clear = withIcon(el("button", { text: "Clear filters", style: {
      border: "0", background: "transparent", color: "#2a78d6", cursor: "pointer",
      font: "inherit", fontSize: "12px", padding: "4px 2px" } }), ICONS.clear);
    clear.onclick = function () { S.filter = {}; filterOpen = null; renderMain(); };
    bar.appendChild(clear);
  }
  return bar;
}

/* A long list gets a search box. The courses a class is registered for can
 * run to dozens across every department, and the question is usually one
 * department's worth: type "PHY" and the list is the PHYS courses, with one
 * click to tick them all. Spaces are ignored, so "PHYS1" finds PHYS 101. */
var filterQuery = {};       // field key -> what is typed in its menu's search
var SEARCH_OVER = 6;        // options before a menu offers a search box

function squash(t) { return String(t || "").toLowerCase().replace(/\s+/g, ""); }

/* A tick redraws the roster but not the menu it came from. The menu is handed
 * back to the redraw as it is, so its scroll position and the search stay
 * where they were: rebuilding it sent a long course list back to the top
 * after every tick, which made ticking several a hunt each time. */
var menuKeep = null;        // {key, node} for the redraw a tick causes

function filterMenu(f) {
  return tickMenu({
    key: f.key, hint: f.hint, search: f.history, empty: "Nothing to filter by",
    loading: f.history && filterLoading
      ? "Loading registrations… " + filterLoading.d + "/" + filterLoading.t : "",
    options: function () { return filterOptions(S.everyone, f, curTerm()); },
    picked: function () { return S.filter[f.key] || {}; },
    tick: function (values, on) {
      var picked = S.filter[f.key] = S.filter[f.key] || {};
      values.forEach(function (v) { if (on) picked[v] = true; else delete picked[v]; });
    }
  });
}

/* The menu itself: a searchable list of values to tick, each with a count.
 * The filters use it, and so does the charts' list of courses (95-charts).
 * m.options() is the list, m.picked() what is ticked, and m.tick(values, on)
 * records a change; the menu does the redrawing. */
function tickMenu(m) {
  if (menuKeep && menuKeep.key === m.key) {
    var kept = menuKeep.node;
    menuKeep = null;
    return kept;
  }
  var menu = el("div", { style: {
    position: "absolute", top: "calc(100% + 4px)", left: "0", zIndex: "6",
    background: "#fff", border: "1px solid #c7d0dd", borderRadius: "8px",
    boxShadow: "0 8px 24px rgba(15,18,25,.16)", padding: "4px 0",
    minWidth: "200px", maxHeight: "320px", display: "flex", flexDirection: "column" } });
  if (m.loading) {
    menu.appendChild(el("div", { text: m.loading,
      style: { padding: "8px 12px", color: "#6b7280" } }));
    return menu;
  }
  var opts = m.options();
  if (!opts.length) {
    menu.appendChild(el("div", { text: m.empty,
      style: { padding: "8px 12px", color: "#9aa1ab" } }));
    return menu;
  }

  if (m.hint)
    menu.appendChild(el("div", { text: m.hint, style: {
      padding: "6px 12px 4px", color: "#6b7280", fontSize: "11px", lineHeight: "1.4",
      maxWidth: "240px", whiteSpace: "normal", flex: "0 0 auto" } }));

  var search = null;
  if (m.search || opts.length > SEARCH_OVER) {
    search = el("input", { type: "search", placeholder: "Type to narrow…", style: {
      margin: "4px 8px 6px", padding: "5px 8px", borderRadius: "6px",
      border: "1px solid #c7d0dd", font: "inherit", fontSize: "12px", flex: "0 0 auto" } });
    search.value = filterQuery[m.key] || "";
    search.oninput = function () { filterQuery[m.key] = search.value; drawList(); };
    menu.appendChild(search);
    // Typing is the point of the box, so it has the keyboard when the menu
    // opens. A tick keeps the menu rather than drawing it again; see menuKeep.
    setTimeout(function () {
      if (!document.body.contains(search)) return;
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }, 0);
  }
  /* An order to choose, where the menu offers one: m.sorts is a list of
   * {key, label, cmp}, m.sort() names the one in use and m.setSort(key)
   * changes it. Changing it redraws the list only, like a tick. */
  var sortBtns = [];
  function paintSort() {
    sortBtns.forEach(function (p) {
      var on = m.sort() === p.key;
      p.b.setAttribute("aria-pressed", on ? "true" : "false");
      p.b.style.background = on ? "#2a78d6" : "#fff";
      p.b.style.color = on ? "#fff" : "#41556f";
      p.b.style.fontWeight = on ? "600" : "400";
    });
  }
  if (m.sorts) {
    var sortRow = el("div", { style: { display: "flex", alignItems: "center", gap: "6px",
      padding: "0 12px 6px", fontSize: "11px", color: "#6b7280", flex: "0 0 auto" } });
    sortRow.appendChild(el("span", { text: "Sort" }));
    var seg = el("div", { style: { display: "flex", border: "1px solid #c7d0dd",
      borderRadius: "6px", overflow: "hidden" } });
    m.sorts.forEach(function (o, i) {
      var b = el("button", { text: o.label, style: { padding: "2px 8px", border: "0",
        borderLeft: i ? "1px solid #c7d0dd" : "0", cursor: "pointer", font: "inherit",
        fontSize: "11px" } });
      b.setAttribute("data-bc-sort", o.key);
      b.onclick = function () {
        if (m.sort() === o.key) return;
        m.setSort(o.key);
        paintSort();
        drawList();
        list.scrollTop = 0;
      };
      sortBtns.push({ key: o.key, b: b });
      seg.appendChild(b);
    });
    sortRow.appendChild(seg);
    paintSort();
    menu.appendChild(sortRow);
  }

  var list = el("div", { style: { overflowY: "auto", flex: "1 1 auto" } });
  menu.appendChild(list);

  function tick(values, on) {
    m.tick(values, on);
    var y = list.scrollTop, py = main.scrollTop;
    var typing = search && document.activeElement === search;
    menuKeep = { key: m.key, node: menu };
    renderMain();
    menuKeep = null;
    drawList();                // the boxes and the Tick all label
    main.scrollTop = py;
    list.scrollTop = y;
    if (typing) search.focus({ preventScroll: true });
  }

  function drawList() {
    list.innerHTML = "";
    var q = squash(search ? search.value : "");
    var picked = m.picked();
    var shown = opts.filter(function (o) { return !q || squash(o.value).indexOf(q) > -1; });
    var order = m.sorts && m.sorts.filter(function (o) { return o.key === m.sort(); })[0];
    if (order) shown.sort(order.cmp);
    if (!shown.length) {
      list.appendChild(el("div", { text: "No match",
        style: { padding: "6px 12px", color: "#9aa1ab" } }));
      return;
    }
    if (q && shown.length > 1) {
      var vals = shown.map(function (o) { return o.value; });
      var allOn = vals.every(function (v) { return picked[v]; });
      var all = el("button", { text: (allOn ? "Untick all " : "Tick all ") + vals.length, style: {
        display: "block", border: "0", background: "transparent", color: "#2a78d6",
        cursor: "pointer", font: "inherit", fontSize: "12px", fontWeight: "600",
        padding: "4px 12px 6px", textAlign: "left" } });
      all.onclick = function () { tick(vals, !allOn); };
      list.appendChild(all);
    }
    shown.forEach(function (o) {
      var row = el("label", { style: {
        display: "flex", alignItems: "center", gap: "8px", padding: "5px 12px",
        cursor: "pointer", whiteSpace: "nowrap" } });
      var box = el("input", { type: "checkbox",
        style: { margin: "0", accentColor: "#2a78d6", cursor: "pointer" } });
      box.checked = !!picked[o.value];
      box.onchange = function () { tick([o.value], box.checked); };
      row.appendChild(box);
      row.appendChild(el("span", { text: o.value, style: { flex: "1 1 auto" } }));
      row.appendChild(el("span", { text: String(o.n),
        title: o.n + " student" + (o.n === 1 ? " has" : "s have") + " this",
        style: { color: "#9aa1ab", fontVariantNumeric: "tabular-nums" } }));
      list.appendChild(row);
    });
  }
  drawList();
  return menu;
}

// A click anywhere but the bar, or Escape, puts the open menu away.
document.addEventListener("mousedown", function (ev) {
  if (!filterOpen || !document.getElementById("bc-app")) return;
  if (ev.target.closest && ev.target.closest("[data-bc-filter]")) return;
  filterOpen = null;
  renderMain();
}, true);
document.addEventListener("keydown", function (ev) {
  if (ev.key !== "Escape" || !filterOpen || !document.getElementById("bc-app")) return;
  filterOpen = null;
  renderMain();
});

/* The printouts and the export are icons, with their names as the tooltip
 * and the aria-label. Spelled out, the toolbar ran to two lines beside a
 * narrowed pane, and what they make are things you reach for, not read for. */
function iconButton(paths, label, title) {
  var b = btn("");
  b.setAttribute("aria-label", label);
  b.title = title || label;
  b.style.padding = "6px 8px";
  b.style.display = "inline-flex";
  b.style.alignItems = "center";
  b.appendChild(svgIcon(paths, 17));
  return b;
}

/* Hiding a column, like widening one, is a preference that outlives the
 * roster, so it is stored with the widths. Name stays: a row nobody can put a
 * name to is not much use, and it carries the confidential flag.
 *
 * A column can also start hidden. Semesters does: Year says what most people
 * ask, and Semesters is a tick away in Columns. GPA and Degree do too:
 * shown, they ask the student host for every student, one at a time. So the stored value is a
 * choice either way (true hidden, false shown), and a column with no choice
 * stored takes its default. */
var COLHIDE_KEY = "banner_console_colhide";
var COLHIDE_DEFAULT = { semesters: true, gpa: true, degree: true };
var colHidden = {};
try { colHidden = JSON.parse(localStorage.getItem(COLHIDE_KEY)) || {}; } catch (e) { colHidden = {}; }
function saveColHidden() {
  try { localStorage.setItem(COLHIDE_KEY, JSON.stringify(colHidden)); } catch (e) {}
}
function colIsHidden(key) {
  return Object.prototype.hasOwnProperty.call(colHidden, key) ? !!colHidden[key] : !!COLHIDE_DEFAULT[key];
}

/* The order of the table's columns, by key, and kept like the widths. Name
 * stays first and is never in it: every other column is about the student
 * the name identifies. */
var COLORDER_KEY = "banner_console_colorder";
var colOrder = [];
try { colOrder = JSON.parse(localStorage.getItem(COLORDER_KEY)) || []; } catch (e) { colOrder = []; }
function saveColOrder() {
  try { localStorage.setItem(COLORDER_KEY, JSON.stringify(colOrder)); } catch (e) {}
}

/* The saved order, with any column it has never seen (a new pathway, or
 * "In" in a view of several) put back after the column it follows by
 * default, rather than at the far end. */
function orderColumns(COLS) {
  var rest = COLS.slice(1);
  var out = rest.filter(function (c) { return colOrder.indexOf(c.key) >= 0; })
    .sort(function (a, b) { return colOrder.indexOf(a.key) - colOrder.indexOf(b.key); });
  rest.forEach(function (c, i) {
    if (colOrder.indexOf(c.key) >= 0) return;
    var after = -1;
    if (i) out.forEach(function (x, j) { if (x.key === rest[i - 1].key) after = j; });
    out.splice(after + 1, 0, c);
  });
  return [COLS[0]].concat(out);
}

// Puts one column before another, or last when there is no other.
function moveColumn(key, beforeKey) {
  var keys = tableColumns().slice(1).map(function (c) { return c.key; })
    .filter(function (k) { return k !== key; });
  var at = beforeKey ? keys.indexOf(beforeKey) : -1;
  keys.splice(at < 0 ? keys.length : at, 0, key);
  colOrder = keys;
  saveColOrder();
  var y = main.scrollTop;
  renderMain();
  main.scrollTop = y;
}

/* Dragging a column, in the headings or in the Columns menu. Its own
 * variable, not dragCarry, so a group in the sidebar never offers to take a
 * column. Which half of the target the pointer is over says whether the
 * column lands before it or after it, and a line on that edge shows which.
 * Name can be dropped on, which puts the column first, but never moved. */
var colDrag = null;

function columnDragTarget(node, c, COLS, across) {
  var edge = across ? "borderLeft" : "borderTop", far = across ? "borderRight" : "borderBottom";
  function before(ev) {
    if (c.key === "name") return false;
    var r = node.getBoundingClientRect();
    return across ? ev.clientX < r.left + r.width / 2 : ev.clientY < r.top + r.height / 2;
  }
  function unmark() { node.style[edge] = ""; node.style[far] = ""; }
  node.addEventListener("dragover", function (ev) {
    if (!colDrag || colDrag === c.key) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "move";
    unmark();
    node.style[before(ev) ? edge : far] = "2px solid #2a78d6";
  });
  node.addEventListener("dragleave", unmark);
  node.addEventListener("drop", function (ev) {
    if (!colDrag) return;
    ev.preventDefault();
    unmark();
    var key = colDrag;
    colDrag = null;
    if (key === c.key) return;
    var i = COLS.indexOf(c);
    var next = before(ev) ? c : COLS[i + 1];
    if (next && next.key === key) next = COLS[i + 2];
    moveColumn(key, next ? next.key : null);
  });
}

function columnDragSource(node, c) {
  if (c.key === "name") return;
  node.draggable = true;
  node.addEventListener("dragstart", function (ev) {
    colDrag = c.key;
    ev.dataTransfer.effectAllowed = "move";
    try { ev.dataTransfer.setData("text/plain", c.label); } catch (e) {}
  });
  node.addEventListener("dragend", function () { colDrag = null; });
}

var colsOpen = false;

/* The registrar's GPA and the degrees awarded come from the student host,
 * through the bridge, one student at a time. While either column is shown
 * and a tab there is connected, the table fills them in by itself: everyone
 * shown who hasn't been asked, in the table's order. A student costs the
 * profile page, which has the degrees, and the GPA if that column is shown:
 * two requests at most, one after another. Each student is asked once a
 * session, so one that fails is not asked over and over; the button offers
 * those again. Without a connected tab the button opens one, as the pane's
 * Fetch does. Hiding both columns, or opening another view, stops it. */
var hostFetch = null;          // { done, total } while one runs
var hostTried = {};            // uin: true, once asked this session
var hostErrors = {};           // uin: why the last ask failed

/* What the status line says when asks failed. A bridge from before the
 * question existed answers "not something the bridge answers", and the way
 * out is a newer one in that tab, which a bare "couldn't fetch" never said. */
function hostTrouble(n, why) {
  var msg = n + " couldn't be fetched from Student Self-Service";
  if (/not something the bridge answers/.test(why))
    return msg + ": the Banner Plus tab there is an older version. Put it on the " +
      "testing version (click the testing bookmark in that tab), and Fetch again";
  return msg + (why ? ": " + why : "");
}

function hostColumns() { return !colIsHidden("gpa") || !colIsHidden("degree"); }

function hostNeeds(s) {
  if (!s.uin) return false;
  return (!colIsHidden("degree") && !degreesKnown[s.uin]) ||
         (!colIsHidden("gpa") && !gpaKnown[s.uin]);
}

// Drawn again with the scroll kept, so a column filling in doesn't jump.
/* Redrawn for something that arrived, not for something the user did: an
 * answer from Banner, while a view fills in. Not while a mouse button is down,
 * because a click is a press and a release on the same element, and a table
 * rebuilt between the two has lost the header or row that was pressed: while
 * a big group filled in, a click to sort was mostly lost. The redraw owed is
 * made just after the release, once the click has landed. */
var pointerDown = 0, redrawOwed = false, owedTimer = null;   // pointerDown: when pressed
// Longer than any click. A release that never comes (over another frame,
// outside the window) must not hold every redraw back for good.
var CLICK_LONGEST = 1500;

function redrawKeepingPlace() {
  if (pointerDown && Date.now() - pointerDown < CLICK_LONGEST) {
    redrawOwed = true;
    if (!owedTimer) owedTimer = setTimeout(pointerUp, CLICK_LONGEST);
    return;
  }
  var y = main.scrollTop;
  renderMain();
  main.scrollTop = y;
}

function pointerUp() {
  pointerDown = 0;
  clearTimeout(owedTimer);
  owedTimer = null;
  if (!redrawOwed) return;
  redrawOwed = false;
  setTimeout(redrawKeepingPlace);
}
document.addEventListener("mousedown", function () { pointerDown = Date.now(); }, true);
document.addEventListener("mouseup", pointerUp, true);
// A drag that ends outside the window may never send its mouseup.
document.addEventListener("dragend", pointerUp, true);
window.addEventListener("blur", pointerUp);

/* Three students in a row that the student host couldn't answer for, and it
 * stops: a session that has ended answers every one the same way, and asking
 * the rest of a group of hundreds would only add to what ended it. A short
 * pause between students keeps it from being a burst; it is the slowest part
 * of a view and the least urgent. */
var HOST_STOP_AFTER = 3, HOST_PAUSE = 250;
var hostHalt = null;           // { view, why } once a run has stopped itself

/* want, {degree, gpa}, is what to ask for; without it, whatever the table's
 * columns show, read again before each student so hiding both stops it. The
 * outcomes chart passes {degree: true}. */
function hostFetchRun(need, want) {
  var mine = viewSeq, term = curTerm(), done = 0, inRow = 0;
  function wants() { return want || { degree: !colIsHidden("degree"), gpa: !colIsHidden("gpa") }; }
  hostFetch = { done: 0, total: need.length };
  hostHalt = null;
  need.reduce(function (p, s) {
    return p.then(function () {
      var w = wants();
      if (mine !== viewSeq || !bridgeReady() || !(w.degree || w.gpa) || hostHalt) return;
      var jobs = Promise.resolve(), bad = false;
      function failed(e) { bad = true; hostErrors[s.uin] = String((e && e.message) || e); }
      delete hostErrors[s.uin];
      hostTried[s.uin] = true;
      if (w.degree && !degreesKnown[s.uin])
        jobs = jobs.then(function () { return fetchDegrees(s, term); }).catch(failed);
      if (w.gpa && !gpaKnown[s.uin])
        jobs = jobs.then(function () { return fetchOfficialGPA(s, term); }).catch(failed);
      return jobs.then(function () {
        hostFetch.done = ++done;
        inRow = bad ? inRow + 1 : 0;
        if (inRow >= HOST_STOP_AFTER) hostHalt = { view: mine, why: hostErrors[s.uin] };
        if (mine === viewSeq && (S.table || want)) redrawKeepingPlace();
        return pause(HOST_PAUSE);
      });
    });
  }, Promise.resolve()).then(function () {
    hostFetch = null;
    if (mine !== viewSeq) return;
    if (S.table || want) redrawKeepingPlace();
    var bad = need.filter(function (s) { return hostErrors[s.uin]; });
    if (hostHalt) idle(hostTrouble(bad.length, hostHalt.why) + ". Stopped after " +
                       HOST_STOP_AFTER + " in a row");
    else if (bad.length) idle(hostTrouble(bad.length, hostErrors[bad[0].uin]));
  });
}

function hostFetchButton() {
  if (!hostColumns()) return null;
  var need = S.students.filter(hostNeeds);
  var fresh = need.filter(function (s) { return !hostTried[s.uin]; });
  var halted = hostHalt && hostHalt.view === viewSeq;
  // Only once the view has loaded everything else: the student host is the
  // slowest part and the least urgent, and it should not compete with it.
  var ready = !viewLoading && !filterLoading && !halted;
  // Started from here, but after this draw: it draws again as it goes.
  if (fresh.length && bridgeReady() && !hostFetch && ready)
    setTimeout(function () { if (!hostFetch && bridgeReady()) hostFetchRun(fresh); });
  if (!need.length && !hostFetch) return null;
  var b;
  if (hostFetch || (fresh.length && bridgeReady() && ready)) {
    b = btn("Fetching from Student Self-Service… " +
            (hostFetch ? hostFetch.done + "/" + hostFetch.total : "0/" + fresh.length));
    b.disabled = true;
  } else if (fresh.length && bridgeReady() && !halted) {
    b = btn("Student Self-Service waits until the rest has loaded");
    b.disabled = true;
  } else if (!bridgeReady()) {
    b = btn("Connect Student Self-Service");
    b.title = "Opens a student's profile in a new tab. Click Banner Plus there, and the " +
      "GPA and Degree columns fill in, one student at a time";
    b.onclick = function () {
      openBridgeTab(profileURL(need[0].uin, curTerm()));
      idle("Click Banner Plus in the Student Self-Service tab");
    };
  } else {
    b = btn("Fetch again (" + need.length + ")");
    b.title = "Ask Student Self-Service again for the students it hasn't answered for";
    b.onclick = function () { hostHalt = null; hostFetchRun(need); renderMain(); };
  }
  b.setAttribute("data-bc-hostfetch", "");
  return b;
}

/* Fills in as soon as a tab connects, if a column is waiting on it. */
onBridge(function () { if (S.table && hostColumns()) redrawKeepingPlace(); });

function columnsButton() {
  var wrap = el("div", { "data-bc-cols": "1", style: { position: "relative" } });
  var nHidden = tableColumns().filter(function (c) { return colIsHidden(c.key); }).length;
  var b = withIcon(btn(nHidden ? "Columns · " + nHidden + " hidden" : "Columns"), ICONS.columns);
  b.title = "Show, hide or reorder columns, or reset their widths";
  if (colsOpen) b.style.background = "#f4f6fa";
  b.onclick = function () { colsOpen = !colsOpen; renderMain(); };
  wrap.appendChild(b);
  if (!colsOpen) return wrap;

  var menu = el("div", { style: {
    position: "absolute", top: "calc(100% + 4px)", right: "0", zIndex: "6",
    background: "#fff", border: "1px solid #c7d0dd", borderRadius: "8px",
    boxShadow: "0 8px 24px rgba(15,18,25,.16)", padding: "4px 0",
    minWidth: "180px", maxHeight: "360px", overflowY: "auto" } });
  var ALL = tableColumns();
  ALL.forEach(function (c) {
    var row = el("label", { style: {
      display: "flex", alignItems: "center", gap: "8px", padding: "5px 12px",
      cursor: c.key === "name" ? "default" : "pointer", whiteSpace: "nowrap",
      color: c.key === "name" ? "#9aa1ab" : "inherit" } });
    row.setAttribute("data-bc-col", c.key);
    if (c.key !== "name") row.title = "Drag to reorder";
    columnDragSource(row, c);
    columnDragTarget(row, c, ALL, false);
    var box = el("input", { type: "checkbox",
      style: { margin: "0", accentColor: "#2a78d6", cursor: "inherit" } });
    box.checked = !colIsHidden(c.key);
    box.disabled = c.key === "name";
    box.onchange = function () {
      colHidden[c.key] = !box.checked;
      saveColHidden();
      var y = main.scrollTop;
      renderMain();
      main.scrollTop = y;
    };
    row.appendChild(box);
    row.appendChild(el("span", { text: c.label }));
    // A grip, so the row says it can be dragged before anyone tries. Drawn,
    // not typed, so the row's text is still just the column's name.
    if (c.key !== "name") {
      var grip = svgIcon(ICONS.grip, 14);
      grip.style.marginLeft = "auto";
      grip.style.paddingLeft = "12px";
      grip.style.color = "#9aa1ab";
      grip.style.cursor = "grab";
      row.appendChild(grip);
    }
    menu.appendChild(row);
  });
  var reset = el("button", { text: "Reset column widths", style: {
    display: "block", width: "100%", border: "0", borderTop: "1px solid #eef1f5",
    background: "transparent", color: "#2a78d6", cursor: "pointer", font: "inherit",
    fontSize: "12px", fontWeight: "600", padding: "7px 12px 5px", marginTop: "4px",
    textAlign: "left" } });
  reset.title = "Back to the default widths. Double-click a column's edge to reset just that one.";
  reset.onclick = function () { colW = {}; saveColW(); renderMain(); };
  menu.appendChild(reset);
  if (colOrder.length) {
    var resetO = el("button", { text: "Reset column order", style: {
      display: "block", width: "100%", border: "0", background: "transparent",
      color: "#2a78d6", cursor: "pointer", font: "inherit", fontSize: "12px",
      fontWeight: "600", padding: "5px 12px", textAlign: "left" } });
    resetO.onclick = function () { colOrder = []; saveColOrder(); renderMain(); };
    menu.appendChild(resetO);
  }
  wrap.appendChild(menu);
  return wrap;
}

document.addEventListener("mousedown", function (ev) {
  if (!colsOpen || !document.getElementById("bc-app")) return;
  if (ev.target.closest && ev.target.closest("[data-bc-cols]")) return;
  colsOpen = false;
  renderMain();
}, true);
document.addEventListener("keydown", function (ev) {
  if (ev.key !== "Escape" || !colsOpen || !document.getElementById("bc-app")) return;
  colsOpen = false;
  renderMain();
});

function renderMain() {
  hideChartTip();
  main.innerHTML = "";
  if (!S.source) {
    main.appendChild(el("div", { text: "Pick a class or a group on the left. " +
        "Shift-click more to see them together.",
      style: { color: "#6b7280", padding: "20px 4px" } }));
    return;
  }
  applyFilters();
  restRight();
  var filtered = S.students.length < S.everyone.length;

  var head = el("div", { style: { display: "flex", alignItems: "center", gap: "8px",
    marginBottom: "10px", flexWrap: "wrap" } });
  head.appendChild(el("div", { text: S.source.label,
    style: { fontSize: "17px", fontWeight: "700" } }));
  head.appendChild(el("div", { text: (filtered ? S.students.length + " of " : "") +
      S.everyone.length + " students",
    style: { color: "#6b7280", fontSize: "12.5px" } }));

  var nSel = nSelected();
  var selInfo = el("div", { text: nSel ? nSel + " selected" : "",
    style: { color: "#2a78d6", fontSize: "12.5px", fontWeight: "600" } });
  selInfoRef = selInfo;
  head.appendChild(selInfo);

  var acts = el("div", { style: { marginLeft: "auto", display: "flex", gap: "6px",
    flexWrap: "wrap", alignItems: "center" } });

  // A segmented toggle rather than a checkbox: named views, one visibly
  // current. "table ☐" left you working out what unchecking would give you.
  var seg = el("div", { style: {
    display: "flex", border: "1px solid #c7d0dd", borderRadius: "7px",
    overflow: "hidden", marginRight: "4px" } });
  var view = S.charts ? "charts" : S.table ? "table" : "photos";
  [["Photos", "photos", ICONS.photos], ["Table", "table", ICONS.table],
   ["Charts", "charts", ICONS.chart]].forEach(function (o, i) {
    var on = view === o[1];
    var b = el("button", { text: o[0], style: {
      padding: "5px 12px", border: "0", cursor: "pointer", font: "inherit", fontSize: "12px",
      background: on ? "#2a78d6" : "#fff", color: on ? "#fff" : "#41556f",
      fontWeight: on ? "600" : "400",
      borderLeft: i ? "1px solid " + (on ? "#2a78d6" : "#c7d0dd") : "0" } });
    withIcon(b, o[2]);
    b.onclick = function () {
      if (on) return;
      // Leaving the charts goes back to whichever roster was up before them.
      S.charts = o[1] === "charts";
      if (!S.charts) S.table = o[1] === "table";
      colsOpen = false; saveView(); renderMain();
    };
    seg.appendChild(b);
  });
  acts.appendChild(seg);

  var nOn = filterActive(S.filter).length;
  var fb = withIcon(btn(nOn ? "Filter \u00b7 " + nOn : "Filter"), ICONS.filter);
  fb.setAttribute("data-bc-filter", "1");
  if (nOn || filterShown) {
    fb.style.borderColor = "#2a78d6";
    fb.style.color = "#1d5fae";
    fb.style.background = "#e7f0fd";
  }
  fb.title = filterShown ? "Hide the filters" : "Filter by major, matriculation, admit term or courses";
  fb.onclick = function () {
    filterShown = !filterShown;
    filterOpen = null;
    renderMain();
  };
  if (S.everyone.length) acts.appendChild(fb);
  var gb = gradesButton();
  if (gb) acts.appendChild(gb);

  var all = withIcon(btn("Select all"), ICONS.selectAll); all.onclick = function () {
    S.students.forEach(function (s) { S.sel[s.key] = true; }); renderMain();
  };
  var none = withIcon(btn("Clear"), ICONS.clearSel); none.onclick = function () { S.sel = {}; renderMain(); };
  var sched = withIcon(btn("Scheduling", true), ICONS.calendar); sched.onclick = openScheduling;
  var pr = iconButton(ICONS.print, "Print photo roster");
  pr.onclick = printPhotoRoster;
  var ex = iconButton(ICONS.download, "Export class list",
    "Save the selected students (or everyone shown) as a CSV file of UINs and names");
  ex.onclick = exportClassList;
  // Offering "Select all" and "Print photo roster" for an empty group is a
  // menu of things that cannot happen.
  if (S.students.length) {
    if (S.table && !S.charts) {
      var hf = hostFetchButton();
      if (hf) acts.appendChild(hf);
      acts.appendChild(columnsButton());
    }
    [all, none, sched, pr, ex].forEach(function (b) { acts.appendChild(b); });
    if (pathways().length) {
      var rep = iconButton(ICONS.report, "Pathway report",
        "Where the selected students (or everyone shown) stand on each pathway, to print or save as PDF");
      rep.onclick = printPathwayReport;
      acts.appendChild(rep);
    }
  }
  head.appendChild(acts);
  main.appendChild(head);
  if (S.everyone.length && filterShown) main.appendChild(filterBar());
  // The sidebar's "new group from…" button counts the same selection, and
  // Select all / Clear redraw this pane without redrawing that one.
  updateSelCount();

  if (filtered && !S.students.length) {
    var none2 = el("div", { style: { color: "#6b7280", padding: "24px 4px" } });
    none2.appendChild(el("div", { text: "Nobody here matches these filters.",
      style: { fontWeight: "600", marginBottom: "6px" } }));
    var clr = withIcon(btn("Clear filters"), ICONS.clear);
    clr.onclick = function () { S.filter = {}; filterOpen = null; renderMain(); };
    none2.appendChild(clr);
    main.appendChild(none2);
    shownOrder = [];
    return;
  }

  if (S.charts && S.students.length) {
    shownOrder = S.students.slice();
    main.appendChild(chartsView());
    chartsShown();
    return;
  }
  if (S.table && !S.charts) { main.appendChild(studentTable()); return; }

  if (!S.students.length) {
    var hint = el("div", { style: { color: "#6b7280", padding: "24px 4px", maxWidth: "34rem" } });
    var kind = S.source.kind;
    hint.appendChild(el("div", { text: kind === "group" ? "This group is empty."
        : kind === "multi" ? "Nobody is in any of these." : "Nobody is enrolled.",
      style: { fontWeight: "600", marginBottom: "4px" } }));
    hint.appendChild(el("div", {
      text: kind === "multi" ? "Shift-click one in the sidebar to take it out of the view."
        : kind === "group"
        ? "Open a class, select students, and drag one of their photos onto " +
          S.source.label + " in the sidebar. Or use the pencil to add them by name."
        : "Nobody is enrolled in this section.",
      style: { fontSize: "13px", lineHeight: "1.5" } }));
    main.appendChild(hint);
    return;
  }

  var grid = el("div", { style: {
    display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(104px,1fr))", gap: "10px" } });
  shownOrder = S.students.slice();
  S.students.forEach(function (s) {
    var on = !!S.sel[s.key];
    var card = el("div", { style: {
      position: "relative", background: "#fff", borderRadius: "8px", padding: "6px",
      border: on ? "2px solid #2a78d6" : "1px solid #d8dde5", cursor: "pointer",
      boxShadow: S.focus === s ? "0 0 0 2px #9ec5f4" : "none" } });
    var img = el("img", { src: s.photo || SILHOUETTE, style: {
      width: "100%", aspectRatio: "1/1", objectFit: "cover", borderRadius: "5px", display: "block",
      background: "#eee" } });
    s._img = img;
    watchPhoto(img, s);
    s._node = card;
    makeDragHandle(card, s);
    // On the photograph rather than the card: a tooltip on every card is a
    // tooltip in the way of reading the roster.
    img.title = "Drag to a group in the sidebar";
    card.appendChild(img);
    card.appendChild(el("div", { text: s.name, style: {
      fontSize: "11.5px", fontWeight: "600", marginTop: "4px", lineHeight: "1.2" } }));
    // Tabular figures so a column of them lines up digit for digit.
    if (s.uin) card.appendChild(el("div", { text: s.uin, style: {
      fontSize: "10px", color: "#5b6675", lineHeight: "1.25",
      fontVariantNumeric: "tabular-nums" } }));
    card.appendChild(el("div", { text: (s.majors || []).join(" / "), style: {
      fontSize: "10px", color: "#6b7280", lineHeight: "1.2",
      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }));
    noShiftTextSelect(card);
    card.onclick = function (ev) {
      if (ev.shiftKey) { selectRun(s, !S.sel[s.key]); renderMain(); return; }
      focusStudent(s);
    };

    var tick = el("div", { text: on ? "✓" : "", title: "Select", style: {
      position: "absolute", top: "9px", left: "9px", width: "18px", height: "18px",
      borderRadius: "4px", border: "1.5px solid " + (on ? "#2a78d6" : "#c7d0dd"),
      background: on ? "#2a78d6" : "rgba(255,255,255,.85)", color: "#fff",
      fontSize: "12px", lineHeight: "16px", textAlign: "center", fontWeight: "700" } });
    tick.onclick = function (ev) {
      ev.stopPropagation();
      if (ev.shiftKey) selectRun(s, !S.sel[s.key]);
      else { S.sel[s.key] = !S.sel[s.key]; selAnchor = s; }
      renderMain();
    };
    card.appendChild(tick);
    grid.appendChild(card);
  });
  main.appendChild(grid);
}

/* A table beats a wall of faces when you are reading rather than recognising —
 * scanning majors, checking who is a senior, pulling an email. Columns sort on
 * click, since that is the only thing a table offers that the grid cannot.
 *
 * Photos or table is remembered. Charts is not: they need every student's
 * registration history, and a console that opened on them would fetch eighty
 * records to show a class nobody had asked a question about yet. */
var VIEW_KEY = "banner_console_view";
function saveView() {
  try { localStorage.setItem(VIEW_KEY, S.table ? "table" : "photos"); } catch (e) {}
}
try { S.table = localStorage.getItem(VIEW_KEY) === "table"; } catch (e) {}

var tableSort = { col: "name", dir: 1 };
var suppressUntil = 0;
var selInfoRef = null;

function nSelected() {
  var n = 0;
  S.students.forEach(function (s) { if (S.sel[s.key]) n++; });
  return n;
}

/* Two things read the selection: the count above the roster, and the sidebar's
 * New group button, which offers to make a group of it. */
function updateSelCount() {
  var n = nSelected();
  if (selInfoRef) selInfoRef.textContent = n ? n + " selected" : "";
  syncGroupBtn();
}

/* Column widths persist, because a width you dragged is a preference, not a
 * property of the roster you happened to be looking at. */
var COLW_KEY = "banner_console_colw";
var colW = {};
try { colW = JSON.parse(localStorage.getItem(COLW_KEY)) || {}; } catch (e) { colW = {}; }
function saveColW() {
  try { localStorage.setItem(COLW_KEY, JSON.stringify(colW)); } catch (e) {}
}

var COLW_DEFAULT = { name: 190, uin: 92, grade: 150, majors: 210, standing: 95, admit: 100,
                     semesters: 92, year: 62, email: 190, from: 200 };
var SEL_W = 30, PIC_W = 38;        // the two fixed leading columns

// A pathway column carries a sentence, so it starts wide.
function widthOf(key) {
  return colW[key] || COLW_DEFAULT[key] || (/^pw:/.test(key) ? 300 : 120);
}

function tableWidth(COLS) {
  return COLS.reduce(function (a, c) { return a + widthOf(c.key); }, SEL_W + PIC_W);
}

/* Drag handle on a header's trailing edge. Width is tracked on the <col>
 * rather than the <th> so the whole column follows, and mousedown stops
 * propagating so a drag never registers as a sort. */
var tblRef = null;
function addResizer(th, colEl, key, COLS) {
  var grip = el("div", { style: {
    position: "absolute", top: "0", right: "-3px", width: "7px", height: "100%",
    cursor: "col-resize", userSelect: "none" } });
  grip.title = "Drag to resize. Double-click for the default width.";
  grip.onclick = function (ev) { ev.stopPropagation(); };
  // On the edge rather than the heading, as in a spreadsheet: a double-click
  // on the heading is two clicks, and each one sorts.
  grip.ondblclick = function (ev) {
    ev.stopPropagation();
    delete colW[key];
    saveColW();
    colEl.style.width = widthOf(key) + "px";
    tblRef.style.minWidth = tableWidth(COLS) + "px";
  };
  grip.onmousedown = function (ev) {
    ev.preventDefault(); ev.stopPropagation();
    var startX = ev.clientX;
    var startW = widthOf(key);
    var prevCursor = document.body.style.cursor;
    document.body.style.cursor = "col-resize";
    function move(e) {
      var w = Math.max(56, Math.round(startW + (e.clientX - startX)));
      colW[key] = w;
      colEl.style.width = w + "px";
      // min-width tracks the columns so the table can still outgrow the pane
      // and scroll, rather than squeezing its neighbours.
      tblRef.style.minWidth = tableWidth(COLS) + "px";
    }
    function up() {
      document.removeEventListener("mousemove", move, true);
      document.removeEventListener("mouseup", up, true);
      document.body.style.cursor = prevCursor;
      saveColW();
    }
    document.addEventListener("mousemove", move, true);
    document.addEventListener("mouseup", up, true);
  };
  th.appendChild(grip);
}

/* By year, then Spring, Summer, Fall: the calendar, not the alphabet, which
 * put Fall first. Anything that is not a term sorts after the terms. */
var SEASON_ORDER = { Spring: 0, Summer: 1, Fall: 2 };
function byAdmit(a, b) {
  var x = parseTerm(a.admit), y = parseTerm(b.admit);
  if (!x || !y) return (x ? -1 : 0) + (y ? 1 : 0);
  return x.year - y.year || SEASON_ORDER[x.season] - SEASON_ORDER[y.season];
}

/* Every column the table can show, hidden or not: the table draws the shown
 * ones, and the Columns menu lists them all. */
// Fewest terms here first, and whoever has no admit term on record last.
function byHere(a, b) {
  var x = semestersHere(startTerm(a), curTerm()), y = semestersHere(startTerm(b), curTerm());
  if (x == null || y == null) return (x == null ? 1 : 0) - (y == null ? 1 : 0);
  return x - y;
}

// Counted from the first term on the record, not an admit term: see startTerm.
function notAdmitted(s, td) {
  if (s.admit || !td.textContent) return;
  td.title = "From the first term on their registration record: Banner gives an admit " +
    "term only for students in your sections";
}

function tableColumns() {
  var term = curTerm();
  var COLS = [
    { key: "name", label: "Name", get: function (s) { return s.name; }, cmp: byName },
    { key: "uin", label: "UIN", get: function (s) { return s.uin; } },
    { key: "majors", label: "Major", get: function (s) { return (s.majors || []).join(" / "); } },
    { key: "standing", label: "Standing", get: function (s) { return s.standing || ""; } },
    { key: "admit", label: "Admitted", get: function (s) { return s.admit || ""; }, cmp: byAdmit },
    /* How long they have been here by the term shown: see semestersHere.
     * Standing is Banner's count of credits, which transfer credit moves;
     * these two are the calendar's. */
    { key: "semesters", label: "Semesters", cmp: byHere,
      hint: "Terms here before " + curLabel() + ", from the admit term, summers counted",
      get: function (s) {
        var n = semestersHere(startTerm(s), term);
        return n == null ? "" : String(n);
      },
      paint: notAdmitted },
    { key: "year", label: "Year", cmp: byHere,
      hint: "Year here in " + curLabel() + ": under 3 terms is year 1, under 6 is year 2",
      get: function (s) {
        var y = yearHere(semestersHere(startTerm(s), term));
        return y ? String(y) : "";
      },
      paint: notAdmitted },
    /* The registrar's figure, from the student host, which the table asks
     * for by itself while this column is shown (see hostFetchRun). Not the
     * estimate the pane works out from the letter grades: a column of those
     * would be read as the registrar's. */
    { key: "gpa", label: "GPA",
      hint: "The registrar's overall GPA, from Student Self-Service. Filled in one student " +
            "at a time while this column is shown and a Banner Plus tab is connected there",
      get: function (s) {
        if (!s.uin) return "";
        if (gpaKnown[s.uin]) {
          var g = registrarGPA(s);
          return g === null ? "None on file" : g.toFixed(2);
        }
        return hostTried[s.uin] ? (hostFetch ? "…" : "Couldn't fetch") : "";
      },
      paint: function (s, td) {
        if (s.uin && hostErrors[s.uin] && !gpaKnown[s.uin]) td.title = hostErrors[s.uin];
        if (s.uin && gpaKnown[s.uin] && registrarGPA(s) !== null) {
          td.style.fontVariantNumeric = "tabular-nums";
          return;
        }
        td.style.color = "#9aa1ab";
      },
      cmp: function (a, b) {
        var x = registrarGPA(a), y = registrarGPA(b);
        if (x === null || y === null) return (x !== null ? -1 : 0) + (y !== null ? 1 : 0) || byName(a, b);
        return x === y ? byName(a, b) : x > y ? -1 : 1;
      } },
    /* What Banner has awarded, off the student's profile on the student
     * host: empty until asked, there or by Fetch above the table. */
    { key: "degree", label: "Degree",
      hint: "Degrees awarded, from the student's profile in Student Self-Service. Filled in " +
            "one student at a time while this column is shown and a Banner Plus tab is connected there",
      get: function (s) {
        var g = s.uin && degreesKnown[s.uin];
        if (!g) return s.uin && hostTried[s.uin] ? (hostFetch ? "…" : "Couldn't fetch") : "";
        if (g.degrees.length) return g.degrees.map(degreeText).join("; ");
        if (!g.found) return "Couldn't read";
        return g.applications && !/^none$/i.test(g.applications)
          ? "None yet · applied: " + g.applications : "None";
      },
      paint: function (s, td) {
        var g = s.uin && degreesKnown[s.uin];
        if (!g || !g.degrees.length) td.style.color = "#6b7280";
        if (!g && s.uin && hostErrors[s.uin]) td.title = hostErrors[s.uin];
      } },
    { key: "email", label: "Email", get: function (s) { return s.email || ""; } }
  ];
  /* A class's own roster: each student's grade in it, beside the UIN. Only
   * for one class, because a student in two of a view of several has two
   * grades and a column has room for one. A group named after a class
   * ("PHYS 231", "PHYS 231 Fall 2025") gets the same column, read off each
   * student's registration history: a group is often a class's students
   * gathered by hand, from before the term shown or across its sections. */
  var vg = viewGrade();
  var gradeOf = vg && vg.of, gradeIn = vg && vg.what, inTerm = vg && vg.inTerm;
  if (gradeOf)
    COLS.splice(2, 0, { key: "grade", label: "Grade", history: S.source.kind === "group",
      hint: "Grade in " + gradeIn + (inTerm ? " in " + inTerm.season + " " + inTerm.year : "") +
        ": the final grade, or the midterm grade until there is one" +
        (S.source.kind === "group" && !inTerm ? ". From the latest time each student took it" : ""),
      get: function (s) {
        var g = gradeOf(s);
        if (!g) return S.source.kind === "group" && !s.history ?
          (s.historyError ? NO_RECORD : filterLoading ? "…" : "") : "";
        return g.grade + (g.final ? "" : " midterm") + (g.termCode && g.termCode !== term ? " " + g.term : "");
      },
      // A chip in the charts' colour for the grade, so a class reads at a glance.
      paint: function (s, td) {
        var g = gradeOf(s);
        if (!g) return;
        td.textContent = "";
        td.setAttribute("data-bc-grade", g.grade + (g.final ? "" : " midterm"));
        var chip = chartChip(GRADE_COLOR[gradeBar({ final: g.grade })]);
        chip.style.marginRight = "6px";
        chip.style.verticalAlign = "0";
        td.appendChild(chip);
        td.appendChild(el("span", { text: g.grade, style: { fontWeight: "600" } }));
        if (!g.final) td.appendChild(el("span", { text: " midterm", style: { color: "#6b7280" } }));
        // An earlier term's grade says which term, so it isn't read as this one's.
        if (g.termCode && g.termCode !== term)
          td.appendChild(el("span", { text: " " + g.term, style: { color: "#6b7280" } }));
      },
      cmp: function (a, b) {
        var x = gradeRank(gradeOf(a)), y = gradeRank(gradeOf(b));
        return x === y ? byName(a, b) : x > y ? -1 : 1;
      } });
  // In a view of several, which of them each student came from. The overlap
  // is often the reason for looking at several at once.
  if (S.source.kind === "multi")
    COLS.push({ key: "from", label: "In", get: function (s) { return (s.from || []).join(", "); } });
  /* A column per pathway. It needs registrations, which a class roster does
   * not carry, so the table asks for them: somebody who has defined a pathway
   * and is reading a table wants that column filled, not a click to fill it.
   * The photo grid does not ask, and nor does a table with the column hidden. */
  pathways().forEach(function (pw) {
    var memo = {};
    function result(s) {
      if (!s.history || !pathwayApplies(pw, s)) return null;
      return memo[s.key] || (memo[s.key] = pathwayStatus(pw, s.history, term));
    }
    COLS.push({ key: "pw:" + pw.name, label: pw.name,
      // The status as a coloured chip, so a column of forty reads at a glance.
      paint: function (s, td) {
        var r = result(s);
        if (!r) return;
        var tone = PW_TONE[pathwayTone(r)];
        td.textContent = "";
        td.setAttribute("data-bc-tone", pathwayTone(r));
        td.appendChild(el("span", { text: r.statuses.join(", "), style: {
          background: tone.bg, color: tone.fg, fontWeight: "600", borderRadius: "4px",
          padding: "1px 6px" } }));
        if (r.notes.length) td.appendChild(document.createTextNode(" " + r.notes.join("; ")));
      },
      get: function (s) {
        var r = result(s);
        if (!pathwayApplies(pw, s)) return "";
        return r ? pathwaySummary(r) : s.historyError ? NO_RECORD : filterLoading ? "…" : "";
      },
      cmp: function (a, b) {
        var x = result(a), y = result(b);
        if (!x || !y) return (x ? -1 : 0) + (y ? 1 : 0);
        return pathwayCompare(x, y);
      } });
  });
  return orderColumns(COLS);
}

function studentTable() {
  var COLS = tableColumns().filter(function (c) {
    return c.key === "name" || !colIsHidden(c.key);
  });
  if (COLS.some(function (c) { return /^pw:/.test(c.key) || c.history; })) loadFilterHistories();
  var col = COLS.filter(function (c) { return c.key === tableSort.col; })[0] || COLS[0];
  // Every column is text. numeric:true keeps UINs and "2Y"-style values in
  // human order rather than lexical. Name brings its own comparison, because
  // what it shows is not what it sorts by.
  var cmp = col.cmp || function (a, b) {
    return String(col.get(a)).localeCompare(String(col.get(b)), undefined, { numeric: true });
  };
  var rows = S.students.slice().sort(function (a, b) { return cmp(a, b) * tableSort.dir; });
  shownOrder = rows;

  /* Fills the pane, and every dragged width stays exact.
   *
   * table-layout:fixed is what makes a dragged width stick; with auto layout
   * the browser re-decides column widths from the content on every render.
   *
   * width:100% alone would redistribute the surplus across all the columns,
   * undoing a drag; a fixed pixel width alone would leave the table stuck at
   * its old size when the pane narrows for the detail view, so it overflowed
   * and looked as though the right pane had covered it. A trailing spacer
   * column with no width of its own absorbs whatever is left over, and
   * min-width keeps the columns honest when the pane is too narrow for them. */
  var tbl = el("table", { style: { borderCollapse: "collapse", tableLayout: "fixed",
    background: "#fff", borderRadius: "8px", fontSize: "12.5px",
    width: "100%", minWidth: tableWidth(COLS) + "px" } });

  var cg = el("colgroup");
  cg.appendChild(el("col", { style: { width: SEL_W + "px" } }));
  cg.appendChild(el("col", { style: { width: PIC_W + "px" } }));
  var colEls = COLS.map(function (c) {
    var ce = el("col", { style: { width: widthOf(c.key) + "px" } });
    cg.appendChild(ce);
    return ce;
  });
  cg.appendChild(el("col"));          // spacer: takes the slack
  tbl.appendChild(cg);
  tblRef = tbl;

  var hr = el("tr");
  hr.appendChild(el("th", { style: { background: "#f4f6fa", borderBottom: "1px solid #d8dde5" } }));
  hr.appendChild(el("th", { style: { background: "#f4f6fa", borderBottom: "1px solid #d8dde5" } }));
  COLS.forEach(function (c, i) {
    var th = el("th", { title: c.hint || c.label,
      text: c.label + (tableSort.col === c.key ? (tableSort.dir > 0 ? " ▲" : " ▼") : ""),
      style: { textAlign: "left", padding: "7px 8px", background: "#f4f6fa", cursor: "pointer",
               borderBottom: "1px solid #d8dde5", fontWeight: "600", color: "#41556f",
               whiteSpace: "nowrap", position: "relative", overflow: "hidden",
               textOverflow: "ellipsis" } });
    th.onclick = function () {
      if (tableSort.col === c.key) tableSort.dir *= -1;
      else { tableSort.col = c.key; tableSort.dir = 1; }
      renderMain();
    };
    addResizer(th, colEls[i], c.key, COLS);
    // The resize grip's mousedown is prevented, so a drag from the edge
    // resizes and never starts a move.
    columnDragSource(th, c);
    columnDragTarget(th, c, COLS, true);
    hr.appendChild(th);
  });
  hr.appendChild(el("th", { style: { background: "#f4f6fa",
    borderBottom: "1px solid #d8dde5" } }));
  tbl.appendChild(hr);

  /* Drag across rows to select a run of them.
   *
   * A plain click still opens the student, so the two gestures are told apart
   * by movement: under a few pixels it is a click, beyond that it is a drag
   * and the click that follows mouseup is swallowed. Dragging applies the
   * opposite of the anchor row's current state, so a drag over selected rows
   * clears them — the spreadsheet convention, and the only one that makes a
   * mis-drag undoable by repeating it. */
  var trOf = [];
  var drag = null;

  function paintRow(s, tr) {
    var on = !!S.sel[s.key];
    tr.style.background = S.focus === s ? "#e7f0fd" : (on ? "#e8f1ff" : "transparent");
    if (tr.__cb) tr.__cb.checked = on;
    // Only a selected row is a handle; see dragPayload.
    tr.draggable = on;
  }

  function repaintRows() {
    trOf.forEach(function (r) { paintRow(r.s, r.tr); });
    updateSelCount();
  }

  function applyDrag(toIdx) {
    var lo = Math.min(drag.from, toIdx), hi = Math.max(drag.from, toIdx);
    for (var i = 0; i < trOf.length; i++) {
      if (i < lo || i > hi) continue;
      S.sel[trOf[i].s.key] = drag.want;
      paintRow(trOf[i].s, trOf[i].tr);
    }
    updateSelCount();
  }

  function rowIndexAt(x, y) {
    var node = document.elementFromPoint(x, y);
    while (node && node.tagName !== "TR") node = node.parentNode;
    if (!node) return -1;
    for (var i = 0; i < trOf.length; i++) if (trOf[i].tr === node) return i;
    return -1;
  }

  function endDrag() {
    document.removeEventListener("mousemove", onMove, true);
    document.removeEventListener("mouseup", onUp, true);
    document.body.style.userSelect = "";
    // Time-boxed rather than a flag waiting to be consumed: a drag that ends
    // outside a row produces no click at all, and a latched flag would then
    // swallow the next real one.
    if (drag && drag.moved) suppressUntil = Date.now() + 350;
    drag = null;
  }
  function onMove(ev) {
    if (!drag) return;
    if (!drag.moved && Math.abs(ev.clientY - drag.y) + Math.abs(ev.clientX - drag.x) < 5) return;
    if (!drag.moved) {
      drag.moved = true;
      document.body.style.userSelect = "none";
      // The anchor row joins the selection the moment a drag begins.
      S.sel[trOf[drag.from].s.key] = drag.want;
      selAnchor = trOf[drag.from].s;
      paintRow(trOf[drag.from].s, trOf[drag.from].tr);
    }
    ev.preventDefault();
    var i = rowIndexAt(ev.clientX, ev.clientY);
    if (i >= 0) applyDrag(i);
  }
  function onUp() { endDrag(); }

  rows.forEach(function (s, idx) {
    var on = !!S.sel[s.key];
    var tr = el("tr", { style: { cursor: "pointer",
      background: S.focus === s ? "#e7f0fd" : (on ? "#e8f1ff" : "transparent") } });
    trOf.push({ s: s, tr: tr });
    s._node = tr;

    makeDragHandle(tr, s);
    tr.draggable = on;
    tr.onmousedown = function (ev) {
      if (ev.button !== 0) return;
      // A shift-click selects a run on click; it is not the start of a sweep.
      if (ev.shiftKey) { ev.preventDefault(); return; }
      // A selected row is carried to a group by the browser's own drag, and
      // sweeping would fight it.
      if (S.sel[s.key]) return;
      drag = { from: idx, want: !S.sel[s.key], moved: false, x: ev.clientX, y: ev.clientY };
      document.addEventListener("mousemove", onMove, true);
      document.addEventListener("mouseup", onUp, true);
    };
    tr.onclick = function (ev) {
      if (Date.now() < suppressUntil) return;
      if (ev.shiftKey) { selectRun(s, !S.sel[s.key]); repaintRows(); return; }
      focusStudent(s);
    };

    var tdSel = el("td", { style: { padding: "4px 6px", borderBottom: "1px solid #eef1f5" } });
    var cb = el("input", { type: "checkbox" });
    cb.checked = on;
    tr.__cb = cb;
    cb.onmousedown = function (ev) { ev.stopPropagation(); };
    cb.onclick = function (ev) {
      ev.stopPropagation();
      // The box has already flipped itself, so its state is the one wanted.
      if (ev.shiftKey) { selectRun(s, cb.checked); repaintRows(); return; }
      S.sel[s.key] = cb.checked;
      selAnchor = s;
      paintRow(s, tr);
      updateSelCount();
    };
    tdSel.appendChild(cb);
    tr.appendChild(tdSel);

    var tdPic = el("td", { style: { padding: "2px 4px", borderBottom: "1px solid #eef1f5" } });
    var im = el("img", { src: s.photo || SILHOUETTE, style: { width: "26px", height: "26px",
      objectFit: "cover", borderRadius: "4px", display: "block" } });
    s._img = im;
    watchPhoto(im, s);
    makeDragHandle(im, s);
    // Keeps the row's range-select from starting on the thumbnail.
    im.addEventListener("mousedown", function (ev) { ev.stopPropagation(); });
    im.title = "Drag to a group in the sidebar";
    tdPic.appendChild(im);
    tr.appendChild(tdPic);

    COLS.forEach(function (c) {
      var v = c.get(s);
      var td = el("td", { style: { padding: "5px 8px", borderBottom: "1px solid #eef1f5",
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } });
      td.title = v;
      if (c.key === "name") {
        td.appendChild(el("b", { text: v }));
        if (s.confidential)
          td.appendChild(el("span", { text: " C", title: "Directory information confidential",
            style: { color: "#b3261e", fontWeight: "700" } }));
      } else {
        td.textContent = v;
        if (c.key === "uin") td.style.fontVariantNumeric = "tabular-nums";
        if (c.paint) c.paint(s, td);
      }
      tr.appendChild(td);
    });
    tr.appendChild(el("td", { style: { borderBottom: "1px solid #eef1f5" } }));
    tbl.appendChild(tr);
  });
  return tbl;
}
