/* ---- How the group carries on ---------------------------------------------
 *
 * Charts about the students shown as a group rather than about courses:
 * whether they keep registering. They sit in the Charts view between Time
 * here and the course grids, and like the grids they read the registration
 * histories, so they wait for those. The counting is in 40-domain.
 */

var RET_PLOT = 120;            // every retention bar: the group that started

function cohortCard(title, sub, body) {
  var card = el("div", { style: { background: "#fff", borderRadius: "8px",
    padding: "12px 14px 14px", marginBottom: "12px" } });
  card.appendChild(el("div", { text: title, style: { fontWeight: "700", fontSize: "13.5px" } }));
  card.appendChild(el("div", { text: sub, style: { color: "#6b7280", fontSize: "11.5px",
    lineHeight: "1.45", margin: "1px 0 10px", maxWidth: "62rem" } }));
  if (body) card.appendChild(el("div", { style: { overflowX: "auto" } }, [body]));
  return card;
}

function percent(n, of) { return of ? Math.round(n / of * 100) + "%" : ""; }

/* A bar for each semester counted, every one as tall as the group counted,
 * so each is read as a share of it: blue for those who registered, a pale
 * cap for those who did not, and a hatched top for those who have not had
 * that many semesters yet. The hatched part is not counted as gone; it is
 * there so a bar does not look like an exodus when it is only a group that
 * began at different times. Each bar is labelled with the share of the
 * whole who registered.
 *
 * `after` names the course counted from (retentionAnchor), or is null where
 * each student is counted from their own start.
 *
 * A click selects the ones who did not register, because those are the
 * students somebody might follow up with; where everyone due did, it
 * selects them. */
var RET_NOT_YET = "repeating-linear-gradient(135deg, #e6eaf0 0 3px, #fff 3px 6px)";

