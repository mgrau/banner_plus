#!/usr/bin/env python3
"""Bundle the console and build the install page.

    python3 bookmarklet/build.py
    python3 bookmarklet/build.py --base https://mgrau.github.io/banner_plus

Writes docs/console.js, docs/hub.html and docs/index.html. The Publish
workflow runs this on every push to main and deploys docs/ to Pages, once the
tests pass; running it by hand is for looking at the result locally.

THE BUNDLE

src/*.js are fragments of one program, concatenated in filename order and
wrapped in a single IIFE. Each fragment is valid JavaScript on its own — they
hold function and var declarations, never half a function — so an editor can
parse one without the rest, but only the bundle runs.

The split is by job, not by size: 10-60 touch no DOM, 70 onwards draw. See the
header in src/00-header.js.

LOADER, NOT SELF-CONTAINED

The bookmark is a one-liner that injects console.js from this site, with a
cache-buster so a fix is live on the next click. The alternative — the whole
program encoded into the bookmark URL — means re-dragging the link after every
change, and the console is large enough that a 100 KB href stalled the Pages
build outright.

The trade is that a campus sending a script-src Content-Security-Policy would
block it. Browsers exempt bookmarklets from CSP but not the scripts a
bookmarklet injects. If that ever happens here, devserve.py serves the same
drag link from localhost.

ENCODING

Everything HTML-special is percent-encoded. Leaving "&" raw once corrupted a
shipped bookmarklet: an href is parsed as an HTML attribute before anything
treats it as a URL, so the parser turned the string "&quot;" inside the script
back into a quote character. The build verifies its own output by re-reading
the finished page and decoding it the way a browser would.
"""

from __future__ import annotations

import argparse
import html as html_lib
import re
import subprocess
from pathlib import Path
from urllib.parse import quote, unquote

HERE = Path(__file__).resolve().parent
SRC = HERE / "src"
ROOT = HERE.parent
DOCS = ROOT / "docs"

BOOKMARKLET = "console.js"


def default_base() -> str | None:
    """Where Pages will serve docs/, worked out from the git remote.

    The base is baked into the bookmark's href, so getting it wrong ships a
    link to a URL that does not exist — and the failure surfaces as "could not
    load console.js" on someone else's machine, days later. Deriving it beats
    remembering to pass --base.
    """
    try:
        url = subprocess.run(["git", "-C", str(ROOT), "remote", "get-url", "origin"],
                             capture_output=True, text=True, check=True).stdout.strip()
    except Exception:
        return None
    m = (re.match(r"git@github\.com:([^/]+)/(.+?)(?:\.git)?$", url) or
         re.match(r"https://github\.com/([^/]+)/(.+?)(?:\.git)?$", url))
    return f"https://{m.group(1)}.github.io/{m.group(2)}" if m else None

# Characters that must never reach an href unencoded, because the HTML parser
# decodes the attribute before the URL layer sees it.
_UNSAFE_IN_HREF = "&<>\"'"
_SAFE = "".join(c for c in "!$&()*+,-./:;=?@_~'" if c not in _UNSAFE_IN_HREF)


def number(p: Path) -> int:
    m = re.match(r"(\d+)", p.name)
    return int(m.group(1)) if m else 10**6


def fragments() -> list[Path]:
    """src/*.js in numeric order — 90 before 100, which a plain sort gets wrong."""
    files = sorted(SRC.glob("*.js"), key=lambda p: (number(p), p.name))
    if not files:
        raise SystemExit(f"no fragments in {SRC}")
    return files


# Fragments numbered below this only talk to Banner; from here on they draw
# the console. On the student host the bundle is the GPA bridge, which needs
# the first half and must not run any of the second — see bundle().
DRAWS_FROM = 70

# After this fragment, and before anything else runs, the regular build hands
# over to the testing one if Settings asked for it. src/15-channel.js says why.
CHANNEL_AT = 15


