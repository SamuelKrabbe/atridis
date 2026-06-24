from argparse import Namespace
from pathlib import Path
import os
from src.utils.exceptions import DataValidationError, ModelStateError
from src.utils.logger import ExecutionLogger
from src.data.loader import DataLoader
from src.model import TCCModel
from src.data import Data
from src.utils.parser import Parser

BASE_DIR: Path = Path(__file__).resolve().parent
DATA_DIR: Path = BASE_DIR / "data" / "raw"

def main():
    # Valores default (podem ser alterados via CLI)
    default_max_time: float = float(os.getenv("SOLVER_MAX_TIME", 60.0))
    default_debug: bool = False
    default_ch_exc_max: float = 4.0
    default_delta_max: float = 4.0
    default_rep_max_disc: int = 2
    default_rep_max_pds: int = 2

    parser: Parser = Parser(
            default_max_time,
            default_debug,
            default_ch_exc_max,
            default_delta_max,
            default_rep_max_disc,
            default_rep_max_pds
            )
    args: Namespace = parser.parse_args()

    logger: ExecutionLogger = ExecutionLogger()
    logger.start()
    logger.header("CLI do Modelo do TCC")
    logger.log(f"Diretório de dados   : {DATA_DIR}")
    logger.log(f"Tempo max do solver  : {args.max_time:.2f}s")
    logger.log(f"Depuração            : {args.debug}")

    try:
        loader = DataLoader.from_csvs(
                data_dir=DATA_DIR,
                default_ch_exc_max=default_ch_exc_max,
                default_delta_max=default_delta_max,
                default_rep_max_disc=default_rep_max_disc,
                default_rep_max_pds=default_rep_max_pds
                )
        data = Data(loader)
        logger.log("Dados carregados com sucesso.")

        model = TCCModel(data, logger)
        model.build()
        logger.log("Modelo construído com sucesso.")

        model.solve(solver_max_time=args.max_time, debug_mode=args.debug)
        # model.export_to_csv()
        # model.export_to_json()

    except DataValidationError as e:
        logger.header("Falha na validação dos dados")
        for error in e.errors:
            logger.log(error, level="ERROR")

    except ModelStateError as e:
        logger.header("Erro no modelo")
        logger.log(str(e), level="ERROR")

    except Exception as e:
        logger.header("Erro inesperado")
        logger.log(str(e), level="ERROR")
        raise

if __name__ == "__main__":
    main()