function retentionChart(t, after) {
  var slot = 56, barW = 34, N = t.start;
  var who = after ? "who took " + after : "who started";
  var box = el("div", { "data-bc-chart": "retention", style: { display: "inline-block" } });
  var plot = el("div", { style: { display: "flex", alignItems: "flex-end",
    height: RET_PLOT + 34 + "px", borderBottom: "1px solid #c7d0dd" } });
  var names = el("div", { style: { display: "flex", fontSize: "11.5px", color: "#6b7280",
    lineHeight: "17px" } });
  t.steps.forEach(function (st) {
    var n = st.eligible.length, kept = st.enrolled.length, gone = st.away.length,
      later = st.notYet.length;
    var title = "Semester " + st.step + (after ? " after " + after : "") + (st.term ? ", " + st.term : "");
    var col = el("div", { "data-step": String(st.step), "data-eligible": String(n),
      "data-enrolled": String(kept), "data-start": String(N), tabindex: "0",
      "aria-label": title + ": " + kept + " of the " + N + " " + who + " registered" +
        (later ? "; " + later + " not there yet" : ""), style: {
        flex: "0 0 " + slot + "px", height: "100%", display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "flex-end" } });
    var hAway = gone ? Math.max(2, Math.round(gone / N * RET_PLOT)) : 0;
    var hLater = later ? Math.max(2, Math.round(later / N * RET_PLOT)) : 0;
    col.appendChild(el("div", { text: percent(kept, N), style: { fontSize: "12px",
      fontWeight: "600", color: "#16191f", lineHeight: "16px" } }));
    col.appendChild(el("div", { text: kept + " of " + N, style: { fontSize: "10.5px", color: "#6b7280",
      lineHeight: "14px", marginBottom: "2px" } }));
    var bar = el("div", { style: { width: barW + "px", height: RET_PLOT + "px", display: "flex",
      flexDirection: "column", borderRadius: "4px 4px 0 0", overflow: "hidden" } });
    if (hLater) bar.appendChild(el("div", { "data-not-yet": String(later), style: {
      flex: "0 0 " + hLater + "px", background: RET_NOT_YET, boxSizing: "border-box",
      border: "1px solid #d5dbe3", borderBottom: "0", borderRadius: "4px 4px 0 0" } }));
    if (hAway) bar.appendChild(el("div", { "data-away": String(gone), style: {
      flex: "0 0 " + hAway + "px", background: "#cdd4de", boxSizing: "border-box",
      borderTop: hLater ? "2px solid #fff" : "0" } }));
    if (kept) bar.appendChild(el("div", { style: { flex: "1 1 auto", background: CH_BLUE,
      borderTop: hAway || hLater ? "2px solid #fff" : "0" } }));
    col.appendChild(bar);
    var pick = gone ? st.away : st.enrolled;
    chartHot(col, col, "#f1f6fd", function () {
      var out = [el("div", { text: title, style: { fontWeight: "700" } }),
        el("div", { text: kept + " of the " + plural(N, "student") + " " + who + " registered (" +
          percent(kept, N) + ")", style: { color: "#6b7280" } })];
      if (later) out.push(el("div", { text: later + (after ? " took it" : " started") +
        " too recently to have had a semester " + st.step + (after ? " after it" : "") +
        "; of the " + n + " who have, " + percent(kept, n) + " registered", style: { color: "#6b7280" } }));
      out[out.length - 1].style.marginBottom = "4px";
      if (gone) out.push(el("div", { style: { color: "#41556f" } }, [
        el("b", { text: "Not registered: " }), document.createTextNode(tipNames(st.away))]));
      out.push(el("div", { style: { color: "#41556f" } }, [
        el("b", { text: "Registered: " }), document.createTextNode(tipNames(st.enrolled))]));
      out.push(el("div", { text: "Click to select " + (gone ? "the " + gone + " not registered"
          : kept === 1 ? "this student" : "these " + kept),
        style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } }));
      return out;
    }, function () { return pick; },
      title + (gone ? ", not registered" : ", registered"), true);
    plot.appendChild(col);
    names.appendChild(el("div", { style: { flex: "0 0 " + slot + "px", textAlign: "center" } }, [
      el("div", { text: String(st.step) }),
      st.term ? el("div", { text: st.term, style: { fontSize: "10px", color: "#9aa1ab", lineHeight: "13px" } }) : null]));
  });
  box.appendChild(plot);
  box.appendChild(names);
  box.appendChild(el("div", { text: after ? "falls and springs after " + after : "semester from their start, falls and springs",
    style: { fontSize: "10.5px", color: "#6b7280" } }));
  // The three parts named, since two of them are greys.
  var key = el("div", { style: { display: "flex", gap: "14px", fontSize: "11px", color: "#41556f",
    marginTop: "8px" } });
  var parts = [[CH_BLUE, "Registered"], ["#cdd4de", "Not registered"]];
  // Only a group counted from different terms has anyone not there yet.
  if (t.steps.some(function (st) { return st.notYet.length; })) parts.push([RET_NOT_YET, "Not there yet"]);
  parts.forEach(function (k) {
    key.appendChild(el("span", { style: { display: "inline-flex", alignItems: "center", gap: "5px" } }, [
      el("span", { style: { width: "10px", height: "10px", borderRadius: "2px", background: k[0],
        boxShadow: "inset 0 0 0 1px rgba(0,0,0,.08)" } }),
      document.createTextNode(k[1])]));
  });
  box.appendChild(key);
  return box;
}

/* What retention counts from. A class, or several shown together: the
 * falls and springs after its term, since what is wanted is how many of a
 * class carried on after it. A group named after a course ("PHYS 231"):
 * after the term each student took it, or the term the name gives. Anything
 * else has no course to count from, so each student counts from their own
 * first fall or spring. */
function retentionAnchor() {
  var parts = viewParts();
  if (parts.length && parts.every(function (p) { return p.kind === "section"; }))
    return { what: parts.length === 1 ? parts[0].label : "these classes", group: false,
      of: function (s) { return (s.inSection && s.inSection.term) || curTerm(); } };
  var course = parts.length === 1 && parts[0].kind === "group" ? courseInName(parts[0].name) : null;
  if (!course) return null;
  var inTerm = parseTerm(parts[0].name), to = retentionTo();
  return { what: course + (inTerm ? " in " + inTerm.season + " " + inTerm.year : ""), group: true,
    of: function (s) { return courseTerm(s, course, to, inTerm); } };
}

/* Counted after a course, retention runs to the term under way, not the
 * term shown: a class from two years ago is looked at in its own term, and
 * the semesters after it are the point. A later term shown counts to it. */
