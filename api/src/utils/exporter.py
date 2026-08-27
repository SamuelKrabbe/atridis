"""Writing of the CLI's output tables to data/solutions."""
import time
from pathlib import Path

import pandas as pd

from src.utils.logger import ExecutionLogger


class SolutionExporter:
    """Writes the CLI's output DataFrames to data/solutions.

    Also prints them to the run log.
    """

    def __init__(self, logger: ExecutionLogger) -> None:
        self.logger: ExecutionLogger = logger

    def print_dataframe(self, df: pd.DataFrame) -> None:
        """Logs a DataFrame as a formatted table."""
        self.logger.log("\n" + df.to_string(index=False))

    def export_to_csv(self, df: pd.DataFrame, prefix: str = "solution") -> Path:
        """Writes a DataFrame to a timestamped CSV under data/solutions.

        Returns:
            The path written, which includes the timestamp.
        """
        folder: Path = self._get_solutions_dir()
        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        file_path: Path = folder / f"{prefix}_{date_string}.csv"

        df.to_csv(file_path, index=False, encoding='utf-8-sig')
        self.logger.log(f"Exported CSV: {file_path}")
        return file_path

    def export_to_json(self, df: pd.DataFrame, prefix: str = "solution") -> Path:
        """Writes a DataFrame to a timestamped JSON file under data/solutions.

        Returns:
            The path written, which includes the timestamp.
        """
        folder: Path = self._get_solutions_dir()
        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        file_path: Path = folder / f"{prefix}_{date_string}.json"

        df.to_json(file_path, orient="records", indent=4)
        self.logger.log(f"Exported JSON: {file_path}")
        return file_path

    def export_comparison(
        self, comparison_results: dict[str, pd.DataFrame], prefix: str = "comp"
    ) -> dict[str, Path]:
        """Writes SolutionEvaluator.compare_solutions' tables as CSVs.

        Returns:
            "global_path" and "professors_path", the two files written.
        """
        folder: Path = self._get_solutions_dir()
        date_string: str = time.strftime("%Y_%m_%d_%H%M%S")
        
        global_path: Path = folder / f"{prefix}_global_{date_string}.csv"
        profs_path: Path = folder / f"{prefix}_professors_{date_string}.csv"

        comparison_results["global_comparison"].to_csv(
            global_path, index=False, encoding="utf-8-sig"
        )
        comparison_results["professors_comparison"].to_csv(
            profs_path, index=False, encoding="utf-8-sig"
        )

        self.logger.log(f"Global comparison exported to: {global_path}")
        self.logger.log(f"Professors comparison exported to: {profs_path}")

        return {"global_path": global_path, "professors_path": profs_path}

    def _get_solutions_dir(self) -> Path:
        base_directory: Path = Path(__file__).resolve().parent.parent.parent
        folder: Path = base_directory / "data" / "solutions"
        folder.mkdir(parents=True, exist_ok=True)
        return folder
