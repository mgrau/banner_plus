/* ---- Outcomes, gateway courses and milestones -----------------------------
 *
 * Longitudinal counts for a department about its own students: where each
 * entering class is a year, two, four and six later; how the gateway
 * courses go, repeats included; and how fast students get up a pathway.
 * Read off registration histories, the majors Banner had on file each term,
 * and the degrees the student host lists, so it covers what a college's
 * major report cannot: a student who left the college but not the
 * university, and a graduate, told apart from someone who left.
 *
 * Everything counts from a student's entry: the first fall or spring they
 * registered in and stayed, as retention counts it (regularTermsOf), and not
 * the admit term, which a group member never has. A summer start counts from
 * the fall after it. Counting from entry is what keeps the students who have
 * graduated or left in the picture: a cohort is fixed when it starts.
 */

// The fall or spring a student entered in, as a regular index, or null.
function entryIndex(s) { return s && s.history ? firstOf(regularTermsOf(s)) : null; }

/* The academic year an entry falls in, "2024–25": a fall and the spring
 * after it. Spring Y is regular index 2Y and belongs to the year before. */
function entryYear(i) {
  if (i == null) return null;
  var y = Math.floor((i - 1) / 2);
  return y + "–" + String(y + 1).slice(2);
}

/* The regular index a term counts under: a summer with the fall after it,
 * as majors over time counts it. */
function indexOfTerm(t) { return t ? columnOf(t) : null; }

/* Terms whose grades are in, by the term shown: every fall and spring before
 * it. A summer shown has its spring behind it, so counts it. */
function lastFinished(termCode) {
  var t = termOfCode(termCode);
  return t ? columnOf(t) - 1 : null;
}

/* "Physics | Astrophysics" or "*phys*", as a pathway's major line takes it. */
function majorPatterns(text) {
  return String(text || "").split("|").map(function (p) { return p.trim(); }).filter(Boolean);
}
function inMajor(patterns, major) {
  return !!major && patterns.some(function (p) { return majorMatches(p, major); });
}

/* The major Banner had on file for a student by the end of regular index i:
 * the latest term on record by then that names one, or before the first
 * that does, that one. From s.majorAt (loadMajorHistories); where Banner
 * named no major for any term, the major it gives now, which is all there is. */
function majorBy(s, i) {
  var at = s.majorAt || {}, best = null, first = null;
  Object.keys(at).forEach(function (code) {
    var t = termOfCode(code);
    if (!t || !at[code]) return;
    var n = termNumber(t);
    if (!first || n < first.n) first = { n: n, m: at[code] };
    if (n <= columnEnd(i) && (!best || n > best.n)) best = { n: n, m: at[code] };
  });
  if (best || first) return (best || first).m;
  return (s.majors || []).filter(function (m) { return m && m !== "—"; })[0] || null;
}

/* The first degree Banner lists for a student, as {degree, at}, at its
 * regular index; null when none is listed or nobody has asked (degreesKnown
 * in 30-banner, filled through the bridge). */
function firstDegree(s) {
  var g = s && s.uin && degreesKnown[s.uin], out = null;
  (g ? g.degrees : []).forEach(function (d) {
    var t = parseTerm(d.term), at = t ? columnOf(t) : null;
    if (at != null && (!out || at < out.at)) out = { degree: d.degree, at: at };
  });
  return out;
}
function degreesAsked(s) { return !!(s && s.uin && degreesKnown[s.uin]); }

var OUT_GRAD = "Graduated in the major", OUT_IN = "In the major",
    OUT_GRAD_OTHER = "Graduated in another major", OUT_OTHER = "In another major",
    OUT_BACK = "Away, came back later", OUT_GONE = "Not enrolled";
var OUT_ORDER = [OUT_GRAD, OUT_IN, OUT_GRAD_OTHER, OUT_OTHER, OUT_BACK, OUT_GONE];
var OUT_YEARS = [1, 2, 4, 6];

/* Where a student stands at regular index h. A degree by then outranks
 * everything: a graduate back for a master's has graduated. Its major is
 * the one on file for the degree's term. Not enrolled is ambiguous where
 * the degrees were never asked for, and the card says so. */