function retentionTo() {
  var now = defaultTerm(), shown = termOfCode(curTerm());
  var at = now ? termOfCode(now.code) : null;
  return at && (!shown || termNumber(at) >= termNumber(shown)) ? now.code : curTerm();
}

function retentionCard(students) {
  var anchor = retentionAnchor();
  if (!anchor) {
    var t = retentionTally(students, curTerm());
    var left = t.unknown.length;
    var sub = "Of the students shown, the share of those who started who registered in each fall and " +
      "spring, counted from each one's first. Summers are left out. Hatched is the part of the group " +
      "that started too recently to have had that many. Someone who has graduated looks " +
      "the same as someone who left: both stop registering." +
      (left ? " " + left + " with no fall or spring registration by " + curLabel() + " " +
        (left === 1 ? "is" : "are") + " left out." : "");
    return cohortCard("Retention", sub, t.steps.length ? retentionChart(t, null) : null);
  }
  var to = retentionTo(), toLabel = columnLabel(lastRegular(to));
  var ta = retentionTally(students, to, anchor.of);
  var gone = ta.unknown.length;
  var subA = "Of the students " + (anchor.group ? "shown who took " : "in ") + anchor.what +
    ", the share who registered in each fall and spring after it, up to " + toLabel + ". " +
    "Summers are left out. " + (anchor.group ? "Hatched is the part who took it too recently to have " +
      "had that many semesters since. " : "") +
    "Someone who has graduated looks the same as someone who left: both stop registering." +
    (gone ? " " + gone + (anchor.group ? " who haven't taken " + anchor.what + " by " + toLabel :
      " whose registrations couldn't be read") + " " + (gone === 1 ? "is" : "are") + " left out." : "");
  if (!ta.steps.length && ta.start)
    subA += " No fall or spring has begun since " + (anchor.group ? "it" : curLabel()) + " yet, so there is nothing to show.";
  return cohortCard("Retention after " + anchor.what, subA, ta.steps.length ? retentionChart(ta, anchor.what) : null);
}

/* ---- GPA as they go ---------------------------------------------------------
 *
 * Each student's cumulative GPA after each semester from their start, a dot
 * apiece, over a box from the lower to the upper quartile with the median
 * across it. Dots under 2.0, the usual line for good standing, are drawn in
 * the red the grade charts give an F, and the line itself is marked. Colour
 * repeats what the position says, so it is never the only cue.
 *
 * Pointing at a dot names the student; at a column, sums it up. A click on
 * a column selects those under 2.0, the ones somebody might follow up with,
 * or everyone in it where nobody is; a click on a dot selects that student.
 */
var GPA_PLOT = 170, GPA_SLOT = 70, GPA_AXIS = 30;
var GPA_LOW = 2;
var GPA_DOT = "#2370cd", GPA_DOT_LOW = "#b8262a", GPA_BOX = "#e3eefc";

function gpaY(g) { return Math.round(GPA_PLOT - g / 4 * GPA_PLOT); }

// A dot's place across its column: spread by rank, so a crowd at one GPA
// fans out rather than stacking into a single dot.
function gpaJitter(i, n) {
  if (n < 2) return 0;
  var spread = Math.min(46, 6 + n * 2);
  return Math.round(((i * 7) % n / (n - 1) - 0.5) * spread);
}

