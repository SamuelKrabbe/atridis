"""Credenciais da conta de serviço compartilhadas pelos clientes Drive/Sheets"""
from pathlib import Path

from google.auth.exceptions import GoogleAuthError
from google.oauth2.service_account import Credentials

from scripts.config import GOOGLE_CREDENTIALS

# Somente leitura nas duas APIs: a sincronização não altera nada no Drive.
SCOPES: tuple[str, ...] = (
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/spreadsheets.readonly",
)


class SyncSetupError(Exception):
    """A sincronização não pode começar; a mensagem diz o que configurar."""


def load_credentials(path: Path = GOOGLE_CREDENTIALS) -> Credentials:
    """Carrega a chave da conta de serviço usada pelos dois clientes.

    Raises:
        SyncSetupError: O arquivo não existe ou não é uma chave de conta de
            serviço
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
