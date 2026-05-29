from __future__ import annotations
from typing import TYPE_CHECKING, Callable

from src.data.loader import DataLoader
from src.data.constants import Constants

if TYPE_CHECKING:
    from src.data import Data

class DataPrinter:
    def __init__(self, loader: DataLoader, data: Data) -> None:
        self._loader = loader
        self._data = data

    def _print(self, header: str, printers: dict[str, Callable], target: str) -> None:
        if target == "all":
            print(header)
            for fn in printers.values():
                fn()
        elif target in printers:
            print(header)
            printers[target]()
        else:
            print(f"Unknown target: {target!r}. Choose from: {list(printers)}")

    def print_sets(self, target: str = "all") -> None:
        data: Data = self._data

        self._print("\nÍndices e conjuntos:", {
            "professors": lambda: self._print_mapping("Professores", data.professor_to_id),
            "disciplines": lambda: self._print_mapping("Disciplinas", data.discipline_to_id),
            "semesters":   lambda: self._print_mapping("Semestres",   data.semester_to_id),
            "classes":     lambda: self._print_mapping("Turmas",      data.class_to_id),
            }, target)

    def print_parameters(self, target: str = "all") -> None:
        self._print("\nParâmetros:", {
            "weights":   self._print_weights,
            "aptitudes":   self._print_aptitudes,
            "active":      self._print_active,
            "semesters":   self._print_semesters,
            "disciplines": self._print_disciplines,
            }, target)

    @staticmethod
    def _print_mapping(label: str, mapping: dict) -> None:
        print(f"\n  {label}:")
        for key, val in mapping.items():
            print(f"    {key} -> {val}")

    def _print_active(self) -> None:
        data: Data = self._data
        active_str: str

        print("\n  Atividade dos professores:")
        for (p, s), active in data.active.items():
            active_str = "Ativo"
            if not active: 
                active_str: str = "Não Ativo"
            print(f"    {data.id_to_professor[p]} no {data.id_to_semester[s]} -> {active_str}")

    def _print_semesters(self) -> None:
        data: Data = self._data

        print("\n  Semestres das turmas:")
        for class_id, semester_id in data.classes_semesters.items():
            print(f"    {data.id_to_class[class_id]} -> {data.id_to_semester[semester_id]}")

    def _print_disciplines(self) -> None:
        data: Data = self._data

        print("\n  Disciplinas das turmas:")
        for class_id, discipline_id in data.classes_disciplines.items():
            print(f"    {data.id_to_class[class_id]} -> {data.id_to_discipline[discipline_id]}")

    def _print_aptitudes(self) -> None:
        data: Data = self._data
        aptitude_str: str

        print("\n  Aptidão dos professores:")
        for (p, d), aptitude in data.aptitude.items():
            aptitude_str = "Atua"
            if not aptitude: 
                aptitude_str: str = "Não Atua"
            print(f"    {data.id_to_professor[p]} {aptitude_str} em {data.id_to_discipline[d]}")

    def _print_weights(self) -> None:
        loader: DataLoader = self._loader
        data: Data = self._data

        print("\n  Pesos das turmas:")
        for (t, p), weight in data.weights.items():
            professor: str = data.id_to_professor[p]
            semester, discipline_alias, class_num = loader.classes.loc[t, [
                        Constants.CLASS_SEMESTER, 
                        Constants.CLASS_DISCIPLINE, 
                        Constants.CLASS_NUMBER,
                    ]]
            print(f"    Peso {discipline_alias}(T{class_num}) <S{semester}> -> {professor}: {weight}")