function outcomeAt(s, h, patterns, on, later) {
  var d = firstDegree(s);
  if (d && d.at <= h) return inMajor(patterns, majorBy(s, d.at)) ? OUT_GRAD : OUT_GRAD_OTHER;
  if (on[h]) return inMajor(patterns, majorBy(s, h)) ? OUT_IN : OUT_OTHER;
  return later > h ? OUT_BACK : OUT_GONE;
}

/* Each student's entry, whether they entered in the major, and their status
 * a year, two, four and six on. A step not reached by the term shown is
 * null. rowOf(s) names the row a student is counted in: their entering year
 * unless a field is given to split by.
 *
 * {rows: [{label, students, years: [{years, reached, by: {status: [s]}}]}],
 *  all, unknown, entered: {key: true}} */
function outcomeTally(students, termCode, patterns, rowOf, onlyEntered) {
  var last = lastRegular(termCode), rows = {}, unknown = [], entered = {};
  function row(label) {
    return rows[label] || (rows[label] = { label: label, students: [],
      years: OUT_YEARS.map(function (y) { return { years: y, reached: [], by: {} }; }) });
  }
  var all = row("\u0000all");
  students.forEach(function (s) {
    var on = s.history ? regularTermsOf(s) : {}, start = firstOf(on);
    if (start === null || last === null || start > last) { unknown.push(s); return; }
    var fromMajor = inMajor(patterns, majorBy(s, start));
    if (fromMajor) entered[s.key] = true;
    if (onlyEntered && !fromMajor) return;
    var later = -1;
    Object.keys(on).forEach(function (k) { if (+k > later) later = +k; });
    var labels = rowOf ? rowOf(s) : [entryYear(start)];
    [all].concat(labels.map(row)).forEach(function (r) {
      r.students.push(s);
      OUT_YEARS.forEach(function (y, k) {
        var h = start + 2 * y;
        if (h > last) return;
        var cell = r.years[k], st = outcomeAt(s, h, patterns, on, later);
        cell.reached.push(s);
        (cell.by[st] = cell.by[st] || []).push(s);
      });
    });
  });
  delete rows["\u0000all"];
  all.label = "All";
  var list = Object.keys(rows).map(function (k) { return rows[k]; });
  list.sort(function (a, b) {
    if ((a.label === UNKNOWN) !== (b.label === UNKNOWN)) return a.label === UNKNOWN ? 1 : -1;
    return a.label.localeCompare(b.label, undefined, { numeric: true });
  });
  return { rows: list, all: all, unknown: unknown, entered: entered };
}

/* The major a group is about, before anyone has said: the major line of the
 * first pathway that has one, or else the major most of the students entered
 * in. */
function defaultOutcomeMajor(students) {
  var pw = pathways().filter(function (p) { return p.majors && p.majors.length; })[0];
  if (pw) return pw.majors.join(" | ");
  var n = {}, best = "";
  students.forEach(function (s) {
    var i = entryIndex(s), m = i == null ? null : majorBy(s, i);
    if (!m) return;
    n[m] = (n[m] || 0) + 1;
    if (!best || n[m] > n[best]) best = m;
  });
  return best;
}

/* ---- gateway courses ----------------------------------------------------
 *
 * One course's attempts, a student at a time: the first attempt and how it
 * went, who took it again, who passed in the end, and what happened after a
 * D, F or W. An attempt is a semester with a registration for the course; a
 * change of section is one attempt (registrationRank). Passing is A to C,
 * pluses and minuses included, or a P, S or CR; a D, an F or any withdrawal
 * is DFW. A grade off both scales (an I, an audit) is neither.
 */
function attemptOutcome(c) {
  var b = gradeBar(c);
  if (b === null) return "pending";
  if (b === "D" || b === "F" || b === "W") return "dfw";
  if (b === "Other") {
    var g = String(c.final || "").trim().toUpperCase();
    return g === "P" || g === "S" || g === "CR" ? "pass" : "other";
  }
  return "pass";
}

// [{c, at, out}] for one student and course, oldest first.
function attemptsOf(s, course) {
  var bySem = {};
  (s.history || []).forEach(function (c) {
    if (c.course !== course) return;
    var k = semesterOf(c).key;
    if (!bySem[k] || registrationRank(c) > registrationRank(bySem[k])) bySem[k] = c;
  });
  return Object.keys(bySem).map(function (k) {
    var c = bySem[k];
    return { c: c, at: indexOfTerm(termOfCode(c.termCode)), n: termNumber(termOfCode(c.termCode) || { year: 0, season: "Spring" }),
             out: attemptOutcome(c), letter: gradeBar(c) };
  }).sort(function (a, b) { return a.n - b.n; });
}

