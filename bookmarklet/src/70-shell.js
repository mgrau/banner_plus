/* ---- The window itself ----------------------------------------------------
 *
 * The full-screen overlay and everything permanent inside it: the state object
 * every view reads, the toolbar, the progress strip, the settings drawer, and
 * the three panes with the divider between them.
 *
 * Building this file's contents has side effects — it puts the app on screen —
 * so it runs after the data layer is defined and before any view that draws
 * into it.
 */

var S = {
  term: null, termLabel: "", allTerms: false,
  sections: [], groups: loadGroups(),
  // {kind:'section'|'group', crn|name, label}, or {kind:'multi', parts:[…]}
  // when several were shift-clicked into one view.
  source: null,
  // everyone is the whole view; students is the part of it the filters let
  // through, and is what every action reads — select all, print, scheduling,
  // a new group — so a filter narrows all of them at once.
  everyone: [], students: [], sel: {}, focus: null,
  filter: {},              // {field key: {value: true}}; see FILTER_FIELDS
  sat: false,              // include Saturday in the free-time grid
  // Under "All terms" the sidebar mixes terms, so every data call follows the
  // section that was opened rather than whatever the dropdown reads.
  activeTerm: null, activeLabel: "",
  table: false, charts: false, hideEmpty: true,
  // Every section the term returned, empty ones included. S.sections is this
  // with the empty ones taken out, so the "Show empty" box can flip without
  // fetching the term again.
  allSections: []
};

var ALL_TERMS_CODE = "__all__";
function curTerm() { return S.activeTerm || S.term; }
function curLabel() { return S.activeLabel || S.termLabel; }
// The term under way, or with every term over the newest, which Banner lists first.
function defaultTerm() {
  var std = ALL_TERMS.filter(isStandardTerm);
  return currentTerm(std) || std[0] || ALL_TERMS[0] || null;
}

var old = document.getElementById("bc-app");
if (old) old.remove();

var app = el("div", { id: "bc-app", style: {
  position: "fixed", top: "0", left: "0", right: "0", bottom: "0", zIndex: 2147483647,
  background: "#eef1f6", color: "#16191f", display: "flex", flexDirection: "column",
  font: "13px/1.45 -apple-system,Segoe UI,Arial,sans-serif"
} });
document.body.appendChild(app);

function btn(label, primary) {
  return el("button", { text: label, style: {
    padding: "5px 11px", borderRadius: "6px", cursor: "pointer", font: "inherit",
    border: primary ? "0" : "1px solid #c7d0dd",
    background: primary ? "#2a78d6" : "#fff",
    color: primary ? "#fff" : "#41556f", fontWeight: primary ? "600" : "400"
  } });
}

/* Line icons, drawn on a 24-unit grid in the button's own text colour, so
 * one icon serves a plain button and a filled one alike. A labelled button
 * keeps its words: the icon is there to be found at a glance, and the words
 * say what it does. The icon carries no text, so the button's text is still
 * just its label. */
var ICONS = {
  grip: '<g fill="currentColor" stroke="none"><circle cx="9" cy="6" r="1.4"/><circle cx="15" cy="6" r="1.4"/>' +
    '<circle cx="9" cy="12" r="1.4"/><circle cx="15" cy="12" r="1.4"/>' +
    '<circle cx="9" cy="18" r="1.4"/><circle cx="15" cy="18" r="1.4"/></g>',
  photos: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/>' +
    '<rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  table: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9.5h18M3 14h18M9 5v14"/>',
  filter: '<path d="M4 5h16l-6 7.5V18l-4 2v-7.5z"/>',
  columns: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16M15 4v16"/>',
  selectAll: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8.5 12l2.5 2.5 4.5-5"/>',
  clearSel: '<rect x="4" y="4" width="16" height="16" rx="3"/>',
  clear: '<path d="M7 7l10 10M17 7L7 17"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M3 10h18M8 3v4M16 3v4"/>' +
    '<path d="M7.5 14h2M11 14h2M14.5 14h2M7.5 17.5h2M11 17.5h2"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.5 2 7.5 6"/>',
  planner: '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/>' +
    '<rect x="7" y="14" width="10" height="7"/><circle cx="17.5" cy="12" r=".6" fill="currentColor"/>',
  report: '<rect x="5" y="4" width="14" height="17" rx="2"/><path d="M9 4V2.5h6V4"/>' +
  '<path d="M8.5 10l1.5 1.5 2.5-2.5M8.5 16l1.5 1.5 2.5-2.5M14.5 10.5h2M14.5 16.5h2"/>',
  download: '<path d="M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14"/>',
  chart: '<path d="M4 20h16M7 20v-6M12 20V6M17 20v-9"/>'
};

