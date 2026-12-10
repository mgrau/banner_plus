/* ---- The pathway editor ---------------------------------------------------
 *
 * Pathways down the side, each saved under its name, and the one picked as a
 * text box beside them. Text, not a form: a pathway is a short list that a
 * department writes once and passes around, and text is what passes around,
 * pasted into an email or into this box on a colleague's machine. A form with
 * a row per course would need its own import and export to do the same.
 *
 * What it understood is shown as it is typed, line numbers and all, because a
 * pathway that silently drops a misspelt line reports students as behind on
 * a course that is not there.
 */

var PATHWAY_EXAMPLE = [
  "grade C",
  "MATH 102M | MATH 103M",
  "MATH 162M",
  "MATH 163 | MATH 166",
  "MATH 211",
  "MATH 212",
  "PHYS 261 | PHYS 226 | PHYS 231?  after MATH 211 (same term)",
  "PHYS 262 | PHYS 227 | PHYS 232?  after PHYS 261, MATH 212",
  "PHYS 323 (fall)"
].join("\n");

function pathwaysBlurb() {
  var list = loadPathwayEntries();
  if (!list.length) return "None yet.";
  return list.map(function (e) { return e.name + (e.on ? "" : " (off)"); }).join(", ");
}

function pathwaySettings() {
  var row = el("div", { style: { padding: "10px 2px", borderTop: "1px solid #eef1f5" } });
  row.appendChild(el("div", { text: "Pathways", style: { fontSize: "13px", fontWeight: "600" } }));
  row.appendChild(el("div", {
    text: "Course sequences to check registrations against. Each becomes a filter " +
          "and a table column saying who is on track, behind or off track.",
    style: { fontSize: "11.5px", color: "#6b7280", lineHeight: "1.45", marginTop: "1px" } }));
  var have = el("div", { text: pathwaysBlurb(), style: {
    fontSize: "12px", color: "#41556f", margin: "6px 0" } });
  row.appendChild(have);
  var edit = btn("Edit pathways…");
  edit.onclick = function () {
    drawerOpen(false);
    showPathwayEditor(function () { have.textContent = pathwaysBlurb(); });
  };
  row.appendChild(edit);
  return row;
}