def bundle() -> str:
    """Concatenate the fragments into one runnable script.

    00-header.js is a comment block and stays outside the IIFE, so the file
    opens with what it is. Everything after it is indented into the wrapper.

    At the seam between the data layer and the drawing, the bundle asks
    openBridge() whether this is the student host, and stops there if it is.
    The line is written here rather than in a fragment because a top-level
    return is not valid on its own, and every fragment has to be. Function
    declarations below it are still hoisted, so nothing above can find one
    missing; only the statements that draw are skipped.
    """
    files = fragments()
    head, body = files[0], files[1:]
    out = [head.read_text(encoding="utf-8").rstrip("\n"), "",
           "(function () {", '  "use strict";', ""]
    seamed = switched = False
    for f in body:
        if not switched and number(f) > CHANNEL_AT:
            out += ["  // ---- the channel " + "-" * 56,
                    "  // The testing build has been asked for (src/15-channel.js), and is",
                    "  // loading in place of this one.",
                    "  if (switchChannel()) return;", ""]
            switched = True
        if not seamed and number(f) >= DRAWS_FROM:
            out += ["  // ---- the seam " + "-" * 59,
                    "  // Above, the data layer; below, the console. On the student host",
                    "  // the program is the GPA bridge (src/65-bridge.js), and it ends here.",
                    "  if (openBridge()) return;", ""]
            seamed = True
        out.append("  // ---- src/%s %s" % (f.name, "-" * max(0, 62 - len(f.name))))
        for line in f.read_text(encoding="utf-8").rstrip("\n").split("\n"):
            out.append(("  " + line) if line.strip() else "")
        out.append("")
    out.append("})();")
    return "\n".join(out).replace("__VERSION__", version()) + "\n"


def version() -> str:
    """Which release this is, from the newest v* tag behind HEAD.

    A release is a tag on main, so there is no file to edit and forget. At the
    tag itself this is the bare number, "1.2.0". Anything else — the testing
    branch, main between releases, a dev build — carries its commit as semver
    build metadata, "1.2.0+abc1234", because calling it 1.2.0 would claim it is
    something it is not. Before the first tag, and outside a git checkout, the
    number is 0.0.0.
    """
    def git(*args):
        return subprocess.run(["git", "-C", str(ROOT)] + list(args),
                              capture_output=True, text=True).stdout.strip()
    sha = git("rev-parse", "--short=7", "HEAD")
    tag = git("describe", "--tags", "--match", "v[0-9]*", "--abbrev=0")
    num = tag[1:] if tag else "0.0.0"
    if tag and git("rev-parse", tag + "^{commit}") == git("rev-parse", "HEAD"):
        return num
    return num + ("+" + sha if sha else "")


# Published beside console.js, which frames it out of sight in each Banner tab
# it runs in, so the console and the GPA bridge find each other whichever was
# opened first. A tab can message only a window it already holds — the one that
# opened it, or one it opened — and every copy of this page framed in the same
# browser shares one BroadcastChannel, so two tabs meet here without holding
# anything.
#
# It keeps the one rule postMessage keeps: a message names the origin it is
# for, and is handed only to a tab of that origin. The origin it came from is
# read off the message event, never off the message, so no page can pass itself
# off as Faculty Self-Service. Nothing is fetched or stored, and nothing leaves
# the browser. See src/65-bridge.js.
HUB_NAME = "hub.html"
HUB = """<!doctype html>
<meta charset="utf-8">
<title>Banner Plus, between tabs</title>
<script>
(function () {
  var mine = null;                   // the origin of the tab framing this copy
  var ch = new BroadcastChannel("banner-plus");
  addEventListener("message", function (ev) {
    var d = ev.data;
    if (parent === window || ev.source !== parent || !d || typeof d.toOrigin !== "string") return;
    mine = ev.origin;
    ch.postMessage({ fromOrigin: ev.origin, toOrigin: d.toOrigin, m: d.m });
  });
  ch.onmessage = function (ev) {
    var d = ev.data;
    if (!mine || !d || d.toOrigin !== mine) return;
    try { parent.postMessage({ fromOrigin: d.fromOrigin, m: d.m }, mine); } catch (e) {}
  };
})();
</script>
"""


# Where the bookmark goes when it is clicked anywhere but Banner: Student
# Self-Service, whose GPA bridge opens Faculty Self-Service in turn. ODU's,
# since this is built against ODU's Banner; change it with the endpoint names if
# you are porting this.
#
# Banner has no page here for faculty until a student is picked. The profile
# with no studentId forwards to classListApp/classListPage, which this host
# does not have, and says "Sorry, This page is not available." That is still
# the student host, signed in, which is all the bridge needs. Asking for the
# profile rather than for that page keeps this working if Banner ever does
# give faculty a page here.
STUDENT_URL = "https://studentssb-prod.ec.odu.edu/StudentSelfService/ssb/studentProfile"


