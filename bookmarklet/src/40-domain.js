/* ---- What the data means --------------------------------------------------
 *
 * The arithmetic behind the views: which majors earn a colour, what a set of
 * grades adds up to, and when a group of students is collectively in class.
 * No DOM, no fetching — the screen and the printed sheet both call in here so
 * they cannot drift apart.
 */

function autoCategories(students) {
  var counts = {};
  students.forEach(function (s) {
    (s.majors || []).forEach(function (m) { counts[m] = (counts[m] || 0) + 1; });
  });
  var ranked = Object.keys(counts).sort(function (a, b) {
    return counts[b] - counts[a] || a.localeCompare(b);
  });
  var cats = {};
  ranked.slice(0, MAX_CATEGORIES).forEach(function (m, i) {
    cats[m] = { label: m, color: CAT[i % CAT.length] };
  });
  return cats;
}

function categoryFor(majors, cats) {
  for (var i = 0; i < (majors || []).length; i++) if (cats[majors[i]]) return cats[majors[i]];
  return { label: "Other", color: OTHER_COLOR };
}

/* Consecutive terms with the same major, as one run each, oldest first —
 * Biology from Summer 2025 to Summer 2025, then Physics from Spring 2026 on.
 * A term Banner did not answer for neither breaks a run nor starts one: a gap
 * in the data is not a change of major. */
function majorRuns(rows) {
  var runs = [];
  (rows || []).forEach(function (r) {
    if (!r || !r.major) return;
    var last = runs[runs.length - 1];
    if (last && last.major === r.major) { last.to = r.label; last.terms++; return; }
    runs.push({ major: r.major, from: r.label, to: r.label, terms: 1 });
  });
  return runs;
}

/* A GPA from the letter grades on the transcript.
 *
 * Blind to repeats, grade forgiveness and transfer credit, so it can disagree
 * with the registrar's number — the views that show it say so. Banner's
 * official GPA is on the student self-service host, a different origin this
 * page cannot read. */
var POINTS = { "A+": 4, A: 4, "A-": 3.7, "B+": 3.3, B: 3, "B-": 2.7, "C+": 2.3, C: 2,
               "C-": 1.7, "D+": 1.3, D: 1, "D-": 0.7, F: 0 };

// A grade as Banner sends it, which may be null or padded, as "B+" or "".
/* Banner sends NOACCESS (spelled NOACESS too) in place of a grade not yet
 * given, or not for this user to see. It is no grade, and is shown as none. */
function noGrade(g) { return /^\s*NO\s*ACC?ESS\s*$/i.test(g == null ? "" : String(g)); }
function gradeText(g) { return g == null || noGrade(g) ? "" : String(g).trim().toUpperCase(); }

/* A student's grade in the class on screen, from its class list: the final
 * once there is one, otherwise the midterm, otherwise null. */
function classGrade(s) {
  var fin = s.classFinal || "", mid = s.classMidterm || "";
  return fin ? { grade: fin, final: true } : mid ? { grade: mid, final: false } : null;
}

/* For sorting by grade: A+ first, down to F, then WF, then the other
 * withdrawals, then anything off the scale (a pass, an incomplete); no grade
 * is -Infinity. A WF is a withdrawal while failing, so it sits between the
 * F it nearly was and a plain W. */
function gradeRank(g) {
  if (!g) return -Infinity;
  if (g.grade in POINTS) return POINTS[g.grade] + (g.grade === "A+" ? 0.1 : 0);
  if (g.grade === "WF") return -0.5;
  return /^W/.test(g.grade) ? -1 : -2;
}

/* The course a group is named after, as "PHYS 231", or null: a group called
 * "PHYS 231" or "phys231 lab crew" is about that class. */
function courseInName(name) {
  var m = /\b([A-Za-z]{2,4})\s*-?\s*(\d{3}[A-Za-z]?)\b/.exec(String(name || ""));
  return m ? m[1].toUpperCase() + " " + m[2].toUpperCase() : null;
}

function courseKey(c) { return String(c || "").replace(/\s+/g, "").toUpperCase(); }

/* A student's grade in a course, from their registration history, as
 * classGrade gives it with the term it was earned in: {grade, final, term,
 * termCode}, or null. The attempt in `inTerm` if one is named (a group called
 * "PHYS 231 Fall 2025"), otherwise the latest by the term shown, so a repeat
 * shows the grade that stands. Within a term a graded row beats a withdrawn
 * one: a student who changed sections has both. */
