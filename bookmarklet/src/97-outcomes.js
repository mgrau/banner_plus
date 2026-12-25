/* ---- Outcomes, gateway courses and milestones, drawn -----------------------
 *
 * Three cards in the Charts view, counted in 48-outcomes, and the summary
 * export that puts them in a CSV a department can share. Each is a table
 * rather than a picture where the numbers are the point; every count can be
 * clicked to select the students behind it, as anywhere else in Charts.
 */
var OUT_MAJOR_KEY = "banner_plus_outcome_major";
var OUT_COLOR = {};
OUT_COLOR[OUT_GRAD] = "#0e3d7e";
OUT_COLOR[OUT_IN] = "#4f97ea";
OUT_COLOR[OUT_GRAD_OTHER] = "#5f6c7d";
OUT_COLOR[OUT_OTHER] = "#b5bfcc";
OUT_COLOR[OUT_BACK] = "#e8b84a";
OUT_COLOR[OUT_GONE] = "#ec7676";

var outcomeSplit = "";         // a filter field's key, or "" for the entering year
var outcomeAll = false;        // everyone, not only those who entered in the major
var pairFrom = null, pairTo = null;

// The major the outcomes are about: what was typed, or a guess from the group.
function outcomeMajor(students) {
  var typed = "";
  try { typed = localStorage.getItem(OUT_MAJOR_KEY) || ""; } catch (e) {}
  return typed || defaultOutcomeMajor(students);
}

function outcomeSplitFields() {
  return filterFields().filter(function (f) { return f.key !== "course" && f.key !== "never"; });
}

// The tally the card draws, and the export writes.
function outcomeTallyNow(students) {
  var major = outcomeMajor(students), pats = majorPatterns(major);
  var f = outcomeSplit ? filterField(outcomeSplit) : null;
  var rowOf = f ? function (s) { return f.values(s, curTerm()); } : null;
  var t = outcomeTally(students, curTerm(), pats, rowOf, !outcomeAll);
  t.major = major;
  return t;
}

function smallBtn(text) {
  return el("button", { text: text, style: { border: "1px solid #c7d0dd", background: "#fff",
    borderRadius: "14px", padding: "3px 10px", font: "inherit", fontSize: "12px", cursor: "pointer",
    color: "#41556f" } });
}

/* A count that selects its students: "12 (40%)". */
function countCell(list, of, what, attrs) {
  var td = el("td", attrs || {});
  td.style.cssText = "padding:4px 10px;text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap";
  if (of === 0 || list == null) { td.textContent = "–"; td.style.color = "#9aa1ab"; return td; }
  td.appendChild(el("b", { text: String(list.length) }));
  if (of) td.appendChild(el("span", { text: " (" + percent(list.length, of) + ")", style: { color: "#6b7280" } }));
  if (list.length) {
    td.setAttribute("tabindex", "0");
    chartHot(td, td, "#f6f9fe", function () {
      return [el("div", { text: what, style: { fontWeight: "700" } }),
        el("div", { text: tipNames(list), style: { color: "#41556f" } }),
        el("div", { text: "Click to select " + (list.length === 1 ? "this student" : "these " + list.length),
          style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } })];
    }, function () { return list; }, what);
  }
  return td;
}

function headCells(tr, names) {
  names.forEach(function (h, i) {
    tr.appendChild(el("th", { text: h, style: { textAlign: i ? "right" : "left", padding: "4px 10px",
      fontWeight: "600", color: "#41556f", borderBottom: "1px solid #c7d0dd", whiteSpace: "nowrap" } }));
  });
}

function plainTable(kind) {
  return el("table", { "data-bc-chart": kind, style: { borderCollapse: "collapse", fontSize: "12px" } });
}

/* ---- outcomes --------------------------------------------------------------- */

/* One cell: a bar split by status, as wide as everyone counted, and under it
 * how many are in the major or graduated in it. */
