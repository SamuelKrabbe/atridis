"""Exportação interativa das planilhas do Drive para api/data

Rode `python -m scripts.sync_data` a partir de api/. Lista as pastas
permitidas do Drive, pergunta que pasta ou planilha exportar e grava cada aba
como CSV. O Drive só é lido.
"""
import csv
import glob
import re
import sys
import time
from collections import Counter
from collections.abc import Callable, Sequence
from dataclasses import dataclass, field
from pathlib import Path
from typing import TypeVar

from scripts.config import ALLOWED_FOLDERS, DATA_OUTPUT, INSTANCE_FOLDER
from scripts.sync.auth import SyncSetupError, load_credentials
from scripts.sync.drive import GoogleDriveClient
from scripts.sync.errors import describe_error, is_transient, short_reason
from scripts.sync.models import GoogleFolder, GoogleSpreadsheet
from scripts.sync.sheets import GoogleSheetsClient

_INVALID_CHARS = re.compile(r'[\\/:*?"<>|\x00-\x1f]')

T = TypeVar("T")
Named = TypeVar("Named", GoogleFolder, GoogleSpreadsheet)

ROOT_LABEL = "the Drive root folder"


@dataclass
class SyncReport:
    """O que uma exportação gravou e os problemas que encontrou"""

    written: list[Path] = field(default_factory=list)
    failures: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def fail(self, message: str) -> None:
        self.failures.append(message)
        print(f"     [ERROR] {message}")

    def warn(self, message: str) -> None:
        self.warnings.append(message)
        print(f"     [WARN] {message}")


def safe_name(name: str) -> str:
    """Torna um nome do Drive seguro como nome de arquivo ou diretório."""
    cleaned = _INVALID_CHARS.sub("_", name).strip(" .")
    return cleaned or "unnamed"


def with_retry(
    func: Callable[[], T],
    *,
    label: str,
    attempts: int = 4,
    base_delay: float = 1.0,
) -> T:
    """Chama func, repetindo só as falhas transitórias.

    Limite de taxa, erro de servidor e queda de rede são repetidos com uma
    espera que dobra a cada vez; acesso negado ou recurso inexistente sobem na
    hora.

    Args:
        label: O que está sendo lido, citado no aviso de nova tentativa
        attempts: Total de chamadas, contando a primeira
        base_delay: Segundos até a primeira repetição

    Raises:
        Exception: O que func levantou, se a falha é permanente ou as
            tentativas acabaram
    """
    for attempt in range(1, attempts):
        try:
            return func()
        except Exception as exc:
            if not is_transient(exc):
                raise
            wait: float = base_delay * 2 ** (attempt - 1)
            print(
                f"     [WARN] Reading {label} failed ({short_reason(exc)}); "
                f"retrying in {wait:g}s ({attempt}/{attempts - 1})"
            )
            time.sleep(wait)
    return func()


