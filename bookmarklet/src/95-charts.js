/* ---- Charts ---------------------------------------------------------------
 *
 * The third way to look at whoever is shown. Photos and the table say who
 * they are; this says what they have taken and how it went: for a few
 * courses, how many of these students registered in each semester, and the
 * grades they got.
 *
 * Above them, how long these students have been here, which needs nothing
 * loaded and so is there while the rest waits.
 *
 * Both charts are a grid, a row per course and a column per semester, with
 * the columns the same width in each so a semester lines up down the page.
 * A row per course rather than a coloured line per course, because the
 * courses are picked by the reader and there is no telling how many: six
 * lines can be told apart and twelve cannot, and a grid does not care.
 *
 * What a bar stands for is where it sits, and the letter or number under it;
 * colour says it again, so a page of histograms can be read at a glance.
 * Grades run from blue through a grey C to red, the two ends of one scale,
 * and a withdrawal is a darker grey, off the scale as it is off the letters.
 * The years here are one blue, darker the longer the student has been here,
 * which carries the year into the view by semester.
 *
 * The counting is courseTally in 40-domain. It reads registration histories,
 * so the view asks for everyone's, as the pathway columns do.
 */

var CHARTC_KEY = "banner_console_chartcourses";
var CHART_AUTO = 6;            // courses charted before any are picked
var CHART_NAMES = 8;           // names listed in a tooltip before "and N more"

/* The courses charted: codes, kept between visits like the pathways, because
 * the courses a department watches do not change with the roster on screen.
 * null until some are picked, and until then it is the few that most of the
 * students shown have taken: a page that draws nothing until six boxes are
 * ticked answers nobody. */
var chartPicks = null;
try { chartPicks = JSON.parse(localStorage.getItem(CHARTC_KEY)); } catch (e) { chartPicks = null; }
if (!Array.isArray(chartPicks)) chartPicks = null;
var chartPickOpen = false;

/* The order of the course list: by how many of the students shown took each,
 * which puts the courses worth charting at the top, or by code, for finding
 * one by name. Kept, as the picks are. */
var CHARTSORT_KEY = "banner_console_chartsort";
var chartPickSort = "n";
try { if (localStorage.getItem(CHARTSORT_KEY) === "code") chartPickSort = "code"; } catch (e) {}

function saveChartPicks() {
  try {
    if (chartPicks) localStorage.setItem(CHARTC_KEY, JSON.stringify(chartPicks));
    else localStorage.removeItem(CHARTC_KEY);
  } catch (e) {}
}

function byCourseCode(a, b) { return a.localeCompare(b, undefined, { numeric: true }); }

function chartCourses(taken) {
  if (chartPicks) return chartPicks.slice().sort(byCourseCode);
  return taken.slice().sort(function (a, b) { return b.n - a.n || byCourseCode(a.value, b.value); })
    .slice(0, CHART_AUTO).map(function (o) { return o.value; }).sort(byCourseCode);
}

// Geometry, in pixels. The grade bars set the column: six of them, or seven.
var CH_LABEL = 176;            // the course column
var CH_PAD = 10;               // either side of a cell
var CH_SLOT = 19;              // a grade bar and the gap after it
var CH_BAR = 15;
var CH_WGAP = 9;               // before W, which is not a grade
var CH_TOP = 6, CH_NLINE = 16, CH_PLOT = 76;   // a grade cell, top to baseline
var CH_LETTERS = 15;           // the letters under the bars
var CH_EPLOT = 76;             // the tallest enrolment bar
var CH_BLUE = "#2a78d6";
// Withdrawals and off-scale grades: 3.6:1 on white, where the lighter greys
// the console uses for text would not be seen as a bar.
var CH_GREY = "#7d8794";

/* A grade's colour: a diverging scale, blue for A and B, red for D and F,
 * with C a neutral grey between them. Checked with a colour-vision simulator:
 * each neighbour stays apart under the common colour blindnesses, and the
 * letter under every bar says it anyway. */
var GRADE_COLOR = { A: "#0f4a96", B: "#4f97ea", C: "#aab0b8", D: "#ec7676", F: "#b8262a",
                    W: CH_GREY, Other: CH_GREY };

/* A year here's colour: one blue, light to dark, the fifth year on all one
 * shade. The lightest still stands out from white. */
var YEAR_COLOR = ["#84b9f3", "#519ced", "#2370cd", "#1757ac", "#0e3d7e"];
function yearColor(y) { return YEAR_COLOR[Math.max(0, Math.min(y, YEAR_COLOR.length) - 1)]; }

// A colour chip, for a tooltip line or a legend.
function chartChip(color) {
  return el("span", { style: { display: "inline-block", width: "9px", height: "9px",
    borderRadius: "2px", background: color, flex: "0 0 auto", alignSelf: "center" } });
}

