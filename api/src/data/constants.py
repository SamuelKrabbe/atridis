class Constants:
    """
    Canonical column labels used internally throughout the codebase. These are NOT
    matched against the raw CSV header text -- DataLoader renames every schema-driven
    sheet's columns to these labels purely by POSITION (see
    DataLoader._rename_columns_by_position), so a typo or rewording in the source
    header no longer breaks parsing. Only the column COUNT and order matter, and
    those are enforced by DataValidator.validate_structure() before renaming happens.

    The eligibility sheet is the one exception: its columns are themselves data
    (discipline aliases, in no fixed order/count), so it stays matched by name.
    """

    # Sheet's canonical column labels
    DISC_NAME: str = "Nome"
    DISC_ALIAS: str = "Abreviação"
    DISC_H: str = "CH"

    PROF_NAME: str = "Nome"
    PROF_ALIAS: str = "Abreviação"
    PROF_ACTIVE: str = "Ativo semestre"
    PROF_MIN_TL: str = "CH mínima semestre"
    PROF_MAX_TO: str = "CH excedente ano máxima"
    PROF_MAX_DELTA: str = "Desbalanceamento máximo"
    PROF_MAX_DR: str = "Repetição ano máxima"

    CLASS_SEM: str = "Semestre"
    CLASS_DISC: str = "Disciplina"
    CLASS_NUM: str = "Turma"
    CLASS_PREASSIGNED: str = "Professor pré-atribuído"

    PREF_PROF: str = "Professor"
    PREF_SEM: str = "Semestre"
    PREF_DISC: str = "Disciplina"
    PREF_CLASS_NUM: str = "Turma"
    PREF_VALUE: str = "Preferência"

    # Only used as output header text when writing our own solution/report CSVs
    # (see SolutionReporter) -- reading an externally supplied solution uses the
    # SOLUTION_*_IDX positions below instead.
    SOLUTION_SEM: str = "Semestre"
    SOLUTION_DISC: str = "Disciplina"
    SOLUTION_CLASS_NUM: str = "Turma"
    SOLUTION_PROF_ASSIGNED: str = "Professor atribuído"

    WEIGHT_MAX: int = 10
    WEIGHT_PREASSIGNED: int = 10
    WEIGHT_MIN_PREF: int = 2
    WEIGHT_ZERO: int = 0

    # Disciplines that are one course split across the two semesters: R9 caps them per
    # semester, R10 skips them, and N_p counts them as a single discipline.
    PDS_DISC_ALIASES: tuple[str, ...] = ("PDS1", "PDS2")

    # --- Raw input column layout (0-indexed position in the source CSV) ---

    # Disciplines: Nome, Abreviação, CH
    DISC_COLUMN_COUNT: int = 3

    # Professors: Nome, Abreviação, [Ativo semestre <s>]*, [CH mínima semestre <s>]*,
    # CH excedente ano máxima, Desbalanceamento máximo, Repetição ano máxima.
    # Total column count depends on len(semesters): PROF_FIXED_COLUMN_COUNT + 2 * n_sem.
    PROF_FIXED_COLUMN_COUNT: int = 5

    # Classes: Semestre, Disciplina, Turma, Turno, Cursos, Professor pré-atribuído.
    # "Turno"/"Cursos" (positions 3-4) are descriptive-only and unused by the solver,
    # but still occupy fixed slots so "Professor pré-atribuído" stays at position 5.
    CLASS_COLUMN_COUNT: int = 6
    CLASS_PREASSIGNED_IDX: int = 5

    # Preferences: Professor, Semestre, Disciplina, Turma, Preferência
    PREF_COLUMN_COUNT: int = 5

    # Solution (external upload, parsed row-by-row by
    # SolutionChecker/SolutionEvaluator.parse_solution_row): Semestre, Disciplina,
    # Turma, Professor atribuído
    SOLUTION_SEM_IDX: int = 0
    SOLUTION_DISC_IDX: int = 1
    SOLUTION_CLASS_NUM_IDX: int = 2
    SOLUTION_PROF_ASSIGNED_IDX: int = 3
