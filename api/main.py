from data.loader import DataLoader
from src.model import TCCModel
from src.data import Data
from pathlib import Path

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data" / "raw"

def main():
    loader: DataLoader = DataLoader.from_csvs(DATA_DIR)
    data: Data = Data(loader)
    print("\n=> Data prepared")

    model: TCCModel = TCCModel(data)

    model.build()
    print("=> TCC Model built")

    model.solve()
    # model.print_solution()
    model.export_to_csv()

if __name__ == "__main__":
    main()
