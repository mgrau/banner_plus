# Banner endpoints, as observed at ODU

Everything here was recorded from live sessions — a `fetch` recorder pasted into
the DevTools console, and pages' own `performance` entries — not from
documentation, which does not exist for these. Field names differ between Banner
versions and between campuses, so treat this as a map of one installation in
2026, not a specification.

The scripts that found all this are not in the repo any more; the findings are.
If you need to do the same somewhere else, the last section says how.

Three things are worth knowing before reading any of it.

**The `/ssb` prefix is inconsistent.** Some families sit under
`/FacultySelfService/ssb/`, others directly under `/FacultySelfService/`. There
is no rule; the tools resolve it per family at runtime by trying `/ssb` first and
falling back. Hardcoding a table is what made an early build find no classes.

**`xyz` is base64 of the PIDM.** `MTQ3OTY5OQ==` is `1479699`. It is obfuscation,
not encryption, and it appears wherever Banner wants to identify a student
without putting a UIN in a URL. `btoa(String(pidm))` produces one.

**Not found is 404; 401 is something else.** A URL Banner does not serve answers
404. A 401 has been seen transiently on a valid endpoint, so it is worth
retrying rather than treating as proof of anything.

Requests should carry `X-Requested-With: XMLHttpRequest` and, where the page has
one, `X-Synchronizer-Token`. Several endpoints answer 401 without them.

---

## Faculty host — `facultyssb-prod.ec.odu.edu`

### Terms and sections

| Endpoint | Keyed by | Returns |
|---|---|---|
| `ssb/studentPagesCommonSearch/fetchTerms` | — | array of `{code, description}`, every part-of-term |
| `ssb/classListApp/terms` (POST, form) | `filter, page, max` | `{terms[], studentCardEnabled}` |
| `ssb/courseList/courseList?term=&filterText=&sortColumn=&sortDirection=&max=&offset=` | term | `{success, length, result[], offset, max}` |
| `ssb/courseList/courseInfoAndEnrollmentCounts?crn=&term=` | crn + term | one course object |
| `ssb/classListApp/courses` (POST, form) | `filterText, page, max, term` | bare array of courses |

A `courseList` row carries more than a course code:

```
courseReferenceNumber  subjectCode  courseNumber  courseSection  courseTitle
courseEnrolmentCount   maxEnrollmentCount  seatsAvailCount
waitListCount  waitListCapacityCount  waitListAvailCount
classlistEnabled  waitlistEnabled  courseStatus
courseTerm  courseTermDesc  formattedSubject  formattedTerm
courseStartDate  courseEndDate  courseDuration  isOpenLearningCourse
```

**Standard terms** are the ones whose code ends `10` (Fall), `20` (Spring) or
`30` (Summer) *and* whose description is exactly a season and a year. The year in
the code is the academic year: `202610` is Fall 2026, and Spring 2027 and Summer
2027 share the `2026` prefix. Everything else is a part-of-term — eight-week
sessions, medical-school terms — and there are many.

The list is newest first, and Banner adds a term months before it starts, so
the newest is rarely the one being taught. It carries no dates either. The
console opens on the first standard term not yet over, taking Spring to end on
15 May, Summer on 15 August and Fall on 20 December, a few days after exams:
`TERM_ENDS` in `30-banner.js`, to change for a campus whose calendar differs.

### Rosters

`ssb/classList/classListDetail?term=&crn=&filterText=&sortColumn=studentName&sortDirection=asc&max=500&offset=0`

`max=500` returns the whole roster in one request, which is what makes the
virtualized-grid truncation problem disappear. The envelope is

```json
{ "success": true, "classlistSummary": [ … ], "classlistDetail": [ … ] }
```

Note the **lowercase `l`** in `classlist*` — it does not match the endpoint's own
camel-cased name. The two arrays have been the same length, and have been
taken to be parallel, but nothing confirms that the detail list follows the
summary's `sortColumn`. **Join them on `studentPidm` = `pidm`, not on
position**: paired by position, a detail list out of step gives each student
a neighbour's pidm, and so a neighbour's `xyz`, history and curriculum under
their own name. The console logs a row that is out of step when `?debug` is on.

**Summary rows** (identity):

```
bannerId  bannerIdUpper  studentName  studentNameUpper  studentPidm
classDescription  levelCode  levelDescription  creditHours  emailAddress
confidentialIndicator  registrationDesc  registrationStatus  registrationSequence
gradeMidTerm  gradeFinal  olrStartDate  olrEndDate  termCode  courseReferenceNumber
```