function courseGrade(s, course, termCode, inTerm) {
  var best = courseAttempt(s, course, termCode, inTerm);
  if (!best || !best.g) return null;
  best.g.term = best.term;
  best.g.termCode = best.termCode;
  return best.g;
}

// The term code of the attempt courseGrade would read, graded yet or not.
function courseTerm(s, course, termCode, inTerm) {
  var best = courseAttempt(s, course, termCode, inTerm);
  return best ? best.termCode : null;
}

function courseAttempt(s, course, termCode, inTerm) {
  var want = courseKey(course), shown = termOfCode(termCode), best = null;
  var limit = shown ? termNumber(shown) : Infinity;
  (s.history || []).forEach(function (c) {
    var t = termOfCode(c.termCode);
    if (!t || courseKey(c.course) !== want) return;
    var n = termNumber(t);
    if (inTerm ? t.season !== inTerm.season || t.year !== inTerm.year : n > limit) return;
    var fin = gradeText(c.final), mid = gradeText(c.midterm);
    var g = fin ? { grade: fin, final: true } : mid ? { grade: mid, final: false } : null;
    var rank = n * 10 + (g ? (isWithdrawn(c) ? 1 : 2) : 0);
    if (best && best.rank >= rank) return;
    best = { rank: rank, g: g, term: t.season + " " + t.year, termCode: String(c.termCode) };
  });
  return best;
}

/* How a course's grades fell, for the students given. gradeOf is classGrade
 * or a courseGrade: {grade, final} or null. Final grades if anybody has one,
 * and then a midterm doesn't count, because half a class with finals and
 * half with midterms is two distributions, not one. Otherwise, midterms.
 *
 * {final, rows: [{grade, bar, students}], graded, ungraded: [s], mean,
 * meanOf, dfw}. Rows run A+ down to F, then WF and the other withdrawals,
 * then anything off the scale. A to F are always there, so a grade nobody
 * got shows as a gap. The mean is over letter grades, on gpaOf's points.
 * DFW counts D, F and every withdrawal, the usual measure of how many didn't
 * get through. */
function gradeDistribution(students, gradeOf) {
  var got = students.map(function (s) { return { s: s, g: gradeOf(s) }; });
  var final = got.some(function (x) { return x.g && x.g.final; });
  var rows = {}, ungraded = [], pts = 0, nPts = 0, dfw = 0;
  ["A", "B", "C", "D", "F"].forEach(function (g) { rows[g] = { grade: g, bar: g, students: [] }; });
  got.forEach(function (x) {
    if (!x.g || !x.g.final !== !final) { ungraded.push(x.s); return; }
    var g = x.g.grade, bar = gradeBar({ final: g });
    (rows[g] = rows[g] || { grade: g, bar: bar, students: [] }).students.push(x.s);
    if (g in POINTS) { pts += POINTS[g]; nPts++; }
    if (bar === "D" || bar === "F" || bar === "W") dfw++;
  });
  var list = Object.keys(rows).map(function (k) { return rows[k]; }).sort(function (a, b) {
    var x = gradeRank({ grade: a.grade }), y = gradeRank({ grade: b.grade });
    return x === y ? a.grade.localeCompare(b.grade) : y - x;
  });
  return { final: final, rows: list, graded: students.length - ungraded.length, ungraded: ungraded,
           mean: nPts ? pts / nPts : null, meanOf: nPts, dfw: dfw };
}

function gpaOf(courses) {
  var p = 0, h = 0;
  (courses || []).forEach(function (c) {
    var g = String(c.final || "").trim().toUpperCase(), cr = parseFloat(c.credits);
    if (!(g in POINTS) || !isFinite(cr)) return;
    p += POINTS[g] * cr; h += cr;
  });
  return h ? { gpa: p / h, hours: h } : null;
}

/* Students with at least one meeting time this term. Everyone else is left out
 * of the free-time picture entirely rather than counted as free all week —
 * "no schedule on file" and "free" are not the same claim, and treating them
 * alike would quietly inflate every window. Both the pane and the printed
 * sheet name who was dropped. */
function withMeetings(students, termCode) {
  return students.filter(function (s) {
    return (s.history || []).some(function (c) {
      return c.termCode === termCode && (c.meetings || []).length;
    });
  });
}

/* For each day and half-hour slot, the indices of the students who are in a
 * class. Indices rather than students so the callers can name them. */