function svgIcon(paths, size) {
  var holder = el("span", { style: { display: "inline-flex", flex: "0 0 auto" } });
  holder.innerHTML = '<svg width="' + size + '" height="' + size + '" viewBox="0 0 24 24" fill="none" ' +
    'stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" ' +
    'aria-hidden="true">' + paths + "</svg>";
  return holder;
}

// Puts an icon before a button's label, and returns the button.
function withIcon(b, paths) {
  b.insertBefore(svgIcon(paths, 14), b.firstChild);
  b.style.display = "inline-flex";
  b.style.alignItems = "center";
  b.style.justifyContent = "center";
  b.style.gap = "6px";
  return b;
}

// toolbar
var bar = el("div", { style: {
  display: "flex", alignItems: "center", gap: "8px", padding: "8px 12px",
  background: "#1f2430", color: "#eceff4", flex: "0 0 auto", flexWrap: "wrap"
} });
var brand = el("div", { text: "Banner console", style: { fontWeight: "700" } });
/* The testing build changes the whole toolbar, not only a tag beside the
 * title. Somebody who ticked the switch weeks ago, or who has both bookmarks,
 * has to see which version they are reporting on without hunting for a small
 * tag. Coral, which nothing else in the toolbar uses. The tag sits inside the title
 * rather than beside it, so the toolbar keeps its shape. */
if (TESTING) {
  bar.style.background = "#45231f";
  bar.style.borderBottom = "3px solid #ff7f6b";
  brand.appendChild(el("span", { text: "TESTING VERSION", title:
    "The testing version: changes not yet released. Settings switches back.", style: {
    marginLeft: "8px", padding: "2px 8px", borderRadius: "4px", fontSize: "11.5px",
    fontWeight: "800", letterSpacing: ".06em", background: "#ff7f6b", color: "#3d0f08" } }));
}
bar.appendChild(brand);

var termSel = el("select", { style: {
  padding: "4px 7px", borderRadius: "5px", border: "1px solid #3b455a",
  background: "#161a23", color: "#eceff4", font: "inherit" } });
bar.appendChild(termSel);

var status = el("div", { style: { color: "#9fb4d0", fontSize: "12px", marginLeft: "6px" } });
bar.appendChild(status);

/* The request budget (20-api) running out: everything waits here for a
 * yes, because the next stretch may be the one that ends the session. */
var paceNote = el("div", { style: { display: "none", alignItems: "center", gap: "8px",
  marginLeft: "8px", padding: "3px 4px 3px 10px", borderRadius: "6px", background: "#3a2f12",
  color: "#f5d77a", fontSize: "12px" } });
paceNote.setAttribute("data-bc-pace", "");
var paceText = el("span");
var paceGo = el("button", { text: "Keep going", style: { padding: "2px 9px", borderRadius: "5px",
  border: "0", background: "#f5d77a", color: "#3a2f12", cursor: "pointer", font: "inherit",
  fontSize: "12px", fontWeight: "600" } });
paceGo.onclick = function () { paceGoOn(); };
paceNote.appendChild(paceText);
paceNote.appendChild(paceGo);
bar.appendChild(paceNote);
onPace(function () {
  paceNote.style.display = pace.paused ? "flex" : "none";
  paceText.textContent = "Paused after " + pace.sent.toLocaleString() + " requests to Banner, " +
    "so it doesn't sign you out";
  paceNote.title = "Banner has ended sessions near 3,700 requests. Keep going sends up to " +
    requestBudget().toLocaleString() + " more; Settings changes the number.";
});

var spacer = el("div", { style: { marginLeft: "auto", display: "flex", gap: "8px",
  position: "relative" } });
bar.appendChild(spacer);