/* {course, took, now, first: {pass, dfw, other}, repeated, passed,
 *  afterDfw: {retook, passedLater, stopped, left}} — every value a list of
 * students. took is everyone with a finished attempt; now, those whose only
 * attempt is under way. left is who registered for no fall or spring after
 * a first attempt that ended in a DFW, and has no degree to account for it. */
function gatewayTally(students, course) {
  var t = { course: course, took: [], now: [], first: { pass: [], dfw: [], other: [] },
            repeated: [], passed: [], afterDfw: { retook: [], passedLater: [], stopped: [], left: [] } };
  students.forEach(function (s) {
    var tries = attemptsOf(s, course);
    if (!tries.length) return;
    var done = tries.filter(function (a) { return a.out !== "pending"; });
    if (!done.length) { t.now.push(s); return; }
    t.took.push(s);
    var f = done[0];
    t.first[f.out === "pass" ? "pass" : f.out === "dfw" ? "dfw" : "other"].push(s);
    if (tries.length > 1) t.repeated.push(s);
    if (done.some(function (a) { return a.out === "pass"; })) t.passed.push(s);
    if (f.out !== "dfw") return;
    var again = tries.filter(function (a) { return a.n > f.n; });
    if (again.length) {
      t.afterDfw.retook.push(s);
      if (again.some(function (a) { return a.out === "pass"; })) t.afterDfw.passedLater.push(s);
      return;
    }
    t.afterDfw.stopped.push(s);
    var on = regularTermsOf(s), after = Object.keys(on).some(function (k) { return +k > f.at; });
    var d = firstDegree(s);
    if (!after && !(d && d.at >= f.at)) t.afterDfw.left.push(s);
  });
  return t;
}

/* From one course to the next, for students who finished the first: their
 * last grade in it (the attempt that let them on), against how their first
 * finished attempt at the second went. Rows are A, B, C, D, F, W and Other;
 * columns pass, dfw, now (registered, no grade yet) and never. gaps are the
 * semesters from that grade to the first registration in the second
 * course, fall and spring counted, a summer with the fall after it. */
var PAIR_COLS = ["pass", "dfw", "now", "never"];
function pairTally(students, from, to) {
  var rows = {}, gaps = [];
  students.forEach(function (s) {
    var a = attemptsOf(s, from).filter(function (x) { return x.out !== "pending"; });
    if (!a.length) return;
    var last = a[a.length - 1], b = attemptsOf(s, to);
    var row = rows[last.letter || "Other"] || (rows[last.letter || "Other"] =
      { pass: [], dfw: [], now: [], never: [], n: 0 });
    row.n++;
    var next = b.filter(function (x) { return x.n >= last.n; });
    if (!next.length) { row.never.push(s); return; }
    gaps.push(next[0].at - last.at);
    var fin = next.filter(function (x) { return x.out !== "pending"; })[0];
    if (!fin) row.now.push(s);
    else if (fin.out === "pass" || fin.out === "dfw") row[fin.out].push(s);
    // An incomplete or an audit in the second course says neither.
    else row.n--;
  });
  gaps.sort(function (x, y) { return x - y; });
  return { from: from, to: to, rows: GRADE_BARS.filter(function (g) { return rows[g]; })
    .map(function (g) { rows[g].grade = g; return rows[g]; }), medianGap: quantile(gaps, 0.5), gaps: gaps.length };
}

/* ---- milestones ----------------------------------------------------------
 *
 * How far up a pathway the students got, and how soon: for each line, the
 * share who had passed it by the end of their first year, second, third and
 * fourth, counted from entry. A year ends with its spring; a summer course
 * counts towards the year after it, as it does everywhere here. A student
 * counts in a year only once its spring's grades are in. Passing is the
 * pathway's own: its grade line, or a P, S or CR (gradeOutcome).
 */
var MILESTONE_YEARS = [1, 2, 3, 4];

