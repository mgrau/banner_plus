/* ---- The pathway editor ---------------------------------------------------
 *
 * A text box, not a form. A pathway is a short list that a department writes
 * once and passes around, and text is what passes around: pasted into an
 * email, into this box on a colleague's machine, into a README. A form with a
 * row per course would need its own import and export to do the same.
 *
 * What it understood is shown as it is typed, line numbers and all, because a
 * pathway that silently drops a misspelt line reports students as behind on
 * a course that is not there.
 */

var PATHWAY_EXAMPLE = [
  "pathway Physics majors",
  "grade C",
  "MATH 102M | MATH 103M",
  "MATH 162M                        after MATH 102M",
  "MATH 163 | MATH 166              after MATH 162M",
  "MATH 211                         after MATH 163",
  "MATH 212                         after MATH 211",
  "PHYS 261 | PHYS 226 | PHYS 231?  after MATH 211 (same term)",
  "PHYS 262 | PHYS 227 | PHYS 232?  after PHYS 261, MATH 212"
].join("\n");

function pathwaysBlurb() {
  var list = pathways();
  if (!list.length) return "None yet.";
  return list.map(function (p) {
    return p.name + " (" + p.steps.length + " step" + (p.steps.length === 1 ? "" : "s") + ")";
  }).join(", ");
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
  var back = el("div", { "data-bc-modal": "1", style: {
    position: "absolute", top: "0", left: "0", right: "0", bottom: "0",
    background: "rgba(15,18,25,.55)", zIndex: "40",
    display: "flex", alignItems: "center", justifyContent: "center" } });
  var card = el("div", { style: {
    background: "#fff", borderRadius: "12px", padding: "18px 20px", width: "680px",
    maxWidth: "94%", maxHeight: "90vh", display: "flex", flexDirection: "column",
    boxShadow: "0 20px 50px rgba(0,0,0,.35)", overflow: "auto" } });
  card.onclick = function (ev) { ev.stopPropagation(); };
  card.appendChild(el("div", { text: "Pathways",
    style: { fontWeight: "700", fontSize: "16px", marginBottom: "6px" } }));
  card.appendChild(el("div", { style: { fontSize: "12px", color: "#6b7280", lineHeight: "1.5" },
    text: "One step per line, earliest first. “|” separates courses that count the " +
          "same; “?” marks one that counts but isn’t preferred. “after” " +
          "lists the steps that must be passed first, by any of their courses, separated " +
          "by commas; “(same term)” allows one taken alongside. “grade” " +
          "sets the lowest passing grade. Start another with “pathway Name”." }));

  var area = el("textarea", { spellcheck: "false", style: {
    width: "100%", minHeight: "230px", marginTop: "10px", padding: "8px 10px",
    borderRadius: "6px", border: "1px solid #c7d0dd", resize: "vertical",
    font: "12.5px/1.5 ui-monospace,SFMono-Regular,Menlo,monospace", color: "#16191f" } });
  area.placeholder = PATHWAY_EXAMPLE;
  area.value = loadPathwayText();
  card.appendChild(area);

  /* Course suggestions, under the box rather than at the caret: a textarea
   * cannot say where its caret is on screen, and a list that stays put is
   * easier to read than one that chases the cursor. Up and down choose; Tab
   * or Enter takes one; Escape dismisses. */
  var sugBox = el("div", { style: {
    border: "1px solid #c7d0dd", borderTop: "0", borderRadius: "0 0 6px 6px",
    fontSize: "12px", display: "none", maxHeight: "190px", overflow: "auto" } });
  card.appendChild(sugBox);
  var sug = { list: [], at: 0, from: 0 };
  // The word being typed at the caret: "PHYS 26", "MATH211" or "calc".
  // The pathway's own words are not course names.
  function typedAtCaret() {
    var before = area.value.slice(0, area.selectionStart).split("\n").pop();
    // A pathway's name is not a course, and Enter there means a new line.
    if (/^\s*(pathway|grade)\b/i.test(before)) return null;
    var m = /([A-Za-z]{2,}(?: ?\d{1,4}[A-Za-z]{0,2})?)$/.exec(before);
    if (!m || /^(after|pathway|grade|same|term)$/i.test(m[1])) return null;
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
  card.appendChild(read);
  function reread() {
    var r = parsePathways(area.value);
    read.innerHTML = "";
    r.pathways.forEach(function (p) {
      read.appendChild(el("div", { style: { color: "#41556f" },
        text: "✓ " + p.name + ": " + p.steps.length + " step" +
              (p.steps.length === 1 ? "" : "s") + ", passing at " + p.grade + " or better" }));
    });
    r.errors.forEach(function (e) {
      read.appendChild(el("div", { style: { color: "#b3261e" },
        text: "Line " + e.line + ": " + e.msg }));
    });
    if (!r.pathways.length && !r.errors.length)
      read.appendChild(el("div", { style: { color: "#9aa1ab" },
        text: "Empty. The grey text is an example; it is not saved." }));
  }
  area.oninput = function () { reread(); findSug(); };
  reread();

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
    savePathwayText(area.value);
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
