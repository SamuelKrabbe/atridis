"""Service-account credentials the Drive and Sheets clients share"""
from pathlib import Path

from google.auth.exceptions import GoogleAuthError
from google.oauth2.service_account import Credentials

from scripts.config import GOOGLE_CREDENTIALS

# Read-only on both APIs, so the sync cannot alter anything in Drive.
SCOPES: tuple[str, ...] = (
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/spreadsheets.readonly",
)


class SyncSetupError(Exception):
    """A sync that cannot start, with a message saying what to set up"""


def load_credentials(path: Path = GOOGLE_CREDENTIALS) -> Credentials:
    """Loads the service-account key both clients authenticate with.

    Args:
        path: The JSON key file

    Returns:
        Credentials scoped to read Drive and Sheets

    Raises:
        SyncSetupError: A missing file, or one holding no service-account key
    """
    if not path.is_file():
        raise SyncSetupError(
            f"No service-account key at {path}. In Google Cloud Console, open IAM & Admin "
            "> Service Accounts, pick the sync's account, add a JSON key under Keys and "
            "save it to that path. The Drive root folder must also be shared with the "
            "account's email."
        )
    try:
        return Credentials.from_service_account_file(str(path), scopes=SCOPES)
    except (ValueError, GoogleAuthError) as exc:
        raise SyncSetupError(
            f"{path} is not a valid service-account key ({exc}). Download a new JSON key "
            "for the service account and replace the file."
        ) from exc
