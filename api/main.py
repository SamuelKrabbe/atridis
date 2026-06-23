from pathlib import Path
import argparse
import os

from src.utils.exceptions import DataValidationError, ModelStateError
from src.utils.logger import ExecutionLogger
from src.data.loader import DataLoader
from src.model import TCCModel
from src.data import Data

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data" / "raw"

def main():
    parser = argparse.ArgumentParser(description="TCC Model Solver CLI")
    default_max_time = float(os.getenv("SOLVER_MAX_TIME", 60.0))

    parser.add_argument(
        "-t", "--max-time",
        type=float,
        default=default_max_time,
        help=f"Global max time limit in seconds (default: {default_max_time})"
    )
    parser.add_argument(
        "-d", "--debug",
        action="store_true",
        help="Enable debug mode"
    )
    args = parser.parse_args()

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()
    logger.header("TCC Model Solver CLI")
    logger.log(f"Data directory  : {DATA_DIR}")
    logger.log(f"Max solver time : {args.max_time:.2f}s")
    logger.log(f"Debug           : {args.debug}")

    try:
        loader = DataLoader.from_csvs(DATA_DIR)
        data = Data(loader)
        logger.log("Data loaded successfully.")

        model = TCCModel(data, logger)
        model.build()
        logger.log("Model built successfully.")

        model.solve(solver_max_time=args.max_time, debug_mode=args.debug)
        # model.export_to_csv()
        # model.export_to_json()

    except DataValidationError as e:
        logger.header("Data validation failed")
        for error in e.errors:
            logger.log(error, level="ERROR")

    except ModelStateError as e:
        logger.header("Model error")
        logger.log(str(e), level="ERROR")

    except Exception as e:
        logger.header("Unexpected error")
        logger.log(str(e), level="ERROR")
        raise

if __name__ == "__main__":
    main()