/* Settings live behind a gear rather than on the toolbar: they are set once
 * and then not thought about, and a permanent checkbox spends attention every
 * time you look at the bar for something else.
 *
 * A drawer from the right rather than a dropdown under the gear. A dropdown
 * is a small box pinned to a corner \u2014 fine for two switches, cramped for
 * anything that wants a sentence saying what it does. */
var allTermsBox = el("input", { type: "checkbox" });

var drawer = el("div", { style: {
  position: "absolute", top: "0", right: "0", bottom: "0", width: "330px",
  maxWidth: "84%", background: "#fff", color: "#16191f", zIndex: "30",
  boxShadow: "-10px 0 30px rgba(15,18,25,.22)", padding: "16px 18px",
  overflowY: "auto", transform: "translateX(100%)", visibility: "hidden",
  transition: "transform .22s ease" } });

/* State in a variable, not read back out of the style attribute: the browser
 * normalises "translateX(0)" to "translateX(0px)", so comparing the string
 * reported the drawer as closed while it was open and Escape did nothing. */
var drawerShown = false;
function drawerIsOpen() { return drawerShown; }
function drawerOpen(open) {
  drawerShown = !!open;
  drawer.style.transform = open ? "translateX(0)" : "translateX(100%)";
  // Hidden as well as translated: a transform alone leaves it in the tab
  // order and under the pointer.
  drawer.style.visibility = open ? "visible" : "hidden";
  // Read as the drawer opens: the log is only worth reading as it stands now.
  if (open) reqLogBox.textContent = requestReport();
}

var dHead = el("div", { style: { display: "flex", alignItems: "center", marginBottom: "2px" } });
dHead.appendChild(el("div", { text: "Settings", style: { fontWeight: "700", fontSize: "15px" } }));
var dClose = el("button", { text: "\u00d7", style: {
  marginLeft: "auto", border: "0", background: "transparent", cursor: "pointer",
  fontSize: "21px", color: "#9aa1ab", lineHeight: "1" } });
dClose.onclick = function () { drawerOpen(false); };
dHead.appendChild(dClose);
drawer.appendChild(dHead);

function setting(box, labelText, hint, onChange) {
  var row = el("label", { style: { display: "flex", gap: "8px", alignItems: "flex-start",
    padding: "10px 2px", cursor: "pointer", borderTop: "1px solid #eef1f5" } });
  box.onchange = onChange;
  row.appendChild(box);
  var txt = el("div");
  txt.appendChild(el("div", { text: labelText, style: { fontSize: "13px", fontWeight: "600" } }));
  if (hint) txt.appendChild(el("div", { text: hint, style: {
    fontSize: "11.5px", color: "#6b7280", lineHeight: "1.45", marginTop: "1px" } }));
  row.appendChild(txt);
  return row;
}

drawer.appendChild(setting(allTermsBox, "Show every term",
  "Includes eight-week sessions and medical-school terms, which are normally hidden.",
  function () { S.allTerms = allTermsBox.checked; fillTerms(); termSel.onchange(); }));

/* Faces per row on the printed roster.
 *
 * This used to fit itself: render at three columns, measure the real row
 * heights, add a column, repeat until it came in under two pages. Clever, and
 * wrong about what the number is for — how large a face has to be to be
 * recognised from the back of the room is a judgement about the room, not
 * about the page budget. So it is a dial, and the auto-fit is gone.
 *
 * Fewer across means larger faces and more paper. Five fits a letter page at
 * about an inch and a quarter each, which is the size Banner's own 200px
 * photographs stop looking sharp at.
 */
var COLS_KEY = "banner_console_cols";
var printCols = 5;
try {
  var storedCols = parseInt(localStorage.getItem(COLS_KEY), 10);
  if (isFinite(storedCols) && storedCols >= 2 && storedCols <= 10) printCols = storedCols;
} catch (e) {}

