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
  }, false).then(function () {
    openDoc(pathwayReportDoc(group, pathways(), curTerm(), curLabel(), S.source.label), true, w);
    idle("Pathway report: " + group.length + " student" + (group.length === 1 ? "" : "s"));
    if (need.length) renderMain();
  });
}

/* A file out of the browser: a link to a blob, clicked. The link goes into
 * the page first, because a click on one that is in no document reaches no
 * listener, and the suite stops the download by listening for it. The BOM is
 * for Excel, which reads a CSV without one as Latin-1 and garbles every
 * accented name. */
function saveFile(name, text, type) {
  var url = URL.createObjectURL(new Blob(["\ufeff", text], { type: type }));
  var a = el("a", { href: url, download: name, style: { display: "none" } });
  app.appendChild(a);
  a.click();
  a.remove();
  // Not at once: the download reads the blob after the click returns.
  setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
}

/* The selected students, or everyone shown, like the printouts, and in the
 * order on screen: a table sorted by major exports sorted by major. */
function exportClassList() {
  var at = {};
  shownOrder.forEach(function (s, i) { at[s.key] = i; });
  var group = selectedStudents().slice().sort(function (a, b) {
    return (at[a.key] || 0) - (at[b.key] || 0);
  });
  var name = classListFileName(S.source.label, curLabel(), S.source.kind);
  saveFile(name, classListCSV(group), "text/csv;charset=utf-8");
  // The words only. idle() would also finish the progress bar, and photos
  // may still be loading under it.
  status.textContent = "Exported " + group.length + " student" + (group.length === 1 ? "" : "s") +
    " to " + name;
}

/* A view's students on screen at once, then everything else as it comes.
 *
 * A class's roster arrives complete. A group's students arrive as their UINs
 * and the names the group remembers, and fillIn looks them up, loads their
 * records and redraws as answers land, so a group of hundreds is on screen
 * in a moment rather than after its last request.
 *
 * Photos: a view up to PHOTOS.atOnce students fetches them all, as before.
 * A bigger one fetches only those scrolled into sight (watchPhoto), since a
 * photo is a request and a table of hundreds shows twenty at a time. Every
 * fetch is skipped for a student who already has the answer from earlier in
 * the session. */
var PHOTOS = { atOnce: 60 };   // an object, so a check can lower it

/* True while a view is still loading its students' records, majors and
 * photos. The GPA and Degree columns wait for it: see hostFetchButton. */
var viewLoading = false;