function outcomeCell(r, cell) {
  var td = el("td", { style: { padding: "5px 10px", verticalAlign: "top" } });
  var n = cell.reached.length;
  if (!n) { td.appendChild(el("span", { text: "not yet", style: { color: "#9aa1ab", fontSize: "11px" } })); return td; }
  var bar = el("div", { style: { display: "flex", width: "150px", height: "14px", borderRadius: "3px",
    overflow: "hidden", background: "#eef1f5" } });
  OUT_ORDER.forEach(function (st) {
    var who = cell.by[st];
    if (!who || !who.length) return;
    var what = r.label + ", after " + plural(cell.years, "year") + ": " + st.toLowerCase();
    var seg = el("div", { "data-status": st, "data-n": String(who.length), tabindex: "0",
      style: { width: who.length / n * 100 + "%", background: OUT_COLOR[st], minWidth: "2px" } });
    chartHot(seg, bar, null, function () {
      var out = [el("div", { text: r.label + ", " + plural(cell.years, "year") + " after entering",
        style: { fontWeight: "700" } }),
        el("div", { text: plural(n, "student") + " that far along", style: { color: "#6b7280", marginBottom: "4px" } })];
      OUT_ORDER.forEach(function (k) {
        if (cell.by[k]) out.push(tipLine(k, cell.by[k].length, tipNames(cell.by[k]), k === st, 150, OUT_COLOR[k]));
      });
      out.push(el("div", { text: "Click to select the " + plural(who.length, "student") + " " + st.toLowerCase(),
        style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } }));
      return out;
    }, function () { return who; }, what);
    bar.appendChild(seg);
  });
  td.appendChild(bar);
  var kept = (cell.by[OUT_IN] || []).length + (cell.by[OUT_GRAD] || []).length;
  td.appendChild(el("div", { "data-kept": String(kept), "data-of": String(n),
    text: kept + " of " + n + " in or graduated in it (" + percent(kept, n) + ")",
    style: { fontSize: "11px", color: "#6b7280", marginTop: "2px", whiteSpace: "nowrap" } }));
  return td;
}

function outcomeLegend() {
  var row = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "4px 14px", fontSize: "11.5px",
    color: "#41556f", margin: "8px 0 2px" } });
  OUT_ORDER.forEach(function (st) {
    row.appendChild(el("span", { style: { display: "inline-flex", alignItems: "center", gap: "5px" } },
      [chartChip(OUT_COLOR[st]), document.createTextNode(st)]));
  });
  return row;
}

// Degrees come from the student host, a student at a time: this asks for them.
function degreesButton(students) {
  var need = students.filter(function (s) { return s.uin && !degreesAsked(s); });
  if (!need.length) return null;
  var b;
  if (hostFetch) {
    b = smallBtn("Fetching degrees… " + hostFetch.done + "/" + hostFetch.total);
    b.disabled = true;
  } else if (!bridgeReady()) {
    b = smallBtn("Connect Student Self-Service for degrees");
    b.title = "Opens a student's profile in a new tab. Click Banner Plus there, then Fetch degrees";
    b.onclick = function () {
      openBridgeTab(profileURL(need[0].uin, curTerm()));
      idle("Click Banner Plus in the Student Self-Service tab");
    };
  } else {
    b = smallBtn("Fetch degrees (" + need.length + ")");
    b.title = "Asks Student Self-Service for each student's degrees, one student at a time";
    b.onclick = function () { hostHalt = null; hostFetchRun(need, { degree: true }); renderMain(); };
  }
  b.setAttribute("data-bc-degreefetch", "");
  return b;
}

