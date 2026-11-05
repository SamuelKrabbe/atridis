# Solving

A solve runs for as long as its budget allows, so `/solve` does not answer with a result. It
validates the uploaded sheets, queues the run and returns `202` with a `job_id`; the client
polls for the outcome.

## Endpoints

| Endpoint | Does |
| -------- | ---- |
| `POST /solve` | Queues a run. `202` with a `job_id`. An optional `fixed` file pins classes ([Editing a solution](#editing-a-solution)) |
| `GET /solve/status/{job_id}` | The job record: status, live progress, and the result once it is `COMPLETED` |
| `POST /solve/{job_id}/skip` | Ends the stage now running, keeping its best solution |
| `POST /solve/{job_id}/abort` | Ends the whole run, keeping whatever solution it has |
| `POST /solve/{job_id}/watch` | Renews the lease that keeps the run alive |
| `POST /evaluate` | Scores one uploaded solution. Answers in-request |
| `POST /compare` | Benchmarks two to four uploaded solutions. Answers in-request |
| `POST /edit/context` | What the solution editor needs from the uploaded sheets. Answers in-request |
| `GET /health` | `200` when the API reaches Redis, `503` when it does not |

`/evaluate`, `/compare` and `/edit/context` also run off the event loop, without the
semaphore below. `/compare` serializes its tables through `json_records`, because NaN is not
JSON.

## The job lifecycle

CP-SAT blocks, so a run happens off the event loop, behind a semaphore that admits two at a
time: each pins a CPU for its whole budget. Up to four more wait behind them (`JobAdmission`);
past that `/solve` answers `429` rather than queue a run nobody would wait for.

Redis holds four keys per job:

| Key | Holds | TTL |
| --- | ----- | --- |
| `job:{id}` | the record: `PENDING`, `RUNNING`, `COMPLETED` or `FAILED`, and the result | 1 h |
| `job:{id}:progress` | live progress | 1 h |
| `job:{id}:control` | the pending skip or abort | 1 h |
| `job:{id}:watch` | the watch lease | 2 min |

Progress has a key of its own because the solve thread and the code that writes `COMPLETED`
would otherwise read-modify-write the same value, and one of the two would lose.

The frontend polls the status endpoint once a second and draws a band per stage. `progress` is
`null` until the run starts publishing, which is how a queued job is told from a running one.

### The watch lease

A run continues only while a client renews its lease. Polling the status endpoint renews it
while the job is `PENDING` or `RUNNING`, and so does `POST /solve/{job_id}/watch`, which the
frontend calls every 30 s so that opening another page does not end the run. Once the lease
lapses, the solve aborts itself and frees its slot, even while still queued. Without this, a run with no time limit would hold its slot
until it proved optimality, and two abandoned ones would take the API's last slot for good.

### Skip and abort

Both are cooperative. `PDTFModel` runs each stage in a worker thread and polls the control key
while it waits, so a command lands mid-search instead of at the next stage boundary. A skip is
consumed by the one stage it applies to. An abort holds for the rest of the run, and is
honoured while the job is still queued. Both keep the best solution found so far; a command
that lands before any solution exists fails the job, since there is nothing to keep.

`SolveControl` (`api/src/model/control.py`) is a `Protocol`, which keeps Redis out of the
model. The API passes the publishing implementation; the CLI takes the default, `NullControl`,
which discards everything and never commands. Tests pass scripted ones, the only way to make a
skip land at a chosen moment.

### Restarts

Job records outlive the process that made them. At startup `fail_stale_jobs` marks every
record still `PENDING` or `RUNNING` as `FAILED`, saying the API restarted, so a client polling
a run that died with the process gets an answer. The sweep assumes a single API process (a
second one starting would fail the first one's live runs), which `api/Dockerfile` pins with
`--workers 1`.

## Editing a solution

The solution editor moves classes between professors and re-solves around the ones the user
pinned. The UI side is in [ui/README.md](../ui/README.md#solution-editor).

### What the editor reads

The editor never asks the API to score a move. `POST /edit/context` (`api/src/edit.py`) sends
everything needed to recompute R3–R7 and the four objectives in the browser:

* each professor's resolved bounds, and whether they are in `P_otm` (`in_objectives`);
* each class's shift, PDS flag, preassignment and positive `W_cp` (`weights`; a pair left out
  has weight 0);
* `scale`, the factor by which `W_p` is truncated.

The figures have to match the model's, so the browser reads them here and never derives them
from the sheets.

### Pins

A re-solve sends the pins as `fixed`, a multipart file alongside the five sheets, in the
solution CSV layout and read by position like any uploaded solution. A pin forces its `x_cp`
to 1 and does nothing else. It is not a preassignment: `W_cp`, `y_pd`, `N_p` and `P_otm` stay
what they would be without it. The pinned class still counts in `N_p`, and pinning a class on
a professor with no minimum load does not put them in the objectives. A request without
`fixed` builds the same model as before. The CLI takes no pins.

A pin that cannot hold on its own is refused with `422` before the job is queued. Every bad
line is reported at once, naming the line of the `fixed` file but with no target, since the
file is no sheet:

| Code | Pin |
| ---- | --- |
| `A1` | unreadable file, no rows, more rows than the instance has classes, a blank or non-integer cell, or a discipline, professor or class that does not exist |
| `A2` | a class pinned twice |
| `PRE` | a preassigned class pinned to someone else |
| `R2` | a pair with `W_cp = 0`; the reason names the inactive semester or the missing eligibility |

Pins that each hold but together contradict the bounds surface as a `FAILED` job. The
infeasibility core names each pin it needs as a `FIX` problem, targeting the class and the
professor, next to the R3–R7 bounds it collides with. Each class in `/edit/context` carries
its Turmas CSV `line`, and the editor finds the blamed class by that line.
