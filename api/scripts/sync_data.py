import csv
import sys
from collections.abc import Sequence

from scripts.config import ALLOWED_FOLDERS, DATA_OUTPUT
from scripts.sync.drive import GoogleDriveClient
from scripts.sync.models import GoogleFolder, GoogleSpreadsheet
from scripts.sync.sheets import GoogleSheetsClient

def sync_spreadsheet(
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
    spreadsheet: GoogleSpreadsheet,
) -> None:
    print(f"  -> Synchronizing spreadsheet: '{spreadsheet.name}'...")
    sheet_names = sheets.list_sheet_names(spreadsheet)

    for sheet_name in sheet_names:
        values = sheets.get_sheet_values(spreadsheet, sheet_name)

        if folder.name == "raw":
            target_dir = DATA_OUTPUT / folder.name
            target_dir.mkdir(parents=True, exist_ok=True)
            file_path = target_dir / f"{spreadsheet.name} - {sheet_name}.csv"
        else:
            target_dir = DATA_OUTPUT / folder.name / spreadsheet.name
            target_dir.mkdir(parents=True, exist_ok=True)
            file_path = target_dir / f"{sheet_name}.csv"

        with open(file_path, mode="w", newline="", encoding="utf-8") as f:
            writer = csv.writer(f)
            writer.writerows(values)

        rel_path = file_path.relative_to(DATA_OUTPUT.parent)
        print(f"     [OK] Saved: {rel_path}")

def sync_folder(
    drive: GoogleDriveClient,
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
) -> None:
    print(f"\nAccessing target folder: '{folder.name}'...")
    spreadsheets = drive.list_spreadsheets(folder)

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

        choice = input(f"Select an option (0-{len(items)} or 'q'): ").strip().lower()

        if choice == "q":
            return None
        if choice == "0" and allow_all:
            return 0
        if choice.isdigit():
            val = int(choice)
            if 1 <= val <= len(items):
                return val

        print("\n[ERROR] Invalid selection. Please choose a valid option.")

def handle_spreadsheet_menu(
    drive: GoogleDriveClient,
    sheets: GoogleSheetsClient,
    folder: GoogleFolder,
) -> None:
    spreadsheets = drive.list_spreadsheets(folder)
    if not spreadsheets:
        print(f"\n[WARN] No spreadsheets found in folder '{folder.name}'.")
        return

    names = [s.name for s in spreadsheets]
    choice = prompt_selection(names, f"spreadsheet in '{folder.name}'")

    if choice is None:
        return
    if choice == 0:
        for spreadsheet in spreadsheets:
            sync_spreadsheet(sheets, folder, spreadsheet)
    else:
        selected_spreadsheet = spreadsheets[choice - 1]
        sync_spreadsheet(sheets, folder, selected_spreadsheet)

def main() -> None:
    try:
        print("Initializing connection to Google Drive and Sheets APIs...")
        drive = GoogleDriveClient()
        sheets = GoogleSheetsClient()

        while True:
            all_folders = drive.list_folders()
            folders = [f for f in all_folders if f.name in ALLOWED_FOLDERS]

            if not folders:
                print(f"[ERROR] No allowed folders ({ALLOWED_FOLDERS}) found in Drive.")
                break

            folder_names = [f.name for f in folders]
            choice = prompt_selection(folder_names, "folder")

            if choice is None:
                print("\nExiting synchronization tool. Goodbye.")
                break
            if choice == 0:
                print("\nStarting full export across all allowed folders...")
                for folder in folders:
                    sync_folder(drive, sheets, folder)
                print("\n[SUCCESS] Full export completed successfully.")
                break

            selected_folder = folders[choice - 1]
            handle_spreadsheet_menu(drive, sheets, selected_folder)

    except (KeyboardInterrupt, EOFError):
        print("\n\n[INFO] Operation interrupted by user. Exiting.")
        sys.exit(0)

if __name__ == "__main__":
    main()
