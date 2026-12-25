# Banner Plus

Banner holds the data. It just has no screen for the questions you actually ask.

A roster is a grid that scrolls forever, one face at a time. A student's history
is one flat list with no shape. Finding an hour when a group is free means
opening twelve schedules and comparing them by hand. None of that is missing
data — it is missing *joins*, and a page running inside Banner can do them.

Banner Plus is a bookmarklet. Click it on any Faculty Self-Service page and it
opens a workspace over Banner, using the session you are already signed in to;
click it anywhere else and it opens Banner for you. Nothing is installed and
nothing is uploaded.

**[Install it →](https://mgrau.github.io/banner_plus/)**

---

## What it does

**Your classes for a term**, in one list, with enrolment counts. It opens on
the term under way, not the newest Banner lists, which in November is already
next summer's. Terms are filtered to Spring/Summer/Fall, because Banner lists
every eight-week session and medical-school term it knows about and buries the
three you teach in.

**Rosters as a grid of faces.** Click one for detail; tick the corner to select,
or shift-click to select everyone between it and the last one you touched.
Or switch to a table — sortable, with resizable columns — when you are reading
rather than recognising. Drag a column's heading to move it, or drag its row in
**Columns**, which also hides the ones you don't need and resets the widths and
the order; double-click a column's edge to reset just that one. Name stays first.
**Year** says how long a student has been here by the term shown: the terms
since the one they were admitted in, summers included, at three to a year, so
under three is year 1 and under six year 2. **Semesters**, hidden until you tick
it in Columns, is that count of terms itself. Standing is Banner's count of
credits, which transfer credit moves; these two are the calendar's.
A class's table also has **Grade**: each student's grade in that class, with a
chip in the charts' colours. It is the final grade once there is one, and the
midterm grade, marked as such, until then. Both come from Banner's class list.
Sorted, it runs A+ down to F, then WF, then W. A group named after a class
("PHYS 231 lab crew") gets the column too, read off each student's
registration history: the latest time they took it, with the term beside the
grade when it isn't this one, or the term in the group's name if it has one.
When any of a class's students (or such a group's) has a grade, the right pane
shows how the grades fell: a bar per grade with how many and what share, the
average, and the DFW rate (D, F or a withdrawal). It uses final grades once
anybody has one, and midterms until then, and counts the students shown, so a
filter narrows it. Clicking a grade selects the students who got it. A student's
pane takes its place and gives it back when closed. Its × hides it, and
**Grades** in the header shows it again.
Shift-click more classes or groups in the sidebar to see them as one roster,
each student once, with the table saying which of them each came from.
Under **Filter**, narrow any of these by major (a double major counts under
both), by the academic year a student matriculated (Fall 2024
through Summer 2025 is 2024–25), by the term they were admitted in, by
the academic year they entered (their first fall or spring on record, which a
group member has where an admit term is missing), by their year here, or by
the courses they are registered for this term, withdrawals included, or the
courses they have never registered for in any term. The course lists have a
search box: type "PHY" for the PHYS courses and tick them all at once. Print, Scheduling and New
group then act on whoever the filters show.

**A student pane**: photograph, major, college, standing, admit term, the
major they held in every term on record — so a change of major shows — this
term's schedule with rooms, times and instructors, and the full registration
history laid out as a transcript — seasons across, academic years down, newest
first. With it open, the up and down arrow keys step to the previous and next
student in the roster, in the order shown.

**Pathways**, for advising errors. Advising errors are rarely a wrong course.
They are usually a right course not taken: a student who passed Calculus I and
wasn't put in Physics I. A pathway is a department's course sequence, typed
once under Settings → Pathways and saved under a name, "Physics majors" say:

```
grade C
MATH 102M | MATH 103M
MATH 162M
MATH 163 | MATH 166
MATH 211
MATH 212
PHYS 261 | PHYS 226 | PHYS 231?  after MATH 211 (same term)
PHYS 262 | PHYS 227 | PHYS 232?  after PHYS 261, MATH 212
PHYS 323 (fall)
```

