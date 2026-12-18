/* ---- Talking to Banner ----------------------------------------------------
 *
 * Every call goes through here, so the two things Banner is inconsistent about
 * — which headers it wants and whether an endpoint lives under /ssb — are
 * settled once rather than at each call site.
 */

/* Which Banner app this page belongs to. The console runs in Faculty
 * Self-Service; on the student host the same bundle is the GPA bridge (see
 * 65-bridge.js), and what it asks for lives under Student Self-Service. */
var APP = /^\/StudentSelfService(\/|$)/i.test(location.pathname)
  ? "StudentSelfService" : "FacultySelfService";
var base = location.origin + "/" + APP;

/* ---- How hard the console is asking Banner ---------------------------------
 *
 * Banner has answered a very large group's requests with a web page instead
 * of data. If that is Banner turning away too many requests, where its limit
 * lies (how many, how fast, how many at once) is not known. So every request
 * to Banner goes through bannerFetch and is counted. The first time Banner
 * pushes back, the browser console says how hard the console had been
 * asking, and when Banner answers with data again, how long that took. The
 * same log, with every route's answers counted, is in Settings, so it can be
 * read and copied without opening the browser's console.
 *
 * Pushback is a 429, a 5xx, no answer at all, or a web page from a route that
 * has already answered with data. A route still being found can answer with
 * the app shell, and that is a wrong guess, not pushback. Only endpoint families and
 * counts are kept: no addresses, because a photo's carries a UIN. Episodes
 * past the fifth are not reported, so a long outage can't flood the console.
 * The student host's bridge is a separate page with its own requests, and is
 * not counted here. */
var reqLog = { times: [], fams: [], n: 0, inFlight: 0, peakInFlight: 0,
               since: null, episodes: 0, byFam: {}, trouble: [], first: null,
               dataSeen: false };

/* At most this many requests to Banner at once, whoever asks. Each caller's
 * pool kept its own six, so a group's searches, contact cards and photos
 * together had twelve out at a time, and a session that ended had just seen
 * two thousand requests in a minute. The rest wait their turn here. */
var FETCH_AT_ONCE = 6, fetchWaiting = [], fetchBusy = 0;

/* ---- Pacing -----------------------------------------------------------------
 *
 * As fast as Banner will take, and slower at the first sign it is straining.
 *
 * - A pace: no faster than PACE_DEFAULT a second overall, whoever asks. A tab
 *   has sent 3,500 requests at 17 a second without trouble, so this is a
 *   ceiling for a runaway, not a brake.
 * - Searches have their own, SEARCH_DEFAULT a minute (searchTurn). Three
 *   sessions Banner ended began with an HTTP 500 from the student search, one
 *   after 433 searches in a minute, while records, cards and photos answered
 *   fine; at 120 a minute a 739-student group loaded without trouble.
 * - Strain (paceSlow) halves both and holds everything for PACE_COOL: a 429,
 *   a 5xx, no answer, or a route whose answers have become much slower than
 *   its first ones (noteSpeed). The last session ended five requests after its
 *   first 500, too late to back off from, so slowness is watched as the
 *   earlier warning. Then clean answers earn the speed back, a little at a
 *   time, up to the settings.
 * - Learned: when Banner signs the user out anyway, the search limit drops to
 *   three quarters of the searches in the minute before (learnSearchLimit),
 *   and is kept, so the next session stays under where this one ended.
 * - A budget: after BUDGET_DEFAULT requests in a session the console pauses
 *   and asks before going on (onPace), rather than running into a limit that
 *   ends the session for every Banner tab at once.
 *
 * All three limits are in Settings; 0 turns one off. */
var PACE_KEY = "banner_plus_pace", PACE_DEFAULT = 20, PACE_COOL = 5000, PACE_CLEAN = 25;
var BUDGET_KEY = "banner_plus_budget", BUDGET_DEFAULT = 3000;
var pace = { rate: null, next: 0, hold: 0, clean: 0, lastSlow: 0, slowed: 0, timer: null,
             sent: 0, allow: null, paused: false, watchers: [], why: [] };

/* Searches a minute. Halved by strain down to SEARCH_LEAST; ten clean
 * searches earn back SEARCH_STEP. A sign-out lowers the setting itself, but
 * never below SEARCH_FLOOR, the rate a 739-student group loaded at. */
var SEARCH_KEY = "banner_plus_searches", SEARCH_DEFAULT = 300, SEARCH_FLOOR = 120;
var SEARCH_LEAST = 30, SEARCH_STEP = 30, SEARCH_CLEAN = 10;
var SEARCH = { rate: null, next: 0, hold: 0, clean: 0, learned: null };

