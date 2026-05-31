from src.model import TCCModel
from src.data import Data
from pathlib import Path

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data/raw"

def main():
    data: Data = Data(DATA_DIR)
    print("\nData Prepared")

    model: TCCModel = TCCModel(data)

    model.build()
    print("TCC Model built")

    print("Solving...\n")
    model.solve()

if __name__ == "__main__":
    main()
