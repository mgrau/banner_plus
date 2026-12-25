#!/usr/bin/env python3
"""Drive the built console against a pretend Banner and check what it draws.

    python3 test/run.py
    python3 test/run.py --keep      # leave the browser open at the end

Builds docs/console.js, starts test/stub.py, and runs the checks below in a
headless Chrome. Each check is a snippet of JavaScript evaluated in the page:
it clicks something, waits for the DOM to settle, and reports pass or fail.

WHY IT DRIVES A BROWSER

Almost all of this program is a reaction to a click. A unit test of the pure
functions would cover the arithmetic and none of the parts that have actually
broken: a stale prefix cached from a 404, a drawer that would not close, an
edit that silently deleted a function. Those only show up when it runs.

WAITING

Never a fixed sleep. waitFor() polls a predicate, because the console fetches
in the background and a sleep long enough to be safe is long enough to make the
suite tedious. A check that times out reports what it was waiting for.
"""

from __future__ import annotations

import argparse
import html as html_lib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import threading
from pathlib import Path
from urllib.parse import unquote

sys.path.insert(0, str(Path(__file__).resolve().parent))
import stub  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
# $CHROME overrides it, so the same suite runs in CI on Linux, where the
# publish workflow will not deploy a bundle that fails it.
CHROME = os.environ.get("CHROME") or "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
PORT = 8802

# Shared helpers, prepended to every check.
PRELUDE = r"""
const app = () => document.getElementById("bc-app");
const $$ = (sel, root) => Array.from((root || app()).querySelectorAll(sel));
const text = (n) => (n ? n.textContent.trim() : "");
const status = () => text(app().children[0].children[2]);
const side = () => app().children[2].children[0];
const main = () => app().children[2].children[1];
const rightPane = () => app().children[2].children[3];
const drawer = () => app().lastElementChild;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function waitFor(what, fn, ms = 8000) {
  const t0 = Date.now();
  for (;;) {
    let v;
    try { v = fn(); } catch (e) { v = null; }
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error("timed out waiting for " + what);
    await sleep(40);
  }
}

// A node whose visible text is exactly s, ignoring nested duplicates.
function byText(sel, s, root) {
  return $$(sel, root).filter((n) => text(n) === s)[0] || null;
}
function containing(sel, s, root) {
  return $$(sel, root).filter((n) => text(n).indexOf(s) > -1);
}
function click(n) {
  if (!n) throw new Error("nothing to click");
  n.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}
function shiftClick(n) {
  if (!n) throw new Error("nothing to shift-click");
  n.dispatchEvent(new MouseEvent("click", { bubbles: true, shiftKey: true }));
}
// The table's Columns button, whatever count of hidden columns it carries.
const columnsButton = () => $$("button", main()).filter((b) => /^Columns( · \d+ hidden)?$/.test(text(b)))[0] || null;
// A sidebar row is in the view when it carries the blue bar.
const highlighted = (r) => /42, 120, 214|2a78d6/.test(r.style.borderLeft);

/* Sidebar rows. There is no id or class to hang off — the console styles
 * inline — so they are told apart by what they say: a section row carries a
 * five-digit CRN, a group row carries "N students". */
const sectionRows = () =>
  Array.from(side().children).filter(
    (n) => /\d{5}/.test(text(n)) && !/\d+ students/.test(text(n)));
const groupRows = () =>
  Array.from(side().children).filter((n) => /\d+ students/.test(text(n)));

/* Boot finishes with the section list, and until it does a background idle()
 * can overwrite whatever the check just caused. Every check that reads the
 * status line waits for this first. */
const booted = () => waitFor("boot to finish", () => sectionRows().length >= 1);

/* The class lists this tab has loaded, forgotten: a group opened now is one
 * opened in a fresh tab, whose students have to be searched for rather than
 * found on a list already here (seedFromRosters). Internal checks only. */
const forgetClassLists = () => {
  const k = window.__bp.rosterKept;
  Object.keys(k).forEach((x) => { delete k[x]; });
};

async function openFall101() {
  await booted();
  click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
  await waitFor("roster", () => $$("img", main()).length >= 3);
}

// A file held over the console, as a drag from the desktop would carry it.
function fileDrag(name, body, type) {
  const dt = new DataTransfer();
  dt.items.add(new File([body], name, { type: type || "text/csv" }));
  return dt;
}
function dropFile(node, name, body, type) {
  const dt = fileDrag(name, body, type);
  node.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
  const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
  node.dispatchEvent(drop);
  return drop.defaultPrevented;
}

// A group with nothing in it, so a check that needs one does not depend on
// whichever check ran before it.
async function makeGroup(name) {
  await booted();
  click(byText("button", "+ New group", side()));
  await waitFor("the group editor", () => byText("div", "New group"));
  const card = byText("div", "New group").parentNode;
  $$("input", card)[0].value = name;
  click(byText("button", "Create group", card));
  await waitFor("the group in the sidebar", () => groupRows().length >= 1);
  return card;
}
"""