A pathway's `level` line reads `levelDescription` here, `level` in a
curriculum, and otherwise each registration's `level` on the latest term of
the student's history (`levelOf` in `45-pathway.js`). Their values have not
been recorded, so "Undergraduate" and "Graduate", or codes beginning with U and
G, are both read.

The table's Grade column reads `gradeMidTerm` and `gradeFinal` as the
student's midterm and final grade in this class, and takes null or blank as no
grade yet.

**Detail rows** (curriculum): `pidm`, `term`, `classCode`, `classDescription`,
`primaryCurriculum{…}`, `secondaryCurricula[]`. A curriculum holds

```
college  collegeCode  campus  campusCode  degree  degreeCode  level  levelCode
program  programCode  admitType  termAdmit  termAdmitCode  termCatalog
majorFieldsOfStudy[]  minorFieldsOfStudy[]  concentrationFieldsOfStudy[]
```

Each `majorFieldsOfStudy` entry has both `major` ("Nuclear Medicine Technol") and
`majorCode` ("NMED"). **Match the exact key `major`.** A `/major/i` pattern also
catches `majorCode` and gives every student a second, invented major — wrong data
that renders perfectly.

Double majors arrive as a second `secondaryCurricula` entry, not as a second
entry in the same array.

`ssb/classList/classListSummary?…` is the same summary data under a different
envelope: `{success, length, result[], offset, max}`.

### Photos

| Endpoint | Keyed by | Note |
|---|---|---|
| `ssb/studentContactCardPicture/picture?bannerId=` | bannerId **only** | works for anyone |
| `ssb/classListPicture/picture?bannerId=&crn=&term=` | bannerId + section | only for your own sections |

The first is the useful one: no CRN means a photo is available for a student who
is in none of your classes. Returns JPEG bytes, or 404 when there is no photo on
file — which is a fact about the student, not about the route, and must not be
read as "wrong endpoint".

Students with no photo get Banner's grey silhouette, which is a real image rather
than a missing one.

### Student detail

| Endpoint | Keyed by |
|---|---|
| `ssb/studentContactCard/retrieveData?bannerId=&termCode=` | bannerId — **no CRN** |
| `ssb/classListStudentCard/retrieveData?bannerId=&termCode=&crn=` | bannerId + section |
| `ssb/studentDetails/curriculum?term=&crn=&bannerId=` | bannerId + section |

`studentDetails/curriculum` answers only for a section you teach: asked with
the CRN of a section someone else teaches, it is HTTP 403. A group of 400
asked it 445 times and was refused 444, so it is asked only when the student
is in one of your sections (`youTeach` in `120-load.js`).

`studentContactCard` is the one that answers for anybody. Its payload is
`data.contactCard`:

```
bannerId  firstName  middleName  lastName  surnamePrefix  displayName
isConfidentialStudent
primaryProgram  primaryMajor
emailAddress
telephoneNumber {
  phoneArea  phoneNumber  phoneExtension  displayPhone  internationalAccess
  primaryIndicator  unlistIndicator  sequenceNumber
  telephoneType { code, description }        e.g. PR / "Permanent"
}
address {
  streetLine1  streetLine2  streetLine3  streetLine4
  city  zip  houseNumber
  state { code, description }
  county { code, description, fipsCode }
  nation { code, nation, scodIso, ediEquiv, … }
  addressType { code, description }           e.g. CU / "Current"
  fromDate  toDate  dataOrigin  userData
}
```

**The console reads only** `primaryMajor`, `primaryProgram`, `emailAddress`,
`isConfidentialStudent` and `displayName`. The home address and telephone are
deliberately not stored: nothing in the tool displays them, and holding a
student's home address in memory to show a photo roster is not a trade worth
making. They are documented here so nobody has to re-discover the payload, not
because they are wanted.

`data.contactCardConfig[]` lists which card fields the institution has enabled.

**Per term.** The student pane asks this once for every term on a student's
registration history, and reads `primaryMajor` from each, to show a change of
major. The Charts view's majors over time asks the same for every student
shown, for every term on their histories. Both rely on `termCode` selecting the curriculum effective in that
term, as Banner's effective-dated curriculum suggests it should. **Not yet
confirmed against ODU.** If `termCode` turns out to be ignored, every term
answers with today's major, and the pane will say a student never changed
when they did — so check it against a student known to have switched before
trusting it. The fallback is `studentDetails/curriculum`, which is
term-keyed for certain and lists every major, but needs a CRN from that term.