def loader(base: str, name: str, student: str = STUDENT_URL,
           unreachable: str | None = None) -> str:
    """The bookmark itself: a few lines that fetch the real program.

    WHY IT CANNOT OPEN BANNER AND INJECT IN ONE CLICK

    A bookmarklet runs in whatever page is open. Navigating away destroys the
    context it is running in, so there is no "after the page loads" to inject
    into — the script that would do the injecting no longer exists. Opening
    Banner in a new window instead keeps this code alive, but the new window is
    a different origin, and same-origin policy means the opener cannot reach
    into its document. Both doors are shut, and they are shut on purpose: a
    page that could inject script into any site you visit is the exact thing
    the policy exists to prevent. Doing it properly needs a browser extension,
    which is an install.

    So: clicked anywhere else, it opens Student Self-Service in a new tab and
    leaves the page it was clicked on alone. Chrome allows one new tab per
    click, so it opens the one that leads to the other. Clicked there, the
    bookmark is the GPA bridge, which opens Faculty Self-Service in front; clicked
    there, it is the console, already connected. Three clicks, and no going back
    and forth between tabs. If the new tab is blocked, this one goes instead.
    The student tab opens on Banner's "not available" page; see STUDENT_URL.

    unreachable replaces the alert for a console.js that will not load.
    """
    base = base.rstrip("/")
    unreachable = unreachable or (
        "Banner Plus could not load " + name + " from " + base + ".\\n\\nEither the "
        "site is unreachable, or this page blocked the script \\u2014 check the "
        "browser console for a Content-Security-Policy error.")
    js = (
        "(function(){"
        # Banner's own pages, by host or by path, so it also works on an
        # install that is not ODU's. Student Self-Service counts: there the
        # same script is the GPA bridge (src/65-bridge.js).
        "if(!/(faculty|student)ssb|\\/(Faculty|Student)SelfService/i"
        ".test(location.host+location.pathname)){"
        "var u='" + student + "';"
        "if(!window.open(u,'_blank'))location.href=u;return;}"
        "var d=document,s=d.createElement('script');"
        "s.src='" + base + "/" + name + "?v='+Date.now();"
        "s.onerror=function(){alert('" + unreachable + "');};"
        "d.body.appendChild(s);"
        "})();"
    )
    return "javascript:" + quote(js, safe=_SAFE)


def decodes_back(href: str, expected: str) -> bool:
    """What the browser will run: HTML-unescape the attribute, then URL-decode."""
    return unquote(html_lib.unescape(href))[len("javascript:"):] == expected


# ---- the cartoon ----------------------------------------------------------
#
# A drawing of the console rather than a screenshot, because a screenshot of
# this is a roster: real names, real faces, real grades. It is also the one
# picture that cannot go stale in the embarrassing direction — nobody expects a
# cartoon to match the build exactly.
#
# The colours are the console's own, lifted from src/10-core.js, so the drawing
# is at least the right thing in the right hues.

RAMP = ["#cde2fb", "#9ec5f4", "#6da7ec", "#3987e5", "#256abf", "#104281"]
CAT = ["#2a78d6", "#1baf7a", "#4a3aa7", "#e34948", "#eb6834", "#008300"]

# How free each half-hour is, Mon-Fri, 9am to well after lunch. Mid-morning is
# solid teaching; the afternoon opens up. Invented, but the shape is real.
FREE = [
    [1, 3, 1, 3, 2], [0, 2, 0, 2, 1], [0, 2, 0, 2, 1], [1, 1, 1, 1, 2],
    [2, 1, 2, 1, 3], [3, 0, 3, 0, 3], [3, 0, 3, 0, 4], [4, 2, 4, 2, 4],
    [5, 4, 5, 4, 5], [5, 5, 5, 5, 5], [4, 5, 4, 5, 4], [3, 4, 3, 4, 3],
    [4, 4, 4, 4, 5], [5, 5, 5, 5, 5],
]

CLASSES = [("PHYS 101", 118, 34), ("PHYS 226", 104, 29), ("PHYS 232", 110, 22),
           ("PHYS 420", 96, 11)]
GROUPS = [(92, 62), (78, 48)]


def tint(hex_color: str) -> str:
    """The console's own washed-out background for a category colour."""
    r, g, b = (int(hex_color[i:i + 2], 16) for i in (1, 3, 5))
    return "#%02x%02x%02x" % tuple(round(c + (255 - c) * 0.88) for c in (r, g, b))


def face(x: float, y: float, size: float) -> str:
    """A photograph, of nobody."""
    cx, r = x + size / 2, size * 0.17
    return (f'<rect x="{x}" y="{y}" width="{size}" height="{size}" rx="5" fill="#e8eaee"/>'
            f'<circle cx="{cx}" cy="{y + size * 0.38}" r="{r}" fill="#c2c8d2"/>'
            f'<path d="M{x + size * 0.18} {y + size} '
            f'a{size * 0.32} {size * 0.34} 0 0 1 {size * 0.64} 0 Z" fill="#c2c8d2"/>')