function gpaChart(t) {
  // Room above 4.0, or a perfect GPA's dot and the top label are clipped.
  var box = el("div", { "data-bc-chart": "gpa", style: { display: "inline-block", paddingTop: "8px" } });
  var frame = el("div", { style: { display: "flex" } });
  var axis = el("div", { style: { position: "relative", width: GPA_AXIS + "px", height: GPA_PLOT + "px",
    flex: "0 0 auto" } });
  [0, 1, 2, 3, 4].forEach(function (v) {
    axis.appendChild(el("div", { text: v.toFixed(1), style: { position: "absolute", right: "6px",
      top: gpaY(v) - 7 + "px", fontSize: "10.5px", lineHeight: "14px", color: "#6b7280",
      fontVariantNumeric: "tabular-nums" } }));
  });
  frame.appendChild(axis);
  var plot = el("div", { style: { position: "relative", display: "flex", height: GPA_PLOT + "px",
    borderBottom: "1px solid #c7d0dd" } });
  // Gridlines, recessive, and the good-standing line, dashed.
  [1, 2, 3, 4].forEach(function (v) {
    plot.appendChild(el("div", { style: { position: "absolute", left: "0", right: "0",
      top: gpaY(v) + "px", borderTop: v === GPA_LOW ? "1px dashed #b8262a" : "1px solid #eef1f5" } }));
  });
  var names = el("div", { style: { display: "flex", marginLeft: GPA_AXIS + "px", fontSize: "11.5px",
    color: "#6b7280", lineHeight: "16px" } });

  t.steps.forEach(function (st) {
    var gpas = st.points.map(function (p) { return p.gpa; });
    var n = gpas.length, low = st.points.filter(function (p) { return p.gpa < GPA_LOW; });
    var title = "Semester " + st.step;
    var col = el("div", { "data-step": String(st.step), "data-n": String(n), "data-low": String(low.length),
      style: { position: "relative", flex: "0 0 " + GPA_SLOT + "px", height: "100%" } });
    if (n) {
      var q1 = quantile(gpas, 0.25), med = quantile(gpas, 0.5), q3 = quantile(gpas, 0.75);
      col.setAttribute("data-median", med.toFixed(2));
      col.setAttribute("tabindex", "0");
      col.setAttribute("aria-label", title + ": " + plural(n, "student") + ", median GPA " + med.toFixed(2) +
        (low.length ? ", " + low.length + " under " + GPA_LOW.toFixed(1) : ""));
      var mid = GPA_SLOT / 2;
      col.appendChild(el("div", { style: { position: "absolute", left: mid - 16 + "px", width: "32px",
        top: gpaY(q3) + "px", height: Math.max(1, gpaY(q1) - gpaY(q3)) + "px", background: GPA_BOX,
        border: "1px solid #9dc8f7", boxSizing: "border-box", borderRadius: "3px" } }));
      col.appendChild(el("div", { "data-median": "1", style: { position: "absolute", left: mid - 18 + "px",
        width: "36px", top: gpaY(med) - 1 + "px", height: "2px", background: "#0e3d7e",
        zIndex: "2", pointerEvents: "none" } }));
      var columnTip = function () {
        var out = [el("div", { text: title, style: { fontWeight: "700" } }),
          el("div", { text: plural(n, "student") + " with grades · median " + med.toFixed(2),
            style: { color: "#6b7280" } }),
          el("div", { text: "Middle half " + q1.toFixed(2) + " to " + q3.toFixed(2) +
            " · lowest " + gpas[0].toFixed(2) + " · highest " + gpas[n - 1].toFixed(2),
            style: { color: "#6b7280", marginBottom: "4px" } })];
        if (low.length) out.push(el("div", { style: { color: "#41556f" } }, [
          el("b", { text: "Under " + GPA_LOW.toFixed(1) + ": " }),
          document.createTextNode(low.map(function (p) { return p.s.name + " (" + p.gpa.toFixed(2) + ")"; })
            .slice(0, CHART_NAMES).join(", ") + (low.length > CHART_NAMES ? ", and " + (low.length - CHART_NAMES) + " more" : ""))]));
        out.push(el("div", { text: "Click to select " + (low.length ? "the " + low.length + " under " + GPA_LOW.toFixed(1)
            : n === 1 ? "this student" : "these " + n),
          style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } }));
        return out;
      };
      st.points.forEach(function (p, i) {
        var under = p.gpa < GPA_LOW;
        var dot = el("div", { "data-gpa": p.gpa.toFixed(2), style: { position: "absolute",
          left: mid - 4 + gpaJitter(i, n) + "px", top: gpaY(p.gpa) - 4 + "px", width: "8px", height: "8px",
          borderRadius: "50%", background: under ? GPA_DOT_LOW : GPA_DOT, boxShadow: "0 0 0 1.5px #fff",
          zIndex: "1" } });
        chartHot(dot, dot, null, function () {
          return [el("div", { text: p.s.name, style: { fontWeight: "700" } }),
            el("div", { text: "GPA " + p.gpa.toFixed(2) + " after " + title.toLowerCase() + ", on " +
              p.hours + " graded credits", style: { color: "#6b7280" } }),
            el("div", { text: "Click to select", style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } })];
        }, function () { return [p.s]; }, p.s.name + ", " + title, true);
        // Back to the column's tooltip when the pointer leaves the dot for it.
        var out = dot.onmouseleave;
        dot.onmouseleave = function () { out(); col.onmouseenter(); };
        col.appendChild(dot);
      });
      chartHot(col, col, "#f6f9fe", columnTip, function () { return low.length ? low : st.points; },
        title + (low.length ? ", under " + GPA_LOW.toFixed(1) : ""), true);
    }
    plot.appendChild(col);
    names.appendChild(el("div", { style: { flex: "0 0 " + GPA_SLOT + "px", textAlign: "center" } }, [
      el("div", { text: String(st.step) }),
      el("div", { text: n ? "n = " + n : "no grades", style: { fontSize: "10px", color: "#9aa1ab" } })]));
  });
  frame.appendChild(plot);
  box.appendChild(frame);
  box.appendChild(names);
  box.appendChild(el("div", { text: "semester from their start, falls and springs",
    style: { fontSize: "10.5px", color: "#6b7280", marginLeft: GPA_AXIS + "px" } }));
  return box;
}