function storedCount(key, dflt) {
  var n;
  try { n = localStorage.getItem(key); } catch (e) { n = null; }
  n = n === null ? NaN : parseInt(n, 10);
  return isFinite(n) && n >= 0 ? n : dflt;
}
function paceMax() { return storedCount(PACE_KEY, PACE_DEFAULT); }
function requestBudget() { return storedCount(BUDGET_KEY, BUDGET_DEFAULT); }
function searchMax() { return storedCount(SEARCH_KEY, SEARCH_DEFAULT); }
function setPaceMax(n) {
  try { localStorage.setItem(PACE_KEY, String(n)); } catch (e) {}
  pace.rate = null;
  fetchPump();
}
function setRequestBudget(n) {
  try { localStorage.setItem(BUDGET_KEY, String(n)); } catch (e) {}
  pace.allow = null;
  fetchPump();
}
function setSearchMax(n) {
  try { localStorage.setItem(SEARCH_KEY, String(n)); } catch (e) {}
  SEARCH.rate = null;
}
function paceRate() {
  var m = paceMax();
  if (!m) return 0;
  if (pace.rate === null || pace.rate > m) pace.rate = m;
  return pace.rate;
}
function searchRate() {
  var m = searchMax();
  if (!m) return 0;
  if (SEARCH.rate === null || SEARCH.rate > m) SEARCH.rate = m;
  return SEARCH.rate;
}
// How many may be sent before asking: the budget, from where it was last granted.
function paceAllow() {
  var b = requestBudget();
  if (!b) return Infinity;
  if (pace.allow === null) pace.allow = b;
  return pace.allow;
}
function onPace(fn) { pace.watchers.push(fn); }
function paceTell() { pace.watchers.forEach(function (fn) { try { fn(); } catch (e) {} }); }
// "Keep going": another budget's worth, from here.
function paceGoOn() {
  pace.allow = pace.sent + (requestBudget() || Infinity);
  pace.paused = false;
  paceTell();
  fetchPump();
}

/* A search's turn: spaced at the search rate, and held while Banner strains.
 * Searches wait in a queue rather than each being given a time, so that a
 * click can move one already waiting to the front (searchHurry): a group's
 * load starts its students' searches well before their turn comes. key is
 * the UIN, for that. */
var searchWaiting = [], searchTimer = null, searchHurried = {};
function searchTurn(key) {
  var urgent = urgency > 0 || !!(key && searchHurried[key]);
  if (key) delete searchHurried[key];
  return new Promise(function (go) {
    queueIn(searchWaiting, { go: go, urgent: urgent, key: key });
    searchPump();
  });
}
function searchHurry(key) {
  for (var i = 0; i < searchWaiting.length; i++) {
    var x = searchWaiting[i];
    if (x.key !== key) continue;
    if (!x.urgent) { searchWaiting.splice(i, 1); x.urgent = true; queueIn(searchWaiting, x); searchPump(); }
    return;
  }
  // Not in the queue yet (the first search, still finding which kind Banner
  // takes): it goes first when it gets there.
  searchHurried[key] = true;
}
// An urgent search takes the next turn, and the ones waiting move back one.
function searchPump() {
  while (searchWaiting.length) {
    var rate = searchRate(), now = Date.now(), x = searchWaiting[0];
    var at = !rate ? 0 : x.urgent ? SEARCH.hold : Math.max(SEARCH.next, SEARCH.hold);
    if (at > now) {
      if (!searchTimer) searchTimer = setTimeout(function () { searchTimer = null; searchPump(); }, at - now);
      return;
    }
    if (rate) SEARCH.next = Math.max(SEARCH.next, now) + 60000 / rate;
    searchWaiting.shift().go();
  }
}

/* ---- What the user is waiting for ------------------------------------------
 *
 * A click goes first. Opening a student while a big group loads used to wait
 * behind the group's own searches, records and cards, in the order they were
 * asked. Now whatever a click asks for, and what follows from it, is urgent:
 * it goes ahead of everything waiting for a slot (fetchSlot), for the lane
 * (laneRun) and for a search's turn (searchTurn). It still waits for what is
 * already out, and a record still goes alone.
 *
 * ES5 has no way to follow a chain of promises, so urgency is a counter set
 * while urgently(fn) runs, read when a request joins a queue, and carried
 * across a .then by keepUrgency, and across a pool by pool itself. */
var urgency = 0;
function urgently(fn) {
  urgency++;
  try { return fn(); } finally { urgency--; }
}
// A callback that runs as urgently as the code that made it.
function keepUrgency(fn) {
  if (!urgency) return fn;
  return function () {
    var self = this, args = arguments;
    return urgently(function () { return fn.apply(self, args); });
  };
}
// Ahead of everything not urgent, behind anything urgent already waiting.
function queueIn(q, x) {
  if (!x.urgent) { q.push(x); return; }
  var i = 0;
  while (i < q.length && q[i].urgent) i++;
  q.splice(i, 0, x);
}

