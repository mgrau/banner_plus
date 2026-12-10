/* ---- Pathways -------------------------------------------------------------
 *
 * A pathway is a department's course sequence: a set of steps, each a course
 * or a set of interchangeable courses, with what has to come before each. The
 * question it answers is whether a student's registration for a term moves
 * them along it as fast as it could. Advising errors are rarely a wrong
 * course. They are a right course not taken: a student who passed Calculus I
 * and was not put in Physics I.
 *
 * Nothing about any department is in here. Pathways are text the advisor
 * types, kept in localStorage like groups, so a chemistry advisor's ladder is
 * as welcome as a physics one and a department shares one by pasting it:
 *
 *   pathway Physics majors
 *   grade C
 *   MATH 162M
 *   MATH 163 | MATH 166      after MATH 162M
 *   MATH 211                 after MATH 163
 *   PHYS 261 | PHYS 231?     after MATH 211 (same term)
 *
 * "|" separates interchangeable courses, "?" marks one that counts but is not
 * the one to steer a student to, and "after" lists a step's prerequisites,
 * comma-separated, each named by any of its courses. "(same term)" allows a
 * prerequisite taken alongside, as with an override. A prerequisite has to be
 * on an earlier line, which keeps a pathway free of cycles without having to
 * look for them.
 */

var PATHWAY_KEY = "banner_console_pathways";

function loadPathwayText() {
  try { return localStorage.getItem(PATHWAY_KEY) || ""; } catch (e) { return ""; }
}
function savePathwayText(t) {
  try {
    if (String(t || "").trim()) localStorage.setItem(PATHWAY_KEY, t);
    else localStorage.removeItem(PATHWAY_KEY);
  } catch (e) {}
}

/* A course code in its parts. Banner writes ODU's general-education courses
 * with a letter after the number, PHYS 261N or MATH 162M, and nobody types
 * them that way, so a code written without the letter matches any letter. */
function courseParts(code) {
  var m = /^([A-Za-z]{2,5})\s*(\d{3,4})([A-Za-z]{0,2})$/.exec(String(code || "").trim());
  return m ? { subj: m[1].toUpperCase(), num: m[2], suffix: m[3].toUpperCase() } : null;
}
function courseMatches(want, course) {
  var c = courseParts(course);
  return !!c && c.subj === want.subj && c.num === want.num &&
         (!want.suffix || want.suffix === c.suffix);
}

/* Text to pathways, with an error per line it could not read rather than a
 * refusal of the whole: the editor shows them beside what did parse. */
