from pathlib import Path
import argparse
import os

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
        help=f"Global maximum time limit in seconds (default: {default_max_time})"
    )

    parser.add_argument(
        "-d", "--debug",
        action="store_true",
        help="Enable debug mode"
    )

    args = parser.parse_args()

    loader: DataLoader = DataLoader.from_csvs(DATA_DIR)
    data: Data = Data(loader)
    print("\n=> Data prepared")

    model: TCCModel = TCCModel(data)

    model.build()
    print("=> TCC Model built")

    model.solve(solver_max_time=args.max_time, debug=args.debug)
    # model.print_solution()
    model.export_to_csv()

if __name__ == "__main__":
    main()