def bar(x: float, y: float, w: float, h: float, fill: str, rx: float = None) -> str:
    rx = h / 2 if rx is None else rx
    return f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="{rx}" fill="{fill}"/>'


def mockup() -> str:
    """An SVG drawing of the console, with three labels pointing into it."""
    p = []                                     # pieces, in painting order

    # --- window chrome -----------------------------------------------------
    p.append('<clipPath id="win"><rect x="8" y="8" width="884" height="452" rx="14"/></clipPath>')
    p.append('<g clip-path="url(#win)">')
    p.append('<rect x="8" y="8" width="884" height="452" fill="#eef1f6"/>')
    p.append('<rect x="8" y="8" width="884" height="34" fill="#e3e8f0"/>')
    for i, c in enumerate(("#f0655a", "#f5be4f", "#5bc75d")):
        p.append(f'<circle cx="{28 + i * 18}" cy="25" r="5.5" fill="{c}"/>')
    p.append(bar(92, 17, 320, 16, "#f7f9fc", 8))
    p.append('<text x="104" y="29" class="w-url">facultyssb-prod.ec.odu.edu</text>')

    # --- app toolbar -------------------------------------------------------
    p.append('<rect x="8" y="42" width="884" height="36" fill="#1f2430"/>')
    p.append('<text x="24" y="65" class="w-brand">Banner Plus</text>')
    p.append('<rect x="122" y="51" width="98" height="19" rx="5" fill="#161a23" stroke="#3b455a"/>')
    p.append('<text x="131" y="65" class="w-pill">Fall 2026</text>')
    p.append('<path d="M206 58l5 5 5-5" stroke="#9fb4d0" stroke-width="1.4" fill="none"/>')
    p.append('<text x="236" y="65" class="w-status">38 students &#183; 36 photos</text>')
    p.append('<circle cx="866" cy="60" r="9" fill="none" stroke="#3b455a"/>')
    p.append('<circle cx="866" cy="60" r="3" fill="#9fb4d0"/>')
    p.append('<rect x="8" y="78" width="884" height="3" fill="#2b3444"/>')
    p.append('<rect x="8" y="78" width="548" height="3" fill="#4c8dff"/>')

    # --- panes -------------------------------------------------------------
    p.append('<rect x="8" y="81" width="168" height="379" fill="#ffffff"/>')
    p.append('<rect x="632" y="81" width="260" height="379" fill="#ffffff"/>')
    p.append('<rect x="630" y="81" width="4" height="379" fill="#dde3ec"/>')

    # sidebar: my classes, then groups
    p.append('<text x="22" y="103" class="w-label">MY CLASSES</text>')
    y = 110
    for i, (_name, w, _n) in enumerate(CLASSES):
        if i == 0:
            p.append(f'<rect x="14" y="{y - 4}" width="156" height="32" rx="6" fill="#e7f0fd"/>')
            p.append(f'<rect x="14" y="{y - 4}" width="3" height="32" fill="#2a78d6"/>')
        p.append(bar(24, y + 2, w * 0.62, 7, "#41556f", 3.5))
        p.append(bar(24, y + 14, w, 5, "#c7d0dd", 2.5))
        p.append(f'<text x="162" y="{y + 9}" class="w-count">{_n}</text>')
        y += 34
    p.append(f'<text x="22" y="{y + 12}" class="w-label">GROUPS</text>')
    y += 20
    for w, sub in GROUPS:
        p.append(bar(24, y + 2, w, 7, "#41556f", 3.5))
        p.append(bar(24, y + 14, sub, 5, "#c7d0dd", 2.5))
        y += 32
    p.append(f'<rect x="14" y="{y}" width="156" height="24" rx="6" fill="none" '
             f'stroke="#c7d0dd" stroke-dasharray="4 3"/>')

    # main: header, then a grid of faces that runs off the bottom edge
    p.append(bar(190, 96, 116, 11, "#16191f", 5))
    p.append(bar(316, 99, 62, 7, "#9aa1ab", 3.5))
    p.append('<rect x="470" y="94" width="70" height="17" rx="6" fill="#2a78d6"/>')
    for i, x in enumerate((548, 590)):
        p.append(f'<rect x="{x}" y="94" width="{36 if i else 34}" height="17" rx="6" '
                 f'fill="#ffffff" stroke="#c7d0dd"/>')
    for row in range(3):
        for col in range(4):
            x, cy = 190 + col * 110, 124 + row * 144
            p.append(f'<rect x="{x}" y="{cy}" width="98" height="132" rx="8" '
                     f'fill="#ffffff" stroke="#d8dde5"/>')
            p.append(face(x + 5, cy + 6, 88))
            p.append(bar(x + 7, cy + 100, 60 + (col * 7 + row * 11) % 26, 7, "#41556f", 3.5))
            c = CAT[(col + row * 3) % len(CAT)]
            p.append(f'<rect x="{x + 7}" y="{cy + 112}" width="{48 + (col * 13) % 22}" '
                     f'height="12" rx="4" fill="{tint(c)}" stroke="{c}"/>')

    # right pane: the free-time heatmap
    p.append(bar(648, 100, 88, 10, "#16191f", 5))
    p.append(bar(648, 116, 168, 6, "#9aa1ab", 3))
    for i, d in enumerate("MTWRF"):
        p.append(f'<text x="{682 + i * 42}" y="140" class="w-day">{d}</text>')
    for r, row in enumerate(FREE):
        yy = 146 + r * 15
        if r % 4 == 0:
            p.append(f'<text x="656" y="{yy + 9}" class="w-time">{9 + r // 2}</text>')
        for c, step in enumerate(row):
            p.append(f'<rect x="{662 + c * 42}" y="{yy}" width="40" height="13" rx="2" '
                     f'fill="{RAMP[step]}"/>')
    for i, c in enumerate(RAMP):
        p.append(f'<rect x="{662 + i * 16}" y="{364}" width="14" height="8" rx="2" fill="{c}"/>')
    p.append('<rect x="648" y="384" width="236" height="52" rx="7" fill="#fafbfd" stroke="#e6eaf0"/>')
    p.append(bar(658, 394, 96, 7, "#16191f", 3.5))
    p.append(bar(658, 408, 40, 6, "#1b7a4b", 3))
    p.append(bar(704, 408, 128, 6, "#c7d0dd", 3))
    p.append(bar(658, 420, 52, 6, "#b3261e", 3))
    p.append(bar(716, 420, 96, 6, "#c7d0dd", 3))
    p.append("</g>")
    p.append('<rect x="8" y="8" width="884" height="452" rx="14" fill="none" class="w-edge"/>')

    # --- labels pointing into it -------------------------------------------
    for x, text in ((92, "your classes"), (404, "faces, not rows"),
                    (762, "when everyone is free")):
        p.append(f'<circle cx="{x}" cy="462" r="3" class="w-dot"/>')
        p.append(f'<path d="M{x} 462 L{x} 492" class="w-lead"/>')
        p.append(f'<text x="{x}" y="512" class="w-cal">{text}</text>')

    return ('<svg class="shot" viewBox="0 0 900 528" role="img" '
            'aria-label="A drawing of Banner Plus: a term of classes down the left, '
            'a roster of photographs in the middle, and a shared free-time heatmap '
            'on the right.">' + "".join(p) + "</svg>")