function plural(n, word) { return n + " " + word + (n === 1 ? "" : "s"); }

/* ---- the tooltip, and selecting from a chart ------------------------------
 *
 * One tooltip, on the app rather than in the pane, so a cell at the edge of
 * a scrolled grid is not clipped by it. It never takes the pointer, or it
 * would steal the hover that raised it. Everything it says is also in the
 * cell's label for a screen reader, and focus raises it as hover does.
 */
var chartTip = null;

function hideChartTip() {
  if (chartTip) { chartTip.remove(); chartTip = null; }
}

/* Under the anchor, or over it when there is no room. beside puts it to
 * the right instead, for a bar whose axis labels are what lies under it. */
function showChartTip(anchor, nodes, beside) {
  hideChartTip();
  chartTip = el("div", { "data-bc-charttip": "1", style: {
    position: "absolute", zIndex: "20", pointerEvents: "none", background: "#fff",
    border: "1px solid #c7d0dd", borderRadius: "8px", padding: "8px 11px",
    boxShadow: "0 8px 24px rgba(15,18,25,.16)", fontSize: "12px", lineHeight: "1.45",
    maxWidth: "340px" } }, nodes);
  app.appendChild(chartTip);
  var r = anchor.getBoundingClientRect(), t = chartTip.getBoundingClientRect();
  var top = r.bottom + 6, left = r.left;
  if (beside) {
    top = Math.min(r.top, window.innerHeight - t.height - 8);
    left = r.right + 8;
    if (left + t.width > window.innerWidth - 8) left = r.left - t.width - 8;
  } else if (top + t.height > window.innerHeight - 8) {
    top = r.top - t.height - 6;
  }
  chartTip.style.left = Math.max(8, Math.min(left, window.innerWidth - t.width - 8)) + "px";
  chartTip.style.top = Math.max(8, top) + "px";
}

// "Jane A Doe (B+), John Smith": the grade where the bar's letter is not it.
function tipNames(list, bar) {
  var names = list.slice(0, CHART_NAMES).map(function (x) {
    var s = x.s || x;
    return s.name + (x.grade && x.grade !== bar ? " (" + x.grade + ")" : "");
  }).join(", ");
  return names + (list.length > CHART_NAMES ? ", and " + (list.length - CHART_NAMES) + " more" : "");
}

function tipLine(head, n, names, strong, headW, color) {
  var r = el("div", { style: { display: "flex", gap: "8px", alignItems: "baseline",
    background: strong ? "#e7f0fd" : "transparent", borderRadius: "4px",
    margin: "0 -4px", padding: "0 4px" } });
  if (color !== undefined) r.appendChild(color ? chartChip(color) : el("span", { style: { width: "9px", flex: "0 0 auto" } }));
  r.appendChild(el("span", { text: head, style: { flex: "0 0 auto", minWidth: headW + "px", color: "#6b7280" } }));
  r.appendChild(el("b", { text: String(n), style: { flex: "0 0 auto", minWidth: "16px",
    textAlign: "right", fontVariantNumeric: "tabular-nums" } }));
  r.appendChild(el("span", { text: names, style: { color: "#41556f" } }));
  return r;
}

/* What a cell holds, spelled out: the table behind the picture. bar, when a
 * bar is under the pointer, marks that bar's line. */
function cellTip(title, cell, bar, grades) {
  var out = [el("div", { text: title, style: { fontWeight: "700" } })];
  var sub = plural(cell.n, "student") + " registered";
  if (grades && cell.graded) sub += " · mean grade " + (cell.points / cell.graded).toFixed(2);
  out.push(el("div", { text: sub, style: { color: "#6b7280", marginBottom: "4px" } }));
  if (grades) {
    // One width for the first column, so the counts line up down the list.
    var headW = cell.pending.length ? 70 : cell.bars.Other ? 34 : 12;
    GRADE_BARS.forEach(function (b) {
      if (cell.bars[b])
        out.push(tipLine(b, cell.bars[b].length, tipNames(cell.bars[b], b), b === bar, headW, GRADE_COLOR[b]));
    });
    if (cell.pending.length)
      out.push(tipLine("No grade yet", cell.pending.length, tipNames(cell.pending), false, headW, null));
  } else {
    out.push(el("div", { text: tipNames(cell.students), style: { color: "#41556f" } }));
  }
  out.push(el("div", { text: "Click to select " + (bar ? "the " + plural(cell.bars[bar].length, "student") +
      " with " + (bar === "Other" ? "another grade" : bar === "W" ? "a W" : "a" + (bar === "A" || bar === "F" ? "n " : " ") + bar)
      : cell.n === 1 ? "this student" : "these " + cell.n),
    style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } }));
  return out;
}