Each line comes after the one above it. `|` separates courses that count the
same, and `?` marks one that counts but isn't the one to steer students to.
`after` is only for lines that don't simply follow the one above, where two
sequences run side by side and cross. It names that line's prerequisites,
`(same term)` allows one taken alongside, as with an override, and
`after nothing` starts a second ladder. `(fall)`, `(spring)` or `(fall, spring)`
after a course says when it is taught; a course with no mark is assumed to run
every term. PHYS 261 matches Banner's PHYS 261N.

A `major` line limits a pathway to students in those majors, so a department's
degrees don't judge each other's students: `major Physics | Astrophysics`.
Names are matched whole, with capitals ignored, and `*` stands for anything:
`major *phys*` takes in every major with "phys" in its name. A `level` line
does the same by level: `level Undergraduate` leaves graduate students out of a
bachelor's ladder. The level comes from the class list or curriculum, or else
from the courses on the student's latest term; a student nothing says anything
about is kept.

You can keep as many pathways as you like, each under its own name; untick one
to keep it without its filter, column and report. Nothing about any department
is built in: a pathway is text, and a department shares one by pasting it. They
are kept in this browser's localStorage, like groups.

As you type, the editor suggests courses by code ("PHYS 26") or by a word of
the title ("calc"). Banner gives faculty no catalogue to search, so the
suggestions are the courses the console has seen: your sections and every
registration history it has loaded. They are remembered between visits, as
codes and titles only.

Each pathway becomes a filter and a table column. Students are judged on their
registrations for the term shown:

- **Off track**: registered for nothing on the pathway, when there was
  something to take.
- **Behind**: passed the prerequisites for a step that runs this term, and not
  taking it.
- **Waiting**: the next step isn't taught this term ("PHYS 323 next offered in
  Fall").
- **On track** or **Complete**.
- Flagged **Not preferred** (in a `?` course), **Retaking**, **Must retake**
  (below the passing grade and not back in it yet), or **Could add (same term)**.

In the table each student's statuses are a chip: red for off track or behind,
yellow for not preferred or a retake, green otherwise. Sorting the column puts
the worst first.

Earlier terms with no grade yet count as passed, so in October you can select
Spring and see who is set up for it. Passing or being registered for a course
counts as having its prerequisites. That covers placement and AP or transfer
credit, which aren't in the registration history.

**Pathway report** (the clipboard icon above the roster) prints this for the selected students, or everyone shown,
grouped by status: off track at the top, complete at the bottom, with how far
each student has got in a column of its own. Print it, or save it as a PDF from
the print dialog.

**Shared free time.** Select any set of students and get a heatmap of when they
are collectively not in class, with the best windows listed. Pointed at a class
roster it answers the question office hours are really asking. Hovering a slot
names who is free and who is not.

**Charts.** The third view of a roster, beside Photos and Table: what the
students shown have taken, and how it went. A row per course and a column per
semester, twice over. **Enrolment by semester** is how many of these students
registered for the course each semester, with those who withdrew in grey at
the top of the bar, and **Grades by semester** is a histogram of the grades
they got, with every semester together at the end of the row. Grades are
coloured from blue for an A, through grey for a C, to red for an F. It opens on the six courses most of them have taken. **Courses** picks
others from a searchable list, sorted by how many of the students shown took
each or by course code, and the picks are remembered, as course codes and
nothing else.

Above the two grids, **Time here** counts the students shown by their year
here, or by the semesters they have behind them: the table's Year and
Semesters columns as a chart, each year in a deeper blue. It reads the admit term, so it is there before
the registrations have loaded.

Under it, charts of the students shown as a group. **Retention** is about
the course: for a class, or several shown together, it is the share of the
class who registered in each fall and spring after it, up to the term under
way, so last year's class can be opened in its own term to see who came back.
A group named after a course counts from the term each student took it, or
from the term in its name; anyone in it who hasn't taken it is left out. Any
other group has no course to count from, so each student counts from their
own first fall or spring. Summers are left out, because most students skip
them. Every bar is the height of the whole class or group. A bar's grey part
is the students who did not register, and clicking it selects them; a hatched
top is the ones who haven't had that many semesters yet, who are not counted
as gone. Registration histories cannot tell a graduate from someone who left:
both stop registering.
**GPA over time** is each student's GPA so far after each fall and spring from their own start,
a dot apiece, over a box from the lower to the upper quartile with the median
across it. Dots under 2.0 are red, and clicking a semester selects those
students. Like the student pane's GPA, it is worked out from the letter grades,
so it misses repeats and transfer credit.
**Majors over time** has a column for each fall and spring, oldest on the
left and the term shown on the right, with each student's major in each from
the first term on their record to their last. Bands join one semester to the
next, as wide as the students on them, and a band that changes major is drawn
stronger than one that stays. A summer counts towards the fall after it, and a
semester away keeps the major before it. Point at a band or a column's block
for the names; click to select them. It asks Banner for the major in every
term on each student's record, which the student pane's major history also
uses and shares, so a big group's first look waits on it.

