from src.data.loader import DataLoader
from src.data.parameters import Parameters
from typing import Callable

class DataPrinter:
    def __init__(self, loader: DataLoader, params: Parameters) -> None:
        self._loader = loader
        self._params = params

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
        params = self._params
        self._print("\nÍndices e conjuntos:", {
            "professors": lambda: self._print_mapping("Professores", params.professor_to_id),
            "disciplines": lambda: self._print_mapping("Disciplinas", params.discipline_to_id),
            "semesters":   lambda: self._print_mapping("Semestres",   params.semester_to_id),
            "classes":     lambda: self._print_mapping("Turmas",      params.class_to_id),
            }, target)

    def print_parameters(self, target: str = "all") -> None:
        self._print("\nParâmetros:", {
            "active":      self._print_active,
            "semesters":   self._print_semesters,
            "disciplines": self._print_disciplines,
            "aptitudes":   self._print_aptitudes,
            "weights":   self._print_weights,
            }, target)

    @staticmethod
    def _print_mapping(label: str, mapping: dict) -> None:
        print(f"\n  {label}:")
        for key, val in mapping.items():
            print(f"    {key} -> {val}")

    def _print_active(self) -> None:
        params = self._params
        active_str: str

        print("\n  Atividade dos professores:")
        for (p, s), active in params.active.items():
            active_str = "Ativo"
            if not active: 
                active_str: str = "Não Ativo"
            print(f"    {params.id_to_professor[p]} no {params.id_to_semester[s]} -> {active_str}")

    def _print_semesters(self) -> None:
        params = self._params
        print("\n  Semestres das turmas:")
        for class_id, semester_id in params.classes_semesters.items():
            print(f"    {params.id_to_class[class_id]} -> {params.id_to_semester[semester_id]}")

    def _print_disciplines(self) -> None:
        params = self._params
        print("\n  Disciplinas das turmas:")
        for class_id, discipline_id in params.classes_disciplines.items():
            print(f"    {params.id_to_class[class_id]} -> {params.id_to_discipline[discipline_id]}")

    def _print_aptitudes(self) -> None:
        params = self._params
        aptitude_str: str

        print("\n  Aptidão dos professores:")
        for (p, d), aptitude in params.aptitude.items():
            aptitude_str = "Atua"
            if not aptitude: 
                aptitude_str: str = "Não Atua"
            print(f"    {params.id_to_professor[p]} no {params.id_to_discipline[d]} -> {aptitude_str}")

    def _print_weights(self) -> None:
        loader: DataLoader = self._loader
        params: Parameters = self._params
        print("\n  Pesos das turmas:")
        for (t, p), weight in params.weights.items():
            professor: str = params.id_to_professor[p]
            semester, class_alias = loader.classes.loc[t, ["Semestre", "Abreviação"]]
            print(f"    Peso {class_alias} semestre {semester} para {professor} -> {weight}")