/* A click on a chart selects the students behind it, which is the way from
 * a bar to the people: the count above the roster follows, New group in the
 * sidebar offers to keep them, and Table shows them ticked. Shift adds to
 * the selection, as it does in the roster. */
function chartSelect(list, what, add) {
  if (!add) S.sel = {};
  list.forEach(function (x) { S.sel[(x.s || x).key] = true; });
  selAnchor = null;
  updateSelCount();
  // The words only: idle() would end the progress bar of a load still running.
  status.textContent = "Selected " + plural(list.length, "student") + ": " + what;
}

/* Hover, focus and click, for a cell or a bar inside one. tip() builds the
 * tooltip, which hangs off anchor so it does not jump from bar to bar;
 * pick() is who a click selects. */
function chartHot(node, anchor, tint, tip, pick, what, beside) {
  var was = null;
  function on() {
    if (tint && was === null) { was = node.style.background; node.style.background = tint; }
    showChartTip(anchor, tip(), beside);
  }
  function off() {
    if (was !== null) { node.style.background = was; was = null; }
    hideChartTip();
  }
  node.onmouseenter = on;
  node.onmouseleave = off;
  node.onfocus = on;
  node.onblur = off;
  node.style.cursor = "pointer";
  node.onclick = function (ev) {
    ev.stopPropagation();
    chartSelect(pick(), what, ev.shiftKey);
  };
  node.onkeydown = function (ev) {
    if (ev.key !== "Enter" && ev.key !== " ") return;
    ev.preventDefault();
    chartSelect(pick(), what, ev.shiftKey);
  };
}

/* ---- the grids -------------------------------------------------------------- */

/* A grid wider than the pane scrolls inside its card, under a heading that
 * stays where it is. The two grids scroll as one, or a semester would stop
 * lining up down the page the first time either was moved. */
var chartScrollers = [];

function chartCard(title, sub, body) {
  var card = el("div", { style: { background: "#fff", borderRadius: "8px",
    padding: "12px 14px 14px", marginBottom: "12px" } });
  card.appendChild(el("div", { text: title, style: { fontWeight: "700", fontSize: "13.5px" } }));
  card.appendChild(el("div", { text: sub, style: { color: "#6b7280", fontSize: "11.5px",
    lineHeight: "1.45", margin: "1px 0 10px", maxWidth: "62rem" } }));
  var scroller = el("div", { style: { overflowX: "auto" } }, [body]);
  scroller.onscroll = function () {
    chartScrollers.forEach(function (o) {
      if (o !== scroller && o.scrollLeft !== scroller.scrollLeft) o.scrollLeft = scroller.scrollLeft;
    });
  };
  chartScrollers.push(scroller);
  card.appendChild(scroller);
  return card;
}

/* Once the view is in the page: a grid too wide for it opens on the newest
 * semesters, at the right, since those are the ones being asked about. It
 * cannot be set before the grid is in the page and has a width. */
function chartsShown() {
  chartScrollers.forEach(function (o) { o.scrollLeft = o.scrollWidth; });
}

/* The frame both grids share: a heading per semester, a row per course, and
 * a last column for every semester together. The first and last columns
 * stay put when a long run of semesters scrolls between them. cellOf(row,
 * sem, cell) and allOf(row) return a td. */
function chartGrid(kind, tally, colW, labelOf, cellOf, allOf) {
  // table-layout:fixed only holds the columns to their widths when the table
  // has a width of its own.
  var tbl = el("table", { "data-bc-chart": kind, style: { borderCollapse: "separate",
    borderSpacing: "0", tableLayout: "fixed", fontSize: "11px",
    width: CH_LABEL + (tally.semesters.length + 1) * colW + 14 + "px" } });
  var cg = el("colgroup");
  cg.appendChild(el("col", { style: { width: CH_LABEL + "px" } }));
  tally.semesters.forEach(function () { cg.appendChild(el("col", { style: { width: colW + "px" } })); });
  cg.appendChild(el("col", { style: { width: colW + 14 + "px" } }));
  tbl.appendChild(cg);

  var headStyle = { fontSize: "10.5px", fontWeight: "600", color: "#6b7280", textAlign: "center",
    padding: "0 2px 5px", whiteSpace: "nowrap", borderBottom: "1px solid #e6eaf0" };
  var hr = el("tr");
  hr.appendChild(el("th", { style: { position: "sticky", left: "0", background: "#fff",
    borderBottom: "1px solid #e6eaf0", zIndex: "1" } }));
  tally.semesters.forEach(function (sem) { hr.appendChild(el("th", { text: sem.label, style: headStyle })); });
  var allHead = el("th", { text: "All semesters", style: headStyle });
  allHead.style.position = "sticky";
  allHead.style.right = "0";
  allHead.style.background = "#fff";
  hr.appendChild(allHead);
  tbl.appendChild(hr);

  tally.courses.forEach(function (row) {
    var tr = el("tr", { "data-course": row.course });
    var th = el("th", { scope: "row", style: { position: "sticky", left: "0", background: "#fff",
      zIndex: "1", textAlign: "left", verticalAlign: "top", fontWeight: "400", padding: "0",
      borderBottom: "1px solid #eef1f5" } });
    th.appendChild(labelOf(row));
    tr.appendChild(th);
    tally.semesters.forEach(function (sem) {
      var cell = row.cells[sem.key];
      var td = cell ? cellOf(row, sem, cell) : el("td");
      td.style.borderBottom = "1px solid #eef1f5";
      td.style.verticalAlign = "top";
      td.style.padding = "0";
      if (cell) td.setAttribute("data-sem", sem.label);
      tr.appendChild(td);
    });
    var all = allOf(row);
    all.style.borderBottom = "1px solid #eef1f5";
    all.style.borderLeft = "1px solid #e6eaf0";
    all.style.background = "#f7f9fc";
    all.style.verticalAlign = "top";
    all.style.padding = "0";
    all.style.position = "sticky";
    all.style.right = "0";
    all.setAttribute("data-sem", "All semesters");
    tr.appendChild(all);
    tbl.appendChild(tr);
  });
  return tbl;
}