function fetchSlot() {
  var urgent = urgency > 0;
  return new Promise(function (go) {
    queueIn(fetchWaiting, { go: go, urgent: urgent });
    fetchPump();
  });
}
function fetchDone() {
  fetchBusy--;
  fetchPump();
}
/* An urgent request is not held by the budget's pause (a click is a handful
 * of requests the user asked for) or spaced behind the ones waiting, but it
 * does wait out strain. */
function fetchPump() {
  while (fetchWaiting.length && fetchBusy < FETCH_AT_ONCE) {
    var urgent = fetchWaiting[0].urgent;
    if (pace.sent >= paceAllow() && !urgent) {
      if (!pace.paused) { pace.paused = true; paceTell(); }
      return;
    }
    var now = Date.now(), rate = paceRate();
    var at = rate ? (urgent ? pace.hold : Math.max(pace.next, pace.hold)) : 0;
    if (at > now) {
      if (!pace.timer) pace.timer = setTimeout(function () { pace.timer = null; fetchPump(); }, at - now);
      return;
    }
    if (rate) pace.next = Math.max(pace.next, now) + 1000 / rate;
    fetchBusy++;
    pace.sent++;
    fetchWaiting.shift().go();
  }
}
/* Strain: slow both to half, and hold everything a while. Several requests
 * are out at once, so one bad stretch answers several times; it is one
 * slowing. */
function paceSlow(why) {
  var now = Date.now(), rate = paceRate(), sr = searchRate();
  if ((!rate && !sr) || now - pace.lastSlow < PACE_COOL) return;
  pace.lastSlow = now;
  pace.slowed++;
  if (pace.why.length < 5) pace.why.push(why);
  pace.clean = 0; SEARCH.clean = 0;
  if (rate) { pace.rate = Math.max(1, Math.floor(rate / 2)); pace.hold = now + PACE_COOL; }
  if (sr) {
    SEARCH.rate = Math.max(SEARCH_LEAST, Math.floor(sr / 2));
    SEARCH.hold = now + PACE_COOL;
    SEARCH.next = Math.max(SEARCH.next, SEARCH.hold);
  }
  console.warn("[console] Slowed to " + (rate ? pace.rate + " requests a second" : "no pace") +
    (sr ? " and " + SEARCH.rate + " searches a minute" : "") + " after " + why + ".");
}
function paceClean(family) {
  if (SEARCH.rate !== null && /searchResults$/.test(family) && ++SEARCH.clean >= SEARCH_CLEAN) {
    SEARCH.clean = 0;
    SEARCH.rate = Math.min(searchMax(), SEARCH.rate + SEARCH_STEP);
  }
  if (pace.rate === null || ++pace.clean < PACE_CLEAN) return;
  pace.clean = 0;
  if (pace.rate < paceMax()) pace.rate++;
}

/* How long each route takes to answer, from the request leaving to Banner's
 * reply. A route's first SPEED_BASE answers set what it usually takes; when
 * the last SPEED_RECENT, by their median, take SLOW_TIMES as long and at
 * least SLOW_MARGIN more, Banner is straining, whatever the status says.
 * Every time is kept (up to a limit) for the log. */
var SPEED_BASE = 10, SPEED_RECENT = 5, SLOW_TIMES = 3, SLOW_MARGIN = 750;
var speed = {};

function median(a) {
  var b = a.slice().sort(function (x, y) { return x - y; });
  return b.length ? b[Math.floor(b.length / 2)] : 0;
}

function noteSpeed(family, ms) {
  var s = speed[family] || (speed[family] = { all: [], recent: [], base: null, slow: 0 });
  if (s.all.length < 20000) s.all.push(ms);
  if (s.base === null) {
    if (s.all.length >= SPEED_BASE) s.base = median(s.all);
    return;
  }
  s.recent.push(ms);
  if (s.recent.length > SPEED_RECENT) s.recent.shift();
  var m = median(s.recent);
  if (s.recent.length === SPEED_RECENT && m >= SLOW_TIMES * s.base && m >= s.base + SLOW_MARGIN) {
    s.recent = [];
    s.slow++;
    paceSlow(family + " answering in " + took(m) + ", from " + took(s.base));
  }
}

/* Signed out with searches going: the limit drops to three quarters of the
 * searches sent in the minute before, kept in Settings for the next session.
 * Fewer than SEARCH_FLOOR in that minute says the searches were not what
 * ended it (an idle session times out too), so nothing is learned. */
function learnSearchLimit() {
  var L = reqLog, now = Date.now(), n = 0;
  for (var i = L.times.length - 1; i >= 0 && now - L.times[i] <= 60000; i--)
    if (/searchResults$/.test(L.fams[i])) n++;
  var m = searchMax(), to = Math.max(SEARCH_FLOOR, Math.floor(n * 0.75));
  if (n < SEARCH_FLOOR || (m && to >= m)) return;
  setSearchMax(to);
  SEARCH.learned = { from: n, to: to };
  console.warn("[console] Signed out after " + n + " searches in a minute: searches are now " +
    "kept to " + to + " a minute (Settings).");
}

