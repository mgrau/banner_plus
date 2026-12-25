/* ---- The sidebar and the group editor -------------------------------------
 *
 * Your sections for the selected term, then your groups. Click one to open
 * it; shift-click (or Cmd/Ctrl-click) more to see them together as one roster.
 * A group in this list is also a drop target: select students in the roster
 * and drag them here to add them.
 *
 * Five ways to build a group, because people arrive holding different things:
 *
 *   drag      students from a roster onto a group, or onto "New group" when
 *             there is not a group yet
 *   selection whoever is ticked in the roster, straight from this pane
 *   view      shift-click classes and groups into one view, then make a
 *             group of everyone in it
 *   file      a class list, as Export writes or as a department keeps,
 *             dropped anywhere on the console
 *   by hand   search by name, or paste UINs
 *
 * The first four all end in the same editor as the last, prefilled. Building
 * a group is not the same as being sure of it, and the list is where you check.
 *
 * One button, not three. Each way of starting a group had its own, which made
 * a pane of near-identical dashed buttons and left the reader to work out
 * which one they wanted. There is one now, and it says what it would build a
 * group out of — see groupBasis().
 *
 * The editor is a membership list, because that is what a group is. It
 * replaced a textarea of bare UINs, which was fine for creating a group in one
 * go and useless for checking one — a column of eight-digit numbers cannot be
 * read.
 */

/* What "New group" would build a group out of, right now.
 *
 * A selection wins over the view it was made in: ticking students is the more
 * specific thing to have done. With nothing ticked, a view of several classes
 * offers everyone in it, which is how a cohort gets described — the students
 * who took any of these three courses. So does a filtered view: the class's
 * 2024–25 admits is a group worth keeping. A single class or group, unfiltered,
 * does not: a copy of one roster is rarely what was meant, and the plain
 * button is the way into searching by name. Whichever it is, the button says so, so the
 * answer is on screen before the click rather than after it.
 *
 * This replaced a tick box on every class, which built a group from rosters
 * nobody had looked at. Shift-clicking them into one view shows the people
 * first, and is the same number of clicks.
 */
function groupBasis() {
  var n = S.students.length ? nSelected() : 0;
  if (n) {
    return {
      label: "+ New group from " + n + " selected",
      title: "Opens the group editor with them already in it.",
      go: function () { newGroupFromStudents(selectedStudents()); }
    };
  }
  var filtered = S.students.length < S.everyone.length;
  if (S.source && (S.source.kind === "multi" || filtered) && S.students.length) {
    var everyone = S.students.slice(), name = S.source.label;
    return {
      label: "+ New group from these " + everyone.length,
      title: (filtered ? "Everyone the filters show in " : "Everyone in ") + name + ", once each.",
      go: function () { newGroupFromStudents(everyone, name); }
    };
  }
  return {
    label: "+ New group",
    title: "Search by name or paste UINs. Or tick students in a roster, " +
           "shift-click classes into one view, drag students onto this button, " +
           "or drop a CSV class list anywhere on the console.",
    go: newGroup
  };
}

var groupBtnRef = null;

/* Relabelled in place rather than re-rendered: this runs on every row of a
 * drag across the table, and rebuilding the sidebar mid-drag loses the drag. */
function syncGroupBtn() {
  if (!groupBtnRef) return;
  var b = groupBasis();
  groupBtnRef.textContent = b.label;
  groupBtnRef.title = b.title;
  groupBtnRef.onclick = b.go;
}

/* Accepting a drop of students. The same three handlers on a group row and on
 * the new-group button; only what happens at the end differs. dataTransfer
 * cannot be read during dragover, so the highlight is driven by a variable set
 * at dragstart. */
function dropTarget(node, paint, onDrop) {
  node.addEventListener("dragover", function (ev) {
    if (!dragCarry) return;
    ev.preventDefault();
    ev.dataTransfer.dropEffect = "copy";
    node.style.background = "#d7e8ff";
    node.style.borderColor = "#2a78d6";
    if (paint) paint(true);
  });
  node.addEventListener("dragleave", function () { if (paint) paint(false); });
  node.addEventListener("drop", function (ev) {
    ev.preventDefault();
    var carry = dragCarry;
    if (!carry) {
      try { carry = JSON.parse(ev.dataTransfer.getData("application/x-bc-students")); }
      catch (e) { carry = null; }
    }
    dragCarry = null;
    document.body.removeAttribute("data-bc-dragging");
    if (paint) paint(false);
    if (!carry || !carry.length) { renderSide(); return; }
    onDrop(carry);
  });
}