function busyMap(students, termCode, nDays) {
  var g = [], d, s;
  for (d = 0; d < nDays; d++) { g[d] = []; for (s = 0; s < N_SLOTS; s++) g[d][s] = []; }
  students.forEach(function (stu, si) {
    (stu.history || []).forEach(function (c) {
      if (c.termCode !== termCode) return;
      (c.meetings || []).forEach(function (m) {
        var b = mins(m.begin), e = mins(m.end);
        if (b == null || e == null) return;
        m.days.forEach(function (on, dd) {
          if (!on || dd >= nDays) return;
          for (var ss = 0; ss < N_SLOTS; ss++) {
            var s0 = DAY_START + ss * SLOT;
            if (s0 < e && s0 + SLOT > b && g[dd][ss].indexOf(si) < 0) g[dd][ss].push(si);
          }
        });
      });
    });
  });
  return g;
}

/* Which step of the ramp a slot earns. Everybody-free gets the darkest step to
 * itself, so "all of them" is distinguishable at a glance from "all but one" —
 * which is the difference between scheduling a meeting and not. */
function rampStep(free, total) {
  if (free === total) return RAMP.length - 1;
  return Math.max(0, Math.min(RAMP.length - 2,
    Math.floor(free / total * (RAMP.length - 1))));
}

/* ---- Filters ---------------------------------------------------------------
 *
 * What a roster can be narrowed by. Each field turns a student into the
 * values they hold for it; ticking values keeps whoever holds any of them,
 * and the fields combine with "and". An exclude field turns that round: it
 * keeps whoever holds none of the ticked values, which is how "has never
 * taken PHYS 232" is asked. That is the shape of every question so
 * far: admitted in 2024–25, in the fall, and taking PHYS 232 this term.
 *
 * A student with nothing known for a field holds "Unknown" rather than
 * nothing, so they can be kept or dropped like anyone else instead of
 * vanishing the moment any filter is ticked.
 */

/* The academic year an admit term falls in: Fall, then Spring and Summer of
 * the next calendar year, the way a university counts a class year. Fall 2024
 * and Summer 2025 are both 2024–25; Summer 2024 is 2023–24. */
function academicYear(admit) {
  var t = parseTerm(admit);
  if (!t) return null;
  var y = t.season === "Fall" ? t.year : t.year - 1;
  return y + "–" + String(y + 1).slice(2);
}

/* A dropped or withdrawn registration is still a row in the history: a W or
 * WF grade, or a status saying so. The planner hands it over as withdrawn
 * rather than in progress. */
function isWithdrawn(c) {
  return /^W/.test(String(c.final || "").trim().toUpperCase()) ||
         /withdraw|drop/i.test(String(c.status || ""));
}

var UNKNOWN = "Unknown";
var NOT_REGISTERED = "Not registered";
var NO_RECORD = "Couldn't load";
// Calendar order within a year, for putting admit terms in time order.
var FILTER_SEASONS = { Spring: 0, Summer: 1, Fall: 2 };

/* The admit term as one value, "Fall 2024": the term a cohort is named by.
 * Through parseTerm, so Banner's spellings of it land on one value. */
function admitTerm(admit) {
  var t = parseTerm(admit);
  return t ? t.season + " " + t.year : null;
}

/* The season and year a term code stands for. The first four digits are the
 * academic year and the fifth the season, 1 Fall, 2 Spring, 3 Summer, so
 * 202620 is Spring 2027 (ENDPOINTS.md). A part-of-term such as 202617 lands
 * on its season. */
function termOfCode(code) {
  var m = /^(\d{4})([123])/.exec(String(code || ""));
  if (!m) return null;
  return m[2] === "1" ? { season: "Fall", year: +m[1] }
    : { season: m[2] === "2" ? "Spring" : "Summer", year: +m[1] + 1 };
}

/* How long a student has been here: the terms between the one they were
 * admitted in and the one shown, summers counted, so three to a year.
 * Admitted in Fall 2025, that is 0 in that fall, 2 in the summer after it
 * and 3 the next fall. Under three is a first year, under six a second.
 *
 * Counted on the calendar from the admit term, not from the terms a student
 * registered in: most skip the summer, and a count of registrations would
 * leave them a term short of their year, every year. The admit term is on
 * every roster row too, so this needs no registration history. It is the
 * admit term of the curriculum Banner reports for the student now.
 *
 * Null where either term is unknown, or the student was admitted after the
 * term shown. */
