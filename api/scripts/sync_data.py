"""Interactive export of the Drive spreadsheets into api/data.

Run as `python -m scripts.sync_data` from api/. It lists the allowed Drive
folders, takes a folder or a single spreadsheet, and writes every worksheet in
it as a CSV. Drive is only ever read; nothing is written back.
"""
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
    """Sanitizes a name for use as a file or directory component."""
    cleaned = _INVALID_CHARS.sub("_", name).strip(" .")
    return cleaned or "unnamed"


def with_retry(
    func: Callable[[], T],
    *,
    retries: int = 3,
    delay: float = 2.0,
    label: str = "operation",
) -> T:
    """Calls func, retrying on any exception.

    Everything it wraps is a Google API request, which can fail transiently;
    the wait grows with each attempt.

    Args:
        func: The call to make, already bound to its arguments.
        retries: Attempts in total, not extra attempts after the first.
        delay: Seconds to wait after the first failure, multiplied by the
            attempt number for the later ones.
        label: Name of the operation, shown in the retry warning.

    Returns:
        Whatever func returned.

    Raises:
        Exception: Whatever func raised on the last attempt.
    """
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
    """Writes a rectangular CSV, replacing the target in a single step.

    The rows are built beside the target and renamed over it, so an interrupted
    run leaves either the old file or the new one, never half a sheet for the
    loader to read. Short rows are padded to the widest one, since a worksheet
    row stops at its last filled cell.
    """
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
    """Writes every worksheet of one spreadsheet as a CSV under data/.

    A worksheet of the "raw" folder lands flat in data/raw as
    "<spreadsheet> - <sheet>.csv", which is the shape DataLoader.from_csvs
    globs and matches by keyword. Any other folder gets one directory per
    spreadsheet, the layout the fixtures in data/tests use.

    Failures are printed and skipped rather than raised: one unreadable sheet
    must not abandon the rest of the export.
    """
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
    """Writes every spreadsheet of one Drive folder, skipping what fails."""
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
    """Asks for one of the items, repeating until the answer is valid.

    Args:
        items: Labels to list, numbered from 1.
        entity_name: What is being chosen, shown in the header and the prompt.
        allow_all: Offers option 0, standing for every item.

    Returns:
        The 1-based index chosen, 0 for "all", or None if the user quit.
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


def handle_spreadsheet_menu(
    drive: GoogleDriveClient,
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
) -> None:
    """Asks which spreadsheet of a folder to sync, then syncs it."""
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
    """Runs the folder menu until the user leaves it.

    Ctrl-C and end of input exit with status 0: interrupting an export is a
    normal way to end the session, not a failure.
    """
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

