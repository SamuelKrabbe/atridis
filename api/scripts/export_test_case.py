from pathlib import Path
import argparse
import csv
import sys

import gspread

OUTPUT_ROOT = Path(__file__).resolve().parents[1] / "api" / "data" / "tests"

# Google credentials
CREDENTIALS = Path(__file__).with_name("credentials.json")

EXPECTED_SHEETS = {
    "disciplines",
    "professors",
    "classes",
    "preferences",
    "eligibility",
}

def export_sheet(sheet_name: str) -> None:
    if not CREDENTIALS.exists():
        print(f"Credentials file not found: {CREDENTIALS}")
        sys.exit(1)

    gc = gspread.service_account(filename=CREDENTIALS)

    spreadsheet = gc.open(sheet_name)

    output_dir = OUTPUT_ROOT / sheet_name
    output_dir.mkdir(parents=True, exist_ok=True)

    exported = set()

    for worksheet in spreadsheet.worksheets():
        worksheet_name = worksheet.title.strip().lower()

        exported.add(worksheet_name)

        rows = worksheet.get_all_values()

        output_file = output_dir / f"{sheet_name} - {worksheet_name}.csv"

        with output_file.open(
            "w",
            newline="",
            encoding="utf-8",
        ) as f:
            writer = csv.writer(f)
            writer.writerows(rows)

        print(f"✓ {output_file.relative_to(OUTPUT_ROOT.parent)}")

    missing = EXPECTED_SHEETS - exported

    if missing:
        print()
        print("WARNING")
        print("Missing worksheets:")
        for name in sorted(missing):
            print(f"  - {name}")


def main():
    parser = argparse.ArgumentParser()

    parser.add_argument(
        "spreadsheet",
        help="Google Sheets document name",
    )

    args = parser.parse_args()

    try:
        export_sheet(args.spreadsheet)
    except gspread.SpreadsheetNotFound:
        print(f'Spreadsheet "{args.spreadsheet}" not found.')
        sys.exit(1)
    except gspread.exceptions.APIError as e:
        print(e)
    except PermissionError as e:
        print(e)


if __name__ == "__main__":
    main()