function setStudents(list, label, source, emptyMessage) {
  photoDiag = { tried: 0, ok: 0, noId: 0, lastURL: null, lastStatus: null, lastType: null };
  S.everyone = S.students = list; S.sel = {}; S.focus = null; S.source = source;
  // A filter is a question about the view it was asked of; a new view starts
  // with everyone shown.
  S.filter = {}; filterOpen = null; filterShown = false; filterQuery = {};
  selAnchor = null;
  S.source.label = label;
  dropPhotoQueue();
  photoLazy = list.length > PHOTOS.atOnce;
  setRightOpen(false);
  renderSide(); renderMain();
  var note = takeCarry(list), mine = viewSeq;
  viewLoading = list.length > 0;

  /* Nobody to fetch anything for. Said here rather than by the caller: the
   * photo pass below ends in idle("0 students"), which would land after the
   * caller's own message and quietly replace it with a worse one. */
  if (!list.length) {
    idle((emptyMessage || "nobody in " + label) + (note ? " · " + note : ""));
    return;
  }

  // Not filled, or filled without a record: opening the group again retries.
  var filling = list.some(function (s) { return s.fromGroup && (!s.filled || !s.history); })
    ? fillIn(list, mine, groupsIn(source)) : Promise.resolve(0);

  /* A group's students are asked about in the order Banner expects: the
   * search, then their record, and only then a contact card or photo. Asked
   * for those first, the moment a group was drawn, Banner answered contact
   * cards with HTTP 500 and then pages, in a session that was otherwise fine.
   * So a view with group students asks for the rest once fillIn is done. */
  var after = filling.busy ? filling : Promise.resolve(0);

  /* Contact card for anyone without a major: it needs only a bannerId, so it
   * answers for a student in none of your sections, which a group's mostly
   * are. Curriculum adds college and admit term, but only for a student in a
   * section you teach: for anyone else's it answers 403. */
  var cards = after.then(function () {
    if (mine !== viewSeq) return;
    var needCard = S.everyone.filter(function (s) {
      return (!s.majors || !s.majors.length || s.majors[0] === "\u2014") && !s.cardTried && askable(s);
    });
    // In the order on screen, so the rows in sight get their majors first.
    var at = {};
    shownOrder.forEach(function (s, i) { at[s.key] = i; });
    needCard.sort(function (a, b) {
      return (a.key in at ? at[a.key] : 1e9) - (b.key in at ? at[b.key] : 1e9);
    });
    return pool(needCard, CONCURRENCY, function (s) {
      var term = s.term || curTerm();
      s.cardTried = true;
      return fetchContactCard(s, term).then(function () {
        if (s.crn && !s.admit && !s.curTried && youTeach(term, s.crn)) {
          s.curTried = true;
          return fetchCurriculum(s, term);
        }
      });
    });
  }).then(function () { if (mine === viewSeq) redrawKeepingPlace(); });

  var photos;
  if (photoLazy) photos = after.then(function () { if (mine === viewSeq) redrawKeepingPlace(); });
  else photos = after.then(function () {
    if (mine !== viewSeq) return;
    var needPhoto = S.everyone.filter(function (s) { return !s.photo && !s.photoTried && askable(s); });
    if (!filling.busy) taskPhase("Photos… 0/" + needPhoto.length, 0.15, 1);
    return pool(needPhoto, CONCURRENCY, function (s) {
      s.photoTried = true;
      return fetchPhoto(s).then(function (uri) {
        s.photo = uri;
        if (uri && s._img) s._img.src = uri;
      });
    }, function (d, t) { if (mine === viewSeq) prog("Photos… " + d + "/" + t, d, t); });
  });

  Promise.all([photos, filling, cards]).then(function (r) {
    if (mine !== viewSeq) return;
    viewLoading = false;
    // The GPA and Degree columns were waiting for this.
    if (S.table && hostColumns()) redrawKeepingPlace();
    if (signedOut.out) { idle(SIGNED_OUT + "."); return; }
    var lost = r[1] || 0;
    var msg = S.everyone.length + " students";
    if (source.overlap) msg += " · " + source.overlap + " in more than one";
    if (source.skipped) msg += " · " + source.skipped + " more past the group limit in Settings";
    if (lost) msg += " · " + lost + " not found in Banner";
    var failed = S.everyone.filter(function (s) {
      return s.fromGroup && (s.found === null || (s.found && !s.history));
    }).length;
    if (failed) msg += " · " + failed + " didn't load: click the group to try again";
    if (photoDiag.tried && !photoDiag.ok) {
      msg += " · no photos (HTTP " + photoDiag.lastStatus + ", " +
             (photoDiag.lastType || "no content-type") + ")";
      console.warn("[console] photos failed. Last URL:", photoDiag.lastURL,
                   "status", photoDiag.lastStatus, "type", photoDiag.lastType);
    } else if (!photoLazy && photoDiag.ok < photoDiag.tried) {
      msg += " · " + photoDiag.ok + "/" + photoDiag.tried + " photos";
    }
    if (photoDiag.noId)
      msg += " · " + photoDiag.noId + " with no ID";
    if (note) msg += " · " + note;
    idle(msg + troubleNote());
  });
}

/* Photos for a big view, as they scroll into sight. Three at a time, and a
 * new view drops whatever the last one still had waiting. */
var photoLazy = false, photoSeen = null, photoWaiting = [], photoBusy = 0;

// Ready to be asked about beyond the search: see setStudents.
function askable(s) { return !s.fromGroup || s.filled; }

function watchPhoto(img, s) {
  if (!photoLazy || s.photo || s.photoTried || !s.uin || !askable(s) ||
      !window.IntersectionObserver) return;
  if (!photoSeen) photoSeen = new IntersectionObserver(function (seen) {
    seen.forEach(function (e) {
      if (!e.isIntersecting) return;
      photoSeen.unobserve(e.target);
      queuePhoto(e.target.bpStudent);
    });
  });
  img.bpStudent = s;
  photoSeen.observe(img);
}

function queuePhoto(s) {
  if (!s || s.photo || s.photoTried || !askable(s)) return;
  s.photoTried = true;
  photoWaiting.push(s);
  pumpPhotos();
}

function pumpPhotos() {
  while (photoBusy < 3 && photoWaiting.length) fetchOnePhoto(photoWaiting.shift());
}

function fetchOnePhoto(s) {
  photoBusy++;
  fetchPhoto(s).then(function (uri) {
    s.photo = uri;
    if (uri && s._img) s._img.src = uri;
  }).then(function () { photoBusy--; pumpPhotos(); });
}

