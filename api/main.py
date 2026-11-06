"""CLI: resolve uma instância a partir dos CSVs e grava o resultado."""
from argparse import Namespace
from pathlib import Path

import pandas as pd

from src.config import DEFAULTS, SolveSettings, build_solve_settings
from src.data import Data
from src.data.loader import DataLoader
from src.model import PDTFModel, SolutionEvaluator, SolutionReporter
from src.utils.exceptions import DataValidationError, PDTFModelError
from src.utils.exporter import SolutionExporter
from src.utils.logger import ExecutionLogger
from src.utils.parser import Parser

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data" / "default"
SOLUTIONS_DIR: Path = BASE_DIR / "data" / "solutions"

def main() -> None:
    """Resolve a instância e grava a solução em data/solutions.

    Se o diretório de entrada tiver um CSV viable_solution, compara a nova
    solução com ele.
    """
    parser: Parser = Parser(DEFAULTS, DATA_DIR)
    args: Namespace = parser.parse_args()

    settings: SolveSettings = build_solve_settings(
        max_time_obj1=args.max_time_obj1,
        max_time_obj2=args.max_time_obj2,
        max_time_obj3=args.max_time_obj3,
        max_time_obj4=args.max_time_obj4,
        solver_debug_mode=args.debug_mode,
        relax_obj1=args.relax_obj1,
        relax_obj2=args.relax_obj2,
        relax_obj3=args.relax_obj3,
        no_time_limit=args.no_time_limit,
    )

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()
    logger.header("Atridis CLI")
    logger.log(f"Data Directory     : {args.input_dir}")
    logger.log(
        f"Excluded Categories: {', '.join(args.exclude_categories) or 'none'}"
    )
    logger.log(
        "Solver Max Time    : no limit" if settings.no_time_limit
        else f"Solver Max Time    : {settings.total_budget:.2f}s"
    )
    logger.log(f"Solver Debug Mode  : {settings.debug}")

    try:
        loader = DataLoader.from_csvs(
            data_dir=args.input_dir,
            default_max_TO=args.max_TO,
            default_max_DELTA=args.max_DELTA,
            default_max_DR=args.max_DR,
            default_max_PDS=args.max_PDS,
            excluded_categories=args.exclude_categories,
        )
        viable_solution: pd.DataFrame | None = loader.viable_solution

        data = Data(loader)
        logger.log("Data loaded successfully.")

        # “Jesus replicou: Eu sou o Pão da vida: aquele que vem a mim não terá
        # fome, e aquele que crê em mim jamais terá sede. [...] Todo aquele que
        # o Pai me dá virá a mim, e o que vem a mim não o lançarei fora.”
        # Jo 6,35.37

        model = PDTFModel(data, logger)
        model.build()
        logger.log("Model built successfully.")

        model.solve(settings)

        reporter = SolutionReporter(model)
        latest_solution: pd.DataFrame = reporter.get_assignments_df()

        exporter = SolutionExporter(logger)
        exporter.export_to_csv(latest_solution)

        solutions_to_compare: dict[str, pd.DataFrame] = {}

        if viable_solution is not None:
            solutions_to_compare["Original Viable Solution"] = viable_solution
            logger.log("Added 'Original Viable Solution' to comparison list.")
        else:
            logger.log("Original viable solution not found in loader.", level="WARN")

        solutions_to_compare["Latest Generated Solution"] = latest_solution
        logger.log("Added 'Latest Generated Solution' to comparison list.")

        if len(solutions_to_compare) >= 2:
            evaluator = SolutionEvaluator(data, logger)
            comparison_results = evaluator.compare_solutions(solutions_to_compare)
            
            exporter.export_comparison(
                comparison_results=comparison_results,
                prefix="latest_comp"
            )
        else:
            logger.log(
                "Skipping comparison: Need both the original viable solution and latest run.", 
                level="WARN"
            )

    except DataValidationError as e:
        logger.header("Input Data Validation Failed")
        for error in e.errors:
            logger.log(error, level="ERROR")

    # Inviabilidade e falta de tempo são desfechos esperados: sem traceback.
    except PDTFModelError as e:
        logger.header("Solve Failed")
        logger.log(str(e), level="ERROR")
        for error in e.errors:
            logger.log(error, level="ERROR")

    except Exception as e:
        logger.header("Unexpected Error")
        logger.log(str(e), level="ERROR")
        raise

if __name__ == "__main__":
    main()
