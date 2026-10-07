"""Paths, Drive ids and folder names the sync tooling runs on"""
from pathlib import Path

# api/, since this file sits in api/scripts/
PROJECT_ROOT = Path(__file__).resolve().parents[1]

GOOGLE_DRIVE_ROOT_FOLDER_ID = "1HxiYILFm0lO_kv2UkxVuadOVIAmcQ8oM"

# Service-account private key both API clients authenticate with. Gitignored,
# so a fresh checkout has to be given one before the sync can run.
GOOGLE_CREDENTIALS = PROJECT_ROOT / "scripts" / "sync" / "credentials.json"

DATA_OUTPUT = PROJECT_ROOT / "data"

# Its worksheets land flat in data/<name>, the one layout DataLoader.from_csvs
# reads; every other folder gets a directory per spreadsheet.
INSTANCE_FOLDER = "default"

# Subfolders of the Drive root the sync will read, and the data/ directories
# they are written to. data/tests is not one: its fixtures are built in the
# repo, by scripts/build_test_datasets.py or by hand, and a sync would
# overwrite them.
ALLOWED_FOLDERS = (
    INSTANCE_FOLDER,
)
