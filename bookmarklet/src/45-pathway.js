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
 *   grade C
 *   MATH 162M
 *   MATH 163 | MATH 166
 *   MATH 211
 *   PHYS 261 | PHYS 231?     after MATH 211 (same term)
 *
 * Each line comes after the one above it, so a straight ladder needs nothing
 * more. "|" separates interchangeable courses, and "?" marks one that counts
 * but is not the one to steer a student to. "after" is for the lines that do
 * not simply follow the one above, where two sequences run side by side and
 * cross: it names a line's prerequisites, comma-separated, each by any of its
 * courses. "(same term)" allows a prerequisite taken alongside, as with an
 * override, and "after nothing" starts a second ladder. A prerequisite has
 * to be on an earlier line, which keeps a pathway free of cycles without
 * having to look for them.
 *
 * Two more marks make a whole degree fit, not only its ladder:
 *
 *   level Undergraduate
 *   major Physics | Physics Education
 *   CHEM 121N (any time)
 *
 * "level Undergraduate" limits it to undergraduates, so a graduate student
 * in the major's courses is not judged against the bachelor's ladder; see
 * levelOf. "major" limits a pathway to students in one of those majors, and "*"
 * stands for any run of characters: "major *phys*" takes in every major with
 * "phys" in its name, which is shorter than keeping a list of five degree
 * names in step with the registrar. Without "major",
 * a department's two degrees would each judge the other's students, and an
 * astrophysics student missing a course only the other degree requires is
 * not behind. "(any time)" is a required course with no right term: it
 * counts towards Complete and is flagged when failed, but never makes a
 * student behind, because a student eligible for chemistry, programming and
 * three physics courses at once cannot be in all of them. An any-time line
 * follows nothing unless it says "after", and is not "the line above" for
 * the next line, so a list of them at the bottom does not tie the ladder to
 * them.
 */

/* Saved as a list of named pathways, [{name, text, on}], each with its own
 * text. A pathway that is off stays saved but makes no filter, column or
 * report: an astrophysics ladder is not wanted on a chemistry roster. */
var PATHWAY_KEY = "banner_console_pathways";

function loadPathwayRaw() {
  try { return localStorage.getItem(PATHWAY_KEY) || ""; } catch (e) { return ""; }
}

function loadPathwayEntries(raw) {
  raw = raw == null ? loadPathwayRaw() : raw;
  if (!raw.trim()) return [];
  if (raw.charAt(0) !== "[") return splitPathwayText(raw);
  var list;
  try { list = JSON.parse(raw); } catch (e) { return []; }
  return (Array.isArray(list) ? list : []).filter(function (e) {
    return e && typeof e.name === "string" && typeof e.text === "string";
  }).map(function (e) { return { name: e.name, text: e.text, on: e.on !== false }; });
}

/* The first version kept every pathway in one text, each under a "pathway
 * Name" line. Read as separate pathways, so nothing typed then is lost. */
function splitPathwayText(raw) {
  var out = [], cur = null;
  raw.split(/\r?\n/).forEach(function (line) {
    var m = /^\s*pathway\s+(.+)$/i.exec(line);
    if (m) { cur = { name: m[1].trim(), text: "", on: true }; out.push(cur); return; }
    if (!cur) { cur = { name: "Pathway", text: "", on: true }; out.push(cur); }
    cur.text += (cur.text ? "\n" : "") + line;
  });
  return out.map(function (e) { e.text = e.text.trim(); return e; })
            .filter(function (e) { return e.text; });
}

function savePathwayEntries(list) {
  try {
    if (list.length) localStorage.setItem(PATHWAY_KEY, JSON.stringify(list));
    else localStorage.removeItem(PATHWAY_KEY);
  } catch (e) {}
}