function gpaCard(students) {
  var t = gpaTrend(students, curTerm());
  var left = t.unknown.length;
  var sub = "Each student's GPA so far after each fall and spring from their start, " +
    "summer grades included, from the grades on their registration history: like the student pane's " +
    "GPA, it misses repeats and transfer credit. The box is the middle half and the line across it " +
    "the median; dots under the dashed 2.0 line are red." +
    (left ? " " + left + " with no registration by " + curLabel() + " " +
      (left === 1 ? "is" : "are") + " left out." : "");
  var any = t.steps.some(function (st) { return st.points.length; });
  return cohortCard("GPA over time", sub, any ? gpaChart(t) : null);
}

/* ---- Majors over time -------------------------------------------------------
 *
 * A column for each fall and spring, oldest on the left and the term shown
 * on the right, with each student's major in each from their first term on
 * record to their last (majorTimeline says how a column's major is read).
 * Bands join a student's major in one column to the next, as wide as the
 * students on them, in the colour of the major they leave. A band that
 * changes major is drawn stronger than one that stays, since the changes
 * are what the chart is for. Majors are stacked in one order in every
 * column, most students first, so the colours line up down the page.
 *
 * Banner is asked for every term on each student's record (fetchMajorAt,
 * cached with the student pane's major history), which for a class is the
 * terms times the students: the first look at a big group's charts waits on
 * it, with progress in the status bar.
 */
var majorsLoading = null;

function loadMajorHistories(students) {
  var need = students.filter(function (s) {
    return s.uin && s.history && s.majorAt === undefined && !s.majorAtAsked;
  });
  if (!need.length || majorsLoading) return;
  var jobs = [];
  need.forEach(function (s) {
    s.majorAtAsked = true;
    var seen = {};
    s.history.forEach(function (c) {
      // A part of term asks as its semester: 202617 is 202610.
      var code = /^\d{5}/.test(String(c.termCode || "")) ? String(c.termCode).slice(0, 5) + "0" : null;
      if (code && !seen[code]) { seen[code] = true; jobs.push({ s: s, code: code }); }
    });
  });
  var got = {};
  majorsLoading = { d: 0, t: jobs.length };
  taskBegin("Loading majors by term… 0/" + jobs.length);
  pool(jobs, 4, function (j) {
    return fetchMajorAt(j.s.uin, j.code).then(function (m) {
      (got[j.s.key] = got[j.s.key] || {})[j.code] = m;
    });
  }, function (d, t) {
    majorsLoading = { d: d, t: t };
    prog("Loading majors by term… " + d + "/" + t, d, t);
  }).then(function () {
    need.forEach(function (s) { s.majorAt = got[s.key] || {}; });
    majorsLoading = null;
    idle("Majors loaded for " + plural(need.length, "student"));
    var y = main.scrollTop;
    renderMain();
    main.scrollTop = y;
  });
}

var SVG_NS = "http://www.w3.org/2000/svg";
function svgNode(tag, attrs) {
  var n = document.createElementNS(SVG_NS, tag);
  Object.keys(attrs || {}).forEach(function (k) { n.setAttribute(k, attrs[k]); });
  return n;
}

var FLOW_LABEL = 170, FLOW_BAR = 10, FLOW_STEP = 130, FLOW_GAP = 8, FLOW_MAXH = 320;
var FLOW_STAY = 0.26, FLOW_MOVE = 0.55, FLOW_HOT = 0.8;