/* Signed out. Once a session ends, Banner answers every request with its
 * sign-in page, after a redirect. A tab that went on asking sent 972 searches
 * for a group of 81 to that page, and, since none of those routes had ever
 * answered with data, counted every one as data. So after SIGNED_OUT_AFTER
 * such answers in a row, with no data between, the console stops asking:
 * every request fails at once with SIGNED_OUT, and nothing reaches Banner,
 * until a class or group is clicked again (newView), which lets one more
 * try through. */
var SIGNED_OUT_AFTER = 4;
var SIGNED_OUT = "Banner has signed you out. Sign in to Banner again, then click a class or group";
var signedOut = { streak: 0, out: false, watchers: [] };

function onSignedOut(fn) { signedOut.watchers.push(fn); }

// Routes about no student, cheap to ask again, that say whether the session
// is alive: the probe asks the last of these to answer with data.
var SESSION_PROBES = { "studentPagesCommonSearch/fetchTerms": 1, "courseList/courseList": 1 };

function signOut(family, n, r) {
  signedOut.out = true;
  learnSearchLimit();
  noteTrouble(family, "signed out", n, true, landedOn(r));
  console.warn("[console] " + SIGNED_OUT + ". Stopped asking " + rateReport(Date.now()));
  signedOut.watchers.forEach(function (fn) { try { fn(); } catch (e) {} });
}

function probeSession(family, n, r) {
  var g = signedOut.good;
  signedOut.probing = true;
  sendFetch("probe", g.url, g.opts, false).then(function (p) {
    signedOut.probing = false;
    var page = /text\/html/i.test(p.headers.get("content-type") || "");
    if (p.ok && !page) { signedOut.streak = 0; return; }
    if (page && p.redirected) signOut(family, n, r);
  }, function () { signedOut.probing = false; });
}
/* After a sign-out, the next session starts with a whole budget, and at the
 * full pace: the search limit already learned from this one. */
function trySignedIn() {
  if (signedOut.out) {
    pace.allow = pace.sent + (requestBudget() || Infinity);
    pace.rate = null; SEARCH.rate = null;
  }
  signedOut.out = false;
  signedOut.streak = 0;
}

function signedOutError() {
  var e = new Error(SIGNED_OUT);
  e.page = true;
  e.signedOut = true;
  return e;
}

function bannerFetch(family, url, opts, wantPage) {
  if (signedOut.out) return Promise.reject(signedOutError());
  return fetchSlot().then(function () {
    if (signedOut.out) { fetchDone(); throw signedOutError(); }
    return sendFetch(family, url, opts, wantPage).then(function (r) { fetchDone(); return r; },
      function (e) { fetchDone(); throw e; });
  });
}

function sendFetch(family, url, opts, wantPage) {
  var L = reqLog, n = ++L.n;
  if (L.times.length < 50000) { L.times.push(Date.now()); L.fams.push(family); }
  if (++L.inFlight > L.peakInFlight) L.peakInFlight = L.inFlight;
  var f = L.byFam[family] || (L.byFam[family] =
    { asked: 0, data: 0, pages: 0, refused: {}, redirected: 0, lost: 0 });
  f.asked++;
  var sent = Date.now();
  return fetch(url, opts).then(function (r) {
    L.inFlight--;
    r.bpTook = Date.now() - sent;
    // What was asked, for probeSession to ask again; kept in memory only.
    r.bpRequest = { url: url, opts: opts };
    r.bpMethod = (opts && opts.method) || "GET";
    noteAnswer(family, r, wantPage, n);
    return r;
  }, function (e) {
    L.inFlight--;
    f.lost++;
    // A redirect to a sign-in page on another host is refused by the browser
    // before Banner's answer is seen, so a session that ends can look like
    // this rather than like a page.
    noteTrouble(family, "no answer: " + (e && e.message || e), n, false);
    throw e;
  });
}

function pushback(family, r, wantPage) {
  if (r.status === 429 || r.status >= 500) return "HTTP " + r.status;
  var html = /text\/html/i.test(r.headers.get("content-type") || "");
  // prefixFor is the routes that have answered with data: see withPrefix.
  if (r.ok && html && !wantPage && prefixFor[family]) return "a web page";
  // Not a 401 or 403, even from a route that has answered before: Banner
  // refuses some routes student by student (curriculum, for a student in
  // none of your sections), and that is the answer, not pushback. They are
  // still counted, by route, in the log.
  return null;
}

function secs(ms) { return (ms / 1000).toFixed(1) + " s"; }
// How long an answer took: milliseconds under a second.
function took(ms) { return ms < 1000 ? Math.round(ms) + " ms" : secs(ms); }