function courseLabel(row, height, ticks) {
  var box = el("div", { style: { position: "relative", height: height + "px",
    padding: CH_TOP + "px 30px 0 0", boxSizing: "border-box", overflow: "hidden" } });
  box.appendChild(el("div", { text: row.course, style: { fontWeight: "700", fontSize: "12.5px",
    color: "#16191f", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }));
  if (row.title) box.appendChild(el("div", { text: row.title, title: row.title, style: {
    color: "#6b7280", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }));
  // The row's own axis: the cells to the right share one scale, and these
  // two figures, level with the top line and the baseline, are it.
  (ticks || []).forEach(function (t) {
    box.appendChild(el("div", { text: String(t.v), style: { position: "absolute", right: "5px",
      top: t.y - 6 + "px", fontSize: "10.5px", lineHeight: "12px", color: "#6b7280",
      fontVariantNumeric: "tabular-nums" } }));
  });
  return box;
}

/* Enrolment: one bar a semester, every one labelled, so there is no axis to
 * read. One scale for the whole grid, because how a course's numbers stand
 * against another's is half of what is being asked. */
function enrolmentGrid(tally, colW) {
  var max = 1, rowH = CH_TOP + 16 + CH_EPLOT + 8;
  tally.courses.forEach(function (row) {
    tally.semesters.forEach(function (sem) {
      if (row.cells[sem.key]) max = Math.max(max, row.cells[sem.key].n);
    });
  });
  return chartGrid("enrolment", tally, colW,
    function (row) { return courseLabel(row, rowH); },
    function (row, sem, cell) {
      var td = el("td", { tabindex: "0", "data-n": String(cell.n),
        "aria-label": row.course + ", " + sem.label + ": " + plural(cell.n, "student") + " registered" +
          ((cell.bars.W || []).length ? ", " + cell.bars.W.length + " withdrew" : "") });
      var box = el("div", { style: { height: rowH + "px", boxSizing: "border-box",
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "flex-end",
        paddingBottom: "8px" } });
      var h = Math.max(2, Math.round(cell.n / max * CH_EPLOT));
      // Those who withdrew are the grey on top, so a course people drop
      // shows it before anybody points at it.
      var w = (cell.bars.W || []).length;
      var hw = w ? Math.max(2, Math.round(w / cell.n * h)) : 0;
      if (hw && hw > h - 2) hw = w === cell.n ? h : h - 2;
      box.appendChild(el("div", { text: String(cell.n), style: { fontSize: "12px", fontWeight: "600",
        color: "#16191f", lineHeight: "16px" } }));
      var radius = Math.min(4, h) + "px " + Math.min(4, h) + "px 0 0";
      var bar = el("div", { style: { width: "30px", height: h + "px", display: "flex",
        flexDirection: "column", borderRadius: radius, overflow: "hidden" } });
      if (hw) bar.appendChild(el("div", { "data-withdrawn": String(w), style: {
        flex: "0 0 " + hw + "px", background: CH_GREY,
        // A hair of white between the two, so they read as two parts.
        borderBottom: hw < h ? "1px solid #fff" : "0", boxSizing: "border-box" } }));
      if (hw < h) bar.appendChild(el("div", { style: { flex: "1 1 auto", background: CH_BLUE } }));
      box.appendChild(bar);
      // The baseline, a hair wider than the bar standing on it.
      box.appendChild(el("div", { style: { width: "60px", height: "1px", background: "#c7d0dd" } }));
      td.appendChild(box);
      chartHot(td, td, "#f1f6fd",
        function () { return cellTip(row.course + " · " + sem.label, cell, null, false); },
        function () { return cell.students; }, row.course + ", " + sem.label);
      return td;
    },
    function (row) {
      var td = el("td", { "data-n": String(row.all.n) });
      var box = el("div", { style: { height: rowH + "px", boxSizing: "border-box", display: "flex",
        flexDirection: "column", alignItems: "center", justifyContent: "flex-end",
        paddingBottom: "9px" } });
      box.appendChild(el("div", { text: String(row.all.n), style: { fontSize: "15px",
        fontWeight: "700", color: "#16191f", lineHeight: "1.2" } }));
      box.appendChild(el("div", { text: row.all.n === 1 ? "registration" : "registrations",
        style: { fontSize: "10px", color: "#6b7280" } }));
      td.appendChild(box);
      return td;
    });
}

// The bars drawn in every grade cell: Other only if somebody has one.
function gradeBarsShown(tally) {
  var other = tally.courses.some(function (row) { return row.all.bars.Other; });
  return GRADE_BARS.filter(function (b) { return b !== "Other" || other; });
}

function gradeCell(row, semLabel, cell, bars, max, ownAxis) {
  var td = el("td", { tabindex: "0", "data-n": String(cell.n),
    "aria-label": row.course + ", " + semLabel + ": " + plural(cell.n, "student") + ". " +
      bars.filter(function (b) { return cell.bars[b]; })
        .map(function (b) { return b + " " + cell.bars[b].length; }).join(", ") +
      (cell.pending.length ? (cell.n > cell.pending.length ? ", " : "") + cell.pending.length + " with no grade yet" : "") });
  var box = el("div", { style: { padding: CH_TOP + "px " + (CH_PAD + (ownAxis ? 14 : 0)) + "px 5px " +
    CH_PAD + "px", position: "relative" } });
  var what = row.course + ", " + semLabel;
  var nGraded = cell.n - cell.pending.length;
  box.appendChild(el("div", { text: "n = " + cell.n +
      (cell.pending.length && nGraded ? " · " + cell.pending.length + " no grade yet" : ""),
    style: { height: CH_NLINE + "px", lineHeight: CH_NLINE + "px", fontSize: "11px", color: "#6b7280",
             whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" } }));

  var plot = el("div", { style: { height: CH_PLOT + "px", display: "flex", alignItems: "flex-end",
    borderTop: "1px solid #eef1f5", borderBottom: "1px solid #c7d0dd", boxSizing: "border-box",
    position: "relative" } });
  if (!nGraded) {
    // A term under way has registrations and no grades: say so, in the
    // space an empty plot would leave looking like a mistake.
    plot.style.alignItems = "center";
    plot.style.justifyContent = "center";
    plot.appendChild(el("span", { text: "no grades yet", style: { color: "#9aa1ab", fontSize: "10px" } }));
  }
  var letters = el("div", { style: { display: "flex", height: CH_LETTERS + "px",
    lineHeight: CH_LETTERS + "px", fontSize: "11px", color: "#6b7280" } });
  bars.forEach(function (b) {
    var lead = b === "W" ? CH_WGAP + "px" : "0";
    if (!nGraded) return;
    letters.appendChild(el("span", { text: b === "Other" ? "?" : b, style: { flex: "0 0 " + CH_SLOT + "px",
      marginLeft: lead, textAlign: "center", paddingRight: CH_SLOT - CH_BAR + "px", boxSizing: "border-box" } }));
    var list = cell.bars[b] || [];
    // The slot is the whole height of the plot, so a bar of one student is
    // as easy to point at as a bar of twenty.
    var slot = el("div", { "data-grade": b, "data-n": String(list.length), style: {
      flex: "0 0 " + CH_SLOT + "px", marginLeft: lead, height: "100%", display: "flex",
      alignItems: "flex-end" } });
    if (list.length) {
      var h = Math.max(2, Math.round(list.length / max * (CH_PLOT - 2)));
      var fill = el("div", { style: { width: CH_BAR + "px", height: h + "px",
        background: GRADE_COLOR[b], borderRadius: Math.min(4, h) + "px " + Math.min(4, h) + "px 0 0" } });
      slot.appendChild(fill);
      chartHot(slot, td, null,
        function () { return cellTip(row.course + " · " + semLabel, cell, b, true); },
        function () { return list; },
        what + ", " + (b === "Other" ? "another grade" : b));
      // The bar answers the pointer, not the slot around it; the cell keeps
      // its own tint while the pointer is anywhere inside it.
      var over = slot.onmouseenter, out = slot.onmouseleave;
      slot.onmouseenter = function () {
        fill.style.filter = "brightness(0.8)";
        over();
      };
      slot.onmouseleave = function () {
        fill.style.filter = "";
        out();
        td.onmouseenter();
      };
    }
    plot.appendChild(slot);
  });
  // "All semesters" is on a scale of its own, so it carries its own top.
  if (ownAxis && nGraded)
    plot.appendChild(el("div", { text: String(max), style: { position: "absolute", left: "100%",
      marginLeft: "3px", top: "-7px", fontSize: "10.5px", lineHeight: "12px", color: "#6b7280",
      fontVariantNumeric: "tabular-nums" } }));
  box.appendChild(plot);
  box.appendChild(letters);
  td.appendChild(box);
  chartHot(td, td, ownAxis ? "#edf3fb" : "#f1f6fd",
    function () { return cellTip(row.course + " · " + semLabel, cell, null, true); },
    function () { return cell.students; }, what);
  return td;
}

function maxBar(cell) {
  var m = 0;
  Object.keys(cell.bars).forEach(function (b) { m = Math.max(m, cell.bars[b].length); });
  return m;
}

/* Grades: a small histogram in every cell. Along a row they share one scale,
 * given once at the left, so a bigger class is a bigger histogram; a number
 * on every bar of forty histograms would be a page of numbers. Each row has
 * its own scale, because the shape of a course's grades is what is being
 * read, and a seminar beside a service course would otherwise be a smear
 * along the baseline. */
function gradesGrid(tally, colW, bars) {
  var rowH = CH_TOP + CH_NLINE + CH_PLOT + CH_LETTERS + 5;
  var maxOf = {};
  tally.courses.forEach(function (row) {
    var m = 0;
    tally.semesters.forEach(function (sem) {
      if (row.cells[sem.key]) m = Math.max(m, maxBar(row.cells[sem.key]));
    });
    maxOf[row.course] = m ? niceMax(m) : 0;
  });
  return chartGrid("grades", tally, colW,
    function (row) {
      // No scale for a row with nothing on it yet: a course in its first term.
      return courseLabel(row, rowH, maxOf[row.course]
        ? [{ v: maxOf[row.course], y: CH_TOP + CH_NLINE }, { v: 0, y: CH_TOP + CH_NLINE + CH_PLOT - 1 }]
        : []);
    },
    function (row, sem, cell) { return gradeCell(row, sem.label, cell, bars, maxOf[row.course], false); },
    function (row) { return gradeCell(row, "all semesters", row.all, bars, niceMax(maxBar(row.all)), true); });
}

/* ---- how long they have been here ------------------------------------------
 *
 * The table's Year and Semesters columns, counted up: how many of the
 * students shown are in each year here, or have each number of semesters
 * behind them. It reads the admit term, which every roster row carries, so
 * it is drawn at once, above the charts that wait for registrations.
 */
var chartHereYears = true;     // by year, or by semester
var HERE_PLOT = 120;           // the tallest bar

function hereChart(tally) {
  var byYear = chartHereYears, max = 1;
  var slot = byYear ? 76 : 40, barW = byYear ? 40 : 26;
  tally.bars.forEach(function (b) { max = Math.max(max, b.students.length); });
  var box = el("div", { "data-bc-chart": "here", style: { display: "inline-block" } });
  var plot = el("div", { style: { display: "flex", alignItems: "flex-end",
    height: HERE_PLOT + 18 + "px", borderBottom: "1px solid #c7d0dd" } });
  var names = el("div", { style: { display: "flex", fontSize: "11.5px", color: "#6b7280",
    lineHeight: "17px" } });
  tally.bars.forEach(function (b) {
    var n = b.students.length;
    var name = String(b.value);
    var title = byYear ? yearLabel(b.value) : plural(b.value, "semester") + " here";
    var col = el("div", { "data-here": String(b.value), "data-n": String(n), style: {
      flex: "0 0 " + slot + "px", height: "100%", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "flex-end" } });
    if (n) {
      var h = Math.max(2, Math.round(n / max * HERE_PLOT));
      col.setAttribute("tabindex", "0");
      col.setAttribute("aria-label", title + ": " + plural(n, "student"));
      col.appendChild(el("div", { text: String(n), style: { fontSize: "12px", fontWeight: "600",
        color: "#16191f", lineHeight: "16px" } }));
      col.appendChild(el("div", { style: { width: barW + "px", height: h + "px",
        background: yearColor(byYear ? b.value : yearHere(b.value)),
        borderRadius: Math.min(4, h) + "px " + Math.min(4, h) + "px 0 0" } }));
      chartHot(col, col, "#f1f6fd", function () {
        return [el("div", { text: title, style: { fontWeight: "700" } }),
                el("div", { text: plural(n, "student"), style: { color: "#6b7280", marginBottom: "4px" } }),
                el("div", { text: tipNames(b.students), style: { color: "#41556f" } }),
                el("div", { text: "Click to select " + (n === 1 ? "this student" : "these " + n),
                  style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } })];
      }, function () { return b.students; }, title, true);
    }
    plot.appendChild(col);
    names.appendChild(el("div", { text: name, style: { flex: "0 0 " + slot + "px", textAlign: "center" } }));
  });
  box.appendChild(plot);
  box.appendChild(names);
  if (byYear) {
    box.appendChild(el("div", { text: "year here", style: { fontSize: "10.5px", color: "#6b7280" } }));
    return box;
  }
  // By semester, a bracket under each three: the years the other view counts.
  var years = el("div", { style: { display: "flex", fontSize: "10.5px", color: "#6b7280" } });
  for (var i = 0; i < tally.bars.length; i += TERMS_A_YEAR) {
    years.appendChild(el("div", { text: yearLabel(yearHere(tally.bars[i].value)), style: {
      flex: "0 0 " + (slot * TERMS_A_YEAR - 6) + "px", margin: "2px 3px 0", textAlign: "center",
      borderTop: "1px solid #c7d0dd", paddingTop: "1px", whiteSpace: "nowrap" } }));
  }
  box.appendChild(years);
  box.appendChild(el("div", { text: "semesters here", style: { fontSize: "10.5px", color: "#6b7280",
    marginTop: "2px" } }));
  return box;
}

function hereCard() {
  var tally = hereTally(S.students, curTerm(), chartHereYears);
  var card = el("div", { style: { background: "#fff", borderRadius: "8px",
    padding: "12px 14px 14px", marginBottom: "12px" } });
  var head = el("div", { style: { display: "flex", alignItems: "center", gap: "10px" } });
  head.appendChild(el("div", { text: "Time here", style: { fontWeight: "700", fontSize: "13.5px" } }));
  var seg = el("div", { style: { display: "flex", border: "1px solid #c7d0dd", borderRadius: "6px",
    overflow: "hidden" } });
  [["Years", true], ["Semesters", false]].forEach(function (o, i) {
    var on = chartHereYears === o[1];
    var b = el("button", { text: o[0], style: { padding: "2px 9px", border: "0", cursor: "pointer",
      font: "inherit", fontSize: "11.5px", background: on ? "#2a78d6" : "#fff",
      color: on ? "#fff" : "#41556f", fontWeight: on ? "600" : "400",
      borderLeft: i ? "1px solid " + (on ? "#2a78d6" : "#c7d0dd") : "0" } });
    b.setAttribute("data-bc-hereunit", o[0]);
    b.onclick = function () {
      if (on) return;
      chartHereYears = o[1];
      var y = main.scrollTop;
      renderMain();
      main.scrollTop = y;
    };
    seg.appendChild(b);
  });
  head.appendChild(seg);
  card.appendChild(head);
  var left = tally.unknown.length;
  card.appendChild(el("div", { style: { color: "#6b7280", fontSize: "11.5px", lineHeight: "1.45",
      margin: "1px 0 10px", maxWidth: "62rem" },
    text: "How long the students shown have been here by " + curLabel() + ", counted from the admit " +
      "term at three terms to a year, summers included." +
      (left ? " " + left + " with no admit term on record " + (left === 1 ? "is" : "are") + " left out." : "") }));
  if (!tally.bars.length) return card;
  card.appendChild(el("div", { style: { overflowX: "auto" } }, [hereChart(tally)]));
  return card;
}

/* ---- the view --------------------------------------------------------------- */

function chartPicker(taken, picks) {
  var wrap = el("div", { "data-bc-chartpick": "1", style: { position: "relative" } });
  var b = el("button", {
    text: "Courses: " + (chartPicks ? picks.length + " picked" : "the " + picks.length + " most taken") + " ▾",
    style: { padding: "4px 10px", borderRadius: "14px", cursor: "pointer", font: "inherit",
      fontSize: "12px", border: "1px solid " + (chartPicks ? "#2a78d6" : "#c7d0dd"),
      background: chartPicks ? "#e7f0fd" : (chartPickOpen ? "#f4f6fa" : "#fff"),
      color: chartPicks ? "#1d5fae" : "#41556f", fontWeight: chartPicks ? "600" : "400" } });
  b.onclick = function () { chartPickOpen = !chartPickOpen; renderMain(); };
  wrap.appendChild(b);
  if (chartPickOpen) wrap.appendChild(tickMenu({
    key: "chart:courses", search: true, empty: "No registrations on record",
    hint: "The number is how many of the students shown have registered for the course, in any term.",
    options: function () { return taken; },
    sorts: [
      { key: "n", label: "Most students",
        cmp: function (a, b) { return b.n - a.n || byCourseCode(a.value, b.value); } },
      { key: "code", label: "A\u2013Z",
        cmp: function (a, b) { return byCourseCode(a.value, b.value); } }
    ],
    sort: function () { return chartPickSort; },
    setSort: function (k) {
      chartPickSort = k;
      try { localStorage.setItem(CHARTSORT_KEY, k); } catch (e) {}
    },
    picked: function () {
      var on = {};
      chartCourses(taken).forEach(function (k) { on[k] = true; });
      return on;
    },
    // The first tick starts from what is on screen, so unticking one of the
    // six most taken leaves the other five.
    tick: function (values, on) {
      var set = {};
      chartCourses(taken).forEach(function (k) { set[k] = 1; });
      values.forEach(function (v) { if (on) set[v] = 1; else delete set[v]; });
      chartPicks = Object.keys(set);
      saveChartPicks();
    }
  }));
  return wrap;
}

function chartsView() {
  var wrap = el("div", { "data-bc-charts": "1" });
  chartScrollers = [];
  var quiet = { color: "#6b7280", fontSize: "12.5px", padding: "6px 2px", lineHeight: "1.5",
                maxWidth: "46rem" };
  wrap.appendChild(hereCard());
  loadFilterHistories();
  if (filterLoading) {
    wrap.appendChild(el("div", { style: quiet,
      text: "Loading registrations. The charts count every student's record, so they wait for the last one." }));
    return wrap;
  }
  var counted = S.students.filter(function (s) { return s.history; });
  // The group as a whole first (96-cohort), then course by course.
  wrap.appendChild(retentionCard(counted));
  wrap.appendChild(gpaCard(counted));
  wrap.appendChild(majorFlowCard(counted));
  // Longitudinal (97-outcomes): from each student's entry, then the pathways.
  wrap.appendChild(outcomesCard(counted));
  milestoneCards(counted).forEach(function (c) { wrap.appendChild(c); });
  var taken = coursesTaken(counted);
  var picks = chartCourses(taken);
  var tally = courseTally(counted, picks);

  var top = el("div", { style: { display: "flex", gap: "8px", alignItems: "center", flexWrap: "wrap",
    margin: "-2px 0 10px", fontSize: "12px" } });
  top.appendChild(chartPicker(taken, picks));
  if (chartPicks) {
    var auto = el("button", { text: "Back to the most taken", style: { border: "0",
      background: "transparent", color: "#2a78d6", cursor: "pointer", font: "inherit",
      fontSize: "12px", padding: "4px 2px" } });
    auto.onclick = function () { chartPicks = null; saveChartPicks(); chartPickOpen = false; renderMain(); };
    top.appendChild(auto);
  }
  top.appendChild(summaryButton(counted, picks));
  var failed = S.students.length - counted.length;
  top.appendChild(el("div", { style: { color: "#6b7280" },
    text: "From the registration histories of " + plural(counted.length, "student") +
      (failed ? ". " + failed + " couldn't be loaded and " + (failed === 1 ? "is" : "are") + " left out." : ".") }));
  wrap.appendChild(top);

  if (!tally.courses.length) {
    wrap.appendChild(el("div", { style: quiet, text: !taken.length
      ? "Nobody shown has a registration on record."
      : !picks.length ? "No courses are picked. Tick some under Courses."
      : "Nobody shown has registered for " + picks.join(", ") + ". Pick other courses under Courses." }));
    return wrap;
  }

  wrap.appendChild(gatewayCard(counted, tally.courses.map(function (c) { return c.course; })));
  var bars = gradeBarsShown(tally);
  var colW = bars.length * CH_SLOT + CH_WGAP + 2 * CH_PAD;
  wrap.appendChild(chartCard("Enrolment by semester",
    "How many of the students shown registered for each course, withdrawals included. " +
    "It counts these students only, not the seats the course filled.",
    enrolmentGrid(tally, colW)));
  wrap.appendChild(chartCard("Grades by semester",
    "Final grades, with plus and minus folded into the letter. W is every withdrawal, WF included" +
    (bars.indexOf("Other") > -1 ? ", and ? is a grade off the A to F scale, such as a pass or an incomplete" : "") +
    ". Bars along a row share the scale at its left. Point at a cell for the names; click to select them.",
    gradesGrid(tally, colW, bars)));
  return wrap;
}

// A click anywhere else, or Escape, puts the course list away.
document.addEventListener("mousedown", function (ev) {
  if (!chartPickOpen || !document.getElementById("bc-app")) return;
  if (ev.target.closest && ev.target.closest("[data-bc-chartpick]")) return;
  chartPickOpen = false;
  renderMain();
}, true);
document.addEventListener("keydown", function (ev) {
  if (ev.key !== "Escape" || !chartPickOpen || !document.getElementById("bc-app")) return;
  chartPickOpen = false;
  renderMain();
});