var TERMS_A_YEAR = 3;
function termNumber(t) { return t.year * TERMS_A_YEAR + FILTER_SEASONS[t.season]; }
function semestersHere(admit, termCode) {
  var a = parseTerm(admit), t = termOfCode(termCode);
  if (!a || !t) return null;
  var n = termNumber(t) - termNumber(a);
  return n < 0 ? null : n;
}
/* Where a student's time here is counted from. The admit term, where there
 * is one; Banner gives it through curriculum, and that only for a student in
 * a section you teach. Otherwise the first fall, spring or summer on their
 * registration record, which is the admit term for most students. A student
 * who took a course here before being admitted counts from that course. */
function startTerm(s) {
  if (s.admit) return s.admit;
  var first = null;
  (s.history || []).forEach(function (c) {
    var t = termOfCode(c.termCode);
    if (t && (!first || termNumber(t) < termNumber(first))) first = t;
  });
  return first ? first.season + " " + first.year : "";
}

function yearHere(semesters) {
  return semesters == null ? null : Math.floor(semesters / TERMS_A_YEAR) + 1;
}
// "Year 3", where a number alone would not say what it counts.
function yearLabel(y) { return "Year " + y; }

/* history: the field needs each student's registration history, which a
 * roster does not carry; the view fetches it the first time it is asked. */
var FILTER_FIELDS = [
  /* Every major, a double major's second included, so ticking Physics keeps
   * someone whose Physics is the secondary curriculum. "—" is the placeholder
   * a group member carries until a lookup answers, which is not a major. */
  { key: "major", label: "Major",
    values: function (s) {
      var seen = {}, out = [];
      (s.majors || []).forEach(function (m) {
        if (!m || m === "—" || seen[m]) return;
        seen[m] = 1;
        out.push(m);
      });
      return out.length ? out : [UNKNOWN];
    },
    order: function (a, b) { return a.localeCompare(b); } },
  { key: "year", label: "Matriculated",
    values: function (s) { return [academicYear(s.admit) || UNKNOWN]; },
    order: function (a, b) { return b.localeCompare(a); } },
  // Newest first, like the years above it.
  { key: "admit", label: "Admit term",
    values: function (s) { return [admitTerm(s.admit) || UNKNOWN]; },
    order: function (a, b) {
      var x = parseTerm(a), y = parseTerm(b);
      return y.year - x.year || FILTER_SEASONS[y.season] - FILTER_SEASONS[x.season];
    } },
  /* First years, second years: how faculty name a cohort, where Matriculated
   * names it by the calendar. It moves with the term shown. */
  { key: "here", label: "Year here",
    hint: "Counted from the admit term to the term shown, three terms to a " +
          "year with the summer: under 3 terms here is year 1, under 6 is year 2.",
    values: function (s, termCode) {
      var y = yearHere(semestersHere(startTerm(s), termCode));
      return [y ? yearLabel(y) : UNKNOWN];
    },
    // By the number, so Year 10 follows Year 9, and Unknown goes last.
    order: function (a, b) {
      var x = parseInt(a.replace(/\D/g, ""), 10), y = parseInt(b.replace(/\D/g, ""), 10);
      return (isNaN(x) ? 1e9 : x) - (isNaN(y) ? 1e9 : y);
    } },
  /* The academic year a student entered in, read off the registration
   * history (entryIndex in 48-outcomes): their first fall or spring. Unlike
   * Matriculated it needs no admit term, which a group member never has. */
  { key: "entered", label: "Entered", history: true,
    hint: "The academic year of each student's first fall or spring on their registration " +
          "history. A summer start counts from the fall after it.",
    values: function (s) {
      if (!s.history) return s.historyError ? [NO_RECORD] : [];
      return [entryYear(entryIndex(s)) || UNKNOWN];
    },
    order: function (a, b) { return b.localeCompare(a); } },
  /* Withdrawals count. A W or WF is still a registration in that class, and
   * who withdrew is often the reason for asking: leaving them out made a
   * student who withdrew look as though they had never enrolled. */
  { key: "course", label: "Registered in", history: true,
    values: function (s, termCode) {
      if (!s.history) return s.historyError ? [NO_RECORD] : [];
      var seen = {}, out = [];
      s.history.forEach(function (c) {
        if (c.termCode !== termCode || !c.course || seen[c.course]) return;
        seen[c.course] = 1;
        out.push(c.course);
      });
      return out.length ? out.sort() : [NOT_REGISTERED];
    },
    order: function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); } },
  /* The whole history, every term, for the courses a student has not taken:
   * who still needs the prerequisite, who has never had the lab. A W or WF is
   * in the history, so it counts as registered, as it does above. */
  { key: "never", label: "Never registered for", history: true, exclude: true,
    hint: "Keeps students whose registration history, in any term, has none of " +
          "the ticked courses. A W or WF counts as registered.",
    values: function (s) {
      if (!s.history) return s.historyError ? [NO_RECORD] : [];
      var seen = {}, out = [];
      s.history.forEach(function (c) {
        if (!c.course || seen[c.course]) return;
        seen[c.course] = 1;
        out.push(c.course);
      });
      return out.sort();
    },
    order: function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); } }
];