// One saved pathway, read. Its name is in the list, not in its text.
function parsePathwayEntry(e) {
  var r = parsePathways(e.text, e.name);
  return { pathway: r.pathways[0] || null, errors: r.errors };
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
function parsePathways(text, name) {
  var out = [], errors = [], cur = null;
  function current() {
    if (!cur) { cur = { name: name || "Pathway", grade: "C", majors: null, steps: [] }; out.push(cur); }
    return cur;
  }
  String(text || "").split(/\r?\n/).forEach(function (raw, i) {
    var line = raw.replace(/#.*$/, "").trim(), n = i + 1, m;
    if (!line) return;
    if ((m = /^pathway\s+(.+)$/i.exec(line))) {
      if (name) {
        errors.push({ line: n, msg: "a pathway is named in the list, not in its text" });
        return;
      }
      cur = { name: m[1].trim(), grade: "C", majors: null, steps: [] };
      out.push(cur);
      return;
    }
    if ((m = /^grade\s+(\S+)$/i.exec(line))) {
      var g = m[1].toUpperCase();
      if (!(g in POINTS)) errors.push({ line: n, msg: "\"" + m[1] + "\" is not a letter grade" });
      else current().grade = g;
      return;
    }
    // Undergraduate or Graduate: see levelOf.
    if ((m = /^levels?\s+(.+)$/i.exec(line))) {
      var ls = m[1].split(/\s*[|,]\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
      var pl = current();
      pl.levels = (pl.levels || []).concat(ls);
      return;
    }
    // Majors as Banner names them, which is what the Major filter lists.
    if ((m = /^majors?\s+(.+)$/i.exec(line))) {
      var ms = m[1].split(/\s*[|,]\s*/).map(function (x) { return x.trim(); }).filter(Boolean);
      var pm = current();
      pm.majors = (pm.majors || []).concat(ms);
      return;
    }
    var p = current();
    var halves = line.split(/\s+after\s+/i);
    /* "(fall)", "(spring)", "(fall, spring)": the terms a step is taught in.
     * Unmarked, every term. Not being in a course that isn't running is not
     * an advising error, and a student who failed a fall-only course in
     * the fall has nothing to do about it until the next one. */
    var offered = null, anytime = false, mo = /\(([^)]*)\)\s*$/.exec(halves[0]);
    if (mo) {
      var said = mo[1].toLowerCase().replace(/\bany\s*time\b/, function () { anytime = true; return " "; });
      var seasons = said.replace(/\bonly\b/g, " ").split(/[\s,\/]+|\band\b/)
        .filter(Boolean);
      if ((!seasons.length && !anytime) ||
          seasons.some(function (w) { return !/^(fall|spring|summer)$/.test(w); })) {
        errors.push({ line: n, msg: "\"(" + mo[1] + ")\" is not a term: write (fall), (spring), " +
                                    "(fall, spring) or (any time)" });
        return;
      }
      if (seasons.length) offered = seasons;
      halves[0] = halves[0].slice(0, mo.index);
    }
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
    var refs = halves[1] ? halves[1].trim() : null;
    // No "after": the line above that is not an any-time one, and for an
    // any-time line, nothing. "after nothing": no prerequisite at all.
    var above = -1;
    for (var k = p.steps.length - 1; k >= 0 && above < 0; k--) if (!p.steps[k].anytime) above = k;
    if (refs === null && !anytime && above > -1) after.push({ step: above, same: false });
    if (refs && /^nothing$/i.test(refs)) refs = null;
    (refs ? refs.split(",") : []).forEach(function (ref) {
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
    p.steps.push({ codes: codes, after: after, offered: offered, anytime: anytime, line: n });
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

// The pathways that are on, read; what every filter, column and report uses.
var pathwayCache = { raw: null, list: [] };
function pathways() {
  var raw = loadPathwayRaw();
  if (raw !== pathwayCache.raw) pathwayCache = { raw: raw,
    list: loadPathwayEntries(raw).filter(function (e) { return e.on; })
      .map(function (e) { return parsePathwayEntry(e).pathway; }).filter(Boolean) };
  return pathwayCache.list;
}

/* Whether a pathway judges this student. A student whose majors are not
 * known yet (a group member before the lookup answers) is judged rather
 * than dropped: a row that vanishes as data arrives is harder to trust than
 * one that does. */
/* Undergraduate or graduate, from whatever says so: the class list's level
 * or curriculum's, and otherwise the level of the courses on the record's
 * latest term, which is the level the student registered at. Banner may
 * write it as a word or a code, so it is read as one of the two where it can
 * be, and left as written where it can't. Empty when nothing says. */
function levelOf(s) {
  var said = s && s.level;
  if (!said && s && s.history) {
    var latest = "", by = {};
    s.history.forEach(function (c) { if (c.level && c.termCode > latest) latest = c.termCode; });
    s.history.forEach(function (c) {
      if (c.level && c.termCode === latest) by[c.level] = (by[c.level] || 0) + 1;
    });
    said = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })[0] || "";
  }
  return levelName(said);
}
function levelName(x) {
  x = String(x || "").trim();
  if (/^(u|ug|undergrad)/i.test(x)) return "Undergraduate";
  if (/^(g|gr|gd|grad|master|doctor|ph\.?d)/i.test(x)) return "Graduate";
  return x;
}

function pathwayApplies(pw, s) {
  if (pw.levels && pw.levels.length) {
    var lv = levelOf(s);
    // Unknown is not left out, as an unknown major isn't: nothing says so.
    if (lv && !pw.levels.some(function (p) { return majorMatches(levelName(p), lv); })) return false;
  }
  if (!pw.majors || !pw.majors.length) return true;
  var ms = (s && s.majors) || [];
  if (!ms.length || (ms.length === 1 && ms[0] === "\u2014")) return true;
  return ms.some(function (m) {
    return pw.majors.some(function (p) { return majorMatches(p, m); });
  });
}

/* A major line's entry against a major as Banner names it: whole name,
 * case and outer spaces ignored, with "*" for any run of characters. Every
 * other character is literal, so "Physics (BS)" means its brackets. */
function majorMatches(pattern, major) {
  var re = String(pattern).trim().toLowerCase().split("*").map(function (part) {
    return part.replace(/[\\^$.+?()[\]{}|\/]/g, "\\$&");
  }).join(".*");
  return new RegExp("^" + re + "$").test(String(major).trim().toLowerCase());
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
var PW_WAIT = "Waiting";
var PW_NOTPREF = "Not preferred", PW_RETAKE = "Retaking", PW_MUST = "Must retake",
    PW_EARLY = "Could add (same term)";
var PW_ORDER = [PW_OFF, PW_BEHIND, PW_NOTPREF, PW_RETAKE, PW_MUST, PW_EARLY, PW_WAIT, PW_ON, PW_DONE];

/* The season of a term code. ODU's codes end 10 for Fall, 20 for Spring and
 * 30 for Summer (ENDPOINTS.md); anything else is a part-of-term, judged as
 * though every course runs in it. */
function termSeason(code) {
  return { "10": "fall", "20": "spring", "30": "summer" }[String(code || "").slice(-2)] || null;
}
function offeredIn(st, season) {
  return !st.offered || !season || st.offered.indexOf(season) > -1;
}
function offeredName(st) {
  return st.offered.map(function (w) { return w.charAt(0).toUpperCase() + w.slice(1); }).join(" or ");
}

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

  var season = termSeason(termCode);
  var behind = [], waiting = [], early = [], notPref = [], retake = [], must = [];
  steps.forEach(function (st, k) {
    if (now[k]) {
      if (tried[k] && !passed[k]) retake.push(st);
      if (!nowCodes[k].some(function (c) { return c.preferred; })) notPref.push(st);
      return;
    }
    if (done[k]) return;
    // Failed and not back in it, whether or not it is running this term.
    if (tried[k]) must.push(st);
    if (!st.after.length || st.anytime) return;
    var strict = st.after.every(function (a) { return done[a.step]; });
    var withNow = st.after.every(function (a) { return done[a.step] || (a.same && now[a.step]); });
    var running = offeredIn(st, season);
    if (strict) (running ? behind : waiting).push(st);
    else if (withNow && running) early.push(st);
  });

  /* The last line a student has reached, for ordering by progress. Any-time
   * lines are left out: chemistry at the bottom of the list is not a student
   * further along than one in Physics II. */
  var reached = -1, anyReached = false;
  for (i = 0; i < n; i++) if (done[i] || now[i]) {
    anyReached = true;
    if (!steps[i].anytime) reached = i;
  }
  var used = {};
  steps.forEach(function (st) { st.after.forEach(function (a) { used[a.step] = 1; }); });
  var complete = steps.every(function (st, k) { return used[k] || done[k]; });
  var taking = now.some(Boolean);
  // What is still owed when all of it can be taken any time.
  var leftAnytime = steps.filter(function (st, k) { return !done[k] && !now[k]; });
  if (leftAnytime.some(function (st) { return !st.anytime; })) leftAnytime = [];

  /* Taking nothing is off track only when there was something to take:
   * with the next step not running this term, it is waiting. */
  /* Nothing left but any-time courses is not off track either: none of them
   * is late, by definition. */
  var base = complete ? PW_DONE :
             !taking ? (!behind.length && waiting.length ? PW_WAIT :
                        !behind.length && leftAnytime.length ? PW_ON : PW_OFF) :
             behind.length ? PW_BEHIND : PW_ON;
  var flags = [];
  if (!complete) {
    if (notPref.length) flags.push(PW_NOTPREF);
    if (retake.length) flags.push(PW_RETAKE);
    if (must.length) flags.push(PW_MUST);
    if (early.length) flags.push(PW_EARLY);
  }

  var notes = [];
  if (base === PW_OFF && !anyReached) notes.push("nothing on the pathway yet");
  else if (base === PW_OFF && reached > -1) notes.push("last reached " + stepName(steps[reached]));
  // A failed step says "retake", which already says "not in".
  var missing = behind.filter(function (st) { return must.indexOf(st) < 0; });
  if (missing.length) notes.push("not in " + missing.map(stepName).join(", "));
  must.forEach(function (st) {
    notes.push("retake " + stepName(st) + (st.offered ? " (" + offeredName(st) + ")" : ""));
  });
  waiting.forEach(function (st) {
    if (must.indexOf(st) < 0) notes.push(stepName(st) + " next offered in " + offeredName(st));
  });
  notPref.forEach(function (st) {
    notes.push("in " + nowCodes[steps.indexOf(st)].map(function (c) { return c.code; }).join(", ") +
               " rather than " + stepName(st));
  });
  retake.forEach(function (st) { notes.push("retaking " + stepName(st)); });
  early.forEach(function (st) { notes.push("could add " + stepName(st)); });
  var owed = leftAnytime.filter(function (st) { return must.indexOf(st) < 0; });
  if (owed.length) notes.push("still to take " + owed.map(stepName).join(", "));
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

/* One colour per student, for the table and the printed sheet: red needs
 * action, yellow needs a look, green is fine. Behind is red with Off track,
 * because both mean a course that should be on the schedule is not. */
var PW_TONE = {
  bad:  { bg: "#fde7e5", fg: "#a3221b", ink: "#b3261e" },
  warn: { bg: "#fff3cc", fg: "#7a5800", ink: "#9a6b00" },
  good: { bg: "#e3f4e7", fg: "#1d6b32", ink: "#1d7a35" }
};
function statusTone(v) {
  return v === PW_OFF || v === PW_BEHIND ? "bad" :
         v === PW_NOTPREF || v === PW_RETAKE || v === PW_MUST ? "warn" :
         PW_ORDER.indexOf(v) > -1 ? "good" : null;
}
// A student's colour is the worst of their statuses.
function pathwayTone(r) {
  var tones = r.statuses.map(statusTone);
  return tones.indexOf("bad") > -1 ? "bad" : tones.indexOf("warn") > -1 ? "warn" : "good";
}

/* Worst first: off track, behind, the warnings (not preferred, retaking,
 * must retake), waiting, on track, complete. Then furthest along. The order the table sorts by and the
 * report lists in. */
function pathwayRank(r) {
  if (r.base === PW_OFF) return 0;
  if (r.base === PW_BEHIND) return 1;
  if (r.base === PW_DONE) return 5;
  if (pathwayTone(r) === "warn") return 2;
  return r.base === PW_WAIT ? 3 : 4;
}
function pathwayCompare(a, b) {
  return pathwayRank(a) - pathwayRank(b) || b.reached - a.reached;
}

/* A pathway is a filter field like the others, one per pathway, after the
 * fixed ones. Its values are statuses, so "Off track" is one tick away, and
 * Print, Scheduling and New group then act on those students. */
function pathwayField(pw) {
  return { key: "pw:" + pw.name, label: pw.name, history: true, pathway: pw,
    hint: "Where each student stands in the term shown, from their registrations. " +
          "Earlier terms with no grade yet count as passed.",
    values: function (s, termCode) {
      if (!pathwayApplies(pw, s)) return [];
      if (!s.history) return s.historyError ? [NO_RECORD] : [];
      return pathwayStatus(pw, s.history, termCode).statuses;
    },
    order: function (a, b) { return PW_ORDER.indexOf(a) - PW_ORDER.indexOf(b); } };
}

function filterFields() {
  return FILTER_FIELDS.concat(pathways().map(pathwayField), extraFields());
}
