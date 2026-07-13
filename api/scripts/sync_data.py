import csv
import re
import sys
import time
from collections.abc import Callable, Sequence
from pathlib import Path
from typing import TypeVar

from scripts.config import ALLOWED_FOLDERS, DATA_OUTPUT
from scripts.sync.drive import GoogleDriveClient
from scripts.sync.models import GoogleFolder, GoogleSpreadsheet
from scripts.sync.sheets import GoogleSheetsClient

_INVALID_CHARS = re.compile(r'[\\/:*?"<>|\x00-\x1f]')

T = TypeVar("T")


def safe_name(name: str) -> str:
    """Sanitize a name for safe use as a file/dir component."""
    cleaned = _INVALID_CHARS.sub("_", name).strip(" .")
    return cleaned or "unnamed"


def with_retry(
    func: Callable[[], T],
    *,
    retries: int = 3,
    delay: float = 2.0,
    label: str = "operation",
) -> T:
    last_exc: Exception | None = None
    for attempt in range(1, retries + 1):
        try:
            return func()
        except Exception as exc:
            last_exc = exc
            if attempt == retries:
                raise
            print(f"     [WARN] {label} failed ({exc}); retrying ({attempt}/{retries})...")
            time.sleep(delay * attempt)
    assert last_exc is not None  # unreachable, satisfies type checker
    raise last_exc


def write_csv_atomic(file_path: Path, values: list[list[str]]) -> None:
    tmp_path = file_path.with_suffix(file_path.suffix + ".tmp")
    num_cols: int = max((len(row) for row in values), default=0)

    with open(tmp_path, mode="w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        for row in values:
            writer.writerow(row + [""] * (num_cols - len(row)))

    tmp_path.replace(file_path)  # atomic on same filesystem


def sync_spreadsheet(
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
    spreadsheet: GoogleSpreadsheet,
) -> None:
    print(f"  -> Synchronizing spreadsheet: '{spreadsheet.name}'...")

    try:
        sheet_names: list[str] = with_retry(
            lambda: sheets.list_sheet_names(spreadsheet),
            label="list_sheet_names",
        )
    except Exception as exc:
        print(f"     [ERROR] Failed to list sheets for '{spreadsheet.name}': {exc}")
        return

    safe_spreadsheet_name: str = safe_name(spreadsheet.name)

    for sheet_name in sheet_names:
        try:
            values: list[list[str]] = with_retry(
                lambda: sheets.get_sheet_values(spreadsheet, sheet_name),
                label="get_sheet_values",
            )
        except Exception as exc:
            print(f"     [ERROR] Failed to read sheet '{sheet_name}': {exc}")
            continue

        if not values:
            print(f"     [WARN] Sheet '{sheet_name}' is empty; skipping.")
            continue

        safe_sheet_name: str = safe_name(sheet_name)
        target_dir: Path
        file_path: Path

        if folder.name == "raw":
            target_dir = DATA_OUTPUT / folder.name
            file_path = target_dir / f"{safe_spreadsheet_name} - {safe_sheet_name}.csv"
        else:
            target_dir = DATA_OUTPUT / folder.name / safe_spreadsheet_name
            file_path = target_dir / f"{safe_sheet_name}.csv"

        target_dir.mkdir(parents=True, exist_ok=True)

        try:
            write_csv_atomic(file_path, values)
        except OSError as exc:
            print(f"     [ERROR] Failed to write '{file_path}': {exc}")
            continue

        rel_path: Path = file_path.relative_to(DATA_OUTPUT.parent)
        print(f"     [OK] Saved: {rel_path}")


def sync_folder(
    drive: GoogleDriveClient,
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
) -> None:
    print(f"\nAccessing target folder: '{folder.name}'...")

    try:
        spreadsheets: list[GoogleSpreadsheet] = with_retry(
            lambda: drive.list_spreadsheets(folder),
            label="list_spreadsheets",
        )
    except Exception as exc:
        print(f"[ERROR] Failed to list spreadsheets in '{folder.name}': {exc}")
        return

    if not spreadsheets:
        print("[WARN] No spreadsheets found in this directory.")
        return

    for spreadsheet in spreadsheets:
        sync_spreadsheet(sheets, folder, spreadsheet)


def print_header(title: str) -> None:
    print("\n" + "=" * 60)
    print(f" {title}")
    print("=" * 60)


def prompt_selection(
    items: Sequence[str],
    entity_name: str,
    allow_all: bool = True,
) -> int | None:
    while True:
        print_header(f"SELECT {entity_name.upper()}")

        if allow_all:
            print(f" [0] Export all {entity_name}s")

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


def handle_spreadsheet_menu(
    drive: GoogleDriveClient,
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
) -> None:
    try:
        spreadsheets: list[GoogleSpreadsheet] = with_retry(
            lambda: drive.list_spreadsheets(folder),
            label="list_spreadsheets",
        )
    except Exception as exc:
        print(f"[ERROR] Failed to list spreadsheets in '{folder.name}': {exc}")
        return

    if not spreadsheets:
        print(f"\n[WARN] No spreadsheets found in folder '{folder.name}'.")
        return

    names: list[str] = [s.name for s in spreadsheets]
    choice: int | None = prompt_selection(names, f"spreadsheet in '{folder.name}'")

    if choice is None:
        return
    if choice == 0:
        for spreadsheet in spreadsheets:
            sync_spreadsheet(sheets, folder, spreadsheet)
    else:
        selected_spreadsheet: GoogleSpreadsheet = spreadsheets[choice - 1]
        sync_spreadsheet(sheets, folder, selected_spreadsheet)


def main() -> None:
    try:
        print("Initializing connection to Google Drive and Sheets APIs...")
        drive: GoogleDriveClient = GoogleDriveClient()
        sheets: GoogleSheetsClient = GoogleSheetsClient()

        while True:
            try:
                all_folders: list[GoogleFolder] = with_retry(
                    drive.list_folders, label="list_folders"
                )
            except Exception as exc:
                print(f"[ERROR] Failed to list folders: {exc}")
                break

            folders: list[GoogleFolder] = [f for f in all_folders if f.name in ALLOWED_FOLDERS]

            if not folders:
                print(f"[ERROR] No allowed folders ({ALLOWED_FOLDERS}) found in Drive.")
                break

            folder_names: list[str] = [f.name for f in folders]
            choice: int | None = prompt_selection(folder_names, "folder")

            if choice is None:
                print("\nExiting synchronization tool. Goodbye.")
                break
            if choice == 0:
                print("\nStarting full export across all allowed folders...")
                for folder in folders:
                    sync_folder(drive, sheets, folder)
                print("\n[SUCCESS] Full export completed successfully.")
                continue

            selected_folder: GoogleFolder = folders[choice - 1]
            handle_spreadsheet_menu(drive, sheets, selected_folder)

    except (KeyboardInterrupt, EOFError):
        print("\n\n[INFO] Operation interrupted by user. Exiting.")
        sys.exit(0)


if __name__ == "__main__":
    main()