function parsePathways(text) {
  var out = [], errors = [], cur = null;
  function current() {
    if (!cur) { cur = { name: "Pathway", grade: "C", steps: [] }; out.push(cur); }
    return cur;
  }
  String(text || "").split(/\r?\n/).forEach(function (raw, i) {
    var line = raw.replace(/#.*$/, "").trim(), n = i + 1, m;
    if (!line) return;
    if ((m = /^pathway\s+(.+)$/i.exec(line))) {
      cur = { name: m[1].trim(), grade: "C", steps: [] };
      out.push(cur);
      return;
    }
    if ((m = /^grade\s+(\S+)$/i.exec(line))) {
      var g = m[1].toUpperCase();
      if (!(g in POINTS)) errors.push({ line: n, msg: "\"" + m[1] + "\" is not a letter grade" });
      else current().grade = g;
      return;
    }
    var p = current();
    var halves = line.split(/\s+after\s+/i);
    var codes = [], bad = null;
    halves[0].split("|").forEach(function (c) {
      c = c.trim();
      var preferred = !/\?$/.test(c);
      var parts = courseParts(c.replace(/\?$/, ""));
      if (!parts) { bad = bad || c; return; }
      parts.preferred = preferred;
      parts.code = c.replace(/\?$/, "").replace(/\s+/g, " ").toUpperCase();
      codes.push(parts);
    });
    if (bad !== null || !codes.length) {
      errors.push({ line: n, msg: "\"" + (bad || line) + "\" is not a course code" });
      return;
    }
    var after = [];
    (halves[1] ? halves[1].split(",") : []).forEach(function (ref) {
      var same = /\(\s*same\s+term\s*\)/i.test(ref);
      var name = ref.replace(/\(\s*same\s+term\s*\)/i, "").trim();
      var want = courseParts(name);
      var at = -1;
      if (want) p.steps.forEach(function (st, k) {
        if (at < 0 && st.codes.some(function (c) {
          return c.subj === want.subj && c.num === want.num;
        })) at = k;
      });
      if (at < 0) errors.push({ line: n, msg: "\"" + name + "\" is not on an earlier line" });
      else after.push({ step: at, same: same });
    });
    p.steps.push({ codes: codes, after: after, line: n });
  });
  out = out.filter(function (p) { return p.steps.length; });
  return { pathways: out, errors: errors };
}

/* Every course the console has seen, for the editor to suggest from. Banner
 * offers no course catalogue to faculty, so this is what there is: the
 * sections you teach and every course in every registration history loaded.
 * Kept between visits, because the history that showed you PHYS 262N last
 * week is not loaded today. Codes and titles only: nothing in it is about a
 * student. */
var COURSES_KEY = "banner_console_courses", COURSES_MAX = 3000;
var knownCourses = null;

function loadKnownCourses() {
  if (knownCourses) return knownCourses;
  try { knownCourses = JSON.parse(localStorage.getItem(COURSES_KEY)) || {}; }
  catch (e) { knownCourses = {}; }
  return knownCourses;
}

// [{code, title}]; a code already known keeps its title unless it had none.
function rememberCourses(list) {
  var known = loadKnownCourses(), changed = false;
  (list || []).forEach(function (c) {
    var p = courseParts(c.code);
    if (!p) return;
    var code = p.subj + " " + p.num + p.suffix;
    if (code in known && (known[code] || !c.title)) return;
    known[code] = c.title || "";
    changed = true;
  });
  if (!changed) return;
  var codes = Object.keys(known);
  if (codes.length > COURSES_MAX) codes.slice(0, codes.length - COURSES_MAX)
    .forEach(function (k) { delete known[k]; });
  try { localStorage.setItem(COURSES_KEY, JSON.stringify(known)); } catch (e) {}
}

/* Courses for what is being typed: a code from its start ("phys 26",
 * "PHYS261") or, for a word of three letters or more, a title containing it
 * ("calc"). Codes first, in course order. */
function suggestCourses(typed, max) {
  var q = String(typed || "").toUpperCase().replace(/\s+/g, "");
  if (q.length < 2) return [];
  var word = /^[A-Z]{3,}$/.test(q) ? q.toLowerCase() : null;
  var known = loadKnownCourses(), byCode = [], byTitle = [];
  Object.keys(known).forEach(function (code) {
    if (code.replace(/\s+/g, "").indexOf(q) === 0) byCode.push(code);
    else if (word && known[code].toLowerCase().indexOf(word) > -1) byTitle.push(code);
  });
  function order(a, b) { return a.localeCompare(b, undefined, { numeric: true }); }
  return byCode.sort(order).concat(byTitle.sort(order)).slice(0, max || 8)
    .map(function (code) { return { code: code, title: known[code] }; });
}

var pathwayCache = { text: null, list: [] };
function pathways() {
  var t = loadPathwayText();
  if (t !== pathwayCache.text) pathwayCache = { text: t, list: parsePathways(t).pathways };
  return pathwayCache.list;
}

// What a step is called: its preferred courses, which is what to steer to.
function stepName(st) {
  var pref = st.codes.filter(function (c) { return c.preferred; });
  return (pref.length ? pref : st.codes).map(function (c) { return c.code; }).join(" / ");
}

/* Pass, fail, or not graded yet. P, S and CR pass; a letter passes at the
 * pathway's grade or above. Anything else Banner prints there (an I, an NR)
 * is not a pass, which errs towards a student being shown as behind: the
 * failure worth avoiding is a missed student, not a second look. */
function gradeOutcome(c, min) {
  if (isWithdrawn(c)) return "fail";
  var g = String(c.final || "").trim().toUpperCase();
  if (!g) return "pending";
  if (g === "P" || g === "S" || g === "CR") return "pass";
  if (g in POINTS) return POINTS[g] >= POINTS[min] ? "pass" : "fail";
  return "fail";
}

/* Base statuses, worst first, then flags. A student has exactly one base
 * status and any of the flags. */
var PW_OFF = "Off track", PW_BEHIND = "Behind", PW_ON = "On track", PW_DONE = "Complete";
var PW_NOTPREF = "Not preferred", PW_RETAKE = "Retaking", PW_EARLY = "Could add (same term)";
var PW_ORDER = [PW_OFF, PW_BEHIND, PW_NOTPREF, PW_RETAKE, PW_EARLY, PW_ON, PW_DONE];

/* Where a student stands on a pathway in a term, from their history.
 *
 * Earlier terms with no grade yet count as passed. Advising for Spring happens
 * in October, and a student in Calculus I then is expected to be in Physics I
 * in Spring. Judging them on a grade that does not exist yet would put every
 * one of them behind.
 *
 * Passing or being registered for a step counts as having its prerequisites.
 * That is placement (a student who started in Calculus I never took
 * precalculus) and AP or transfer credit, neither of which is a row in the
 * registration history.
 *
 * Behind is a step whose prerequisites are passed and which the student is not
 * taking. A step with no prerequisites never makes a student behind: where
 * they start is placement, which the history cannot see. */
function pathwayStatus(pw, history, termCode) {
  var steps = pw.steps, n = steps.length;
  var passed = [], now = [], nowCodes = [], tried = [], done = [];
  for (var i = 0; i < n; i++) { passed[i] = now[i] = tried[i] = done[i] = false; nowCodes[i] = []; }
  (history || []).forEach(function (c) {
    if (!c.course || !c.termCode || c.termCode > termCode) return;
    steps.forEach(function (st, k) {
      var hit = st.codes.filter(function (w) { return courseMatches(w, c.course); })[0];
      if (!hit) return;
      if (c.termCode === termCode) {
        if (!isWithdrawn(c)) { now[k] = true; nowCodes[k].push(hit); }
        return;
      }
      var o = gradeOutcome(c, pw.grade);
      if (o === "fail") tried[k] = true;
      else passed[k] = true;
    });
  });
  function imply(k) {
    steps[k].after.forEach(function (a) {
      // Taken alongside is not taken before: a same-term prerequisite the
      // student is registered for is satisfied without being done.
      if (a.same && now[a.step]) return;
      if (!done[a.step]) { done[a.step] = true; imply(a.step); }
    });
  }
  for (i = 0; i < n; i++) if (passed[i]) done[i] = true;
  for (i = 0; i < n; i++) if (done[i] || now[i]) imply(i);

  var behind = [], early = [], notPref = [], retake = [];
  steps.forEach(function (st, k) {
    if (now[k]) {
      if (tried[k] && !passed[k]) retake.push(st);
      if (!nowCodes[k].some(function (c) { return c.preferred; })) notPref.push(st);
      return;
    }
    if (done[k] || !st.after.length) return;
    var strict = st.after.every(function (a) { return done[a.step]; });
    var withNow = st.after.every(function (a) { return done[a.step] || (a.same && now[a.step]); });
    if (strict) behind.push(st);
    else if (withNow) early.push(st);
  });

  // The last line a student has reached, for ordering by progress.
  var reached = -1;
  for (i = 0; i < n; i++) if (done[i] || now[i]) reached = i;
  var used = {};
  steps.forEach(function (st) { st.after.forEach(function (a) { used[a.step] = 1; }); });
  var complete = steps.every(function (st, k) { return used[k] || done[k]; });
  var taking = now.some(Boolean);

  var base = complete ? PW_DONE : !taking ? PW_OFF : behind.length ? PW_BEHIND : PW_ON;
  var flags = [];
  if (!complete) {
    if (notPref.length) flags.push(PW_NOTPREF);
    if (retake.length) flags.push(PW_RETAKE);
    if (early.length) flags.push(PW_EARLY);
  }

  var notes = [];
  if (base === PW_OFF && reached < 0) notes.push("nothing on the pathway yet");
  else if (base === PW_OFF) notes.push("last reached " + stepName(steps[reached]));
  if (behind.length) notes.push("not in " + behind.map(stepName).join(", "));
  notPref.forEach(function (st) {
    notes.push("in " + nowCodes[steps.indexOf(st)].map(function (c) { return c.code; }).join(", ") +
               " rather than " + stepName(st));
  });
  retake.forEach(function (st) { notes.push("retaking " + stepName(st)); });
  early.forEach(function (st) { notes.push("could add " + stepName(st)); });
  var nowNames = steps.filter(function (st, k) { return now[k]; }).map(function (st) {
    return nowCodes[steps.indexOf(st)].map(function (c) { return c.code; }).join(", ");
  });

  return {
    statuses: [base].concat(flags), base: base, flags: flags,
    reached: reached, reachedName: reached < 0 ? "" : stepName(steps[reached]),
    taking: nowNames, notes: notes
  };
}

// One line for a table cell or a printed row: "Behind · not in PHYS 261".
function pathwaySummary(r) {
  return r.statuses.join(", ") + (r.notes.length ? " · " + r.notes.join("; ") : "");
}

// Worst first, then furthest along: the order a report and a sort want.
function pathwayCompare(a, b) {
  return PW_ORDER.indexOf(a.base) - PW_ORDER.indexOf(b.base) || b.reached - a.reached;
}

/* A pathway is a filter field like the others, one per pathway, after the
 * fixed ones. Its values are statuses, so "Off track" is one tick away, and
 * Print, Scheduling and New group then act on those students. */
function pathwayField(pw) {
  return { key: "pw:" + pw.name, label: pw.name, history: true, pathway: pw,
    hint: "Where each student stands in the term shown, from their registrations. " +
          "Earlier terms with no grade yet count as passed.",
    values: function (s, termCode) {
      if (!s.history) return s.historyError ? [NO_RECORD] : [];
      return pathwayStatus(pw, s.history, termCode).statuses;
    },
    order: function (a, b) { return PW_ORDER.indexOf(a) - PW_ORDER.indexOf(b); } };
}

function filterFields() {
  return FILTER_FIELDS.concat(pathways().map(pathwayField));
}