function slider(labelText, hint, min, max, value, onChange) {
  var row = el("div", { style: { padding: "10px 2px", borderTop: "1px solid #eef1f5" } });
  var head = el("div", { style: { display: "flex", alignItems: "baseline", gap: "8px" } });
  head.appendChild(el("div", { text: labelText, style: { fontSize: "13px", fontWeight: "600" } }));
  var readout = el("div", { text: String(value), style: {
    marginLeft: "auto", fontSize: "13px", fontWeight: "700", color: "#2a78d6",
    fontVariantNumeric: "tabular-nums" } });
  head.appendChild(readout);
  row.appendChild(head);

  var input = el("input", { type: "range", min: String(min), max: String(max), step: "1",
    value: String(value), style: { width: "100%", margin: "7px 0 2px", accentColor: "#2a78d6" } });
  // Both events: input tracks the drag, change catches a keyboard arrow.
  input.oninput = input.onchange = function () {
    readout.textContent = input.value;
    onChange(parseInt(input.value, 10));
  };
  row.appendChild(input);

  var ticks = el("div", { style: { display: "flex", justifyContent: "space-between",
    fontSize: "10px", color: "#9aa1ab", fontVariantNumeric: "tabular-nums" } });
  ticks.appendChild(el("span", { text: String(min) }));
  ticks.appendChild(el("span", { text: String(max) }));
  row.appendChild(ticks);

  if (hint) row.appendChild(el("div", { text: hint, style: {
    fontSize: "11.5px", color: "#6b7280", lineHeight: "1.45", marginTop: "4px" } }));
  return row;
}

drawer.appendChild(slider("Faces per row",
  "On the printed photo roster. Fewer across means larger faces and more pages.",
  2, 10, printCols, function (n) {
    printCols = n;
    try { localStorage.setItem(COLS_KEY, String(n)); } catch (e) {}
  }));

/* Switching loads the other build at once, rather than at the next click of
 * the bookmark: one click, and what you see is what you chose. */
var channelBox = el("input", { type: "checkbox" });
channelBox.checked = TESTING || channelWanted();
drawer.appendChild(setting(channelBox, "Use the testing version",
  TESTING ? "On: changes merged for trial and not yet released. Untick to go back."
          : "Changes merged for trial and not yet released. Stays on until you switch back.",
  function () {
    try {
      if (channelBox.checked) localStorage.setItem(CHANNEL_KEY, "testing");
      else localStorage.removeItem(CHANNEL_KEY);
    } catch (e) {}
    if (channelBox.checked !== TESTING) loadBuild(channelBox.checked);
  }));

drawer.appendChild(pathwaySettings());

var capRow = el("label", { style: { display: "block", padding: "10px 2px",
  borderTop: "1px solid #eef1f5" } });
var capHead = el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
capHead.appendChild(el("div", { text: "Largest group to load",
  style: { fontSize: "13px", fontWeight: "600" } }));
var capInput = el("input", { type: "number", min: "0", step: "10", value: String(groupCap()),
  style: { marginLeft: "auto", width: "72px", padding: "3px 6px", font: "inherit",
           fontSize: "13px", border: "1px solid #c7d0dd", borderRadius: "5px",
           fontVariantNumeric: "tabular-nums" } });
// A box left empty or nonsense keeps the limit it had, rather than lifting it.
capInput.onchange = function () {
  var n = parseInt(capInput.value, 10);
  if (isFinite(n) && n >= 0) setGroupCap(n);
  capInput.value = String(groupCap());
};
capHead.appendChild(capInput);
capRow.appendChild(capHead);
capRow.appendChild(el("div", { text: "A bigger group loads only its first students, " +
  "in the order they were added. 0 loads everyone. Groups up to 300 load reliably; " +
  "one of 700 has ended the Banner session partway through.",
  style: { fontSize: "11.5px", color: "#6b7280", lineHeight: "1.45", marginTop: "4px" } }));
drawer.appendChild(capRow);

/* A number in Settings: the group limit's look, for the pace and budget. */
function numberSetting(label, get, set, help, step) {
  var row = el("label", { style: { display: "block", padding: "10px 2px",
    borderTop: "1px solid #eef1f5" } });
  var head = el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
  head.appendChild(el("div", { text: label, style: { fontSize: "13px", fontWeight: "600" } }));
  var input = el("input", { type: "number", min: "0", step: step || "1", value: String(get()),
    style: { marginLeft: "auto", width: "72px", padding: "3px 6px", font: "inherit",
             fontSize: "13px", border: "1px solid #c7d0dd", borderRadius: "5px",
             fontVariantNumeric: "tabular-nums" } });
  input.onchange = function () {
    var n = parseInt(input.value, 10);
    if (isFinite(n) && n >= 0) set(n);
    input.value = String(get());
  };
  head.appendChild(input);
  row.appendChild(head);
  row.appendChild(el("div", { text: help,
    style: { fontSize: "11.5px", color: "#6b7280", lineHeight: "1.45", marginTop: "4px" } }));
  return row;
}
var paceRow = numberSetting("Requests a second to Banner", paceMax, setPaceMax,
  "The fastest the console asks Banner. It slows by itself when Banner strains, and " +
  "speeds back up as Banner answers. 0 means no limit.");
