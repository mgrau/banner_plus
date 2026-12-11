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
function yearHere(semesters) {
  return semesters == null ? null : Math.floor(semesters / TERMS_A_YEAR) + 1;
}
function ordinal(n) {
  var t = n % 100;
  return n + (t > 10 && t < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
}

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
          "year with the summer: under 3 terms here is 1st year, under 6 is 2nd.",
    values: function (s, termCode) {
      var y = yearHere(semestersHere(s.admit, termCode));
      return [y ? ordinal(y) + " year" : UNKNOWN];
    },
    order: function (a, b) { return parseInt(a, 10) - parseInt(b, 10); } },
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