### Registration history

`ssb/registrationHistory/fetchRegistrationHistory` (POST, JSON `{term, xyz}`)

Returns the student's **entire** registration history — every term, not the one
named in the request:

```json
{ "registrationGrid": { "result": [ … ], "success": true, "length": 27 },
  "studentProfile": { "name": …, "bannerId": … },
  "term": "202610" }
```

Each row: `term`, `termCode`, `crn`, `course`, `courseTitle`, `subjectCode`,
`courseNumber`, `credits`, `level`, `status`, `midtermGrade`, `finalGrade`,
`studyPath`.

This is the richest single call on the faculty side — a whole transcript, with
grades and credits, for one request.

**Check `studentProfile` against the student you asked about, by UIN and
by name.** The console used to read `bannerId` alone and skip the check when
it was missing, so an answer naming its student only by `name` was never
checked. Records reported mixed up were a classmate's, with no error shown,
which is what that gap produces. The name is now compared by surname (see
`nameFits` in `30-banner.js`). With `?debug`, each answer logs whether a UIN
and a name were there to check, and the keys `studentProfile` carried, with
no values. Those keys in a real session would settle which fields ODU sends.

**Then: one history request at a time.** With the name check live, records
were still a classmate's, with no error. So the answer can't be relied on to
name its student. The likely cause is that Banner answers from a current
student it keeps in the login session (its own registration history page has
no student in its address), and requests about other students that are in
flight at the same time change it. The console now sends a history request
only when nothing else about a student is in flight, and starts nothing about
a student until it's answered (`laneRun` in `20-api.js`). The stub's
`/session-student` mode behaves this way, and reproduces the reported mix-up
without the lane. That Banner really works like this is inferred from the
symptom, not seen in its code. A Banner tab open on another student in the
same browser shares the session, and nothing here can keep that one apart.

The UIN check came first: A
student pane, mostly in groups, has shown another student's schedule. The
console now refuses an answer that names a different `bannerId`, asks once
more on its own, and shows an error if the second answer is wrong too. Whether
Banner itself crosses answers (for instance, when several arrive at once with
`xyz` handles from student search) **has not been confirmed**. A console-side
race that could also cause it was fixed at the same time.

Mixed-up records were still reported with that check in place. Two more
guards followed. Rosters are now joined on pidm (see Rosters). For a student
from a roster, the record must also include the class they're on the roster
of (`termCode` and `crn`). A record without it is asked for again on its own.
If the class is still missing, the record is shown under a warning rather
than hidden. Which of the three, if any, was the cause in a real session has
not been seen.

**A web page in place of a record.** While a very large group (hundreds of
students) loaded its registrations, the endpoint was seen answering with a
whole HTML page (`<!DOCTYPE …`) instead of JSON. Because fetch follows a
redirect without saying so, it may have been a 200, a sign-in page reached
after the session ended. Which page it was, and whether Banner recovers from
it without a reload, **has not been seen**. The console now reads every JSON
answer as text first (`readJSON` in `20-api.js`). A page fails with
"Banner sent a web page instead of data" and the page's `<title>`, so the
next report can say which page it was. It asks again twice, after 2 s and
then 8 s, holding the lane. If the answer is still a page, the console stops
asking for the rest of that batch (`PAGE_PAUSES` and `askHistory` in
`30-banner.js`). With `?debug`, the console logs where a redirect ended up.
The stub's `/page-history` mode answers this way.

### How hard the console asks

Whether Banner limits how many requests one session may make, and where that
limit lies, **has not been measured**. A very large group (hundreds of
students) costs roughly four requests a student: a search to resolve each UIN,
a photo, a contact card, and a registration history. Every request goes
through `bannerFetch` in `20-api.js`, which counts it. The first time Banner
pushes back, the browser console warns `[console] Banner pushed back …` with
the request number, the time since the first request, the requests in the
last 10 and 60 seconds by family, the busiest 10 seconds, and the most
requests in flight at once. When data comes back, a second warning gives how
long that took. Pushback means a 429, a 5xx, a request with no answer at all
(which is how a redirect to a sign-in page on another host can look, once the
browser refuses it), or a web page from a route that has already answered
with data. A 401 or 403 is not: `studentDetails/curriculum` refuses student by
student (see above), and that is its answer, not pushback. The same
log, with every route's answers counted and the first trouble's request
number, is in Settings under **Requests to Banner**, with a Copy button, so it
can be read without DevTools. The stub's `/throttle?after=&count=&family=` mode turns
requests away like this.