function dropPhotoQueue() {
  // Not fetched, so not tried: the next view that shows them asks.
  photoWaiting.forEach(function (s) { s.photoTried = false; });
  photoWaiting = [];
  if (photoSeen) photoSeen.disconnect();
}

/* Redrawn at most every half second while answers land, so a big group
 * fills in as it goes without being drawn a thousand times. */
var drawSoonTimer = null;
function drawSoon(mine) {
  if (drawSoonTimer) return;
  drawSoonTimer = setTimeout(function () {
    drawSoonTimer = null;
    if (mine === viewSeq) redrawKeepingPlace();
  }, 500);
}

// The groups a view was built from, to remember names they learn.
function groupsIn(source) {
  var names = source.kind === "group" ? [source.name]
    : source.kind === "multi" ? source.parts.filter(function (p) { return p.kind === "group"; })
        .map(function (p) { return p.name; })
    : [];
  return S.groups.filter(function (g) { return names.indexOf(g.name) >= 0; });
}

/* A group's students, filled in, one at a time from search to record: the
 * search gives the handle their record is asked with, and the record comes
 * straight after, rather than every search first. A session Banner ended had
 * sent 553 searches and loaded 79 records; done this way, whatever loads
 * before trouble is whole, and the searches go no faster than the records.
 * Then, for anyone in a section you teach, their curriculum. Whoever the
 * search doesn't find is taken out of the view. Resolves to how many that
 * was. busy says it is under way, so the photo pass leaves the status line
 * to it. */
function fillIn(list, mine, groups) {
  var mates = list.filter(function (s) { return s.fromGroup; });
  var term = curTerm(), batch = { stopped: null };
  var todo = mates.filter(function (s) { return s.found === null || (s.found && !s.history); });
  // Said at once, before the class lists below: the status line must not go
  // on showing the view before this one while they load.
  if (todo.length) taskPhase("Loading " + todo.length + " students… 0/" + todo.length, 0, 0.9);
  var p = seedFromRosters(mates.filter(function (s) { return s.found === null; }), term)
    .then(function (seeded) {
      if (mine !== viewSeq) return;
      if (seeded) drawSoon(mine);
      todo = todo.filter(function (s) { return s.found === null || (s.found && !s.history); });
      if (!todo.length) return;
      var one = function (s) {
        if (mine !== viewSeq) return;
        return findStudent(s).then(function (ok) {
          if (ok && !s.history && mine === viewSeq) return historyIn(batch, s, term);
        });
      };
      return pool(todo, CONCURRENCY, one, function (d, t) {
        if (mine === viewSeq) { prog("Loading students… " + d + "/" + t, d, t); drawSoon(mine); }
      }).then(function () {
        /* Once more for anyone a moment's trouble left out: a search or a
         * record that failed, while Banner strained and the pace held. Not
         * after a page in place of a record (batch.stopped), which is most
         * likely the sign-in page. */
        var again = todo.filter(function (s) { return s.found === null || (s.found && !s.history); });
        if (mine !== viewSeq || !again.length || batch.stopped || signedOut.out) return;
        return pool(again, CONCURRENCY, one, function (d, t) {
          if (mine === viewSeq) prog("Asking again for " + t + "… " + d + "/" + t, d, t);
        });
      });
    }).then(function () {
      if (mine !== viewSeq) return 0;
      rememberNames(groups, mates);
      var lost = mates.filter(function (s) { return s.found === false; });
      if (lost.length) {
        var gone = {};
        lost.forEach(function (s) { gone[s.key] = 1; delete S.sel[s.key]; });
        S.everyone = S.everyone.filter(function (s) { return !gone[s.key]; });
        S.students = S.students.filter(function (s) { return !gone[s.key]; });
      }
      var found = mates.filter(function (s) { return s.found; });
      // One of your sections if they are in one, since that is the CRN
      // the curriculum call will answer for.
      found.forEach(function (s) {
        if (!s.crn) {
          var now = (s.history || []).filter(function (x) { return x.termCode === term && x.crn; });
          var c = now.filter(function (x) { return youTeach(x.termCode, x.crn); })[0] || now[0];
          if (c) s.crn = c.crn;
        }
        s.filled = true;
      });
      redrawKeepingPlace();
      var cur = found.filter(function (s) {
        return s.crn && !s.admit && !s.curTried && youTeach(term, s.crn);
      });
      return pool(cur, CONCURRENCY, function (s) {
        s.curTried = true;
        return fetchCurriculum(s, term);
      }).then(function () {
        if (mine === viewSeq) redrawKeepingPlace();
        return lost.length;
      });
    });
  p.busy = true;
  return p;
}

