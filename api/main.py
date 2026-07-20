from argparse import Namespace
from pathlib import Path
import pandas as pd

from src.utils.exceptions import DataValidationError, ModelStateError
from src.utils.logger import ExecutionLogger
from src.utils.parser import Parser
from src.utils.exporter import SolutionExporter
from src.data.loader import DataLoader
from src.data import Data
from src.model import TCCModel, SolutionReporter, SolutionEvaluator

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data" / "raw"
SOLUTIONS_DIR: Path = BASE_DIR / "data" / "solutions"

def main():
    # Default values (can be changed via CLI)
    default_solver_max_time: float = 70.0
    default_solver_debug_mode: bool = False

    default_max_TO: float = 4.0
    default_max_DELTA: float = 4.0
    default_max_DR: int = 2
    default_max_PDS: int = 2

    loosen_obj1: float = 0.99
    loosen_obj2: float = 1.05
    loosen_obj3: int = 2

    parser: Parser = Parser(
            default_solver_max_time,
            default_solver_debug_mode,
            default_max_TO,
            default_max_DELTA,
            default_max_DR,
            default_max_PDS,
            loosen_obj1,
            loosen_obj2,
            loosen_obj3
            )
    args: Namespace = parser.parse_args()

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()
    logger.header("TCC Model CLI")
    logger.log(f"Data Directory     : {DATA_DIR}")
    logger.log(f"Solver Max Time    : {args.max_time:.2f}s")
    logger.log(f"Solver Debug Mode  : {args.debug_mode}")

    try:
        loader = DataLoader.from_csvs(
            data_dir=DATA_DIR,
            default_max_TO=default_max_TO,
            default_max_DELTA=default_max_DELTA,
            default_max_DR=default_max_DR,
            default_max_PDS=default_max_PDS
        )
        viable_solution: pd.DataFrame | None = loader.viable_solution

        data = Data(loader)
        logger.log("Data loaded successfully.")

        model = TCCModel(data, logger)
        model.build()
        logger.log("Model built successfully.")

        model.solve(
            solver_max_time=args.max_time, 
            solver_debug_mode=args.debug_mode,
            loosen_obj1=args.loosen_obj1,
            loosen_obj2=args.loosen_obj2,
            loosen_obj3=args.loosen_obj3
        )

        reporter = SolutionReporter(model)
        latest_solution: pd.DataFrame = reporter.get_assignments_df()

        exporter = SolutionExporter(logger)
        exporter.export_to_csv(latest_solution)

        # === EVALUATE SOLUTIONS: ORIGINAL VS. LATEST ===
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

    except ModelStateError as e:
        logger.header("Model State Error")
        logger.log(str(e), level="ERROR")

    except Exception as e:
        logger.header("Unexpected Error")
        logger.log(str(e), level="ERROR")
        raise

if __name__ == "__main__":
    main()