function majorTimelineChart(f) {
  var color = {};
  f.majors.forEach(function (m, i) {
    color[m] = m === OTHER_MAJORS ? OTHER_COLOR : CAT[i % CAT.length];
  });
  var order = function (m) { return f.majors.indexOf(m); };
  // Pixels a student: as much as the fullest column has room for.
  var unit = 22;
  f.nodes.forEach(function (col) {
    var n = 0, k = 0;
    Object.keys(col).forEach(function (m) { n += col[m].length; k++; });
    if (n) unit = Math.min(unit, (FLOW_MAXH - (k - 1) * FLOW_GAP) / n);
  });
  unit = Math.max(2, unit);
  // Room at the left for half the first column's name, which is centred on it.
  var x = function (c) { return 48 + c * FLOW_STEP; };
  var W = x(f.columns.length - 1) + FLOW_BAR + FLOW_LABEL;

  // Each column's nodes, top to bottom in the shared order.
  var at = f.nodes.map(function (col) {
    var y = 0, out = {};
    f.majors.forEach(function (m) {
      if (!col[m]) return;
      out[m] = { y: y, h: col[m].length * unit, out: 0, inn: 0 };
      y += col[m].length * unit + FLOW_GAP;
    });
    out.height = Math.max(0, y - FLOW_GAP);
    return out;
  });
  var H = 0;
  at.forEach(function (a) { H = Math.max(H, a.height); });
  var svg = svgNode("svg", { width: W, height: H + 2, viewBox: "0 -1 " + W + " " + (H + 2),
    "data-bc-chart": "majors", role: "img",
    "aria-label": "Majors by semester, " + f.columns[0].label + " to " +
      f.columns[f.columns.length - 1].label });
  svg.style.display = "block";
  svg.style.overflow = "visible";

  // Bands leave a node in the order of where they go, and arrive in the
  // order of where they came from, so they cross as little as they can.
  var links = f.links.slice().sort(function (a, b) {
    return a.col - b.col || order(a.from) - order(b.from) || order(a.to) - order(b.to);
  });
  var ya = [], yb = [];
  links.forEach(function (l, i) {
    var n = at[l.col][l.from]; ya[i] = n.y + n.out; n.out += l.students.length * unit;
  });
  links.map(function (l, i) { return i; }).sort(function (i, j) {
    var a = links[i], b = links[j];
    return a.col - b.col || order(a.to) - order(b.to) || order(a.from) - order(b.from);
  }).forEach(function (i) {
    var l = links[i], n = at[l.col + 1][l.to]; yb[i] = n.y + n.inn; n.inn += l.students.length * unit;
  });
  links.forEach(function (l, i) {
    var h = l.students.length * unit, xa = x(l.col) + FLOW_BAR, xb = x(l.col + 1), cx = (xa + xb) / 2;
    var d = "M" + xa + "," + ya[i] + " C" + cx + "," + ya[i] + " " + cx + "," + yb[i] + " " + xb + "," + yb[i] +
      " L" + xb + "," + (yb[i] + h) + " C" + cx + "," + (yb[i] + h) + " " + cx + "," + (ya[i] + h) + " " +
      xa + "," + (ya[i] + h) + " Z";
    var stayed = l.from === l.to, rest = stayed ? FLOW_STAY : FLOW_MOVE;
    var when = f.columns[l.col].label + " to " + f.columns[l.col + 1].label;
    var what = (stayed ? l.from : l.from + " to " + l.to) + ", " + when;
    var band = svgNode("path", { d: d, fill: color[l.from], "fill-opacity": String(rest), tabindex: "0",
      "data-col": f.columns[l.col].label, "data-from": l.from, "data-to": l.to,
      "data-n": String(l.students.length), "aria-label": what + ": " + plural(l.students.length, "student") });
    chartHot(band, band, null, function () {
      return [el("div", { text: stayed ? l.from : l.from + " → " + l.to, style: { fontWeight: "700" } }),
        el("div", { text: when + " · " + plural(l.students.length, "student") + (stayed ? ", stayed" : ", changed"),
          style: { color: "#6b7280", marginBottom: "4px" } }),
        el("div", { text: tipNames(l.students), style: { color: "#41556f" } }),
        el("div", { text: "Click to select " + (l.students.length === 1 ? "this student" : "these " + l.students.length),
          style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } })];
    }, function () { return l.students; }, what);
    var over = band.onmouseenter, out = band.onmouseleave;
    band.onmouseenter = function () { band.setAttribute("fill-opacity", String(FLOW_HOT)); over(); };
    band.onmouseleave = function () { band.setAttribute("fill-opacity", String(rest)); out(); };
    band.onfocus = band.onmouseenter;
    band.onblur = band.onmouseleave;
    svg.appendChild(band);
  });

  // The nodes: a column's students in each major. Named at the right, where
  // the column is the term shown; the legend names them everywhere else.
  var lastCol = f.columns.length - 1;
  f.nodes.forEach(function (col, c) {
    f.majors.forEach(function (m) {
      var n = at[c][m];
      if (!n) return;
      var who = col[m], term = f.columns[c].label;
      var rect = svgNode("rect", { x: x(c), y: n.y, width: FLOW_BAR, height: Math.max(1, n.h), rx: "2",
        fill: color[m], tabindex: "0", "data-col": term, "data-major": m, "data-n": String(who.length),
        "aria-label": m + ", " + term + ": " + plural(who.length, "student") });
      chartHot(rect, rect, null, function () {
        return [el("div", { text: m, style: { fontWeight: "700" } }),
          el("div", { text: term + " · " + plural(who.length, "student"), style: { color: "#6b7280", marginBottom: "4px" } }),
          el("div", { text: tipNames(who), style: { color: "#41556f" } }),
          el("div", { text: "Click to select " + (who.length === 1 ? "this student" : "these " + who.length),
            style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } })];
      }, function () { return who; }, m + ", " + term);
      svg.appendChild(rect);
      if (c !== lastCol) return;
      var label = svgNode("text", { x: x(c) + FLOW_BAR + 8, y: n.y + n.h / 2, "dominant-baseline": "middle",
        "font-size": "12", fill: "#16191f" });
      label.textContent = m + " ";
      var cnt = svgNode("tspan", { fill: "#6b7280" });
      cnt.textContent = String(who.length);
      label.appendChild(cnt);
      svg.appendChild(label);
    });
  });

  var box = el("div", { style: { display: "inline-block" } });
  // The legend: every major, in the stacking order.
  var key = el("div", { style: { display: "flex", flexWrap: "wrap", gap: "4px 14px", fontSize: "11.5px",
    color: "#41556f", marginBottom: "10px", maxWidth: Math.max(W, 420) + "px" } });
  f.majors.forEach(function (m) {
    var chip = chartChip(color[m]);
    chip.style.marginRight = "5px";
    key.appendChild(el("span", { style: { display: "inline-flex", alignItems: "center" } },
      [chip, document.createTextNode(m)]));
  });
  box.appendChild(key);
  box.appendChild(svg);
  var heads = el("div", { style: { position: "relative", height: "16px", width: W + "px", marginTop: "6px",
    fontSize: "11px", color: "#6b7280" } });
  f.columns.forEach(function (col, c) {
    heads.appendChild(el("div", { text: col.label, "data-col-head": col.label, style: { position: "absolute",
      left: x(c) + FLOW_BAR / 2 - 50 + "px", width: "100px", textAlign: "center", whiteSpace: "nowrap",
      fontWeight: c === lastCol ? "600" : "400" } }));
  });
  box.appendChild(heads);
  return box;
}

function majorFlowCard(students) {
  loadMajorHistories(students);
  var sub = "Each student's major in every fall and spring from the first term on their record to their " +
    "last, as Banner had it on file then. A summer counts towards the fall after it, and a semester away " +
    "keeps the major before it. A band that changes major is drawn stronger; its width is how many students.";
  if (majorsLoading)
    return cohortCard("Majors over time", sub + " Loading the majors, term by term: " + majorsLoading.d +
      " of " + majorsLoading.t + ".", null);
  var f = majorTimeline(students, curTerm(), MAX_CATEGORIES);
  var left = f.unknown.length;
  if (left) sub += " " + left + " whose majors Banner didn't give " + (left === 1 ? "is" : "are") + " left out.";
  return cohortCard("Majors over time", sub, f.columns.length ? majorTimelineChart(f) : null);
}
