/* ---- Groups ---------------------------------------------------------------
 *
 * An artificial class: a set of students who share no section — a research
 * group, a set of advisees, a cohort. Once built it behaves like a roster
 * everywhere else in the console.
 *
 * Groups live in this browser's localStorage and nowhere else. That is the
 * whole storage story: there is no server to keep them on.
 */

var GROUP_KEY = "banner_console_groups";

/* A group is {name, students:[{uin, name}]}.
 *
 * It used to be a bare list of UINs, which meant the edit screen could only
 * show numbers — you cannot check a membership list you cannot read. Names are
 * remembered as they are resolved, so the list is legible without a lookup
 * every time it opens. Older groups are migrated on read. */
function loadGroups() {
  var raw;
  try { raw = JSON.parse(localStorage.getItem(GROUP_KEY)) || []; } catch (e) { return []; }
  return raw.map(function (g) {
    if (g.students) return g;
    return { name: g.name, students: (g.uins || []).map(function (u) {
      return { uin: String(u), name: "" };
    }) };
  });
}
function saveGroups(g) {
  try { localStorage.setItem(GROUP_KEY, JSON.stringify(g)); } catch (e) {}
}
function groupUins(g) {
  return (g.students || []).map(function (x) { return x.uin; }).filter(Boolean);
}

/* How many of a group's students to load, in the order they were added. A
 * group of seven hundred has ended the Banner session partway through, even
 * paced, while groups of a few hundred load (see "How hard the console asks"
 * in ENDPOINTS.md), so the console is tuned for groups up to 300 and loads
 * that many unless Settings says otherwise. 0 loads everyone. A new key, so
 * that a limit lifted to test the 739-student group comes back down. */
var GROUP_CAP_KEY = "banner_plus_group_limit";
var GROUP_CAP_DEFAULT = 300;

function groupCap() {
  var n;
  try { n = localStorage.getItem(GROUP_CAP_KEY); } catch (e) { n = null; }
  n = n === null ? NaN : parseInt(n, 10);
  return isFinite(n) && n >= 0 ? n : GROUP_CAP_DEFAULT;
}
function setGroupCap(n) {
  try { localStorage.setItem(GROUP_CAP_KEY, String(n)); } catch (e) {}
}

/* Search by name, for adding someone whose UIN you do not have. The same
 * endpoint that turns a UIN into a record handle takes firstName/lastName
 * instead; "Last, First" and "First Last" both land. */
function searchByName(query, term) {
  var q = String(query || "").trim();
  if (q.length < 2) return Promise.resolve([]);
  var first = "", last = q;
  if (q.indexOf(",") > -1) {
    last = q.split(",")[0].trim();
    first = q.split(",").slice(1).join(",").trim();
  } else if (/\s/.test(q)) {
    var bits = q.split(/\s+/);
    last = bits.pop(); first = bits.join(" ");
  }
  return resolveSearchType("", term).catch(function () { return null; }).then(function (st) {
    return aboutStudent(function () {
      return postJSON("studentPagesCommonSearch/searchResults",
        { term: term, id: "", firstName: first, lastName: last, searchType: st || "Student" });
    });
  }).then(function (j) {
    return ((j && j.result) || []).map(function (r) {
      return { uin: String(r.id || ""), name: normName(r.name || "") ||
               [r.firstName, r.lastName].filter(Boolean).join(" "), xyz: r.xyz };
    }).filter(function (x) { return x.uin; });
  }).catch(function () { return []; });
}

/* A token with no digit in it is not an ID. An exported class list (below)
 * pasted back whole, heading and names included, would otherwise make a
 * member of every word in it. */