What is known so far: a group of 81 loads, and one of 739 has ended the
session, so that Banner wants the user to sign in again; the page sent in
place of a record was titled "Redirect". Loading the same group at 100, 200
and then 400 students in one tab came to about 3,500 requests in 210 seconds,
with 766 in the busiest 10 seconds and 12 at once, and every route answered
with data throughout: no 429, no 5xx, no page. So neither that rate nor that
total is the limit.

Another tab went to 5,218 requests over 419 seconds. The first trouble was at
request 3,780, 372 seconds in: an HTTP 500 from
`studentPagesCommonSearch/searchResults`, and then a redirected web page for
nearly every route, the session over. The minute before it had seen 2,064
requests, the busiest 10 seconds 844, and 12 at once. A total near 3,700 to
3,800 a session fits all three runs (the 739 group was about five requests a
student); so does a rate limit. Either way the answer is fewer requests:
a group's students are kept for the session and never asked about twice
(`groupStudent` in `30-banner.js`), a big view fetches photos only as they
come into sight, and no more than six requests are out at once, whoever asks
(`FETCH_AT_ONCE` in `20-api.js`). Until the limit is found, a group also loads
only its first 100 students (`groupCap` in `60-groups.js`, set in Settings).

Both kinds of limit are now guarded against (`pace` in `20-api.js`). Requests
leave no faster than 20 a second (10 at first); a 429, 5xx or missing answer halves that and holds every request for five seconds, and each 25 answers with
data earn back one a second. The 5,218-request tab's first trouble was an HTTP
500, with the sign-in page only after, so slowing at the first 500 should come
in time. And after 3,000 requests in a session the console pauses until the
user says to go on. Which limit Banner has is still not known: a run that
paces itself and still ends near 3,700 says it is the total. The log in
Settings gives the pace, how often it slowed, and where it paused.

A third session ended much sooner: at request 1,045, at under 7 a second,
with the pace in place. It too began with an HTTP 500 from `searchResults`,
then the sign-in page (`/FacultySelfService/saml2/authenticate`). That tab had
sent 553 searches and only 79 histories, because a group's searches all went
out before its records. So neither the total nor the overall rate is the
limit, and the searches are the suspect, by count or by rate; the session may
also have carried searches from earlier tabs. Now a group's students are
loaded one at a time from search to record (`fillIn` in `120-load.js`),
searches were at least half a second apart, and a
big group's students who are on one of your class lists this term are taken
from the list with no search at all (`seedFromRosters`). A group's meeting
times, a request a section and a quarter of that session's requests, are now
asked only by what shows them: a student's pane and the free-time view.

That held (a 739-student group loaded at 120 searches a minute with no
trouble) but was slow, so the pace now starts fast and adapts. Searches are
paced on their own (`SEARCH` and `searchTurn` in `20-api.js`), from 300 a
minute, and no longer wait in the history lane, since a search names no
student to Banner's session. That last session's first 500 came five
requests before the sign-in page, too late to back off from, so strain also
includes a route whose answers have become three times slower than its first
ten (`noteSpeed`); each route's typical, first and latest answer times are in
the log. Whether Banner does slow down before it fails **has not been seen**.
When Banner signs the user out anyway, the search limit drops to three
quarters of the searches in the minute before (`learnSearchLimit`), never
below 120, and is kept in Settings. A group's students on any class list
already loaded this session are taken from it whatever the group's size.

The 739-student group still had trouble with all of that, so the console is
now tuned for groups up to 300 (`GROUP_CAP_DEFAULT` in `60-groups.js`, under a
new storage key so a limit lifted for testing comes back down). A load asks
once more for students whose search or record failed, unless a page came
back in place of a record. And a click goes first (`urgently` in
`20-api.js`): what a click asks for goes ahead of what a load has waiting
for a slot, for the lane and for a search's turn, and a search the load has
waiting for the clicked student moves to the front (`searchHurry`).