def write_csv_atomic(file_path: Path, values: list[list[str]]) -> None:
    """Grava um CSV retangular, substituindo o destino de uma vez.

    Grava num .tmp e o renomeia sobre o destino: uma execução interrompida
    deixa o arquivo antigo ou o novo, nunca meia planilha. Linhas curtas são
    completadas até a mais larga, pois cada linha da aba termina na última
    célula preenchida.
    """
    tmp_path = file_path.with_suffix(file_path.suffix + ".tmp")
    num_cols: int = max((len(row) for row in values), default=0)

    try:
        with open(tmp_path, mode="w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            for row in values:
                writer.writerow(row + [""] * (num_cols - len(row)))
        tmp_path.replace(file_path)
    except BaseException:
        tmp_path.unlink(missing_ok=True)
        raise


def unique_by_name(items: list[Named], where: str, report: SyncReport) -> list[Named]:
    """Descarta todo item de nome repetido, que gravaria nos mesmos CSVs.

    Cada nome repetido vira uma falha no relatório.

    Args:
        where: Onde os itens foram listados, já como a mensagem o nomeia
    """
    counts: Counter[str] = Counter(item.name for item in items)
    for name, count in counts.items():
        if count > 1:
            report.fail(
                f"{where} holds {count} items named '{name}', which would write to the "
                "same files, so none of them was exported. Rename or remove the extras."
            )
    return [item for item in items if counts[item.name] == 1]


def sync_spreadsheet(
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
    spreadsheet: GoogleSpreadsheet,
    report: SyncReport,
) -> None:
    """Grava cada aba de uma planilha como CSV em data/.

    Em INSTANCE_FOLDER, as abas vão direto para data/<folder> como
    "<spreadsheet> - <sheet>.csv", o formato que DataLoader.from_csvs procura.
    As outras pastas ganham um diretório por planilha. Uma aba que falha vai
    para o relatório e as demais seguem.
    """
    what: str = f"spreadsheet '{spreadsheet.name}'"
    print(f"  -> Synchronizing {what}...")

    try:
        sheet_names: list[str] = with_retry(
            lambda: sheets.list_sheet_names(spreadsheet), label=what
        )
    except Exception as exc:
        report.fail(describe_error(exc, what))
        return

    target_dir: Path
    prefix: str
    if folder.name == INSTANCE_FOLDER:
        target_dir = DATA_OUTPUT / folder.name
        prefix = f"{safe_name(spreadsheet.name)} - "
    else:
        target_dir = DATA_OUTPUT / folder.name / safe_name(spreadsheet.name)
        prefix = ""

    claimed: dict[Path, str] = {}

    for sheet_name in sheet_names:
        sheet_what: str = f"worksheet '{sheet_name}' of {what}"
        file_path: Path = target_dir / f"{prefix}{safe_name(sheet_name)}.csv"

        if file_path in claimed:
            report.fail(
                f"Worksheets '{claimed[file_path]}' and '{sheet_name}' of {what} both "
                f"save as '{file_path.name}', so only the first was exported. Rename one."
            )
            continue
        claimed[file_path] = sheet_name

        try:
            values: list[list[str]] = with_retry(
                lambda: sheets.get_sheet_values(spreadsheet, sheet_name),
                label=sheet_what,
            )
        except Exception as exc:
            report.fail(describe_error(exc, sheet_what))
            continue

        if not values:
            report.warn(
                f"The {sheet_what} is empty, so it was not exported. Any previous "
                f"'{file_path.name}' was kept and may be out of date."
            )
            continue

        try:
            target_dir.mkdir(parents=True, exist_ok=True)
            write_csv_atomic(file_path, values)
        except OSError as exc:
            report.fail(f"Could not write {file_path}: {exc.strerror or exc}")
            continue

        report.written.append(file_path)
        print(f"     [OK] Saved: {file_path.relative_to(DATA_OUTPUT.parent)}")

    # Só avisa, sem apagar: pode ser um arquivo posto à mão. Mas o DataLoader
    # casa abas por palavra-chave e ainda pode ler uma cópia velha.
    if target_dir.is_dir():
        leftovers: list[str] = sorted(
            path.name
            for path in target_dir.glob(f"{glob.escape(prefix)}*.csv")
            if path not in claimed
        )
        if leftovers:
            report.warn(
                f"{target_dir.relative_to(DATA_OUTPUT.parent)} holds CSVs no worksheet of "
                f"{what} wrote: {', '.join(leftovers)}. Delete them if their worksheet was "
                "renamed or removed, or the loader may still read them."
            )


def list_spreadsheets(
    drive: GoogleDriveClient, folder: GoogleFolder, report: SyncReport
) -> list[GoogleSpreadsheet]:
    """Devolve as planilhas da pasta que podem ser exportadas.

    Falha de listagem e nome repetido vão para o relatório.
    """
    what: str = f"folder '{folder.name}'"
    try:
        listed: list[GoogleSpreadsheet] = with_retry(
            lambda: drive.list_spreadsheets(folder), label=what
        )
    except Exception as exc:
        report.fail(describe_error(exc, what))
        return []
    if not listed:
        report.warn(f"The {what} holds no spreadsheets.")
    return unique_by_name(listed, f"The {what}", report)


def find_folders(drive: GoogleDriveClient, report: SyncReport) -> list[GoogleFolder]:
    """Devolve as pastas permitidas que a raiz do Drive contém.

    Raises:
        Exception: Não foi possível listar a pasta raiz.
    """
    present: list[GoogleFolder] = unique_by_name(
        with_retry(drive.list_folders, label=ROOT_LABEL), "The Drive root folder", report
    )
    by_name: dict[str, GoogleFolder] = {folder.name: folder for folder in present}

    for name in ALLOWED_FOLDERS:
        if name not in by_name:
            report.warn(
                f"The Drive root folder has no folder named '{name}' (it has: "
                f"{', '.join(sorted(by_name)) or 'none'}). Rename it on Drive, or update "
                "ALLOWED_FOLDERS in scripts/config.py."
            )
    return [by_name[name] for name in ALLOWED_FOLDERS if name in by_name]


def print_header(title: str) -> None:
    print("\n" + "=" * 60)
    print(f" {title}")
    print("=" * 60)


def print_summary(report: SyncReport) -> None:
    """Repete os problemas no fim, para não se perderem num log longo."""
    print_header("SUMMARY")
    print(f" {len(report.written)} CSV(s) written")
    for warning in report.warnings:
        print(f" [WARN] {warning}")
    for failure in report.failures:
        print(f" [ERROR] {failure}")
    if report.failures:
        print(
            f" [FAILED] {len(report.failures)} problem(s); the CSVs they concern were "
            "left as they were."
        )
    else:
        print(" [SUCCESS] Export completed.")


def prompt_selection(
    items: Sequence[str],
    entity_name: str,
    allow_all: bool = True,
) -> int | None:
    """Pede um dos itens, repetindo até a resposta ser válida.

    Args:
        allow_all: Oferece a opção 0, que exporta tudo

    Returns:
        O índice escolhido (a partir de 1), 0 para "todos" ou None se o
        usuário saiu
    """
    while True:
        print_header(f"SELECT {entity_name.upper()}")

        if allow_all:
            print(f" [0] Export all {entity_name}")

        for idx, item in enumerate(items, start=1):
            print(f" [{idx}] {item}")

        print("-" * 60)
        print(" [q] Quit / Return to previous menu")
        print("=" * 60)

        choice: str = input(f"Select an option (0-{len(items)} or 'q'): ").strip().lower()

        if choice == "q":
            return None
        if choice == "0" and allow_all:
            return 0
        if choice.isdigit():
            val: int = int(choice)
            if 1 <= val <= len(items):
                return val

        print("\n[ERROR] Invalid selection. Please choose a valid option.")


def run_menu(drive: GoogleDriveClient, sheets: GoogleSheetsClient) -> int:
    """Roda o menu de pastas até o usuário sair.

    Returns:
        0 quando o usuário sai, 1 se nenhuma pasta permitida pôde ser listada
    """
    while True:
        report = SyncReport()
        try:
            folders: list[GoogleFolder] = find_folders(drive, report)
        except Exception as exc:
            report.fail(
                f"{describe_error(exc, ROOT_LABEL)} Check GOOGLE_DRIVE_ROOT_FOLDER_ID in "
                "scripts/config.py."
            )
            folders = []
        if not folders:
            report.fail(f"None of the allowed folders ({', '.join(ALLOWED_FOLDERS)}) can be "
                        "exported.")
            print_summary(report)
            return 1

        folder_choice: int | None = prompt_selection([f.name for f in folders], "folder")
        if folder_choice is None:
            print("\nExiting synchronization tool. Goodbye.")
            return 0

        if folder_choice == 0:
            for folder in folders:
                print(f"\nAccessing folder '{folder.name}'...")
                for spreadsheet in list_spreadsheets(drive, folder, report):
                    sync_spreadsheet(sheets, folder, spreadsheet, report)
        else:
            folder = folders[folder_choice - 1]
            spreadsheets: list[GoogleSpreadsheet] = list_spreadsheets(drive, folder, report)
            if spreadsheets:
                choice: int | None = prompt_selection(
                    [s.name for s in spreadsheets], f"spreadsheet in '{folder.name}'"
                )
                if choice is None:
                    continue
                chosen = spreadsheets if choice == 0 else [spreadsheets[choice - 1]]
                for spreadsheet in chosen:
                    sync_spreadsheet(sheets, folder, spreadsheet, report)
        print_summary(report)


def main() -> int:
    """Conecta ao Google e roda o menu de pastas.

    Returns:
        O código de saída: 1 se a sincronização não começa ou não alcança
        nenhuma pasta; 0 nos outros casos, inclusive Ctrl-C, um jeito normal
        de encerrar
    """
    try:
        print("Connecting to Google Drive and Sheets...")
        credentials = load_credentials()
        print(
            f"Authenticated as {credentials.service_account_email}; Drive folders must be "
            "shared with this account."
        )
        return run_menu(GoogleDriveClient(credentials), GoogleSheetsClient(credentials))
    except SyncSetupError as exc:
        print(f"[ERROR] {exc}")
        return 1
    except (KeyboardInterrupt, EOFError):
        print("\n\n[INFO] Interrupted. CSVs already written stay; none is left half-written.")
        return 0


if __name__ == "__main__":
    sys.exit(main())