function rateReport(now) {
  var L = reqLog, t = L.times, last10 = 0, last60 = 0, busiest = 0, by = {}, j = 0;
  for (var i = 0; i < t.length; i++) {
    if (now - t[i] <= 10000) last10++;
    if (now - t[i] <= 60000) { last60++; by[L.fams[i]] = (by[L.fams[i]] || 0) + 1; }
    while (t[i] - t[j] > 10000) j++;
    if (i - j + 1 > busiest) busiest = i - j + 1;
  }
  var mix = Object.keys(by).sort(function (a, b) { return by[b] - by[a]; })
    .map(function (f) { return f + " " + by[f]; }).join(", ");
  var span = t.length ? now - t[0] : 0;
  return "at request " + L.n + ", " + secs(span) + " after the first (" +
    (span ? (L.n / (span / 1000)).toFixed(1) : "?") + " a second on average). " +
    "Last 10 s: " + last10 + ". Last 60 s: " + last60 + (mix ? " (" + mix + ")" : "") + ". " +
    "Busiest 10 s: " + busiest + ". Most at once: " + L.peakInFlight + ".";
}

function noteAnswer(family, r, wantPage, n) {
  var L = reqLog, f = L.byFam[family], why = pushback(family, r, wantPage);
  var html = r.ok && !wantPage && /text\/html/i.test(r.headers.get("content-type") || "");
  if (r.redirected) f.redirected++;
  if (!r.ok) f.refused[r.status] = (f.refused[r.status] || 0) + 1;
  // A page is a page, whether or not its route has answered with data yet.
  else if (why || html) f.pages++;
  else f.data++;
  /* Pages in a row say something is wrong, but not what: a session that has
   * ended, or one route Banner is failing on. Contact cards once answered
   * HTTP 500 and then pages while classes and terms still answered, and
   * taken for sign-out that stopped a working tab. So the console asks once
   * more for something that answered with data earlier, and only a page
   * there too means signed out. With nothing that has answered yet, there is
   * nothing to ask, and the pages are the answer. */
  if (html && r.redirected) {
    if (++signedOut.streak >= SIGNED_OUT_AFTER && !signedOut.out && !signedOut.probing) {
      if (!signedOut.good) signOut(family, n, r);
      else probeSession(family, n, r);
    }
  } else if (r.ok && !html) {
    signedOut.streak = 0;
    if (!why && family !== "probe") { paceClean(family); noteSpeed(family, r.bpTook); }
    if (!wantPage && family !== "probe" && /^GET$/i.test((r.bpMethod || "GET")) && SESSION_PROBES[family])
      signedOut.good = r.bpRequest;
  }
  if (why) { noteTrouble(family, why, n, r.redirected, landedOn(r)); return; }
  if (L.since && r.ok) {
    if (L.episodes <= 5)
      console.warn("[console] Banner answered with data again " + secs(Date.now() - L.since.at) +
        " later, after " + (L.n - L.since.n) + " more requests, " + L.since.refused +
        " of them also pushed back.");
    L.since = null;
  }
}

/* Every answer that went wrong is kept (the first two hundred), with the
 * request it answered, so the log can say whether trouble began at the fiftieth
 * request or the five hundredth, and how fast they had been going. */
/* Where a redirect ended: the host if it isn't this one, and the first three
 * steps of the path. Never the query, which can carry a student's ID. It is
 * the only clue to which page Banner sent: a sign-in page, an error page, the
 * app's front page. */
function landedOn(r) {
  if (!r || !r.redirected || !r.url) return "";
  var u;
  try { u = new URL(r.url); } catch (e) { return ""; }
  return (u.host === location.host ? "" : u.host) + "/" +
    u.pathname.split("/").filter(Boolean).slice(0, 3).join("/");
}

function noteTrouble(family, why, n, redirected, to) {
  var L = reqLog, now = Date.now();
  var t = { n: n, at: L.times.length ? now - L.times[0] : 0, family: family, why: why,
            redirected: !!redirected, to: to || "" };
  if (L.trouble.length < 200) L.trouble.push(t);
  if (!L.first) { L.first = t; t.rate = rateReport(now); }
  /* Strain is an error or silence. A page is not: after a redirect it is the
   * sign-in page (signedOut deals with that), and otherwise one route
   * failing, as photos can, which slowing everything would not mend. */
  if (/^HTTP (429|5\d\d)$|^no answer/.test(why)) paceSlow(why + " for " + family);
  if (L.since) { L.since.refused++; return; }
  L.since = { at: now, n: L.n, refused: 0 };
  if (++L.episodes <= 5)
    console.warn("[console] Banner pushed back (" + why + " for " + family + ")" +
      (redirected ? " after a redirect" : "") + " " + rateReport(now));
}

