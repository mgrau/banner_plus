/* ---- Putting students on screen -------------------------------------------
 *
 * Opening a section or a group ends here, in setStudents(). Both arrive with
 * different amounts already known — a roster row carries its curriculum, a
 * pasted UIN carries a name and nothing else — so this is where the gaps get
 * filled and the photos stream in.
 *
 * Fetching stays lazy on purpose. A roster is students and photographs;
 * registration history is fetched per student when you open one, or for a
 * selection when you ask for scheduling. Pulling eighty histories to show one
 * face would be slow for no reason and rude to a shared service.
 */

function printPhotoRoster() {
  var group = selectedStudents();
  taskBegin("Laying out roster…");
  var html = photoRosterDoc(group, S.source.label, curLabel(), printCols);
  // Open first, then count. The page count is a courtesy in the status line
  // and should not stand between the click and the print dialog.
  openDoc(html, true);
  pageCount(html, function (pages) {
    idle(group.length + " students · " + printCols + " per row · " +
         pages + " page" + (pages === 1 ? "" : "s"));
  });
}

/* The registrations come first, and they can take a while for a class of
 * eighty, so the window opens at the click and the sheet arrives in it. */
function printPathwayReport() {
  var group = selectedStudents();
  var need = group.filter(function (s) { return !s.history && !s.historyError; });
  var w = null;
  if (need.length) {
    w = window.open("", "_blank");
    if (!w) { alert("Popup blocked — allow popups for this site."); return; }
    try { w.document.write("<p style='font:14px sans-serif'>Loading registrations…</p>"); } catch (e) {}
    taskBegin("Loading registrations… 0/" + need.length);
  }
  hydrate(need, curTerm(), function (d, t) {
    prog("Loading registrations… " + d + "/" + t, d, t);
  }).then(function () {
    openDoc(pathwayReportDoc(group, pathways(), curTerm(), curLabel(), S.source.label), true, w);
    idle("Pathway report: " + group.length + " student" + (group.length === 1 ? "" : "s"));
    if (need.length) renderMain();
  });
}

function setStudents(list, label, source, emptyMessage) {
  photoDiag = { tried: 0, ok: 0, noId: 0, lastURL: null, lastStatus: null, lastType: null };
  S.everyone = S.students = list; S.sel = {}; S.focus = null; S.source = source;
  // A filter is a question about the view it was asked of; a new view starts
  // with everyone shown.
  S.filter = {}; filterOpen = null; filterShown = false; filterQuery = {};
  selAnchor = null;
  S.source.label = label;
  setRightOpen(false);
  renderSide(); renderMain();

  /* Nobody to fetch anything for. Said here rather than by the caller: the
   * photo pass below ends in idle("0 students"), which would land after the
   * caller's own message and quietly replace it with a worse one. */
  if (!list.length) {
    idle(emptyMessage || "nobody in " + label);
    return;
  }

  // Students are in hand; photos are the long tail, so they own most of the bar.
  taskPhase("Photos… 0/" + list.length, 0.15, 1);
  // Photos stream in; the grid is usable before they land. Students who
  // arrived without curriculum — anyone from a pasted group — get it here,
  // now that their registration has supplied a CRN to ask with.
  var needCur = list.filter(function (s) {
    return !s.majors || !s.majors.length || s.majors[0] === "—";
  });
  if (needCur.length) {
    // Contact card first: it needs only a bannerId, so it answers for a
    // student who is in none of your sections. Curriculum adds college and
    // admit term on top, but only where a CRN exists to ask with.
    pool(needCur, CONCURRENCY, function (s) {
      return fetchContactCard(s, s.term || curTerm()).then(function () {
        if (s.crn && !s.admit) return fetchCurriculum(s, s.term || curTerm());
      });
    }).then(function () { renderMain(); });
  }

  pool(list, CONCURRENCY, function (s) {
    return fetchPhoto(s).then(function (uri) {
      s.photo = uri;
      if (uri && s._img) s._img.src = uri;
    });
  }, function (d, t) { prog("Photos… " + d + "/" + t, d, t); })
    .then(function () {
      var msg = list.length + " students";
      if (source.overlap) msg += " · " + source.overlap + " in more than one";
      if (photoDiag.tried && !photoDiag.ok) {
        msg += " · no photos (HTTP " + photoDiag.lastStatus + ", " +
               (photoDiag.lastType || "no content-type") + ")";
        console.warn("[console] photos failed. Last URL:", photoDiag.lastURL,
                     "status", photoDiag.lastStatus, "type", photoDiag.lastType);
      } else if (photoDiag.ok < photoDiag.tried) {
        msg += " · " + photoDiag.ok + "/" + photoDiag.tried + " photos";
      }
      if (photoDiag.noId)
        msg += " · " + photoDiag.noId + " with no ID";
      idle(msg);
    });
}