**Outcomes** follows each entering class from the first fall or spring its
students registered in, and shows where they were a year, two, four and six
on: in the major, in another, graduated in the major or another, away for a
while and back later, or not enrolled. Counting from entry keeps the students
who have graduated or left in the picture, where a list of today's majors
loses them. Type the major to follow (`Physics | Astro*`, as a pathway's
`major` line takes it); it starts from a pathway's major line, or the major
most of the group entered in. Only students who entered in that major are
counted unless you tick to include the rest. Rows are entering years, or any
filter, so the same table splits by a column from a dropped file. Graduated
is a degree on the student's Student Self-Service profile, in the major Banner
had on file for its term; **Fetch degrees** asks for them, a student at a
time, through the bridge. Until they are in, a graduate looks like someone
who left, and the card says how many are in.

**Milestones** takes each pathway and counts, for every line, how many had
passed it by the end of their first year, second, third and fourth, counted
from entry. A year ends with its spring and counts once that spring's grades
are in; a summer course counts towards the year after. Clicking a count
selects those who had not.

**Gateway courses**, for the courses picked under Courses: who finished an
attempt, the DFW rate of first attempts, who took it again, who passed in the
end, and after a first attempt with a D, F or W, who took it again, who passed
later, and who registered for nothing afterwards with no degree to account
for it. Under it, two of the courses side by side: each student's last grade in
the first against how their first attempt at the second went, or whether they
took it at all, and how many semesters usually come between.

**Export summary** writes the outcomes, milestones and gateway tables as one
CSV for a department report: counts and shares, no names or UINs, and any
count under 10 written as `<10` with its share left out.

Point at a cell for the names behind it. Click a cell, or one bar of a
histogram, to select those students: the count above the roster follows, and
New group, Export, Scheduling and the printouts then act on them. Filters
narrow what is counted. It counts the students shown and nobody else, so the
enrolment is theirs and not the course's. Plus and minus fold into the letter,
W is every withdrawal, and a term under way shows who is registered and says
there are no grades yet.

**Groups.** Artificial classes built from students who share no section — a
research group, a set of advisees, everyone who took any of three courses. Tick
students in a roster and make a group of them, shift-click classes into one
view and make a group of everyone in it, drag students onto a group in the sidebar, or search by name and
paste UINs. Each way opens the same membership list before saving, because
building a group is not the same as being sure of it. They behave like a roster
everywhere else.

Or drop a file on the console: a CSV with a column of UINs, as Export writes or
as a department keeps its lists. Dropped anywhere, it opens a new group with
those students in it, named for the file. Dropped on a group in the sidebar, it
adds them to that group, and dropped while a group is being edited, to that
list. The ID column is found by its heading (UIN, ID, Banner ID, Student ID) or,
without one, by what its cells look like; commas, semicolons and tabs all work.
An Excel workbook has to be saved as CSV first. Excel drops a UIN's leading
zeros when it saves a CSV; the console puts them back when it has UINs of its
own to measure by (a class open, or a group already made), and says that it did.

The file's other columns come in too, when they hold categories: a Gender,
First generation or Scholarship column becomes a filter, and a way to split
the outcomes, for the students it names. A column with more than 20 different
values (an email, a GPA, a home town) is left out, and so is one named for a
filter Banner fills already, such as Major. They are held for the
session only and never saved; drop the file again after a reload.

