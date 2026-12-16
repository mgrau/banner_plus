/* ---- A course's grades, beside its roster -----------------------------------
 *
 * A class, or a group named after a course, is a question about how that
 * course went. So when there are grades, the right pane shows how they fell
 * whenever it isn't showing a student or Scheduling: it is there when the
 * roster opens, and back when a student's pane is closed, without a click.
 * Its × hides it for this view, and the Grades button in the header brings it
 * back. Clicking a grade selects the students who got it.
 *
 * It counts the students shown, so a filter narrows it, as it narrows the
 * charts. Which grade counts for each student is viewGrade's, the same rule
 * the table's Grade column uses, so the two can't disagree.
 */

// What the right pane holds: "grades", "other" (a student, Scheduling), or
// null when it is closed. setRightOpen(false) and showRight keep it true.
var rightShows = null;

/* The course the view is about, and each student's grade in it, or null.
 * A class: the grade on its class list. A group named after a course ("PHYS
 * 231", "PHYS 231 Fall 2025"): read off each student's registration history,
 * from the term the name gives or else the latest attempt. */
function viewGrade() {
  if (!S.source) return null;
  if (S.source.kind === "section")
    return { of: classGrade, what: S.source.label, group: false, inTerm: null };
  var course = S.source.kind === "group" ? courseInName(S.source.name) : null;
  if (!course) return null;
  var inTerm = parseTerm(S.source.name), term = curTerm();
  return { of: function (s) { return courseGrade(s, course, term, inTerm); },
           what: course, group: true, inTerm: inTerm };
}

// The panel's makings for the students shown, or null when nobody has a grade.
function gradePanelInfo() {
  var vg = viewGrade();
  if (!vg || !S.students.length) return null;
  var d = gradeDistribution(S.students, vg.of);
  return d.graded ? { vg: vg, d: d } : null;
}

/* What the right pane shows when nothing else has asked for it. Called on
 * every renderMain, so the panel follows a filter, a term change and
 * records arriving, and steps aside for a student or Scheduling. */
function restRight() {
  if (rightShows === "other") return;
  var info = S.source && !S.source.gradesHidden ? gradePanelInfo() : null;
  if (!info) {
    if (rightShows === "grades") setRightOpen(false);
    return;
  }
  showRight(gradePanel(info));
  rightShows = "grades";
}

function gradeShare(n, of) { return of ? Math.round(n / of * 100) + "%" : ""; }

function gradePanel(info) {
  var d = info.d, vg = info.vg, n = S.students.length;
  var filtered = S.students.length < S.everyone.length;
  var nodes = [paneHeader("Grades in " + vg.what, function () {
    S.source.gradesHidden = true;
    setRightOpen(false);
    renderMain();
  })];

  var when = vg.group ? (vg.inTerm ? vg.inTerm.season + " " + vg.inTerm.year :
    "from the latest time each student took it") : curLabel();
  nodes.push(el("div", { "data-bc-gradesub": "1", text: (d.final ? "Final grades" :
      "Midterm grades, until there are finals") + ", " + when + ". " + d.graded + " of " +
      plural(n, "student") + (filtered ? " shown" : "") + " with one.",
    style: { color: "#6b7280", fontSize: "12px", lineHeight: "1.45", marginBottom: "10px" } }));

  var facts = [];
  if (d.mean != null) facts.push("Average " + d.mean.toFixed(2) + " on " + plural(d.meanOf, "letter grade"));
  facts.push("DFW " + gradeShare(d.dfw, d.graded) + " (" + d.dfw + " of " + d.graded + ")");
  nodes.push(el("div", { "data-bc-gradefacts": "1", text: facts.join(" · "),
    title: "DFW: the share with a D, an F or a withdrawal",
    style: { fontSize: "12.5px", fontWeight: "600", color: "#16191f", marginBottom: "12px" } }));

  var max = 0;
  d.rows.forEach(function (r) { max = Math.max(max, r.students.length); });
  var list = el("div", { style: { display: "flex", flexDirection: "column", gap: "3px" } });
  d.rows.forEach(function (r) { list.appendChild(gradeRow(r, max, d.graded, vg.what)); });
  nodes.push(list);

  if (d.ungraded.length) {
    var none = el("div", { "data-bc-gradenone": "1", text: d.ungraded.length + " with no " +
        (d.final ? "final " : "") + "grade" + (d.final ? " yet" : ""),
      style: { color: "#6b7280", fontSize: "12px", marginTop: "10px" } });
    chartHot(none, none, "#f1f6fd",
      function () { return [el("div", { text: tipNames(d.ungraded) })]; },
      function () { return d.ungraded; }, "no grade in " + vg.what, true);
    nodes.push(none);
  }
  return nodes;
}

/* A grade's row: the grade, a bar on a scale shared by the rows, how many
 * and what share of those graded. The colour is the charts' for its letter,
 * so A- and A read as one family. */
function gradeRow(r, max, graded, what) {
  var k = r.students.length;
  var row = el("div", { "data-bc-graderow": r.grade, "data-n": String(k), tabindex: "0",
    "aria-label": r.grade + ": " + plural(k, "student") + ", " + gradeShare(k, graded),
    style: { display: "flex", alignItems: "center", gap: "8px", padding: "2px 4px",
      borderRadius: "4px", fontSize: "12px" } });
  row.appendChild(el("span", { text: r.grade, style: { flex: "0 0 30px", fontWeight: "600" } }));
  var track = el("div", { style: { flex: "1 1 auto", height: "14px", position: "relative" } });
  if (k) track.appendChild(el("div", { style: { position: "absolute", left: "0", top: "0", bottom: "0",
    width: Math.max(2, Math.round(k / max * 100)) + "%", background: GRADE_COLOR[r.bar] || CH_GREY,
    borderRadius: "0 3px 3px 0" } }));
  row.appendChild(track);
  row.appendChild(el("span", { text: String(k), style: { flex: "0 0 28px", textAlign: "right",
    fontVariantNumeric: "tabular-nums", fontWeight: "600", color: k ? "#16191f" : "#9aa1ab" } }));
  row.appendChild(el("span", { text: k ? gradeShare(k, graded) : "", style: { flex: "0 0 36px",
    textAlign: "right", fontVariantNumeric: "tabular-nums", color: "#6b7280" } }));
  if (k)
    chartHot(row, row, "#f1f6fd",
      function () { return [el("div", { text: tipNames(r.students) })]; },
      function () { return r.students; }, r.grade + " in " + what, true);
  return row;
}

/* The header's Grades button, for a view the panel can be shown for: lit
 * while it is shown, and a click shows or hides it, closing a student's
 * pane to make room. */
function gradesButton() {
  if (!gradePanelInfo()) return null;
  var on = rightShows === "grades";
  var b = withIcon(btn("Grades"), ICONS.chart);
  b.setAttribute("data-bc-gradesbtn", "1");
  if (on) {
    b.style.borderColor = "#2a78d6";
    b.style.color = "#1d5fae";
    b.style.background = "#e7f0fd";
  }
  b.title = on ? "Hide the grade distribution" : "Show how the grades in " + viewGrade().what + " fell";
  b.onclick = function () {
    S.source.gradesHidden = on;
    if (on) setRightOpen(false);
    else { S.focus = null; rightShows = null; }
    renderMain();
  };
  return b;
}
