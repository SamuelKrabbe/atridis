"""Suporte ao editor de solução: contexto da instância e turmas fixadas."""
import math
from typing import Any

import pandas as pd

from src.data import Data
from src.data.constants import Constants, is_empty_optional
from src.model import PDTFModel
from src.utils.exceptions import DataValidationError
from src.utils.problems import Code, Problem

# O editor gera o upload, então o texto não cita nome de arquivo.
FIXED_SOURCE: str = "das turmas fixadas"


def edit_context(data: Data) -> dict[str, Any]:
    """Retorna os limites dos professores e os W_cp positivos das turmas.

    O editor recalcula cargas, R3-R7 e os objetivos com esses dados, então suas
    fórmulas precisam acompanhar o PDTFModel e o Reporter.

    Args:
        data: Instância validada, a mesma que a execução recebeu.

    Returns:
        Dicionário com `semesters`, `max_pds`, `scale` (a escala inteira de
        W_p, `PDTFModel.SCALE`), `professors` (limites resolvidos de cada um)
        e `classes`. As turmas seguem a ordem de `data.classes.index`, e o
        editor usa a posição como id. Cada turma traz seus W_cp positivos por
        alias e `line`, a linha no CSV de Turmas, por onde o editor acha a
        turma de um problema FIX.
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
    """Lê "2" ou "2.0" como 2: o pandas grava assim uma coluna int com vazios.

    Raises:
        ValueError: O texto não é um número inteiro.
    """
    value: float = float(text)
    if not math.isfinite(value) or not value.is_integer():
        raise ValueError(text)
    return int(value)


def fixed_assignments(data: Data, frame: pd.DataFrame) -> dict[int, int]:
    """Resolve as turmas fixadas, lidas no formato do CSV de solução.

    Os problemas não têm alvo, pois o upload não é uma das planilhas; cada um
    cita sua linha no texto.

    Returns:
        id da turma -> id do professor.

    Raises:
        DataValidationError: A1 para arquivo com colunas a menos, vazio, com
            mais linhas que turmas ou com linha que não resolve; A2 para turma
            repetida; PRE para conflito com pré-atribuição; R2 para W_cp = 0.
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
    # Sem isto, a execução rodaria sem nenhuma fixação e sem aviso.
    if frame.empty:
        raise DataValidationError([Problem(
            code=Code.A1,
            problem=f"O arquivo {FIXED_SOURCE} não tem nenhuma linha de turma.",
            fix=(
                "Fixe ao menos uma turma no editor de solução ou reotimize sem enviar o "
                "arquivo."
            ),
        )])
    # Antes do laço: um upload de 10 MB prenderia o worker por dezenas de
    # segundos e geraria um problema por linha.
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

    # “Desde então, muitos dos Seus discípulos se retiraram e já não andavam com
    # Ele. Então, Jesus perguntou aos Doze: Quereis vós também retirar-vos?
    # Respondeu-Lhe Simão Pedro: Senhor, a quem iríamos nós? Tu tens as palavras
    # da vida eterna. E nós cremos e sabemos que Tu és o Santo de Deus!”
    # Jo 6,67-70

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