/* ---- A class list dropped on the console -----------------------------------
 *
 * A file dragged in from the desktop: a CSV of UINs, usually one Export
 * wrote. Dropped anywhere, it opens the group editor with those students in
 * it and the file's name as the group's. Dropped on a group in the sidebar,
 * it opens that group's editor with them added. Dropped while an editor is
 * open, it adds to the list being edited. All three stop at the editor: a
 * file is a list nobody has looked at yet.
 *
 * The whole console takes the drop, not only the sidebar, for a reason
 * beyond convenience. A file dropped on a page that does not want it is
 * opened by the browser in its place, which here would replace Banner, and
 * the console with it, with a page of comma-separated UINs.
 */
var groupModalAdd = null;      // while a group editor is open: adds members to it
var fileHint = null;

/* A drag that began on this page is not a file from the desktop, whatever
 * its types say: Chrome lists "Files" for a photograph dragged off the
 * roster too. dragend is not promised, because the roster can redraw under a
 * drag and take its source away, so the next mouse movement clears the flag
 * as well. None is reported while a drag is under way. */
var pageDrag = false;
document.addEventListener("dragstart", function () { pageDrag = true; }, true);
document.addEventListener("dragend", function () { pageDrag = false; }, true);
document.addEventListener("mousemove", function () { pageDrag = false; }, true);

function draggingFile(ev) {
  var t = ev.dataTransfer && ev.dataTransfer.types;
  return !pageDrag && !!t && Array.prototype.indexOf.call(t, "Files") > -1;
}

// Every UIN the console holds, to measure a file's against: see padUINs.
function knownUINs() {
  var out = S.everyone.map(function (s) { return s.uin; });
  S.groups.forEach(function (g) {
    (g.students || []).forEach(function (m) { out.push(m.uin); });
  });
  return out;
}

// Where a drop at this point would go, and the words that say so.
function fileDropWhere(ev) {
  if (groupModalAdd) return { editor: true, text: "Drop to add these students to the group being edited" };
  var row = ev.target && ev.target.closest && ev.target.closest("[data-bc-group]");
  var i = row ? +row.getAttribute("data-bc-group") : -1;
  if (S.groups[i]) return { group: i, text: "Drop to add these students to " + S.groups[i].name };
  return { text: "Drop a class list to make a group of it" };
}

/* A frame round the console and a line saying what a drop would do. It takes
 * no pointer events, so the drag still reaches the row underneath. */
function showFileHint(text) {
  if (!text) {
    if (fileHint) { fileHint.remove(); fileHint = null; }
    return;
  }
  if (!fileHint) {
    fileHint = el("div", { "data-bc-filehint": "1", style: {
      position: "absolute", top: "0", left: "0", right: "0", bottom: "0", zIndex: "40",
      pointerEvents: "none", background: "rgba(42,120,214,.08)", border: "3px dashed #2a78d6",
      boxSizing: "border-box", display: "flex", alignItems: "center", justifyContent: "center" } });
    fileHint.appendChild(el("div", { style: { background: "#fff", color: "#1d5fae",
      fontWeight: "700", fontSize: "15px", padding: "12px 18px", borderRadius: "10px",
      boxShadow: "0 8px 24px rgba(15,18,25,.2)" } }));
    app.appendChild(fileHint);
  }
  fileHint.firstChild.textContent = text;
}