function filterField(key) {
  return filterFields().filter(function (f) { return f.key === key; })[0];
}

// Unknown and its kin sort last, whatever the field's own order.
var FILTER_TAIL = [NOT_REGISTERED, NO_RECORD, UNKNOWN];

/* The values a field takes across a set of students, each with how many hold
 * it, in the field's order. */
function filterOptions(students, field, termCode) {
  var n = {};
  students.forEach(function (s) {
    field.values(s, termCode).forEach(function (v) { n[v] = (n[v] || 0) + 1; });
  });
  return Object.keys(n).sort(function (a, b) {
    var ta = FILTER_TAIL.indexOf(a), tb = FILTER_TAIL.indexOf(b);
    if (ta > -1 || tb > -1) return ta - tb;
    return field.order(a, b);
  }).map(function (v) { return { value: v, n: n[v] }; });
}

/* filter is {fieldKey: {value: true}}; a field with nothing ticked is no
 * filter. Nor is one that no longer exists: a pathway renamed or deleted in
 * Settings while its filter was on. */
function filterActive(filter) {
  return Object.keys(filter || {}).filter(function (k) {
    return Object.keys(filter[k]).length > 0 && !!filterField(k);
  });
}

function passesFilters(s, filter, termCode) {
  return filterActive(filter).every(function (k) {
    var f = filterField(k);
    var has = f.values(s, termCode).some(function (v) { return filter[k][v]; });
    return f.exclude ? !has : has;
  });
}

/* ---- Grades and enrolment, by course and semester --------------------------
 *
 * For the charts: every registration a set of students has in a few
 * courses, counted by course and by semester. It reads only registration
 * histories, so it works for any set of students, and it knows nothing about
 * anybody outside the set: "enrolment" here is how many of the students shown
 * took the course, not how many seats it filled.
 */

/* The bars of a grade histogram, in the order drawn. Plus and minus fold
 * into the letter. W is every withdrawal, WF with it, as isWithdrawn has it.
 * Other is a grade off the A to F scale: a pass, an incomplete, an audit. */
var GRADE_BARS = ["A", "B", "C", "D", "F", "W", "Other"];

// Which bar a registration belongs in, or null while it has no grade.
function gradeBar(c) {
  if (isWithdrawn(c)) return "W";
  var g = String(c.final || "").trim().toUpperCase();
  if (!g) return null;
  return g in POINTS ? g.charAt(0) : "Other";
}

/* The semester a registration counts under. An eight-week session is a
 * part of its semester and is counted with it; a term whose code says
 * nothing about its season stands on its own, under Banner's name for it. */
function semesterOf(c) {
  var t = termOfCode(c.termCode);
  if (!t) return { key: String(c.termCode || c.term || ""), label: c.term || String(c.termCode || "") };
  return { key: String(c.termCode).slice(0, 5) + "0", label: t.season + " " + t.year };
}

/* A student who changed sections has two rows for one course in one
 * semester. They took it once, so one row counts: a grade over no grade yet,
 * and either over a withdrawal. */
function registrationRank(c) {
  var b = gradeBar(c);
  return b === "W" ? 0 : b ? 2 : 1;
}

function tallyCell() { return { n: 0, students: [], bars: {}, pending: [], points: 0, graded: 0 }; }
function tallyAdd(cell, s, c) {
  var b = gradeBar(c), g = String(c.final || "").trim().toUpperCase();
  cell.n++;
  cell.students.push(s);
  if (!b) { cell.pending.push(s); return; }
  (cell.bars[b] = cell.bars[b] || []).push({ s: s, grade: g || "W" });
  if (g in POINTS) { cell.points += POINTS[g]; cell.graded++; }
}

/* {semesters: [{key, label}], courses: [{course, title, cells, all}]}.
 * Semesters run oldest first and include only those somebody registered in.
 * A course nobody in the set has registered for is left out. A cell is
 * {n, students, bars: {A: [{s, grade}]…}, pending, points, graded}: points
 * over graded is the mean grade, on the letters gpaOf counts. */