paceRow.querySelector("input").setAttribute("data-bc-pace-max", "");
drawer.appendChild(paceRow);
var searchRow = numberSetting("Searches a minute to Banner", searchMax, setSearchMax,
  "Each student not on one of your class lists is a search, and sessions Banner ended " +
  "began with a search failing. Slower when Banner strains; lowered by itself when " +
  "Banner signs you out mid-load. 0 means no limit.", "10");
var searchBox = searchRow.querySelector("input");
searchBox.setAttribute("data-bc-search-max", "");
onSignedOut(function () { searchBox.value = String(searchMax()); });
drawer.appendChild(searchRow);
var budgetRow = numberSetting("Pause after this many requests", requestBudget, setRequestBudget,
  "Banner has signed people out near 3,700 requests in a session. The console stops " +
  "here and asks before going on. 0 never pauses.", "100");
budgetRow.querySelector("input").setAttribute("data-bc-budget", "");
drawer.appendChild(budgetRow);

/* The request log from 20-api, for a report of trouble with Banner without
 * opening the browser's console. It names routes and counts, never students. */
var reqLogRow = el("div", { style: { padding: "10px 2px", borderTop: "1px solid #eef1f5" } });
var reqLogHead = el("div", { style: { display: "flex", alignItems: "center", gap: "8px" } });
reqLogHead.appendChild(el("div", { text: "Requests to Banner",
  style: { fontSize: "13px", fontWeight: "600" } }));
var reqLogCopy = el("button", { text: "Copy", style: {
  marginLeft: "auto", padding: "2px 10px", borderRadius: "5px", border: "1px solid #c7d0dd",
  background: "#fff", color: "#41556f", cursor: "pointer", font: "inherit", fontSize: "12px" } });
reqLogHead.appendChild(reqLogCopy);
reqLogRow.appendChild(reqLogHead);
var reqLogBox = el("pre", { style: { margin: "6px 0 0", padding: "6px 8px", maxHeight: "180px",
  overflow: "auto", whiteSpace: "pre-wrap", wordBreak: "break-word", background: "#f6f8fa",
  border: "1px solid #eef1f5", borderRadius: "5px", fontSize: "11px", lineHeight: "1.45",
  color: "#41556f" } });