function takeClassListFile(file, where, others) {
  if (!file) return;
  /* Text only. A workbook is a zip: read as text it has digits enough in it
   * to make a group of nonsense, so it is turned away by name, with the way
   * round it. So is anything else that is not text, a photograph dropped by
   * mistake among them. */
  if (/\.(xlsx?|xlsm|numbers|ods)$/i.test(file.name)) {
    status.textContent = file.name + " is a spreadsheet file. Save it as CSV and drop that.";
    return;
  }
  if (!/\.(csv|tsv|tab|txt)$/i.test(file.name) && !/^text\//.test(file.type || "")) {
    status.textContent = file.name + " is not a class list. Drop a CSV with a column of UINs.";
    return;
  }
  if (file.size > 2e6) {
    status.textContent = file.name + " is too big to be a class list.";
    return;
  }
  var reader = new FileReader();
  reader.onerror = function () { status.textContent = "Couldn't read " + file.name + "."; };
  reader.onload = function () {
    var members = parseClassList(reader.result);
    if (!members.length) {
      status.textContent = "No UINs found in " + file.name + ". It needs a column of them, as Export writes.";
      return;
    }
    var mended = padUINs(members, uinWidth(knownUINs()));
    var said = members.length + " student" + (members.length === 1 ? "" : "s") + " in " + file.name;
    if (mended) said += ", leading zeros put back on " + mended;
    var kept = rememberExtras(members);
    if (kept.length) said += ", with " + kept.join(", ") + " as " + (kept.length === 1 ? "a filter" : "filters") +
      " for this session";
    // One editor, so one file: the rest are named rather than dropped silently.
    if (others) said += " (" + others + " other file" + (others === 1 ? "" : "s") + " left out: drop them one at a time)";
    // Asked again here: the editor may have been closed while the file was read.
    if (!groupModalAdd && where.group != null && S.groups[where.group]) editGroup(where.group);
    if (groupModalAdd && (where.editor || where.group != null)) {
      var n = groupModalAdd(members);
      status.textContent = said + ": " + (n ? n + " added" : "all already in the group");
      return;
    }
    newGroupFromStudents(members, file.name.replace(/\.[^.]+$/, ""));
    status.textContent = said;
  };
  reader.readAsText(file);
}

app.addEventListener("dragover", function (ev) {
  if (!draggingFile(ev)) return;
  ev.preventDefault();
  ev.dataTransfer.dropEffect = "copy";
  showFileHint(fileDropWhere(ev).text);
});
app.addEventListener("dragleave", function (ev) {
  // Leaving the window, not crossing from one pane to the next.
  if (ev.relatedTarget && app.contains(ev.relatedTarget)) return;
  showFileHint(null);
});
app.addEventListener("drop", function (ev) {
  if (!draggingFile(ev)) return;
  ev.preventDefault();
  var where = fileDropWhere(ev);
  showFileHint(null);
  var files = ev.dataTransfer.files || [];
  takeClassListFile(files[0], where, Math.max(0, files.length - 1));
});

var VIEW_HINT = "Click to open. Shift-click to view it together with what is open.";

/* Click opens one thing; shift-click (or Cmd/Ctrl-click, as in a file list)
 * adds it to the view or takes it out. The mousedown is stopped only for the
 * modified click, where the browser would otherwise select the text between
 * the two rows. */
function viewClick(node, part, open) {
  node.addEventListener("mousedown", function (ev) {
    if (ev.shiftKey) ev.preventDefault();
  });
  node.onclick = function (ev) {
    if ((ev.shiftKey || ev.metaKey || ev.ctrlKey) && S.source) toggleInView(part);
    else open();
  };
}