/* The student host's requests, made by the Banner Plus tab there for this
 * console (65-bridge). They are not this page's, so they are counted apart;
 * but they share the user's Banner sign-in, so a log of one without the other
 * would hide half of what Banner saw. A bridge from before answers said how
 * many they cost counts its answers only. */
var hostLog = { answers: 0, failed: 0, made: 0, unknown: 0 };

function noteBridgeAnswer(m) {
  hostLog.answers++;
  if (!m.ok) hostLog.failed++;
  if (typeof m.made === "number") hostLog.made += m.made;
  else hostLog.unknown++;
}

/* The first trouble after request n, for the status line of a view that
 * began there. */
function troubleSince(n) {
  return reqLog.trouble.filter(function (t) { return t.n > n; })[0] || null;
}

/* The whole log as text, to read in Settings and to paste into a bug report.
 * Routes and counts only, like the console's lines: no addresses. */
function requestReport() {
  var L = reqLog, now = Date.now(), span = L.times.length ? now - L.times[0] : 0;
  if (!L.n) return "No requests to Banner yet.";
  var out = [];
  out.push(L.n + " requests to Banner since this tab opened, over " + secs(span) +
    ". Most at once: " + L.peakInFlight + ".");
  if (!L.first) out.push("No trouble: every answer was data, or a refusal while finding a route.");
  else {
    out.push("First trouble: " + L.first.why + " for " + L.first.family +
      (L.first.redirected ? " after a redirect" + (L.first.to ? " to " + L.first.to : "") : "") +
      ", " + L.first.rate);
    out.push("Trouble in all: " + L.trouble.length + (L.trouble.length >= 200 ? " or more" : "") +
      " answers, in " + L.episodes + " stretch" + (L.episodes === 1 ? "" : "es") + "." +
      (L.since ? " Still going: nothing but trouble since request " + L.since.n + "." : ""));
    out.push("Trouble by request: " + L.trouble.slice(0, 12).map(function (t) {
      return "#" + t.n + " " + t.why + " (" + t.family.split("/")[0] + ", " + secs(t.at) +
        (t.to ? ", to " + t.to : "") + ")";
    }).join("; ") + (L.trouble.length > 12 ? "; …" : "") + ".");
  }
  var pm = paceMax(), pb = requestBudget(), sm = searchMax();
  out.push("Pace: " + (pm ? "at most " + pm + " a second" +
      (pace.slowed ? ", slowed " + pace.slowed + " time" + (pace.slowed === 1 ? "" : "s") +
       ", now " + paceRate() : "") : "no limit") +
    ". Searches: " + (sm ? "at most " + sm + " a minute, now " + searchRate() : "no limit") +
    (SEARCH.learned ? " (lowered after " + SEARCH.learned.from + " in the minute before a sign-out)" : "") +
    ". Budget: " + (pb ? pb + " a session" + (pace.paused ? ", paused at " + pace.sent : "") : "no limit") + ".");
  if (pace.why.length) out.push("Slowed for: " + pace.why.join("; ") + (pace.slowed > pace.why.length ? "; …" : "") + ".");
  if (hostLog.answers)
    out.push("Student Self-Service, through the Banner Plus tab there: " + hostLog.made +
      " requests for " + hostLog.answers + " answers" +
      (hostLog.unknown ? " (" + hostLog.unknown + " from an older tab, not counted)" : "") +
      (hostLog.failed ? ", " + hostLog.failed + " failed" : "") + ".");
  out.push("By route:");
  Object.keys(L.byFam).sort().forEach(function (k) {
    var f = L.byFam[k], bits = [f.asked + " asked", f.data + " data"];
    if (f.pages) bits.push(f.pages + " pages");
    Object.keys(f.refused).forEach(function (st) { bits.push("HTTP " + st + " ×" + f.refused[st]); });
    if (f.redirected) bits.push(f.redirected + " redirected");
    if (f.lost) bits.push(f.lost + " no answer");
    var sp = speed[k];
    if (sp && sp.all.length) bits.push("answered in " + took(median(sp.all)) + " typically" +
      (sp.base !== null ? ", " + took(sp.base) + " at first" : "") +
      ", " + took(median(sp.all.slice(-20))) + " lately, slowest " + took(Math.max.apply(null, sp.all)));
    out.push("  " + k + ": " + bits.join(", "));
  });
  return out.join("\n");
}

/* Look like Banner's own AJAX. Its recorded requests carry
 * X-Requested-With and, on several endpoints, X-Synchronizer-Token; without
 * them courseList/courseList answers 401 even though the session is valid and
 * the path is right. The token is only sent when one was found on the page —
 * inventing a value would be worse than omitting it. */