/* What is on screen, as a list of the sidebar rows it came from. A view is
 * usually one class or one group; shift-click adds more, and the roster is
 * all of them together. A part carries what is needed to load it again, so
 * adding a fourth class reloads three from their parts rather than from the
 * sidebar, which may have been redrawn for another term in between. */
function sectionPart(sec) {
  return { kind: "section", crn: sec.crn, term: sec.term || S.term,
           termLabel: sec.termLabel || S.termLabel, label: sec.label || ("CRN " + sec.crn) };
}
function groupPart(grp) { return { kind: "group", name: grp.name, label: grp.name }; }

function samePart(a, b) {
  if (a.kind !== b.kind) return false;
  if (a.kind === "group") return a.name === b.name;
  // The same CRN is a different class in another term, which "All terms" lists.
  return a.crn === b.crn && (!a.term || !b.term || a.term === b.term);
}

function viewParts() {
  if (!S.source) return [];
  return S.source.kind === "multi" ? S.source.parts.slice() : [S.source];
}

function inView(part) {
  return viewParts().some(function (p) { return samePart(p, part); });
}

/* Shift-click: in the view, it leaves; out of it, it joins. Leaving the last
 * one would be an empty screen nobody asked for, so the last one stays. */
function toggleInView(part) {
  var parts = viewParts();
  var kept = parts.filter(function (p) { return !samePart(p, part); });
  if (kept.length === parts.length) kept.push(part);
  else if (!kept.length) return;
  openView(kept);
}

/* Each open bumps this, and a load that finishes after a later one began is
 * dropped. Shift-clicking three classes in a row starts three loads, and
 * whichever finished last would otherwise be the one left on screen. */
var viewSeq = 0;

function openView(parts) {
  if (!parts.length) {
    viewSeq++;
    S.source = null; S.everyone = S.students = []; S.sel = {}; S.focus = null;
    setRightOpen(false); renderSide(); renderMain();
    return;
  }
  if (parts.length === 1) {
    var p = parts[0];
    if (p.kind === "section") return openSection(p);
    var g = S.groups.filter(function (x) { return x.name === p.name; })[0];
    return g ? openGroup(g) : openView([]);
  }
  openSeveral(parts);
}

function openSection(sec) {
  taskBegin("Loading roster…");
  var part = sectionPart(sec), mine = ++viewSeq;
  S.activeTerm = part.term;
  S.activeLabel = part.termLabel;
  fetchRoster(S.activeTerm, sec.crn).then(function (list) {
    if (mine !== viewSeq) return;
    setStudents(list, part.label, part);
  }).catch(function (e) {
    idle("Roster failed: " + (e.message || e));
  });
}

/* A group is not tied to a term, so under "All terms" it needs a concrete one
 * to resolve against; the term under way is the useful default. */
function groupTerm() {
  if (S.term === ALL_TERMS_CODE) {
    var t = defaultTerm();
    S.activeTerm = t ? t.code : null;
    S.activeLabel = t ? t.description : "";
  } else {
    S.activeTerm = S.term; S.activeLabel = S.termLabel;
  }
}

/* A group's UINs, turned into students. Quiet when onProg is absent, which is
 * how a group loads as one part of a larger view: the view owns the bar. */