There is no batch route to lean on instead. Outside a class list, a student
is one `searchResults`, one `fetchRegistrationHistory` and one
`studentContactCard` each; `searchResults` takes one `id`, and a partial search
returns neighbours, not a list asked for.

**Signed out.** A session that has ended answers every request with a
redirect to the sign-in page. One tab, opened after an earlier one had ended
the session, sent 972 searches for a group of 81 before anything said so: the
routes had never answered with data, so the pages were counted as data, and
each search was tried several ways. Now a page after a redirect is counted as
a page whatever the route, and after four in a row with no data between, the
console asks once more for something that answered with data earlier in
the tab (the term list or your classes). Only a page there too means signed
out: then the console sends nothing more (`signedOut` in `20-api.js`) and says
to sign in again, and a click on a class or group lets one more try through.
A first version counted any four pages and stopped a working tab: contact
cards had answered HTTP 500 and then pages while classes and terms still
answered. The log now gives where a redirect landed (host and the first three
steps of the path, never the query).

**Search first.** Asked for contact cards before the students' search, the
moment a group was drawn, Banner answered HTTP 500 for every one. In the order
it had always been asked (search, then registration history, then contact
card and photo) it answers. So a group's students are drawn at once but asked
about in that order; the stub refuses a contact card or photo for a student it
has met in neither a class list nor a search.

**The student host counts too.** The GPA and Degree columns are filled by the
Banner Plus tab on Student Self-Service, up to two requests a student (the
profile page and `viewGPAHoursList`). They share the user's sign-in with the
console's own, so the request log counts them, from the number each answer
says it cost. They wait until a view has loaded everything else, pause a
quarter of a second between students, and stop after three students in a row
fail.

### Meeting times

`sectionDetails/getFacultyMeetingTimes?term=&courseReferenceNumber=` — note **no
`/ssb`**.

```
fmt[].meetingTime {
  monday … sunday (booleans)  beginTime  endTime      e.g. "1630"
  building  buildingDescription  room  campus  campusDescription
  startDate  endDate  hoursWeek  meetingType  meetingTypeDescription
}
fmt[].faculty[] { bannerId, displayName, emailAddress, primaryIndicator }
```

Keyed by section rather than by student, so one fetch per CRN serves everyone
enrolled in it. For a class of eighty that is a handful of calls, not eighty.

Both halves are read. `faculty[]` is where the instructor's name comes from, so
naming who teaches a course costs no extra request — and `primaryIndicator`
matters, because Banner does not promise the array's order and a section with a
teaching assistant listed first would otherwise name the wrong person.

The two halves are independent: a section can have faculty and no
`meetingTime`, or times and no faculty. Both are ordinary.

### Course and section detail

**Nothing calls these at present.** The pane that used them is switched off:
clicking a course fired six of them at once plus the enrolment call, and
something in that upset Banner itself rather than only this console. The
findings are kept because they are correct as far as they go and the fix is
likely to be which calls are made rather than what they return — but treat this
section as a map to somewhere with a hole in the road. `bookmarklet/src/105-course.js`
has the suspects and the order to test them in.

| Endpoint | Keyed by |
|---|---|
| `courseDetails/getCourseDescription` | term + crn |
| `courseDetails/getPrerequisites` | term + crn |
| `courseDetails/getCorequisites` | term + crn |
| `courseDetails/getRestrictions` | term + crn |
| `courseDetails/getCourseAttributes` | term + crn |
| `sectionDetails/getClassDetails` | term + crn |

All take `?term=&courseReferenceNumber=` and **no `/ssb`**, and all answer with
an **HTML fragment**, not JSON — Banner drops them straight into its own modal.
An empty body means "nothing on file", which is an answer rather than a failure.

Two consequences worth knowing. A response is markup from a server, so it is
turned into text rather than injected — an `<img onerror>` in a fragment would
otherwise run inside the console. And a 200 carrying a whole HTML document is
the app shell or a login page, so it has to be rejected in the same breath: a
wrong route that answers 200 instead of 404 teaches the prefix resolver the
wrong prefix, which is the photo trap in different clothes.

Seats come from `courseList/courseInfoAndEnrollmentCounts?crn=&term=` in the
table above, which is JSON. It answers for sections you teach — a student's
other courses are someone else's class, so nothing there is expected. That
asymmetry is the leading suspect for the breakage above: asking a faculty
endpoint about a section you do not teach is the kind of thing Banner may treat
as an access violation rather than as an empty answer.

