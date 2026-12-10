/* ---- Release channel: the regular version, or testing ----------------------
 *
 * Pages serves two builds of this program: main at <site>/console.js, and the
 * testing branch at <site>/testing/console.js, with a hub.html beside each.
 * The bookmark everyone has loads the first. A Settings switch writes
 * CHANNEL_KEY, and from then on the regular build hands over to the testing
 * one before drawing anything, so trying a change never means installing a
 * second bookmark. A dedicated testing bookmark, from <site>/testing/, also
 * works, and needs no switch.
 *
 * The hand-over is one way, regular to testing. The testing build never sends
 * anyone back, so someone using the testing bookmark stays on testing whatever
 * the switch says.
 *
 * localStorage belongs to the page's origin, so Faculty and Student
 * Self-Service each remember the choice separately. Only the faculty side has
 * a Settings drawer; the GPA bridge stays on whichever build its bookmark
 * loaded. Both builds' hubs are on the same origin and share one
 * BroadcastChannel, so a testing console still finds a regular bridge, as long
 * as testing has not changed what they say to each other.
 *
 * build.py writes `if (switchChannel()) return;` straight after this file, for
 * the reason it writes the seam at 70: a top-level return is not valid in a
 * fragment on its own.
 */

var CHANNEL_KEY = "banner_plus_channel";
var TESTING = /\/testing\/$/.test(HOME);

function channelWanted() {
  try { return localStorage.getItem(CHANNEL_KEY) === "testing"; } catch (e) { return false; }
}

/* Load the other build into this page. The new copy replaces this one's
 * overlay as it starts, the way a second click of the bookmark does. */
function loadBuild(testing) {
  var base = TESTING ? HOME.replace(/testing\/$/, "") : HOME;
  var s = document.createElement("script");
  s.src = base + (testing ? "testing/" : "") + "console.js?v=" + Date.now();
  s.onerror = function () {
    if (!testing) return;
    try { localStorage.removeItem(CHANNEL_KEY); } catch (e) {}
    alert("Banner Plus could not load the testing version, so it is back on " +
          "the regular one. Click the bookmark again.");
  };
  document.body.appendChild(s);
}

/* True if the testing build has been asked for and is now loading instead of
 * this one. Never from devserve.py: what runs from loopback is the source being
 * edited, and that is what its author wants to see. */
function switchChannel() {
  if (TESTING || !channelWanted()) return false;
  var host = "";
  try { host = new URL(HOME).hostname; } catch (e) {}
  if (host === "127.0.0.1" || host === "localhost") return false;
  loadBuild(true);
  return true;
}