function courseTally(students, courses) {
  var want = {}, best = {}, titles = {};
  courses.forEach(function (k) { want[k] = 1; });
  students.forEach(function (s) {
    (s.history || []).forEach(function (c) {
      if (!want[c.course]) return;
      // From any row, not only the ones kept: the row that carries the
      // title may be the one a later row replaces.
      if (c.title && !titles[c.course]) titles[c.course] = c.title;
      var sem = semesterOf(c), k = c.course + "\n" + sem.key + "\n" + s.key;
      if (!best[k] || registrationRank(c) > registrationRank(best[k].c))
        best[k] = { s: s, c: c, sem: sem };
    });
  });
  var sems = {}, byCourse = {};
  Object.keys(best).forEach(function (k) {
    var r = best[k], row = byCourse[r.c.course];
    if (!row) row = byCourse[r.c.course] = { course: r.c.course, title: titles[r.c.course] || "",
                                             cells: {}, all: tallyCell() };
    sems[r.sem.key] = r.sem.label;
    tallyAdd(row.cells[r.sem.key] = row.cells[r.sem.key] || tallyCell(), r.s, r.c);
    tallyAdd(row.all, r.s, r.c);
  });
  return {
    semesters: Object.keys(sems).sort(function (a, b) {
      return isFinite(a) && isFinite(b) ? a - b : a.localeCompare(b);
    }).map(function (k) { return { key: k, label: sems[k] }; }),
    courses: courses.filter(function (k) { return byCourse[k]; })
      .map(function (k) { return byCourse[k]; })
  };
}

/* Every course the students have registered for, with how many of them have:
 * what there is to chart. The "never registered for" filter already lists
 * exactly this, so it is read off that. */
function coursesTaken(students) {
  return filterOptions(students, filterField("never")).filter(function (o) {
    return FILTER_TAIL.indexOf(o.value) < 0;
  });
}

/* How many students have been here how long, for a chart: a bar for every
 * year, or every semester, from the least anybody has to the most, the empty
 * ones between included, because a missing cohort is part of the picture.
 * By semester the run is padded out to whole years, so the bars can be
 * bracketed three at a time. unknown is whoever has no count: see
 * semestersHere. */
function hereTally(students, termCode, byYear) {
  var at = {}, lo = Infinity, hi = -Infinity, unknown = [], bars = [];
  students.forEach(function (s) {
    var n = semestersHere(startTerm(s), termCode);
    if (n == null) { unknown.push(s); return; }
    var v = byYear ? yearHere(n) : n;
    (at[v] = at[v] || []).push(s);
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  });
  if (!byYear && hi >= lo) {
    lo -= lo % TERMS_A_YEAR;
    hi += TERMS_A_YEAR - 1 - hi % TERMS_A_YEAR;
  }
  for (var v = lo; v <= hi; v++) bars.push({ value: v, students: at[v] || [] });
  return { bars: bars, unknown: unknown };
}

/* ---- how a group carries on ------------------------------------------------
 *
 * Counted from each student's own start, so a group that began over several
 * years compares like with like: semester 3 is each one's third, whenever it
 * fell.
 *
 * Only fall and spring are steps. Most students skip the summer, and a
 * summer step would read as half the group leaving every year.
 *
 * The start is the first fall or spring a student registered in and did not
 * withdraw from, read off the registration history. Not the admit term: that
 * is the admit term of the curriculum Banner reports now (see semestersHere),
 * which a change of major can move, and retention is about registering.
 */
function regularIndex(t) {
  return !t || t.season === "Summer" ? null : t.year * 2 + (t.season === "Fall" ? 1 : 0);
}

/* The last fall or spring there is to count by the term shown: itself, or
 * for a summer the spring before it. */
function lastRegular(termCode) {
  var t = termOfCode(termCode);
  return !t ? null : t.season === "Summer" ? t.year * 2 : regularIndex(t);
}

// The falls and springs a student registered in and stayed, as a set.
function regularTermsOf(s) {
  var on = {};
  (s.history || []).forEach(function (c) {
    if (isWithdrawn(c)) return;
    var i = regularIndex(termOfCode(c.termCode));
    if (i != null) on[i] = true;
  });
  return on;
}

function firstOf(set) {
  var lo = null;
  Object.keys(set).forEach(function (k) { if (lo === null || +k < lo) lo = +k; });
  return lo;
}

/* The first fall or spring after a term: for a summer, the fall that follows. */
function nextRegular(t) { return t.season === "Summer" ? t.year * 2 + 1 : regularIndex(t) + 1; }