### Student search

`ssb/studentPagesCommonSearch/searchResults` (POST, JSON)

```json
{ "term": "202610", "id": "<uin>", "firstName": "", "lastName": "", "searchType": "…" }
```

Returns `{success, result[], length}` where each row is
`{id, firstName, lastName, name, type, xyz}`. This is how a UIN becomes an `xyz`
handle. Match `id` exactly — a partial search returns neighbours, and quietly
acting on the wrong student is the worst failure available here.

`searchType` was not captured in any recording. The console probes a candidate
list — `Advisee`, `Student`, lowercase variants, then empty — and remembers the
first that returns rows.

### Other routes seen but not used

```
ssb/searchStudent/getProfileDetails          → studentProfileUrl (the other host)
ssb/registrationOverrides/fetchOverrides
ssb/classList/studentsEmailAddresses?term=&crn=
ssb/classListExport/exportExcel?term=&crn=&format=
ssb/waitlist/waitlistDetail  ·  ssb/waitlist/waitlist
facultyAttendanceTracking
courseDetails/*      getFees, getSyllabus
sectionDetails/*     getEnrollmentInfo, getLinkedSections, getXlstSections,
                     getSectionPrerequisites, getFees
```

The `courseDetails` and `sectionDetails` families return HTML fragments rather
than JSON, except `getFacultyMeetingTimes`. The six of them the course pane
does read are in their own section above.

---

## Student host — `studentssb-prod.ec.odu.edu`

**A different origin.** A page on the faculty host cannot read any of these:
no CORS headers, so the browser fetches the response and then refuses to hand it
to JavaScript. `postMessage` from a script running on this host is the only way
across, and it costs a second click on a second window. The console now takes
it: clicked in a student-host tab, the bookmark is a bridge that reads
`viewGPAHoursList` for the console in a faculty-host tab. The two find each
other whichever was clicked first: directly when one tab opened the other, and
otherwise through `hub.html`, framed from the Pages site in both tabs, whose
copies share a `BroadcastChannel`. That works because the two hosts are one
site, `odu.edu`: browsers keep a framed page's channel apart by the site of
the tab around it. See `bookmarklet/src/65-bridge.js`.

**No page here for faculty until a student is picked.** `ssb/studentProfile`
with no `studentId` forwards to `classListApp/classListPage` on this host, with
no `/ssb`: the class list Banner would show in Faculty Self-Service, which this
host does not have. It answers "Sorry, This page is not available." That is
where the bookmark clicked anywhere but Banner lands, and the bridge runs
there regardless; before its first question it fetches that student's profile
page, the way the console fetches the class-list page (see the class list
above), for the session and the token.

Four things about that are **not yet confirmed against ODU**:

- **That Banner lets the hub in.** A `Content-Security-Policy` with
  `frame-src` or `child-src` would keep the Pages site out of Banner's frames,
  and the tabs would then meet only when one opened the other. The faculty
  host evidently runs scripts from Pages, since `console.js` works there, which
  makes a rule against its frames unlikely but does not rule it out; both
  hosts' response headers would settle it. (The direct link fails differently:
  a strict `Cross-Origin-Opener-Policy` sets `window.opener` to null. The hub
  does not depend on that.)
- **That `studentId` alone picks the student.** If the endpoint answered for
  whoever the profile tab last opened, every student would show that one's
  GPA. A row that names a different `bannerId` or `studentId` is refused, but a
  payload that names nobody cannot be checked that way, so compare two
  students whose GPAs you know differ.
- **What the GPA wants first.** On the class-list app, `courseList` answers
  401 until the page has been served. `viewGPAHoursList` is narrower: the
  profile session holds one student, the last profile served. In a real
  session the first student answered and every later one was a 404. So before
  a question about a new student, the bridge fetches that student's profile.
  That this is enough for every student has not been seen yet.
- **The payload's field names.** `overallGpa` and `overallHours`, and a row per
  level and type: `gpa`, `hours`, `hoursAttempted`, `levelDesc`, `typeDesc`,
  `gpaTypeIndicatorDesc`. The types are Institution, Transfer and Overall.
  Transfer comes with `gpa` 0.00, because Banner computes no GPA for transfer
  credit. The envelope around the rows has not been recorded, so the console
  finds them by these names wherever they sit.

