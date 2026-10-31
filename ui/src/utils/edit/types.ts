/** One professor as `POST /edit/context` describes them, bounds already resolved */
export interface EditProfessor {
  alias: string;
  name: string;
  category: string;
  /** Left out of the four objectives by category */
  excluded: boolean;
  /** P_atrib: owed a minimum load, or holding a preassigned class. Only these have a W_p. */
  guaranteed_class: boolean;
  /** P_otm: the four objectives range over these professors */
  in_objectives: boolean;
  /** Per semester, in `EditContext.semesters` order */
  active: boolean[];
  /** Per semester, in `EditContext.semesters` order */
  min_load: number[];
  /** Hours above the annual minimum the professor may carry (TO_max) */
  max_overload: number;
  /** Largest gap in hours between the two semesters (Δ_max) */
  max_imbalance: number;
  /** Most classes of one discipline the professor may hold (DR_max) */
  max_repetition: number;
}

/** One class as `POST /edit/context` describes it */
export interface EditClass {
  /** Its line in the Turmas CSV, which is how a problem's target names it */
  line: number;
  semester: number;
  discipline: string;
  discipline_name: string;
  number: number;
  hours: number;
  /** M, T, N or I; anything else is shown as it came */
  shift: string;
  pds: boolean;
  /** Alias of the professor the class is locked to, if any */
  preassigned: string | null;
  /** W_cp of every professor who may take the class, positive weights only */
  weights: Record<string, number>;
}

/** The body of a `POST /edit/context` answer */
export interface EditContext {
  /** The solver's integer scale for W_p (`PDTFModel.SCALE`) */
  scale: number;
  semesters: number[];
  /** Most PDS classes one professor may hold in a semester */
  max_pds: number;
  professors: EditProfessor[];
  classes: EditClass[];
}