function apiHeaders(extra) {
  var h = { Accept: "application/json", "X-Requested-With": "XMLHttpRequest" };
  if (TOKEN) h["X-Synchronizer-Token"] = TOKEN;
  for (var k in extra || {}) h[k] = extra[k];
  return h;
}

/* A 401 or 403 can mean the headers were wrong rather than the caller being
 * unwelcome, so a rejected request is retried bare once. Which one worked is
 * remembered per family, the same way the path prefix is. */
var bareFor = {};

function pause(ms) {
  return new Promise(function (r) { setTimeout(r, ms); });
}

/* A 200 that is a web page, not data. fetch follows a redirect without
 * saying so, so a session that has ended answers every call with the sign-in
 * page it was sent to. A very large group's registrations have come back
 * this way. Parsed as JSON it surfaced as "Unexpected token '<'", which said
 * nothing about what happened. The page's title is kept in the message
 * because it is the only clue to which page Banner sent.
 * e.page marks it, so a caller can tell it from a refusal or a bad record. */
function readJSON(r, family) {
  return r.text().then(function (t) {
    if (/^\s*</.test(t)) {
      var m = /<title[^>]*>([^<]*)</i.exec(t);
      var title = m ? m[1].replace(/\s+/g, " ").trim() : "";
      if (DEBUG) console.log("[console] " + family + " answered with a page" +
        (r.redirected ? ", redirected to " + r.url : ""));
      var e = new Error("Banner sent a web page instead of data" +
        (title ? " (\u201c" + title + "\u201d)" : ""));
      e.page = true;
      throw e;
    }
    return JSON.parse(t);
  });
}

function fetchAs(family, url, accept, read) {
  function go(bare) {
    return bannerFetch(family, url, {
      credentials: "same-origin",
      headers: bare ? { Accept: accept } : apiHeaders({ Accept: accept })
    }, /html/.test(accept)).then(function (r) {
      if (!r.ok) { var e = new Error("HTTP " + r.status); e.status = r.status; throw e; }
      return read(r);
    });
  }
  /* A 401 here has been seen to be transient — the identical request, bare,
   * succeeded moments later — so it is retried rather than treated as a
   * refusal. Order: with headers, bare, then bare once more after a pause.
   * Banner answers 404 for a URL it does not serve, so a 401 never means the
   * endpoint is wrong. */
  function transient(e) { return e.status === 401 || e.status === 403; }

  if (bareFor[family]) return go(true);
  return go(false).catch(function (e) {
    if (!transient(e)) throw e;
    return go(true).then(function (j) {
      bareFor[family] = true;
      if (DEBUG) console.log("[console] " + family + " prefers no custom headers");
      return j;
    }, function (e2) {
      if (!transient(e2)) throw e2;
      if (DEBUG) console.log("[console] " + family + " " + e2.message + " — retrying once");
      return pause(600).then(function () { return go(true); });
    });
  });
}

function fetchJSON(family, url) {
  return fetchAs(family, url, "application/json", function (r) { return readJSON(r, family); });
}

/* Not everything Banner answers is JSON. The course-detail family — the
 * description, the prerequisites, the restrictions — returns HTML fragments,
 * because Banner's own screen drops them straight into a modal. Same prefix
 * resolution, same header dance, same 401 retry; only the parse differs, and
 * turning a fragment into text happens later, where there is a DOM to do it
 * with. */
function fetchHTML(family, url) {
  return fetchAs(family, url, "text/html, */*", function (r) { return r.text(); });
}

/* Banner mixes its path conventions. Recordings show
 * ssb/registrationHistory and ssb/studentPagesCommonSearch under /ssb, while
 * sectionDetails and courseDetails sit directly under the app root; classList
 * and courseList are reached as "../classList/…" from /ssb/classListApp/,
 * so they are under /ssb too.
 *
 * Encoding that as a table invites exactly the bug it is meant to prevent —
 * omitting /ssb for courseList is what made this find no classes at all. So
 * each family tries /ssb first, falls back to the bare root, and the winner is
 * remembered for the session. A wrong prefix 404s, which is a clean signal. */
var prefixFor = {};

function withPrefix(family, run) {
  var order = prefixFor[family] ? [prefixFor[family]] : ["/ssb/", "/"];
  var i = 0, page = null;
  function attempt() {
    if (i >= order.length) {
      return Promise.reject(new Error(family + ": not found under /ssb/ or /"));
    }
    var p = order[i++];
    return run(p).then(function (j) {
      if (!prefixFor[family]) {
        prefixFor[family] = p;
        if (DEBUG) console.log("[console] " + family + " -> " + p);
      }
      return j;
    }, function (e) {
      // Any other status is the right route refusing, and is the answer.
      // Retried, it came back as the other prefix's 404.
      var st = /HTTP (\d{3})/.exec(String(e && e.message));
      if (e && e.page) page = page || e;
      if (i < order.length && (!st || st[1] === "404")) return attempt();
      // A page from the right route, then the wrong route's 404: the page is
      // what happened, and a 404 would send the reader looking at the URL.
      throw (page && st && st[1] === "404") ? page : e;
    });
  }
  return attempt();
}