function outcomesCard(students) {
  loadMajorHistories(students);
  var card = cohortCard("Outcomes", "", null);
  card.setAttribute("data-bc-outcomes", "");
  var sub = card.children[1];
  if (majorsLoading) {
    sub.textContent = "Waiting for each student's major term by term: " + majorsLoading.d + " of " +
      majorsLoading.t + ".";
    return card;
  }
  var t = outcomeTallyNow(students);
  var asked = students.filter(degreesAsked).length;
  sub.textContent = "Each student counted from the first fall or spring they registered in, and " +
    "followed a year, two, four and six on: in the major, in another, graduated, or gone. Graduated " +
    "is a degree on their Student Self-Service profile, in the major on file for its term. " +
    (asked < students.length ? "Degrees are in for " + asked + " of " + plural(students.length, "student") +
      ", so until they are, a graduate looks like someone who left. " : "") +
    "Away, came back later is a student not registered that semester who registered again after it." +
    (t.unknown.length ? " " + t.unknown.length + " with no fall or spring registration " +
      (t.unknown.length === 1 ? "is" : "are") + " left out." : "");

  var bar = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "8px", alignItems: "center",
    fontSize: "12px", color: "#41556f", marginBottom: "8px" } });
  bar.appendChild(el("span", { text: "Major" }));
  var box = el("input", { type: "text", value: t.major, "data-bc-outmajor": "",
    title: "Majors that count, as a pathway's major line takes them: Physics | Astrophysics, or *phys*",
    style: { font: "inherit", fontSize: "12px", padding: "3px 8px", border: "1px solid #c7d0dd",
      borderRadius: "6px", width: "220px" } });
  box.onchange = function () {
    try { localStorage.setItem(OUT_MAJOR_KEY, box.value.trim()); } catch (e) {}
    renderMain();
  };
  bar.appendChild(box);
  bar.appendChild(el("span", { text: "Rows", style: { marginLeft: "6px" } }));
  var pick = el("select", { "data-bc-outsplit": "", style: { font: "inherit", fontSize: "12px" } });
  pick.appendChild(el("option", { value: "", text: "Year entered" }));
  outcomeSplitFields().forEach(function (f) {
    if (f.key === "entered") return;
    pick.appendChild(el("option", { value: f.key, text: f.label }));
  });
  pick.value = outcomeSplit;
  pick.onchange = function () { outcomeSplit = pick.value; renderMain(); };
  bar.appendChild(pick);
  var only = el("label", { style: { display: "inline-flex", gap: "5px", alignItems: "center", marginLeft: "6px" } });
  var tick = el("input", { type: "checkbox", "data-bc-outall": "" });
  tick.checked = outcomeAll;
  tick.onchange = function () { outcomeAll = tick.checked; renderMain(); };
  only.appendChild(tick);
  only.appendChild(document.createTextNode("Include students who entered in another major"));
  bar.appendChild(only);
  var fetch = degreesButton(students);
  if (fetch) bar.appendChild(fetch);
  card.appendChild(bar);

  if (!t.all.students.length) {
    card.appendChild(el("div", { style: { color: "#6b7280", fontSize: "12px" }, text: !majorPatterns(t.major).length
      ? "Type the major to follow." : "Nobody shown entered in " + t.major + "." }));
    return card;
  }
  var tbl = plainTable("outcomes"), hr = el("tr");
  headCells(hr, [outcomeSplit ? filterField(outcomeSplit).label : "Entered", "Students"].concat(
    OUT_YEARS.map(function (y) { return "After " + plural(y, "year"); })));
  hr.lastChild.style.textAlign = "left";
  for (var i = 2; i < hr.children.length; i++) hr.children[i].style.textAlign = "left";
  tbl.appendChild(hr);
  t.rows.concat(t.rows.length > 1 ? [t.all] : []).forEach(function (r) {
    var tr = el("tr", { "data-row": r.label, style: { borderTop: r === t.all ? "1px solid #c7d0dd" : "0" } });
    tr.appendChild(el("td", { text: r.label, style: { padding: "5px 10px", fontWeight: r === t.all ? "700" : "400",
      verticalAlign: "top", whiteSpace: "nowrap" } }));
    tr.appendChild(countCell(r.students, null, r.label + ": everyone counted"));
    r.years.forEach(function (cell) { tr.appendChild(outcomeCell(r, cell)); });
    tbl.appendChild(tr);
  });
  card.appendChild(el("div", { style: { overflowX: "auto" } }, [tbl]));
  card.appendChild(outcomeLegend());
  return card;
}

/* ---- gateway courses -------------------------------------------------------- */