function parseUINs(raw) {
  var seen = {}, out = [];
  String(raw || "").split(/[\s,;]+/).forEach(function (u) {
    u = u.replace(/^["']+|["']+$/g, "");
    if (u && /\d/.test(u) && !seen[u]) { seen[u] = 1; out.push(u); }
  });
  return out;
}

/* A class list as a file: the UIN and name of each student, which is all a
 * group is, so the file dropped back on the console is a group again, in
 * this browser or a colleague's (parseClassList, below). UIN first, so
 * copying that column out of a spreadsheet into the paste box does the same.
 *
 * CSV because a spreadsheet opens it, and because the .gitignore keeps *.csv
 * out of the repository. A name is the one field somebody else typed, and a
 * spreadsheet runs a cell that starts with =, +, - or @ as a formula, so one
 * that does is written with an apostrophe in front, which makes it text. */
function csvField(v) {
  v = String(v == null ? "" : v);
  return /[",\r\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
function classListCSV(students) {
  return ["UIN,Name"].concat(students.map(function (s) {
    var name = String(s.name || "");
    if (/^[=+\-@\t\r]/.test(name)) name = "'" + name;
    return csvField(s.uin) + "," + csvField(name);
  })).join("\r\n") + "\r\n";
}

/* The other direction: a file's text as [{uin, name}], for a class list
 * dropped on the console.
 *
 * The file Export writes is the easy case. The ones worth the trouble are the
 * lists somebody else made: a department's spreadsheet saved as CSV, with its
 * own headings, its own column order, and a semicolon or a tab where a comma
 * was expected. So the separator is read off the first line, and the IDs are
 * found two ways. A heading that names them is believed, the most exact one
 * first, so that a file with both "ID" and "UIN" is read by its UINs. Without
 * one, it is the column with the most different values that look like an ID,
 * which passes over row numbers, and over a CRN or a term code repeated down
 * the page.
 *
 * Names are taken only where the file says which column they are: a Name
 * heading, or First and Last, or a file of exactly two columns. A guess here
 * would put a major or a home town in the editor under "name", and the
 * editor is where a group is checked before it is saved. A missing name
 * costs nothing: it is filled in when the group is opened. */
var ID_SHAPE = /^[A-Za-z@]{0,2}\d{5,12}$/;
var ID_HEADS = ["uin", "studentuin", "bannerid", "studentid", "universityid", "studentnumber",
                "idnumber", "id"];
var NAME_HEADS = { name: 1, studentname: 1, fullname: 1, displayname: 1 };
var FIRST_HEADS = { firstname: 1, first: 1, givenname: 1 };
var LAST_HEADS = { lastname: 1, last: 1, surname: 1, familyname: 1 };

/* "Doe, Jane" as the roster would show her. Banner's capitals are set in
 * title case, as they are everywhere else; a name somebody typed keeps the
 * capitals they gave it, which title case would take off a McDonald. */
function listName(name) {
  if (name.indexOf(",") < 0) return name;
  if (name === name.toUpperCase()) return normName(name);
  var p = name.split(",");
  return (p.slice(1).join(",").trim() + " " + p[0].trim()).trim();
}

/* Excel reads a CSV's UINs as numbers and saves them back without their
 * leading zeros, so a list that has been opened and saved there once may
 * name nobody Banner knows. Where there are UINs to measure by, the zeros go
 * back on: uinWidth is the commonest length among the ones the console
 * already holds, and padUINs brings a shorter all-digit ID up to it. It
 * returns how many it mended, so the drop can say so. With nothing to
 * measure by, the file's IDs are left as they came. */
function uinWidth(uins) {
  var count = {}, best = 0;
  uins.forEach(function (u) {
    u = String(u || "");
    if (!/^\d+$/.test(u)) return;
    var n = count[u.length] = (count[u.length] || 0) + 1;
    if (!best || n > count[best] || (n === count[best] && u.length > best)) best = u.length;
  });
  return best;
}

function padUINs(members, width) {
  var n = 0;
  members.forEach(function (m) {
    if (!width || !/^\d+$/.test(m.uin) || m.uin.length >= width) return;
    m.uin = new Array(width - m.uin.length + 1).join("0") + m.uin;
    n++;
  });
  return n;
}

// Rows of cells, with quoted cells unwrapped: a name is "Doe, Jane" often enough.
function csvRows(text, sep) {
  var rows = [], row = [], cell = "", quoted = false;
  for (var i = 0; i < text.length; i++) {
    var ch = text.charAt(i);
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text.charAt(i + 1) === '"') { cell += '"'; i++; }
      else quoted = false;
    } else if (ch === '"' && !cell) {
      quoted = true;
    } else if (ch === sep) {
      row.push(cell); cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text.charAt(i + 1) === "\n") i++;
      row.push(cell); cell = "";
      rows.push(row); row = [];
    } else {
      cell += ch;
    }
  }
  row.push(cell);
  rows.push(row);
  return rows.filter(function (r) { return r.some(function (c) { return c.trim(); }); });
}

function parseClassList(raw) {
  var text = String(raw || "").replace(/^﻿/, "");
  var first = text.split(/\r?\n/).filter(function (l) { return l.trim(); })[0] || "";
  var sep = ",";
  ["\t", ";"].forEach(function (d) {
    if (first.split(d).length > first.split(sep).length) sep = d;
  });
  var rows = csvRows(text, sep), col = -1, nameCol = -1, firstCol = -1, lastCol = -1;
  function key(c) { return String(c || "").toLowerCase().replace(/[^a-z0-9]/g, ""); }
  // An ID as typed: Excel's ="01234567", a stray quote or a space taken off.
  function idOf(c) { return String(c || "").replace(/^[='"\s]+|['"\s]+$/g, ""); }

  var headRow = rows[0] || [], heads = headRow.map(key);
  ID_HEADS.forEach(function (h) { if (col < 0) col = heads.indexOf(h); });
  heads.forEach(function (h, i) {
    if (nameCol < 0 && NAME_HEADS[h]) nameCol = i;
    if (firstCol < 0 && FIRST_HEADS[h]) firstCol = i;
    if (lastCol < 0 && LAST_HEADS[h]) lastCol = i;
  });
  var headed = col >= 0, guessed = false;
  if (headed) {
    rows = rows.slice(1);
  } else {
    var width = 0, most = 0;
    rows.forEach(function (r) { width = Math.max(width, r.length); });
    for (var i = 0; i < width; i++) {
      var had = {}, n = 0;
      rows.forEach(function (r) {
        var v = idOf(r[i]);
        if (ID_SHAPE.test(v) && !had[v]) { had[v] = 1; n++; }
      });
      if (n > most) { most = n; col = i; }
    }
    // A first line that is itself a student is no row of headings.
    if (col >= 0 && ID_SHAPE.test(idOf(rows[0][col]))) nameCol = firstCol = lastCol = -1;
    // Two columns, and one is the IDs: the other can only be the names.
    if (col >= 0 && width === 2 && nameCol < 0 && (firstCol < 0 || lastCol < 0)) {
      nameCol = 1 - col;
      guessed = true;
    }
  }

  // Every other headed column, for extraColumns: what the department's own
  // file knows that Banner won't tell faculty.
  var extraCols = [];
  if (headed) headRow.forEach(function (h, i) {
    h = String(h || "").trim();
    if (h && i !== col && i !== nameCol && i !== firstCol && i !== lastCol) extraCols.push({ i: i, head: h });
  });
  var seen = {}, out = [];
  function take(uin, name, r) {
    var k = uin.replace(/^0+/, "");
    if (!uin || seen[k]) return;
    seen[k] = 1;
    var m = { uin: uin, name: name };
    if (r && extraCols.length) {
      m.extra = {};
      extraCols.forEach(function (x) { m.extra[x.head] = String(r[x.i] == null ? "" : r[x.i]).trim(); });
    }
    out.push(m);
  }
  // No column of IDs at all: a line of them, perhaps, separated by spaces.
  if (col < 0) {
    parseUINs(text).forEach(function (u) { if (ID_SHAPE.test(u)) take(u, ""); });
    return out;
  }
  rows.forEach(function (r) {
    var uin = idOf(r[col]);
    // A heading is believed about its column; without one a cell has to look the part.
    if (headed ? !/\d/.test(uin) : !ID_SHAPE.test(uin)) return;
    var name = "";
    if (nameCol >= 0) name = String(r[nameCol] || "").trim();
    else if (firstCol >= 0 && lastCol >= 0)
      name = String(r[lastCol] || "").trim() + ", " + String(r[firstCol] || "").trim();
    // The apostrophe Export puts before a name a spreadsheet would run.
    name = name.replace(/^'(?=[=+\-@])/, "");
    /* Not a name after all: the other column of two held something else, or
     * the file was not in the encoding it was read in and the accents came
     * out as the replacement character. Left blank, Banner's own is shown. */
    if ((guessed && /\d|@/.test(name)) || /�/.test(name)) name = "";
    take(uin, listName(name), r);
  });
  return out;
}

/* ---- columns from a dropped file -------------------------------------------
 *
 * A department's own list knows things Banner does not show faculty: gender,
 * first generation, a scholarship, a cohort. A dropped CSV's other columns
 * come in with its UINs and become filters, and rows to split the outcomes
 * by, for every student they name. Only a column of categories is kept:
 * twenty values at most among the students it names, so an email column, a
 * GPA or a home town never becomes a filter, and nor does a column named for
 * a filter Banner fills already. Held for the session only, in
 * memory, never saved: drop the file again after a reload.
 */
var EXTRA_MAX_VALUES = 20;
var extraKnown = {};          // UIN without leading zeros: {heading: value}
var extraHeads = [];          // headings kept, in the order first dropped

function uinKey(u) { return String(u || "").replace(/^0+/, ""); }

/* Takes in the extra columns of parsed members; returns the headings kept. */
function rememberExtras(members) {
  var vals = {}, heads = [];
  members.forEach(function (m) {
    Object.keys(m.extra || {}).forEach(function (h) {
      if (!vals[h]) { vals[h] = {}; heads.push(h); }
      if (m.extra[h]) vals[h][m.extra[h]] = 1;
    });
  });
  // A column named for a filter Banner already fills (Major, say) would be a
  // second, older copy of it under the same name.
  var own = {};
  FILTER_FIELDS.forEach(function (f) { own[f.label.toLowerCase()] = 1; });
  var kept = heads.filter(function (h) {
    if (own[h.toLowerCase()]) return false;
    var n = Object.keys(vals[h]).length;
    return n > 0 && n <= EXTRA_MAX_VALUES;
  });
  members.forEach(function (m) {
    var k = uinKey(m.uin), row = extraKnown[k] || (extraKnown[k] = {});
    kept.forEach(function (h) { if (m.extra && m.extra[h]) row[h] = m.extra[h]; });
  });
  kept.forEach(function (h) { if (extraHeads.indexOf(h) < 0) extraHeads.push(h); });
  return kept;
}

function extraField(h) {
  return { key: "x:" + h, label: h, extra: true,
    hint: "From a file dropped on the console this session, not from Banner.",
    values: function (s) {
      var row = s && s.uin && extraKnown[uinKey(s.uin)];
      return [(row && row[h]) || UNKNOWN];
    },
    order: function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); } };
}
function extraFields() { return extraHeads.map(extraField); }

/* "PHYS 101-1 Fall 2026.csv". A group has no term of its own, so it is named
 * for the group alone. Characters a file system refuses become a dash. */
function classListFileName(label, termLabel, kind) {
  var name = String(label || "Class list") + (kind === "group" || !termLabel ? "" : " " + termLabel);
  return name.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, "-").replace(/\s+/g, " ").trim().slice(0, 120) + ".csv";
}
