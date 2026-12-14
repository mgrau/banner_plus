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

/* A bar for each semester from the start, every one as tall as the group
 * that started, so each is read as a share of it: blue for those who
 * registered, a pale cap for those who did not, and a hatched top for those
 * who started too recently to have had that many semesters. The hatched part
 * is not counted as gone; it is there so a bar does not look like an exodus
 * when it is only a group that began at different times. Each bar is
 * labelled with the share of the start who registered.
 *
 * A click selects the ones who did not register, because those are the
 * students somebody might follow up with; where everyone due did, it
 * selects them. */
var RET_NOT_YET = "repeating-linear-gradient(135deg, #e6eaf0 0 3px, #fff 3px 6px)";

function retentionChart(t) {
  var slot = 56, barW = 34, N = t.start;
  var box = el("div", { "data-bc-chart": "retention", style: { display: "inline-block" } });
  var plot = el("div", { style: { display: "flex", alignItems: "flex-end",
    height: RET_PLOT + 34 + "px", borderBottom: "1px solid #c7d0dd" } });
  var names = el("div", { style: { display: "flex", fontSize: "11.5px", color: "#6b7280",
    lineHeight: "17px" } });
  t.steps.forEach(function (st) {
    var n = st.eligible.length, kept = st.enrolled.length, gone = st.away.length,
      later = st.notYet.length;
    var title = "Semester " + st.step;
    var col = el("div", { "data-step": String(st.step), "data-eligible": String(n),
      "data-enrolled": String(kept), "data-start": String(N), tabindex: "0",
      "aria-label": title + ": " + kept + " of the " + N + " who started registered" +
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
        el("div", { text: kept + " of the " + plural(N, "student") + " who started registered (" +
          percent(kept, N) + ")", style: { color: "#6b7280" } })];
      if (later) out.push(el("div", { text: later + " started too recently to have had a semester " + st.step +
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
    names.appendChild(el("div", { text: String(st.step),
      style: { flex: "0 0 " + slot + "px", textAlign: "center" } }));
  });
  box.appendChild(plot);
  box.appendChild(names);
  box.appendChild(el("div", { text: "semester from their start, falls and springs",
    style: { fontSize: "10.5px", color: "#6b7280" } }));
  // The three parts named, since two of them are greys.
  var key = el("div", { style: { display: "flex", gap: "14px", fontSize: "11px", color: "#41556f",
    marginTop: "8px" } });
  [[CH_BLUE, "Registered"], ["#cdd4de", "Not registered"], [RET_NOT_YET, "Not there yet"]].forEach(function (k) {
    key.appendChild(el("span", { style: { display: "inline-flex", alignItems: "center", gap: "5px" } }, [
      el("span", { style: { width: "10px", height: "10px", borderRadius: "2px", background: k[0],
        boxShadow: "inset 0 0 0 1px rgba(0,0,0,.08)" } }),
      document.createTextNode(k[1])]));
  });
  box.appendChild(key);
  return box;
}

function retentionCard(students) {
  var t = retentionTally(students, curTerm());
  var left = t.unknown.length;
  var sub = "Of the students shown, the share of those who started who registered in each fall and " +
    "spring, counted from each one's first. Summers are left out. Hatched is the part of the group " +
    "that started too recently to have had that many. Someone who has graduated looks " +
    "the same as someone who left: both stop registering." +
    (left ? " " + left + " with no registration by " + curLabel() + " " +
      (left === 1 ? "is" : "are") + " left out." : "");
  return cohortCard("Retention", sub, t.steps.length ? retentionChart(t) : null);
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

/* ---- Majors, from first to now ---------------------------------------------
 *
 * The major each student started in, on the left, and their major now, on
 * the right, with a band for every path between them as wide as the
 * students on it. The first major is the one the student pane's major
 * history reads (fetchMajorAt), asked once a student for the first term on
 * their record and cached with the pane's. The majors are in one order on
 * both sides, so a band that runs level is a student who stayed.
 */
var firstMajorLoading = null;

function loadFirstMajors(students) {
  var need = students.filter(function (s) {
    return s.uin && s.history && s.firstMajor === undefined && !s.firstMajorAsked;
  });
  if (!need.length || firstMajorLoading) return;
  need.forEach(function (s) { s.firstMajorAsked = true; });
  firstMajorLoading = { d: 0, t: need.length };
  taskBegin("Loading first majors… 0/" + need.length);
  pool(need, 2, function (s) {
    var code = firstTermCode(s);
    if (!code) { s.firstMajor = null; return null; }
    return fetchMajorAt(s.uin, code).then(function (m) { s.firstMajor = m; });
  }, function (d, t) {
    firstMajorLoading = { d: d, t: t };
    prog("Loading first majors… " + d + "/" + t, d, t);
  }).then(function () {
    firstMajorLoading = null;
    idle(need.length + " first major" + (need.length === 1 ? "" : "s") + " loaded");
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

var FLOW_LABEL = 170, FLOW_BAR = 12, FLOW_MID = 320, FLOW_GAP = 10, FLOW_MAXH = 300;

function majorFlowChart(f) {
  var color = {};
  f.majors.forEach(function (m, i) {
    color[m] = m === OTHER_MAJORS ? OTHER_COLOR : CAT[i % CAT.length];
  });
  var total = 0, left = {}, right = {};
  f.links.forEach(function (l) {
    total += l.students.length;
    left[l.from] = (left[l.from] || 0) + l.students.length;
    right[l.to] = (right[l.to] || 0) + l.students.length;
  });
  // Pixels a student: as much as fits, and no more than a comfortable band.
  var gaps = (f.majors.length - 1) * FLOW_GAP;
  var unit = Math.max(2, Math.min(22, (FLOW_MAXH - gaps) / total));
  var W = FLOW_LABEL * 2 + FLOW_BAR * 2 + FLOW_MID, x0 = FLOW_LABEL, x1 = FLOW_LABEL + FLOW_BAR + FLOW_MID;
  // Each side's nodes, top to bottom in the shared order.
  function stack(side) {
    var y = 0, at = {};
    f.majors.forEach(function (m) {
      if (!side[m]) return;
      at[m] = { y: y, h: side[m] * unit, used: 0 };
      y += side[m] * unit + FLOW_GAP;
    });
    return { at: at, h: Math.max(0, y - FLOW_GAP) };
  }
  var L = stack(left), R = stack(right), H = Math.max(L.h, R.h);
  var svg = svgNode("svg", { width: W, height: H + 2, viewBox: "0 -1 " + W + " " + (H + 2),
    "data-bc-chart": "majors", role: "img",
    "aria-label": "Majors, from the first on record to now, for " + plural(total, "student") });
  svg.style.display = "block";
  svg.style.overflow = "visible";

  // Bands, ordered so they cross as little as they can: within a node, by
  // the order of the other end.
  var order = function (m) { return f.majors.indexOf(m); };
  var links = f.links.slice().sort(function (a, b) {
    return order(a.from) - order(b.from) || order(a.to) - order(b.to);
  });
  var leftY = {}, rightY = {};
  links.forEach(function (l) {
    var a = L.at[l.from]; leftY[l.from + "\n" + l.to] = a.y + a.used; a.used += l.students.length * unit;
  });
  links.slice().sort(function (a, b) {
    return order(a.to) - order(b.to) || order(a.from) - order(b.from);
  }).forEach(function (l) {
    var b = R.at[l.to]; rightY[l.from + "\n" + l.to] = b.y + b.used; b.used += l.students.length * unit;
  });
  links.forEach(function (l) {
    var k = l.from + "\n" + l.to, h = l.students.length * unit;
    var ya = leftY[k], yb = rightY[k], xa = x0 + FLOW_BAR, xb = x1, cx = (xa + xb) / 2;
    var d = "M" + xa + "," + ya + " C" + cx + "," + ya + " " + cx + "," + yb + " " + xb + "," + yb +
      " L" + xb + "," + (yb + h) + " C" + cx + "," + (yb + h) + " " + cx + "," + (ya + h) + " " + xa + "," + (ya + h) + " Z";
    var stayed = l.from === l.to;
    var what = stayed ? l.from + ", stayed" : l.from + " to " + l.to;
    var band = svgNode("path", { d: d, fill: color[l.from], "fill-opacity": "0.38", tabindex: "0",
      "data-from": l.from, "data-to": l.to, "data-n": String(l.students.length),
      "aria-label": what + ": " + plural(l.students.length, "student") });
    chartHot(band, band, null, function () {
      return [el("div", { text: stayed ? l.from + " throughout" : l.from + " → " + l.to,
          style: { fontWeight: "700" } }),
        el("div", { text: plural(l.students.length, "student"), style: { color: "#6b7280", marginBottom: "4px" } }),
        el("div", { text: tipNames(l.students), style: { color: "#41556f" } }),
        el("div", { text: "Click to select " + (l.students.length === 1 ? "this student" : "these " + l.students.length),
          style: { color: "#9aa1ab", fontSize: "11px", marginTop: "4px" } })];
    }, function () { return l.students; }, what);
    var over = band.onmouseenter, out = band.onmouseleave;
    band.onmouseenter = function () { band.setAttribute("fill-opacity", "0.62"); over(); };
    band.onmouseleave = function () { band.setAttribute("fill-opacity", "0.38"); out(); };
    band.onfocus = band.onmouseenter;
    band.onblur = band.onmouseleave;
    svg.appendChild(band);
  });

  // The nodes, and their names: outside the bars, on the side they belong to.
  [[L, left, x0, "end", x0 - 8], [R, right, x1, "start", x1 + FLOW_BAR + 8]].forEach(function (side) {
    f.majors.forEach(function (m) {
      var n = side[0].at[m];
      if (!n) return;
      svg.appendChild(svgNode("rect", { x: side[2], y: n.y, width: FLOW_BAR, height: Math.max(1, n.h),
        rx: "2", fill: color[m] }));
      var label = svgNode("text", { x: side[4], y: n.y + n.h / 2, "text-anchor": side[3],
        "dominant-baseline": "middle", "font-size": "12", fill: "#16191f" });
      label.textContent = m + " ";
      var cnt = svgNode("tspan", { fill: "#6b7280" });
      cnt.textContent = String(side[1][m]);
      label.appendChild(cnt);
      svg.appendChild(label);
    });
  });
  var box = el("div", { style: { display: "inline-block" } });
  var heads = el("div", { style: { display: "flex", justifyContent: "space-between", width: W + "px",
    fontSize: "11px", fontWeight: "600", color: "#6b7280", marginBottom: "6px" } });
  heads.appendChild(el("div", { text: "First major", style: { width: FLOW_LABEL + FLOW_BAR + "px", textAlign: "right" } }));
  heads.appendChild(el("div", { text: "Major now", style: { width: FLOW_LABEL + FLOW_BAR + "px" } }));
  box.appendChild(heads);
  box.appendChild(svg);
  return box;
}

function majorFlowCard(students) {
  loadFirstMajors(students);
  var sub = "The major each student had in the first term on their registration history, and " +
    "their major now. A band that runs level is a student who stayed; its width is how many did.";
  if (firstMajorLoading)
    return cohortCard("Majors", sub + " Loading the first majors: " + firstMajorLoading.d + " of " +
      firstMajorLoading.t + ".", null);
  var f = majorFlow(students, MAX_CATEGORIES);
  var left = f.unknown.length;
  if (left) sub += " " + left + " whose first major Banner didn't give " + (left === 1 ? "is" : "are") + " left out.";
  return cohortCard("Majors", sub, f.links.length ? majorFlowChart(f) : null);
}