function gatewayCard(students, picks) {
  var card = cohortCard("Gateway courses",
    "For each course picked under Courses below: who finished an attempt, how the first attempt went, " +
    "who took it more than once, and what happened after a first attempt that ended in a D, F or W. " +
    "Passing is A to C, or a P, S or CR; DFW is a D, an F or any withdrawal. A change of section is one " +
    "attempt. Registered for nothing after means no fall or spring registration after that semester and " +
    "no degree on file, so fetch degrees above before reading it.", null);
  card.setAttribute("data-bc-gateway", "");
  var tallies = picks.map(function (c) { return gatewayTally(students, c); })
    .filter(function (g) { return g.took.length || g.now.length; });
  if (!tallies.length) return card;
  var tbl = plainTable("gateway"), hr = el("tr");
  headCells(hr, ["Course", "Finished", "DFW first time", "Took it again", "Passed in the end",
    "After a DFW: again", "passed later", "nothing after", "Taking it now"]);
  tbl.appendChild(hr);
  tallies.forEach(function (g) {
    var n = g.took.length, d = g.first.dfw.length;
    var tr = el("tr", { "data-course": g.course });
    tr.appendChild(el("td", { text: g.course, style: { padding: "4px 10px", fontWeight: "600", whiteSpace: "nowrap" } }));
    tr.appendChild(countCell(g.took, null, g.course + ": finished an attempt"));
    tr.appendChild(countCell(g.first.dfw, n, g.course + ": DFW on the first attempt", { "data-dfw": String(d) }));
    tr.appendChild(countCell(g.repeated, n, g.course + ": took it more than once", { "data-repeat": String(g.repeated.length) }));
    tr.appendChild(countCell(g.passed, n, g.course + ": passed in the end"));
    tr.appendChild(countCell(d ? g.afterDfw.retook : null, d, g.course + ": took it again after a DFW"));
    tr.appendChild(countCell(d ? g.afterDfw.passedLater : null, d, g.course + ": passed after a DFW"));
    tr.appendChild(countCell(d ? g.afterDfw.left : null, d, g.course + ": registered for nothing after a DFW",
      { "data-left": String(g.afterDfw.left.length) }));
    tr.appendChild(countCell(g.now, null, g.course + ": taking it now"));
    tbl.appendChild(tr);
  });
  card.appendChild(el("div", { style: { overflowX: "auto" } }, [tbl]));
  if (picks.length > 1) card.appendChild(pairBlock(students, picks));
  return card;
}

/* The two courses the sequence table compares: the ones chosen, or else the
 * first two picked in one subject, PHYS 231 then PHYS 232, since a sequence
 * is usually a subject's; failing that, the first two in code order. */
function pairCourses(picks) {
  var sorted = picks.slice().sort(byCourseCode), from = null, to = null;
  function subj(c) { return (courseParts(c) || {}).subj; }
  for (var i = 0; i + 1 < sorted.length && !from; i++)
    if (subj(sorted[i]) && subj(sorted[i]) === subj(sorted[i + 1])) { from = sorted[i]; to = sorted[i + 1]; }
  if (!from) { from = sorted[0]; to = sorted[1]; }
  if (picks.indexOf(pairFrom) > -1) from = pairFrom;
  if (picks.indexOf(pairTo) > -1 && pairTo !== from) to = pairTo;
  else if (to === from) to = sorted.filter(function (c) { return c !== from; })[0];
  return { from: from, to: to };
}

function pairBlock(students, picks) {
  var pc = pairCourses(picks), p = pairTally(students, pc.from, pc.to);
  var wrap = el("div", { "data-bc-pair": "", style: { marginTop: "14px" } });
  var head = el("div", { style: { display: "flex", gap: "6px", alignItems: "center", flexWrap: "wrap",
    fontSize: "12px", color: "#41556f", marginBottom: "6px" } });
  function chooser(val, set) {
    var s = el("select", { style: { font: "inherit", fontSize: "12px" } });
    picks.slice().sort(byCourseCode).forEach(function (c) {
      var o = el("option", { value: c, text: c });
      if (c === val) o.setAttribute("selected", "");
      s.appendChild(o);
    });
    s.value = val;
    s.onchange = function () { set(s.value); renderMain(); };
    return s;
  }
  head.appendChild(el("b", { text: "From one to the next:" }));
  head.appendChild(chooser(pc.from, function (v) { pairFrom = v; }));
  head.appendChild(document.createTextNode("then"));
  head.appendChild(chooser(pc.to, function (v) { pairTo = v; }));
  if (p.medianGap != null) head.appendChild(el("span", { "data-gap": String(p.medianGap), style: { color: "#6b7280" },
    text: "· typically " + plural(p.medianGap, "semester") + " between, falls and springs counted" }));
  wrap.appendChild(head);
  wrap.appendChild(el("div", { style: { color: "#6b7280", fontSize: "11.5px", marginBottom: "6px", maxWidth: "62rem" },
    text: "Rows are each student's last grade in " + pc.from + ", the one that let them go on; columns, " +
      "how their first finished attempt at " + pc.to + " went, or whether they took it at all." }));
  if (!p.rows.length) return wrap;
  var tbl = plainTable("pair"), hr = el("tr");
  headCells(hr, ["Grade in " + pc.from, "Students", "Passed " + pc.to, "DFW", "Taking it now", "Never took it"]);
  tbl.appendChild(hr);
  p.rows.forEach(function (r) {
    var tr = el("tr", { "data-grade": r.grade });
    tr.appendChild(el("td", { style: { padding: "4px 10px", whiteSpace: "nowrap" } },
      [chartChip(GRADE_COLOR[r.grade] || CH_GREY), document.createTextNode(" " + r.grade)]));
    tr.appendChild(el("td", { text: String(r.n), style: { padding: "4px 10px", textAlign: "right" } }));
    PAIR_COLS.forEach(function (c) {
      tr.appendChild(countCell(r[c], r.n, r.grade + " in " + pc.from + ", " + pc.to + ": " +
        { pass: "passed", dfw: "DFW", now: "taking it now", never: "never took it" }[c]));
    });
    tbl.appendChild(tr);
  });
  wrap.appendChild(el("div", { style: { overflowX: "auto" } }, [tbl]));
  return wrap;
}

