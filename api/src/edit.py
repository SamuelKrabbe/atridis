"""What the solution editor needs from the API, and the classes it pins"""
import math
from typing import Any

import pandas as pd

from src.data import Data
from src.data.constants import Constants, is_empty_optional
from src.model import PDTFModel
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, Problem

# How the CSV prose names the upload: the editor builds it, so the user never
# sees a file of her own.
FIXED_SOURCE: str = "das turmas fixadas"


def edit_context(data: Data) -> dict[str, Any]:
    """The instance as the solution editor needs it.

    The editor recomputes loads, R3-R7 and the four objectives itself as the
    user moves classes, so it needs every bound by professor and W_cp by class.
    The weight rules live in Data._build_params; the editor only reads W_cp.

    Args:
        data: The validated instance

    Returns:
        The PDS cap, the W_p scale, the professors with their resolved bounds
        and objective membership, and the classes with the positive weights of
        the professors who may take each one. Classes are listed in
        `data.classes` index order, and the editor uses the position as the
        class id; each carries its Turmas CSV line, which is how the editor
        finds the class a FIX problem's target names.
    """
    professors: list[dict[str, Any]] = [
        {
            "alias": data.id_to_prof[prof_id],
            "name": str(data.profs.loc[prof_id, Constants.PROF_NAME]),
            "category": str(data.profs.loc[prof_id, Constants.PROF_CATEGORY]),
            "excluded": prof_id in data.P_exc,
            "guaranteed_class": prof_id in data.P_atrib,
            "in_objectives": prof_id in data.P_otm,
            "active": [bool(data.A_ps[prof_id, s]) for s in data.semesters],
            "min_load": [data.STL_min_ps[prof_id, s] for s in data.semesters],
            "max_overload": data.TO_max_p[prof_id],
            "max_imbalance": data.DELTA_max_p[prof_id],
            "max_repetition": data.DR_max_p[prof_id],
        }
        for prof_id in data.profs.index
    ]

    weights: dict[int, dict[str, int]] = {class_id: {} for class_id in data.classes.index}
    for (class_id, prof_id), weight in data.W_cp.items():
        if weight > Constants.WEIGHT_ZERO:
            weights[class_id][data.id_to_prof[prof_id]] = weight

    shifts: pd.Series = data.classes.iloc[:, Constants.CLASS_SHIFT_IDX]

    classes: list[dict[str, Any]] = []
    for class_id in data.classes.index:
        class_num, disc_id, semester = data.id_to_class[class_id]
        preassigned: int | None = data.preassigned.get(class_id)
        shift: Any = shifts.loc[class_id]
        classes.append({
            "line": Data.csv_line(class_id),
            "semester": semester,
            "discipline": data.id_to_disc[disc_id],
            "discipline_name": str(data.discs.loc[disc_id, Constants.DISC_NAME]),
            "number": class_num,
            "hours": data.H_d[disc_id],
            "shift": "" if is_empty_optional(shift) else str(shift).strip(),
            "pds": disc_id in data.PDS_disc_ids,
            "preassigned": data.id_to_prof[preassigned] if preassigned is not None else None,
            "weights": weights[class_id],
        })

    return {
        "semesters": data.semesters,
        "max_pds": data.PDS_max_def,
        "scale": PDTFModel.SCALE,
        "professors": professors,
        "classes": classes,
    }


def _whole_number(text: str) -> int:
    """Reads "2" or "2.0" as 2, the way pandas writes an int column with blanks.

    Raises:
        ValueError: The text is not a whole number.
    """
    value: float = float(text)
    if not math.isfinite(value) or not value.is_integer():
        raise ValueError(text)
    return int(value)


