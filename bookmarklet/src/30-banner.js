/* ---- Reading records out of Banner ----------------------------------------
 *
 * One function per endpoint, each returning plain objects with the field names
 * this console uses. Banner's own field names are inconsistent between
 * endpoints — subject vs subjectCode, sequenceNumber vs courseSection — so the
 * translation happens here and nothing downstream has to know.
 *
 * Nothing in this file touches the DOM.
 */

var SEARCH_TYPES = ["Advisee", "Student", "advisee", "student", "MyStudents", ""];

/* Where the student self-service host lives. The console cannot read that
 * origin, but it can send you to it, which is the manual answer for anything
 * Banner keeps over there — GPA, holds, test scores — and, once a tab there is
 * connected, the bridge reads it (65-bridge.js). Banner reports the URL
 * itself, which beats guessing at a hostname by string surgery on this one.
 *
 * Asked from the faculty host only. On the student host this bundle is the
 * bridge, and the question would earn nothing but two 404s. */
var PROFILE_HOST = null;

if (APP === "FacultySelfService") {
  apiGet("searchStudent/getProfileDetails").then(function (j) {
    if (j && j.studentProfileUrl) {
      try { PROFILE_HOST = new URL(j.studentProfileUrl).origin; } catch (e) {}
      if (DEBUG) console.log("[console] student profile host:", PROFILE_HOST);
    }
  }).catch(function () {});
}

function studentHost() {
  return PROFILE_HOST || location.origin.replace("facultyssb", "studentssb");
}

function profileURL(uin, term) {
  return studentHost() + "/StudentSelfService/ssb/studentProfile?studentId=" +
    encodeURIComponent(uin) + "&term=" + encodeURIComponent(term);
}

/* Standard terms only. Banner lists every part-of-term Banner knows about —
 * "Fall 2026 Second Eight Weeks", medical-school sessions, and so on — which
 * buries the three terms anyone actually teaches in. A standard term's code
 * ends 10/20/30 AND its description is exactly a season and a year; requiring
 * both means an unfamiliar sub-term has to defeat two rules to slip through. */
function isStandardTerm(t) {
  return /^\d{4}(10|20|30)$/.test(String(t.code)) &&
         /^(Spring|Summer|Fall)\s+\d{4}$/.test(String(t.description).trim());
}

/* The term under way, which is what the console opens on. Not the newest:
 * Banner lists a term months before it starts, so in November its newest is
 * next summer's. The list carries no dates, so each season ends on a fixed
 * day, a few days after exams and grades: the current term is the first one
 * not yet over, which between terms is the next. Null if all are over. */
var TERM_ENDS = { Spring: [4, 15], Summer: [7, 15], Fall: [11, 20] };   // month 0-11, day

function termEnd(t) {
  var p = parseTerm(t.description), e = p && TERM_ENDS[p.season];
  return e ? new Date(p.year, e[0], e[1] + 1) : null;    // midnight, the day after
}

function currentTerm(terms, now) {
  now = now || new Date();
  var best = null;
  terms.filter(isStandardTerm).forEach(function (t) {
    var end = termEnd(t);
    if (end > now && (!best || end < termEnd(best))) best = t;
  });
  return best;
}

function fetchTerms() {
  return apiGet("studentPagesCommonSearch/fetchTerms").then(function (j) {
    return (Array.isArray(j) ? j : []).map(function (t) {
      return { code: String(t.code), description: String(t.description || t.termDescription || t.code) };
    }).filter(function (t) { return t.code; });
  }).catch(function () { return []; });
}

var sectionDiag = { keys: null, count: 0, warmed: null };

/* Waking the class-list app up.
 *
 * The class list is an application, not a page, and courseList is its endpoint.
 * Clicked anywhere else in Faculty Self-Service, that call comes back 401 or
 * empty: the session has no class-list context yet, and this page's
 * synchronizer token — where it has one at all — was issued for a different
 * app. Which is why the console used to need one manual visit to Faculty Class
 * List before any classes would appear.
 *
 * Fetching the class-list page is that visit, without the navigation. Banner
 * sets up the session while serving it, and the HTML it returns carries the
 * token the endpoint wants, so both halves are fixed by one request.
 *
 * Memoised: one warm-up per session, not one per term.
 */
var warmed = null;