function apiGet(family, qs) {
  return withPrefix(family, function (p) {
    return fetchJSON(family, base + p + family + (qs ? "?" + qs : ""));
  });
}

function apiText(family, qs) {
  return withPrefix(family, function (p) {
    return fetchHTML(family, base + p + family + (qs ? "?" + qs : "")).then(function (t) {
      /* A 200 carrying a whole HTML document is the app shell or a login page,
       * not a fragment. This is the photo trap in another costume: a wrong
       * route that answers 200 instead of 404 teaches the resolver the wrong
       * prefix, and every later call in the family follows it. Rejecting it
       * here means the fallback still happens. */
      if (/<!doctype|<html[\s>]/i.test(t))
        throw new Error(family + ": a whole page, not a fragment");
      return t;
    });
  });
}

function postJSON(family, body) {
  return withPrefix(family, function (p) {
    return bannerFetch(family, base + p + family, {
      method: "POST", credentials: "same-origin",
      headers: apiHeaders({ "Content-Type": "application/json" }),
      body: JSON.stringify(body)
    }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " " + family);
      return readJSON(r, family);
    });
  });
}

/* One student at a time, for registration history.
 *
 * Banner keeps a current student in the login session; its own registration
 * history page has no student in its address and reads it from there. Asked
 * about several students at once, it answered one with another's record,
 * often a classmate's, and asking again failed the same way while photos and
 * other records were still loading. So a history request waits until nothing
 * else about a student is in flight, and nothing about a student starts until
 * it is answered. The rest (photos, contact cards, curriculum) still run side
 * by side with each other, as before. A student search is not in the lane:
 * it names nobody, and returns a list (lookupByUIN). That it leaves Banner's
 * current student alone is inferred from what it is, as the current student
 * itself is inferred from the symptom.
 *
 * First come, first served, but for urgent requests (see urgently): a request
 * waiting its turn is not overtaken by one that isn't, so a stream of photos
 * cannot hold a history request off indefinitely. A job must
 * not wait on the lane itself, or it would wait for its own turn. */
var lane = { shared: 0, alone: false, queue: [] };

function laneRun(alone, job) {
  var urgent = urgency > 0;
  return new Promise(function (res, rej) {
    queueIn(lane.queue, { alone: alone, job: job, res: res, rej: rej, urgent: urgent });
    lanePump();
  });
}

function lanePump() {
  while (lane.queue.length && !lane.alone) {
    var next = lane.queue[0];
    if (next.alone && lane.shared) return;
    lane.queue.shift();
    if (next.alone) lane.alone = true; else lane.shared++;
    (function (t) {
      var p;
      try { p = Promise.resolve(t.urgent ? urgently(t.job) : t.job()); } catch (e) { p = Promise.reject(e); }
      p.then(t.res, t.rej).then(function () {
        if (t.alone) lane.alone = false; else lane.shared--;
        lanePump();
      });
    })(next);
  }
}

// A request about one student, which may share the lane with others like it.
function aboutStudent(job) { return laneRun(false, job); }

function findToken() {
  var sels = ['meta[name="synchronizerToken"]', 'meta[name="_csrf"]', 'meta[name="csrf-token"]',
              'input[name="synchronizerToken"]', 'input[name="_csrf"]'];
  for (var i = 0; i < sels.length; i++) {
    var n = document.querySelector(sels[i]);
    if (n && (n.content || n.value)) return n.content || n.value;
  }
  for (var k in window) {
    try {
      if (/synchronizer|csrf/i.test(k) && typeof window[k] === "string" && window[k].length > 8)
        return window[k];
    } catch (e) {}
  }
  return null;
}

/* Read once, at load. The token is stamped into the page Banner served and
 * nothing here navigates, so it cannot go stale underneath us. */
var TOKEN = findToken();
if (DEBUG) console.log("[console] synchronizer token:", TOKEN ? "found" : "NOT FOUND");

/* The longest array of objects anywhere in a payload is the list.
 * Banner's envelope key has already differed from its endpoint name once
 * (classlistDetail, lowercase l) and its sibling classListSummary answers
 * under "result", so guessing a key by name is how this keeps breaking. */
function biggestArray(obj, best, seen) {
  best = best || []; seen = seen || [];
  if (!obj || typeof obj !== "object" || seen.indexOf(obj) > -1) return best;
  seen.push(obj);
  if (Array.isArray(obj)) {
    if (obj.length > best.length && obj[0] && typeof obj[0] === "object") best = obj;
    return best;
  }
  Object.keys(obj).forEach(function (k) { best = biggestArray(obj[k], best, seen); });
  return best;
}