reqLogBox.setAttribute("data-bc-reqlog", "");
reqLogRow.appendChild(reqLogBox);
reqLogCopy.onclick = function () {
  var t = reqLogBox.textContent = requestReport();
  function done() { reqLogCopy.textContent = "Copied"; setTimeout(function () {
    reqLogCopy.textContent = "Copy"; }, 1500); }
  if (navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(t).then(done, function () { selectText(reqLogBox); });
  else selectText(reqLogBox);
};
// Where the clipboard is refused, the text is selected for a ⌘C instead.
function selectText(node) {
  var r = document.createRange();
  r.selectNodeContents(node);
  var sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
}
drawer.appendChild(reqLogRow);

var resetW = el("button", { text: "Reset table column widths", style: {
  width: "100%", marginTop: "12px", padding: "7px", borderRadius: "6px",
  border: "1px solid #c7d0dd", background: "#fff", color: "#41556f",
  cursor: "pointer", font: "inherit", fontSize: "12.5px" } });
resetW.onclick = function () { colW = {}; saveColW(); renderMain(); };
drawer.appendChild(resetW);

// The page the bookmark was dragged off; see HOME in 10-core.
var homeLink = el("a", { href: HOME, target: "_blank",
  rel: "noopener", style: {
    display: "flex", alignItems: "center", gap: "7px", marginTop: "18px",
    paddingTop: "12px", borderTop: "1px solid #eef1f5", color: "#41556f",
    textDecoration: "none", fontSize: "12.5px" } });
homeLink.appendChild(el("span", { text: "✦", style: {
  color: "#2a78d6", fontSize: "15px", lineHeight: "1" } }));
homeLink.appendChild(el("span", { text: "What it does, and how to install it" }));
drawer.appendChild(homeLink);

// Quiet, at the foot: read when reporting a bug, not otherwise.
drawer.appendChild(el("div", { text: "Banner Plus " + VERSION + (TESTING ? " (testing)" : ""),
  style: { marginTop: "10px", fontSize: "11.5px", color: "#9aa1ab" } }));

document.addEventListener("mousedown", function (ev) {
  if (!drawerIsOpen()) return;
  if (drawer.contains(ev.target) || ev.target === gearBtn) return;
  drawerOpen(false);
}, true);
document.addEventListener("keydown", function (ev) {
  if (ev.key === "Escape" && drawerIsOpen()) drawerOpen(false);
}, true);

function toolBtn(label, fn) {
  var b = el("button", { text: label, style: {
    padding: "5px 11px", borderRadius: "6px", border: "1px solid #3b455a", cursor: "pointer",
    background: "transparent", color: "#9fb4d0", font: "inherit" } });
  b.onclick = fn; spacer.appendChild(b); return b;
}

/* A progress strip under the toolbar. Loading a roster with photos, or a term
 * sweep, takes long enough that a frozen-looking screen is the natural
 * reading. Where a total is known the bar fills; where it is not — a single
 * request in flight — it slides, which says "working" without implying a
 * fraction it cannot compute. */
var oldStyle = document.getElementById("bc-style");
if (oldStyle) oldStyle.remove();
document.head.appendChild(el("style", { id: "bc-style",
  text: "@keyframes bc-slide{0%{transform:translateX(-110%)}100%{transform:translateX(420%)}}" }));

var progWrap = el("div", { style: {
  height: "3px", flex: "0 0 auto", background: "#2b3444", overflow: "hidden",
  opacity: "0", transition: "opacity .2s ease" } });
var progBar = el("div", { style: {
  height: "100%", width: "0%", background: "#4c8dff", transition: "width .18s ease" } });
progWrap.appendChild(progBar);

/* Progress runs 0 -> 100 across a whole operation, not per request.
 *
 * Loading a roster is two phases with very different costs: one call for the
 * students, then one per photo. Each is given a slice of the bar, so the fill
 * is monotonic and a full bar means finished — rather than the bar completing
 * once for the roster and again for the photos.
 *
 * Within a phase whose size is unknown — a single request in flight — the bar
 * eases toward the top of its slice without reaching it. That is the usual
 * convention and it is honest in the only way available: it says "still
 * working" while promising nothing about how far along it is. As soon as a
 * real count arrives, prog() takes over and the easing stops. */
var P = { val: 0, lo: 0, hi: 1, timer: null, fade: [] };

function progPaint() { progBar.style.width = (Math.min(1, P.val) * 100).toFixed(1) + "%"; }
function progStop() { if (P.timer) { clearInterval(P.timer); P.timer = null; } }

/* Cancel the previous operation's fade-out. Its timers fire half a second
 * after it finishes, and a click inside that window had them land on the new
 * operation — zeroing a bar that had already started filling. */
function progCancelFade() {
  P.fade.forEach(function (t) { clearTimeout(t); });
  P.fade = [];
}

function progEase(ceiling) {
  progStop();
  P.timer = setInterval(function () {
    var gap = ceiling - P.val;
    if (gap <= 0.003) return;
    P.val += gap * 0.07;
    progPaint();
  }, 110);
}

function taskBegin(text) {
  if (text != null) status.textContent = text;
  progCancelFade();
  P.lo = 0; P.hi = 1; P.val = 0;
  progBar.style.transition = "width .2s ease";
  progWrap.style.opacity = "1";
  progPaint();
  progEase(0.9);
}

// Claim [lo,hi] of the bar for what comes next.
function taskPhase(text, lo, hi) {
  if (text != null) status.textContent = text;
  progCancelFade();
  P.lo = lo; P.hi = hi;
  if (P.val < lo) { P.val = lo; progPaint(); }
  progWrap.style.opacity = "1";
  progEase(hi - (hi - lo) * 0.08);
}

function prog(text, d, t) {
  if (text != null) status.textContent = text;
  progCancelFade();
  progStop();
  progWrap.style.opacity = "1";
  P.val = P.lo + (P.hi - P.lo) * (t ? d / t : 0);
  progPaint();
}

function idle(text) {
  if (text != null) status.textContent = text;
  progStop();
  P.val = 1; P.lo = 0; P.hi = 1;
  progPaint();
  progCancelFade();
  P.fade.push(setTimeout(function () {
    progWrap.style.opacity = "0";
    P.fade.push(setTimeout(function () {
      P.val = 0; progBar.style.transition = "none"; progPaint();
    }, 240));
  }, 260));
}

var body = el("div", { style: { flex: "1 1 auto", display: "flex", minHeight: "0" } });
app.appendChild(bar); app.appendChild(progWrap); app.appendChild(body);
// Last, so it paints over the panes and leaves their indices alone.
app.appendChild(drawer);

var side = el("div", { style: {
  width: "230px", flex: "0 0 auto", background: "#fff", borderRight: "1px solid #d8dde5",
  overflowY: "auto", padding: "10px" } });
var main = el("div", { style: { flex: "1 1 auto", overflowY: "auto", overflowX: "auto",
  padding: "12px", minWidth: "0" } });
/* The right pane's width is a preference: a transcript wants room, a
 * scheduling grid wants more, and how much of the roster you want to keep in
 * view is a judgement only the person looking can make. Dragged width
 * persists. */
var RIGHTW_KEY = "banner_console_rightw";
var rightW = 520;
try {
  var stored = parseInt(localStorage.getItem(RIGHTW_KEY), 10);
  if (isFinite(stored) && stored >= 320) rightW = stored;
} catch (e) {}

var gutter = el("div", { title: "Drag to resize", style: {
  width: "7px", flex: "0 0 auto", cursor: "col-resize", background: "#dde3ec",
  display: "none", position: "relative" } });
// A visible grip, so the gutter reads as a handle rather than a border.
gutter.appendChild(el("div", { style: {
  position: "absolute", top: "50%", left: "2px", width: "3px", height: "34px",
  marginTop: "-17px", borderRadius: "2px", background: "#98a4b6" } }));

var right = el("div", { style: {
  width: rightW + "px", flex: "0 0 auto", background: "#fff",
  overflowY: "auto", padding: "14px", display: "none", minWidth: "0" } });

gutter.addEventListener("mousedown", function (ev) {
  ev.preventDefault();
  /* startW is the width we last set, not the pane's measured width. The pane
   * has padding and no border-box, so its rect is 28px wider than its style
   * width — measuring here and assigning there made every drag overshoot by
   * that much, and the error compounded across drags. */
  var startX = ev.clientX, startW = rightW;
  var prev = document.body.style.cursor;
  document.body.style.cursor = "col-resize";
  function move(e) {
    // Dragging left widens the right pane, so the delta is inverted. The
    // lower bound keeps the pane usable; the upper leaves the roster visible.
    var w = Math.round(startW - (e.clientX - startX));
    var max = Math.max(360, body.getBoundingClientRect().width - 320);
    rightW = Math.max(320, Math.min(max, w));
    right.style.width = rightW + "px";
  }
  function up() {
    document.removeEventListener("mousemove", move, true);
    document.removeEventListener("mouseup", up, true);
    document.body.style.cursor = prev;
    try { localStorage.setItem(RIGHTW_KEY, String(rightW)); } catch (e) {}
  }
  document.addEventListener("mousemove", move, true);
  document.addEventListener("mouseup", up, true);
});

function setRightOpen(open) {
  if (!open) rightShows = null;      // see restRight
  right.style.display = open ? "block" : "none";
  gutter.style.display = open ? "block" : "none";
  if (open) right.style.width = rightW + "px";
}

body.appendChild(side); body.appendChild(main);
body.appendChild(gutter); body.appendChild(right);

var gearBtn = toolBtn("⚙", function () {
  drawerOpen(!drawerIsOpen());
});
gearBtn.title = "Settings";

toolBtn("✕", function () { app.remove(); });