| Endpoint | Keyed by | Returns |
|---|---|---|
| `StudentSelfService/studentProfile/viewGPAHoursList?studentId=` | UIN, no term | GPA per level plus a total |
| `StudentSelfService/studentProfile/viewRegisteredCourseList?studentId=` | UIN | current registration |
| `StudentSelfService/studentProfile/renderCurriculumTemplate?studentId=` | UIN | HTML fragment |
| `StudentSelfService/studentProfile/viewRegistrationNotices?studentId=` | UIN | notices |
| `StudentSelfService/studentHolds/getHoldsCountCacheHolds?studentId=` | UIN | holds count |
| `StudentSelfService/ssb/studentPicture/picture?bannerId=` | bannerId | JPEG |
| `StudentSelfService/priorEducationAndTesting/getTestScores?studentId=` | UIN | test scores |
| `StudentSelfService/priorEducationAndTesting/getTestsPinAccess?studentId=` | UIN | `{pinResult, count}` |

`viewGPAHoursList` returns several figures — a GPA per level and a total — so
whichever consumer reads it has to choose, and should say which it chose.

A test-score row carries `testDate`, `testScore`, and a `testScoreCode` object
with `code` ("A01"), `description` ("ACT English"), and the valid range.

**GPA is not available anywhere on the faculty host.** Three working endpoints
carry nothing GPA-shaped, seven plausible names 404, and the faculty JavaScript
bundles contain no GPA route. Banner keeps it here on purpose.

---

### Advisors

They are not requested separately. The profile page carries them as served:
a heading `h3#advisorInformation`, then one `div.row` per advisor with
`strong.advisorOutput` (the kind, as in "Primary / Faculty Advisor") and
`a.facultyLinkClass` (the name, as in "First M. LAST"), whose `data-id` and
`data-term` attributes are what the page's own faculty card is opened with:

`ssb/facultyCard/retrieveData?bannerId=&termCode=` →
`{data: {personData: {bannerId, firstName, lastName, displayName, email, …}}}`

`data-id` is five digits where a Banner ID is eight, so whether it is what
the card's `bannerId` wants has not been seen. If it is not, the card fails
and the name is shown without the email.

### Degrees awarded

Also on the profile page as served, under a heading `h3#gradInformation`
("Graduation Information"). Each fact is a `div.row` holding a `strong` label
and a `span` value:

- `Graduation Applications:`, whose span holds an `a.graduationApplicationLink`
  with a status and count as its text, as in "Active(1)". Its onclick opens
  `ssb/viewGraduationApplication?studentId=&termCode=#!/viewDetail`, an app of
  its own whose requests have not been recorded. Its `studentId` is a short
  internal number, like an advisor's `data-id`, not the UIN.
- Per degree awarded, three rows in order: `Awarded Degree:` (the degree's
  name), `Term:` (as in "Spring 2026") and `Date:` (MM/DD/YYYY).

`degreesIn` in `65-bridge.js` reads it, and says whether the heading was
there at all. What the section looks like for a student with no degree has
not been seen; the stub assumes the heading and the applications row only.
Reading degrees costs no request beyond the profile, which the bridge
fetches anyway.

Seen on the profile, not used yet: `studentHolds/showHolds?studentId=`
(each hold's description, reason and dates), `viewRegistrationNotices`
(standing, time tickets, enrollment status) and `viewRegisteredCourseList`
(courses with each instructor's name and email).

## How to find the next one

In rough order of how well it has worked:

1. **Read what the page already did.** `performance.getEntriesByType("resource")`
   lists every URL a page requested, whether or not a recorder was installed.
   Use the page normally, then read the list:

   ```js
   performance.getEntriesByType("resource")
     .map(e => e.name).filter(n => /ssb|Service/.test(n))
   ```

   This found the contact-card photo endpoint after five guessed names failed,
   and the GPA endpoint, which happens during page load and so cannot be
   recorded any other way.
2. **Record it live.** Patch `fetch` and `XMLHttpRequest` before using the page,
   and log URLs, request bodies and response shapes. Redact identifiers before
   pasting anything anywhere: the finding is the field path, not the student.
   This has to be installed *before* the calls it should see, which rules it out
   for anything that happens during page load.
3. **Read the app's own JavaScript.** Every route the app calls is a string in a
   bundle. This is how `classListDetail` was found originally.
4. **Guess a name.** Three attempts this way produced three wrong answers. It is
   listed for completeness, not recommended.