/* Retention: for each semester counted, the students who have had that many
 * (eligible), and which of them registered in it (enrolled) or did not
 * (away); notYet is the rest of the group, who have not had that many yet.
 * start is how many are counted at all, the number the chart takes its
 * shares of. A student who misses one and comes back is away for that one
 * only. unknown is whoever there is nothing to count from for.
 *
 * Counted in one of two ways. With anchorOf, a function giving the term
 * code of a course each student took, it counts the falls and springs after
 * that term: how many of a class came back, which is what a course's effect
 * on retention would show in. A student whose course is in the term counted
 * to has had none yet. Without it, from each student's own first fall or
 * spring, so a group that started over several years compares like with
 * like; that first semester is everyone, by definition.
 *
 * Counted up to termCode. Where every student counts from the same semester,
 * each step carries its term's name (st.term).
 *
 * The history cannot tell a graduate from someone who left: both stop
 * registering. */
function retentionTally(students, termCode, anchorOf) {
  var last = lastRegular(termCode), steps = [], unknown = [], known = [], starts = {};
  students.forEach(function (s) {
    var on = s.history ? regularTermsOf(s) : {}, start = null;
    if (!anchorOf) start = firstOf(on);
    else if (s.history) {
      var a = termOfCode(anchorOf(s));
      start = a ? nextRegular(a) : null;
    }
    // A course in the term counted to has had nothing after it yet, but it
    // still counts in the class; a start after that is nothing to go on.
    if (start === null || last === null || start > last + (anchorOf ? 1 : 0)) { unknown.push(s); return; }
    known.push(s);
    starts[start] = true;
    for (var i = start; i <= last; i++) {
      var st = steps[i - start] || (steps[i - start] =
        { step: i - start + 1, eligible: [], enrolled: [], away: [] });
      st.eligible.push(s);
      (on[i] ? st.enrolled : st.away).push(s);
    }
  });
  var one = Object.keys(starts).length === 1 ? +Object.keys(starts)[0] : null;
  steps.forEach(function (st) {
    st.notYet = known.filter(function (s) { return st.eligible.indexOf(s) < 0; });
    if (one !== null) st.term = columnLabel(one + st.step - 1);
  });
  return { steps: steps, unknown: unknown, start: known.length };
}

/* Cumulative GPA, semester by semester from each student's start, as
 * retentionTally counts them: [{step, points: [{s, gpa, hours}]}], lowest
 * GPA first. The GPA after a semester is gpaOf every grade up to its end, a
 * summer's included, so it carries gpaOf's blind spots (repeats, transfer
 * credit). A student counts in a step only if they have a grade in that
 * semester: one away, or with grades not yet in, would only repeat the
 * last figure. */
function gpaTrend(students, termCode) {
  var last = lastRegular(termCode), steps = [], unknown = [];
  students.forEach(function (s) {
    var on = s.history ? regularTermsOf(s) : {}, start = firstOf(on);
    if (start === null || last === null || start > last) { unknown.push(s); return; }
    var rows = (s.history || []).map(function (c) {
      var t = termOfCode(c.termCode);
      return { c: c, n: t ? termNumber(t) : null, i: regularIndex(t) };
    });
    for (var i = start; i <= last; i++) {
      var end = termNumber({ year: Math.floor(i / 2), season: i % 2 ? "Fall" : "Spring" });
      var graded = rows.some(function (r) {
        return r.i === i && gradeText(r.c.final) in POINTS;
      });
      if (!graded) continue;
      var g = gpaOf(rows.filter(function (r) { return r.n !== null && r.n <= end; })
        .map(function (r) { return r.c; }));
      if (!g) continue;
      var st = steps[i - start] || (steps[i - start] = { step: i - start + 1, points: [] });
      st.points.push({ s: s, gpa: g.gpa, hours: g.hours });
    }
  });
  // A step nobody has a grade in yet is still a step on the axis.
  for (var k = 0; k < steps.length; k++) if (!steps[k]) steps[k] = { step: k + 1, points: [] };
  steps.forEach(function (st) { st.points.sort(function (a, b) { return a.gpa - b.gpa; }); });
  return { steps: steps, unknown: unknown };
}

// The q quantile of sorted numbers, between neighbours where it falls between.
function quantile(sorted, q) {
  if (!sorted.length) return null;
  var at = (sorted.length - 1) * q, lo = Math.floor(at);
  return lo + 1 < sorted.length ? sorted[lo] + (sorted[lo + 1] - sorted[lo]) * (at - lo) : sorted[lo];
}

