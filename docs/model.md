# The model

Atridis assigns every class offered in a year to one professor. It respects institutional
rules and each professor's workload limits, and among the assignments that do, it prefers the
one the professors are most satisfied with and that spreads disciplines fairly.

The code is the authority: `api/src/model/model.py` for the constraints and objectives,
`Data._build_params` in `api/src/data/data.py` for the derived parameters. The notation follows
the monografia.

## Rules

R1–R7 are hard bounds fixed by the input. A solution that breaks one is not a solution.

| Rule | Meaning |
| ---- | ------- |
| R1 | Every class is assigned to exactly one professor |
| R2 | A class only goes to a professor with `W_cp > 0`: eligible, preferring, or preassigned |
| R3 | Each professor meets their own minimum annual teaching load |
| R4 | Overload above that minimum stays within the professor's cap |
| R5 | Imbalance between the two semesters stays within the professor's cap, for a professor active in both |
| R6 | Cap on PDS1/PDS2 classes per professor per semester |
| R7 | Cap on repeated classes of the same discipline per professor per year. PDS disciplines are exempt, since R6 already caps them |

R2 is enforced by construction: the model creates `x_cp` only where `W_cp > 0`.

## The weight matrix

`W_cp` is the weight of giving class `c` to professor `p`. The first rule that applies decides
it:

1. Professor inactive in the class's semester: 0.
2. Preassigned class: 10 to that professor, 0 to everyone else.
3. Stated preference for the class: that value, floored at 2.
4. Preference for a sibling class of the same discipline, in either semester: 2.
5. Otherwise eligibility: 1 if eligible, 0 if not.

A wrong weight never raises. The solver returns `OPTIMAL` for the wrong objective, so most
assignment bugs trace back to `Data._build_params`.

## Objectives

`PDTFModel` solves in four lexicographic stages:

| Stage | Objective | pt-BR |
| ----- | --------- | ----- |
| 1 | Maximize the mean `W_p` (average weight of a professor's classes) | satisfação global |
| 2 | Maximize the smallest `W_p` (`W_min`) | equilíbrio da satisfação |
| 3 | Minimize the mean `N_p` (distinct disciplines per professor) | fragmentação global |
| 4 | Minimize the largest `N_p` (`N_max`) | equilíbrio da fragmentação |

The objectives range over `P_otm`, the professors guaranteed a class (a positive minimum load
or a preassignment) outside the excluded categories. Objectives 1 and 3 are means over
`P_otm`; the model optimizes the sums, which share the optimum because `P_otm` is fixed, and
divides only when reporting.

`W_p` is truncated to `1/SCALE` so CP-SAT can hold it as an integer.

`N_p` counts `y_pd`, "professor `p` teaches at least one class of discipline `d` that was not
preassigned", over the disciplines other than PDS1/PDS2. Preassigned classes are left out
because they are fixed: counting them would let one professor's preassignments set `N_max`
for everyone. `W_min`, `N_max` and `y_pd` are variable definitions, not rules, and hold in
every stage.

## Stages, budgets and relaxation factors

Each stage optimizes its objective, then fixes that optimum as a bound on every later stage,
relaxed by its **relaxation factor**. A strict lock usually leaves the later objectives no
room to move. A lower-priority objective can never undo a higher-priority one by more than
the relaxation allows. The objective-3 relaxation is posted on the sum, so it counts
disciplines over all of `P_otm`, not per professor.

Each stage also has its own time budget and hands what it does not spend to the stages after
it, so a run is bounded by the sum of the four budgets.

`solve()` takes the budgets and factors as one `SolveSettings` (`api/src/config.py`). The CLI
flags and the `/solve` query parameters are flat (`max_time_obj1`, `relax_obj1`, and so on);
`build_solve_settings` is the one place they become that object.
