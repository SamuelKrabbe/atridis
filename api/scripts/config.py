from pathlib import Path

PROJECT_ROOT = Path(__file__).resolve().parents[1]

GOOGLE_DRIVE_ROOT_FOLDER_ID = "1HxiYILFm0lO_kv2UkxVuadOVIAmcQ8oM"

GOOGLE_CREDENTIALS = PROJECT_ROOT / "scripts" / "sync" / "credentials.json"

DATA_OUTPUT = PROJECT_ROOT / "data"

EXPECTED_WORKSHEETS = (
    "disciplines",
    "professors",
    "classes",
    "preferences",
    "eligibility",
)

ALLOWED_FOLDERS = (
    "raw",
    "tests",
)