/* A group's students who are on one of your class lists this term need no
 * search: the list gives their record handle, major, email and level, and a
 * student on it is one Banner will show a contact card and photo for. Lists
 * already loaded this session cost nothing, so they are always used. The
 * rest are a request a section, asked only when there are enough students to
 * look up to be worth it (SEED.at). */
var SEED = { at: 20 };   // an object, so a check can lower it
function seedFromRosters(ask, term) {
  if (!ask.length) return Promise.resolve(0);
  var all = ask.length >= SEED.at;
  var mine = S.allSections.filter(function (x) {
    return x.crn && String(x.term || S.term) === String(term) &&
      (all || rosterKept[String(term) + ":" + x.crn]);
  });
  if (!mine.length) return Promise.resolve(0);
  return pool(mine, CONCURRENCY, function (x) { return keptRoster(term, x.crn); })
    .then(function (lists) {
      var byUin = {}, n = 0;
      (lists || []).forEach(function (l) {
        (l || []).forEach(function (r) {
          var u = String(r.uin || "").replace(/^0+/, "");
          if (u && r.xyz && !byUin[u]) byUin[u] = r;
        });
      });
      ask.forEach(function (s) {
        var r = byUin[String(s.uin).replace(/^0+/, "")];
        if (!r || s.found !== null) return;
        ["xyz", "pidm", "raw", "majors", "inSection", "college", "admit", "standing", "level",
         "confidential", "email", "crn"].forEach(function (k) { s[k] = r[k]; });
        if (r.name) s.name = r.name;
        s.found = true;
        n++;
      });
      return n;
    });
}

// Remember the names just learned, so editing a group shows people, not numbers.
function rememberNames(groups, mates) {
  var byUin = {}, changed = false;
  mates.forEach(function (x) { if (x.found && x.uin) byUin[x.uin] = x.name; });
  groups.forEach(function (g) {
    (g.students || []).forEach(function (m) {
      if (byUin[m.uin] && m.name !== byUin[m.uin]) { m.name = byUin[m.uin]; changed = true; }
    });
  });
  if (changed) saveGroups(S.groups);
}

/* Whether a section is one of yours, from the classes the sidebar loaded. */
function youTeach(term, crn) {
  return S.allSections.some(function (x) {
    return String(x.crn) === String(crn) && String(x.term || S.term) === String(term);
  });
}

/* What is on screen, as a list of the sidebar rows it came from. A view is
 * usually one class or one group; shift-click adds more, and the roster is
 * all of them together. A part carries what is needed to load it again, so
 * adding a fourth class reloads three from their parts rather than from the
 * sidebar, which may have been redrawn for another term in between. */
