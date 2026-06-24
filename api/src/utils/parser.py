import argparse

class Parser:
    def __init__(
            self,
            default_solver_max_time: float,
            default_debug: bool,
            default_ch_exc_max: float,
            default_delta_max: float,
            default_rep_max_disc: int,
            default_rep_max_pds: int
             ):
        self.default_solver_max_time = default_solver_max_time
        self.default_debug = default_debug
        self.default_ch_exc_max = default_ch_exc_max
        self.default_delta_max = default_delta_max
        self.default_rep_max_disc = default_rep_max_disc
        self.default_rep_max_pds = default_rep_max_pds

    def parse_args(self) -> argparse.Namespace:
        parser = argparse.ArgumentParser(description="CLI do Modelo do TCC")
        parser.add_argument(
            "-t", "--max-time",
            type=float,
            default=self.default_solver_max_time,
            help=f"Tempo max do solver em segundos (default: {self.default_solver_max_time})"
        )
        parser.add_argument(
            "-d", "--debug",
            action="store_true",
            default=self.default_debug,
            help=f"Habilitar logs de depuração (default: {self.default_debug})"
        )
        parser.add_argument(
            "-E", "--ch-exc-max",
            type=float,
            default=self.default_ch_exc_max,
            help=f"CH excedente máxima anual default (default: {self.default_ch_exc_max})"
        )
        parser.add_argument(
            "-D", "--delta-max",
            type=float,
            default=self.default_delta_max,
            help=f"Desbalanceamento máximo default (default: {self.default_delta_max})"
        )
        parser.add_argument(
            "-rd", "--rep-max-disc",
            type=int,
            default=self.default_rep_max_disc,
            help=f"Repetição máxima de disciplina no ano default (default: {self.default_rep_max_disc})"
        )
        parser.add_argument(
            "-rpds", "--rep-max-pds",
            type=int,
            default=self.default_rep_max_pds,
            help=f"Repetição máxima de PDS no semestre default (default: {self.default_rep_max_pds})"
        )
        return parser.parse_args()