A group loads at most its first 300 students, in the order they were added,
and the status line says how many it left out. Each student costs Banner about
five requests, and a group of several hundred has ended the Banner session
partway through. The limit is **Largest group to load** in Settings; 0 loads
everyone. Settings also keeps a log of the requests made to Banner: how many,
how fast, and when Banner first turned one away. It names routes and counts,
never students. **Copy** puts it on the clipboard for a bug report, and a view
that met trouble while it loaded says so in the status line. If Banner has
signed you out, the console notices within a few requests, stops asking, and
says to sign in again.

To keep Banner from signing you out, the console asks as fast as Banner keeps
up and slows down at the first sign of strain. Requests go out no faster than
20 a second (**Requests a second to Banner** in Settings), and student
searches, which is where every ended session began, no faster than 300 a minute
(**Searches a minute to Banner**). An error, no answer, or answers suddenly
taking three times as long halves both and holds everything for five seconds;
answers coming back cleanly earn the speed back. If Banner signs you out
anyway in the middle of a load, the search limit drops to three quarters of
the searches in the minute before, and stays there for the next session. After
3,000 requests in a session the console pauses, with a **Keep going** button
in the bar (**Pause after this many requests**). 0 turns any of these off.

Banner has no way to ask about many students at once outside a class list, so
a group student is one search, one registration history and one contact card.
Searches don't wait on the records loading (records go one at a time, since
Banner mixes them up otherwise), students on a class list already loaded this
session need no search, and in a group of 20 or more your class lists this
term are asked for, for the same reason. Meeting times are asked only by a
student's pane and the free-time view, and photos in a big view only as they
come into sight.

Groups of up to 300 load reliably, and that is the default for **Largest group
to load** in Settings; one of 700 has ended the Banner session partway
through. A student whose search or record fails while Banner strains is asked
once more before the load ends; any still missing are counted in the status
line, and clicking the group again asks for them again.

What you click goes first. Clicking a student, or a class, while a view is
still loading puts what it needs ahead of everything the load has waiting,
so the student's pane fills in at once, even for a group student the load
hasn't reached yet.

A group is on screen at once, from its UINs and the names it remembers, and
fills in as Banner answers: names, then registrations, majors and photos.
Everything fetched for a student is kept until the tab is closed, so opening
the group again, or a bigger slice of it, asks Banner nothing new. In a view
of more than 60 students, photos load as they scroll into sight. Year and
Semesters count from the admit term, which Banner gives only for students in
your sections; for anyone else they count from the first term on the
student's registration record, and say so in the cell's tooltip.

**Printable sheets**: a photo roster (the printer icon) with names, UINs and colour-coded majors —
five faces across by default, on a slider in settings, because how big a face
has to be to be recognised is a judgement about your room — and a free-time
sheet.

**Export** (the download icon) saves the selected students, or everyone shown,
as a CSV file of UINs and names, in the order on screen. That is all a group
is: drop the file on the console, or paste its UIN column into a group's paste
box, and the group is rebuilt, in this browser or a colleague's. The file names
students, so treat it as you would the roster itself.

### Handing a student to the planner