function renderSide() {
  side.innerHTML = "";
  var classHead = el("div", { style: { display: "flex", alignItems: "center",
    margin: "2px 0 6px", fontSize: "11px", color: "#6b7280" } });
  classHead.appendChild(el("div", { text: "My classes", style: { fontWeight: "600" } }));
  /* Empty sections are hidden by default, but sometimes the question is
   * exactly whether anyone has registered yet. The box sits beside the list it
   * changes, and only appears when there is an empty section to show. */
  var nEmpty = S.allSections.filter(function (x) { return x.enrolled === "0"; }).length;
  if (nEmpty) {
    var showLbl = el("label", { title: "Sections with nobody enrolled \u2014 cross-listed " +
        "shells, dissertation sections, classes nobody has registered for yet.",
      style: { marginLeft: "auto", display: "flex", alignItems: "center", gap: "4px",
               cursor: "pointer", userSelect: "none" } });
    var showBox = el("input", { type: "checkbox",
      style: { margin: "0", accentColor: "#2a78d6", cursor: "pointer" } });
    showBox.checked = !S.hideEmpty;
    showBox.onchange = function () { S.hideEmpty = !showBox.checked; showSections(); };
    showLbl.appendChild(showBox);
    showLbl.appendChild(document.createTextNode("Show empty (" + nEmpty + ")"));
    classHead.appendChild(showLbl);
  }
  side.appendChild(classHead);

  if (!S.sections.length)
    side.appendChild(el("div", { text: "none this term",
      style: { fontSize: "12px", color: "#9aa1ab", padding: "4px 0" } }));

  S.sections.forEach(function (sec) {
    var part = sectionPart(sec);
    var on = inView(part);
    var b = el("div", { title: VIEW_HINT, style: {
      display: "flex", gap: "6px", alignItems: "flex-start",
      padding: "6px 8px", borderRadius: "6px", cursor: "pointer", marginBottom: "3px",
      background: on ? "#e7f0fd" : "transparent",
      borderLeft: on ? "3px solid #2a78d6" : "3px solid transparent"
    } });

    var body = el("div", { style: { flex: "1 1 auto", minWidth: "0" } });
    var head = el("div", { style: { display: "flex", alignItems: "baseline", gap: "5px" } });
    head.appendChild(el("div", { text: sec.label || sec.crn,
      style: { fontWeight: "600", fontSize: "12.5px" } }));
    if (sec.enrolled != null)
      head.appendChild(el("div", { text: sec.enrolled,
        title: sec.enrolled + " enrolled",
        style: { marginLeft: "auto", fontSize: "11px", fontWeight: "600",
                 color: sec.enrolled === "0" ? "#9aa1ab" : "#2a78d6" } }));
    body.appendChild(head);
    // Truncate the title, never the CRN — the CRN is the part you might need
    // to type somewhere else, and it was being eaten by the ellipsis.
    var subline = el("div", { style: { display: "flex", gap: "5px", fontSize: "11px",
      color: "#6b7280", alignItems: "baseline" } });
    subline.appendChild(el("div", { text: sec.title || "", style: {
      overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", minWidth: "0" } }));
    subline.appendChild(el("div", {
      text: (S.term === ALL_TERMS_CODE && sec.termLabel ? sec.termLabel + " · " : "") + sec.crn,
      style: { marginLeft: "auto", flex: "0 0 auto", fontVariantNumeric: "tabular-nums" } }));
    body.appendChild(subline);
    b.appendChild(body);
    // An empty section is still worth listing — you may be checking whether
    // anyone has registered — but it should not look like a normal one.
    if (sec.enrolled === "0") b.style.opacity = ".62";
    viewClick(b, part, function () { openSection(sec); });
    side.appendChild(b);
  });

  side.appendChild(el("div", { text: "Groups",
    style: { fontSize: "11px", color: "#6b7280", fontWeight: "600", margin: "14px 0 6px" } }));
  S.groups.forEach(function (grp, i) {
    var part = groupPart(grp);
    var on = inView(part);
    var wrap = el("div", { title: VIEW_HINT, style: {
      display: "flex", alignItems: "center", gap: "4px", padding: "6px 8px", borderRadius: "6px",
      marginBottom: "3px", cursor: "pointer",
      background: on ? "#e7f0fd" : "transparent",
      borderLeft: on ? "3px solid #2a78d6" : "3px solid transparent" } });
    // Which group a dropped file is over: see fileDropWhere.
    wrap.setAttribute("data-bc-group", String(i));
    var lab = el("div", { style: { flex: "1 1 auto", minWidth: "0" } });
    lab.appendChild(el("div", { text: grp.name, style: { fontWeight: "600", fontSize: "12.5px" } }));
    lab.appendChild(el("div", { text: (grp.students || []).length + " students",
      style: { fontSize: "11px", color: "#6b7280" } }));
    viewClick(lab, part, function () { openGroup(grp); });

    dropTarget(wrap, function (over) {
      wrap.style.background = over ? "#d7e8ff" : (on ? "#e7f0fd" : "transparent");
      wrap.style.borderLeft = (over || on) ? "3px solid #2a78d6" : "3px solid transparent";
    }, function (carry) {
      var n = addToGroup(i, carry);
      idle(n
        ? n + " added to " + grp.name
        : "already in " + grp.name + " — nothing added");
    });
    function iconBtn(glyph, title, fn) {
      var b = el("button", { text: glyph, title: title, style: {
        border: "0", background: "transparent", cursor: "pointer", color: "#9aa1ab",
        font: "inherit", fontSize: "13px", padding: "0 3px", lineHeight: "1" } });
      b.onclick = function (ev) { ev.stopPropagation(); fn(); };
      return b;
    }
    var edit = iconBtn("✎", "Edit group", function () { editGroup(i); });
    var del = iconBtn("×", "Delete group", function () {
      // Groups are typed by hand and only live in this browser, so deleting
      // one is not recoverable from anywhere.
      if (!confirm('Delete the group "' + grp.name + '"? This cannot be undone.')) return;
      S.groups.splice(i, 1);
      saveGroups(S.groups);
      // Out of the view as well, which reloads what is left of it.
      if (inView(part)) {
        openView(viewParts().filter(function (p) { return !samePart(p, part); }));
        return;
      }
      renderSide();
    });
    del.style.fontSize = "15px";
    wrap.appendChild(lab); wrap.appendChild(edit); wrap.appendChild(del);
    side.appendChild(wrap);
  });

  /* The one way in. What it makes depends on what you have gathered, and the
   * label says so; the sidebar is where it lives because the group being made
   * is a thing in this list and should appear where it will end up. */
  var add = el("button", { style: {
    width: "100%", marginTop: "6px", padding: "6px", borderRadius: "6px",
    border: "1px dashed #c7d0dd", background: "transparent", color: "#41556f",
    cursor: "pointer", font: "inherit", fontSize: "12px" } });
  groupBtnRef = add;
  syncGroupBtn();
  /* Also a drop target, because until a group exists there is nowhere to drag
   * to, and "make a group first" is a poor answer to somebody holding a
   * selection. A drop says what it is about more plainly than any state the
   * button was reading, so it wins over both. */
  dropTarget(add, function (over) {
    add.style.background = over ? "#d7e8ff" : "transparent";
    add.style.borderColor = over ? "#2a78d6" : "#c7d0dd";
  }, function (carry) { newGroupFromStudents(carry); });
  side.appendChild(add);
}

/* The group editor.
 *
 * A group is a membership list, so the screen is the list: names and UINs, one
 * row each, with a way to remove any of them. It replaced a textarea of bare
 * numbers, which was fine for creating a group in one go and useless for
 * checking or amending one — a list of eight-digit numbers cannot be read.
 *
 * Two ways in: search by name for someone whose UIN you do not have, and paste
 * UINs for when you do. Neither is the primary; people arrive with either.
 */
function showGroupModal(opts) {
  var members = (opts.students || []).map(function (m) {
    return { uin: String(m.uin), name: m.name || "" };
  });

  var back = el("div", { "data-bc-modal": "1", style: {
    position: "absolute", top: "0", left: "0", right: "0", bottom: "0",
    background: "rgba(15,18,25,.55)", zIndex: "10",
    display: "flex", alignItems: "center", justifyContent: "center" } });

  var card = el("div", { style: {
    background: "#fff", borderRadius: "12px", padding: "18px 20px", width: "560px",
    maxWidth: "94%", maxHeight: "88vh", display: "flex", flexDirection: "column",
    boxShadow: "0 20px 50px rgba(0,0,0,.35)" } });
  card.onclick = function (ev) { ev.stopPropagation(); };

  card.appendChild(el("div", { text: opts.title || "New group",
    style: { fontWeight: "700", fontSize: "16px", marginBottom: "10px" } }));

  var fieldStyle = {
    width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #c7d0dd",
    font: "inherit", color: "#16191f", background: "#fff" };
  function label(t) {
    return el("label", { text: t, style: {
      display: "block", fontSize: "11px", color: "#6b7280", fontWeight: "600",
      margin: "10px 0 3px" } });
  }

  var nameIn = el("input", { style: fieldStyle });
  nameIn.placeholder = "Research group";
  nameIn.value = opts.name || "";
  card.appendChild(label("Name"));
  card.appendChild(nameIn);

  var countLbl = label("Members");
  card.appendChild(countLbl);
  var listBox = el("div", { style: {
    border: "1px solid #c7d0dd", borderRadius: "6px", overflow: "auto",
    maxHeight: "220px", minHeight: "64px", flex: "0 1 auto" } });
  card.appendChild(listBox);

  function renderMembers() {
    listBox.innerHTML = "";
    countLbl.textContent = "Members (" + members.length + ")";
    if (!members.length) {
      listBox.appendChild(el("div", {
        text: "Empty — add students below, or save now and drag them in later.",
        style: { padding: "14px", color: "#9aa1ab", fontSize: "12px", fontStyle: "italic" } }));
      return;
    }
    var tbl = el("table", { style: { width: "100%", borderCollapse: "collapse", fontSize: "12.5px" } });
    members.forEach(function (m, i) {
      var tr = el("tr");
      tr.appendChild(el("td", { text: m.name || "(name not loaded)", style: {
        padding: "5px 8px", borderBottom: "1px solid #eef1f5",
        color: m.name ? "#16191f" : "#9aa1ab", fontStyle: m.name ? "normal" : "italic" } }));
      tr.appendChild(el("td", { text: m.uin, style: {
        padding: "5px 8px", borderBottom: "1px solid #eef1f5", color: "#6b7280",
        fontVariantNumeric: "tabular-nums", width: "96px" } }));
      var td = el("td", { style: { padding: "2px 6px", borderBottom: "1px solid #eef1f5", width: "30px" } });
      var x = el("button", { text: "\u00d7", title: "Remove from group", style: {
        border: "0", background: "transparent", cursor: "pointer", color: "#9aa1ab",
        fontSize: "16px", lineHeight: "1", padding: "0 3px" } });
      x.onclick = function () { members.splice(i, 1); renderMembers(); };
      td.appendChild(x);
      tr.appendChild(td);
      tbl.appendChild(tr);
    });
    listBox.appendChild(tbl);
  }

  function addMember(uin, name) {
    uin = String(uin || "").trim();
    if (!uin) return false;
    var dupe = members.filter(function (m) {
      return m.uin.replace(/^0+/, "") === uin.replace(/^0+/, "");
    })[0];
    if (dupe) { if (name && !dupe.name) dupe.name = name; return false; }
    members.push({ uin: uin, name: name || "" });
    return true;
  }

  // ---- add by name ------------------------------------------------------
  card.appendChild(label("Add by name"));
  var searchIn = el("input", { style: fieldStyle });
  searchIn.placeholder = "Surname, or \u201cSurname, First\u201d";
  card.appendChild(searchIn);
  var results = el("div", { style: {
    border: "1px solid #eef1f5", borderRadius: "6px", marginTop: "4px",
    maxHeight: "132px", overflow: "auto", display: "none" } });
  card.appendChild(results);

  var searchTimer = null, searchSeq = 0;
  function runSearch() {
    var q = searchIn.value.trim();
    if (q.length < 2) { results.style.display = "none"; return; }
    var mine = ++searchSeq;
    results.style.display = "block";
    results.innerHTML = "";
    results.appendChild(el("div", { text: "Searching\u2026",
      style: { padding: "8px", fontSize: "12px", color: "#9aa1ab" } }));
    searchByName(q, curTerm()).then(function (rows) {
      if (mine !== searchSeq) return;       // a later keystroke already won
      results.innerHTML = "";
      if (!rows.length) {
        results.appendChild(el("div", { text: "No match in " + curLabel(),
          style: { padding: "8px", fontSize: "12px", color: "#9aa1ab" } }));
        return;
      }
      rows.slice(0, 25).forEach(function (r) {
        var already = members.filter(function (m) { return m.uin === r.uin; }).length > 0;
        var row = el("div", { style: {
          display: "flex", gap: "8px", alignItems: "center", padding: "5px 8px",
          cursor: already ? "default" : "pointer", fontSize: "12.5px",
          opacity: already ? ".5" : "1", borderBottom: "1px solid #f4f6fa" } });
        row.appendChild(el("div", { text: r.name, style: { flex: "1 1 auto", minWidth: "0",
          overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }));
        row.appendChild(el("div", { text: r.uin, style: {
          color: "#6b7280", fontVariantNumeric: "tabular-nums" } }));
        row.appendChild(el("div", { text: already ? "in group" : "+ add", style: {
          color: already ? "#9aa1ab" : "#2a78d6", fontWeight: "600", width: "54px",
          textAlign: "right" } }));
        if (!already) row.onclick = function () {
          addMember(r.uin, r.name);
          renderMembers();
          runSearch();                       // refresh the "in group" marks
        };
        results.appendChild(row);
      });
    });
  }
  searchIn.oninput = function () {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(runSearch, 320);   // one request per pause, not per key
  };

  // ---- add by pasting UINs ---------------------------------------------
  card.appendChild(label("Or paste UINs"));
  var pasteRow = el("div", { style: { display: "flex", gap: "6px" } });
  var uinIn = el("input", { style: fieldStyle });
  uinIn.placeholder = "01234567 01234568 \u2026";
  var addBtn = btn("Add");
  addBtn.onclick = function () {
    var n = 0;
    parseUINs(uinIn.value).forEach(function (u) { if (addMember(u, "")) n++; });
    uinIn.value = "";
    renderMembers();
    if (n) status.textContent = "added " + n;
  };
  uinIn.onkeydown = function (ev) { if (ev.key === "Enter") { ev.preventDefault(); addBtn.onclick(); } };
  pasteRow.appendChild(uinIn); pasteRow.appendChild(addBtn);
  card.appendChild(pasteRow);

  // ---- buttons ----------------------------------------------------------
  var bar2 = el("div", { style: {
    display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "14px" } });
  var cancel = btn("Cancel");
  var save = btn(opts.submitLabel || "Create group", true);
  bar2.appendChild(cancel); bar2.appendChild(save);
  card.appendChild(bar2);
  back.appendChild(card);
  app.appendChild(back);

  // A class list dropped on the console while this is open lands here.
  groupModalAdd = function (list) {
    var n = 0;
    list.forEach(function (m) { if (addMember(m.uin, m.name)) n++; });
    renderMembers();
    return n;
  };

  function close() {
    document.removeEventListener("keydown", onKey, true);
    groupModalAdd = null;
    back.remove();
  }
  /* An empty group saves. Creating the container first and dragging people in
   * afterwards is a reasonable order to work in — and it is the order the
   * sidebar invites, since a group has to exist before it can be a drop
   * target. */
  function submit() {
    close();
    opts.onSave((nameIn.value || "").trim() || "Group", members);
  }
  function onKey(ev) {
    if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); submit(); }
  }
  cancel.onclick = close;
  back.onclick = close;
  save.onclick = submit;
  document.addEventListener("keydown", onKey, true);

  renderMembers();
  /* The name, unless the group already has one. A group arriving prefilled —
   * from a selection, a drop, or a set of classes — has its membership settled
   * and its name missing, which is the opposite of editing an existing one. */
  if (opts.focusMembers) searchIn.focus();
  else { nameIn.focus(); nameIn.select(); }
}

function createGroup(name, students) {
  S.groups.push({ name: name, students: students });
  saveGroups(S.groups);
  renderSide();
  openGroup(S.groups[S.groups.length - 1]);
}

function newGroup() {
  showGroupModal({
    title: "New group",
    submitLabel: "Create group",
    onSave: createGroup
  });
}

/* A group from students already in hand — ticked in the roster, or dragged
 * onto the sidebar.
 *
 * It opens the editor rather than creating the group outright. A group needs a
 * name, and "Group 3" is a name nobody meant; the membership is also worth one
 * look before it is saved, which is what the editor is for. */
function newGroupFromStudents(list, name) {
  var members = (list || []).map(function (s) {
    return { uin: String(s.uin || ""), name: s.name || "" };
  }).filter(function (m) { return m.uin; });
  showGroupModal({
    title: "New group from " + members.length + " student" + (members.length === 1 ? "" : "s"),
    submitLabel: "Create group",
    name: name,
    students: members,
    onSave: createGroup
  });
}

function editGroup(i) {
  var grp = S.groups[i];
  showGroupModal({
    title: "Edit group",
    submitLabel: "Save",
    name: grp.name,
    students: grp.students,
    focusMembers: true,
    onSave: function (name, students) {
      var old = groupPart(grp), wasOpen = inView(old);
      S.groups[i] = { name: name, students: students };
      saveGroups(S.groups);
      renderSide();
      // Reload if the group being edited is on screen, alone or with others,
      // so the roster matches the list that was just saved.
      if (wasOpen) openView(viewParts().map(function (p) {
        return samePart(p, old) ? groupPart(S.groups[i]) : p;
      }));
    }
  });
}

/* Dropping students onto a group in the sidebar.
 *
 * Adds only; a drop never removes anyone, so a mis-drop costs one trip to the
 * editor rather than losing a list. Returns how many were new, because "0
 * added, all 4 already there" and "4 added" should not look the same. */
function addToGroup(i, students) {
  var grp = S.groups[i];
  if (!grp) return 0;
  grp.students = grp.students || [];
  var have = {};
  grp.students.forEach(function (m) { have[String(m.uin).replace(/^0+/, "")] = m; });
  var added = 0;
  students.forEach(function (s) {
    if (!s.uin) return;
    var k = String(s.uin).replace(/^0+/, "");
    if (have[k]) { if (s.name && !have[k].name) have[k].name = s.name; return; }
    var m = { uin: String(s.uin), name: s.name || "" };
    grp.students.push(m);
    have[k] = m;
    added++;
  });
  saveGroups(S.groups);
  renderSide();
  return added;
}