function milestoneTally(students, pw, termCode) {
  var done = lastFinished(termCode), counted = [], unknown = [], skipped = [];
  var steps = pw.steps.map(function (st) {
    return { name: stepName(st), years: MILESTONE_YEARS.map(function (y) { return { years: y, eligible: [], passed: [] }; }) };
  });
  students.forEach(function (s) {
    if (!pathwayApplies(pw, s)) { skipped.push(s); return; }
    var start = entryIndex(s);
    if (start === null || done === null) { unknown.push(s); return; }
    counted.push(s);
    pw.steps.forEach(function (st, k) {
      var when = null;
      (s.history || []).forEach(function (c) {
        if (!st.codes.some(function (w) { return courseMatches(w, c.course); })) return;
        if (gradeOutcome(c, pw.grade) !== "pass") return;
        var at = indexOfTerm(termOfCode(c.termCode));
        if (at != null && (when === null || at < when)) when = at;
      });
      MILESTONE_YEARS.forEach(function (y, j) {
        var end = start + 2 * y - 1;
        if (end > done) return;
        var cell = steps[k].years[j];
        cell.eligible.push(s);
        if (when !== null && when <= end) cell.passed.push(s);
      });
    });
  });
  return { pathway: pw, steps: steps, counted: counted, unknown: unknown, skipped: skipped };
}

/* ---- summary export -------------------------------------------------------
 *
 * The tables above as one CSV a department can put in a report: counts and
 * shares, no names, no UINs. A count under SUMMARY_MIN is written "<10" and
 * its share left out, the usual rule for small cells: in a group of four,
 * a share is a person.
 */
var SUMMARY_MIN = 10;

function summaryCount(n) { return n < SUMMARY_MIN ? "<" + SUMMARY_MIN : String(n); }
function summaryShare(n, of) {
  return of < SUMMARY_MIN || n < SUMMARY_MIN && n > 0 ? "" : Math.round(n / of * 100) + "%";
}

function summaryCSV(parts) {
  var lines = [["Table", "Group", "Measure", "Students", "Of", "Share"]];
  function add(table, group, measure, n, of) {
    lines.push([table, group, measure, summaryCount(n), of == null ? "" : summaryCount(of),
                of == null ? "" : summaryShare(n, of)]);
  }
  if (parts.outcomes) {
    var o = parts.outcomes;
    o.rows.concat([o.all]).forEach(function (r) {
      r.years.forEach(function (cell) {
        var of = cell.reached.length;
        if (!of) return;
        OUT_ORDER.forEach(function (st) {
          add("Outcomes (" + o.major + ")", r.label, "After " + cell.years + " yr: " + st,
              (cell.by[st] || []).length, of);
        });
      });
    });
  }
  (parts.gateways || []).forEach(function (g) {
    var n = g.took.length;
    add("Gateway " + g.course, "", "Finished an attempt", n, null);
    add("Gateway " + g.course, "", "DFW on the first attempt", g.first.dfw.length, n);
    add("Gateway " + g.course, "", "Took it more than once", g.repeated.length, n);
    add("Gateway " + g.course, "", "Passed in the end", g.passed.length, n);
    var d = g.first.dfw.length;
    add("Gateway " + g.course, "After a first-attempt DFW", "Took it again", g.afterDfw.retook.length, d);
    add("Gateway " + g.course, "After a first-attempt DFW", "Passed on a later attempt", g.afterDfw.passedLater.length, d);
    add("Gateway " + g.course, "After a first-attempt DFW", "Registered for nothing after", g.afterDfw.left.length, d);
  });
  if (parts.pair) {
    var p = parts.pair;
    p.rows.forEach(function (r) {
      PAIR_COLS.forEach(function (c) {
        add(p.from + " to " + p.to, "Grade " + r.grade + " in " + p.from, p.to + ": " + c, r[c].length, r.n);
      });
    });
  }
  (parts.milestones || []).forEach(function (m) {
    m.steps.forEach(function (st) {
      st.years.forEach(function (cell) {
        if (!cell.eligible.length) return;
        add("Milestones " + m.pathway.name, st.name, "Passed by end of year " + cell.years,
            cell.passed.length, cell.eligible.length);
      });
    });
  });
  return lines.map(function (r) { return r.map(csvField).join(","); }).join("\r\n") + "\r\n";
}