function groupStudents(grp, onProg) {
  var uinList = groupUins(grp);
  if (!uinList.length) return Promise.resolve([]);
  if (onProg) {
    taskBegin("Resolving " + uinList.length + " UIN" + (uinList.length === 1 ? "" : "s") + "…");
    // Resolving UINs is the first half of building a group; photos follow.
    taskPhase(null, 0, 0.5);
  }
  return pool(uinList, CONCURRENCY, function (u) {
    return lookupByUIN(u, curTerm()).catch(function (e) {
      console.warn("[console] " + u + ": " + e.message);
      return null;
    });
  }, onProg && function (d, t) { prog("Resolving… " + d + "/" + t, d, t); })
    .then(function (r) {
      var list = r.filter(Boolean);
      if (!list.length) return list;
      // Remember the names we just learned, so editing shows people not numbers.
      var byUin = {};
      list.forEach(function (x) { if (x.uin) byUin[x.uin] = x.name; });
      var changed = false;
      (grp.students || []).forEach(function (m) {
        if (byUin[m.uin] && m.name !== byUin[m.uin]) { m.name = byUin[m.uin]; changed = true; }
      });
      if (changed) saveGroups(S.groups);
      // A search result has no CRN, and both the photo and the curriculum call
      // need one. Their own registration supplies it, so fetch history first
      // — which the schedule and scheduling views want anyway.
      if (onProg) taskPhase("Loading records… 0/" + list.length, 0.35, 0.6);
      return hydrate(list, curTerm(), onProg && function (d, t) {
        prog("Loading records… " + d + "/" + t, d, t);
      }).then(function () {
        list.forEach(function (s) {
          var c = (s.history || []).filter(function (x) {
            return x.termCode === curTerm() && x.crn;
          })[0];
          if (c) s.crn = c.crn;
        });
        if (DEBUG) console.log("[console] group: " + list.filter(function (s) {
          return s.crn; }).length + "/" + list.length + " have a CRN this term");
        return list;
      });
    });
}

function openGroup(grp) {
  groupTerm();
  var part = groupPart(grp), mine = ++viewSeq;
  if (!groupUins(grp).length) {
    // Select it anyway: an empty group still needs to be the highlighted drop
    // target, or there is nowhere to drag the first student to.
    setStudents([], grp.name, part, grp.name + " is empty");
    return;
  }
  groupStudents(grp, true).then(function (list) {
    if (mine !== viewSeq) return;
    if (!list.length) { idle("No students resolved."); return; }
    setStudents(list, grp.name, part);
  });
}

/* Several classes and groups as one roster.
 *
 * The union is by UIN, because anyone in two of them must appear once, and
 * the status line says how many were in more than one: when the question is
 * "who do these share", that number is the answer. Each student keeps the
 * names of the parts they came from, which the table shows.
 *
 * Classes are merged before groups. A roster row already carries curriculum
 * and a CRN; the same student resolved from a group's UIN has neither until
 * it is fetched, so the roster's copy is the one worth keeping.
 *
 * Under "All terms" the classes may come from different terms. The view
 * follows the first class, as one class would, and groups resolve in it. */
function openSeveral(parts) {
  var firstSec = parts.filter(function (p) { return p.kind === "section"; })[0];
  if (firstSec) { S.activeTerm = firstSec.term; S.activeLabel = firstSec.termLabel; }
  else groupTerm();

  var mine = ++viewSeq;
  taskBegin("Loading " + parts.length + " rosters…");
  var order = parts.filter(function (p) { return p.kind === "section"; })
    .concat(parts.filter(function (p) { return p.kind === "group"; }));
  pool(order, 3, function (p) {
    if (p.kind === "section")
      return fetchRoster(p.term, p.crn).catch(function () { return []; });
    var g = S.groups.filter(function (x) { return x.name === p.name; })[0];
    return g ? groupStudents(g).catch(function () { return []; }) : Promise.resolve([]);
  }, function (d, t) { prog("Rosters… " + d + "/" + t, d, t); }).then(function (lists) {
    if (mine !== viewSeq) return;
    var seen = {}, merged = [], rows = 0;
    (lists || []).forEach(function (l, i) {
      (l || []).forEach(function (s) {
        var k = String(s.uin || "").replace(/^0+/, "") || "key:" + s.key;
        rows++;
        if (seen[k]) { seen[k].from.push(order[i].label); return; }
        // A fresh list each time: rosters can come back as the same objects
        // a single-class view drew, and they must not keep this view's labels.
        s.from = [order[i].label];
        seen[k] = s;
        merged.push(s);
      });
    });
    merged.sort(byName);
    var label = parts.map(function (p) { return p.label; }).join(" + ");
    if (label.length > 48) label = parts.length + " classes and groups";
    var both = rows - merged.length;
    setStudents(merged, label, { kind: "multi", parts: parts, overlap: both },
                "nobody in " + label);
  });
}