/* ---- milestones ------------------------------------------------------------- */

function milestoneCards(students) {
  var list = pathways();
  if (!list.length) {
    var none = cohortCard("Milestones", "How soon students pass each line of a pathway, counted from when " +
      "they entered. There is no pathway yet: type one under Settings → Pathways.", null);
    none.setAttribute("data-bc-milestones", "");
    return [none];
  }
  return list.map(function (pw) {
    var m = milestoneTally(students, pw, curTerm());
    var card = cohortCard("Milestones: " + pw.name,
      "For each line of the pathway, how many had passed it (" + pw.grade + " or better) by the end of their " +
      "first year, second, third and fourth, counted from the first fall or spring they registered in. A " +
      "year ends with its spring, and counts only once that spring's grades are in. A summer course counts " +
      "towards the year after it. Click a count for the students who had not." +
      (m.skipped.length ? " " + m.skipped.length + " the pathway doesn't apply to " +
        (m.skipped.length === 1 ? "is" : "are") + " left out." : ""), null);
    card.setAttribute("data-bc-milestones", pw.name);
    if (!m.counted.length) return card;
    var tbl = plainTable("milestones"), hr = el("tr");
    headCells(hr, ["Line"].concat(MILESTONE_YEARS.map(function (y) { return "By end of year " + y; })));
    tbl.appendChild(hr);
    m.steps.forEach(function (st) {
      var tr = el("tr", { "data-step": st.name });
      tr.appendChild(el("td", { text: st.name, style: { padding: "4px 10px", whiteSpace: "nowrap" } }));
      st.years.forEach(function (cell) {
        var of = cell.eligible.length;
        var not = cell.eligible.filter(function (s) { return cell.passed.indexOf(s) < 0; });
        var td = countCell(cell.passed, of, st.name + ", by the end of year " + cell.years,
          { "data-passed": String(cell.passed.length), "data-of": String(of) });
        // A click is for following up: the ones who had not.
        if (of && not.length) td.onclick = function (ev) {
          ev.stopPropagation();
          chartSelect(not, st.name + ", not passed by the end of year " + cell.years, ev.shiftKey);
        };
        tr.appendChild(td);
      });
      tbl.appendChild(tr);
    });
    card.appendChild(el("div", { style: { overflowX: "auto" } }, [tbl]));
    return card;
  });
}

/* ---- summary export ------------------------------------------------------- */

function exportSummary(students, picks) {
  var pc = picks.length > 1 ? pairCourses(picks) : null;
  var text = summaryCSV({
    outcomes: outcomeTallyNow(students),
    gateways: picks.map(function (c) { return gatewayTally(students, c); })
      .filter(function (g) { return g.took.length; }),
    pair: pc ? pairTally(students, pc.from, pc.to) : null,
    milestones: pathways().map(function (pw) { return milestoneTally(students, pw, curTerm()); })
  });
  saveFile(classListFileName(S.source.label + " summary", curLabel(), "group"), text, "text/csv;charset=utf-8");
  idle("Saved the summary: counts only, with groups under " + SUMMARY_MIN + " written as <" + SUMMARY_MIN);
}

function summaryButton(students, picks) {
  var b = smallBtn("Export summary");
  b.setAttribute("data-bc-summary", "");
  b.title = "The outcomes, gateway and milestone tables as a CSV: counts and shares, no names. " +
    "Any count under " + SUMMARY_MIN + " is written <" + SUMMARY_MIN + ".";
  b.onclick = function () { exportSummary(students, picks); };
  return b;
}