function tokenIn(html) {
  var m = /<meta[^>]+name=["']synchronizerToken["'][^>]+content=["']([^"']+)["']/i.exec(html) ||
          /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']synchronizerToken["']/i.exec(html) ||
          /["']synchronizerToken["']\s*[:=]\s*["']([^"']+)["']/.exec(html);
  return m ? m[1] : null;
}

function warmUp() {
  if (warmed) return warmed;

  // Already inside the class-list app with a token in hand: nothing to wake.
  if (/classListApp/i.test(location.href) && TOKEN) {
    sectionDiag.warmed = "not needed — already on the class list page";
    return (warmed = Promise.resolve(true));
  }

  warmed = withPrefix("classListApp/classListPage", function (p) {
    return bannerFetch("classListApp/classListPage", base + p + "classListApp/classListPage",
                       { credentials: "same-origin" }, true)
      .then(function (r) {
        if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
        return r.text();
      });
  }).then(function (html) {
    var t = tokenIn(html);
    if (t && t !== TOKEN) TOKEN = t;
    sectionDiag.warmed = t ? "ok, token from the class list page" : "ok, no token in the page";
    if (DEBUG) console.log("[console] warmed up the class list app;", sectionDiag.warmed);
    return true;
  }).catch(function (e) {
    // Not fatal. If the session was already good, the call below still works.
    sectionDiag.warmed = "failed: " + (e.message || e);
    if (DEBUG) console.log("[console] warm-up failed:", e);
    return false;
  });
  return warmed;
}

function fetchMySections(term) {
  return warmUp().then(function () { return courseListOnce(term); }).then(function (secs) {
    rememberCourses(secs.map(function (x) { return { code: x.subj + " " + x.num, title: x.title }; }));
    return secs;
  });
}

function courseListOnce(term) {
  return apiGet("courseList/courseList", "term=" + encodeURIComponent(term) +
    "&filterText=&sortColumn=&sortDirection=asc&max=200&offset=0").then(function (j) {
    sectionDiag.keys = j && typeof j === "object" ? Object.keys(j).join(", ") : String(typeof j);
    var rows = j.result || j.data || j.rows || j.courseList ||
               (Array.isArray(j) ? j : null);
    if (!rows || !rows.length) rows = biggestArray(j);
    if (DEBUG) console.log("[console] courseList envelope:", sectionDiag.keys, "->", rows.length, "rows", rows[0]);
    sectionDiag.count = rows.length;
    return rows.map(function (r) {
      // courseList and courseInfoAndEnrollmentCounts both use subjectCode and
      // courseSection; other Banner payloads use subject and sequenceNumber.
      var subj = r.subject || r.subjectCode || "";
      var num = r.courseNumber || r.courseDisplayValue || "";
      var sect = String(r.sequenceNumber || r.courseSection || "");
      // Section "0" is ODU's default and adds nothing to a label.
      var label = [subj, num].filter(Boolean).join(" ");
      if (sect && sect !== "0") label += "-" + sect;
      return {
        crn: String(r.courseReferenceNumber || r.crn || ""),
        label: label || String(r.formattedSubject || r.courseTitle || ""),
        title: r.courseTitle || "",
        // The same call already carries enrolment, so the sidebar can show
        // which classes actually have anyone in them without asking again.
        enrolled: r.courseEnrolmentCount != null ? String(r.courseEnrolmentCount) : null,
        rosterable: r.classlistEnabled !== false,
        subj: subj, num: String(num), sect: sect
      };
    }).filter(function (x) { return x.crn; }).sort(function (a, b) {
      return a.subj.localeCompare(b.subj) || a.num.localeCompare(b.num, undefined, { numeric: true });
    });
  }).catch(function (e) {
    sectionDiag.keys = "request failed: " + (e.message || e);
    // classListApp/courses answers the same question as a form-encoded POST
    // and returns a bare array. Worth trying before reporting nothing.
    return bannerFetch("classListApp/courses", base + "/ssb/classListApp/courses", {
      method: "POST", credentials: "same-origin",
      headers: apiHeaders({ "Content-Type": "application/x-www-form-urlencoded" }),
      body: "filterText=&page=1&max=200&term=" + encodeURIComponent(term)
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      var rows = Array.isArray(j) ? j : biggestArray(j);
      if (!rows.length) throw new Error("empty");
      sectionDiag.keys += " (fell back to classListApp/courses)";
      return rows.map(function (r) {
        var label = [r.subjectCode, r.courseNumber || r.courseDisplayValue]
          .filter(Boolean).join(" ");
        return {
          crn: String(r.courseReferenceNumber || ""),
          label: label, title: r.courseTitle || "",
          enrolled: null, rosterable: r.classlistEnabled !== false,
          subj: r.subjectCode || "", num: String(r.courseNumber || "")
        };
      }).filter(function (x) { return x.crn; });
    }).catch(function () { return []; });
  });
}

/* Every major a curriculum payload names — primary first, then any secondary
 * curricula. Two endpoints return this same nested shape, and reading it two
 * different ways is how a double major ends up listed in one view and not the
 * other. */
function majorsIn(d) {
  var pc = d.primaryCurriculum || {};
  var majors = (pc.majorFieldsOfStudy || []).map(function (f) { return f.major; }).filter(Boolean);
  (d.secondaryCurricula || []).forEach(function (c) {
    (c.majorFieldsOfStudy || []).forEach(function (f) { if (f.major) majors.push(f.major); });
  });
  return majors;
}

function fetchRoster(term, crn) {
  return apiGet("classList/classListDetail", "term=" + encodeURIComponent(term) +
    "&crn=" + encodeURIComponent(crn) +
    "&filterText=&sortColumn=studentName&sortDirection=asc&max=500&offset=0")
    .then(function (j) {
      var detail = j.classlistDetail || j.classListDetail || j.data || [];
      var summary = j.classlistSummary || j.classListSummary || [];
      /* The two lists are joined by pidm, not by position. The summary is
       * sorted by name, as asked; nothing says the detail is, and paired by
       * position a detail out of step gives every student a neighbour's pidm,
       * and with it the neighbour's xyz, history and curriculum, under their
       * own name. Position is the fallback only where the summary names no
       * pidm to join on. */
      var byPidm = {};
      detail.forEach(function (d) { if (d && d.pidm != null) byPidm[String(d.pidm)] = d; });
      var n = summary.length || detail.length, out = [];
      for (var i = 0; i < n; i++) {
        var s = summary[i] || {};
        var sp = s.studentPidm != null ? s.studentPidm : s.pidm;
        var d = summary.length ? (sp != null ? byPidm[String(sp)] : detail[i]) || {} : detail[i] || {};
        if (DEBUG && sp != null && detail[i] && String(detail[i].pidm) !== String(sp))
          console.warn("[console] classlist detail row " + i + " is not the summary's student");
        var pidm = sp != null ? sp : d.pidm;
        var pc = d.primaryCurriculum || {};
        var majors = majorsIn(d);
        out.push({
          key: String(pidm || s.bannerId || i),
          uin: s.bannerId || "", pidm: pidm, xyz: pidm ? btoa(String(pidm)) : null,
          raw: s.studentName || "", name: normName(s.studentName || ""),
          // No curriculum row for this student: "—" has it fetched, where
          // "Undeclared" would be a claim.
          majors: majors.length ? majors : d.pidm != null ? ["Undeclared"] : ["—"],
          // The class they are on the roster of, which their own record must
          // include; see askHistory.
          inSection: { term: String(term), crn: String(crn) },
          college: pc.college || "", admit: pc.termAdmit || "",
          standing: s.classDescription || d.classDescription || "",
          // Undergraduate or graduate: see levelOf.
          level: s.levelDescription || pc.level || "",
          confidential: s.confidentialIndicator === true,
          email: s.emailAddress || "", crn: String(crn), term: String(term),
          // Their grades in this class, which the class list carries: see classGrade.
          classMidterm: gradeText(s.gradeMidTerm), classFinal: gradeText(s.gradeFinal),
          photo: null, history: null
        });
      }
      // For seedFromRosters: a group opened after this class finds its
      // students here without asking again.
      rosterKept[String(term) + ":" + crn] = Promise.resolve(out);
      return out;
    });
}

/* Your class lists, kept for the session, for finding a group's students on
 * them (seedFromRosters in 120-load): every one a class view loaded, and any
 * a big group asks for. A failure is not kept. */
var rosterKept = {};
function keptRoster(term, crn) {
  var k = term + ":" + crn;
  return rosterKept[k] || (rosterKept[k] = fetchRoster(term, crn).catch(function () {
    delete rosterKept[k];
    return [];
  }));
}

/* Photo outcomes are recorded because a missing face gives no error anywhere:
 * every failure path here resolves to null so one bad photo cannot fail a
 * roster, which also means a systematic failure looks identical to a student
 * simply having no picture on file. The counters make the difference visible. */
var photoDiag = { tried: 0, ok: 0, noId: 0, lastURL: null, lastStatus: null, lastType: null };

/* Photos come from studentContactCardPicture/picture?bannerId=…
 *
 * That endpoint takes a bannerId and nothing else — no CRN, no term — which
 * is what makes a photo possible for someone who is not in one of your
 * sections. classListPicture, the one the class list uses, demands a CRN, so
 * a pasted group of research students came back faceless.
 *
 * Found by reading what Registration Overrides requested while showing a
 * student card. Five guesses at the name all 404'd first; the page's own
 * request list had it.
 *
 * classListPicture stays as a fallback for a roster, where a CRN is in hand
 * and the endpoint is known to work. */
function photoAttempts(s) {
  var a = [{ family: "studentContactCardPicture/picture",
             qs: "bannerId=" + encodeURIComponent(s.uin) }];
  if (s.crn) a.push({ family: "classListPicture/picture",
                      qs: "bannerId=" + encodeURIComponent(s.uin) +
                          "&crn=" + encodeURIComponent(s.crn) +
                          "&term=" + encodeURIComponent(s.term) });
  return a;
}

function fetchPhotoAt(attempt) {
  var qs = attempt.qs, family = attempt.family;
  return withPrefix(family, function (pre) {
    var url = base + pre + family + "?" + qs;
    return bannerFetch(family, url, { credentials: "same-origin" })
      .then(function (r) {
        var ct = r.headers.get("content-type") || "";
        photoDiag.lastURL = url;
        photoDiag.lastStatus = r.status;
        photoDiag.lastType = ct;
        if (!r.ok) throw new Error("HTTP " + r.status);
        /* A 200 that is not an image means the wrong route — the app shell or
         * a login page — not a student without a picture. Rejecting it here
         * keeps it out of the resolver's cache.
         *
         * This is why photos failed wholesale: this endpoint 404s for a
         * student with no photo on file, so if the first face fetched was one
         * of those, the resolver read a *data* 404 as a *routing* 404, fell
         * back, got the app shell with a 200, and cached the wrong prefix for
         * every remaining student. */
        if (ct.indexOf("image") !== 0) throw new Error("not an image (" + ct + ")");
        return r.blob();
      });
  });
}

/* Once the first route has sent a photo, its 404 is a student with no photo
 * on file, and the class list's route is not asked the same question. */
var photoRouteWorks = false;

function fetchPhoto(s) {
  if (!s.uin) { photoDiag.noId++; return Promise.resolve(null); }
  photoDiag.tried++;
  var attempts = photoAttempts(s), i = 0;
  function next() {
    if (i >= attempts.length) return Promise.resolve(null);
    var first = i === 0;
    return fetchPhotoAt(attempts[i++]).then(function (b) {
      if (first) photoRouteWorks = true;
      return b;
    }, function (e) {
      if (first && photoRouteWorks && /HTTP 404/.test(e && e.message)) return null;
      return next();
    });
  }
  return aboutStudent(next)
    .then(function (b) {
      // A response that is not an image is a wrong endpoint or a login
      // redirect, not a student without a photo — do not turn it into a
      // data: URI and hand an <img> something it cannot draw.
      if (!b || b.size < 64) return null;
      if (b.type && b.type.indexOf("image") !== 0) {
        photoDiag.lastType = b.type;
        return null;
      }
      photoDiag.ok++;
      return new Promise(function (res) {
        var fr = new FileReader();
        fr.onload = function () { res(fr.result); };
        fr.onerror = function () { res(null); };
        fr.readAsDataURL(b);
      });
    }).catch(function () { return null; });
}

var searchType = null, probeChain = Promise.resolve(null);
function probeOnce(uin, term) {
  var i = 0;
  function attempt() {
    if (i >= SEARCH_TYPES.length) return Promise.resolve(null);
    var t = SEARCH_TYPES[i++];
    return searchTurn().then(function () {
      return postJSON("studentPagesCommonSearch/searchResults",
        { term: term, id: uin, firstName: "", lastName: "", searchType: t });
    }).then(function (j) { return (j && j.result && j.result.length) ? t : attempt(); }, attempt);
  }
  return attempt();
}
/* Serialised, and failures are never cached: an empty probe is ambiguous
 * between "wrong searchType" and "no such UIN", so one bad UIN at the top of a
 * pasted list must not condemn the endpoint for the rest. */
function resolveSearchType(uin, term) {
  if (searchType !== null) return Promise.resolve(searchType);
  probeChain = probeChain.then(function () {
    if (searchType !== null) return searchType;
    return probeOnce(uin, term).then(function (t) {
      if (t !== null) { searchType = t; if (DEBUG) console.log("[console] searchType =", JSON.stringify(t)); }
      return searchType;
    });
  });
  return probeChain.then(function (t) {
    if (t === null) throw new Error("not found (or search unavailable)");
    return t;
  });
}

/* Searches are paced by searchTurn (20-api), and do not wait for the lane: a
 * search names no student to Banner, it returns a list of them, so it cannot
 * change which student Banner's session is answering about (see laneRun). In
 * the lane, every search waited for the record before it and held up the one
 * after, and a group loaded no faster than one search and one record end to
 * end. */
function lookupByUIN(uin, term) {
  return resolveSearchType(uin, term).then(keepUrgency(function (st) {
    return searchTurn(String(uin)).then(keepUrgency(function () {
      return postJSON("studentPagesCommonSearch/searchResults",
        { term: term, id: uin, firstName: "", lastName: "", searchType: st });
    }));
  })).then(function (j) {
    var rows = (j && j.result) || [];
    var hit = rows.filter(function (r) {
      return sameUIN(r.id || "", uin);
    })[0];
    if (!hit || !hit.xyz) throw new Error("not found");
    return {
      key: hit.xyz, uin: uin, xyz: hit.xyz,
      raw: hit.name || "", name: normName(hit.name || "") ||
        [hit.firstName, hit.lastName].filter(Boolean).join(" "),
      majors: ["—"], college: "", admit: "", standing: "", confidential: false,
      email: "", crn: null, term: String(term), photo: null, history: null
    };
  });
}

/* A group's students, kept for the session, one object per student and term.
 * Opening a group again, or more of it, or beside a class, asks Banner nothing
 * it has already answered: the search, the photo, the contact card and the
 * history all stay on the object. A group of 739 opened at growing limits
 * made about 1,500 searches and as many photo requests, and Banner ended the
 * session near the 3,800th request. Keyed by term, since the search is.
 *
 * A student is drawn at once, from the UIN and the name the group remembers,
 * and filled in as Banner answers; see fillIn in 120-load. found is null
 * until the search has answered, then whether it found them. */
var groupKnown = {};

function groupStudent(uin, term, name) {
  var k = term + ":" + String(uin).replace(/^0+/, "");
  return groupKnown[k] || (groupKnown[k] = {
    key: "uin:" + k, uin: String(uin), xyz: null, raw: "", name: name || String(uin),
    majors: ["—"], college: "", admit: "", standing: "", confidential: false,
    email: "", crn: null, term: String(term), photo: null, history: null,
    fromGroup: true, found: null });
}

// The search, once: it gives the record handle that history is asked with.
function findStudent(s) {
  if (s.found !== null) return Promise.resolve(s.found);
  // Clicked while the load has this search waiting: it goes next.
  if (s.finding) { if (urgency) searchHurry(String(s.uin)); return s.finding; }
  s.finding = lookupByUIN(s.uin, s.term).then(function (r) {
    s.xyz = r.xyz; s.raw = r.raw;
    if (r.name) s.name = r.name;
    s.found = true; s.finding = null;
    return true;
  }, function (e) {
    s.finding = null;
    // Not found is an answer. Anything else may not be, so it is asked again
    // the next time the group opens.
    if (/not found/.test(e.message)) s.found = false;
    if (DEBUG) console.warn("[console] lookup: " + e.message);
    return false;
  });
  return s.finding;
}

/* Majors, college and admit term for a student who did not come from a roster.
 * A roster row carries its own curriculum; a search result carries a name and
 * a record handle and nothing else, which is why a pasted group showed blank
 * columns. This is the call the class-list page makes for its detail row, and
 * it is keyed by CRN — so it only works once the student's own registration
 * has supplied one. */
function fetchCurriculum(s, term) {
  if (!s.uin || !s.crn) return Promise.resolve(null);
  return aboutStudent(function () {
    return apiGet("studentDetails/curriculum", "term=" + encodeURIComponent(term) +
      "&crn=" + encodeURIComponent(s.crn) + "&bannerId=" + encodeURIComponent(s.uin));
  }).then(function (j) {
      var d = (j && j.data) || j || {};
      var pc = d.primaryCurriculum || {};
      var majors = majorsIn(d);
      if (majors.length) s.majors = majors;
      if (pc.college) s.college = pc.college;
      if (pc.termAdmit) s.admit = pc.termAdmit;
      if (pc.level && !s.standing) s.standing = pc.level;
      if (pc.level) s.level = pc.level;
      return d;
    }).catch(function () { return null; });
}

/* studentContactCard/retrieveData?bannerId=…&termCode=… — also CRN-free.
 *
 * The curriculum call above needs a CRN, so it can only describe a student
 * who is in one of your sections. This one answers for anybody, which is what
 * a pasted group needs. It returns less — one primary major rather than every
 * curriculum — so it fills gaps rather than replacing the richer call.
 *
 * The payload also carries a home address and phone number. Those are read
 * past, not stored: the console has no screen that wants them. */
function fetchContactCard(s, term) {
  if (!s.uin) return Promise.resolve(null);
  return aboutStudent(function () {
    return apiGet("studentContactCard/retrieveData", "bannerId=" + encodeURIComponent(s.uin) +
      "&termCode=" + encodeURIComponent(term));
  }).then(function (j) {
      var c = (j && j.data && j.data.contactCard) || (j && j.contactCard) || null;
      if (!c) return null;
      if (c.primaryMajor && (!s.majors || !s.majors.length || s.majors[0] === "—"))
        s.majors = [c.primaryMajor];
      if (c.primaryProgram && !s.college) s.college = c.primaryProgram;
      if (c.emailAddress && !s.email) s.email = c.emailAddress;
      if (c.isConfidentialStudent === true) s.confidential = true;
      if (!s.name && c.displayName) s.name = normName(c.displayName);
      return c;
    }).catch(function () { return null; });
}

/* The major a student held in each term they were registered.
 *
 * Every other view shows the selected term's curriculum, so a student who
 * switched from Biology to Physics looks like they were always in Physics.
 * Banner keeps curriculum effective-dated, so asking about an older term
 * should give that term's answer.
 *
 * The contact card is asked rather than the curriculum call, though it names
 * only the primary major: it is keyed by bannerId and termCode and nothing
 * else. The curriculum call wants a CRN from that term, which for most terms
 * is somebody else's section — the kind of request this console avoids.
 *
 * One request per term on the record, two at a time, cached per student and
 * term, when a student is opened. The Charts view's majors over time asks
 * the same for everyone shown (loadMajorHistories): terms times students,
 * which is why it waits for the Charts view to be opened. */
var majorCache = {};

function fetchMajorAt(uin, termCode) {
  var k = uin + ":" + termCode;
  if (!majorCache[k]) {
    majorCache[k] = aboutStudent(function () {
      return apiGet("studentContactCard/retrieveData", "bannerId=" +
        encodeURIComponent(uin) + "&termCode=" + encodeURIComponent(termCode));
    }).then(function (j) {
        var c = (j && j.data && j.data.contactCard) || (j && j.contactCard) || {};
        return c.primaryMajor || null;
      }).catch(function () { return null; });
  }
  return majorCache[k];
}

// Oldest first, one row per term on the record; major is null where Banner
// did not say.
function fetchMajorHistory(s) {
  var seen = {}, terms = [];
  (s.history || []).forEach(function (c) {
    if (!c.termCode || seen[c.termCode]) return;
    seen[c.termCode] = 1;
    terms.push({ code: c.termCode, label: c.term || c.termCode });
  });
  if (!s.uin || !terms.length) return Promise.resolve([]);
  // Term codes sort chronologically: academic year, then 1 Fall, 2 Spring, 3 Summer.
  terms.sort(function (a, b) { return a.code.localeCompare(b.code); });
  return pool(terms, 2, function (t) {
    return fetchMajorAt(s.uin, t.code).then(function (m) {
      return { code: t.code, label: t.label, major: m };
    });
  });
}

/* The registrar's GPA — the number README's "About GPA" says this page cannot
 * read. It lives on the student host and arrives through the bridge
 * (65-bridge.js), once a tab there is connected.
 *
 * viewGPAHoursList sends an overall figure (overallGpa, overallHours) and a
 * row per level and type: gpa, hours, hoursAttempted, levelDesc, typeDesc
 * (Institution, Transfer, Overall). Found by those names wherever they sit,
 * since the envelope around them was not recorded. Comes back as
 * { overall: {gpa, hours} | null, rows: [{level, type, gpa, hours}] }.
 *
 * One guard costs nothing and can only refuse: a row that names a student
 * who is not the one asked about means nothing is shown. */
var gpaKnown = {};

function fetchOfficialGPA(s, term) {
  if (gpaKnown[s.uin]) return Promise.resolve(gpaKnown[s.uin]);
  var want = String(s.uin).replace(/^0+/, "");
  return bridgeAsk("gpa", s.uin, term).then(function (j) {
    var out = { overall: null, rows: [] };
    (function walk(o) {
      if (!o || typeof o !== "object") return;
      if (Array.isArray(o)) { o.forEach(walk); return; }
      ["bannerId", "studentId"].forEach(function (k) {
        if (o[k] != null && String(o[k]).replace(/^0+/, "") !== want)
          throw new Error("Banner answered about a different student");
      });
      if (o.overallGpa != null)
        out.overall = { gpa: o.overallGpa, hours: o.overallHours };
      if (o.gpa != null && (o.typeDesc || o.gpaTypeIndicatorDesc))
        out.rows.push({ level: o.levelDesc || "", type: o.typeDesc || o.gpaTypeIndicatorDesc,
                        gpa: o.gpa, hours: o.hours });
      Object.keys(o).forEach(function (k) { if (o[k] && typeof o[k] === "object") walk(o[k]); });
    })(j);
    gpaKnown[s.uin] = out;
    return out;
  });
}

/* The registrar's overall GPA, as a number, if the bridge has already given
 * it: the headline figure, or the Overall row when there is no headline. Null
 * when it hasn't been asked, so a caller can fall back to its own estimate. */
function registrarGPA(s) {
  var g = s && s.uin && gpaKnown[s.uin];
  if (!g) return null;
  var head = g.overall || g.rows.filter(function (r) { return /^overall$/i.test(r.type); })[0];
  var v = head ? parseFloat(head.gpa) : NaN;
  return isFinite(v) ? v : null;
}

/* The student's advisors, off their profile page through the bridge: name,
 * kind and email, the email empty where the faculty card would not say. */
var advisorsKnown = {};

function fetchAdvisors(s, term) {
  if (advisorsKnown[s.uin]) return Promise.resolve(advisorsKnown[s.uin]);
  return bridgeAsk("advisors", s.uin, term).then(function (list) {
    advisorsKnown[s.uin] = (list || []).map(function (a) {
      return { name: normName(a.name || ""), kind: String(a.kind || ""), email: String(a.email || "") };
    }).filter(function (a) { return a.name; });
    return advisorsKnown[s.uin];
  });
}

/* The degrees Banner has awarded the student, off their profile page through
 * the bridge: { found, degrees: [{degree, term, date}], applications }. found
 * is false when the page had no Graduation Information section, which is not
 * the same as having no degree. */
var degreesKnown = {};

function fetchDegrees(s, term) {
  if (degreesKnown[s.uin]) return Promise.resolve(degreesKnown[s.uin]);
  return bridgeAsk("degrees", s.uin, term).then(function (d) {
    d = d || {};
    degreesKnown[s.uin] = {
      found: !!d.found, applications: String(d.applications || ""),
      degrees: (d.degrees || []).map(function (x) {
        return { degree: String(x.degree || ""), term: String(x.term || ""), date: String(x.date || "") };
      }).filter(function (x) { return x.degree; })
    };
    return degreesKnown[s.uin];
  });
}

/* Registration history, checked against the student it was asked for.
 *
 * The answer names its student in studentProfile.bannerId, and that is
 * compared with the UIN in hand before anything is kept. A schedule that
 * belongs to somebody else renders exactly like the right one, and the cache
 * below would then serve it for the rest of the session, so a mismatch is
 * thrown away rather than shown. It was seen mostly in groups, whose handles
 * come from student search and whose histories are fetched six at a time.
 *
 * A mismatch is asked once more on its own, after whatever else is in flight,
 * in case Banner was crossing concurrent requests. If that is wrong too, the
 * pane says so instead of drawing it.
 *
 * The name on the answer is not enough on its own: the pane went on showing
 * other students' courses with the check in place. So a student from a roster
 * is checked against something only their own record can have, the class
 * they are on the roster of. A record without it is asked again in the same
 * way. If the second answer still lacks it, it is kept but marked doubtful
 * (s.historyDoubt), and the pane says so: a registration Banner records oddly
 * must not hide a student, and a crossed answer must not pass as theirs. */
var historyCache = {}, historyDoubt = {}, historyRetries = Promise.resolve();

function sameUIN(a, b) {
  return String(a).replace(/^0+/, "") === String(b).replace(/^0+/, "");
}

/* Whether the name Banner put on an answer can be this student's.
 *
 * The surname decides: every word of it must appear in the answer's name.
 * That catches a classmate's record, the mix-up that was seen, and lets
 * through what differs between two correct names: order ("Last, First" or
 * "First Last"), case, a middle name, a preferred first name. Two classmates
 * who share a surname are not told apart here; the UIN check is what does
 * that, when Banner sends one. Nothing to compare is not a mismatch. */
function nameTokens(t) {
  return String(t || "").toLowerCase().split(/[^a-z\u00c0-\u024f]+/)
    .filter(function (x) { return x.length > 1; });
}
function nameFits(answer, s) {
  var have = nameTokens(answer), last = nameTokens(splitName(s).last);
  if (!have.length || !last.length) return true;
  return last.every(function (t) { return have.indexOf(t) >= 0; });
}

/* A web page in place of a record (see readJSON in 20-api.js) is asked for
 * again, after a pause and then a longer one. The pauses hold the lane, so
 * nothing else about a student is asked meanwhile: if Banner is struggling,
 * backing off is the point, and if the session has ended nothing else would
 * be answered either. Whether Banner ever recovers on its own has not been
 * seen. If it doesn't, the batch is stopped here, inside the lane, so the
 * next student in the queue finds it stopped when its turn comes. */
var PAGE_PAUSES = [2000, 8000];

function askHistory(s, term, batch) {
  // Alone on the lane: see laneRun in 20-api.js.
  return laneRun(true, function () {
    if (batch && batch.stopped) throw batch.stopped;
    var tries = 0;
    function post() {
      return postJSON("registrationHistory/fetchRegistrationHistory", { term: term, xyz: s.xyz })
        .catch(function (e) {
          if (!e.page) throw e;
          if (tries < PAGE_PAUSES.length) return pause(PAGE_PAUSES[tries++]).then(post);
          if (batch) batch.stopped = new Error(e.message +
            " for an earlier student, so this one wasn't asked");
          throw e;
        });
    }
    return post();
  }).then(function (j) {
    /* Checked against both the UIN and the name. The check used to read
     * bannerId alone, and skip itself when that was missing, so an answer
     * that named its student only by name was never checked at all. */
    var p = (j && j.studentProfile) || {};
    var who = p.bannerId || p.bannerID || p.studentId || "";
    var nm = p.name || p.fullName || p.displayName ||
      [p.firstName, p.lastName].filter(Boolean).join(" ");
    if (DEBUG) console.log("[console] history answer: UIN " + (who ? "checked" : "absent") +
      ", name " + (nm ? "checked" : "absent") + "; studentProfile has " +
      Object.keys(p).join(", "));
    if ((who && s.uin && !sameUIN(who, s.uin)) || (nm && !nameFits(nm, s))) {
      var e = new Error("Banner answered with a different student's record");
      e.wrongStudent = true;
      throw e;
    }
    var grid = (j && j.registrationGrid) || {};
    var courses = (grid.result || []).map(function (c) {
      return {
        term: c.term, termCode: String(c.termCode || ""), crn: String(c.crn || ""),
        course: c.course, title: c.courseTitle, credits: c.credits,
        status: c.status, meetings: [], level: c.level || "",
        // See noGrade: a placeholder, not a grade.
        midterm: noGrade(c.midtermGrade) ? "" : c.midtermGrade,
        final: noGrade(c.finalGrade) ? "" : c.finalGrade
      };
    });
    var sec = s.inSection;
    if (sec && !courses.some(function (c) { return c.termCode === sec.term && c.crn === sec.crn; })) {
      var miss = new Error("Banner's record for this student doesn't include their own class");
      miss.wrongStudent = true;
      miss.courses = courses;
      throw miss;
    }
    // Only an answer that passed is allowed to teach the course suggestions.
    rememberCourses(courses.map(function (c) { return { code: c.course, title: c.title }; }));
    return courses;
  });
}

function fetchHistory(s, term, batch) {
  if (s.history) return Promise.resolve(s.history);
  // No handle, no cache: every student without one would share the entry.
  if (s.xyz && historyCache[s.xyz]) {
    s.history = historyCache[s.xyz];
    s.historyDoubt = historyDoubt[s.xyz] || null;
    return Promise.resolve(s.history);
  }
  s.historyDoubt = null;
  return askHistory(s, term, batch).catch(function (e) {
    if (!e.wrongStudent) throw e;
    var again = historyRetries.then(keepUrgency(function () { return askHistory(s, term, batch); }));
    historyRetries = again.catch(function () {});
    return again;
  }).catch(function (e) {
    if (!e.courses) throw e;
    s.historyDoubt = "This record doesn't include " + s.inSection.crn +
      ", the class this student came from, even when asked again on its own. " +
      "It may belong to someone else: check it in Banner before relying on it.";
    return e.courses;
  }).then(function (courses) {
    if (s.xyz) { historyCache[s.xyz] = courses; historyDoubt[s.xyz] = s.historyDoubt; }
    s.history = courses;
    return courses;
  });
}

/* When a section meets, and who teaches it — one call answers both.
 *
 * getFacultyMeetingTimes returns fmt[], and each entry carries a meetingTime
 * *and* the faculty assigned to it. The console read only the times for a long
 * while, so the instructor was fetched, parsed and thrown away on every
 * schedule it drew.
 *
 * The two halves are independent: a section can have an instructor and no
 * times on file (an independent study), or times and no instructor (staff).
 * Both are normal, so neither is required for the answer to count. */
var sectionCache = {};

function fetchSectionTimes(termCode, crn) {
  var key = termCode + ":" + crn;
  if (sectionCache[key]) return Promise.resolve(sectionCache[key]);
  return apiGet("sectionDetails/getFacultyMeetingTimes",
    "term=" + encodeURIComponent(termCode) +
    "&courseReferenceNumber=" + encodeURIComponent(crn))
    // A section with nothing on file is a normal answer, not a failure: the
    // caller gets empty lists either way and the cache remembers it.
    .catch(function () { return null; })
    .then(function (j) {
      var fmt = (j && j.fmt) || [];
      var meetings = fmt.map(function (f) {
        var m = f.meetingTime || {};
        return { days: DAYS.map(function (d) { return !!m[d]; }), begin: m.beginTime, end: m.endTime,
                 building: m.buildingDescription || m.building, room: m.room };
      }).filter(function (m) { return m.begin && m.days.some(Boolean); });

      // One name per person, however many meeting patterns they are listed
      // against — a Monday lecture and a Wednesday lab are one instructor.
      var seen = {}, instructors = [];
      fmt.forEach(function (f) {
        (f.faculty || []).forEach(function (p) {
          var name = normName(p.displayName || p.name || "");
          if (!name || seen[name]) return;
          seen[name] = 1;
          instructors.push({ name: name, email: p.emailAddress || "",
                             primary: p.primaryIndicator === true });
        });
      });
      /* Primary first. Banner promises no order, and a section whose lab
       * assistant happens to be listed first would otherwise name the wrong
       * person in a one-line schedule. */
      instructors.sort(function (a, b) { return (b.primary ? 1 : 0) - (a.primary ? 1 : 0); });

      var out = { meetings: meetings, instructors: instructors };
      sectionCache[key] = out;
      return out;
    });
}

/* What Banner holds about a course, for the floating pane.
 *
 * These endpoints answer with HTML fragments — Banner assembles its own modal
 * out of them — so what arrives here is a string and stays one. Turning it
 * into something readable needs a DOM, which this file does not have.
 *
 * Every part is optional and failure is per-part: a course with no
 * prerequisites and a campus that does not serve getRestrictions at all
 * produce the same empty answer, and neither should cost the description. */
var COURSE_PARTS = [
  { family: "courseDetails/getCourseDescription", label: "Description" },
  { family: "courseDetails/getPrerequisites", label: "Prerequisites" },
  { family: "courseDetails/getCorequisites", label: "Corequisites" },
  { family: "courseDetails/getRestrictions", label: "Restrictions" },
  { family: "courseDetails/getCourseAttributes", label: "Attributes" },
  { family: "sectionDetails/getClassDetails", label: "Section details" }
];

/* Seats, from the call the sidebar already uses for enrolment counts. Keyed by
 * CRN and term, and it answers for sections you teach — a student's other
 * courses are somebody else's class, so an empty answer here is expected
 * rather than broken. */
function seatsIn(j) {
  var d = (j && (j.data || j.result || j)) || null;
  if (Array.isArray(d)) d = d[0];
  if (!d || d.courseEnrolmentCount == null) return null;
  function num(v) { return v == null || v === "" ? null : +v; }
  return { enrolled: num(d.courseEnrolmentCount), max: num(d.maxEnrollmentCount),
           avail: num(d.seatsAvailCount), waiting: num(d.waitListCount) };
}

var courseCache = {};

function fetchCourseDetail(termCode, crn) {
  var key = termCode + ":" + crn;
  if (courseCache[key]) return Promise.resolve(courseCache[key]);
  var qs = "term=" + encodeURIComponent(termCode) +
           "&courseReferenceNumber=" + encodeURIComponent(crn);

  var jobs = COURSE_PARTS.map(function (p) {
    return apiText(p.family, qs).then(function (t) {
      var s = String(t == null ? "" : t).trim();
      return s ? { label: p.label, html: s } : null;
    }, function (e) {
      if (DEBUG) console.log("[console] " + p.family + ": " + (e.message || e));
      return "failed";
    });
  });
  jobs.push(apiGet("courseList/courseInfoAndEnrollmentCounts",
    "crn=" + encodeURIComponent(crn) + "&term=" + encodeURIComponent(termCode))
    .then(seatsIn, function () { return null; }));

  return Promise.all(jobs).then(function (r) {
    var seats = r.pop();
    var out = {
      parts: r.filter(function (x) { return x && x !== "failed"; }),
      // Told apart so the pane can say "nothing on file" for this course
      // rather than "these endpoints are not here", which are different
      // problems with different answers.
      failed: r.filter(function (x) { return x === "failed"; }).length,
      tried: r.length, seats: seats
    };
    courseCache[key] = out;
    return out;
  });
}

/* Everything the scheduling and detail views need for one student: history,
 * then times and instructors for that term's sections. Section detail is
 * shared, so the cache means a class of 80 costs a handful of extra calls,
 * not 80. */
/* One student's record, for a batch. Once Banner has sent a page in place of
 * a record, and sent it again when asked again, the rest of the batch is not
 * asked: for a group of seven hundred that would be seven hundred more
 * requests to what is most likely a sign-in page. Those students are told
 * why, and clicking one asks again, in a batch of its own. Any other failure
 * leaves the rest of the batch alone, but is kept, so a pane can say so
 * instead of drawing an empty record. */
function historyIn(batch, s, term) {
  s.historyError = null;
  if (batch.stopped) { s.historyError = batch.stopped.message; return Promise.resolve([]); }
  return fetchHistory(s, term, batch).catch(function (e) {
    s.historyError = String(e.message || e).replace(/ \S+\/\S+$/, "");
    return [];
  });
}

/* times false: the records only. Meeting times are a request a section, and
 * a group's students are spread over hundreds of sections (256 of one
 * session's 1,050 requests), for the schedule in a student's pane and the
 * free-time view, which ask for them when they open. */
function hydrate(students, term, onProgress, times) {
  var batch = { stopped: null };
  return pool(students, CONCURRENCY, function (s) {
    return historyIn(batch, s, term);
  }, onProgress).then(keepUrgency(function () {
    if (times === false) return students;
    var want = {}, jobs = [];
    students.forEach(function (s) {
      (s.history || []).forEach(function (c) {
        if (c.termCode !== term || !c.crn) return;
        var k = c.termCode + ":" + c.crn;
        if (!want[k]) { want[k] = 1; jobs.push(c); }
      });
    });
    return pool(jobs, CONCURRENCY, function (c) { return fetchSectionTimes(c.termCode, c.crn); })
      .then(function () {
        students.forEach(function (s) {
          (s.history || []).forEach(function (c) {
            var sec = sectionCache[c.termCode + ":" + c.crn];
            c.meetings = (sec && sec.meetings) || [];
            c.instructors = (sec && sec.instructors) || [];
          });
        });
        return students;
      });
  }));
}
