/* ---- How the group carries on ---------------------------------------------
 *
 * Charts about the students shown as a group rather than about courses:
 * whether they keep registering. They sit in the Charts view between Time
 * here and the course grids, and like the grids they read the registration
 * histories, so they wait for those. The counting is in 40-domain.
 */

var RET_PLOT = 120;            // the tallest retention bar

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

/* A bar for each semester from the start, as tall as the students who have
 * had that many, in two parts: blue for those who registered, and a pale cap
 * for those who did not. The pool shrinks along the axis because fewer of
 * the group have been here that long, and the cap is the share that left,
 * so each bar is labelled with its percentage and the pool it is out of.
 *
 * A click selects the ones who did not register, because those are the
 * students somebody might follow up with; where everyone did, it selects
 * them all. */
function retentionChart(t) {
  var max = 1, slot = 56, barW = 34;
  t.steps.forEach(function (st) { max = Math.max(max, st.eligible.length); });
  var box = el("div", { "data-bc-chart": "retention", style: { display: "inline-block" } });
  var plot = el("div", { style: { display: "flex", alignItems: "flex-end",
    height: RET_PLOT + 34 + "px", borderBottom: "1px solid #c7d0dd" } });
  var names = el("div", { style: { display: "flex", fontSize: "11.5px", color: "#6b7280",
    lineHeight: "17px" } });
  t.steps.forEach(function (st) {
    var n = st.eligible.length, kept = st.enrolled.length, gone = st.away.length;
    var title = "Semester " + st.step;
    var col = el("div", { "data-step": String(st.step), "data-eligible": String(n),
      "data-enrolled": String(kept), tabindex: "0",
      "aria-label": title + ": " + kept + " of " + n + " registered", style: {
        flex: "0 0 " + slot + "px", height: "100%", display: "flex", flexDirection: "column",
        alignItems: "center", justifyContent: "flex-end" } });
    var h = Math.max(2, Math.round(n / max * RET_PLOT));
    var hAway = gone ? Math.max(2, Math.round(gone / n * h)) : 0;
    col.appendChild(el("div", { text: percent(kept, n), style: { fontSize: "12px",
      fontWeight: "600", color: "#16191f", lineHeight: "16px" } }));
    col.appendChild(el("div", { text: "of " + n, style: { fontSize: "10.5px", color: "#6b7280",
      lineHeight: "14px", marginBottom: "2px" } }));
    var bar = el("div", { style: { width: barW + "px", height: h + "px", display: "flex",
      flexDirection: "column", borderRadius: Math.min(4, h) + "px " + Math.min(4, h) + "px 0 0",
      overflow: "hidden" } });
    if (hAway) bar.appendChild(el("div", { "data-away": String(gone), style: {
      flex: "0 0 " + hAway + "px", background: "#cdd4de", boxSizing: "border-box",
      borderBottom: hAway < h ? "1px solid #fff" : "0" } }));
    if (kept) bar.appendChild(el("div", { style: { flex: "1 1 auto", background: CH_BLUE } }));
    col.appendChild(bar);
    var pick = gone ? st.away : st.enrolled;
    chartHot(col, col, "#f1f6fd", function () {
      var out = [el("div", { text: title, style: { fontWeight: "700" } }),
        el("div", { text: kept + " of " + plural(n, "student") + " registered (" + percent(kept, n) + ")",
          style: { color: "#6b7280", marginBottom: "4px" } })];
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
  return box;
}

function retentionCard(students) {
  var t = retentionTally(students, curTerm());
  var left = t.unknown.length;
  var sub = "Of the students shown, the share who registered in each fall and spring, " +
    "counted from each one's first. Summers are left out. Someone who has graduated looks " +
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