function sectionPart(sec) {
  return { kind: "section", crn: sec.crn, term: sec.term || S.term,
           termLabel: sec.termLabel || S.termLabel, label: sec.label || ("CRN " + sec.crn),
           subj: sec.subj, num: sec.num, sect: sec.sect };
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

/* Changing the term keeps what is on screen and asks it again in the new
 * term. A CRN belongs to one term, so a class is found again by course and
 * section, or failing that by course alone: PHYS 101-1 this fall is PHYS
 * 101-1 next spring, or whichever PHYS 101 you teach then. A class you don't
 * teach in the new term stays open in its own term rather than vanishing,
 * and the status line says so. Groups have no term and simply reload in it.
 * Under "All terms" every class already names its own term, so it stays. */
function carryParts(parts, secs) {
  var missing = [];
  var out = parts.map(function (p) {
    if (p.kind !== "section" || S.term === ALL_TERMS_CODE || p.term === S.term || !p.subj) return p;
    var same = secs.filter(function (x) { return x.subj === p.subj && x.num === p.num; });
    var hit = same.filter(function (x) { return x.sect === p.sect; })[0] || same[0];
    if (hit) return sectionPart(hit);
    missing.push(p);
    return p;
  });
  return { parts: out, missing: missing };
}

/* What a term change hands to the view it reopens: the student whose pane
 * was open, and a note for the status line. Keyed to the viewSeq that the
 * reopening takes, so a class clicked while it loads inherits neither. Set
 * before opening, because an empty group draws without waiting. */
var termCarry = null;

function reopenInTerm(parts, focus) {
  var c = carryParts(parts, S.allSections);
  var gone = c.missing.map(function (p) { return p.label; }).join(", ");
  termCarry = { seq: viewSeq + 1, focus: focus,
            note: gone ? gone + " not taught in " + S.termLabel + "; still showing " +
                         c.missing[0].termLabel : "" };
  openView(c.parts);
}

/* The student keeps their pane even when the new view doesn't include them:
 * it is their record you were reading, and it is the term that changed. */
function takeCarry(list) {
  if (!termCarry || termCarry.seq !== viewSeq) { termCarry = null; return ""; }
  var c = termCarry, old = c.focus;
  termCarry = null;
  if (old) {
    var k = String(old.uin || "").replace(/^0+/, "");
    var now = k && list.filter(function (s) { return String(s.uin || "").replace(/^0+/, "") === k; })[0];
    focusStudent(now || old);
  }
  return c.note;
}

/* Each open bumps this, and a load that finishes after a later one began is
 * dropped. Shift-clicking three classes in a row starts three loads, and
 * whichever finished last would otherwise be the one left on screen. */
var viewSeq = 0;

/* The request a view began at, so its status line can say if Banner gave
 * trouble while it loaded: a reader who doesn't open the console still learns
 * that something went wrong, and where to look. */
var viewFrom = 0;
// A new view is also a fresh try after Banner signed the user out.
function newView() { viewFrom = reqLog.n; trySignedIn(); return ++viewSeq; }

// Said at once, and kept: nothing else this view does can get past it.
onSignedOut(function () { idle(SIGNED_OUT + "."); });

function troubleNote() {
  var t = troubleSince(viewFrom);
  return t ? " · Banner gave trouble from request " + t.n + " (" + t.why + "): Settings has the log" : "";
}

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
  var part = sectionPart(sec), mine = newView();
  S.activeTerm = part.term;
  S.activeLabel = part.termLabel;
  // A click: ahead of what the last view still had waiting.
  urgently(function () { return fetchRoster(S.activeTerm, sec.crn); }).then(function (list) {
    if (mine !== viewSeq) return;
    setStudents(list, part.label, part);
  }).catch(function (e) {
    idle("Roster failed: " + (e.message || e) + troubleNote());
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

/* A group's UINs as students, at once: each one met earlier in the session
 * with all that was fetched for them, the rest as their UIN and the name the
 * group remembers, which setStudents has fillIn complete. Up to the group
 * limit in Settings, and the list says how many it left out. */
function groupStudents(grp) {
  var all = groupUins(grp), cap = groupCap(), term = curTerm();
  var uins = cap && all.length > cap ? all.slice(0, cap) : all;
  var names = {};
  (grp.students || []).forEach(function (m) { names[m.uin] = m.name; });
  var list = uins.map(function (u) { return groupStudent(u, term, names[u]); });
  list.skipped = all.length - uins.length;
  return list;
}

function openGroup(grp) {
  groupTerm();
  var part = groupPart(grp);
  newView();
  if (!groupUins(grp).length) {
    // Select it anyway: an empty group still needs to be the highlighted drop
    // target, or there is nowhere to drag the first student to.
    setStudents([], grp.name, part, grp.name + " is empty");
    return;
  }
  taskBegin(null);
  var list = groupStudents(grp);
  part.skipped = list.skipped;
  setStudents(list, grp.name, part);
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
 * follows the first class in the dropdown's term, or else the first class,
 * as one class would, and groups resolve in it. */
function openSeveral(parts) {
  // A class from the dropdown's term leads, if there is one: a term change
  // can leave a class it couldn't find open in its old term, first or not.
  var secs = parts.filter(function (p) { return p.kind === "section"; });
  var firstSec = secs.filter(function (p) { return p.term === S.term; })[0] || secs[0];
  if (firstSec) { S.activeTerm = firstSec.term; S.activeLabel = firstSec.termLabel; }
  else groupTerm();

  var mine = newView();
  taskBegin("Loading " + parts.length + " rosters…");
  var order = parts.filter(function (p) { return p.kind === "section"; })
    .concat(parts.filter(function (p) { return p.kind === "group"; }));
  urgently(function () { return pool(order, 3, function (p) {
    if (p.kind === "section")
      return fetchRoster(p.term, p.crn).catch(function () { return []; });
    var g = S.groups.filter(function (x) { return x.name === p.name; })[0];
    return Promise.resolve(g ? groupStudents(g) : []);
  }, function (d, t) { prog("Rosters… " + d + "/" + t, d, t); }); }).then(function (lists) {
    if (mine !== viewSeq) return;
    var seen = {}, merged = [], rows = 0, skipped = 0;
    (lists || []).forEach(function (l, i) {
      skipped += (l && l.skipped) || 0;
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
    setStudents(merged, label, { kind: "multi", parts: parts, overlap: both, skipped: skipped },
                "nobody in " + label);
  });
}