The student pane opens
[semester-planner](https://github.com/mgrau/semester-planner) with that
student's identity and every term of their registration history already in the
link — no clipboard, no pasting, no parser at the far end guessing at columns.

The record travels in the URL's **fragment**, which stays in the browser: it is
not sent in the HTTP request, so it never reaches GitHub's servers.

The planner creates the student if it has never seen them and updates them if it
has, showing the advisor what it would do before doing any of it. It keeps its
own work: an import never touches notes, prior credits, or any term beyond the
last one the link carries.

The payload is built in `bookmarklet/src/55-planner.js` and read by the
planner's `src/lib/import/bannerPlus.ts`. Those two files are a contract between
separately deployed apps, so the shape carries a version and the reader refuses
one it does not know — change either end and change the other.

### About GPA

The GPA under the transcript is the one its letter grades add up to, and the
console says so where it shows it. It is blind to repeats, grade forgiveness and
transfer credit, so it can disagree with the registrar.

The official number lives on the student self-service host, which is a different
origin with no CORS headers — a page on the faculty host cannot read it, and no
amount of cleverness inside that page changes that. What works is running on
both hosts: clicked in a Student Self-Service tab, the bookmark becomes a
bridge, a small strip that reads the registrar's GPA for the console, for every
student you open while it stays open.

The table has **GPA** and **Degree** columns, hidden until you tick them in
Columns. The same tab reads the degrees Banner has awarded off each student's
profile, and the student pane shows them with the student's facts, or says the
student has applied to graduate. While either column is shown and a tab is
connected, the table fills it in by itself, one student at a time, once the
rest of the view has loaded: the registrar's GPA, not the estimate, and the
degrees. It stops after three students in a row fail. Without a tab, a
**Connect Student Self-Service** button above the table opens one.

Click the bookmark in a Faculty Self-Service tab and in a Student Self-Service
tab, in either order, however the tabs were opened, and they find each other.
Two shortcuts open the second tab for you:

- **Start anywhere, or on the student side.** Clicked anywhere but Banner, the
  bookmark opens Student Self-Service in a new tab. Banner has no page there
  for faculty until a student is picked, so the tab says "Sorry, This page is
  not available." Click the bookmark there anyway: with no console open, it is
  the bridge, and opens Faculty Self-Service; click it there and the console
  comes up connected, with nothing to switch back to. (One tab at a time,
  because Chrome allows one new tab per click. If Chrome blocks Faculty
  Self-Service anyway, click the bookmark again in the student tab.)
- **Start in the console.** **Fetch**, beside GPA in the student pane, opens the
  student's profile in a new tab; click the bookmark there, then switch back.

Either way the second tab needs its own click. A page can open a tab on another
origin but never run anything in it — the rule that keeps any website from
scripting your other tabs — so the bookmark click there is the only way in,
short of an extension. It is asked for once, not once per student.

The tabs talk two ways at once: by `postMessage` when one opened the other, and
otherwise through a hub — `hub.html`, published beside `console.js` and framed
out of sight in both tabs — whose copies share a `BroadcastChannel`. The hub is
a static page; nothing passes through GitHub, and the messages stay in the
browser.

The bridge answers Faculty Self-Service and nothing else, going by the origin
the browser reports rather than anything a message claims. It asks for a fixed
list of things by name, one request at a time, and passes a refusal back
rather than retrying it. Without it, the pane offers Fetch, and the profile
link is still one click and always right. `bookmarklet/src/65-bridge.js` has
the details.

## The code

`bookmarklet/src/*.js` are fragments of one program, concatenated in filename
order and wrapped in a single IIFE by `build.py`. Each fragment is valid
JavaScript on its own — they hold function and `var` declarations, never half a
function — so an editor can parse one without the rest, but only the bundle runs.

| | |
| --- | --- |
| `10-core` | constants, DOM and formatting helpers |
| `15-channel` | the regular build, or hand over to the testing one |
| `20-api` | headers, the `/ssb` prefix resolver, GET and POST |
| `30-banner` | one function per endpoint; no DOM |
| `40-domain` | categories, GPA arithmetic, the free/busy map, the tallies behind the charts |
| `45-pathway` | course sequences, and where a student stands on one |
| `50-print` | the photo roster and free-time sheets |
| `55-planner` | building a semester-planner import link |
| `60-groups` | artificial classes, stored in localStorage |
| `65-bridge` | on the student host, the whole program: reads the registrar's GPA for the console |
| `70-shell` | the overlay: toolbar, progress, drawer, panes |
| `75-pathways` | the pathway editor, opened from Settings |
| `80-sidebar` | sections and groups, and the group editor |
| `90-roster` | the middle pane, as photos or as a table |
| `95-charts` | the middle pane as charts: enrolment and grades by course and semester |
| `96-cohort` | charts of the students shown as a group: retention, GPA over time, majors |
| `100-student` | the student pane and the transcript grid |
| `105-course` | the floating course pane — switched off; the file says why |
| `107-grades` | the right pane's grade distribution, for a class or a group named after a course |
| `110-scheduling` | shared free time |
| `120-load` | opening a section or a group |
| `130-boot` | terms, and starting up |

Files 10–60 touch no DOM and 70 onwards draw. The split falls there because a
change to how Banner answers should never be a change to how anything looks.
It is also where the bundle stops on the student host: `build.py` writes one
line at that seam, and there the program is the bridge in `65-bridge`, with
none of the console drawn.

## Working on it

```bash
python3 bookmarklet/devserve.py
```

Open <http://127.0.0.1:8765/> and drag the dev link to your bookmarks bar once.
Then: edit a file in `src/`, save, click the bookmark. No pasting, no rebuild, no
push. The dev server bundles on every request, so a fragment that fails to parse
fails immediately rather than at publish time.

Banner is HTTPS and an HTTPS page normally refuses to load scripts over HTTP, but
loopback is exempt — browsers treat `http://127.0.0.1` as a potentially
trustworthy origin. No certificate needed.

Changes go through the `testing` branch first. Its build is served at
`/testing/`, and anyone can run it with **Use the testing version** in Settings
or with the bookmark at [`/testing/`](https://mgrau.github.io/banner_plus/testing/).
[`CONTRIBUTING.md`](CONTRIBUTING.md) describes the whole process.

To publish, merge into `main`. The Publish workflow runs the test suite, and if it
passes, builds the bundle and deploys it to Pages. Every deploy builds both
`main` and `testing`. A bundle that fails the
suite is never deployed. There is no build step to remember — a commit once sat
in `main` for days without being live because the rebuild was forgotten.

The bookmark loads the script from the site on each click, so everyone who has
it installed is on the new version at their next click, without re-dragging.
That is also why the deploy waits for the tests.

`python3 bookmarklet/build.py` still builds `docs/` locally, if you want to look
at the install page before pushing. `build.py` works out the Pages URL from the git remote and
refuses to write a placeholder into the page — a wrong base ships a bookmark
pointing at a URL that does not exist, and the failure surfaces as "could not
load console.js" on somebody else's machine days later.

Note that `build.py` writes `docs/index.html` as well as the bundle. The tests
call `bundle()` directly for exactly that reason.

## Tests

```bash
python3 test/run.py
python3 test/run.py --only scheduling
```

`test/stub.py` is a pretend Banner — the same endpoints, invented students — and
`test/run.py` drives the built bundle against it in a headless Chrome. Each check
clicks something and asserts on what appears.

It is all end-to-end on purpose. Almost every line here is a reaction to a click,
and the things that have actually broken were a stale path prefix cached from a
404, a drawer that would not close, and an edit that silently deleted a function.
None of those are visible to a unit test of the arithmetic.

The stub gets three things wrong the way Banner does, because each has broken
the console before: `courseList` answers under a key not named for the call, the
`/ssb` prefix is inconsistent, and the session starts cold — `courseList` is 401
until the class-list page has been served, and only that page carries a
synchronizer token. One check therefore starts on a different Banner page
entirely, which is the case that used to need a manual visit to Faculty Class
List first.

It keeps two things as ODU has them, for the GPA bridge: Faculty and Student
Self-Service are different origins on one site, and `console.js` comes from a
third host standing in for GitHub Pages. And its pages believe it is
12 November 2026, so the console opens on Fall 2026 whenever the suite runs.

You can also poke at it by hand:

```bash
python3 bookmarklet/build.py      # the stub serves docs/console.js
python3 test/stub.py
open http://facultyssb.odu.localhost:8801/FacultySelfService/ssb/classListApp/classListPage
```

## Endpoints, and porting this elsewhere

[`ENDPOINTS.md`](ENDPOINTS.md) documents what was found here: what each endpoint
is keyed by, what it returns, and the traps — the lowercase `l` in
`classlistDetail`, `majorCode` masquerading as a second major, the inconsistent
`/ssb` prefix, `404` meaning "no such route" while `401` can be transient.

Everything the console calls is resolved at runtime where it can be, and it
reports what a response actually contained rather than a bare failure. But the
endpoint *names* are ODU's, and another campus may differ. The last section of
`ENDPOINTS.md` is how to find yours; guessing at names failed three times in a
row while building this, and reading what a page actually did worked every time.

## A word about the output

Named students, with photographs, majors, schedules and grades. Treat what it
produces the way you would treat a gradebook. The `.gitignore` excludes `*.pdf`,
`*.html` and `*.csv` by shape so nothing student-identifying can be committed by
accident.

---

The photo roster began as a separate tool for a single job and is still
maintained on its own, for handing to colleagues who want only that:
[photo_roster](https://github.com/mgrau/photo_roster).