function showPathwayEditor(onSaved) {
  var entries = loadPathwayEntries();
  if (!entries.length) entries.push({ name: "New pathway", text: "", on: true });
  var sel = 0;

  var back = el("div", { "data-bc-modal": "1", style: {
    position: "absolute", top: "0", left: "0", right: "0", bottom: "0",
    background: "rgba(15,18,25,.55)", zIndex: "40",
    display: "flex", alignItems: "center", justifyContent: "center" } });
  var card = el("div", { style: {
    background: "#fff", borderRadius: "12px", padding: "18px 20px", width: "860px",
    maxWidth: "95%", maxHeight: "92vh", display: "flex", flexDirection: "column",
    boxShadow: "0 20px 50px rgba(0,0,0,.35)", overflow: "auto" } });
  card.onclick = function (ev) { ev.stopPropagation(); };
  card.appendChild(el("div", { text: "Pathways",
    style: { fontWeight: "700", fontSize: "16px", marginBottom: "10px" } }));

  var cols = el("div", { style: { display: "flex", gap: "16px", alignItems: "flex-start" } });
  card.appendChild(cols);

  // ---- the list: tick to use, click to edit ------------------------------
  var side = el("div", { style: { flex: "0 0 190px" } });
  cols.appendChild(side);
  var listBox = el("div", { style: { border: "1px solid #c7d0dd", borderRadius: "6px",
    overflow: "auto", maxHeight: "340px" } });
  side.appendChild(listBox);
  var add = btn("+ New pathway");
  add.style.marginTop = "8px"; add.style.width = "100%";
  side.appendChild(add);
  side.appendChild(el("div", { style: { fontSize: "11px", color: "#6b7280",
    lineHeight: "1.45", marginTop: "8px" },
    text: "Ticked pathways are filters, table columns and reports. Unticked ones stay saved." }));

  function drawList() {
    listBox.innerHTML = "";
    entries.forEach(function (e, i) {
      var row = el("div", { style: { display: "flex", alignItems: "center", gap: "7px",
        padding: "6px 8px", cursor: "pointer", borderBottom: "1px solid #eef1f5",
        background: i === sel ? "#e7f0fd" : "#fff" } });
      var box = el("input", { type: "checkbox", title: "Use this pathway" });
      box.checked = e.on;
      box.onclick = function (ev) { ev.stopPropagation(); e.on = box.checked; };
      row.appendChild(box);
      row.appendChild(el("span", { text: e.name || "Untitled", style: {
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
        fontWeight: i === sel ? "600" : "400", color: e.on ? "#16191f" : "#9aa1ab" } }));
      row.onclick = function () { pick(i); };
      listBox.appendChild(row);
    });
  }

  // ---- the one picked -----------------------------------------------------
  var pane = el("div", { style: { flex: "1 1 auto", minWidth: "0" } });
  cols.appendChild(pane);
  var nameIn = el("input", { type: "text", style: {
    width: "100%", padding: "7px 9px", borderRadius: "6px", border: "1px solid #c7d0dd",
    font: "inherit", fontWeight: "600", color: "#16191f" } });
  nameIn.placeholder = "Pathway name";
  nameIn.oninput = function () { entries[sel].name = nameIn.value; drawList(); };
  pane.appendChild(nameIn);
  pane.appendChild(el("div", { style: { fontSize: "12px", color: "#6b7280",
    lineHeight: "1.5", marginTop: "8px" },
    text: "One step per line, earliest first; each comes after the line above. " +
          "\u201c|\u201d separates courses that count the same, and \u201c?\u201d marks " +
          "one that counts but isn\u2019t preferred. Where two sequences run side by " +
          "side, \u201cafter\u201d names a line\u2019s prerequisites instead, by any of " +
          "their courses; \u201c(same term)\u201d allows one taken alongside, and " +
          "\u201cafter nothing\u201d starts a second ladder. \u201c(fall)\u201d, " +
          "\u201c(spring)\u201d or \u201c(fall, spring)\u201d after a course says when it " +
          "is taught; unmarked, every term. \u201c(any time)\u201d is a required " +
          "course that is never late, so never makes a student behind. " +
          "\u201cmajor Physics\u201d limits the pathway to those majors " +
          "(\u201c|\u201d for more than one, and \u201c*\u201d for any letters: " +
          "\u201cmajor *phys*\u201d takes every major with \u201cphys\u201d in it). \u201cgrade\u201d sets the " +
          "lowest passing grade (C if left out)." }));

  var area = el("textarea", { spellcheck: "false", style: {
    width: "100%", minHeight: "230px", marginTop: "10px", padding: "8px 10px",
    borderRadius: "6px", border: "1px solid #c7d0dd", resize: "vertical",
    font: "12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace", color: "#16191f" } });
  area.placeholder = PATHWAY_EXAMPLE;
  pane.appendChild(area);

  /* Course suggestions, under the box rather than at the caret: a textarea
   * cannot say where its caret is on screen, and a list that stays put is
   * easier to read than one that chases the cursor. Up and down choose; Tab
   * or Enter takes one; Escape dismisses. */
  var sugBox = el("div", { style: {
    border: "1px solid #c7d0dd", borderTop: "0", borderRadius: "0 0 6px 6px",
    fontSize: "12px", display: "none", maxHeight: "190px", overflow: "auto" } });
  pane.appendChild(sugBox);
  var sug = { list: [], at: 0, from: 0 };
  // The word being typed at the caret: "PHYS 26", "MATH211" or "calc".
  // The pathway's own words are not course names.
  function typedAtCaret() {
    var before = area.value.slice(0, area.selectionStart).split("\n").pop();
    // A grade is not a course, and Enter there means a new line.
    if (/^\s*(grade|majors?)\b/i.test(before)) return null;
    var m = /([A-Za-z]{2,}(?: ?\d{1,4}[A-Za-z]{0,2})?)$/.exec(before);
    if (!m || /^(after|pathway|grade|same|term|any|time|anytime|major|majors)$/i.test(m[1])) return null;
    return { text: m[1], from: area.selectionStart - m[1].length };
  }
  function drawSug() {
    sugBox.innerHTML = "";
    sugBox.style.display = sug.list.length ? "block" : "none";
    sug.list.forEach(function (c, i) {
      var row = el("div", { style: {
        padding: "4px 9px", cursor: "pointer", display: "flex", gap: "10px",
        background: i === sug.at ? "#e7f0fd" : "#fff" } });
      row.appendChild(el("b", { text: c.code, style: { whiteSpace: "nowrap" } }));
      row.appendChild(el("span", { text: c.title, style: { color: "#6b7280",
        overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" } }));
      // mousedown, not click: a click would take the focus, and the caret
      // with it, before the course went in.
      row.onmousedown = function (ev) { ev.preventDefault(); sug.at = i; takeSug(); };
      sugBox.appendChild(row);
    });
  }
  function findSug() {
    var t = typedAtCaret();
    sug = { list: t ? suggestCourses(t.text, 8) : [], at: 0, from: t ? t.from : 0 };
    // Nothing to offer once the code is typed in full.
    if (sug.list.length === 1 && t && sug.list[0].code.replace(/ /g, "") ===
        t.text.toUpperCase().replace(/ /g, "")) sug.list = [];
    drawSug();
  }
  function takeSug() {
    var c = sug.list[sug.at];
    if (!c) return;
    var end = area.selectionStart;
    area.value = area.value.slice(0, sug.from) + c.code + area.value.slice(end);
    area.selectionStart = area.selectionEnd = sug.from + c.code.length;
    sug = { list: [], at: 0, from: 0 };
    drawSug();
    reread();
    area.focus();
  }
  area.onblur = function () { sug.list = []; drawSug(); };
  area.onclick = findSug;

  var read = el("div", { style: { fontSize: "12px", marginTop: "8px", minHeight: "18px" } });
  pane.appendChild(read);
  function reread() {
    var r = parsePathwayEntry(entries[sel]);
    read.innerHTML = "";
    if (r.pathway) read.appendChild(el("div", { style: { color: "#41556f" },
      text: "\u2713 " + r.pathway.steps.length + " step" + (r.pathway.steps.length === 1 ? "" : "s") +
            ", passing at " + r.pathway.grade + " or better" +
            (r.pathway.majors ? ", for " + r.pathway.majors.join(" or ") + " majors" : "") }));
    /* A misspelt major judges nobody and says nothing, so name any that no
     * student in view has. Only a hint: the view may be one class. */
    var seen = [];
    S.everyone.forEach(function (s) { seen = seen.concat(s.majors || []); });
    if (r.pathway && r.pathway.majors && S.everyone.length) {
      var unseen = r.pathway.majors.filter(function (p) {
        return !seen.some(function (m) { return majorMatches(p, m); });
      });
      if (unseen.length) read.appendChild(el("div", { style: { color: "#9a6b00" },
        text: "No student shown has the major " + unseen.map(function (m) {
          return "\u201c" + m + "\u201d"; }).join(" or ") +
          ". Check the spelling against the Major filter." }));
    }
    r.errors.forEach(function (e) {
      read.appendChild(el("div", { style: { color: "#b3261e" },
        text: "Line " + e.line + ": " + e.msg }));
    });
    if (!r.pathway && !r.errors.length)
      read.appendChild(el("div", { style: { color: "#9aa1ab" },
        text: "Empty. The grey text is an example; it is not saved." }));
  }
  area.oninput = function () { entries[sel].text = area.value; reread(); findSug(); };

  var del = el("button", { text: "Delete this pathway", style: {
    marginTop: "6px", border: "0", background: "transparent", color: "#b3261e",
    cursor: "pointer", font: "inherit", fontSize: "12px", padding: "0" } });
  pane.appendChild(del);

  function pick(i) {
    sel = i;
    nameIn.value = entries[i].name;
    area.value = entries[i].text;
    sug = { list: [], at: 0, from: 0 };
    drawSug(); drawList(); reread();
  }
  add.onclick = function () {
    entries.push({ name: "New pathway", text: "", on: true });
    pick(entries.length - 1);
    nameIn.focus(); nameIn.select();
  };
  del.onclick = function () {
    entries.splice(sel, 1);
    if (!entries.length) entries.push({ name: "New pathway", text: "", on: true });
    pick(Math.min(sel, entries.length - 1));
  };
  pick(0);

  var bar2 = el("div", { style: {
    display: "flex", gap: "8px", justifyContent: "flex-end", marginTop: "14px" } });
  var cancel = btn("Cancel"), save = btn("Save pathways", true);
  bar2.appendChild(cancel); bar2.appendChild(save);
  card.appendChild(bar2);
  back.appendChild(card);
  app.appendChild(back);

  function close() {
    document.removeEventListener("keydown", onKey, true);
    back.remove();
  }
  // Saved with its errors: the lines that parse work, and the editor says
  // which did not. Refusing the lot over one typo would lose the rest.
  function submit() {
    // An empty one is a "New pathway" never filled in. Names are filter
    // keys, so two of the same name would be one filter: the second is
    // numbered.
    var seen = {}, out = [];
    entries.forEach(function (e) {
      if (!e.text.trim()) return;
      var name = (e.name || "").trim() || "Pathway", base = name, k = 2;
      while (seen[name.toLowerCase()]) name = base + " " + k++;
      seen[name.toLowerCase()] = 1;
      out.push({ name: name, text: e.text, on: e.on });
    });
    savePathwayEntries(out);
    close();
    if (onSaved) onSaved();
    if (S.source) renderMain();
  }
  function onKey(ev) {
    if (sug.list.length && /^(ArrowDown|ArrowUp|Tab|Enter|Escape)$/.test(ev.key) &&
        !ev.metaKey && !ev.ctrlKey) {
      ev.preventDefault(); ev.stopPropagation();
      var n = sug.list.length;
      if (ev.key === "ArrowDown") { sug.at = (sug.at + 1) % n; drawSug(); }
      else if (ev.key === "ArrowUp") { sug.at = (sug.at + n - 1) % n; drawSug(); }
      else if (ev.key === "Escape") { sug.list = []; drawSug(); }
      else takeSug();
      return;
    }
    if (ev.key === "Escape") { ev.stopPropagation(); close(); }
    else if (ev.key === "Enter" && (ev.metaKey || ev.ctrlKey)) { ev.preventDefault(); submit(); }
  }
  cancel.onclick = close;
  back.onclick = close;
  save.onclick = submit;
  document.addEventListener("keydown", onKey, true);
  area.focus();
}
