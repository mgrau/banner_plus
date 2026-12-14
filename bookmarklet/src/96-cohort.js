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