PAGE = """<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Banner Plus</title>
<style>
  :root {
    color-scheme: light dark;
    --ink:#101622; --dim:#5d6a7d; --faint:#8e9aab; --line:#e0e6f0;
    --bg:#eef2fb; --bg2:#f9fbff; --card:#ffffff;
    --accent:#2f6bdd; --accent2:#63a0ff; --deep:#1b2540;
    --shadow:rgba(24,44,92,.18);
    --chrome:#dfe5f0; --chrome-ink:#7c8798;
  }
  @media (prefers-color-scheme: dark) {
    :root {
      --ink:#eaeff8; --dim:#9aa7bb; --faint:#6d7a8d; --line:#232c3e;
      --bg:#0b0f1a; --bg2:#10151f; --card:#151b28;
      --accent:#5b93ff; --accent2:#8fb8ff; --deep:#0a0e18;
      --shadow:rgba(0,0,0,.6);
      --chrome:#1b2231; --chrome-ink:#5f6b7d;
    }
  }
  * { box-sizing:border-box }
  html,body { margin:0 }
  body {
    background:
      radial-gradient(900px 480px at 12% -8%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 70%),
      radial-gradient(760px 440px at 92% 4%, color-mix(in srgb, var(--accent2) 14%, transparent), transparent 70%),
      linear-gradient(var(--bg), var(--bg2));
    background-attachment: fixed;
    color:var(--ink);
    font:16px/1.55 -apple-system,BlinkMacSystemFont,"Segoe UI",Inter,Arial,sans-serif;
    -webkit-font-smoothing:antialiased;
  }
  main { max-width:60rem; margin:0 auto; padding:3.4rem 1.25rem 3rem }

  /* ---- hero ---------------------------------------------------------- */
  .hero { text-align:center; margin-bottom:2.4rem }
  h1 { font-size:clamp(2.4rem,7vw,4rem); margin:0; letter-spacing:-.045em; font-weight:800;
       background:linear-gradient(180deg, var(--ink), color-mix(in srgb, var(--ink) 62%, var(--accent)));
       -webkit-background-clip:text; background-clip:text; color:transparent }
  .tag { color:var(--dim); font-size:1.14rem; margin:.7rem auto 0; max-width:32rem }

  /* ---- the drag target ------------------------------------------------ */
  .install { margin:0 auto 1rem; max-width:34rem }
  .browser { border:1px solid var(--line); border-radius:14px; overflow:hidden;
             background:var(--card); box-shadow:0 18px 44px -20px var(--shadow) }
  .toolbar { display:flex; align-items:center; gap:.4rem; padding:.55rem .8rem;
             background:var(--chrome) }
  .toolbar i { width:9px; height:9px; border-radius:50%; background:var(--chrome-ink);
               opacity:.45; display:block }
  .toolbar i:first-child { margin-right:.15rem }
  .marks { display:flex; align-items:center; gap:.5rem; padding:.42rem .8rem;
           background:color-mix(in srgb, var(--chrome) 55%, var(--card));
           border-bottom:1px solid var(--line); font-size:.76rem; color:var(--faint) }
  .marks b { font-weight:500; display:flex; align-items:center; gap:.25rem; white-space:nowrap }
  .marks b::before { content:""; width:11px; height:11px; border-radius:3px;
                     background:var(--chrome-ink); opacity:.4 }
  .slot { margin-left:auto; border:1.5px dashed var(--accent); border-radius:5px;
          padding:.1rem .6rem; color:var(--accent); font-weight:600;
          animation:pulse 2.4s ease-in-out infinite }
  @keyframes pulse { 0%,100%{opacity:.45} 50%{opacity:1} }
  .stage { position:relative; display:flex; align-items:center; justify-content:center;
           padding:3.4rem 1rem 2.3rem;
           background:repeating-linear-gradient(45deg, transparent 0 9px,
             color-mix(in srgb, var(--line) 40%, transparent) 9px 10px) }
  .bm { flex:0 0 auto; padding:.72rem 1.5rem; border-radius:11px;
        font-weight:700; font-size:1.06rem; letter-spacing:-.01em;
        color:#fff !important; text-decoration:none; cursor:grab; white-space:nowrap;
        background:linear-gradient(180deg,var(--accent2),var(--accent));
        box-shadow:0 1px 0 rgba(255,255,255,.45) inset, 0 10px 22px -10px var(--shadow);
        transition:transform .12s ease }
  .bm:hover { transform:translateY(-2px) }
  .bm:active { cursor:grabbing; transform:translateY(0) }
  /* The arrow leaves the button's right edge and swoops up to the slot in the
     bar. It is a flex item in the same row as the button rather than something
     absolutely positioned over the card, so it starts where the button ends
     whatever the button's width — the old version guessed at that position and
     missed it on any card narrower than a laptop.

     Two wants that fight: the button belongs in the middle of the window, and
     the arrow belongs on its right. Centring the pair would push the button
     left by half an arrow. So an empty span on the other side mirrors whatever
     the arrow's side adds — same growth, and a basis equal to the half-head
     that sticks out past the curve — and the button lands in the centre with
     the arrow owning the space to its right.

     The stroke fades in along its length, so the line reads as leaving the
     button rather than merely spanning the gap. */
  .lead { flex:1 1 .5625rem; min-width:0 }
  .hook { flex:1 1 0; min-width:0; height:4.75rem;
          align-self:flex-start; margin-top:-2.6rem;
          color:var(--accent); pointer-events:none; overflow:visible }
  .hook path { fill:none; stroke:url(#fade); stroke-width:2.2; stroke-linecap:round;
               stroke-dasharray:5 6; animation:crawl 1s linear infinite }
  .hook circle { fill:currentColor; opacity:.3 }
  @keyframes crawl { to { stroke-dashoffset:-22 } }
  /* The head is its own square SVG so that stretching the curve to fit the
     card cannot stretch the arrowhead with it. The curve ends going straight
     up, which is the one direction a fixed head can be sure of: squeezing the
     card compresses the curve horizontally and steepens every other angle in
     it, but vertical stays vertical.

     Sitting the head exactly on the end of the line takes two things. The path
     ends at the right edge of its viewBox, because that is the only x whose
     position does not depend on how far the box was stretched — an end two
     thirds along lands two pixels off on a wide card and further off on a
     wider one. And every length here is in rem, including the head's own box,
     so the whole drawing scales as one if the reader's default font is not
     16px: the head's apex is 2/18ths down its box, the line ends 6/76ths down
     the hook, and -2.35rem is the difference. */
  .tip { flex:0 0 1.125rem; width:1.125rem; height:1.125rem; align-self:flex-start;
         margin:-2.35rem 0 0 -.5625rem; color:var(--accent); pointer-events:none }
  .tip polygon { fill:currentColor }
  @media (prefers-reduced-motion: reduce) {
    .hook path, .slot { animation:none }
  }
  /* No bookmarks bar to drag to on a phone, and a 50px-wide arrow is a smudge. */
  @media (max-width: 26rem) { .hook, .tip { display:none } }
  .step { text-align:center; color:var(--dim); font-size:.95rem; margin:.9rem 0 0 }
  .step b { color:var(--ink); font-weight:600 }

  /* ---- the cartoon ---------------------------------------------------- */
  .figure { margin:3.2rem 0 0; overflow-x:auto }
  .shot { display:block; width:100%; min-width:640px; height:auto }
  .w-edge { stroke:var(--line) }
  .w-url { font:9px ui-monospace,Menlo,monospace; fill:#8b95a6 }
  .w-brand { font:700 13px -apple-system,Segoe UI,Arial,sans-serif; fill:#eceff4 }
  .w-pill { font:10.5px -apple-system,Segoe UI,Arial,sans-serif; fill:#eceff4 }
  .w-status { font:10.5px -apple-system,Segoe UI,Arial,sans-serif; fill:#9fb4d0 }
  .w-label { font:700 8.5px -apple-system,Segoe UI,Arial,sans-serif; fill:#6b7280;
             letter-spacing:.09em }
  .w-count { font:700 9.5px -apple-system,Segoe UI,Arial,sans-serif; fill:#2a78d6;
             text-anchor:end }
  .w-day  { font:700 9.5px -apple-system,Segoe UI,Arial,sans-serif; fill:#6b7280;
            text-anchor:middle }
  .w-time { font:8.5px -apple-system,Segoe UI,Arial,sans-serif; fill:#9aa1ab; text-anchor:end }
  .w-cal  { font:600 15px -apple-system,Segoe UI,Arial,sans-serif; fill:var(--dim);
            text-anchor:middle }
  .w-lead { stroke:var(--line); stroke-width:1.5 }
  .w-dot  { fill:var(--accent) }

  /* ---- footer --------------------------------------------------------- */
  .fine { text-align:center; color:var(--faint); font-size:.86rem; margin:2.4rem auto 0;
          max-width:34rem; line-height:1.6 }
  footer { margin-top:1.6rem; text-align:center; color:var(--faint); font-size:.84rem }
  footer .repo { display:inline-flex; align-items:center; gap:.45rem;
                 padding:.42rem .85rem; border:1px solid var(--line); border-radius:999px;
                 background:var(--card); color:var(--ink); text-decoration:none;
                 font-weight:600; font-size:.86rem;
                 box-shadow:0 8px 20px -14px var(--shadow);
                 transition:transform .12s ease, border-color .12s ease }
  footer .repo:hover { border-color:var(--accent); transform:translateY(-1px) }
  footer .repo svg { width:16px; height:16px; fill:currentColor; flex:0 0 auto }
  footer p { margin:.9rem 0 0 }
</style></head>
<body><main>

<div class="hero">
  <h1>Banner Plus</h1>
  <p class="tag">Your rosters as faces, your advisees as a group, and everyone's
  free hour &mdash; inside the Banner you already use.</p>
</div>

<div class="install">
  <div class="browser">
    <div class="toolbar"><i></i><i></i><i></i></div>
    <div class="marks"><b>ODU</b><b>Leo Online</b><b>Grades</b>
      <span class="slot">drop here</span></div>
    <div class="stage">
      <span class="lead"></span>
      <a class="bm" href="__HREF__" draggable="true">&#10022; Banner Plus</a>
      <svg class="hook" viewBox="0 0 160 76" preserveAspectRatio="none" aria-hidden="true">
        <defs><linearGradient id="fade" x1="0" y1="1" x2="1" y2="0">
          <stop offset="0" stop-color="currentColor" stop-opacity=".16"/>
          <stop offset=".6" stop-color="currentColor" stop-opacity=".8"/>
          <stop offset="1" stop-color="currentColor" stop-opacity="1"/>
        </linearGradient></defs>
        <circle cx="5" cy="64" r="3.2"/>
        <path d="M5 64 C 48 68, 98 67, 128 50 C 148 38, 159 22, 160 6"
              vector-effect="non-scaling-stroke"/>
      </svg>
      <svg class="tip" viewBox="0 0 18 18" aria-hidden="true">
        <polygon points="9,2 4.4,12.5 13.6,12.5"/>
      </svg>
    </div>
  </div>
  <p class="step"><b>Drag it to your bookmarks bar.</b> Then click it anywhere, and again
  in each Banner tab it opens, even the one that says the page is not available.<br>
  No install, no extension, no account.</p>
</div>

<div class="figure">__MOCKUP__</div>

<p class="fine">Runs in your browser on the Banner session you are already signed
in to. Nothing is uploaded &mdash; this page is static and has no server behind
it. What it shows you is a gradebook; treat it like one.</p>

<footer>
<a class="repo" href="__REPO__" rel="noopener">
<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 \
5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82\
-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07\
-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.42 \
7.42 0 0 1 2-.27c.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27\
.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 \
8.01 0 0 0 16 8c0-4.42-3.58-8-8-8Z"/></svg>
<span>__REPONAME__</span></a>
<p>Built against Ellucian Banner 9 at Old Dominion University.</p>
</footer>
</main></body></html>
"""