/* ---- majors over time --------------------------------------------------
 *
 * A column for every fall and spring from the earliest start in the group to
 * the term shown, and each student's major in each from their first term on
 * record to their last. s.majorAt is {termCode: major or null}, one entry a
 * term on the record, summers included (loadMajorHistories asks Banner).
 *
 * A student's major in a column is the one Banner gave for the latest term
 * on their record by then. So a summer counts towards the fall after it
 * (Jane's summer in Biology shows in that fall's column), and a semester
 * away carries the major before it: a change of major is not a registration,
 * and retention is where gaps show. A term Banner named no major for carries
 * the one before, or before the first named one, that one.
 */
function columnOf(t) { return t.season === "Summer" ? t.year * 2 + 1 : regularIndex(t); }
function columnLabel(i) { return (i % 2 ? "Fall " : "Spring ") + Math.floor(i / 2); }
function columnEnd(i) { return termNumber({ year: Math.floor(i / 2), season: i % 2 ? "Fall" : "Spring" }); }

/* {columns: [{i, label}], majors: [names, most students first, OTHER_MAJORS
 *  last], nodes: [{major: [students]}] a column, links: [{col, from, to,
 *  students}] from column col to the next, unknown: [students]}. The `limit`
 * majors held by the most students keep their names; the rest are one
 * OTHER_MAJORS. */
var OTHER_MAJORS = "Other majors";
function majorTimeline(students, termCode, limit) {
  var shown = termOfCode(termCode), last = lastRegular(termCode);
  var paths = [], unknown = [], held = {};
  students.forEach(function (s) {
    var terms = [];
    Object.keys(s.majorAt || {}).forEach(function (code) {
      var t = termOfCode(code);
      if (t && shown && termNumber(t) <= termNumber(shown))
        terms.push({ n: termNumber(t), col: columnOf(t), major: s.majorAt[code] });
    });
    terms.sort(function (x, y) { return x.n - y.n; });
    var named = terms.filter(function (t) { return t.major; });
    if (!named.length || last === null || terms[0].col > last) { unknown.push(s); return; }
    var from = terms[0].col, to = Math.min(terms[terms.length - 1].col, last);
    var cur = named[0].major, k = 0, steps = {};
    for (var i = from; i <= to; i++) {
      while (k < terms.length && terms[k].n <= columnEnd(i)) {
        if (terms[k].major) cur = terms[k].major;
        k++;
      }
      steps[i] = cur;
      (held[cur] = held[cur] || {})[s.key] = true;
    }
    paths.push({ s: s, from: from, to: to, steps: steps });
  });
  var count = {};
  Object.keys(held).forEach(function (m) { count[m] = Object.keys(held[m]).length; });
  var ranked = Object.keys(count).sort(function (x, y) { return count[y] - count[x] || x.localeCompare(y); });
  var keep = {};
  ranked.slice(0, ranked.length > limit ? limit - 1 : limit).forEach(function (m) { keep[m] = true; });
  function name(m) { return keep[m] ? m : OTHER_MAJORS; }
  var majors = ranked.filter(function (m) { return keep[m]; });
  if (majors.length < ranked.length) majors.push(OTHER_MAJORS);

  var lo = null, hi = null;
  paths.forEach(function (p) {
    if (lo === null || p.from < lo) lo = p.from;
    if (hi === null || p.to > hi) hi = p.to;
  });
  var columns = [], nodes = [], links = [];
  for (var c = lo; paths.length && c <= hi; c++) {
    columns.push({ i: c, label: columnLabel(c) });
    nodes.push({});
  }
  var byKey = {};
  paths.forEach(function (p) {
    for (var i = p.from; i <= p.to; i++) {
      var m = name(p.steps[i]), col = i - lo;
      (nodes[col][m] = nodes[col][m] || []).push(p.s);
      if (i === p.to) continue;
      var n = name(p.steps[i + 1]), key = col + "\n" + m + "\n" + n;
      var l = byKey[key];
      if (!l) links.push(l = byKey[key] = { col: col, from: m, to: n, students: [] });
      l.students.push(p.s);
    }
  });
  return { columns: columns, majors: majors, nodes: nodes, links: links, unknown: unknown };
}

// An axis top for a count: the count itself while small, then a round number.
function niceMax(n) {
  if (n <= 10) return Math.max(1, n);
  var step = Math.pow(10, Math.floor(Math.log(n) / Math.LN10)) / 2;
  return Math.ceil(n / step) * step;
}
