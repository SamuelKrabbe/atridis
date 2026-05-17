from src.data import Data
from ortools.sat.python import cp_model
from pathlib import Path

BASE_DIR: Path = Path(__file__).resolve().parent

def main():
    print("This is my TCC!")
    data: Data = Data(BASE_DIR)
    model: cp_model.CpModel = cp_model.CpModel()

    # data.print_sets("professors")
    data.print_parameters("weights")

if __name__ == "__main__":
    main()