def fixed_assignments(data: Data, frame: pd.DataFrame) -> dict[int, int]:
    """Resolves the classes pinned in the solution editor.

    The frame has the layout of a solution CSV, read by position
    (Constants.SOLUTION_*_IDX), with one row per pinned class. Every problem
    is collected before raising, so one round trip names them all. No problem
    carries a target: the upload is not one of the five sheets, so each names
    its CSV line instead.

    Args:
        data: The instance the aliases are resolved against
        frame: The parsed upload, as read_solution_csv() returns it

    Returns:
        class id -> professor id, one entry per row

    Raises:
        DataValidationError: A1 for a file with no rows, with more rows
            than the instance has classes, or with a row that does not
            resolve to a class and a professor of the instance; A2 for a
            class pinned twice; PRE for a preassigned class pinned to another
            professor; R2 for a professor with W_cp = 0 for the class.
    """
    width: int = Constants.SOLUTION_PROF_ASSIGNED_IDX + 1
    if frame.shape[1] < width:
        raise DataValidationError([Problem(
            code=Code.A1,
            problem=(
                f"O arquivo {FIXED_SOURCE} tem {frame.shape[1]} coluna(s), mas precisa de "
                f"{width}: {Constants.SOLUTION_SEM}, {Constants.SOLUTION_DISC}, "
                f"{Constants.SOLUTION_CLASS_NUM} e {Constants.SOLUTION_PROF_ASSIGNED}."
            ),
            fix="Gere o arquivo novamente pelo editor de solução.",
        )])
    # A file that pins nothing would run unpinned without a word, while its
    # sender meant to keep some classes where they are.
    if frame.empty:
        raise DataValidationError([Problem(
            code=Code.A1,
            problem=f"O arquivo {FIXED_SOURCE} não tem nenhuma linha de turma.",
            fix=(
                "Fixe ao menos uma turma no editor de solução ou reotimize sem enviar o "
                "arquivo."
            ),
        )])
    # Refused before the row loop: a 10 MB upload of extra rows would hold a
    # worker for tens of seconds and answer with one problem per row.
    class_count: int = len(data.class_to_id)
    if len(frame) > class_count:
        raise DataValidationError([Problem(
            code=Code.A1,
            problem=(
                f"O arquivo {FIXED_SOURCE} tem {len(frame)} linhas, mas os dados de entrada "
                f"oferecem só {class_count} turmas: há turmas repetidas ou inexistentes."
            ),
            fix="Gere o arquivo novamente pelo editor de solução.",
        )])

    problems: list[Problem] = []
    fixed: dict[int, int] = {}
    line_of: dict[int, int] = {}

    def unresolved(line: int, reason: str) -> Problem:
        return Problem(
            code=Code.A1,
            problem=f"A linha {line} {FIXED_SOURCE} {reason}",
            fix="Corrija a linha para usar as abreviações das planilhas de entrada.",
        )

    for idx, row in frame.iterrows():
        line: int = Data.csv_line(idx)
        cells: list[str] = [
            "" if pd.isna(row.iloc[i]) else str(row.iloc[i]).strip() for i in range(width)
        ]
        if any(not cell for cell in cells):
            problems.append(unresolved(line, "tem uma célula vazia."))
            continue

        try:
            semester: int = _whole_number(cells[Constants.SOLUTION_SEM_IDX])
            class_num: int = _whole_number(cells[Constants.SOLUTION_CLASS_NUM_IDX])
        except ValueError:
            problems.append(unresolved(
                line,
                f"tem '{Constants.SOLUTION_SEM}' ou '{Constants.SOLUTION_CLASS_NUM}' que não "
                "é um número inteiro."
            ))
            continue

        disc_alias: str = cells[Constants.SOLUTION_DISC_IDX]
        prof_alias: str = cells[Constants.SOLUTION_PROF_ASSIGNED_IDX]
        disc_id: int | None = data.disc_to_id.get(disc_alias)
        prof_id: int | None = data.prof_to_id.get(prof_alias)
        if disc_id is None:
            problems.append(unresolved(
                line, f"se refere à disciplina '{disc_alias}', que não é definida nos dados de "
                "entrada."
            ))
            continue
        if prof_id is None:
            problems.append(unresolved(
                line, f"se refere ao professor '{prof_alias}', que não é definido nos dados de "
                "entrada."
            ))
            continue
        class_id: int | None = data.class_to_id.get((class_num, disc_id, semester))
        if class_id is None:
            problems.append(unresolved(
                line, f"se refere à turma '{class_num}' de '{disc_alias}' no semestre "
                f"{semester}, que não é oferecida nos dados de entrada."
            ))
            continue

        which: str = f"A turma '{class_num}' de '{disc_alias}' no semestre {semester}"

        if class_id in fixed:
            problems.append(Problem(
                code=Code.A2,
                problem=(
                    f"{which} está fixada mais de uma vez: nas linhas {line_of[class_id]} e "
                    f"{line} {FIXED_SOURCE}."
                ),
                fix="Mantenha uma só linha para a turma.",
            ))
            continue

        preassigned_id: int | None = data.preassigned.get(class_id)
        if preassigned_id is not None and preassigned_id != prof_id:
            problems.append(Problem(
                code=Code.PRE,
                problem=(
                    f"{which} é pré-atribuída ao professor '{data.id_to_prof[preassigned_id]}', "
                    f"mas a linha {line} {FIXED_SOURCE} a fixa em '{prof_alias}'."
                ),
                fix=(
                    "Fixe-a no professor pré-atribuído ou desafixe-a; para mudá-la de "
                    "professor, altere a pré-atribuição na planilha Turmas."
                ),
            ))
            continue

        if data.W_cp.get((class_id, prof_id), 0) <= Constants.WEIGHT_ZERO:
            reason: str = (
                f"está marcado como inativo no semestre {semester}"
                if not data.A_ps.get((prof_id, semester), 0)
                else f"não é elegível para '{disc_alias}'"
            )
            problems.append(Problem(
                code=Code.R2,
                problem=(
                    f"{which} está fixada, na linha {line} {FIXED_SOURCE}, no professor "
                    f"'{prof_alias}', que {reason}."
                ),
                fix="Desafixe a turma ou fixe-a em um professor que possa recebê-la.",
            ))
            continue

        fixed[class_id] = prof_id
        line_of[class_id] = line

    if problems:
        raise DataValidationError(problems)
    return fixed