CHECKS = [
    ("the testing switch loads the testing build at once, and back", r"""
      await booted();
      const row = await waitFor("the testing switch", () =>
        containing("label", "Use the testing version", drawer())[0]);
      if (/TESTING/.test(text(app().children[0]))) return "the regular build says TESTING";
      const bg = () => getComputedStyle(app().children[0]).backgroundColor;
      const regularBg = bg();
      const first = app();
      row.querySelector("input").click();
      await waitFor("the testing build", () => app() !== first &&
        /TESTING/.test(text(app().children[0])));
      // The whole toolbar, not only a tag, says which version this is.
      if (bg() === regularBg) return "the testing toolbar looks like the regular one";
      if (localStorage.getItem("banner_plus_channel") !== "testing")
        return "the choice was not remembered";
      const hits = await (await fetch("/hits")).json();
      if (hits.indexOf("testing:console.js") < 0) return "not loaded from /testing/: " + hits;
      const second = app();
      const box = await waitFor("the switch, ticked", () => {
        const r = containing("label", "Use the testing version", drawer())[0];
        return r && r.querySelector("input").checked && r.querySelector("input");
      });
      box.click();
      await waitFor("the regular build", () => app() !== second &&
        document.getElementById("bc-app") && !/TESTING/.test(text(app().children[0])));
      if (localStorage.getItem("banner_plus_channel") !== null) return "the choice outlived unticking";
      return true;
    """),

    ("Settings names the version, filled in by the build", r"""
      await booted();
      const line = await waitFor("the version line", () =>
        $$("div", drawer()).filter((n) => /^Banner Plus /.test(text(n)))[0]);
      if (!/^Banner Plus \d+\.\d+\.\d+(\+[0-9a-f]{7})?$/.test(text(line)))
        return "the version line reads: " + text(line);
      return true;
    """),

    ("with testing chosen, the regular bookmark opens the testing build", r"""
      await booted();
      localStorage.setItem("banner_plus_channel", "testing");
      const first = app();
      const s = document.createElement("script");      // a second click of the bookmark
      s.src = "http://pages.localhost:" + location.port + "/console.js?v=" + Date.now();
      document.body.appendChild(s);
      await waitFor("the testing build", () => app() !== first &&
        /TESTING/.test(text(app().children[0])));
      return true;
    """),

    ("terms load, and sub-terms are hidden", r"""
      await waitFor("term dropdown", () => app().querySelector("select").options.length > 1);
      const opts = Array.from(app().querySelector("select").options).map((o) => o.text);
      if (opts[0] !== "All terms") return "first option is " + opts[0];
      if (opts.indexOf("Fall 2026") < 0) return "Fall 2026 missing: " + opts.join("|");
      if (opts.some((o) => /Eight Weeks/.test(o)))
        return "an eight-week sub-term leaked in: " + opts.join("|");
      return true;
    """),

    ("it opens on the term under way, not the newest one listed", r"""
      // Mid-November by the stub's clock, with Spring and Summer 2027 listed above.
      const sel = await waitFor("term dropdown", () => {
        const s = app().querySelector("select");
        return s.options.length > 1 && s;
      });
      const opts = Array.from(sel.options).map((o) => o.text);
      if (opts.indexOf("Summer 2027") !== 1) return "Summer 2027 isn't listed first: " + opts.join("|");
      const picked = sel.options[sel.selectedIndex].text;
      if (picked !== "Fall 2026") return "opened on " + picked;
      return true;
    """),

    ("a term is current until a few days after its exams", r"""
      const terms = [{code: "202630", description: "Summer 2027"},
                     {code: "202620", description: "Spring 2027"},
                     {code: "202610", description: "Fall 2026"},
                     {code: "202617", description: "Fall 2026 Second Eight Weeks"}];
      const on = (d) => (currentTerm(terms, new Date(d)) || {}).description || "none";
      for (const [d, want] of [["2026-08-30T09:00", "Fall 2026"],
                               ["2026-12-20T23:59", "Fall 2026"],
                               ["2026-12-21T00:00", "Spring 2027"],
                               ["2027-05-15T23:59", "Spring 2027"],
                               ["2027-05-16T00:00", "Summer 2027"],
                               ["2027-08-16T00:00", "none"]])
        if (on(d) !== want) return d + " is " + on(d) + ", not " + want;
      return true;
    """),

    ("my classes list, empty section hidden", r"""
      await waitFor("sections", () => sectionRows().length >= 2);
      const labels = sectionRows().map((r) => text(r));
      for (const want of ["PHYS 101", "PHYS 226"])
        if (!labels.some((l) => l.indexOf(want) > -1)) return "no " + want + ": " + labels.join("|");
      if (labels.some((l) => /PHYS 420/.test(l)))
        return "PHYS 420 has nobody in it and should be hidden";
      if (!/2 classes/.test(status())) return "status says: " + status();
      if (!/1 empty hidden/.test(status())) return "the hidden one is not accounted for: " + status();
      return true;
    """),

    ("show empty ticks PHYS 420 into the list, and back out", r"""
      await booted();
      const box = await waitFor("the show-empty box", () =>
        containing("label", "Show empty", side())[0]);
      if (!/Show empty \(1\)/.test(text(box))) return "label says: " + text(box);
      const cb = box.querySelector("input");
      cb.click();
      await waitFor("PHYS 420 to appear", () =>
        sectionRows().some((r) => /PHYS 420/.test(text(r))));
      if (!/3 classes/.test(status())) return "status says: " + status();
      containing("label", "Show empty", side())[0].querySelector("input").click();
      await waitFor("PHYS 420 to go again", () =>
        !sectionRows().some((r) => /PHYS 420/.test(text(r))));
      if (!/1 empty hidden/.test(status())) return "status says: " + status();
      return true;
    """),

    ("roster loads with photographs", r"""
      await openFall101();
      await waitFor("photos", () => /students/.test(status()) && !/Photos/.test(status()));
      const imgs = $$("img", main());
      if (imgs.length !== 3) return imgs.length + " cards, expected 3";
      const real = imgs.filter((i) => /^data:image\/png/.test(i.src)).length;
      // 900003 has no photo on file; the other two do.
      if (real !== 2) return real + " real photos, expected 2 (one student has none)";
      if (!/2\/3 photos/.test(status())) return "status says: " + status();
      return true;
    """),

    ("the photo grid shows a UIN under every name", r"""
      await openFall101();
      const cards = $$("img", main()).map((i) => i.parentNode);
      if (cards.length !== 3) return cards.length + " cards";
      for (const uin of ["01234567", "01234568", "01234569"])
        if (!cards.some((c) => text(c).indexOf(uin) > -1))
          return "no " + uin + " on any card: " + cards.map(text).join(" | ");
      // Under the name, above the major — reading order, not just present.
      const c = cards.filter((c) => /Jane A Doe/.test(text(c)))[0];
      const order = Array.from(c.children).map(text).join(">");
      if (!/Jane A Doe>01234567>Physics/.test(order)) return "wrong order: " + order;
      return true;
    """),

    ("names are title-cased, apostrophes and hyphens kept", r"""
      await openFall101();
      const names = $$("div", main()).map(text);
      if (!names.includes("Jane A Doe")) return "no 'Jane A Doe' in " + names.slice(0, 12).join("|");
      if (!names.includes("Mary-Jo O'Brien"))
        return "no 'Mary-Jo O'Brien' in " + names.slice(0, 12).join("|");
      return true;
    """),

    ("table view: columns, sort, no GPA column", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = $$("th", main()).map((h) => text(h).replace(/[▲▼]\s*$/, "").trim());
      if (heads.some((h) => /GPA/i.test(h))) return "GPA column is back: " + heads.join("|");
      for (const want of ["Name", "UIN", "Major", "Standing", "Admitted", "Email"])
        if (!heads.includes(want)) return "missing column " + want + ": " + heads.join("|");
      // The <b>, because a confidential student's cell also carries a "C".
      const names = () => $$("tr", main()).slice(1)
        .map((r) => text(r.children[2].querySelector("b"))).join("|");
      // By surname, the way a class list reads. By first name, John Smith
      // would come second.
      if (names() !== "Jane A Doe|Mary-Jo O'Brien|John Smith")
        return "Name does not sort by surname: " + names();
      click(byText("th", "Name ▲", main()) || $$("th", main())[2]);
      await sleep(50);
      if (names() !== "John Smith|Mary-Jo O'Brien|Jane A Doe")
        return "Name ▼ is not the reverse: " + names();
      // Admitted runs by the calendar: Summer 2024 before Fall 2024.
      click(byText("th", "Admitted", main()));
      await sleep(50);
      if (names() !== "John Smith|Jane A Doe|Mary-Jo O'Brien")
        return "Admitted is not in calendar order: " + names();
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("the table hides columns, and widths reset", r"""
      await openFall101();
      if (!main().querySelector('button[aria-label="Print photo roster"] svg'))
        return "no print icon";
      if (columnsButton()) return "Columns offered in the photo grid";
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = () => $$("th", main()).map((h) => text(h).replace(/[▲▼]\s*$/, "").trim());
      const uinCol = () => $$("col", main())[3];
      const uinGrip = () => byText("th", "UIN", main()).lastElementChild;

      // Drag UIN wider, then double-click its edge for the default back.
      const g = uinGrip();
      g.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 100 }));
      document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 180 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      if (uinCol().style.width !== "172px") return "drag gave " + uinCol().style.width;
      uinGrip().dispatchEvent(new MouseEvent("dblclick", { bubbles: true }));
      if (uinCol().style.width !== "92px") return "double-click gave " + uinCol().style.width;
      if (/uin/.test(localStorage.getItem("banner_console_colw") || ""))
        return "the reset width is still stored";
      if (heads().join("|").indexOf("Name") < 0) return "the double-click sorted away the table";

      // Widen it again and reset every width from the menu.
      uinGrip().dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 100 }));
      document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 150 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      click(columnsButton());
      const box = (label) => {
        const l = $$("label", main()).filter((n) => text(n) === label)[0];
        return l && l.querySelector('input[type="checkbox"]');
      };
      await waitFor("the columns menu", () => box("Email"));
      if (!box("Name").disabled) return "Name can be hidden";
      click(byText("button", "Reset column widths", main()));
      await waitFor("UIN back to its default", () => uinCol().style.width === "92px");

      // Hide Email; it stays hidden across a redraw, and comes back.
      box("Email").click();
      await waitFor("Email gone", () => !heads().includes("Email"));
      if (!byText("button", "Columns · 4 hidden", main())) return "the button doesn't count it: " + text(columnsButton());
      click(byText("button", "Photos", main()));
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      if (heads().includes("Email")) return "Email came back after a redraw";
      click(columnsButton());
      await waitFor("the columns menu", () => box("Email"));
      box("Email").click();
      await waitFor("Email back", () => heads().includes("Email"));
      document.body.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await waitFor("the menu closed", () => !box("Email"));
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("the roster's buttons carry an icon beside their words", r"""
      await openFall101();
      const plain = ["Photos", "Table", "Filter", "Select all", "Clear", "Scheduling"]
        .filter((t) => { const b = byText("button", t, main()); return !b || !b.querySelector("svg"); });
      if (plain.length) return "no icon on: " + plain.join(", ");
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      if (!columnsButton().querySelector("svg")) return "no icon on Columns";
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("table columns reorder by dragging a heading or a menu row, and Name stays first", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = () => $$("th", main()).map((t) => text(t).replace(/ [▲▼]$/, "")).filter(Boolean);
      const th = (label) => $$("th", main()).filter((t) => text(t).replace(/ [▲▼]$/, "") === label)[0];
      const drag = (from, to, side) => {
        const dt = new DataTransfer();
        const r = to.getBoundingClientRect();
        const at = { bubbles: true, cancelable: true, dataTransfer: dt,
          clientX: side === "before" ? r.left + 2 : r.right - 2,
          clientY: side === "before" ? r.top + 2 : r.bottom - 2 };
        from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
        to.dispatchEvent(new DragEvent("dragover", at));
        to.dispatchEvent(new DragEvent("drop", at));
        from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
      };
      const start = heads().join("|");
      if (!/^Name\|UIN\|Grade\|Major/.test(start)) return "unexpected start: " + start;

      // Email, dropped on the left half of UIN, lands before it.
      drag(th("Email"), th("UIN"), "before");
      await waitFor("Email second", () => heads()[1] === "Email");
      // Dropped on Name, a column goes first after Name; Name itself won't move.
      drag(th("Admitted"), th("Name"), "after");
      await waitFor("Admitted second", () => heads()[1] === "Admitted");
      if (th("Name").draggable) return "Name can be dragged";
      if (heads()[0] !== "Name") return "Name moved: " + heads().join("|");

      // The order outlives a redraw.
      click(byText("button", "Photos", main()));
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      if (heads().slice(0, 3).join("|") !== "Name|Admitted|Email")
        return "after a redraw: " + heads().join("|");

      // In the Columns menu, UIN dragged below the last row goes last.
      click(columnsButton());
      const row = (key) => main().querySelector('[data-bc-col="' + key + '"]');
      await waitFor("the columns menu", () => row("uin"));
      drag(row("uin"), row("year"), "after");
      await waitFor("UIN last", () => heads()[heads().length - 1] === "UIN");

      // The menu stays open through a move, so the next one is a drag away.
      if (!row("uin")) return "the menu closed after a move";
      click(byText("button", "Reset column order", main()));
      await waitFor("the first order", () => heads().join("|") === start);
      return true;
    """),

    ("a class's table shows each student's grade in it, final or midterm", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = () => $$("th", main()).map((t) => text(t).replace(/ [▲▼]$/, "")).filter(Boolean);
      if (heads().slice(0, 3).join("|") !== "Name|UIN|Grade") return "headings: " + heads().join("|");
      const gradeIdx = () => heads().indexOf("Grade") + 2;      // the tick box and the photo come first
      const col = () => $$("tr", main()).slice(1)
        .map((r) => text(r.children[2]) + " " + text(r.children[gradeIdx()])).join("|");
      // Before finals, the midterm grade, said to be one; John has none.
      // (John's name cell carries a C: his record is confidential.)
      if (col() !== "Jane A Doe C- midterm|Mary-Jo O'Brien B+ midterm|John Smith C ") return "fall: " + col();
      const jane = $$("tr", main())[1].querySelector("[data-bc-grade]");
      if (!jane || jane.getAttribute("data-bc-grade") !== "C- midterm") return "Jane's grade cell";
      if (getComputedStyle(jane.firstChild).backgroundColor !== "rgb(170, 176, 184)")
        return "Jane's chip is not a C's colour: " + getComputedStyle(jane.firstChild).backgroundColor;

      // Sorted by grade: best first, and the blank last.
      click($$("th", main()).filter((t) => /^Grade/.test(text(t)))[0]);
      await waitFor("sorted by grade", () => /^Grade ▲/.test(text($$("th", main()).filter((t) => /^Grade/.test(text(t)))[0])));
      if (col() !== "Mary-Jo O'Brien B+ midterm|Jane A Doe C- midterm|John Smith C ") return "sorted: " + col();

      // Several classes at once have no one grade to show.
      shiftClick(sectionRows()[1]);
      await waitFor("both rosters", () => $$("tr", main()).length === 5, 9000);
      if (heads().indexOf("Grade") > -1) return "a view of two classes has a Grade column";

      // A finished term has finals.
      const sel = app().querySelector("select");
      sel.value = "202520";
      sel.dispatchEvent(new Event("change"));
      click(await waitFor("PHYS 232", () => sectionRows().filter((r) => /PHYS 232/.test(text(r)))[0], 9000));
      await waitFor("its table", () => $$("tr", main()).length === 3 && /Grade/.test(text(main().querySelector("tr"))), 9000);
      if (col() !== "Jane A Doe A|John Smith C B") return "spring: " + col();
      return true;
    """),

    ("a group named after a class shows each student's grade in it, from their record", r"""
      await openFall101();
      // Jane took PHYS 232 last spring; Mary-Jo never has.
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      cards.filter((c) => /Jane A Doe|Mary-Jo/.test(text(c))).forEach((c) => click(tickOf(c)));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 2 students"))).parentNode;
      $$("input", card)[0].value = "phys232 lab crew";
      click(byText("button", "Create group", card));
      click(await waitFor("the group", () => groupRows()[0]));
      await waitFor("its roster", () => $$("img", main()).length === 2, 9000);
      click(byText("button", "Table", main()));
      const heads = () => $$("th", main()).map((t) => text(t).replace(/ [▲▼]$/, "")).filter(Boolean);
      await waitFor("a Grade column", () => heads().indexOf("Grade") === 2);
      const th = $$("th", main()).filter((t) => /^Grade/.test(text(t)))[0];
      if (!/PHYS 232/.test(th.title)) return "the heading's hint: " + th.title;
      // An earlier term's grade says which term it is.
      const cell = () => $$("tr", main()).slice(1).map((r) => text(r.children[2]) + ":" +
        text(r.children[heads().indexOf("Grade") + 2])).join("|");
      await waitFor("Jane's PHYS 232 grade", () => cell() === "Jane A Doe:A Spring 2026|Mary-Jo O'Brien:", 9000);
      const jane = $$("tr", main())[1].querySelector("[data-bc-grade]");
      if (!jane || jane.getAttribute("data-bc-grade") !== "A") return "Jane's grade cell";

      // Its retention counts from the course too: Jane took it last spring
      // and came back this fall; Mary-Jo never took it, so is left out.
      click(byText("button", "Charts", main()));
      const ret = await waitFor("the retention chart", () => main().querySelector('[data-bc-chart="retention"]'), 15000);
      const steps = $$("[data-step]", ret).map((c) => c.getAttribute("data-step") + ":" +
        c.getAttribute("data-enrolled") + "/" + c.getAttribute("data-start")).join(" ");
      if (steps !== "1:1/1") return "retention: " + steps;
      // Mary-Jo's record may still be on its way: the card says who it left
      // out once it has heard about everyone.
      const head = () => containing("div", "Retention after PHYS 232", main()).pop();
      try {
        await waitFor("Mary-Jo left out", () => head() &&
          /1 who haven't taken PHYS 232 by Fall 2026 is left out/.test(text(head().parentNode)), 9000);
      } catch (e) {
        return "the retention card: " + (head() ? text(head().parentNode).slice(0, 400) : "missing");
      }
      return true;
    """),

    ("a class's grades are shown beside its roster, and come back after a student", r"""
      await openFall101();
      const shown = () => rightPane().style.display !== "none" && /Grades in/.test(text(rightPane()));
      await waitFor("the grade panel", shown);
      const rows = () => $$("[data-bc-graderow]", rightPane())
        .map((r) => r.getAttribute("data-bc-graderow") + "=" + r.getAttribute("data-n")).join(" ");
      // Midterms only, so far: Jane C-, Mary-Jo B+, John none on the class list.
      if (rows() !== "A=0 B+=1 B=0 C=0 C-=1 D=0 F=0") return "rows: " + rows();
      const sub = text(rightPane().querySelector("[data-bc-gradesub]"));
      if (!/^Midterm grades, until there are finals, Fall 2026\. 2 of 3 students with one\.$/.test(sub))
        return "sub: " + sub;
      const facts = text(rightPane().querySelector("[data-bc-gradefacts]"));
      if (facts !== "Average 2.50 on 2 letter grades · DFW 0% (0 of 2)") return "facts: " + facts;
      if (!/^1 with no grade$/.test(text(rightPane().querySelector("[data-bc-gradenone]"))))
        return "ungraded: " + text(rightPane().querySelector("[data-bc-gradenone]"));

      // A grade selects who got it.
      click(rightPane().querySelector('[data-bc-graderow="B+"]'));
      if (!/^Selected 1 student: B\+ in /.test(status())) return "status: " + status();

      // A student takes the pane, and closing them brings the grades back.
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's pane", () => byText("div", "John Smith", rightPane()));
      if (/Grades in/.test(text(rightPane()))) return "the panel is still there under John";
      click(byText("button", "×", rightPane()));
      await waitFor("the grade panel again", shown);

      // Its × hides it, and the Grades button brings it back.
      click(byText("button", "×", rightPane()));
      await waitFor("the pane to close", () => rightPane().style.display === "none");
      const gb = () => main().querySelector("[data-bc-gradesbtn]");
      await waitFor("the Grades button", gb);
      click(gb());
      await waitFor("the grade panel from the button", shown);
      return true;
    """),

    ("a group named after a course shows how its grades fell, from their records", r"""
      await openFall101();
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      cards.filter((c) => /Jane A Doe|Mary-Jo/.test(text(c))).forEach((c) => click(tickOf(c)));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 2 students"))).parentNode;
      $$("input", card)[0].value = "PHYS 232 last spring";
      click(byText("button", "Create group", card));
      click(await waitFor("the group", () => groupRows()[0]));
      await waitFor("its roster", () => $$("img", main()).length === 2, 9000);
      await waitFor("the grade panel", () => /Grades in PHYS 232/.test(text(rightPane())), 9000);
      const rows = $$("[data-bc-graderow]", rightPane())
        .map((r) => r.getAttribute("data-bc-graderow") + "=" + r.getAttribute("data-n")).join(" ");
      if (rows !== "A=1 B=0 C=0 D=0 F=0") return "rows: " + rows;
      const sub = text(rightPane().querySelector("[data-bc-gradesub]"));
      if (sub !== "Final grades, from the latest time each student took it. 1 of 2 students with one.")
        return "sub: " + sub;
      const facts = text(rightPane().querySelector("[data-bc-gradefacts]"));
      if (facts !== "Average 4.00 on 1 letter grade · DFW 0% (0 of 1)") return "facts: " + facts;
      return true;
    """),

    ("a class with no grades has no grade panel", r"""
      await booted();
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("roster", () => $$("img", main()).length === 2, 9000);
      await waitFor("the load to finish", () => /^2 students/.test(status()), 9000);
      if (rightPane().style.display !== "none") return "the right pane opened: " + text(rightPane()).slice(0, 200);
      if (main().querySelector("[data-bc-gradesbtn]")) return "a Grades button with no grades";
      return true;
    """),

    ("a grade sort puts WF between F and W, and a group's class is read off its name", r"""
      await booted();
      const order = ["W", "A", "F", "Pass", "WF", "B+"].map((g) => ({ grade: g }))
        .sort((a, b) => gradeRank(b) - gradeRank(a)).map((g) => g.grade).join(",");
      if (order !== "A,B+,F,WF,W,Pass") return "order: " + order;
      if (courseInName("PHYS 231") !== "PHYS 231" || courseInName("phys231 lab crew") !== "PHYS 231" ||
          courseInName("MATH 162M Fall 2025") !== "MATH 162M") return "course in name";
      if (courseInName("Fall 2025 advisees") !== null || courseInName("Lab crew") !== null) return "no course in name";
      const row = (termCode, course, final, status) => ({ termCode, course, final, status });
      const s = { history: [row("202410", "PHYS 231", "F"), row("202510", "PHYS 231", "W", "Withdrawn"),
        row("202510", "PHYS 231", "B"), row("202520", "PHYS 232", "A"), row("202620", "PHYS 231", "")] };
      // The latest attempt by the term shown, a graded row over a withdrawn one.
      const g = courseGrade(s, "PHYS 231", "202610");
      if (!g || g.grade !== "B" || g.term !== "Fall 2025") return "latest: " + JSON.stringify(g);
      // A term in the name picks that attempt.
      const f = courseGrade(s, "phys 231", "202610", { season: "Fall", year: 2024 });
      if (!f || f.grade !== "F") return "named term: " + JSON.stringify(f);
      if (courseGrade(s, "PHYS 101", "202610") !== null) return "a course never taken has a grade";
      return true;
    """),

    ("up and down step through student records in the order shown", r"""
      await openFall101();
      const key = (k, extra) => document.body.dispatchEvent(new KeyboardEvent("keydown",
        Object.assign({ key: k, bubbles: true, cancelable: true }, extra || {})));
      const showing = (name) => waitFor(name + " in the pane", () =>
        text(rightPane()).indexOf(name) === 0, 9000);

      // The grid, in the order it is drawn.
      const cards = $$("img", main()).map((i) => i.parentNode);
      const order = cards.map((c) => text(c.children[1]));
      click(cards[0]);
      await showing(order[0]);
      key("ArrowDown"); await showing(order[1]);
      key("ArrowDown"); await showing(order[2]);
      // It stops at the end rather than wrapping.
      key("ArrowDown"); await sleep(120);
      if (text(rightPane()).indexOf(order[2]) !== 0) return "it moved past the last student";
      key("ArrowUp"); await showing(order[1]);
      // A modifier means something else; leave it alone.
      key("ArrowUp", { shiftKey: true }); await sleep(120);
      if (text(rightPane()).indexOf(order[1]) !== 0) return "shift+up moved the pane";

      // The table follows its own sort, not the roster's order.
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      click(byText("th", "Name ▲", main()) || $$("th", main())[2]);
      await waitFor("descending", () => /John Smith/.test(text($$("tr", main())[1])));
      click($$("tr", main())[1]);
      await showing("John Smith");
      key("ArrowDown"); await showing("Mary-Jo O'Brien");
      key("ArrowDown"); await showing("Jane A Doe");
      if (!/231, 240, 253|e7f0fd/.test($$("tr", main())[3].style.background))
        return "the table does not mark the record shown";
      click(byText("th", "Name ▼", main()) || $$("th", main())[2]);
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("filter by matriculation year and admit term", r"""
      await openFall101();
      const chip = (s) => containing("button", s, main())[0];
      const menuRows = () => $$("label", main()).filter((l) => l.querySelector('input[type="checkbox"]'));
      const pick = async (v) => {
        const row = await waitFor("the " + v + " option", () =>
          menuRows().filter((l) => text(l).indexOf(v) === 0)[0]);
        click(row.querySelector("input"));
      };
      // Behind a button until asked for.
      if (chip("Matriculated")) return "the filter bar shows before Filter is clicked";
      click(byText("button", "Filter", main()));
      await waitFor("the filter bar", () => chip("Matriculated"));
      if (!chip("Admit term") || !chip("Registered in Fall 2026"))
        return "filter bar: " + $$("button", main()).map(text).join(" | ");

      // Academic years, newest first: Summer 2024 belongs to 2023–24.
      click(chip("Matriculated"));
      await waitFor("the year menu", () => menuRows().length === 2);
      const years = menuRows().map(text).join(" | ");
      if (years !== "2024–252 | 2023–241") return "years: " + years;
      await pick("2024–25");
      await waitFor("two shown", () => $$("img", main()).length === 2);
      if (!/2 of 3 students/.test(text(main()))) return "count: " + text(main()).slice(0, 120);
      if (!/Matriculated: 2024–25/.test(text(chip("Matriculated")))) return "chip: " + text(chip("Matriculated"));

      // Whole admit terms, newest first, and the two filters combine.
      click(chip("Admit term"));
      await waitFor("the admit-term menu", () => menuRows().length === 3);
      const terms = menuRows().map((l) => text(l).replace(/\d$/, "")).join(",");
      if (terms !== "Spring 2025,Fall 2024,Summer 2024") return "admit terms: " + terms;
      await pick("Fall 2024");
      await waitFor("Jane alone", () => $$("img", main()).length === 1);
      if (!/Jane A Doe/.test(text(main()))) return "the wrong student is left";
      // The button counts what is on, so hiding the bar cannot hide a filter.
      if (!byText("button", "Filter · 2", main())) return "the Filter button does not count two";

      // Actions read what is shown.
      click(byText("button", "Select all", main()));
      await waitFor("one selected", () => /1 selected/.test(text(main())));
      click(byText("button", "Clear", main()));

      // A click elsewhere closes the menu; Clear filters brings everyone back.
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      await waitFor("menu closed", () => !menuRows().length);
      click(byText("button", "Clear filters", main()));
      await waitFor("all three", () => $$("img", main()).length === 3);

      // A filter belongs to its view: another class starts unfiltered.
      click(chip("Matriculated"));
      await pick("2023–24");
      await waitFor("John alone", () => $$("img", main()).length === 1);
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("PHYS 226 unfiltered", () => $$("img", main()).length === 2 &&
        !/ of /.test(text(main()).slice(0, 80)), 9000);
      return true;
    """),

    ("semesters here count three to a year from the admit term, summers included", r"""
      await booted();
      // Admitted Fall 2025: that fall, the spring, the summer, then the next fall.
      const got = ["202510", "202520", "202530", "202610", "202620"]
        .map((t) => semestersHere("Fall 2025", t)).join(",");
      if (got !== "0,1,2,3,4") return "semesters: " + got;
      const years = [0, 2, 3, 5, 6, 11, 12].map(yearHere).join(",");
      if (years !== "1,1,2,2,3,4,5") return "years: " + years;
      // A summer admit, and a part-of-term, which lands on its season.
      if (semestersHere("Summer 2024", "202610") !== 7) return "summer admit: " + semestersHere("Summer 2024", "202610");
      if (semestersHere("Fall 2025", "202617") !== 3) return "part-of-term: " + semestersHere("Fall 2025", "202617");
      // Nothing to count from, or admitted after the term shown.
      if (semestersHere("", "202610") !== null) return "no admit term should be unknown";
      if (semestersHere("Fall 2027", "202610") !== null) return "a later admit term should be unknown";
      if (yearHere(null) !== null) return "an unknown count has no year";
      return true;
    """),

    ("the table says how long each student has been here, and it filters by year", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = () => $$("th", main()).map((h) => text(h).replace(/[▲▼]\s*$/, "").trim());
      const col = (name) => {
        const i = heads().indexOf(name);
        if (i < 0) throw new Error("no " + name + " column: " + heads().join("|"));
        return $$("tr", main()).slice(1).map((r) => text(r.children[2].querySelector("b")) + " " + text(r.children[i])).join("|");
      };
      // Year is shown, as a number; Semesters starts hidden, a tick away in
      // Columns, as GPA and Degree do.
      if (heads().indexOf("Semesters") > -1) return "Semesters is shown before anyone asked for it";
      if (!byText("button", "Columns · 3 hidden", main())) return "Columns does not count it hidden: " + text(columnsButton());
      // Fall 2026: Jane came in Fall 2024, John in Summer 2024, Mary-Jo in Spring 2025.
      if (col("Year") !== "Jane A Doe 3|Mary-Jo O'Brien 2|John Smith 3") return "years: " + col("Year");
      click(byText("button", "Columns · 3 hidden", main()));
      const semBox = await waitFor("Semesters in Columns", () =>
        main().querySelector('[data-bc-col="semesters"] input'));
      if (semBox.checked) return "Semesters is ticked in Columns while hidden";
      semBox.checked = true;
      semBox.dispatchEvent(new Event("change"));
      await waitFor("the Semesters column", () => heads().indexOf("Semesters") > -1);
      if (JSON.parse(localStorage.getItem("banner_console_colhide")).semesters !== false)
        return "showing it was not kept: " + localStorage.getItem("banner_console_colhide");
      click(columnsButton());
      await waitFor("Columns closed", () => !main().querySelector('[data-bc-col="semesters"]'));
      if (col("Semesters") !== "Jane A Doe 6|Mary-Jo O'Brien 5|John Smith 7") return "semesters: " + col("Semesters");
      // The heading says what is counted, since Standing sits two columns away.
      const th = byText("th", "Semesters", main());
      if (!/Fall 2026/.test(th.title) || !/summers/.test(th.title)) return "heading tooltip: " + th.title;
      click(th);
      await waitFor("sorted by semesters", () => byText("th", "Semesters ▲", main()));
      if (col("Semesters") !== "Mary-Jo O'Brien 5|Jane A Doe 6|John Smith 7") return "sorted: " + col("Semesters");

      // The filter names the same years, fewest first.
      click(byText("button", "Filter", main()));
      const chip = await waitFor("the Year here filter", () => containing("button", "Year here", main())[0]);
      click(chip);
      const rows = await waitFor("its menu", () => {
        const r = $$("label", main()).filter((l) => l.querySelector('input[type="checkbox"]') && /^Year \d/.test(text(l)));
        return r.length ? r : null;
      });
      if (rows.map(text).join(" | ") !== "Year 21 | Year 32") return "year menu: " + rows.map(text).join(" | ");
      click(rows[0].querySelector("input"));
      await waitFor("the second-years", () => /1 of 3 students/.test(text(main())));
      if (col("Year") !== "Mary-Jo O'Brien 2") return "filtered: " + col("Year");
      click(byText("button", "Clear filters", main()));
      await waitFor("everyone back", () => $$("tr", main()).length === 4);

      // The student pane says it in words.
      click($$("tr", main()).filter((r) => /Jane/.test(text(r)))[0]);
      await waitFor("Jane's pane", () => /Year: 3/.test(text(rightPane())));
      if (/semesters? before|Here:/.test(text(rightPane()))) return "the pane still counts semesters: " + text(rightPane()).slice(0, 300);
      // Its facts are two columns: UIN beside Standing, and Email across both.
      const facts = rightPane().querySelector("[data-bc-facts]");
      const fact = (label) => $$("div", facts).filter((d) => text(d).indexOf(label + ": ") === 0)[0];
      const top = (label) => Math.round(fact(label).getBoundingClientRect().top);
      if (top("UIN") !== top("Standing") || top("Major") !== top("College"))
        return "the facts are not in two columns: " + text(facts);
      if (top("Standing") >= top("Major")) return "Major is not under UIN and Standing";
      if (fact("Email").getBoundingClientRect().width < facts.getBoundingClientRect().width - 2)
        return "Email does not run across both columns";

      // It follows the term shown: by Spring 2027 Jane has been here one more.
      const sel = app().querySelector("select");
      sel.value = "202620";
      sel.dispatchEvent(new Event("change"));
      await waitFor("the spring roster", () => $$("tr", main()).length === 3 &&
        /Spring 2027/.test(byText("th", "Semesters ▲", main()).title), 9000);
      if (col("Semesters") !== "Linh Nguyen 4|Jane A Doe 7") return "spring: " + col("Semesters");
      return true;
    """),

    ("filter by major, double majors under both", r"""
      await openFall101();
      const chip = () => containing("button", "Major", main())[0];
      const menuRows = () => $$("label", main()).filter((l) => l.querySelector('input[type="checkbox"]'));
      const pick = async (v) => {
        const row = await waitFor("the " + v + " option", () =>
          menuRows().filter((l) => text(l).indexOf(v) === 0)[0]);
        click(row.querySelector("input"));
      };
      click(byText("button", "Filter", main()));
      await waitFor("the filter bar", () => chip());
      click(chip());
      await waitFor("the major menu", () => menuRows().length === 3);
      // Mary-Jo's second major is an option of its own, counted once.
      const majors = menuRows().map(text).join(" | ");
      if (majors !== "Astrophysics1 | Mathematics1 | Physics2") return "majors: " + majors;
      await pick("Mathematics");
      await waitFor("Mary-Jo alone", () => $$("img", main()).length === 1);
      if (!/Mary-Jo/.test(text(main()))) return "the wrong student is left";
      // Ticking her first major as well still shows her once, beside Jane.
      await pick("Physics");
      await waitFor("the two physics majors", () => $$("img", main()).length === 2);
      if (/John Smith/.test(text(main()))) return "John is not a physics major";
      click(byText("button", "Clear filters", main()));
      await waitFor("all three", () => $$("img", main()).length === 3);
      return true;
    """),

    ("a pathway judges a term by what was passed and what is being taken", r"""
      const text = [
        "pathway Physics", "grade C",
        "MATH 162M",
        "MATH 163 | MATH 166             after MATH 162M",
        "MATH 211                        after MATH 163",
        "MATH 212                        after MATH 211",
        "PHYS 261 | PHYS 226 | PHYS 231? after MATH 211 (same term)",
        "PHYS 262 | PHYS 227 | PHYS 232? after PHYS 261, MATH 212"].join("\n");
      const parsed = parsePathways(text);
      if (parsed.errors.length) return "errors: " + JSON.stringify(parsed.errors);
      const pw = parsed.pathways[0];
      if (pw.name !== "Physics" || pw.steps.length !== 6) return "parsed: " + JSON.stringify(pw);

      // Judged in Spring (202620); Fall (202610) is before it.
      const row = (t, course, final, status) =>
        ({ termCode: t, course, final: final || "", status: status || "" });
      const judge = (h) => pathwayStatus(pw, h, "202620");
      const cases = [
        ["passed Calculus I, in Calculus II and not Physics I",
         [row("202610", "MATH 211", "C"), row("202620", "MATH 212")],
         "Behind", /not in PHYS 261 \/ PHYS 226/],
        // Banner's PHYS 231N is the 231 the pathway names.
        ["in the course that counts but is not preferred",
         [row("202610", "MATH 211", "B"), row("202620", "PHYS 231N"), row("202620", "MATH 212")],
         "On track,Not preferred", /in PHYS 231 rather than PHYS 261/],
        // Calculus I still in progress counts as passed for the next term.
        ["Calculus I under way, Physics I and Calculus II next",
         [row("202610", "MATH 211"), row("202620", "PHYS 261N"), row("202620", "MATH 212")],
         "On track", null],
        ["in Calculus I, Physics I possible alongside",
         [row("202610", "MATH 163", "A"), row("202620", "MATH 211")],
         "On track,Could add (same term)", /could add PHYS 261/],
        ["registered for nothing on it",
         [row("202610", "MATH 162M", "B"), row("202620", "ENGL 110C")],
         "Off track", /last reached MATH 162M/],
        ["C- is not a pass, so Calculus I again",
         [row("202610", "MATH 211", "C-"), row("202620", "MATH 211")],
         "On track,Retaking,Could add (same term)", /retaking MATH 211/],
        // Placed into Calculus I: no precalculus anywhere, and no complaint.
        ["placed straight into Calculus I",
         [row("202620", "MATH 211")], "On track,Could add (same term)", null],
        // AP calculus is not in the history; being in Physics I says it happened.
        ["in Physics I and Calculus II with no calculus on record",
         [row("202620", "PHYS 261"), row("202620", "MATH 212")], "On track", null],
        ["withdrawn from the only course this term",
         [row("202610", "MATH 162M", "A"), row("202620", "MATH 163", "W", "Withdrawn")],
         "Off track", null],
        ["passed Physics II",
         [row("202610", "PHYS 262", "B")], "Complete", null],
        // A later term does not count towards this one.
        ["registered next year but not this term",
         [row("202610", "MATH 211", "A"), row("202710", "PHYS 261")], "Off track", null]];
      for (const [what, h, want, note] of cases) {
        const r = judge(h);
        if (r.statuses.join() !== want) return what + ": " + r.statuses.join() + " · " + r.notes.join("; ");
        if (note && !note.test(r.notes.join("; "))) return what + ": notes say " + r.notes.join("; ");
      }

      // A course taught only in the fall. In the spring, nobody is behind on it,
      // and a student who failed it has nothing to do until the fall.
      const fall = parsePathways("PHYS 262\nPHYS 323 (fall)").pathways[0];
      if (fall.steps[1].offered.join() !== "fall") return "offered: " + JSON.stringify(fall.steps[1]);
      const terms = [
        ["failed in the fall, judged in the spring", "202620",
         [row("202510", "PHYS 262", "B"), row("202610", "PHYS 323", "D")],
         "Waiting,Must retake", /^retake PHYS 323 \(Fall\)$/],
        ["passed Physics II in the fall, judged in the spring", "202620",
         [row("202610", "PHYS 262", "B")], "Waiting", /^PHYS 323 next offered in Fall$/],
        ["failed, and not back in it the next fall", "202710",
         [row("202510", "PHYS 262", "B"), row("202610", "PHYS 323", "C-")],
         "Off track,Must retake", /retake PHYS 323 \(Fall\)/],
        ["failed, and back in it the next fall", "202710",
         [row("202510", "PHYS 262", "B"), row("202610", "PHYS 323", "F"), row("202710", "PHYS 323")],
         "On track,Retaking", /^retaking PHYS 323$/]];
      for (const [what, t, h, want, note] of terms) {
        const r = pathwayStatus(fall, h, t);
        if (r.statuses.join() !== want) return what + ": " + r.statuses.join() + " · " + r.notes.join("; ");
        if (!note.test(r.notes.join("; "))) return what + ": notes say " + r.notes.join("; ");
      }
      if (!/is not a term/.test(JSON.stringify(parsePathways("PHYS 323 (autumn)").errors)))
        return "(autumn) was taken for a term";

      // Sorted off track, behind, not preferred, on track, complete.
      const ranked = [
        [row("202610", "PHYS 262", "B")],
        [row("202610", "MATH 211", "B"), row("202620", "PHYS 261"), row("202620", "MATH 212")],
        [row("202610", "MATH 211", "B"), row("202620", "PHYS 231"), row("202620", "MATH 212")],
        [row("202610", "MATH 211", "C"), row("202620", "MATH 212")],
        [row("202610", "MATH 162M", "B")]].map(judge).sort(pathwayCompare).map((r) => r.statuses.join("+"));
      if (ranked.join(" | ") !== "Off track | Behind | On track+Not preferred | On track | Complete")
        return "ranked: " + ranked.join(" | ");

      // A line with no "after" follows the one above; "after nothing" starts afresh.
      const chain = parsePathways("MATH 162M\nMATH 163\nCHEM 121 after nothing\nCHEM 122").pathways[0];
      const afters = chain.steps.map((st) => st.after.map((a) => a.step).join("+")).join("|");
      if (afters !== "|0||2") return "afters: " + afters;
      // The first version kept every pathway in one text, under "pathway" lines.
      const old = loadPathwayEntries("pathway One\nMATH 211\n\npathway Two\ngrade B\nPHYS 261");
      if (JSON.stringify(old) !== JSON.stringify([{ name: "One", text: "MATH 211", on: true },
          { name: "Two", text: "grade B\nPHYS 261", on: true }])) return "old text: " + JSON.stringify(old);
      // Named in the list, so a "pathway" line in the text is a mistake.
      if (!/named in the list/.test(JSON.stringify(parsePathways("pathway X\nMATH 211", "Y").errors)))
        return "a pathway line inside a named pathway passed";

      const bad = parsePathways("grade Q\nMATH 211\nPHYS 261 after MATH 999\nhello there");
      const lines = bad.errors.map((e) => e.line).join();
      if (lines !== "1,3,4") return "errors on lines " + lines + ": " + JSON.stringify(bad.errors);
      return true;
    """),

    ("a pathway can be limited to majors, and an any-time course is never late", r"""
      const pw = parsePathways([
        "major Physics | Astrophysics",
        "MATH 211",
        "PHYS 261 after MATH 211 (same term)",
        "PHYS 262",
        "CHEM 121N (any time)",
        "CS 151 | CS 153 (any time)",
        "PHYS 323 (fall)"].join("\n")).pathways[0];
      if (pw.majors.join() !== "Physics,Astrophysics") return "majors: " + JSON.stringify(pw.majors);
      // Any-time lines follow nothing, and are not the line above for 323.
      const afters = pw.steps.map((st) => st.after.map((a) => a.step).join("+")).join("|");
      if (afters !== "|0|1|||2") return "afters: " + afters;
      if (!pw.steps[3].anytime || pw.steps[2].anytime) return "anytime: " + JSON.stringify(pw.steps);
      const both = parsePathways("CHEM 121N (fall, any time)").pathways[0].steps[0];
      if (!both.anytime || both.offered.join() !== "fall") return "(fall, any time): " + JSON.stringify(both);
      if (!/is not a term/.test(JSON.stringify(parsePathways("CHEM 121N (sometime)").errors)))
        return "(sometime) was taken for a term";

      const row = (t, course, final) => ({ termCode: t, course, final: final || "", status: "" });
      const cases = [
        ["in Physics I, not in chemistry it could take",
         [row("202610", "MATH 211", "B"), row("202620", "PHYS 261")], "On track", null],
        ["Physics II done in the fall, judged in the spring",
         [row("202610", "PHYS 262", "B")], "Waiting", /PHYS 323 next offered in Fall/],
        // The ladder is done; what is left can be taken any time.
        ["nothing left but any-time courses, and in none of them",
         [row("202610", "PHYS 323", "A")], "On track", /^still to take CHEM 121N, CS 151 \/ CS 153$/],
        ["everything passed",
         [row("202610", "PHYS 323", "A"), row("202510", "CHEM 121N", "B"), row("202510", "CS 153", "A")],
         "Complete", null],
        ["failed chemistry and not back in it",
         [row("202610", "MATH 211", "B"), row("202610", "CHEM 121N", "D"), row("202620", "PHYS 261")],
         "On track,Must retake", /retake CHEM 121N/],
        ["only chemistry on record, and nothing this term",
         [row("202610", "CHEM 121N", "B")], "Off track", null]];
      for (const [what, h, want, note] of cases) {
        const r = pathwayStatus(pw, h, "202620");
        if (r.statuses.join() !== want) return what + ": " + r.statuses.join() + " · " + r.notes.join("; ");
        if (note && !note.test(r.notes.join("; "))) return what + ": notes say " + r.notes.join("; ");
      }
      // Chemistry at the bottom of the list is not progress along the ladder.
      const r = pathwayStatus(pw, [row("202610", "MATH 211", "A"), row("202610", "CHEM 121N", "A"),
                                   row("202620", "PHYS 261")], "202620");
      if (r.reachedName !== "PHYS 261") return "reached " + r.reachedName;
      if (/nothing on the pathway/.test(pathwayStatus(pw, [row("202610", "CHEM 121N", "B")], "202620").notes.join()))
        return "a student with chemistry passed has nothing on the pathway";

      const who = (majors) => ({ majors });
      const applies = [
        [["Physics"], true], [["Chemistry", "Astrophysics"], true], [["physics "], true],
        [["Chemistry"], false], [["—"], true], [[], true]];
      for (const [m, want] of applies)
        if (pathwayApplies(pw, who(m)) !== want) return "applies to " + JSON.stringify(m) + ": " + !want;
      // "*" is any run of characters; the rest is literal and matched whole.
      const wild = parsePathways("major *phys* | Physics (BS)\nMATH 211").pathways[0];
      const wilds = [
        [["Astrophysics"], true], [["Physics Education"], true], [["PHYSICS"], true],
        [["Chemistry"], false], [["Physics (BS)"], true], [["Biophysicist"], true]];
      for (const [m, want] of wilds)
        if (pathwayApplies(wild, who(m)) !== want) return "*phys* applies to " + JSON.stringify(m) + ": " + !want;
      if (pathwayApplies(parsePathways("major Phys\nMATH 211").pathways[0], who(["Physics"])))
        return "a major without * matched part of a name";
      if (pathwayApplies(parsePathways("major Physics (BS)\nMATH 211").pathways[0], who(["Physics BS"])))
        return "brackets in a major were read as a pattern";
      if (!pathwayApplies(parsePathways("MATH 211").pathways[0], who(["Chemistry"])))
        return "a pathway with no major line left out a chemist";

      // The report leaves other majors out, and says how many.
      const made = (name, majors, history) => ({ name, uin: "", majors, key: name, history });
      const html = pathwayReportDoc([
        made("Ann Physicist", ["Physics"], [row("202610", "PHYS 323", "A")]),
        made("Bo Chemist", ["Chemistry"], [row("202610", "MATH 211", "B")])],
        [pw], "202620", "Spring 2027", "Invented");
      if (!/Ann Physicist/.test(html) || /Bo Chemist/.test(html)) return "report lists the wrong people";
      if (!/Physics or Astrophysics majors; 1 in other majors left out/.test(html))
        return "report does not say who was left out";
      return true;
    """),

    ("a pathway from Settings is a table column and a filter", r"""
      await booted();
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      if (!/Pathways/.test(text(drawer())) || !/None yet/.test(text(drawer())))
        return "drawer: " + text(drawer()).slice(0, 300);
      click(byText("button", "Edit pathways…", drawer()));
      const area = await waitFor("the editor", () => document.querySelector("#bc-app textarea"));
      const card = area.closest("[data-bc-modal]").firstChild;
      const nameIn = card.querySelector('input[placeholder="Pathway name"]');
      nameIn.value = "Test ladder"; nameIn.dispatchEvent(new Event("input"));
      const typed = (v) => { area.value = v; area.dispatchEvent(new Event("input")); };
      // PHYS 232 has no "after": it follows the line above, PHYS 101.
      typed("MATH 211\nPHYS 101 | PHYS 226?  after MATH 211 (same term)\n" +
            "PHYS 232 after MATH 211\nPHYS 420 after PHYS 232, PHYS 999");
      await waitFor("the error", () => /Line 4: "PHYS 999" is not on an earlier line/.test(text(card)));
      typed(area.value.replace(", PHYS 999", ""));
      await waitFor("a clean read", () => /4 steps, passing at C/.test(text(card)) &&
        !/Line/.test(text(card)));
      click(byText("button", "Save pathways", card));
      await waitFor("the editor closed", () => !document.querySelector("#bc-app textarea"));

      await openFall101();
      if (!main().querySelector('button[aria-label="Pathway report"]')) return "no Pathway report button";
      click(byText("button", "Table", main()));
      const cell = (who) => {
        const tr = $$("tr", main()).filter((r) => who.test(text(r)))[0];
        return tr && text(tr.children[tr.children.length - 2]);
      };
      // The table fetches the registrations the column needs by itself.
      await waitFor("the column filled", () => /Behind/.test(cell(/Jane A Doe/) || ""), 9000);
      if (!byText("th", "Test ladder", main()) && !containing("th", "Test ladder", main()).length)
        return "no Test ladder column";
      // Red for behind, yellow for a course that counts but isn't preferred.
      const want = {
        "Jane": [/Jane A Doe/, /^Behind not in PHYS 420$/, "bad"],
        "John": [/John Smith/, /^On track, Not preferred in PHYS 226 rather than PHYS 101$/, "warn"],
        "Mary-Jo": [/Mary-Jo/, /^Behind not in PHYS 232$/, "bad"]};
      const tone = (who) => {
        const tr = $$("tr", main()).filter((r) => who.test(text(r)))[0];
        return tr.children[tr.children.length - 2].getAttribute("data-bc-tone");
      };
      for (const k in want) {
        if (!want[k][1].test(cell(want[k][0]))) return k + ": " + cell(want[k][0]);
        if (tone(want[k][0]) !== want[k][2]) return k + " is coloured " + tone(want[k][0]);
      }

      // Sorted worst first, then furthest along; a second click reverses it.
      const order = () => $$("tr", main()).slice(1).map((r) => text(r.children[2].querySelector("b")));
      click(containing("th", "Test ladder", main())[0]);
      if (order().join("|") !== "Jane A Doe|Mary-Jo O'Brien|John Smith") return "sorted: " + order().join("|");
      click(containing("th", "Test ladder", main())[0]);
      if (order().join("|") !== "John Smith|Mary-Jo O'Brien|Jane A Doe") return "reversed: " + order().join("|");

      click(byText("button", "Filter", main()));
      const chip = await waitFor("the pathway chip", () => containing("button", "Test ladder", main())[0]);
      click(chip);
      const menuRows = () => $$("label", main()).filter((l) => l.querySelector('input[type="checkbox"]'));
      await waitFor("the status menu", () => menuRows().length === 3);
      const opts = menuRows().map(text).join(" | ");
      if (opts !== "Behind2 | Not preferred1 | On track1") return "statuses: " + opts;
      click(menuRows()[0].querySelector("input"));
      await waitFor("two behind", () => $$("tr", main()).length === 3);
      if (/John Smith/.test(text(main().querySelector("table")))) return "John is not behind";

      // Limited to Physics, the column says nothing about John, an
      // astrophysics major, and a misspelt major is pointed out.
      click(byText("button", "Clear filters", main()));
      await waitFor("all three", () => $$("tr", main()).length === 4);
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      click(byText("button", "Edit pathways…", drawer()));
      const area2 = await waitFor("the editor", () => document.querySelector("#bc-app textarea"));
      const card2 = area2.closest("[data-bc-modal]").firstChild;
      const retype = (v) => { area2.value = v; area2.dispatchEvent(new Event("input")); };
      const ladder = area2.value;
      retype("major Phyiscs\n" + ladder);
      await waitFor("the spelling hint", () => /No student shown has the major “Phyiscs”/.test(text(card2)));
      // A wildcard that matches someone shown is no spelling mistake.
      retype("major *phys*\n" + ladder);
      await waitFor("a clean wildcard read", () => /for \*phys\* majors/.test(text(card2)) &&
        !/No student shown/.test(text(card2)));
      retype("major *chem*\n" + ladder);
      await waitFor("the wildcard hint", () => /No student shown has the major “\*chem\*”/.test(text(card2)));
      retype("major Physics\n" + ladder);
      await waitFor("a clean read", () => /for Physics majors/.test(text(card2)) &&
        !/No student shown/.test(text(card2)));
      click(byText("button", "Save pathways", card2));
      await waitFor("the editor closed", () => !document.querySelector("#bc-app textarea"));
      await waitFor("John's cell empty", () => cell(/John Smith/) === "" && /Behind/.test(cell(/Jane A Doe/) || ""));
      if (!/Behind/.test(cell(/Mary-Jo/))) return "Mary-Jo: " + cell(/Mary-Jo/);
      return true;
    """),

    ("filter by what a student is registered for this term", r"""
      await openFall101();
      const chip = () => containing("button", "Registered in Fall 2026", main())[0];
      const menuRows = () => $$("label", main()).filter((l) => l.querySelector('input[type="checkbox"]'));
      click(byText("button", "Filter", main()));
      await waitFor("the filter bar", () => chip());
      click(chip());
      // The histories load on asking, not with the roster.
      await waitFor("the course menu", () => menuRows().length === 5, 9000);
      const opts = menuRows().map(text).join(" | ");
      if (opts !== "CHEM 1211 | MATH 2121 | PHYS 1012 | PHYS 2261 | PHYS 4201")
        return "courses: " + opts;
      // A tick keeps the menu as it was: the same node, scrolled where it was.
      // Squeezed, so five rows are enough to scroll.
      const list = menuRows()[0].parentNode, menu = list.parentNode;
      list.style.maxHeight = "60px";
      list.scrollTop = 40;
      const was = list.scrollTop;
      if (!was) return "the squeezed list does not scroll";
      const lastBox = menuRows()[menuRows().length - 1].querySelector("input");
      click(lastBox);
      await waitFor("the tick to apply", () => $$("img", main()).length === 1);
      if (menuRows()[0].parentNode.parentNode !== menu) return "the menu was drawn again";
      if (list.scrollTop !== was) return "the list scrolled from " + was + " to " + list.scrollTop;
      click(menuRows()[menuRows().length - 1].querySelector("input"));
      await waitFor("all three again", () => $$("img", main()).length === 3);
      list.style.maxHeight = "";

      // A W and a WF are still registrations: Mary-Jo withdrew from both.
      for (const course of ["MATH 212", "CHEM 121"]) {
        const row = menuRows().filter((l) => text(l).indexOf(course) === 0)[0];
        click(row.querySelector("input"));
        await waitFor("Mary-Jo alone", () => $$("img", main()).length === 1 &&
          /Mary-Jo O'Brien/.test(text(main())));
        click(menuRows().filter((l) => text(l).indexOf(course) === 0)[0].querySelector("input"));
        await waitFor("all three again", () => $$("img", main()).length === 3);
      }

      // Searchable: the box has the keyboard, spaces do not matter, and a
      // search offers to tick everything it found.
      const box = $$('input[type="search"]', main())[0];
      if (!box) return "the course menu has no search box";
      await waitFor("the search box focused", () => document.activeElement === box);
      const type = (v) => { const b = $$('input[type="search"]', main())[0];
        b.value = v; b.dispatchEvent(new Event("input", { bubbles: true })); };
      type("phys2");
      await waitFor("PHYS 226 alone", () => menuRows().length === 1 &&
        /PHYS 226/.test(text(menuRows()[0])));
      type("PHY");
      await waitFor("all three", () => menuRows().length === 3);
      click(await waitFor("tick all", () => byText("button", "Tick all 3", main())));
      await waitFor("three ticked", () =>
        menuRows().filter((l) => l.querySelector("input").checked).length === 3);
      // The search survives the redraw a tick causes.
      if ($$('input[type="search"]', main())[0].value !== "PHY") return "the search was lost";
      click(byText("button", "Untick all 3", main()));
      await waitFor("none ticked", () =>
        !menuRows().some((l) => l.querySelector("input").checked));
      type("");
      click(menuRows().filter((l) => /PHYS 420/.test(text(l)))[0].querySelector("input"));
      await waitFor("John alone", () => $$("img", main()).length === 1);
      if (!/John Smith/.test(text(main()))) return "the wrong student is left";
      if (!/Registered in Fall 2026: PHYS 420/.test(text(chip()))) return "chip: " + text(chip());
      // A filtered view is a group waiting to be made.
      const btn = containing("button", "New group", side())[0];
      if (text(btn) !== "+ New group from these 1") return "group button: " + text(btn);
      return true;
    """),

    ("filter by courses a student has never registered for", r"""
      await openFall101();
      const chip = () => containing("button", "Never registered for", main())[0];
      const menuRows = () => $$("label", main()).filter((l) => l.querySelector('input[type="checkbox"]'));
      const toggle = (course) => click(menuRows()
        .filter((l) => text(l).indexOf(course) === 0)[0].querySelector("input"));
      const shown = () => $$("img", main()).map((i) => text(i.parentNode.children[1])).sort().join(", ");
      click(byText("button", "Filter", main()));
      await waitFor("the filter bar", () => chip());
      click(chip());
      // Every course on anyone's record, in any term.
      await waitFor("the course menu", () => menuRows().length === 7, 9000);
      if (!/none of the ticked courses/.test(text(chip().parentNode)))
        return "the menu does not say it excludes";
      // Jane and John took PHYS 232 last spring; Mary-Jo never has.
      toggle("PHYS 232");
      await waitFor("Mary-Jo alone", () => shown() === "Mary-Jo O'Brien");
      toggle("PHYS 232");
      await waitFor("all three", () => $$("img", main()).length === 3);
      // A W counts as registered: Mary-Jo withdrew from MATH 212.
      toggle("MATH 212");
      await waitFor("Jane and John", () => shown() === "Jane A Doe, John Smith");
      // More than one ticked keeps those with none of them: only John has neither.
      toggle("PHYS 101");
      await waitFor("John alone", () => shown() === "John Smith");
      return true;
    """),

    ("shift-click selects a run of students, in the grid and the table", r"""
      await openFall101();
      const cards = () => $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      const nSel = () => (/(\d+) selected/.exec(text(main())) || [0, "0"])[1];

      // Tick the first, shift-click the last: all three, and nobody opened.
      click(tickOf(cards()[0]));
      await waitFor("one selected", () => nSel() === "1");
      shiftClick(cards()[2]);
      await waitFor("three selected", () => nSel() === "3");
      if (/Transcript|Loading record/.test(text(rightPane())))
        return "the shift-click opened the student";
      // Shift-clicking a selected one clears the run back to the anchor.
      shiftClick(cards()[1]);
      await waitFor("the run cleared", () => nSel() === "1");
      click(byText("button", "Clear", main()));

      // The table runs in its own sort, from a student opened by a plain click.
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      click(byText("th", "Name ▲", main()) || $$("th", main())[2]);
      await waitFor("descending", () => /John Smith/.test(text($$("tr", main())[1])));
      const rows = () => $$("tr", main()).slice(1);
      click(rows()[0]);                                   // John, opened
      await waitFor("John in the pane", () => text(rightPane()).indexOf("John Smith") === 0, 9000);
      shiftClick(rows()[1]);                              // through Mary-Jo
      await waitFor("two selected", () => nSel() === "2");
      const ticked = rows().map((r) => r.querySelector('input[type="checkbox"]').checked);
      if (ticked.join() !== "true,true,false") return "ticked rows: " + ticked.join();
      // The pane still shows the student opened before.
      if (text(rightPane()).indexOf("John Smith") !== 0) return "the shift-click changed the pane";
      // And from a ticked box, shift-ticking another box.
      shiftClick(rows()[2].querySelector('input[type="checkbox"]'));
      await waitFor("three selected", () => nSel() === "3");
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("charts: enrolment and grades by course and semester, for the students shown", r"""
      await openFall101();
      click(byText("button", "Charts", main()));
      await waitFor("the charts", () => main().querySelector('[data-bc-chart="grades"]'), 15000);
      const grid = (kind) => main().querySelector('[data-bc-chart="' + kind + '"]');
      const cell = (kind, course, sem) =>
        grid(kind).querySelector('tr[data-course="' + course + '"] td[data-sem="' + sem + '"]');
      const n = (kind, course, sem) => { const c = cell(kind, course, sem); return c ? +c.getAttribute("data-n") : null; };
      const bar = (course, sem, g) =>
        +cell("grades", course, sem).querySelector('[data-grade="' + g + '"]').getAttribute("data-n");

      // Oldest semester first, and only the ones somebody registered in.
      for (const kind of ["enrolment", "grades"]) {
        const heads = $$("th", grid(kind).rows[0]).map(text).filter(Boolean).join("|");
        if (heads !== "Summer 2025|Spring 2026|Fall 2026|All semesters") return kind + " headings: " + heads;
      }
      // The six most taken, in course order. Seven are on record; PHYS 420,
      // with one student, is the one left out.
      const rows = Array.from(grid("grades").rows).slice(1).map((r) => r.getAttribute("data-course")).join("|");
      if (rows !== "CHEM 121|MATH 211|MATH 212|PHYS 101|PHYS 226|PHYS 232") return "courses: " + rows;
      if (!containing("button", "Courses: the 6 most taken", main()).length) return "the Courses button: " + text(main()).slice(0, 200);

      // Retention counts the falls and springs after this class, and this
      // class is this term's, so there are none yet: the card says so.
      if (main().querySelector('[data-bc-chart="retention"]')) return "a retention chart before any semester after the class";
      const retCard = containing("div", "Retention after PHYS 101", main()).pop();
      if (!retCard || !/No fall or spring has begun since Fall 2026 yet/.test(text(retCard.parentNode)))
        return "the retention card: " + (retCard ? text(retCard.parentNode).slice(0, 300) : "missing");
      // GPA: Jane's and John's after their first semester, Spring 2026. Jane's
      // summer B+ before it counts; Mary-Jo has no grade yet, and Fall 2026 has none.
      const gpa = main().querySelector('[data-bc-chart="gpa"]');
      if (!gpa) return "no GPA chart";
      const gsteps = $$("[data-step]", gpa).map((c) => c.getAttribute("data-step") + ":" + c.getAttribute("data-n") +
        "@" + c.getAttribute("data-median")).join(" ");
      if (gsteps !== "1:2@3.30") return "GPA steps: " + gsteps;
      const dots = $$("[data-gpa]", gpa).map((d) => d.getAttribute("data-gpa")).join(",");
      if (dots !== "3.00,3.60") return "GPA dots: " + dots;
      // A dot is a student: a click selects just them.
      click(gpa.querySelector('[data-gpa="3.60"]'));
      await waitFor("Jane selected", () => /Selected 1 student: Jane A Doe, Semester 1$/.test(status()));

      // Majors over time: Jane was in Biology in Summer 2025, which shows in
      // the fall after it, and in Physics since; John and Mary-Jo haven't changed.
      const flow = await waitFor("the majors chart", () => main().querySelector('[data-bc-chart="majors"]'), 9000);
      const cols = $$("[data-col-head]", flow.parentNode).map(text).join("|");
      if (cols !== "Fall 2025|Spring 2026|Fall 2026") return "majors' columns: " + cols;
      const bands = $$("path", flow).map((p) => p.getAttribute("data-col") + ":" + p.getAttribute("data-from") + ">" +
        p.getAttribute("data-to") + ":" + p.getAttribute("data-n")).sort().join("|");
      if (bands !== "Fall 2025:Biology>Physics:1|Spring 2026:Astrophysics>Astrophysics:1|Spring 2026:Physics>Physics:1")
        return "majors: " + bands;
      // The change is drawn stronger than a stay.
      const op = (from) => +flow.querySelector('path[data-from="' + from + '"]').getAttribute("fill-opacity");
      if (!(op("Biology") > op("Astrophysics"))) return "a change is not drawn stronger than a stay";
      if (!/Physics 2/.test(flow.textContent)) return "Physics this fall should count 2: " + flow.textContent;
      // A block is a column's students in a major: a click selects them.
      click(flow.querySelector('rect[data-col="Fall 2026"][data-major="Physics"]'));
      await waitFor("the two physics majors selected", () => /Selected 2 students: Physics, Fall 2026$/.test(status()));


      // Enrolment counts these three students, withdrawals included.
      if (n("enrolment", "PHYS 232", "Spring 2026") !== 2) return "PHYS 232 in Spring 2026: " + n("enrolment", "PHYS 232", "Spring 2026");
      if (n("enrolment", "PHYS 101", "Fall 2026") !== 2) return "PHYS 101 in Fall 2026: " + n("enrolment", "PHYS 101", "Fall 2026");
      if (n("enrolment", "MATH 212", "Fall 2026") !== 1) return "a withdrawal is not counted as enrolled";
      if (n("enrolment", "PHYS 232", "Fall 2026") !== null) return "a semester nobody took PHYS 232 in has a bar";
      if (n("enrolment", "PHYS 232", "All semesters") !== 2) return "PHYS 232 in all: " + n("enrolment", "PHYS 232", "All semesters");

      // Grades: an A and a B; B+ folds into B; W and WF are both withdrawals.
      if (bar("PHYS 232", "Spring 2026", "A") !== 1 || bar("PHYS 232", "Spring 2026", "B") !== 1 ||
          bar("PHYS 232", "Spring 2026", "C") !== 0) return "PHYS 232's grades are wrong";
      if (bar("MATH 211", "Summer 2025", "B") !== 1) return "B+ is not counted under B";
      if (bar("MATH 212", "Fall 2026", "W") !== 1) return "a W is not under W";
      if (bar("CHEM 121", "Fall 2026", "W") !== 1) return "a WF is not under W";
      // Each grade has its colour, and a withdrawal is grey.
      const fill = (course, sem, g) => getComputedStyle(cell("grades", course, sem)
        .querySelector('[data-grade="' + g + '"]').firstChild).backgroundColor;
      if (fill("PHYS 232", "Spring 2026", "A") !== "rgb(15, 74, 150)" ||
          fill("PHYS 232", "Spring 2026", "B") !== "rgb(79, 151, 234)" ||
          fill("MATH 212", "Fall 2026", "W") !== "rgb(125, 135, 148)")
        return "grade colours: A " + fill("PHYS 232", "Spring 2026", "A") + ", B " +
          fill("PHYS 232", "Spring 2026", "B") + ", W " + fill("MATH 212", "Fall 2026", "W");
      // Enrolment shows the withdrawals in grey on top of its bar.
      const withdrawn = (course, sem) => cell("enrolment", course, sem).querySelector("[data-withdrawn]");
      if (!withdrawn("MATH 212", "Fall 2026") || withdrawn("MATH 212", "Fall 2026").getAttribute("data-withdrawn") !== "1")
        return "MATH 212's withdrawal is not shown on its enrolment bar";
      if (withdrawn("PHYS 232", "Spring 2026")) return "PHYS 232 shows a withdrawal nobody made";
      // A term under way has students and no grades, and says so.
      if (!/n = 2/.test(text(cell("grades", "PHYS 101", "Fall 2026"))) ||
          !/no grades yet/.test(text(cell("grades", "PHYS 101", "Fall 2026"))))
        return "PHYS 101 this term: " + text(cell("grades", "PHYS 101", "Fall 2026"));
      // The row's scale is given once, at its left.
      const axis = text(grid("grades").querySelector('tr[data-course="PHYS 232"] th'));
      if (!/Modern Physics/.test(axis) || !/10$/.test(axis)) return "PHYS 232's label and scale: " + axis;

      // A filter narrows what is counted, like everything else in the pane.
      click(byText("button", "Filter", main()));
      click(await waitFor("the major filter", () => containing("button", "Major", main())[0]));
      const astro = await waitFor("Astrophysics", () =>
        $$("label", main()).filter((l) => text(l).indexOf("Astrophysics") === 0)[0]);
      click(astro.querySelector("input"));
      await waitFor("John alone", () => /1 of 3 students/.test(text(main())));
      if (n("enrolment", "PHYS 232", "Spring 2026") !== 1) return "the filter did not narrow the chart";
      if (cell("enrolment", "PHYS 101", "Fall 2026")) return "a course the filtered student never took is still a row";

      // Charts is not the view the console opens on next time.
      if (localStorage.getItem("banner_console_view") === "charts") return "Charts was remembered as the view";
      click(byText("button", "Photos", main()));
      await waitFor("the photo grid", () => $$("img", main()).length === 1);
      return true;
    """),

    ("the charts count the students shown by their year here, or by semester", r"""
      await openFall101();
      await fetch("/slow-history?uin=01234567");
      click(byText("button", "Charts", main()));
      const here = () => main().querySelector('[data-bc-chart="here"]');
      await waitFor("the time-here chart", here);
      // It reads the admit term, so it is there while the registrations load.
      if (!/Loading registrations/.test(text(main())) || main().querySelector('[data-bc-chart="grades"]'))
        return "the time-here chart waited for the registrations";
      const bars = () => $$("[data-here]", here())
        .map((b) => b.getAttribute("data-here") + ":" + b.getAttribute("data-n")).join("|");
      // Fall 2026: Mary-Jo is in her 2nd year here, Jane and John in their 3rd.
      if (bars() !== "2:1|3:2") return "by year: " + bars();
      if (!/23year here$/.test(text(here()))) return "the year axis: " + text(here());
      // Each year its own shade, darker the longer they've been here.
      const shade = (v) => getComputedStyle(here().querySelector('[data-here="' + v + '"]').lastChild).backgroundColor;
      if (shade(2) !== "rgb(81, 156, 237)" || shade(3) !== "rgb(35, 112, 205)")
        return "year colours: " + shade(2) + ", " + shade(3);

      // By semester, padded out to whole years and bracketed three at a time.
      click(main().querySelector('[data-bc-hereunit="Semesters"]'));
      await waitFor("by semester", () => /semesters here$/.test(text(here())));
      if (bars() !== "3:0|4:0|5:1|6:1|7:1|8:0") return "by semester: " + bars();
      if (!/Year 2Year 3semesters here$/.test(text(here()))) return "the year brackets: " + text(here());

      // Pointing at a bar names who is in it, beside it and not over its axis.
      const six = here().querySelector('[data-here="6"]');
      six.dispatchEvent(new MouseEvent("mouseenter"));
      const tip = await waitFor("the tooltip", () => document.querySelector("[data-bc-charttip]"));
      if (!/6 semesters here1 studentJane A Doe/.test(text(tip))) return "tooltip: " + text(tip);
      if (tip.getBoundingClientRect().left < six.getBoundingClientRect().right)
        return "the tooltip is over the bar's column";
      six.dispatchEvent(new MouseEvent("mouseleave"));
      // An empty bar is no target.
      if (here().querySelector('[data-here="4"]').tabIndex === 0) return "an empty bar can be focused";

      // A click selects them, as on the other charts.
      click(main().querySelector('[data-bc-hereunit="Years"]'));
      await waitFor("by year again", () => /year here$/.test(text(here())) && bars() === "2:1|3:2");
      click(here().querySelector('[data-here="3"]'));
      await waitFor("two selected", () => /2 selected/.test(text(main())));
      if (!/Selected 2 students: Year 3$/.test(status())) return "status: " + status();

      // It follows the filters, and the rest of the charts arrive under it.
      await waitFor("the grades", () => main().querySelector('[data-bc-chart="grades"]'), 15000);
      click(byText("button", "Filter", main()));
      click(await waitFor("the Year here filter", () => containing("button", "Year here", main())[0]));
      const second = await waitFor("Year 2", () =>
        $$("label", main()).filter((l) => text(l).indexOf("Year 2") === 0)[0]);
      click(second.querySelector("input"));
      await waitFor("Mary-Jo alone", () => /1 of 3 students/.test(text(main())));
      if (bars() !== "2:1") return "filtered: " + bars();
      return true;
    """),

    ("a chart names the students behind a bar, and a click selects them", r"""
      await openFall101();
      click(byText("button", "Charts", main()));
      await waitFor("the charts", () => main().querySelector('[data-bc-chart="grades"]'), 15000);
      const cell = (kind, course, sem) => main().querySelector(
        '[data-bc-chart="' + kind + '"] tr[data-course="' + course + '"] td[data-sem="' + sem + '"]');
      const tip = () => document.querySelector("[data-bc-charttip]");
      const hover = (n, on) => n.dispatchEvent(new MouseEvent(on ? "mouseenter" : "mouseleave"));

      // Pointing at a cell spells it out: the table behind the picture.
      const c = cell("grades", "PHYS 232", "Spring 2026");
      hover(c, true);
      await waitFor("the tooltip", tip);
      const said = text(tip());
      if (!/PHYS 232 · Spring 2026/.test(said)) return "tooltip title: " + said;
      if (!/2 students registered · mean grade 3\.50/.test(said)) return "tooltip summary: " + said;
      if (!/A1Jane A Doe/.test(said) || !/B1John Smith/.test(said)) return "tooltip names: " + said;
      // The same from the keyboard, and for a screen reader without either.
      if (c.tabIndex !== 0) return "a cell cannot be reached by Tab";
      if (!/PHYS 232, Spring 2026: 2 students\. A 1, B 1/.test(c.getAttribute("aria-label")))
        return "label: " + c.getAttribute("aria-label");
      hover(c, false);
      if (tip()) return "the tooltip stayed after the pointer left";

      // A plus or minus is shown beside the name, since the bar folded it away.
      const m = cell("grades", "MATH 211", "Summer 2025");
      hover(m, true);
      if (!/Jane A Doe \(B\+\)/.test(text(tip()))) return "the exact grade is not shown: " + text(tip());
      hover(m, false);

      // A click on a bar selects who is in it.
      click(c.querySelector('[data-grade="B"]'));
      await waitFor("one selected", () => /1 selected/.test(text(main())));
      if (!/Selected 1 student: PHYS 232, Spring 2026, B/.test(status())) return "status: " + status();
      // On the cell, everyone in it; with shift, added to what is selected.
      click(cell("enrolment", "PHYS 232", "Spring 2026"));
      await waitFor("two selected", () => /2 selected/.test(text(main())));
      shiftClick(cell("grades", "MATH 212", "Fall 2026"));
      await waitFor("three selected", () => /3 selected/.test(text(main())));
      click(c.querySelector('[data-grade="A"]'));
      await waitFor("one again", () => /1 selected/.test(text(main())));

      // The selection is the roster's: the table shows her ticked.
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const ticked = $$("tr", main()).filter((r) => r.querySelector('input[type="checkbox"]') &&
        r.querySelector('input[type="checkbox"]').checked).map((r) => text(r.children[2].querySelector("b"))).join("|");
      if (ticked !== "Jane A Doe") return "ticked in the table: " + ticked;
      return true;
    """),

    ("the courses charted are picked from a list, and remembered", r"""
      await openFall101();
      click(byText("button", "Charts", main()));
      await waitFor("the charts", () => main().querySelector('[data-bc-chart="grades"]'), 15000);
      const rows = () => Array.from(main().querySelector('[data-bc-chart="grades"]').rows).slice(1)
        .map((r) => r.getAttribute("data-course")).join("|");
      const item = (code) => $$("label", main()).filter((l) => text(l).indexOf(code) === 0)[0];
      click(containing("button", "Courses:", main())[0]);
      await waitFor("the list", () => item("PHYS 420"));
      // Each course with how many of the students shown have taken it.
      if (text(item("PHYS 232")) !== "PHYS 2322") return "PHYS 232 in the list: " + text(item("PHYS 232"));
      // Most taken first to begin with, ties by code; or by code alone, and kept.
      const order = () => $$("label", main()).filter((l) => /^[A-Z]{3,4} \d/.test(text(l)))
        .map((l) => text(l).replace(/^([A-Z]{3,4} \d+\S*?)(\d+)$/, "$1:$2"));
      const counts = order().map((o) => +o.split(":")[1]);
      if (counts.some((n, i) => i && n > counts[i - 1])) return "not most taken first: " + order().join(" ");
      const sortBtn = (k) => main().querySelector('[data-bc-sort="' + k + '"]');
      if (sortBtn("n").getAttribute("aria-pressed") !== "true") return "Most students is not the sort shown";
      click(sortBtn("code"));
      await waitFor("A to Z", () => sortBtn("code").getAttribute("aria-pressed") === "true");
      const codes = order().map((o) => o.split(":")[0]);
      if (codes.join() !== codes.slice().sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).join())
        return "not by code: " + codes.join(" ");
      if (localStorage.getItem("banner_console_chartsort") !== "code") return "the sort was not kept";
      click(sortBtn("n"));
      await waitFor("most students again", () => sortBtn("n").getAttribute("aria-pressed") === "true");
      if (!item("PHYS 232").querySelector("input").checked || item("PHYS 420").querySelector("input").checked)
        return "the list does not show what is charted";

      // The first change starts from what is on screen.
      click(item("PHYS 420").querySelector("input"));
      await waitFor("PHYS 420 charted", () => /PHYS 420/.test(rows()));
      click(item("CHEM 121").querySelector("input"));
      await waitFor("CHEM 121 gone", () => !/CHEM 121/.test(rows()));
      if (rows() !== "MATH 211|MATH 212|PHYS 101|PHYS 226|PHYS 232|PHYS 420") return "after two ticks: " + rows();
      if (!item("PHYS 420")) return "the list closed on a tick";
      if (!containing("button", "Courses: 6 picked", main()).length) return "the button does not count the picks";
      // Codes only: nothing about a student is kept.
      const kept = JSON.parse(localStorage.getItem("banner_console_chartcourses"));
      if (kept.slice().sort().join("|") !== "MATH 211|MATH 212|PHYS 101|PHYS 226|PHYS 232|PHYS 420")
        return "kept: " + JSON.stringify(kept);

      // Typing narrows the list, and one click unticks everything it shows.
      const q = main().querySelector('input[type="search"]');
      q.value = "math";
      q.dispatchEvent(new Event("input"));
      const all = await waitFor("Untick all", () => byText("button", "Untick all 2", main()));
      click(all);
      await waitFor("the MATH rows gone", () => !/MATH/.test(rows()));

      // A click elsewhere closes it; the picks follow to another class.
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      await waitFor("the list closed", () => !main().querySelector('input[type="search"]'));
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("PHYS 226's charts", () => /PHYS 226-1/.test(text(main())) &&
        main().querySelector('[data-bc-chart="grades"]'), 15000);
      if (rows() !== "PHYS 226|PHYS 232|PHYS 420") return "the picks in another class: " + rows();

      // And one click goes back to the most taken.
      click(byText("button", "Back to the most taken", main()));
      await waitFor("the most taken", () => containing("button", "most taken", main()).length);
      if (localStorage.getItem("banner_console_chartcourses") !== null) return "the picks were not forgotten";
      if (!/PHYS 226\|PHYS 232\|PHYS 420/.test(rows())) return "PHYS 226's most taken: " + rows();
      return true;
    """),

    ("charts asked for while another class is still loading are drawn when it finishes", r"""
      await openFall101();
      await fetch("/slow-history?uin=01234567");
      click(byText("button", "Charts", main()));
      await waitFor("the wait for PHYS 101", () => /Loading registrations/.test(text(main())));
      // PHYS 226 is opened while Jane's record is still on its way.
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("PHYS 226's charts", () => /PHYS 226-1/.test(text(main())) &&
        main().querySelector('[data-bc-chart="grades"]'), 15000);
      const rows = Array.from(main().querySelector('[data-bc-chart="enrolment"]').rows).slice(1)
        .map((r) => r.getAttribute("data-course") + " " + r.lastChild.getAttribute("data-n")).join("|");
      if (rows !== "PHYS 226 2|PHYS 232 1|PHYS 420 2") return "PHYS 226's enrolment: " + rows;
      return true;
    """),

    ("a class's retention counts the falls and springs after it, to the term under way", r"""
      await booted();
      // Last spring's PHYS 232: Jane and John both came back this fall.
      const sel = app().querySelector("select");
      sel.value = "202520";
      sel.dispatchEvent(new Event("change"));
      click(await waitFor("PHYS 232", () => sectionRows().filter((r) => /PHYS 232/.test(text(r)))[0], 9000));
      await waitFor("its roster", () => $$("img", main()).length === 2, 9000);
      click(byText("button", "Charts", main()));
      const ret = await waitFor("the retention chart", () => main().querySelector('[data-bc-chart="retention"]'), 15000);
      const steps = $$("[data-step]", ret).map((c) => c.getAttribute("data-step") + ":" +
        c.getAttribute("data-enrolled") + "/" + c.getAttribute("data-start")).join(" ");
      if (steps !== "1:2/2") return "steps: " + steps;
      // The semester is named, since the whole class counts from one term.
      const one = ret.querySelector('[data-step="1"]');
      if (!/100%2 of 2/.test(text(one))) return "the label: " + text(one);
      if (!/^1Fall 2026/.test(text(ret.children[1]))) return "the axis: " + text(ret.children[1]);
      if (!/after PHYS 232/.test(text(ret))) return "the axis caption: " + text(ret);
      if (!containing("div", "Retention after PHYS 232", main()).length) return "the card's title";
      // Everyone registered, so a click selects them.
      click(one);
      await waitFor("both selected", () => /Selected 2 students: Semester 1 after PHYS 232.*, Fall 2026, registered$/.test(status()));
      return true;
    """),

    ("outcomes follow each entering class a year, two, four and six on", r"""
      await booted();
      const row = (termCode, course, final) => ({ termCode, course: course || "X " + termCode, final: final || "" });
      const terms = (...codes) => codes.map((c) => row(c));
      // A: Physics from Fall 2020, a degree in Spring 2024. B: Physics, then
      // Biology from Fall 2021, gone after Spring 2023. C: away a year, back
      // in Fall 2022. D: entered in Biology. E: entered Fall 2025. F: no record.
      const A = { key: "a", name: "A", uin: "91000001", majorAt: { "202010": "Physics" },
        history: terms("202010", "202020", "202110", "202120", "202210", "202220", "202310", "202320") };
      const B = { key: "b", name: "B", uin: "91000002", majorAt: { "202010": "Physics", "202110": "Biology" },
        history: terms("202010", "202020", "202110", "202120", "202210", "202220") };
      const C = { key: "c", name: "C", uin: "91000003", majorAt: { "202010": "Physics" },
        history: terms("202010", "202020", "202210") };
      const D = { key: "d", name: "D", uin: "91000004", majorAt: { "202010": "Biology" }, history: terms("202010") };
      const E = { key: "e", name: "E", uin: "91000005", majorAt: { "202510": "Astrophysics" },
        history: terms("202510", "202520", "202610") };
      const F = { key: "f", name: "F", uin: "91000006", history: null };
      degreesKnown["91000001"] = { found: true, applications: "",
        degrees: [{ degree: "Bachelor of Science", term: "Spring 2024", date: "05/15/2024" }] };
      const pats = majorPatterns("Physics | Astro*");
      const t = outcomeTally([A, B, C, D, E, F], "202610", pats, null, true);
      const say = (r) => r.label + " " + r.students.length + ": " + r.years.map((c) =>
        c.reached.length ? c.reached.map((s) => s.name + "=" + OUT_ORDER.filter((k) => (c.by[k] || []).indexOf(s) > -1)[0]).join(",") : "-").join(" | ");
      const got = t.rows.map(say).join(" ;; ");
      const want = "2020–21 3: A=In the major,B=In another major,C=Away, came back later | " +
        "A=In the major,B=In another major,C=In the major | A=Graduated in the major,B=Not enrolled,C=Not enrolled | " +
        "A=Graduated in the major,B=Not enrolled,C=Not enrolled ;; 2025–26 1: E=In the major | - | - | -";
      if (got !== want) return "rows: " + got;
      if (t.unknown.map((s) => s.name).join() !== "F") return "unknown: " + t.unknown.map((s) => s.name).join();
      if (t.all.students.length !== 4) return "all: " + t.all.students.length;
      // Everyone, D too, and D counts in another major from the start.
      const every = outcomeTally([A, B, C, D, E], "202610", pats, null, false);
      if (every.all.students.length !== 5) return "with D: " + every.all.students.length;
      if ((every.rows[0].years[0].by["Not enrolled"] || []).map((s) => s.name).join() !== "D") return "D's first year";
      // The export counts, and writes small groups as <10 with no share.
      every.major = "Physics | Astro*";
      const csv = summaryCSV({ outcomes: every });
      if (/\b[A-F]\b,/.test(csv.replace(/^.*\n/, "").replace(/Graduated|In |Not |Away/g, ""))) return "a name in the export";
      if (!/"?Outcomes \(Physics \| Astro\*\)"?,2020–21,After 1 yr: In the major,<10,<10,\r\n/.test(csv)) return "export: " + csv.split("\r\n").slice(0, 3).join(" / ");
      return true;
    """),

    ("a gateway course counts first attempts, repeats and what came after a DFW", r"""
      await booted();
      const row = (termCode, course, final) => ({ termCode, course: course || "X " + termCode, final: final || "" });
      const P = { key: "p", name: "P", history: [row("202010", "PHYS 231", "F"), row("202020", "PHYS 231", "B")] };
      const Q = { key: "q", name: "Q", history: [row("202010", "PHYS 231", "W")] };
      const R = { key: "r", name: "R", history: [row("202010", "PHYS 231", "A-"), row("202020", "PHYS 232", "C")] };
      const T = { key: "t", name: "T", history: [row("202610", "PHYS 231", "")] };
      const U = { key: "u", name: "U", history: [row("202010", "PHYS 231", "D"), row("202020")] };
      // Two sections in one semester are one attempt.
      const V = { key: "v", name: "V", history: [row("202010", "PHYS 231", "W"), row("202010", "PHYS 231", "B+")] };
      const g = gatewayTally([P, Q, R, T, U, V], "PHYS 231");
      const names = (l) => l.map((s) => s.name).join("");
      const got = [names(g.took), names(g.first.dfw), names(g.repeated), names(g.passed), names(g.afterDfw.retook),
        names(g.afterDfw.passedLater), names(g.afterDfw.stopped), names(g.afterDfw.left), names(g.now)].join(" ");
      if (got !== "PQRUV PQU P PRV P P QU Q T") return "tally: " + got;
      const p = pairTally([P, Q, R, T, U, V], "PHYS 231", "PHYS 232");
      const rows = p.rows.map((r) => r.grade + ":" + PAIR_COLS.map((c) => names(r[c]) || "-").join("/")).join(" ");
      if (rows !== "A:R/-/-/- B:-/-/-/PV D:-/-/-/U W:-/-/-/Q") return "pairs: " + rows;
      if (p.medianGap !== 1) return "gap: " + p.medianGap;
      return true;
    """),

    ("milestones count who passed each line of a pathway by the end of each year", r"""
      await booted();
      const row = (termCode, course, final) => ({ termCode, course: course || "X " + termCode, final: final || "" });
      const pw = parsePathways("grade C\nMATH 211\nPHYS 231 after MATH 211").pathways[0];
      // G: Calculus in the first fall, Physics I in the second. H: Calculus
      // in the summer after the first year, which is the second year's.
      // I: entered Fall 2025, a C- in Calculus, which is under the line.
      const G = { key: "g", name: "G", majors: [], history: [row("202010", "MATH 211", "B"), row("202020"), row("202110", "PHYS 231N", "A")] };
      const H = { key: "h", name: "H", majors: [], history: [row("202010"), row("202020"), row("202030", "MATH 211", "C")] };
      const I = { key: "i", name: "I", majors: [], history: [row("202510", "MATH 211", "C-"), row("202520")] };
      const m = milestoneTally([G, H, I], pw, "202610");
      const got = m.steps.map((st) => st.name + " " + st.years.map((c) => c.passed.length + "/" + c.eligible.length).join(" ")).join("; ");
      if (got !== "MATH 211 1/3 2/2 2/2 2/2; PHYS 231 0/3 1/2 1/2 1/2") return "milestones: " + got;
      return true;
    """),

    ("a dropped file's columns of categories become filters for the session", r"""
      await booted();
      let csv = "UIN,Name,Gender,Email,Major\n";
      for (let i = 0; i < 25; i++) csv += "0" + (1234500 + i) + ",\"Doe, J" + i + "\"," + (i % 2 ? "Female" : "Male") + ",j" + i + "@x.edu,Physics\n";
      const members = parseClassList(csv);
      if (!members[0].extra || members[0].extra.Gender !== "Male") return "parsed: " + JSON.stringify(members[0]);
      const kept = rememberExtras(members);
      if (kept.join() !== "Gender") return "kept: " + kept.join();
      const f = filterField("x:Gender");
      if (!f) return "no Gender filter";
      // Matched without the leading zero, as Excel leaves a UIN.
      if (f.values({ uin: "1234501" })[0] !== "Female") return "value: " + f.values({ uin: "1234501" });
      if (f.values({ uin: "999" })[0] !== "Unknown") return "nobody's value";
      if (JSON.stringify(localStorage).indexOf("Female") > -1) return "kept in localStorage";
      return true;
    """),

    ("Charts show outcomes, gateway courses and a summary to export", r"""
      await openFall101();
      click(byText("button", "Charts", main()));
      // Drawn once the majors term by term are in, which it waits for.
      await waitFor("the outcomes card", () => main().querySelector("[data-bc-outcomes] [data-bc-outmajor]"), 15000);
      const card = main().querySelector("[data-bc-outcomes]");
      const gate = await waitFor("the gateway card", () => main().querySelector("[data-bc-gateway]"), 9000);
      const rows = Array.from(gate.querySelectorAll("tr[data-course]")).map((r) => r.getAttribute("data-course")).join("|");
      if (!/PHYS 232/.test(rows)) return "gateway rows: " + rows;
      if (!main().querySelector("[data-bc-milestones]")) return "no milestones card";
      if (!main().querySelector("[data-bc-summary]")) return "no export button";
      // No student host connected: the card offers to connect one for degrees.
      if (!/Connect Student Self-Service/.test(text(card.querySelector("[data-bc-degreefetch]") || card))) return "no degrees button";
      // Typing a major is kept, as a major and nothing else.
      const box = card.querySelector("[data-bc-outmajor]");
      box.value = "Physics";
      box.dispatchEvent(new Event("change"));
      if (localStorage.getItem("banner_plus_outcome_major") !== "Physics") return "major not kept";
      return true;
    """),

    ("retention after a course counts from the term each student took it, and one this term has had none yet", r"""
      await booted();
      const row = (termCode, course, final) => ({ termCode, course: course || "X " + termCode, final: final || "" });
      // A takes the course in Spring 2025, skips the fall, and is back for
      // Spring 2026; B takes it in Summer 2025, so counts from Fall 2025.
      const A = { key: "a", name: "A", history: [row("202420", "PHYS 231", "B"), row("202520"), row("202610")] };
      const B = { key: "b", name: "B", history: [row("202430", "PHYS 231", "C"), row("202510"), row("202520")] };
      const C = { key: "c", name: "C", history: [row("202610", "PHYS 231")] };       // taking it now
      const D = { key: "d", name: "D", history: [row("202510")] };                    // never took it
      const E = { key: "e", name: "E", history: null };                               // couldn't load
      const at = (s) => courseTerm(s, "PHYS 231", "202610");
      if (at(A) !== "202420" || at(C) !== "202610" || at(D) !== null) return "course terms: " + [at(A), at(C), at(D)].join();
      const t = retentionTally([A, B, C, D, E], "202610", at);
      const shape = t.steps.map((st) => st.step + ":" + st.enrolled.length + "/" + st.eligible.length + "/" + st.notYet.length).join(" ");
      // Both count from Fall 2025. A: away then, back for Spring and Fall 2026.
      // B: Fall 2025 and Spring 2026, then not this fall. C has had nothing
      // after it, so is not there yet in every semester.
      if (shape !== "1:1/2/1 2:2/2/1 3:1/2/1") return "steps: " + shape;
      if (t.start !== 3) return "start: " + t.start;
      if (t.unknown.map((s) => s.name).join() !== "D,E") return "unknown: " + t.unknown.map((s) => s.name).join();
      // C counts from a later term than A and B, so no step is one term.
      if (t.steps[0].term) return "a step named a term: " + t.steps[0].term;
      // Everyone from one term: the steps are named.
      const same = retentionTally([A], "202610", at);
      if (same.steps.map((st) => st.term).join() !== "Fall 2025,Spring 2026,Fall 2026") return "terms: " + same.steps.map((st) => st.term).join();
      return true;
    """),

    ("retention counts falls and springs from each student's first, and a gap is one semester away", r"""
      await booted();
      const row = (termCode, final, status) => ({ termCode, course: "X " + termCode, final: final || "", status });
      // A starts in Fall 2024, misses Spring 2025, takes a summer course, is
      // back for Fall 2025 and Spring 2026, and is not registered in Fall 2026.
      const A = { key: "a", name: "A", history: [row("202410", "B"), row("202430", "A"), row("202510", "A"), row("202520", "C")] };
      // B withdrew from all of Spring 2025, so starts in Fall 2025; misses Spring 2026.
      const B = { key: "b", name: "B", history: [row("202420", "W"), row("202420", "", "Withdrawn"), row("202510", "B"), row("202610", "")] };
      const C = { key: "c", name: "C", history: null };                   // couldn't load
      const D = { key: "d", name: "D", history: [row("202620", "")] };     // starts next spring
      const shape = (t) => t.steps.map((st) => st.step + ":" + st.enrolled.length + "/" + st.eligible.length).join(" ");
      const fall = retentionTally([A, B, C, D], "202610");
      if (shape(fall) !== "1:2/2 2:0/2 3:2/2 4:1/1 5:0/1") return "Fall 2026: " + shape(fall);
      if (fall.steps[1].away.map((s) => s.name).join() !== "A,B") return "away in semester 2: " + fall.steps[1].away.map((s) => s.name).join();
      if (fall.unknown.map((s) => s.name).join() !== "C,D") return "unknown: " + fall.unknown.map((s) => s.name).join();
      // Two started; by semester 4 only A has had that many, so B is not there yet.
      if (fall.start !== 2) return "start: " + fall.start;
      if (fall.steps[3].notYet.map((s) => s.name).join() !== "B" || fall.steps[0].notYet.length)
        return "not yet: " + fall.steps.map((st) => st.notYet.length).join();
      // A summer shown counts up to the spring before it.
      const summer = retentionTally([A, B], "202530");
      if (shape(summer) !== "1:2/2 2:0/2 3:1/1 4:1/1") return "Summer 2026: " + shape(summer);
      return true;
    """),

    ("GPA over time is cumulative from each student's start, and a semester without grades is skipped", r"""
      await booted();
      const row = (termCode, final) => ({ termCode, course: "X " + termCode, credits: "3", final: final || "" });
      // A: B in Fall 2024, away in Spring 2025, an A that summer, then A and C.
      const A = { key: "a", name: "A", history: [row("202410", "B"), row("202430", "A"), row("202510", "A"), row("202520", "C")] };
      // B: withdrew in Spring 2025, so starts in Fall 2025; Fall 2026 has no grade yet.
      const B = { key: "b", name: "B", history: [row("202420", "W"), row("202510", "F"), row("202520", "D"), row("202610", "")] };
      const t = gpaTrend([A, B, { key: "c", name: "C", history: null }], "202610");
      const shape = t.steps.map((st) => st.step + ":" + st.points.map((p) => p.s.name + p.gpa.toFixed(2)).join(",")).join(" ");
      // Semester 3 for A is Fall 2025, with the summer's A counted in it.
      if (shape !== "1:B0.00,A3.00 2:B0.50 3:A3.67 4:A3.25") return "steps: " + shape;
      if (t.unknown.map((s) => s.name).join() !== "C") return "unknown: " + t.unknown.map((s) => s.name).join();
      if (quantile([1, 2, 3, 4], 0.5) !== 2.5 || quantile([1, 2, 3, 4], 0.25) !== 1.75 || quantile([7], 0.75) !== 7 ||
          quantile([], 0.5) !== null) return "quantiles";
      return true;
    """),

    ("majors over time carry a summer into the fall after it and a semester away from the one before", r"""
      await booted();
      const st = (name, majorAt) => ({ key: name, name, majorAt });
      const group = [
        // Biology in Fall 2024; no major named for Spring 2025, so it carries;
        // Physics from Fall 2025, through a spring away, to now.
        st("a", { "202410": "Biology", "202420": null, "202510": "Physics", "202610": "Physics" }),
        // A summer start counts in the fall after it; last on record in Spring 2026.
        st("b", { "202430": "Chemistry", "202520": "Physics" }),
        st("c", { "202410": null }),                 // Banner never named one
        st("d", undefined),                          // not loaded
        st("e", { "202620": "Art" }),                // after the term shown
        st("f", { "202610": "Art" })];               // this fall only
      const t = majorTimeline(group, "202610", 6);
      if (t.columns.map((c) => c.label).join("|") !== "Fall 2024|Spring 2025|Fall 2025|Spring 2026|Fall 2026")
        return "columns: " + t.columns.map((c) => c.label).join("|");
      const shape = (f) => f.links.map((l) => l.col + ":" + l.from + ">" + l.to + ":" + l.students.length).sort().join("|");
      if (shape(t) !== "0:Biology>Biology:1|1:Biology>Physics:1|2:Chemistry>Physics:1|2:Physics>Physics:1|3:Physics>Physics:1")
        return "links: " + shape(t);
      const last = t.nodes[4];
      if (Object.keys(last).sort().map((m) => m + last[m].length).join() !== "Art1,Physics1") return "this fall: " + JSON.stringify(Object.keys(last));
      if (t.unknown.map((s) => s.name).join() !== "c,d,e") return "unknown: " + t.unknown.map((s) => s.name).join();
      // Most students first, then by name.
      if (t.majors.join() !== "Physics,Art,Biology,Chemistry") return "order: " + t.majors.join();
      // With room for three, two keep their names and the rest are Other majors.
      const three = majorTimeline(group, "202610", 3);
      if (three.majors.join() !== "Physics,Art,Other majors") return "three: " + three.majors.join();
      if (shape(three) !== "0:Other majors>Other majors:1|1:Other majors>Physics:1|2:Other majors>Physics:1|2:Physics>Physics:1|3:Physics>Physics:1")
        return "three's links: " + shape(three);
      return true;
    """),

    ("a tally counts a student once a course and semester, and folds a session into its semester", r"""
      await booted();
      const S1 = { key: "a", name: "A", history: [
        // Changed sections: one row withdrawn, one graded. Taken once.
        { termCode: "202510", term: "Fall 2025", course: "PHYS 231", title: "University Physics I", final: "W" },
        { termCode: "202510", term: "Fall 2025", course: "PHYS 231", final: "B-" },
        // An eight-week session is part of its semester.
        { termCode: "202617", term: "Fall 2026 Second Eight Weeks", course: "PHYS 231", final: "" },
        { termCode: "202520", term: "Spring 2026", course: "PHYS 499", final: "P" } ] };
      const S2 = { key: "b", name: "B", history: [
        { termCode: "202510", term: "Fall 2025", course: "PHYS 231", final: "F" },
        { termCode: "202610", term: "Fall 2026", course: "PHYS 231", final: "", status: "Withdrawn" },
        { termCode: "202430", term: "Summer 2025", course: "MATH 211", final: "A" } ] };
      const t = courseTally([S1, S2, { key: "c", name: "C", history: null }], ["PHYS 231", "PHYS 499", "ASTR 101"]);
      if (t.semesters.map((x) => x.label).join("|") !== "Fall 2025|Spring 2026|Fall 2026")
        return "semesters: " + t.semesters.map((x) => x.label).join("|");
      // ASTR 101 was asked for and nobody took it; MATH 211 was not asked for.
      if (t.courses.map((r) => r.course).join("|") !== "PHYS 231|PHYS 499") return "courses: " + t.courses.map((r) => r.course).join("|");
      const phys = t.courses[0], f25 = phys.cells["202510"], f26 = phys.cells["202610"];
      if (phys.title !== "University Physics I") return "title: " + phys.title;
      if (f25.n !== 2 || f25.bars.W || f25.bars.B.length !== 1 || f25.bars.F.length !== 1)
        return "Fall 2025: " + JSON.stringify(Object.keys(f25.bars)) + " n=" + f25.n;
      if (f25.bars.B[0].grade !== "B-") return "the exact grade is lost: " + f25.bars.B[0].grade;
      if (Math.abs(f25.points / f25.graded - 1.35) > 1e-9) return "mean: " + f25.points / f25.graded;
      // One with no grade yet, one withdrawn by status alone.
      if (f26.n !== 2 || f26.pending.length !== 1 || f26.bars.W.length !== 1) return "Fall 2026: n=" + f26.n;
      if (phys.all.n !== 4) return "all semesters: " + phys.all.n;
      // A pass is a grade, off the scale, and out of the mean.
      const thesis = t.courses[1].cells["202520"];
      if (thesis.bars.Other.length !== 1 || thesis.graded !== 0) return "a pass: " + JSON.stringify(thesis.bars);
      if ([0, 4, 10, 11, 23, 137].map(niceMax).join() !== "1,4,10,15,25,150") return "axis tops: " + [0, 4, 10, 11, 23, 137].map(niceMax).join();
      return true;
    """),

    ("student pane: schedule with rooms, transcript by season", r"""
      await openFall101();
      click($$("img", main())[0].parentNode);
      await waitFor("transcript", () => containing("div", "Transcript", rightPane()).length);
      const t = text(rightPane());
      if (!/PHYS 101/.test(t)) return "no current course";
      if (!/MWF 9:00am/.test(t)) return "no meeting time: " + t.slice(0, 300);
      if (!/Oceanography 200/.test(t)) return "no room";
      if (!/4 credits this term/.test(t)) return "no term credit total";
      // Seasons across, newest year first. The headings are uppercased in CSS,
      // so textContent is still "Fall".
      const seasons = $$("div", rightPane()).map(text);
      for (const s of ["Fall", "Spring", "Summer"])
        if (!seasons.includes(s)) return "no " + s + " column heading";
      // Term headings inside the grid, not the "Admitted: Fall 2024" fact: a
      // grid heading sits next to that term's credit total.
      const yearOrder = $$("span", rightPane())
        .filter((n) => /^(Fall|Spring|Summer) 20\d\d$/.test(text(n)) &&
                       / cr\b/.test(text(n.parentNode)))
        .map(text);
      if (yearOrder.join("|") !== "Fall 2026|Spring 2026|Summer 2025")
        return "wrong transcript order: " + yearOrder.join("|");
      if (!/Calculus I/.test(t) && !/MATH 211/.test(t)) return "older term missing";
      // The estimate from the letter grades is no longer drawn beside the registrar's.
      if (/Cumulative GPA|approx/.test(t)) return "the computed GPA is still shown";
      if (/\(Banner\)/.test(t)) return "the removed official-GPA line is still there";
      return true;
    """),

    ("a refused registration history says so, not an empty record", r"""
      await openFall101();
      await fetch("/refuse-history");
      click($$("img", main())[0].parentNode);                  // Jane
      await waitFor("the pane to finish", () => !/Loading record/.test(text(rightPane())));
      const t = text(rightPane());
      if (!/Couldn't load registration history: HTTP 401/.test(t))
        return "no error shown: " + t.slice(0, 300);
      if (/Not registered this term|Major by term|Transcript/.test(t))
        return "an empty record is drawn as if it were the record: " + t.slice(0, 300);
      return true;
    """),

    ("a sign-in page in place of a record says so, after asking twice more", r"""
      await openFall101();
      // A first record, so the route is known and each ask is one request.
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's schedule", () => containing("tr", "PHYS 420", rightPane()).length);
      await fetch("/page-history");
      const before = await (await fetch("/history-asks")).json();
      click($$("img", main())[0].parentNode);                  // Jane
      await waitFor("the pane to finish", () => !/Loading record/.test(text(rightPane())), 20000);
      const t = text(rightPane());
      if (/Unexpected token|not valid JSON/.test(t)) return "the parse error leaked: " + t.slice(0, 300);
      if (!/Couldn't load registration history: Banner sent a web page instead of data \(\u201cSign In\u201d\)/.test(t))
        return "no page error shown: " + t.slice(0, 300);
      const asks = (await (await fetch("/history-asks")).json()) - before;
      if (asks !== 3) return asks + " requests for one record, not 3";
      return true;
    """),

    ("a record that comes back once as a page is asked again and shown", r"""
      await openFall101();
      await fetch("/page-history?n=1");
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's schedule", () => containing("tr", "PHYS 420", rightPane()).length, 12000);
      if (/Couldn't load/.test(text(rightPane()))) return "an error is shown: " + text(rightPane()).slice(0, 300);
      return true;
    """),

    ("a batch stops asking once Banner keeps sending a sign-in page", r"""
      await openFall101();
      const list = S.everyone.slice();
      if (list.length < 3) return "only " + list.length + " students to try it with";
      // A first record, so the route is known and each ask is one request.
      // It stays in the batch, answered from what is already loaded.
      await hydrate([list[0]], curTerm());
      if (!list[0].history) return "the first record did not load: " + list[0].historyError;
      await fetch("/page-history");
      const before = await (await fetch("/history-asks")).json();
      await hydrate(list, curTerm());
      const asks = (await (await fetch("/history-asks")).json()) - before;
      if (asks !== 3) return asks + " requests for a batch of " + list.length + ", not 3 for the first asked";
      if (list[0].historyError) return "a loaded record took the error: " + list[0].historyError;
      if (!/^Banner sent a web page instead of data/.test(list[1].historyError || ""))
        return "the one asked: " + list[1].historyError;
      const rest = list.slice(2).map((s) => s.historyError || "")
        .filter((e) => !/for an earlier student, so this one wasn't asked$/.test(e));
      if (rest.length) return "the rest: " + rest.join(" | ");
      // A batch of its own asks again, so a click on a student can recover.
      await fetch("/page-history?n=0");
      await hydrate([list[2]], curTerm());
      if (list[2].historyError || !list[2].history) return "asking again did not recover: " + list[2].historyError;
      return true;
    """),

    ("when Banner pushes back, the console says how hard it was asking, and when it stops", r"""
      const warns = [];
      const warn = console.warn;
      console.warn = (...a) => { warns.push(a.join(" ")); warn.apply(console, a); };
      await openFall101();
      // Photos first: one still in flight would take the turned-away answer
      // meant for a record, and a missing photo's fallback route never answers
      // with data, so a page from it is not counted as pushback.
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const card = (re) => $$("img", main()).filter((i) => re.test(text(i.parentNode)))[0].parentNode;
      // A first record, so the history route has answered with data.
      click(card(/John Smith/));
      await waitFor("John's schedule", () => containing("tr", "PHYS 420", rightPane()).length);
      const pushed = () => warns.filter((w) => /Banner pushed back/.test(w));
      if (pushed().length) return "pushback reported with none: " + pushed()[0];

      await fetch("/throttle?after=0&count=1&family=registrationHistory");
      click(card(/Jane A Doe/));
      await waitFor("the pushback report", () => pushed().length);
      const w = pushed()[0];
      if (!/^\[console\] Banner pushed back \(a web page for registrationHistory\/fetchRegistrationHistory\)( after a redirect)? at request \d+, [\d.]+ s after the first/.test(w))
        return "report: " + w;
      for (const part of [/Last 10 s: \d+\./, /Last 60 s: \d+ \(.*registrationHistory\/fetchRegistrationHistory \d+/,
                          /Busiest 10 s: \d+\./, /Most at once: \d+\./])
        if (!part.test(w)) return "the report lacks " + part + ": " + w;

      // The next request is answered, and the console says so.
      click(card(/Brien/));
      await waitFor("the recovery report", () => warns.some((x) => /answered with data again/.test(x)));
      const all = warns.join("\n");
      if (/0123456\d|DOE|SMITH|Jane|John/.test(all)) return "a student is named in the log: " + all;
      if (pushed().length !== 1) return pushed().length + " pushback reports for one episode";
      return true;
    """),

    ("requests leave no faster than the pace in Settings, and slow down when Banner strains", r"""
      await booted();
      const { reqLog, pace } = window.__bp;
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const box = drawer().querySelector("[data-bc-pace-max]");
      if (!box) return "no pace in Settings";
      if (box.value !== "20") return "the pace starts at " + box.value;
      box.value = "4"; box.dispatchEvent(new Event("change"));
      if (localStorage.getItem("banner_plus_pace") !== "4") return "the pace was not kept";
      click(containing("button", "×", drawer())[0]);

      // Every five requests in a row span at least a second.
      const n0 = reqLog.n;
      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("PHYS 101", () => /^3 students/.test(status()), 15000);
      const t = reqLog.times.slice(n0);
      if (t.length < 5) return "only " + t.length + " requests to time";
      for (let i = 0; i + 4 < t.length; i++)
        if (t[i + 4] - t[i] < 950) return "five requests in " + (t[i + 4] - t[i]) + " ms at 4 a second";

      // Banner strains: the pace halves, and nothing goes out for a while.
      await fetch("/throttle?after=0&count=1&status=500&family=registrationHistory");
      const card = $$("img", main()).map((i) => i.parentNode).filter((c) => /Jane A Doe/.test(text(c)))[0];
      click(card);
      await waitFor("the slowing", () => pace.slowed === 1, 9000);
      if (pace.rate !== 2) return "slowed to " + pace.rate + " a second from 4";
      const at = reqLog.times.length, when = Date.now();
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("PHYS 226", () => /^2 students/.test(status()), 20000);
      const next = reqLog.times[at];
      if (next !== undefined && next - when < 3000) return "asked again " + (next - when) + " ms after the strain";
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const log = text(drawer().querySelector("[data-bc-reqlog]"));
      if (!/Pace: at most 4 a second, slowed 1 time, now \d/.test(log)) return "the log: " + log;
      return true;
    """),

    ("after the request budget the console pauses until Keep going", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const { reqLog, pace } = window.__bp;
      const note = app().querySelector("[data-bc-pace]");
      if (!note || note.style.display !== "none") return "a pause showing before any";
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const box = drawer().querySelector("[data-bc-budget]");
      if (!box) return "no budget in Settings";
      if (box.value !== "3000") return "the budget starts at " + box.value;
      box.value = String(pace.sent + 2); box.dispatchEvent(new Event("change"));
      click(containing("button", "×", drawer())[0]);

      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("the pause", () => note.style.display === "flex", 9000);
      if (!/^Paused after \d+ requests to Banner/.test(text(note))) return "the note: " + text(note);
      const n = reqLog.n;
      await new Promise((r) => setTimeout(r, 1200));
      if (reqLog.n !== n) return "went on asking while paused: " + n + " then " + reqLog.n;
      if (/^2 students/.test(status())) return "finished loading while paused";

      click(byText("button", "Keep going", note));
      await waitFor("PHYS 226", () => /^2 students/.test(status()), 12000);
      if (note.style.display !== "none") return "the note stayed after Keep going";
      return true;
    """),

    ("a group loads only as many students as Settings allows, and says how many it left", r"""
      await openFall101();
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const row = containing("label", "Largest group to load", drawer())[0];
      if (!row) return "no group limit in Settings";
      const box = row.querySelector("input");
      if (box.value !== "300") return "the limit starts at " + box.value;
      const set = (v) => { box.value = v; box.dispatchEvent(new Event("change")); };
      set("");
      if (box.value !== "300") return "an empty box became " + box.value;
      set("2");
      if (localStorage.getItem("banner_plus_group_limit") !== "2") return "the limit was not kept";
      click(containing("button", "×", drawer())[0]);

      // A new group opens at once, under the limit.
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      cards.forEach((c) => click(tickOf(c)));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "big crew";
      click(byText("button", "Create group", card));
      await waitFor("the first two", () => /^2 students · 1 more past the group limit in Settings/.test(status()),
                    12000);
      if ($$("img", main()).length !== 2) return $$("img", main()).length + " cards";
      // Nobody is dropped from the group itself.
      if (!/3 students/.test(text(groupRows()[0]))) return "the group's row: " + text(groupRows()[0]);

      set("0");
      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("the class", () => $$("img", main()).length === 3 && !/^2 students/.test(status()), 9000);
      click(groupRows()[0].children[0]);
      await waitFor("everyone", () => highlighted(groupRows()[0]) && /^3 students/.test(status()) &&
        !/group limit/.test(status()) && $$("img", main()).length === 3, 12000);
      return true;
    """),

    ("a group asks for curriculum only in sections you teach, and a refusal is not trouble", r"""
      await openFall101();
      if (!youTeach("202610", "10001")) return "PHYS 101 is not yours";
      if (youTeach("202610", "10005")) return "MATH 212 is yours";
      if (youTeach("202520", "10001")) return "PHYS 101 is yours in another term";
      // Mary-Jo's record has MATH 212, which isn't yours, after PHYS 101,
      // which is: her CRN must be PHYS 101's. Not found on the list already
      // loaded, which would give her admit term with no curriculum call.
      forgetClassLists();
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      cards.filter((c) => /Mary-Jo/.test(text(c))).forEach((c) => click(tickOf(c)));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 1 student"))).parentNode;
      $$("input", card)[0].value = "one";
      click(byText("button", "Create group", card));
      await waitFor("the group", () => /^1 students?/.test(status()) && $$("img", main()).length === 1, 12000);
      const mj = S.students[0];
      if (mj.crn !== "10001") return "Mary-Jo's CRN: " + mj.crn;
      await waitFor("her admit term, from curriculum", () => mj.admit, 6000);

      // A refusal from a route that has answered is counted, not reported.
      if (await fetchCurriculum({ uin: "01234569", crn: "10005" }, "202610") !== null)
        return "curriculum answered for a section that isn't yours";
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const log = text(drawer().querySelector("[data-bc-reqlog]"));
      if (!/studentDetails\/curriculum: \d+ asked, 1 data, HTTP 403 ×\d/.test(log)) return "the refusal is not counted: " + log;
      if (/First trouble/.test(log)) return "a refusal was taken for trouble: " + log;
      if (/Banner gave trouble/.test(status())) return "status: " + status();
      return true;
    """),

    ("a group loads each student's record straight after finding them, with searches spaced and no meeting times", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const { reqLog } = window.__bp;
      const asked = (f) => (reqLog.byFam[f] || { asked: 0 }).asked;
      const times0 = asked("sectionDetails/getFacultyMeetingTimes");
      forgetClassLists();
      // Searches at the limit in Settings, here 120 a minute.
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const box = drawer().querySelector("[data-bc-search-max]");
      if (!box) return "no search limit in Settings";
      if (box.value !== "300") return "searches start at " + box.value + " a minute";
      box.value = "120"; box.dispatchEvent(new Event("change"));
      click(containing("button", "×", drawer())[0]);
      const cards = $$("img", main()).map((i) => i.parentNode);
      cards.forEach((c) => click(Array.from(c.children).filter((n) => n.title === "Select")[0]));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "one at a time";
      const n0 = reqLog.n;
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^3 students/.test(status()), 15000);
      const fams = reqLog.fams.slice(n0), at = reqLog.times.slice(n0);
      const search = [], hist = [];
      fams.forEach((f, i) => { if (/searchResults/.test(f)) search.push(i); if (/RegistrationHistory/.test(f)) hist.push(i); });
      // The first lookup also finds which search Banner takes, so may be two.
      if (search.length < 3 || search.length > 4 || hist.length !== 3)
        return search.length + " searches, " + hist.length + " records";
      if (hist[0] > search[search.length - 1]) return "every search came before the first record: " + fams.join(", ");
      for (let i = 1; i < search.length; i++)
        if (at[search[i]] - at[search[i - 1]] < 470) return "searches " + (at[search[i]] - at[search[i - 1]]) + " ms apart at 120 a minute";
      if (asked("sectionDetails/getFacultyMeetingTimes") !== times0) return "meeting times asked for the table";
      // A student's pane shows their schedule, so it asks.
      click($$("img", main()).map((i) => i.parentNode).filter((c) => /Jane A Doe/.test(text(c)))[0]);
      await waitFor("meeting times for the pane", () => asked("sectionDetails/getFacultyMeetingTimes") > times0, 9000);
      return true;
    """),

    ("a group's students on a class list already loaded need no search, however small the group", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const { reqLog } = window.__bp;
      const asked = (k) => Object.keys(reqLog.byFam).filter((f) => f.indexOf(k) >= 0)
        .reduce((a, f) => a + reqLog.byFam[f].asked, 0);
      const before = [asked("searchResults"), asked("classList/classListDetail")];
      const mj = $$("img", main()).map((i) => i.parentNode).filter((c) => /Mary-Jo/.test(text(c)))[0];
      click(Array.from(mj.children).filter((n) => n.title === "Select")[0]);
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 1 student"))).parentNode;
      $$("input", card)[0].value = "from the list";
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^1 student/.test(status()) &&
        groupRows().some((r) => highlighted(r) && /from the list/.test(r.textContent)), 12000);
      if (asked("searchResults") !== before[0]) return (asked("searchResults") - before[0]) + " searches";
      if (asked("classList/classListDetail") !== before[1]) return "asked for a class list again";
      const s = window.__bp.S.everyone[0];
      if (!s.history || !s.history.length) return "her record didn't load";
      return true;
    """),

    ("searches don't wait for a record to finish loading", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const { reqLog } = window.__bp;
      forgetClassLists();
      // Jane's record takes a second and a half; the others' searches go
      // out meanwhile.
      await fetch("/slow-history?uin=01234567");
      const cards = $$("img", main()).map((i) => i.parentNode);
      cards.forEach((c) => click(Array.from(c.children).filter((n) => n.title === "Select")[0]));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "side by side";
      const n0 = reqLog.n;
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^3 students/.test(status()), 15000);
      const fams = reqLog.fams.slice(n0), at = reqLog.times.slice(n0);
      const h = fams.map((f, i) => /RegistrationHistory/.test(f) ? at[i] : null).filter((x) => x !== null);
      const q = fams.map((f, i) => /searchResults/.test(f) ? at[i] : null).filter((x) => x !== null);
      // Some record took 1.5 s; a search left while it was out.
      const during = h.some((t) => q.some((u) => u > t + 100 && u < t + 1400));
      if (!during) return "no search while a record loaded: searches " + q.map((u) => u - at[0]) +
        ", records " + h.map((t) => t - at[0]);
      const own = { "01234567": "MATH 211", "01234568": "PHYS 420", "01234569": "CHEM 121" };
      for (const s of S.everyone) {
        const courses = (s.history || []).map((c) => c.course);
        if (courses.indexOf(own[s.uin]) < 0) return s.name + " got " + (courses.join(", ") || "nothing");
      }
      return true;
    """),

    ("a student clicked while a group loads is asked about ahead of the rest", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      forgetClassLists();
      // Six searches a minute: the load would reach the third student only
      // after half a minute.
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const box = drawer().querySelector("[data-bc-search-max]");
      box.value = "6"; box.dispatchEvent(new Event("change"));
      click(containing("button", "×", drawer())[0]);
      const cards = () => $$("img", main()).map((i) => i.parentNode);
      cards().forEach((c) => click(Array.from(c.children).filter((n) => n.title === "Select")[0]));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "click first";
      click(byText("button", "Create group", card));
      await waitFor("the group drawn", () => groupRows().some((r) => highlighted(r) && /click first/.test(r.textContent)) &&
        cards().length === 3);
      const t0 = Date.now();
      click(cards().filter((c) => /Mary-Jo/.test(text(c)))[0]);
      await waitFor("her record", () => /Transcript/.test(text(rightPane())) && /CHEM 121/.test(text(rightPane())), 8000);
      const mj = S.everyone.filter((x) => /Mary-Jo/.test(x.name))[0];
      const john = S.everyone.filter((x) => /John/.test(x.name))[0];
      if (john.found !== null) return "John was found first; her record took " + (Date.now() - t0) + " ms";
      await waitFor("her major, from her contact card", () => /Physics/.test(text(rightPane())), 6000);
      if (!/Loading/.test(status())) return "the group had finished: " + status();
      return true;
    """),

    ("a student a moment's trouble left out is asked again before the load ends", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      forgetClassLists();
      const cards = () => $$("img", main()).map((i) => i.parentNode);
      cards().forEach((c) => click(Array.from(c.children).filter((n) => n.title === "Select")[0]));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "blip";
      // The first search finds which kind Banner takes; the next one fails.
      await fetch("/throttle?after=1&count=1&status=500&family=searchResults");
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^3 students/.test(status()), 25000);
      if (/didn't load/.test(status())) return status();
      if (!S.everyone.every((x) => x.history && x.history.length)) return "a record is missing";
      return true;
    """),

    ("students whose records won't load are counted, and opening the group again asks again", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      forgetClassLists();
      const cards = () => $$("img", main()).map((i) => i.parentNode);
      cards().forEach((c) => click(Array.from(c.children).filter((n) => n.title === "Select")[0]));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "outage";
      // No pace, so the check needn't sit out the holds strain brings.
      localStorage.setItem("banner_plus_pace", "0");
      localStorage.setItem("banner_plus_searches", "0");
      await fetch("/throttle?after=0&count=1000&status=500&family=RegistrationHistory");
      click(byText("button", "Create group", card));
      await waitFor("the count", () => /^3 students.* · 3 didn't load: click the group to try again/.test(status()), 15000);
      await fetch("/throttle?after=0&count=0");
      click(groupRows().filter((r) => /outage/.test(r.textContent))[0].children[0]);
      await waitFor("everyone loaded", () => /^3 students/.test(status()) && !/didn't load/.test(status()) &&
        S.everyone.length === 3 && S.everyone.every((x) => x.history && x.history.length), 20000);
      return true;
    """),

    ("answers turning slow slow the console down, as errors do", r"""
      await booted();
      const { pace, SEARCH, noteSpeed, reqLog } = window.__bp;
      const searches = "studentPagesCommonSearch/searchResults";
      for (let i = 0; i < 10; i++) noteSpeed(searches, 200);
      for (let i = 0; i < 4; i++) noteSpeed(searches, 400);
      if (pace.slowed) return "slowed by answers only twice as slow";
      for (let i = 0; i < 5; i++) noteSpeed(searches, 1500);
      if (pace.slowed !== 1) return "slowed " + pace.slowed + " times";
      if (pace.rate !== 10) return "pace " + pace.rate + " from 20";
      if (SEARCH.rate !== 150) return "searches " + SEARCH.rate + " a minute from 300";
      if (SEARCH.next < Date.now() + 4000) return "searches not held";
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const log = text(drawer().querySelector("[data-bc-reqlog]"));
      if (!/Slowed for: studentPagesCommonSearch\/searchResults answering in 1\.5 s, from 200 ms/.test(log))
        return "the log: " + log;
      return true;
    """),

    ("signed out in the middle of searching, the search limit drops below where it was", r"""
      await booted();
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("PHYS 226", () => /^2 students/.test(status()), 9000);
      const { reqLog } = window.__bp;
      forgetClassLists();
      const linh = $$("img", main()).map((i) => i.parentNode).filter((c) => /Linh/.test(text(c)))[0];
      click(Array.from(linh.children).filter((n) => n.title === "Select")[0]);
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 1 student"))).parentNode;
      $$("input", card)[0].value = "just Linh";
      // As if the last minute had seen 200 searches.
      const now = Date.now();
      for (let i = 0; i < 200; i++) { reqLog.times.push(now - i * 100); reqLog.fams.push("studentPagesCommonSearch/searchResults"); }
      await fetch("/throttle?after=0&count=1000");
      click(byText("button", "Create group", card));
      await waitFor("the signed-out message", () => /^Banner has signed you out/.test(status()), 12000);
      // Three quarters of the 200, and of the few real searches with them.
      const kept = localStorage.getItem("banner_plus_searches");
      if (!/^1[56]\d$/.test(kept || "")) return "the limit is " + kept;
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      if (drawer().querySelector("[data-bc-search-max]").value !== kept)
        return "Settings shows " + drawer().querySelector("[data-bc-search-max]").value;
      const log = text(drawer().querySelector("[data-bc-reqlog]"));
      if (!new RegExp("Searches: at most " + kept + " a minute, now " + kept +
                      " \\(lowered after 2\\d\\d in the minute before a sign-out\\)").test(log))
        return "the log: " + log;
      return true;
    """),

    ("a big group's students on your class lists are found there, with no search or contact card", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const { reqLog, SEED } = window.__bp;
      SEED.at = 1;
      const asked = (f) => (reqLog.byFam[f] || { asked: 0 }).asked;
      const before = ["searchResults", "studentContactCard/retrieveData", "classList/classListDetail"].map((k) =>
        Object.keys(reqLog.byFam).filter((f) => f.indexOf(k) >= 0).reduce((a, f) => a + asked(f), 0));
      const cards = $$("img", main()).map((i) => i.parentNode);
      cards.forEach((c) => click(Array.from(c.children).filter((n) => n.title === "Select")[0]));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "on my lists";
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^3 students/.test(status()) &&
        groupRows().some((r) => highlighted(r) && /on my lists/.test(r.textContent)), 15000);
      const now = ["searchResults", "studentContactCard/retrieveData", "classList/classListDetail"].map((k) =>
        Object.keys(reqLog.byFam).filter((f) => f.indexOf(k) >= 0).reduce((a, f) => a + asked(f), 0));
      if (now[0] !== before[0]) return (now[0] - before[0]) + " searches";
      if (now[1] !== before[1]) return (now[1] - before[1]) + " contact cards";
      if (now[2] <= before[2]) return "no class list asked";
      const names = $$("img", main()).map((i) => text(i.parentNode)).join(" | ");
      for (const n of ["Jane A Doe", "John Smith", "Mary-Jo O'Brien"])
        if (names.indexOf(n) < 0) return n + " missing: " + names;
      // Their records still load, from the handle the list gave.
      if (!window.__bp.S.everyone.every((x) => x.history && x.history.length)) return "a record didn't load";
      return true;
    """),

    ("a student with no photo is asked once, once the photo route has worked", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const { reqLog } = window.__bp;
      const asked = (f) => (reqLog.byFam[f] || { asked: 0 }).asked;
      // Mary-Jo has no photo on file; Jane's and John's have come back, so
      // the route is known to work.
      const fallback = asked("classListPicture/picture");
      const mj = $$("img", main()).map((i) => i.parentNode).filter((c) => /Mary-Jo/.test(text(c)))[0];
      click(Array.from(mj.children).filter((n) => n.title === "Select")[0]);
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 1 student"))).parentNode;
      $$("input", card)[0].value = "no photo";
      const photos = asked("studentContactCardPicture/picture");
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^1 student/.test(status()) &&
        groupRows().some((r) => highlighted(r) && /no photo/.test(r.textContent)), 15000);
      await waitFor("her photo asked for", () => asked("studentContactCardPicture/picture") > photos, 9000);
      await new Promise((r) => setTimeout(r, 500));
      if (asked("classListPicture/picture") !== fallback) return "asked the class list's route as well";
      return true;
    """),

    ("a group asks Banner nothing it has already answered this session", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      cards.forEach((c) => click(tickOf(c)));
      forgetClassLists();
      const make = async (name) => {
        click(containing("button", "New group", side())[0]);
        const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
        $$("input", card)[0].value = name;
        click(byText("button", "Create group", card));
        await waitFor(name + " loaded", () => /^3 students/.test(status()) &&
          groupRows().some((r) => highlighted(r) && r.textContent.indexOf(name) >= 0), 12000);
      };
      await make("first");
      const counts = async () => {
        click(containing("button", "⚙")[0]);
        await waitFor("the drawer", () => drawer().style.visibility === "visible");
        const log = text(drawer().querySelector("[data-bc-reqlog]"));
        click(containing("button", "×", drawer())[0]);
        const n = (route) => { const m = new RegExp(route + ": (\\d+) asked").exec(log); return m ? +m[1] : 0; };
        return ["studentPagesCommonSearch/searchResults", "registrationHistory/fetchRegistrationHistory",
                "studentContactCardPicture/picture", "studentContactCard/retrieveData"].map(n);
      };
      const before = await counts();
      if (!before[0]) return "the first group made no searches";
      // The same students again, in a second group, ask nothing new.
      $$("img", main()).map((i) => i.parentNode).forEach((c) => click(tickOf(c)));
      await make("second");
      const after = await counts();
      if (after.join() !== before.join()) return "asked again: " + before.join() + " then " + after.join();
      return true;
    """),

    ("a student with no admit term counts from the first term on their record", r"""
      if (startTerm({ admit: "Spring 2025", history: [{ termCode: "202410" }] }) !== "Spring 2025")
        return "an admit term was overridden";
      const first = startTerm({ admit: "", history: [{ termCode: "202520" }, { termCode: "202430" },
                                                     { termCode: "202410" }, { termCode: "garbage" }] });
      if (first !== "Fall 2024") return "first term: " + first;
      if (startTerm({ admit: "", history: null }) !== "") return "something from nothing";
      return true;
    """),

    ("a click to sort lands even when answers redraw the table between press and release", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const th = $$("th", main()).filter((t) => /^UIN/.test(text(t)))[0];
      const table = main().querySelector("table");
      th.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));
      // An answer arrives while the button is down.
      redrawKeepingPlace();
      if (main().querySelector("table") !== table) return "redrawn under the pressed header";
      th.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      th.dispatchEvent(new MouseEvent("click", { bubbles: true }));
      await waitFor("sorted by UIN", () => byText("th", "UIN ▲", main()));
      // And the redraw it owed was made after.
      await waitFor("the owed redraw", () => main().querySelector("table") !== table);
      return true;
    """),

    ("a pathway can be limited to undergraduates, by whatever says a student's level", r"""
      const pw = parsePathways("level Undergraduate\nMATH 211\nPHYS 261", "Physics").pathways[0];
      if (!pw || (pw.levels || []).join() !== "Undergraduate") return "not read: " + JSON.stringify(pw && pw.levels);
      const rec = (lv) => [{ termCode: "202520", level: "Undergraduate", course: "MATH 211" },
                           { termCode: "202610", level: lv, course: "PHYS 621" }];
      const cases = [
        [{ level: "Graduate" }, false, "a graduate student by curriculum"],
        [{ level: "GR" }, false, "a level written as a code"],
        [{ level: "Undergraduate" }, true, "an undergraduate"],
        [{ history: rec("Graduate") }, false, "a graduate student by the latest term"],
        [{ history: rec("Undergraduate") }, true, "an undergraduate by the latest term"],
        [{ history: [] }, true, "a student nothing says anything about"]];
      for (const [s, want, what] of cases)
        if (pathwayApplies(pw, s) !== want) return what + ": " + pathwayApplies(pw, s) + " (level " + levelOf(s) + ")";
      // Without the line, everyone, as before.
      const all = parsePathways("MATH 211\nPHYS 261", "Physics").pathways[0];
      if (!pathwayApplies(all, { level: "Graduate" })) return "a pathway with no level left a student out";
      return true;
    """),

    ("a big view fetches photos as they come into sight", r"""
      PHOTOS.atOnce = 1;
      await openFall101();
      // Three students is a big view now: no photo count in the status line,
      // and the three on screen still get their photos.
      await waitFor("the status", () => /^3 students/.test(status()), 9000);
      if (/photos/.test(status())) return "status: " + status();
      await waitFor("the photos on screen", () =>
        $$("img", main()).filter((i) => /^data:image\/png/.test(i.src)).length === 2, 9000);
      PHOTOS.atOnce = 60;
      return true;
    """),

    ("signed out, the console stops asking Banner and says so, and a click tries again", r"""
      await booted();
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("PHYS 226", () => /^2 students/.test(status()), 9000);
      const linh = $$("img", main()).map((i) => i.parentNode).filter((c) => /Linh/.test(text(c)))[0];
      click(Array.from(linh.children).filter((n) => n.title === "Select")[0]);
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 1 student"))).parentNode;
      $$("input", card)[0].value = "just Linh";
      const asked = async () => {
        click(containing("button", "⚙")[0]);
        await waitFor("the drawer", () => drawer().style.visibility === "visible");
        const log = text(drawer().querySelector("[data-bc-reqlog]"));
        click(containing("button", "×", drawer())[0]);
        return [+/^(\d+) requests/.exec(log)[1], log];
      };

      // The session ends: every request is redirected to the sign-in page.
      // The new group has to look Linh up, and asks Banner until it notices.
      await fetch("/throttle?after=0&count=1000");
      click(byText("button", "Create group", card));
      await waitFor("the signed-out message", () => /^Banner has signed you out/.test(status()), 12000);
      const [n1, log1] = await asked();
      if (!/signed out/.test(log1)) return "not in the log: " + log1;
      await new Promise((r) => setTimeout(r, 1500));
      const [n2] = await asked();
      if (n2 > n1 + 6) return "went on asking: " + n1 + " then " + n2;

      // Signed in again, a click tries once more, and loads.
      await fetch("/throttle?after=0&count=0");
      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("PHYS 101", () => /^3 students/.test(status()), 12000);
      return true;
    """),

    ("one route failing is not taken for being signed out", r"""
      await openFall101();
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      cards.forEach((c) => click(tickOf(c)));
      click(containing("button", "New group", side())[0]);
      const card = (await waitFor("the editor", () => byText("div", "New group from 3 students"))).parentNode;
      $$("input", card)[0].value = "cards fail";
      // Photos answer with the sign-in page, and nothing else does: the
      // session is fine.
      await fetch("/throttle?after=0&count=50&family=Picture");
      click(byText("button", "Create group", card));
      await waitFor("the group loaded", () => /^3 students/.test(status()), 15000);
      if (/signed you out/.test(status())) return "taken for signed out: " + status();
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const log = text(drawer().querySelector("[data-bc-reqlog]"));
      if (/signed out/.test(log)) return "the log says signed out: " + log;
      if (!/studentContactCardPicture\/picture: \d+ asked, \d+ data, [1-9]\d* pages/.test(log))
        return "the photos didn't fail as set up: " + log.split("By route:")[1];
      if (!/probe: \d+ asked, [1-9]\d* data/.test(log)) return "the session wasn't asked about: " + log;
      return true;
    """),

    ("Settings keeps a log of requests to Banner, and a view says when Banner gave trouble", r"""
      await openFall101();
      // As in the check above: no photo left in flight to meet the pushback.
      await waitFor("the class to finish loading", () => /^3 students/.test(status()), 9000);
      const card = (re) => $$("img", main()).filter((i) => re.test(text(i.parentNode)))[0].parentNode;
      click(card(/John Smith/));
      await waitFor("John's schedule", () => containing("tr", "PHYS 420", rightPane()).length);
      const gear = containing("button", "⚙")[0];
      const log = () => text(drawer().querySelector("[data-bc-reqlog]"));
      click(gear);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      if (!/^\d+ requests to Banner since this tab opened/.test(log())) return "log: " + log();
      if (!/No trouble/.test(log())) return "trouble with none: " + log();
      if (!/registrationHistory\/fetchRegistrationHistory: \d+ asked, \d+ data/.test(log()))
        return "no history route: " + log();
      click(containing("button", "×", drawer())[0]);

      await fetch("/throttle?after=0&count=1&family=registrationHistory");
      click(card(/Jane A Doe/));
      // MATH 211 is on Jane's record and not John's, whose pane is still up
      // until hers is drawn; drawn, nothing of hers is still in flight.
      await waitFor("Jane's record", () => /MATH 211/.test(text(rightPane())), 15000);
      click(gear);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const l = log();
      if (!/First trouble: a web page for registrationHistory\/fetchRegistrationHistory( after a redirect( to \S+)?)?, at request (\d+)/.test(l))
        return "no first trouble: " + l;
      if (!/Trouble by request: #\d+ a web page \(registrationHistory, [\d.]+ s(, to \S+)?\)/.test(l)) return "no list: " + l;
      if (!/registrationHistory\/fetchRegistrationHistory: \d+ asked, \d+ data, 1 pages/.test(l))
        return "the page is not counted: " + l;
      if (/0123456\d|DOE|SMITH|Jane|John|bannerId/.test(l)) return "a student is named in the log: " + l;
      click(containing("button", "×", drawer())[0]);

      // A view that meets trouble while it loads says so in the status line.
      await fetch("/throttle?after=0&count=1&family=classList/classListDetail");
      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("the note", () => / · Banner gave trouble from request \d+ \(a web page\): Settings has the log$/.test(status()),
                    12000);
      return true;
    """),

    ("a slow record does not land in the pane of the student clicked after it", r"""
      await openFall101();
      await fetch("/slow-history?uin=01234567");
      const card = (re) => $$("img", main()).filter((i) => re.test(text(i.parentNode)))[0].parentNode;
      click(card(/Jane A Doe/));
      click(card(/John Smith/));
      await waitFor("John's schedule", () => containing("tr", "PHYS 420", rightPane()).length);
      // Jane's answer arrives after John's has been drawn. Wait for her
      // fetch to finish all the way, then let its callbacks run.
      const jane = S.students.filter((s) => s.uin === "01234567")[0];
      await waitFor("Jane's record", () => jane.history &&
        jane.history.some((c) => c.meetings && c.meetings.length), 6000);
      await new Promise((r) => setTimeout(r));
      if (!byText("div", "John Smith", rightPane())) return "the pane is no longer John's";
      // MATH 211 is on Jane's record and not on John's.
      if (/MATH 211/.test(text(rightPane())))
        return "Jane's record is drawn under John's name";
      return true;
    """),

    ("a record Banner answered for somebody else is asked again, not shown", r"""
      await openFall101();
      await fetch("/cross-history");
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("the pane to finish", () => !/Loading record/.test(text(rightPane())));
      if (/MATH 211/.test(text(rightPane())))
        return "Jane's record is drawn as John's";
      if (!containing("tr", "PHYS 420", rightPane()).length)
        return "John's own schedule is missing: " + text(rightPane()).slice(0, 300);
      return true;
    """),

    ("a record that is still somebody else's on a second ask says so", r"""
      await openFall101();
      await fetch("/cross-history?n=2");
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("the pane to finish", () => !/Loading record/.test(text(rightPane())));
      const t = text(rightPane());
      if (!/different student's record/.test(t)) return "no error shown: " + t.slice(0, 300);
      if (/MATH 211|Transcript/.test(t)) return "a record was drawn anyway: " + t.slice(0, 300);
      // Nothing wrong was cached: asking again, with Banner behaving, works.
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's schedule", () => containing("tr", "PHYS 420", rightPane()).length);
      return true;
    """),

    ("with Banner answering from the session's student, every record is still the student's own", r"""
      // Records for the whole class at once, while the photos are still
      // coming in: the load that crossed answers in a real session.
      await booted();
      await fetch("/session-student");
      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("the roster", () => S.students.length === 3);
      const list = S.students.slice();
      await hydrate(list, curTerm());
      const own = { "01234567": "MATH 211", "01234568": "PHYS 420", "01234569": "CHEM 121" };
      for (const s of list) {
        const courses = (s.history || []).map((c) => c.course);
        if (courses.indexOf(own[s.uin]) < 0)
          return s.name + " got " + (courses.join(", ") || "nothing");
      }
      return true;
    """),

    ("a record named only by name is still checked against the student", r"""
      // The UIN check alone skipped an answer with no bannerId, and drew it.
      await openFall101();
      await fetch("/profile-name-only");
      await fetch("/cross-history");
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("the pane to finish", () => !/Loading record/.test(text(rightPane())), 9000);
      if (/MATH 211/.test(text(rightPane()))) return "Jane's record is drawn as John's";
      await waitFor("John's own schedule", () => containing("tr", "PHYS 420", rightPane()).length, 9000);
      return true;
    """),

    ("a record named only by name that stays wrong says so", r"""
      await openFall101();
      await fetch("/profile-name-only");
      await fetch("/cross-history?n=2");
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("the pane to finish", () => !/Loading record/.test(text(rightPane())), 9000);
      const t = text(rightPane());
      if (!/different student's record/.test(t)) return "no error shown: " + t.slice(0, 300);
      if (/MATH 211|Transcript/.test(t)) return "a record was drawn anyway";
      return true;
    """),

    ("a name in another form still fits, and a classmate's doesn't", r"""
      const fits = [["Mary-Jo O'Brien", "O'BRIEN, MARY-JO", true],
                    ["O'Brien, Mary Jo", "O'BRIEN, MARY-JO", true],
                    ["Bill Van Der Berg", "VAN DER BERG, WILLIAM", true],
                    ["JANE A DOE", "DOE, JANE A", true],
                    ["Smith, John", "DOE, JANE A", false],
                    ["Jane Berg", "VAN DER BERG, WILLIAM", false]];
      for (const [answer, raw, want] of fits)
        if (nameFits(answer, { raw: raw }) !== want) return answer + " against " + raw + " gave " + !want;
      return true;
    """),

    ("a record with the right name but somebody else's courses is asked again", r"""
      // Mary-Jo's record has her PHYS 101 in it. The crossed answer is Jane's
      // courses under Mary-Jo's name, which also has PHYS 101, so the class
      // can't tell them apart; it is John's, which hasn't, that the check sees.
      await openFall101();
      await fetch("/cross-grid");
      click($$("img", main()).filter((i) => /Jane A Doe/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("Jane's record", () => /Transcript/.test(text(rightPane())), 9000);
      if (!/MATH 211/.test(text(rightPane()))) return "Jane's own record is missing";
      if (/PHYS 420/.test(text(rightPane()))) return "John's courses are drawn as Jane's";
      if (rightPane().querySelector("[data-bc-doubt]")) return "a warning on a record that checked out";
      return true;
    """),

    ("a record still without the student's own class is shown with a warning", r"""
      await openFall101();
      await fetch("/cross-grid?n=2");
      click($$("img", main()).filter((i) => /Jane A Doe/.test(text(i.parentNode)))[0].parentNode);
      const warn = await waitFor("the warning", () => rightPane().querySelector("[data-bc-doubt]"), 9000);
      if (!/10001/.test(text(warn))) return "the warning reads: " + text(warn);
      // Mary-Jo's record checks out, and doesn't inherit the warning.
      click($$("img", main()).filter((i) => /Mary-Jo/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("Mary-Jo's record", () => /Transcript/.test(text(rightPane())) &&
        /Mary-Jo/.test(text(rightPane()).slice(0, 40)), 9000);
      if (rightPane().querySelector("[data-bc-doubt]")) return "Mary-Jo's record carries Jane's warning";
      // Jane again comes from the cache, and the warning comes with it.
      click($$("img", main()).filter((i) => /Jane A Doe/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("Jane's warning again", () => rightPane().querySelector("[data-bc-doubt]"), 9000);
      return true;
    """),

    ("a roster whose two lists come back in different orders still pairs each student right", r"""
      await booted();
      await fetch("/shuffle-roster");
      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("roster", () => $$("img", main()).length >= 3);
      const card = (re) => $$("img", main()).filter((i) => re.test(text(i.parentNode)))[0].parentNode;
      // Each name keeps its own major, which comes from the detail list.
      if (!/Astrophysics/.test(text(card(/John Smith/)))) return "John: " + text(card(/John Smith/));
      if (!/Mathematics/.test(text(card(/Mary-Jo/)))) return "Mary-Jo: " + text(card(/Mary-Jo/));
      click(card(/Jane A Doe/));
      await waitFor("Jane's record", () => /Transcript/.test(text(rightPane())), 9000);
      if (!/MATH 211/.test(text(rightPane()))) return "Jane's record isn't hers: " + text(rightPane()).slice(0, 300);
      if (rightPane().querySelector("[data-bc-doubt]")) return "a warning on her own record";
      return true;
    """),

    ("the schedule names who teaches each course", r"""
      await openFall101();
      click($$("img", main())[0].parentNode);
      await waitFor("transcript", () => containing("div", "Transcript", rightPane()).length);
      const row = containing("tr", "PHYS 101", rightPane())[0];
      if (!row) return "no PHYS 101 row in the schedule";
      // Primary first, whatever order Banner listed the faculty array in.
      if (!/with Matthew Grau, Adaeze Okafor/.test(text(row)))
        return "the row reads: " + text(row);
      return true;
    """),

    # The course pane is switched off — see the head of src/105-course.js. Off
    # has to mean nothing reaches Banner rather than merely that nothing
    # appears, because it was the requests that were the problem.
    ("the course pane is off, and asks Banner for nothing", r"""
      await openFall101();
      click($$("img", main())[0].parentNode);
      await waitFor("transcript", () => containing("div", "Transcript", rightPane()).length);

      const offered = $$("span", rightPane()).filter((n) => /course detail/.test(n.title || ""));
      if (offered.length) return offered.length + " course codes still offer a click";

      // Click one anyway. Nothing should open, and nothing should be fetched.
      const code = containing("span", "PHYS 101", rightPane())[0];
      if (!code) return "no course code on the record at all";
      click(code);
      await sleep(300);
      if (document.getElementById("bc-course")) return "the course pane opened";

      const hits = await (await fetch("/hits")).json();
      const asked = hits.filter((h) => /^courseDetails\//.test(h) ||
        h === "sectionDetails/getClassDetails" ||
        h === "courseList/courseInfoAndEnrollmentCounts");
      if (asked.length) return "it asked Banner for " + asked.join(", ");
      return true;
    """),

    ("major by term shows a change of major, newest first", r"""
      await openFall101();
      const lines = async () => {
        const head = await waitFor("major by term", () => byText("div", "Major by term", rightPane()));
        const body = head.parentNode.children[1];
        await waitFor("majors to load", () => !/Loading/.test(text(body)));
        return Array.from(body.children).map((n) => Array.from(n.children).map(text).join(" | "));
      };

      // Jane: Biology in Summer 2025, Physics from Spring 2026.
      click($$("img", main())[0].parentNode);
      let got = await lines();
      const want = ["Physics | Spring 2026 – Fall 2026", "Biology | Summer 2025"];
      if (got.join(" / ") !== want.join(" / ")) return "Jane: " + got.join(" / ");

      // John never changed: one run, still shown.
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's pane", () => byText("div", "John Smith", rightPane()));
      got = await lines();
      if (got.join(" / ") !== "Astrophysics | Spring 2026 – Fall 2026") return "John: " + got.join(" / ");
      return true;
    """),

    ("the registrar's GPA comes through a bridge tab on the student host", r"""
      await openFall101();
      click($$("img", main())[0].parentNode);                  // Jane
      const head = await waitFor("the registrar's GPA box", () =>
        rightPane().querySelector("[data-bc-gpa]"));
      const fetchBtn = byText("button", "Fetch", head);
      if (!fetchBtn) return "no Fetch button: " + text(head);

      // Fetch opens the profile tab, and the bookmark run there is the bridge.
      click(fetchBtn);
      await waitFor("Jane's figures, through the bridge", () =>
        /GPA: 3\.42 · 41 hrs/.test(text(rightPane())), 10000);
      const box = rightPane().querySelector("[data-bc-gpa]");
      if (/01234567/.test(text(box))) return "the student's ID is shown as a figure: " + text(box);
      if (byText("button", "Fetch", box)) return "Fetch is still offered beside the figures";
      // The advisor, off the profile page, with the email from their card.
      await waitFor("the advisor", () => /Advisor: Pat Q\. Rivera/.test(text(rightPane())), 10000);
      const mail = $$("a", rightPane()).filter((a) => a.href === "mailto:privera@odu.edu")[0];
      if (!mail) return "no advisor email link: " + text(rightPane()).slice(0, 300);
      // Two lines: overall and its hours, then what it is made of. Its
      // Overall row is not repeated, and transfer credit shows hours without
      // the 0.00 Banner sends for it.
      const lines = Array.from(box.children).map(text);
      if (lines.join("|") !== "GPA: 3.42 · 41 hrs|Institution 3.42 (11 hrs) · Transfer 30 hrs")
        return "GPA laid out as: " + lines.join("|");
      // Above the major, with the facts.
      const facts = Array.from(rightPane().querySelector("[data-bc-facts]").children).map(text);
      const at = (re) => facts.findIndex((t) => re.test(t));
      if (!(at(/^Standing/) < at(/^GPA:/) && at(/^GPA:/) < at(/^Major/)))
        return "the GPA is not between Standing and Major: " + facts.join(" / ");

      // Another student, through the same tab, with no second click.
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's figures", () => /GPA: 2\.87 · 96 hrs/.test(text(rightPane())), 10000);

      const hits = await (await fetch("/hits")).json();
      if (!hits.includes("student:studentProfile/viewGPAHoursList"))
        return "the figures did not come from the student host: " + hits.join(", ");
      return true;
    """),

    ("a GPA column fills itself with the registrar's figure, one student at a time", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = () => $$("th", main()).map((h) => text(h).replace(/[▲▼]\s*$/, "").trim());
      const col = () => {
        const i = heads().indexOf("GPA");
        return i < 0 ? "" : $$("tr", main()).slice(1).map((r) =>
          text(r.children[2].querySelector("b")) + " " + text(r.children[i])).join("|");
      };
      if (heads().indexOf("GPA") > -1) return "GPA is shown before anyone asked for it";
      if (main().querySelector("[data-bc-hostfetch]")) return "Student Self-Service is offered with no column wanting it";
      click(columnsButton());
      const box = await waitFor("GPA in Columns", () => main().querySelector('[data-bc-col="gpa"] input'));
      box.checked = true;
      box.dispatchEvent(new Event("change"));
      click(columnsButton());
      // No estimate from the letter grades, and with no tab connected, an
      // offer to connect one.
      await waitFor("the GPA column", () => heads().indexOf("GPA") > -1);
      if (col() !== "Jane A Doe |Mary-Jo O'Brien |John Smith ") return "before connecting: " + col();
      const conn = main().querySelector("[data-bc-hostfetch]");
      if (text(conn) !== "Connect Student Self-Service") return "the button reads " + text(conn);

      // Connected, it fills in by itself. Mary-Jo has no GPA on file.
      click(conn);
      await waitFor("everyone's registrar GPA", () =>
        col() === "Jane A Doe 3.42|Mary-Jo O'Brien None on file|John Smith 2.87", 12000);
      await waitFor("the button to go", () => !main().querySelector("[data-bc-hostfetch]"));
      // The student host's requests are in the log, apart from this page's.
      click(containing("button", "⚙")[0]);
      await waitFor("the drawer", () => drawer().style.visibility === "visible");
      const log = text(drawer().querySelector("[data-bc-reqlog]"));
      if (!/Student Self-Service, through the Banner Plus tab there: \d+ requests for \d+ answers/.test(log))
        return "the student host isn't in the log: " + log;
      click(containing("button", "×", drawer())[0]);
      const th = byText("th", "GPA", main());
      if (!/registrar/i.test(th.title)) return "heading tooltip: " + th.title;
      click(th);
      await waitFor("sorted, highest first", () =>
        col() === "Jane A Doe 3.42|John Smith 2.87|Mary-Jo O'Brien None on file");
      const hits = await (await fetch("/hits")).json();
      if (hits.filter((h) => h === "student:studentProfile/viewGPAHoursList").length < 1)
        return "not from the student host: " + hits.join(", ");
      return true;
    """),

    ("degrees awarded come off the student's profile, in the pane and a column that fills itself", r"""
      await openFall101();
      const card = (re) => $$("img", main()).filter((i) => re.test(text(i.parentNode)))[0].parentNode;
      click(card(/John Smith/));
      const head = await waitFor("the registrar's GPA box", () => rightPane().querySelector("[data-bc-gpa]"));
      const deg = () => rightPane().querySelector("[data-bc-degrees]");
      if (text(deg())) return "a degree before the bridge: " + text(deg());
      click(byText("button", "Fetch", head));
      await waitFor("John's degree", () => text(deg()) === "Degree: Bachelor of Science, Spring 2026", 10000);
      if (deg().children[0].title !== "Awarded 05/15/2026") return "the date: " + deg().children[0].title;
      // With the facts at the top, above the exit links.
      if (!rightPane().querySelector("[data-bc-facts]").contains(deg())) return "the degree is not with the facts";

      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const heads = () => $$("th", main()).map((h) => text(h).replace(/[▲▼]\s*$/, "").trim());
      const col = () => {
        const i = heads().indexOf("Degree");
        return i < 0 ? "" : $$("tr", main()).slice(1).map((r) =>
          text(r.children[2].querySelector("b")) + ": " + text(r.children[i])).join("|");
      };
      if (heads().indexOf("Degree") > -1) return "Degree is shown before anyone asked for it";
      click(columnsButton());
      const box = await waitFor("Degree in Columns", () => main().querySelector('[data-bc-col="degree"] input'));
      box.checked = true;
      box.dispatchEvent(new Event("change"));
      click(columnsButton());
      // The tab is connected, so the column fills in without a click.
      await waitFor("everyone's", () => col() ===
        "Jane A Doe: None|Mary-Jo O'Brien: None yet · applied: Active(1)|John Smith: Bachelor of Science, Spring 2026", 12000);
      await waitFor("the button to go", () => !main().querySelector("[data-bc-hostfetch]"));

      // Mary-Jo's pane says she has applied.
      click(containing("tr", "Mary-Jo", main())[0]);
      await waitFor("her application", () => deg() && text(deg()) === "Graduation application: Active(1)", 10000);
      return true;
    """),

    ("a testing console moves a regular bridge to testing before asking it anything", r"""
      await booted();
      const row = await waitFor("the testing switch", () =>
        containing("label", "Use the testing version", drawer())[0]);
      const first = app();
      row.querySelector("input").click();
      await waitFor("the testing build", () => app() !== first && /TESTING/.test(text(app().children[0])));
      await openFall101();
      click($$("img", main())[0].parentNode);                  // Jane
      const box = await waitFor("the GPA box", () => byText("button", "Fetch", rightPane()));
      // The student tab Fetch opens has never been told about testing, so the
      // bookmark there runs the regular build, which is told to move.
      click(box);
      await waitFor("Jane's registrar GPA", () => /3\.42/.test(text(rightPane())), 15000);
      const hits = await (await fetch("/hits")).json();
      if (!hits.includes("student:console.js")) return "the regular bridge never ran: " + hits.join(", ");
      if (!hits.includes("student:testing:console.js")) return "the bridge didn't move to testing: " + hits.join(", ");
      return true;
    """),

    ("started on the student host, the bridge opens the console already connected", r"""
      // The stub's student page ran the bookmark first, and that opened this tab.
      if (!window.opener) return "this console wasn't opened by the bridge";
      await openFall101();
      click($$("img", main())[0].parentNode);                  // Jane
      await waitFor("Jane's figures, without Fetch", () =>
        /GPA: 3\.42 · 41 hrs/.test(text(rightPane())), 10000);
      return true;
    """),

    ("clicked anywhere but Banner, it opens a student tab whose bridge opens the console", r"""
      // Clicked on a page that isn't Banner's, the bookmark opened a student
      // tab; clicked there, it was the bridge, and the bridge opened this tab.
      // With no student picked, Banner has no page there for faculty, so the
      // bridge ran on "not available" and has to wake the profile up itself.
      if (!window.opener) return "this console wasn't opened by the bridge";
      await openFall101();
      click($$("img", main())[0].parentNode);                  // Jane
      await waitFor("Jane's figures, without Fetch", () =>
        /GPA: 3\.42 · 41 hrs/.test(text(rightPane())), 10000);
      // And the next student: the profile woken up for Jane knows only Jane.
      click($$("img", main()).filter((i) => /John Smith/.test(text(i.parentNode)))[0].parentNode);
      await waitFor("John's figures", () => /GPA: 2\.87 · 96 hrs/.test(text(rightPane())), 10000);
      // One tab each, and the page it was clicked on left as it was, in a tab
      // of its own: the opener of the tab that opened this one.
      const first = window.opener.opener;
      if (!first || first.closed) return "the page it was clicked on was replaced";
      const navs = await (await fetch("/navs")).json();
      const want = ["other:/elsewhere", "studentssb:/StudentSelfService/ssb/studentProfile",
                    "studentssb:/StudentSelfService/classListApp/classListPage",
                    "facultyssb:/FacultySelfService/ssb/classListApp/classListPage"];
      if (navs.join(" ") !== want.join(" ")) return "pages loaded: " + navs.join(", ");
      return true;
    """),

    ("a bridge clicked on its own finds the console already open", r"""
      // Run again in a tab the bridge opened, this check has failed already.
      if (window.opener) return "the bridge opened a console of its own instead of finding this one";
      await openFall101();
      click($$("img", main())[0].parentNode);                  // Jane
      const head = await waitFor("the registrar's GPA box", () =>
        rightPane().querySelector("[data-bc-gpa]"));
      if (!byText("button", "Fetch", head)) return "connected before any bridge ran";

      // A student tab opened by hand: no opener, and nothing linking it to
      // this one, so only the hub can bring them together.
      window.open(location.origin.replace("facultyssb.", "studentssb.") +
                  "/StudentSelfService/ssb/studentProfile", "_blank", "noopener");
      await waitFor("Jane's figures, without Fetch", () =>
        /GPA: 3\.42 · 41 hrs/.test(text(rightPane())), 10000);

      // Having found this console, it opened no other. A bridge decides within
      // a few seconds of starting, so wait those out before counting.
      await sleep(2500);
      const navs = await (await fetch("/navs")).json();
      const consoles = navs.filter((n) => /^facultyssb:/.test(n));
      if (consoles.length !== 1) return "Faculty Self-Service was opened " + consoles.length + " times";
      return true;
    """),

    ("a console clicked on its own finds the bridge already open", r"""
      // First run in the tab the bridge opened, which is linked to it. Open
      // another console that nothing links to, and let that one report.
      if (!/[?&]unlinked/.test(location.search)) {
        window.open(location.pathname + "?unlinked", "_blank", "noopener");
        return new Promise(() => {});
      }
      if (window.opener) return "the second console has an opener after all";
      await openFall101();
      click($$("img", main())[0].parentNode);                  // Jane
      await waitFor("Jane's figures, without Fetch", () =>
        /GPA: 3\.42 · 41 hrs/.test(text(rightPane())), 10000);
      return true;
    """),

    ("the bridge answers nobody but the console", r"""
      await booted();
      const report = new Promise((res) => addEventListener("message", (ev) => {
        if (ev.data && ev.data.otherPage) res(ev.data);
      }));
      window.open(location.origin.replace("facultyssb.", "other.") + "/other");
      // The other page runs in a background tab, where its timers are slowed.
      const r = await Promise.race([report, sleep(25000).then(() => null)]);
      if (!r) return "the other page never reported back";
      const hits = await (await fetch("/hits")).json();
      if (!hits.includes("student:console.js"))
        return "the bridge never loaded there, so this proved nothing";
      if (r.hellos) return "the bridge said hello to a page that isn't Banner Plus";
      if (r.answers) return "the bridge answered somebody else's page " + r.answers + " times";
      if (r.heard) return "the hub handed somebody else's page " + r.heard + " messages";
      if (hits.some((h) => /viewGPAHoursList/.test(h)))
        return "the bridge asked Banner on somebody else's behalf";
      return true;
    """),

    ("the two exit links sit above the record, not below it", r"""
      await openFall101();
      click($$("img", main())[0].parentNode);
      await waitFor("transcript", () => containing("div", "Transcript", rightPane()).length);
      const kids = Array.from(rightPane().children);
      const at = (re) => kids.findIndex((n) => re.test(text(n)));
      const links = at(/Banner profile/);
      if (links < 0) return "no Banner profile button";
      if (!/Semester Planner/.test(text(kids[links]))) return "the planner button is elsewhere";
      // Directly under the photograph and facts, and above everything else.
      if (!/UIN: 01234567/.test(text(kids[links - 1])))
        return "not directly under the facts, but under: " + text(kids[links - 1]).slice(0, 60);
      for (const [what, re] of [["this term", /This term/], ["the transcript", /Transcript/]])
        if (at(re) < links) return what + " comes before the links";
      // The GPA is with the facts, above the links.
      if (!kids[links - 1].querySelector("[data-bc-gpa]")) return "the GPA is not with the facts";
      return true;
    """),

    ("a grade Banner sends as NOACCESS is shown as no grade", r"""
      await openFall101();
      // The stub sends NOACCESS for every grade not given yet, as Banner does:
      // Jane's and Mary-Jo's PHYS 101 finals, and John's PHYS 420.
      click(byText("button", "Table", main()));
      await waitFor("the Grade column", () => $$("th", main()).some((t) => /^Grade/.test(text(t))));
      await waitFor("the grade panel", () => rightPane().querySelector("[data-bc-gradesub]"));
      if (/NO ?ACC?ESS/i.test(text(main()))) return "the table shows it: " + text(main()).slice(0, 300);
      if (/NO ?ACC?ESS/i.test(text(rightPane()))) return "the grade panel shows it";
      click(containing("tr", "John Smith", main())[0]);
      await waitFor("John's record", () => containing("tr", "PHYS 420", rightPane()).length);
      await waitFor("his transcript", () => containing("div", "Transcript", rightPane()).length);
      if (/NO ?ACC?ESS/i.test(text(rightPane()))) return "the pane shows it: " + text(rightPane()).slice(0, 400);
      return true;
    """),

    ("confidential students are flagged", r"""
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const row = containing("tr", "John Smith", main())[0];
      if (!row) return "John Smith not in the table";
      if (!/\bC\b/.test(text(row.children[2]))) return "no confidential mark";
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("scheduling: heatmap, and hovering names who is free", r"""
      await openFall101();
      click(byText("button", "Scheduling", main()));
      await waitFor("heatmap", () => rightPane().querySelector("table"));
      await waitFor("counts", () => /have scheduled classes/.test(text(rightPane())));
      if (!/3 of 3 have scheduled classes/.test(text(rightPane())))
        return "wrong count: " + text(rightPane()).slice(0, 120);
      const cells = $$("td > div", rightPane());
      if (cells.length < 100) return "only " + cells.length + " slots";
      // Mon 9:00-9:30 — two of the three are in PHYS 101 then.
      const rows = $$("tr", rightPane());
      const nine = rows.filter((r) => /^9am/.test(text(r.children[0])))[0];
      if (!nine) return "no 9am row";
      const cell = nine.children[1].firstElementChild;
      cell.dispatchEvent(new MouseEvent("mouseenter", { bubbles: true }));
      await sleep(60);
      const panel = text(rightPane());
      if (!/Mon 9am/.test(panel)) return "hover panel did not update";
      if (!/In class/.test(panel)) return "no 'In class' list";
      if (!/Jane A Doe/.test(panel)) return "Jane should be in class at 9 on Monday";
      if (!/1 of 3 free/.test(panel)) return "wrong free count: " + panel.slice(0, 200);
      return true;
    """),

    ("panes share width, and the divider drags", r"""
      await openFall101();
      click($$("img", main())[0].parentNode);
      await waitFor("pane", () => rightPane().style.display === "block");
      const gut = app().children[2].children[2];
      if (gut.style.display !== "block") return "divider is hidden";
      const mainW = main().getBoundingClientRect().width;
      const rightW = rightPane().getBoundingClientRect().width;
      const bodyW = app().children[2].getBoundingClientRect().width;
      if (rightW < 100) return "right pane has no width";
      if (mainW + rightW > bodyW) return "panes overlap: " + mainW + "+" + rightW + ">" + bodyW;
      const before = rightPane().getBoundingClientRect().width;
      gut.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: 800 }));
      document.dispatchEvent(new MouseEvent("mousemove", { bubbles: true, clientX: 700 }));
      document.dispatchEvent(new MouseEvent("mouseup", { bubbles: true }));
      const after = rightPane().getBoundingClientRect().width;
      if (Math.abs((after - before) - 100) > 4)
        return "drag moved it " + (after - before) + "px, expected ~100";
      return true;
    """),

    ("settings drawer opens, and Escape closes it", r"""
      const gear = containing("button", "⚙")[0];
      if (!gear) return "no gear button";
      click(gear);
      await sleep(300);
      if (drawer().style.visibility !== "visible") return "drawer did not open";
      const d = text(drawer());
      if (!/Show every term/.test(d)) return "no term setting";
      if (/empty/i.test(d)) return "the empty-section toggle belongs in the sidebar now";
      if (!/Reset table column widths/.test(d)) return "no width reset";
      /* The link home is worked out from where console.js was loaded, so under
         test it points at the stub's stand-in for Pages — which is the whole
         point: a fork's copy points at the fork's page, not at mine. */
      const src = document.querySelector('script[src*="/console.js"]').src;
      const home = drawer().querySelector('a[href="' + src.replace(/[^/]*$/, "") + '"]');
      if (!home) return "no link to the product page: " +
        $$("a", drawer()).map((a) => a.href).join("|");
      if (!/What it does/.test(text(home))) return "the link says: " + text(home);
      if (/CSV/.test(d)) return "the removed CSV export is back";

      // Faces per row: defaults to 5, moves, and remembers.
      const range = drawer().querySelector('input[type="range"]');
      if (!range) return "no faces-per-row slider";
      if (range.value !== "5") return "slider defaults to " + range.value + ", expected 5";
      if (!/Faces per row/.test(d)) return "slider is unlabelled";
      range.value = "8";
      range.dispatchEvent(new Event("input", { bubbles: true }));
      await sleep(30);
      // The label row sits directly above the input; its text ends in the
      // readout. Not the whole row — textContent runs the tick marks together
      // with it, so "8" would match the "8" hiding inside "2" and "10".
      const head = text(range.previousElementSibling);
      if (!/Faces per row8$/.test(head)) return "the readout says: " + head;
      if (localStorage.getItem("banner_console_cols") !== "8")
        return "not persisted: " + localStorage.getItem("banner_console_cols");
      document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
      await sleep(300);
      if (drawer().style.visibility !== "hidden") return "Escape did not close it";
      return true;
    """),

    ("groups: create empty, add by name, open", r"""
      await makeGroup("Research group");
      await waitFor("the empty-group message", () => /is empty/.test(status()));
      if (!/This group is empty/.test(text(main()))) return "no empty-group hint";

      // Reopen it and add someone by surname.
      click(containing("button", "✎", side())[0]);
      await waitFor("editor", () => byText("div", "Edit group"));
      const card2 = byText("div", "Edit group").parentNode;
      const search = $$("input", card2)[1];
      search.value = "Nguyen";
      search.dispatchEvent(new Event("input", { bubbles: true }));
      await waitFor("search results", () => containing("div", "01234570", card2).length, 9000);
      click(containing("div", "01234570", card2).pop());
      await waitFor("member row", () => /Members \(1\)/.test(text(card2)));
      click(byText("button", "Save", card2));
      await waitFor("roster", () => $$("img", main()).length >= 1, 9000);
      if (!/Linh Nguyen/.test(text(main()))) return "group roster: " + text(main()).slice(0, 200);
      // A pasted student has no CRN, so this exercises the CRN-free endpoints.
      // The major arrives after the photos, so it is waited for, not read.
      await waitFor("the major for a group member", () => /Chemistry/.test(text(main())), 9000)
        .catch(() => null);
      if (!/Chemistry/.test(text(main()))) return "major not filled in for a group member";
      return true;
    """),

    ("one New group button, and it says what it would build", r"""
      await openFall101();
      const btns = () => containing("button", "New group", side());
      if (btns().length !== 1) return btns().length + " new-group buttons: " +
        btns().map(text).join(" | ");
      const btn = () => btns()[0];
      // Nothing gathered: the plain one.
      if (text(btn()) !== "+ New group") return "with nothing ticked it says: " + text(btn());

      // A roster selection.
      const cards = $$("img", main()).map((i) => i.parentNode);
      const tickOf = (c) => Array.from(c.children).filter((n) => n.title === "Select")[0];
      click(tickOf(cards[0]));
      click(tickOf(cards[1]));
      await sleep(60);
      if (!/2 selected/.test(text(btn()))) return "after ticking two it says: " + text(btn());

      click(btn());
      await waitFor("the editor", () => byText("div", "New group from 2 students"));
      const card = byText("div", "New group from 2 students").parentNode;
      if (!/Members \(2\)/.test(text(card))) return "members: " + text(card).slice(0, 200);
      if (!/Jane A Doe/.test(text(card))) return "the ticked students are not in it";
      $$("input", card)[0].value = "Lab crew";
      click(byText("button", "Create group", card));

      await waitFor("the group", () => groupRows().length >= 1);
      if (!/Lab crew/.test(text(groupRows()[0]))) return "sidebar: " + text(groupRows()[0]);
      if (!/2 students/.test(text(groupRows()[0]))) return "count: " + text(groupRows()[0]);
      await waitFor("its roster", () => $$("img", main()).length === 2, 9000);
      return true;
    """),

    ("shift-click shows two classes as one roster, without duplicates", r"""
      await booted();
      await waitFor("both classes", () => sectionRows().length >= 2);
      // The class rows no longer carry tick boxes; the view is the selection.
      if (sectionRows().some((r) => r.querySelector('input[type="checkbox"]')))
        return "a class row still has a tick box";
      click(sectionRows()[0]);
      await waitFor("PHYS 101", () => $$("img", main()).length === 3);
      shiftClick(sectionRows()[1]);
      // 3 in PHYS 101 and 2 in PHYS 226, one of them in both.
      await waitFor("both rosters", () => $$("img", main()).length === 4, 9000);
      if (!byText("div", "PHYS 101-1 + PHYS 226-1", main()))
        return "heading: " + text(main()).slice(0, 120);
      for (const who of ["Jane A Doe", "John Smith", "Mary-Jo O'Brien", "Linh Nguyen"])
        if (text(main()).indexOf(who) < 0) return "missing " + who;
      if (!sectionRows().slice(0, 2).every(highlighted)) return "both rows should be highlighted";
      await waitFor("the overlap in the status", () => /1 in more than one/.test(status()), 9000);

      // The table says which class each student came from.
      click(byText("button", "Table", main()));
      await waitFor("the table", () => $$("tr", main()).length >= 5);
      if (!containing("th", "In", main()).filter((th) => /^In/.test(text(th))).length)
        return "no In column";
      const john = $$("tr", main()).filter((r) => /John Smith/.test(text(r)))[0];
      if (!/PHYS 101-1, PHYS 226-1/.test(text(john))) return "John's row: " + text(john);
      click(byText("button", "Photos", main()));

      // Shift-click again takes it out.
      shiftClick(sectionRows()[1]);
      await waitFor("PHYS 101 alone", () => $$("img", main()).length === 3 &&
        byText("div", "PHYS 101-1", main()), 9000);
      if (highlighted(sectionRows()[1])) return "PHYS 226 still highlighted";
      // And the last one stays: there is nothing to show without it.
      shiftClick(sectionRows()[0]);
      await sleep(150);
      if ($$("img", main()).length !== 3) return "shift-clicking the only class emptied the view";
      return true;
    """),

    ("a group from everyone in a view of several", r"""
      await booted();
      await waitFor("both classes", () => sectionRows().length >= 2);
      const btn = () => containing("button", "New group", side())[0];
      click(sectionRows()[0]);
      await waitFor("PHYS 101", () => $$("img", main()).length === 3);
      // One class alone does not offer itself as a group.
      if (text(btn()) !== "+ New group") return "with one class open it says: " + text(btn());
      shiftClick(sectionRows()[1]);
      await waitFor("both rosters", () => $$("img", main()).length === 4, 9000);
      await waitFor("the button", () => text(btn()) === "+ New group from these 4");

      click(btn());
      await waitFor("the editor", () => byText("div", "New group from 4 students"));
      const card = byText("div", "New group from 4 students").parentNode;
      if (!/Members \(4\)/.test(text(card))) return "members: " + text(card).slice(0, 240);
      // Named after what it was built from, and editable before saving.
      if ($$("input", card)[0].value !== "PHYS 101-1 + PHYS 226-1")
        return "suggested name: " + $$("input", card)[0].value;
      click(byText("button", "Create group", card));
      await waitFor("the group", () => groupRows().length >= 1);
      if (!/4 students/.test(text(groupRows()[0]))) return "count: " + text(groupRows()[0]);
      return true;
    """),

    ("a class and a group in one view", r"""
      await makeGroup("Outsiders");
      // Linh is in none of PHYS 101's roster; she joins the view through the group.
      click(groupRows()[0].querySelector('button[title="Edit group"]'));
      await waitFor("the editor", () => byText("div", "Edit group"));
      const card = byText("div", "Edit group").parentNode;
      $$("input", card)[2].value = "01234570";
      click(byText("button", "Add", card));
      click(byText("button", "Save", card));
      await waitFor("the group with Linh", () => $$("img", main()).length === 1 &&
        /Linh Nguyen/.test(text(main())), 9000);

      click(sectionRows().filter((r) => /PHYS 101/.test(text(r)))[0]);
      await waitFor("PHYS 101", () => $$("img", main()).length === 3);
      shiftClick(groupRows()[0].children[0]);
      await waitFor("four", () => $$("img", main()).length === 4, 9000);
      if (!/Linh Nguyen/.test(text(main()))) return "Linh is not in the view";
      if (!highlighted(groupRows()[0])) return "the group is not highlighted";

      // Deleting a group in the view takes it out of the view.
      const realConfirm = window.confirm;
      window.confirm = () => true;
      try { click(groupRows()[0].querySelector('button[title="Delete group"]')); }
      finally { window.confirm = realConfirm; }
      await waitFor("PHYS 101 alone", () => $$("img", main()).length === 3 &&
        !groupRows().length, 9000);
      return true;
    """),

    ("changing the term keeps the class and the student open, in the new term", r"""
      await openFall101();
      const jane = $$("img", main()).map((i) => i.parentNode)
        .filter((c) => /Jane/.test(text(c)))[0];
      click(jane);
      await waitFor("Jane's record", () => /This term/.test(text(rightPane())), 9000);
      if (/Not registered this term/.test(text(rightPane()))) return "Jane has no Fall classes";
      const sel = app().querySelector("select");
      sel.value = "202620";
      sel.dispatchEvent(new Event("change"));
      // PHYS 101 in the spring has Jane and one other, not the fall's three.
      await waitFor("the spring roster", () => $$("img", main()).length === 2, 9000);
      await waitFor("Jane's spring record", () =>
        text(rightPane()).indexOf("Jane") === 0 &&
        /Not registered this term/.test(text(rightPane())), 9000);
      if (/not taught/.test(status())) return "status: " + status();
      return true;
    """),

    ("a class not taught in the new term stays open in its own", r"""
      await booted();
      click(sectionRows().filter((r) => /PHYS 226/.test(text(r)))[0]);
      await waitFor("roster", () => $$("img", main()).length === 2);
      const sel = app().querySelector("select");
      sel.value = "202620";
      sel.dispatchEvent(new Event("change"));
      await waitFor("the note", () =>
        /PHYS 226-1 not taught in Spring 2027; still showing Fall 2026/.test(status()), 9000);
      if ($$("img", main()).length !== 2) return "the roster went: " + text(main()).slice(0, 120);
      return true;
    """),

    ("changing the term keeps a group open", r"""
      await makeGroup("Term group");
      await waitFor("the empty-group message", () => /is empty/.test(status()));
      const sel = app().querySelector("select");
      sel.value = "202620";
      sel.dispatchEvent(new Event("change"));
      await waitFor("the spring classes", () =>
        sectionRows().some((r) => /21001/.test(text(r))), 9000);
      await waitFor("the group again", () => /is empty/.test(status()) &&
        /This group is empty/.test(text(main())), 9000);
      return true;
    """),

    ("dropping students on New group opens it with them in it", r"""
      await openFall101();
      const target = byText("button", "+ New group", side());
      if (!target) return "no new-group button to drop on";
      // The whole card is the handle now, not just the photograph.
      const cardEl = $$("img", main())[0].parentNode;
      if (cardEl.draggable !== true) return "the roster card is not draggable";
      const dt = new DataTransfer();
      cardEl.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      target.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: dt }));
      cardEl.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
      await waitFor("the editor", () => byText("div", "New group from 1 student"));
      const card = byText("div", "New group from 1 student").parentNode;
      if (!/Members \(1\)/.test(text(card))) return "members: " + text(card).slice(0, 200);
      if (!/01234567/.test(text(card))) return "the dropped student is not in it";
      return true;
    """),

    ("dragging a student onto a group adds them", r"""
      await makeGroup("Drop target");
      await openFall101();
      // The photo pass ends by writing the status line, which would replace
      // the "added to" message if it landed after the drop.
      await waitFor("the photos to finish", () => /^\d+ students/.test(status()), 9000);
      const img = $$("img", main())[0];
      const dt = new DataTransfer();
      img.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      const grp = groupRows()[0];
      grp.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      grp.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: dt }));
      img.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
      await waitFor("the drop to be reported", () => /added to Drop target/.test(status()))
        .catch(() => null);
      if (!/added to Drop target/.test(status())) return "status says: " + status();
      if (!/1 students/.test(text(groupRows()[0]))) return "group shows " + text(groupRows()[0]);
      return true;
    """),

    ("table view: dragging a selected row carries the selection to a group", r"""
      await makeGroup("Row target");
      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      const rows = () => $$("tr", main()).slice(1);
      // Nothing selected: every row sweeps, so none of them is a handle.
      if (rows().some((r) => r.draggable)) return "an unselected row is draggable";
      for (const r of rows().slice(0, 2)) click(r.querySelector('input[type="checkbox"]'));
      if (!rows()[0].draggable || !rows()[1].draggable) return "a selected row is not draggable";
      if (rows()[2].draggable) return "the unselected row became draggable";
      // From the name, not the thumbnail: anywhere on the row is the handle.
      const from = rows()[1].children[2];
      const dt = new DataTransfer();
      from.dispatchEvent(new DragEvent("dragstart", { bubbles: true, dataTransfer: dt }));
      const grp = groupRows()[0];
      grp.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      grp.dispatchEvent(new DragEvent("drop", { bubbles: true, dataTransfer: dt }));
      from.dispatchEvent(new DragEvent("dragend", { bubbles: true, dataTransfer: dt }));
      await waitFor("the group to fill", () => /2 students/.test(text(groupRows()[0])));
      if (!/added to Row target/.test(status())) return "status says: " + status();
      click(byText("button", "Photos", main()));
      return true;
    """),

    ("the planner link carries the whole record in its fragment", r"""
      await openFall101();
      const s = S.students.filter((x) => x.uin === "01234567")[0];
      await hydrate([s], curTerm());
      const url = plannerLink(s);

      if (url.indexOf("semester-planner") < 0) return "not the planner: " + url.slice(0, 80);
      const [base, frag] = url.split("#");
      if (base.indexOf("?") > -1) return "the payload leaked into the query string";
      if (!/^import=[A-Za-z0-9_-]+$/.test(frag))
        return "fragment is not base64url: " + frag.slice(0, 60);

      // Decode it the way the planner will have to.
      const b64 = frag.slice("import=".length).replace(/-/g, "+").replace(/_/g, "/");
      const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
      const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
      const p = JSON.parse(new TextDecoder().decode(bytes));

      if (p.v !== 1 || p.source !== "banner-plus") return "bad envelope: " + JSON.stringify(p).slice(0, 80);
      if (p.student.uin !== "01234567") return "uin is " + p.student.uin;
      if (p.student.firstName !== "Jane A" || p.student.lastName !== "Doe")
        return "name split wrong: " + p.student.firstName + " | " + p.student.lastName;
      if (p.student.admitTerm.season !== "fall" || p.student.admitTerm.year !== 2024)
        return "admit term: " + JSON.stringify(p.student.admitTerm);
      if (p.student.majors.join() !== "Physics") return "majors: " + p.student.majors.join();

      // Oldest first, and calendar years — the stub's Spring 2026 is coded
      // 202520, so reading the code as a calendar year would say 2025.
      const got = p.terms.map((t) => t.season + " " + t.year).join(" | ");
      if (got !== "summer 2025 | spring 2026 | fall 2026")
        return "terms are: " + got;

      const fall = p.terms[2];
      if (fall.courses.length !== 1) return fall.courses.length + " courses in Fall 2026";
      const c = fall.courses[0];
      if (c.code !== "PHYS 101") return "code is " + c.code;
      if (c.credits !== 4) return "credits is " + JSON.stringify(c.credits) + ", want the number 4";
      if (c.status !== "in-progress") return "status is " + c.status;
      if ("grade" in c) return "an ungraded course carries a grade key";

      const past = p.terms[0].courses[0];
      if (past.grade !== "B+" || past.status !== "completed")
        return "completed course: " + JSON.stringify(past);

      // A transcript has to fit in a URL.
      if (url.length > 8000) return "link is " + url.length + " chars for 3 courses";
      return true;
    """),

    ("export saves the students shown as a CSV of UINs and names, and a group takes it back", r"""
      await openFall101();
      // The photo pass ends by writing the status line, which would replace
      // the "Exported" message if it landed after the export.
      await waitFor("the photos to finish", () => /^\d+ students/.test(status()), 9000);
      // The download itself is stopped: the check reads what would be saved.
      let blob = null, name = null;
      const make = URL.createObjectURL.bind(URL);
      URL.createObjectURL = (b) => { blob = b; return make(b); };
      document.addEventListener("click", (ev) => {
        const a = ev.target.closest && ev.target.closest("a[download]");
        if (a) { name = a.getAttribute("download"); ev.preventDefault(); }
      }, true);
      const save = async () => {
        blob = name = null;
        click(main().querySelector('button[aria-label="Export class list"]'));
        await waitFor("the file", () => blob && name);
        return (await blob.text()).replace(/^\ufeff/, "");
      };

      const all = await save();
      if (name !== "PHYS 101-1 Fall 2026.csv") return "file name: " + name;
      if (!/text\/csv/.test(blob.type)) return "type: " + blob.type;
      if (all !== "UIN,Name\r\n01234567,Jane A Doe\r\n01234568,John Smith\r\n01234569,Mary-Jo O'Brien\r\n")
        return "everyone shown: " + JSON.stringify(all);
      if (!/Exported 3 students/.test(status())) return "status: " + status();

      // In the order on screen: the table, sorted the other way.
      click(byText("button", "Table", main()));
      await waitFor("table", () => main().querySelector("table"));
      click(byText("th", "Name ▲", main()));
      await waitFor("the sort", () => byText("th", "Name ▼", main()));
      const sorted = await save();
      if (sorted.split("\r\n")[1] !== "01234568,John Smith") return "not in the order shown: " + JSON.stringify(sorted);

      // A selection narrows it, as it does the printouts.
      const row = $$("tr", main()).filter((r) => /Mary-Jo/.test(text(r)))[0];
      click(row.querySelector('input[type="checkbox"]'));
      await waitFor("one selected", () => /1 selected/.test(text(main())));
      const one = await save();
      if (one !== "UIN,Name\r\n01234569,Mary-Jo O'Brien\r\n") return "the selection: " + JSON.stringify(one);

      // The file pasted whole into a group: three members, and no word of the
      // heading or the names among them.
      click(byText("button", "Clear", main()));
      click(byText("button", "+ New group", side()));
      await waitFor("the group editor", () => byText("div", "New group"));
      const card = byText("div", "New group").parentNode;
      const paste = $$("input", card).filter((i) => /01234567/.test(i.placeholder))[0];
      paste.value = all.replace(/\r\n/g, " ");
      click(byText("button", "Add", card));
      await waitFor("the members", () => /Members \(\d+\)/.test(text(card)));
      if (!/Members \(3\)/.test(text(card))) return "members after pasting the file: " + text(card).slice(0, 200);
      return true;
    """),

    ("a name that a spreadsheet would run as a formula is exported as text", r"""
      await booted();
      const csv = classListCSV([{ uin: "01234567", name: "=HYPERLINK(\"x\")" },
                                { uin: "01234568", name: "Smith, John \"JJ\"" }]);
      const rows = csv.split("\r\n");
      if (rows[1] !== "01234567,\"'=HYPERLINK(\"\"x\"\")\"") return "formula: " + rows[1];
      if (rows[2] !== "01234568,\"Smith, John \"\"JJ\"\"\"") return "quoting: " + rows[2];
      if (classListFileName("PHYS 101/102: lab", "Fall 2026", "multi") !== "PHYS 101-102- lab Fall 2026.csv")
        return "file name: " + classListFileName("PHYS 101/102: lab", "Fall 2026", "multi");
      if (classListFileName("Research group", "Fall 2026", "group") !== "Research group.csv")
        return "a group's file is named for a term";
      return true;
    """),

    ("a class list dropped on the console opens a new group with its students", r"""
      await openFall101();
      // The photo pass ends by writing the status line, over anything a drop said.
      await waitFor("the photos to finish", () => /^\d+ students/.test(status()), 9000);
      // A department's list rather than our own: its headings, its order, a
      // semicolon for a comma, and a UIN that Excel has taken the zero off.
      const list = "Last Name;First Name;Student ID;Major\r\n" +
                   "NGUYEN;LINH;1234570;Chemistry\r\nDoe;Jane A;01234567;Physics\r\n";
      const dt = fileDrag("Lab group.csv", list);
      const hint = () => app().querySelector("[data-bc-filehint]");
      const hold = () => {
        const ev = new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt });
        main().dispatchEvent(ev);
        return ev.defaultPrevented;
      };

      // Over the roster, nowhere near the sidebar: the whole console takes it.
      if (!hold()) return "the drag was not accepted, so the browser would open the file instead";
      if (!hint() || !/make a group/.test(text(hint()))) return "nothing says what a drop would do";
      main().dispatchEvent(new DragEvent("dragleave", { bubbles: true }));
      if (hint()) return "the hint stayed after the drag left";
      hold();
      const drop = new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt });
      main().dispatchEvent(drop);
      if (!drop.defaultPrevented) return "the drop was left to the browser";
      if (hint()) return "the hint outlived the drop";

      // The editor, not a saved group: named for the file, the students in it.
      await waitFor("the editor", () => byText("div", "New group from 2 students"));
      const card = byText("div", "New group from 2 students").parentNode;
      if ($$("input", card)[0].value !== "Lab group") return "named: " + $$("input", card)[0].value;
      const rows = $$("tr", card).map(text).join("|");
      if (rows !== "Linh Nguyen01234570×|Jane A Doe01234567×") return "members: " + rows;
      if (!/^2 students in Lab group\.csv, leading zeros put back on 1$/.test(status()))
        return "status: " + status();
      if (groupRows().length) return "the group was saved before anyone looked at it";

      click(byText("button", "Create group", card));
      await waitFor("the group in the sidebar", () =>
        groupRows().length === 1 && /Lab group2 students/.test(text(groupRows()[0])));
      await waitFor("its roster", () =>
        /Linh Nguyen/.test(text(main())) && /Jane A Doe/.test(text(main())), 9000);
      return true;
    """),

    ("a class list dropped on a group or its editor adds to it, and what is no list is turned away", r"""
      await makeGroup("Advisees");
      await waitFor("the empty-group message", () => /is empty/.test(status()));
      const modal = () => app().querySelector("[data-bc-modal]");
      const hint = () => app().querySelector("[data-bc-filehint]");

      // Turned away, each with its reason: a workbook, a picture, a list of nobody.
      dropFile(groupRows()[0], "Advisees.xlsx", "PK 01234567",
               "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
      await waitFor("the workbook to be refused", () => /Advisees\.xlsx is a spreadsheet file\. Save it as CSV/.test(status()));
      if (!dropFile(main(), "roster.png", "01234567", "image/png")) return "a picture was left to the browser to open";
      await waitFor("the picture to be refused", () => /roster\.png is not a class list/.test(status()));
      dropFile(main(), "notes.csv", "Name,Major\nJane Doe,Physics\n");
      await waitFor("the list of nobody to be refused", () => /No UINs found in notes\.csv/.test(status()));
      if (modal()) return "a refused file opened the editor";

      // A drag that began on the page is no file from the desktop, whatever
      // it says it carries: Chrome says "Files" of a dragged photograph.
      document.body.dispatchEvent(new DragEvent("dragstart", { bubbles: true }));
      const inPage = new DragEvent("dragover", { bubbles: true, cancelable: true,
                                                 dataTransfer: fileDrag("x.csv", "01234567") });
      main().dispatchEvent(inPage);
      if (inPage.defaultPrevented || hint()) return "a drag from the page was taken for a file";
      document.body.dispatchEvent(new DragEvent("dragend", { bubbles: true }));

      // On the group: its editor opens with the file's students added.
      const dt = fileDrag("more.csv", "UIN,Name\r\n01234567,Jane A Doe\r\n01234568,John Smith\r\n");
      groupRows()[0].dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt }));
      if (!hint() || !/add these students to Advisees/.test(text(hint()))) return "hint over a group: " + text(hint());
      groupRows()[0].dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: dt }));
      const card = (await waitFor("the group's editor", () => byText("div", "Edit group"))).parentNode;
      await waitFor("the two from the file", () => /Members \(2\)/.test(text(card)));
      if (!/^2 students in more\.csv: 2 added$/.test(status())) return "status: " + status();
      if (!/0 students/.test(text(groupRows()[0]))) return "the group changed before Save";

      // With the editor open, a drop anywhere adds to the list in it, once each.
      const again = fileDrag("again.csv", "01234567\n01234569\n");
      main().dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: again }));
      if (!/group being edited/.test(text(hint()))) return "hint over an open editor: " + text(hint());
      main().dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: again }));
      await waitFor("the third", () => /Members \(3\)/.test(text(card)));
      if (!/^2 students in again\.csv: 1 added$/.test(status())) return "status: " + status();
      if ($$("[data-bc-modal]").length !== 1) return "a second editor opened over the first";

      click(byText("button", "Save", card));
      await waitFor("the group saved", () => /3 students/.test(text(groupRows()[0])));
      return true;
    """),

    ("a class list is read whatever its headings, order and separator", r"""
      await booted();
      const read = (t) => parseClassList(t).map((m) => m.uin + "=" + m.name).join("|");
      const want = (what, got, expected) => got === expected ? null : what + ": " + got;
      const wrong =
        // What Export wrote comes back as it went out, the guard on a formula taken off.
        want("our own file", read("﻿" + classListCSV([{ uin: "01234567", name: "Jane A Doe" },
          { uin: "01234568", name: "=SUM(A1)" }, { uin: "01234569", name: "Mary-Jo O'Brien" }])),
          "01234567=Jane A Doe|01234568==SUM(A1)|01234569=Mary-Jo O'Brien") ||
        // Banner's capitals are set as the roster sets them; typed ones are kept.
        want("quoted names", read('Name,UIN\n"DOE, JANE A",01234567\n"McDonald, Ian",01234568\n'),
          "01234567=Jane A Doe|01234568=Ian McDonald") ||
        want("first and last", read("Last Name;First Name;Student ID\nSMITH;JOHN;01234568\n"),
          "01234568=John Smith") ||
        // No headings: the IDs are the column of different ones, not the row
        // numbers or the CRN, and nothing is guessed to be a name.
        want("no headings", read("1,10001,01234567,Physics\n2,10001,01234568,Astrophysics\n"),
          "01234567=|01234568=") ||
        want("two columns", read("Jane Doe\t01234567\nJohn Smith\t01234568\n"),
          "01234567=Jane Doe|01234568=John Smith") ||
        want("two columns, the other no name", read("01234567,jd@example.edu\n01234568,3.5\n"),
          "01234567=|01234568=") ||
        want("a heading we do not know beside one we do", read("Student No.,Name,Major\n01234567,Jane Doe,Physics\n"),
          "01234567=Jane Doe") ||
        want("ID and UIN", read("ID,UIN\n1,01234567\n2,01234568\n"), "01234567=|01234568=") ||
        // ="01234567", which is how a UIN is kept as text there; quoted for the file.
        want("Excel's text formula", read('"=' + '""01234567""' + '",Jane Doe\n'), "01234567=Jane Doe") ||
        want("a line of UINs", read("01234567 01234568\n"), "01234567=|01234568=") ||
        want("the same student twice", read("UIN\n01234567\n1234567\n"), "01234567=") ||
        want("a name in the wrong encoding", read("UIN,Name\n01234567,Ren�e Doe\n"), "01234567=") ||
        want("no IDs", read("Name,Major\nJane Doe,Physics\n"), "") ||
        want("nothing", read(""), "");
      if (wrong) return wrong;

      // Leading zeros go back on by the width the console's own UINs have,
      // and are left alone when it has none to go by.
      if (uinWidth(["01234567", "01234568", "1234", "A0012345"]) !== 8 || uinWidth([]) !== 0)
        return "width: " + uinWidth(["01234567", "01234568", "1234", "A0012345"]) + ", " + uinWidth([]);
      const list = parseClassList("UIN\n1234567\n01234568\nA0012345\n");
      if (padUINs(list, 0) !== 0 || list[0].uin !== "1234567") return "padded with nothing to measure by";
      if (padUINs(list, 8) !== 1 || list.map((m) => m.uin).join() !== "01234567,01234568,A0012345")
        return "padded: " + list.map((m) => m.uin).join();
      return true;
    """),

    ("the slider sets how many faces reach a printed row", r"""
      await openFall101();
      for (const n of [2, 5, 9]) {
        const html = photoRosterDoc(S.students, "PHYS 101", "Fall 2026", n);
        // Each card claims a 1/n share of the row, less the gaps between them.
        const want = "calc((100% - " + (n - 1) + " * .1in) / " + n + ")";
        if (html.indexOf(want) < 0) return n + " across did not reach the card width";
      }
      return true;
    """),

    ("printed photo roster fits and carries a legend", r"""
      await openFall101();
      const html = photoRosterDoc(S.students, "PHYS 101", "Fall 2026", 3);
      if (!/PHYS 101 &mdash; Fall 2026/.test(html)) return "no title";
      if (!/3 students/.test(html)) return "no count";
      if (!/Physics \(2\)/.test(html)) return "no major legend: " + html.slice(0, 400);
      for (const uin of ["01234567", "01234568", "01234569"])
        if (html.indexOf('class="uin">' + uin) < 0) return "no UIN " + uin + " on the sheet";
      if (!(html.match(/class="card"/g) || []).length === 3) return "wrong card count";
      if (!/directory information confidential/.test(html)) return "no confidential note";
      if (!/charset=utf-8|<meta charset=utf-8>/.test(html)) return "no charset";
      return true;
    """),

    ("printed free-time sheet names who was left out", r"""
      await openFall101();
      await waitFor("histories", () => S.students.every((s) => s.history), 9000)
        .catch(() => null);
      await hydrate(S.students, curTerm());
      const html = freeTimeDoc(S.students, curTerm(), "Fall 2026", 5);
      if (!/Shared free time/.test(html)) return "no title";
      if (!/Best windows/.test(html)) return "no best windows";
      if (!/darker means more of them are free/.test(html)) return "no legend caption";
      return true;
    """),

    ("pathways are saved by name, and an unticked one stays out of the way", r"""
      await booted();
      const open = async () => {
        click(containing("button", "⚙")[0]);
        click(await waitFor("the editor button", () => byText("button", "Edit pathways…", drawer())));
        const area = await waitFor("the editor", () => document.querySelector("#bc-app textarea"));
        return { area, card: area.closest("[data-bc-modal]").firstChild };
      };
      const fill = (card, name, body) => {
        const n = card.querySelector('input[placeholder="Pathway name"]');
        n.value = name; n.dispatchEvent(new Event("input"));
        const a = card.querySelector("textarea");
        a.value = body; a.dispatchEvent(new Event("input"));
      };
      const listNames = (card) => $$("span", card).filter((x) =>
        x.previousSibling && x.previousSibling.type === "checkbox").map(text);

      let { card } = await open();
      fill(card, "Alpha", "MATH 211\nPHYS 232");
      click(byText("button", "+ New pathway", card));
      fill(card, "Beta", "PHYS 232\nPHYS 420");
      // A third left empty is not saved.
      click(byText("button", "+ New pathway", card));
      if (listNames(card).join() !== "Alpha,Beta,New pathway") return "list: " + listNames(card).join();
      // Each keeps its own text when you move between them.
      click($$("span", card).filter((x) => text(x) === "Alpha")[0].parentNode);
      if (card.querySelector("textarea").value !== "MATH 211\nPHYS 232") return "Alpha's text was lost";
      // Untick Alpha: saved, but no column and no filter.
      $$('input[type="checkbox"]', card)[0].click();
      click(byText("button", "Save pathways", card));
      await waitFor("the editor closed", () => !document.querySelector("#bc-app textarea"));
      if (!/Alpha \(off\), Beta/.test(text(drawer()))) return "drawer: " + text(drawer()).slice(0, 400);

      await openFall101();
      click(byText("button", "Table", main()));
      await waitFor("the Beta column", () => containing("th", "Beta", main()).length);
      if (containing("th", "Alpha", main()).length) return "an unticked pathway has a column";

      ({ card } = await open());
      if (listNames(card).join() !== "Alpha,Beta") return "after saving: " + listNames(card).join();
      if (card.querySelector('input[placeholder="Pathway name"]').value !== "Alpha")
        return "the editor does not open on the first";
      // Deleting takes it out of the list; Cancel keeps what was saved.
      click(byText("button", "Delete this pathway", card));
      if (listNames(card).join() !== "Beta") return "after delete: " + listNames(card).join();
      click(byText("button", "Cancel", card));
      ({ card } = await open());
      if (listNames(card).join() !== "Alpha,Beta") return "Cancel did not keep both";
      return true;
    """),

    ("the pathway editor suggests courses the console has seen", r"""
      await openFall101();
      // Load the histories, which is where most courses come from.
      click(byText("button", "Filter", main()));
      click(await waitFor("the course chip", () => containing("button", "Registered in", main())[0]));
      await waitFor("histories", () => containing("label", "PHYS 420", main()).length, 9000);
      document.body.dispatchEvent(new MouseEvent("mousedown", { bubbles: true }));

      click(containing("button", "⚙")[0]);
      click(await waitFor("the editor button", () => byText("button", "Edit pathways…", drawer())));
      const area = await waitFor("the editor", () => document.querySelector("#bc-app textarea"));
      const box = area.nextElementSibling;
      if (!box || box.querySelector("textarea")) return "the suggestion list is not under the box";
      const type = (v) => {
        area.value = v; area.selectionStart = area.selectionEnd = v.length;
        area.dispatchEvent(new Event("input"));
      };
      const key = (k) => area.dispatchEvent(new KeyboardEvent("keydown", { key: k, bubbles: true }));
      const shown = () => box.style.display !== "none" ? $$("b", box).map(text) : [];

      // A grade is not a course.
      type("grade CH");
      if (shown().length) return "suggested on the grade line: " + shown().join();
      // By code, in course order; PHYS 101 and 226 are sections, 232 and 420 histories.
      type("PHYS 2");
      await waitFor("code suggestions", () => shown().length);
      if (shown().join() !== "PHYS 226,PHYS 232") return "PHYS 2 suggests " + shown().join();
      key("ArrowDown"); key("Tab");
      if (area.value !== "PHYS 232") return "after Tab: " + JSON.stringify(area.value);
      if (shown().length) return "the list stayed open after taking one";
      // By a word of the title, after the prerequisite keyword.
      type(area.value + " after quant");
      await waitFor("title suggestions", () => shown().length);
      if (shown().join() !== "PHYS 420") return "quant suggests " + shown().join();
      if (!/Quantum Mechanics/.test(text(box))) return "no title: " + text(box);
      key("Enter");
      if (!/after PHYS 420$/.test(area.value)) return "after Enter: " + JSON.stringify(area.value);
      // Escape closes the list first, and the editor only on a second press.
      type(area.value + "\nMATH 2");
      await waitFor("MATH suggestions", () => shown().length);
      key("Escape");
      if (shown().length || !document.querySelector("#bc-app textarea")) return "Escape did the wrong thing";
      key("Escape");
      await waitFor("the editor closed", () => !document.querySelector("#bc-app textarea"));

      // Kept for next time, and nothing in it but courses.
      const kept = JSON.parse(localStorage.getItem("banner_console_courses") || "{}");
      if (!("PHYS 420" in kept)) return "not remembered: " + Object.keys(kept).join();
      if (Object.keys(kept).some((k) => !/^[A-Z]{2,5} \d{3,4}[A-Z]{0,2}$/.test(k)))
        return "kept something that is not a course: " + Object.keys(kept).join();
      return true;
    """),

    ("the pathway report lists off track first and complete last", r"""
      await openFall101();
      await hydrate(S.students, curTerm());
      const list = parsePathways("pathway Test ladder\nMATH 211\n" +
        "PHYS 101 | PHYS 226?  after MATH 211 (same term)\nPHYS 232 after MATH 211\n" +
        "PHYS 420 after PHYS 232").pathways;
      const html = pathwayReportDoc(S.students, list, curTerm(), "Fall 2026", "PHYS 101");
      if (!/size:letter landscape/.test(html)) return "not landscape";
      if (!/<b style="color:#b3261e">2<\/b> Behind/.test(html)) return "no count of two behind, in red";
      if (!/background:#fff3cc;color:#7a5800">On track/.test(html)) return "John's not-preferred status is not yellow";
      // Worst first: the two behind, Jane further along than Mary-Jo, then John,
      // whose not-preferred course needs a look. Nothing is complete or off track.
      const order = [">Behind (2)<", "Jane A Doe", "<td>PHYS 232</td>", "not in PHYS 420",
                     "Mary-Jo O&#39;Brien|Mary-Jo O'Brien", "<td>PHYS 101 / PHYS 226|<td>PHYS 101</td>",
                     ">Needs a look (1)<", "John Smith"];
      if (/>Off track \(|>Complete \(/.test(html)) return "a group with nobody in it was printed";
      // Every group, top to bottom, from invented students judged in the spring.
      const r = (t, c, g) => ({ termCode: t, course: c, final: g || "" });
      const ladder = parsePathways("MATH 211\nMATH 212\nPHYS 261 after MATH 211\n" +
        "PHYS 323 (fall) after PHYS 261, MATH 212").pathways;
      const made = (name, history) => ({ name, uin: "", majors: [], key: name, history });
      const all = pathwayReportDoc([
        made("Zed Complete", [r("202610", "PHYS 323", "A")]),
        made("Yan Ontrack", [r("202610", "MATH 211", "B"), r("202620", "PHYS 261"), r("202620", "MATH 212")]),
        made("Xia Waiting", [r("202610", "PHYS 261", "B"), r("202610", "MATH 212", "B")]),
        made("Wes Offtrack", [r("202610", "MATH 211", "B")]),
        made("Val Behind", [r("202610", "MATH 211", "B"), r("202620", "MATH 212")])],
        ladder, "202620", "Spring 2027", "Invented");
      const heads = (all.match(/>(Off track|Behind|Needs a look|Waiting|On track|Complete) \(\d\)</g) || []).join("");
      if (heads !== ">Off track (1)<>Behind (1)<>Waiting (1)<>On track (1)<>Complete (1)<")
        return "groups: " + heads;
      let at = 0;
      for (const w of order) {
        const i = Math.max(...w.split("|").map((x) => html.indexOf(x, at)));
        if (i < at) return "out of order at " + w;
        at = i;
      }
      return true;
    """),

    ("clicked away from the class list, it wakes the app up", r"""
      // Started on /menu: no synchronizer token in the page, and the stub
      // answers courseList 401 until the class-list page has been served.
      if (document.querySelector('meta[name="synchronizerToken"]'))
        return "the harness started on the wrong page";
      await booted();
      const labels = sectionRows().map(text);
      if (!labels.some((l) => /PHYS 101/.test(l)))
        return "no classes after warm-up: " + status();
      await openFall101();
      return true;
    """),

    ("no stray globals leak onto window", r"""
      for (const k of ["S", "el", "hydrate", "fetchRoster", "photoRosterDoc"])
        if (k in window) return k + " escaped onto window";
      return true;
    """),
]

# These checks reach into the console's own scope, which a bookmarklet
# does not expose. They run with the IIFE opened up; see harness().
INTERNAL = {"a term is current until a few days after its exams",
            "outcomes follow each entering class a year, two, four and six on",
            "a gateway course counts first attempts, repeats and what came after a DFW",
            "milestones count who passed each line of a pathway by the end of each year",
            "a dropped file's columns of categories become filters for the session",
            "a group loads each student's record straight after finding them, with searches spaced and no meeting times",
            "a big group's students on your class lists are found there, with no search or contact card",
            "a group's students on a class list already loaded need no search, however small the group",
            "searches don't wait for a record to finish loading",
            "answers turning slow slow the console down, as errors do",
            "a student clicked while a group loads is asked about ahead of the rest",
            "a student a moment's trouble left out is asked again before the load ends",
            "students whose records won't load are counted, and opening the group again asks again",
            "signed out in the middle of searching, the search limit drops below where it was",
            "a group asks Banner nothing it has already answered this session",
            "a student with no photo is asked once, once the photo route has worked",
            "requests leave no faster than the pace in Settings, and slow down when Banner strains",
            "after the request budget the console pauses until Keep going",
            "a student with no admit term counts from the first term on their record",
            "a big view fetches photos as they come into sight",
            "a pathway can be limited to undergraduates, by whatever says a student's level",
            "a click to sort lands even when answers redraw the table between press and release",
            "a group asks for curriculum only in sections you teach, and a refusal is not trouble",
            "a batch stops asking once Banner keeps sending a sign-in page",
            "with Banner answering from the session's student, every record is still the student's own",
            "a name in another form still fits, and a classmate's doesn't",
            "printed photo roster fits and carries a legend",
            "printed free-time sheet names who was left out",
            "the slider sets how many faces reach a printed row",
            "the planner link carries the whole record in its fragment",
            "a slow record does not land in the pane of the student clicked after it",
            "a pathway judges a term by what was passed and what is being taken",
            "the pathway report lists off track first and complete last",
            "a pathway can be limited to majors, and an any-time course is never late",
            "a name that a spreadsheet would run as a formula is exported as text",
            "a class list is read whatever its headings, order and separator",
            "semesters here count three to a year from the admit term, summers included",
            "a tally counts a student once a course and semester, and folds a session into its semester",
            "retention counts falls and springs from each student's first, and a gap is one semester away",
            "retention after a course counts from the term each student took it, and one this term has had none yet",
            "GPA over time is cumulative from each student's start, and a semester without grades is skipped",
            "a grade sort puts WF between F and W, and a group's class is read off its name",
            "majors over time carry a summer into the fall after it and a semester away from the one before"}

# Checks that start somewhere other than the class-list page. The default is
# the class list because that is where most people click it; /menu is the case
# that used to need a manual visit to Faculty Class List first, the student
# profile is where the bridge is clicked before the console, and /elsewhere is
# a page that isn't Banner's at all.
START_PAGE = {"clicked away from the class list, it wakes the app up":
              "/FacultySelfService/ssb/menu",
              "started on the student host, the bridge opens the console already connected":
              "/StudentSelfService/ssb/studentProfile",
              "a console clicked on its own finds the bridge already open":
              "/StudentSelfService/ssb/studentProfile",
              "clicked anywhere but Banner, it opens a student tab whose bridge opens the console":
              "/elsewhere"}


def build() -> str:
    """The bundle, in memory.

    Deliberately not a shell out to build.py: that also writes docs/index.html,
    and running it without --base once published an install page pointing at
    https://USERNAME.github.io. Tests must not be able to break the site.
    """
    sys.path.insert(0, str(ROOT / "bookmarklet"))
    import build as builder
    return builder.bundle()


def bookmark(student: str) -> str:
    """The bookmark itself, as clicked: the loader build.py puts on the install
    page, with the stub's student host in place of ODU's."""
    sys.path.insert(0, str(ROOT / "bookmarklet"))
    import build as builder
    href = builder.loader(f"http://pages.localhost:{PORT}", "console.js", student=student)
    return unquote(href[len("javascript:"):])


def hub() -> str:
    """hub.html, which the console frames from beside console.js."""
    sys.path.insert(0, str(ROOT / "bookmarklet"))
    import build as builder
    return builder.HUB


def harness(js: str, internal: bool) -> str:
    """The console, optionally with its scope exposed for white-box checks.

    The internals go out through one global rather than by unwrapping the IIFE,
    so the program under test is still the program that ships.
    """
    if not internal:
        return js
    tail = "})();"
    i = js.rstrip().rfind(tail)
    return (js[:i] + "  window.__bp = { S, el, hydrate, curTerm, currentTerm, "
            "photoRosterDoc, freeTimeDoc, plannerLink, parsePathways, pathwayStatus, pathwayReportDoc, loadPathwayEntries, pathwayCompare, pathwayApplies, nameFits, classListCSV, classListFileName, parseClassList, uinWidth, padUINs, semestersHere, yearHere, courseTally, niceMax, retentionTally, gpaTrend, quantile, majorTimeline, gradeRank, courseInName, courseGrade, courseTerm, youTeach, fetchCurriculum, startTerm, PHOTOS, redrawKeepingPlace, levelOf, reqLog, pace, SEED, SEARCH, speed, rosterKept, noteSpeed, outcomeTally, majorPatterns, OUT_ORDER, degreesKnown, summaryCSV, gatewayTally, pairTally, PAIR_COLS, milestoneTally, rememberExtras, filterField };\n" + js[i:])


def check_script(script: str) -> str:
    """Wrap one check so the page runs it and POSTs the verdict back.

    Reporting through the stub rather than through Chrome's output is what lets
    the run finish the instant the check does. --dump-dom would mean guessing
    how long the page needs, and --virtual-time-budget fast-forwards the timers
    right past the fetches this is meant to be waiting on.
    """
    return f"""(async () => {{
{PRELUDE}
  let out;
  try {{
    await waitFor("the console to open", () => document.getElementById("bc-app"));
    const r = await (async () => {{ {script} }})();
    out = r === true ? {{ok: true}} : {{ok: false, why: String(r)}};
  }} catch (e) {{
    out = {{ok: false, why: String((e && e.message) || e)}};
  }}
  try {{ await fetch("/result", {{method: "POST", body: JSON.stringify(out)}}); }} catch (e) {{}}
}})();"""


def run_one(srv, url: str, timeout: int = 45) -> tuple[bool, str]:
    """One check, in its own browser.

    A fresh profile per check, because groups and pane widths live in
    localStorage — sharing one would make a check's result depend on which
    checks ran before it.
    """
    srv.done.clear()
    srv.result = None
    srv.warm = False           # every check gets a cold Banner session
    srv.student_warm = None
    srv.history_down = False
    srv.history_crossed = 0
    srv.history_slow = None
    srv.history_page = 0
    srv.history_asks = 0
    srv.grid_crossed = 0
    srv.roster_shuffled = False
    srv.profile_name_only = False
    srv.session_mode = False
    srv.current_student = None
    srv.throttle_after = None
    srv.throttle_count = 0
    srv.throttle_family = ""
    srv.throttle_status = 0
    srv.met = set()
    srv.hits.clear()
    srv.navs.clear()
    profile = Path(tempfile.mkdtemp(prefix="bp-chrome-"))
    proc = subprocess.Popen(
        # Popups are allowed because the bridge lives in one: a check's click is
        # synthetic, and the blocker would otherwise eat the tab Fetch opens.
        [CHROME, "--headless=new", "--disable-gpu", "--no-sandbox", "--disable-popup-blocking",
         "--no-first-run", "--disable-extensions", "--window-size=1400,900",
         f"--user-data-dir={profile}", url],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        if not srv.done.wait(timeout):
            return False, f"no verdict within {timeout}s — the check hung or the console threw"
        obj = json.loads(srv.result or "{}")
        return bool(obj.get("ok")), obj.get("why", "")
    finally:
        proc.terminate()
        try:
            proc.wait(10)
        except subprocess.TimeoutExpired:
            proc.kill()
        shutil.rmtree(profile, ignore_errors=True)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--only", help="run only checks whose name contains this")
    ap.add_argument("-v", "--verbose", action="store_true")
    args = ap.parse_args()

    if not Path(CHROME).exists():
        print(f"Chrome not found at {CHROME}")
        return 2

    js = build()
    srv = stub.serve(PORT, js, hub(), verbose=args.verbose)
    srv.bookmark = bookmark(f"http://studentssb.odu.localhost:{PORT}"
                            "/StudentSelfService/ssb/studentProfile")
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    # Named like ODU's hosts: the student host is another origin on the same
    # site, at studentssb.odu.localhost; see stub.py.
    root = f"http://facultyssb.odu.localhost:{PORT}"
    default_page = "/FacultySelfService/ssb/classListApp/classListPage"

    checks = [(n, s) for n, s in CHECKS if not args.only or args.only in n]
    failed = []
    try:
        for name, script in checks:
            internal = name in INTERNAL
            srv.console_js = harness(js, internal)
            if internal:
                script = ("const {S, el, hydrate, curTerm, currentTerm, photoRosterDoc, "
                          "freeTimeDoc, plannerLink, parsePathways, pathwayStatus, "
                          "pathwayReportDoc, loadPathwayEntries, pathwayCompare, pathwayApplies, nameFits, "
                          "classListCSV, classListFileName, parseClassList, uinWidth, padUINs, "
                          "semestersHere, yearHere, "
                          "courseTally, niceMax, retentionTally, gpaTrend, quantile, majorTimeline, gradeRank, courseInName, courseGrade, courseTerm, youTeach, fetchCurriculum, startTerm, PHOTOS, redrawKeepingPlace, levelOf, "
                          "outcomeTally, majorPatterns, OUT_ORDER, degreesKnown, summaryCSV, gatewayTally, "
                          "pairTally, PAIR_COLS, milestoneTally, rememberExtras, filterField} = window.__bp;\n") + script
            srv.check_js = check_script(script)
            page = START_PAGE.get(name, default_page)
            # A check starts on the host its page belongs to: Faculty or Student
            # Self-Service, or, for anything else, a host that isn't Banner's.
            host = ("facultyssb" if page.startswith("/FacultySelfService") else
                    "studentssb" if page.startswith("/StudentSelfService") else "other")
            ok, why = run_one(srv, root.replace("facultyssb.", host + ".") + page)
            print(("  ok   " if ok else "  FAIL ") + name + ("" if ok else "\n         " + why))
            if not ok:
                failed.append(name)
    finally:
        srv.shutdown()

    print()
    if failed:
        print(f"{len(failed)} of {len(checks)} checks failed")
        return 1
    print(f"all {len(checks)} checks passed")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