# On the install page built from the testing branch, which the Publish
# workflow serves at <site>/testing/.
TESTING_NOTE = (
    '<p style="margin:0 0 18px;padding:10px 14px;border-radius:8px;'
    'background:#fff4e0;color:#7a4a00;border:1px solid #f0c27a">'
    '<b>This is the testing version</b>: changes merged for trial and not yet '
    'released. You can install this bookmark beside the regular one, or keep the '
    'regular one and turn on <i>Use the testing version</i> in its Settings. '
    '<a href="../">The regular version</a>.</p>')


def repo_url(base: str) -> str:
    m = re.match(r"https?://([^.]+)\.github\.io/([^/]+)", base.rstrip("/"))
    return f"https://github.com/{m.group(1)}/{m.group(2)}" if m else base


def repo_name(url: str) -> str:
    """owner/repo, for the badge in the footer — or the bare host if it is not
    a GitHub URL, since a badge has to say where it goes."""
    m = re.match(r"https?://github\.com/(.+?)/?$", url)
    return m.group(1) if m else re.sub(r"^https?://", "", url).rstrip("/")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--base", default=None,
                    help="public URL docs/ is served from "
                         "(default: derived from the git remote)")
    args = ap.parse_args()

    base = args.base or default_base()
    if not base:
        raise SystemExit(
            "cannot work out where this will be served from — no github.com "
            "remote named origin.\nPass it: build.py --base https://<you>.github.io/<repo>")

    DOCS.mkdir(exist_ok=True)
    (DOCS / ".nojekyll").write_text("")   # Jekyll has no job here

    js = bundle()
    (DOCS / BOOKMARKLET).write_text(js, encoding="utf-8")
    (DOCS / HUB_NAME).write_text(HUB, encoding="utf-8")

    href = loader(base, BOOKMARKLET)
    repo = repo_url(base)
    if base.rstrip("/").endswith("/testing"):
        page = PAGE.replace('<div class="hero">', TESTING_NOTE + '<div class="hero">', 1)
        page = page.replace("<title>Banner Plus</title>", "<title>Banner Plus (testing)</title>", 1)
        page = page.replace("&#10022; Banner Plus</a>", "&#10022; Banner Plus testing</a>", 1)
    else:
        page = PAGE
    page = (page.replace("__HREF__", href)
                .replace("__MOCKUP__", mockup())
                .replace("__REPONAME__", repo_name(repo))
                .replace("__REPO__", repo))
    (DOCS / "index.html").write_text(page, encoding="utf-8")

    # Verify against the finished page, not the string just built: the failure
    # this guards against happens during HTML parsing.
    written = (DOCS / "index.html").read_text(encoding="utf-8")
    hrefs = re.findall(r'href="(javascript:[^"]*)"', written)
    if len(hrefs) != 1:
        raise SystemExit(f"expected 1 bookmarklet in the page, found {len(hrefs)}")
    if not decodes_back(hrefs[0], unquote(href[len("javascript:"):])):
        raise SystemExit("the link does not decode back to itself")
    # A placeholder that reaches the page is a link to nowhere, and it fails on
    # someone else's machine days later. Refuse to ship one.
    if "USERNAME" in written or "example.com" in written:
        raise SystemExit(f"the base URL looks like a placeholder: {base}")

    for f in fragments():
        print(f"  {f.name:20} {f.stat().st_size / 1024:6.1f} KB")
    print(f"bundled    {len(js.splitlines())} lines, {len(js) / 1024:.1f} KB -> {DOCS / BOOKMARKLET}")
    print("verified   the bookmarklet decodes correctly")
    print(f"serving as {base}/{BOOKMARKLET}")
    print(f"->         {DOCS / 'index.html'}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
