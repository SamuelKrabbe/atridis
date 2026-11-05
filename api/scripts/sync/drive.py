"""Cliente Drive somente leitura: as pastas e planilhas sob uma raiz"""
from typing import Any

from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from scripts.config import GOOGLE_DRIVE_ROOT_FOLDER_ID
from scripts.sync.models import GoogleFolder, GoogleSpreadsheet


class GoogleDriveClient:
    """Lista o que há sob GOOGLE_DRIVE_ROOT_FOLDER_ID."""

    def __init__(self, credentials: Credentials) -> None:
        self.service = build("drive", "v3", credentials=credentials)

    def _list_files(
        self,
        *,
        parent_id: str,
        mime_type: str,
    ) -> list[dict[str, Any]]:
        """Devolve os filhos de uma pasta com o tipo MIME dado, fora da lixeira.

        Percorre todas as páginas da resposta. Sem as flags de all-drives, uma
        pasta de drive compartilhado volta vazia.
        """
        query = (
            f"'{parent_id}' in parents "
            f"and mimeType='{mime_type}' "
            f"and trashed=false"
        )
        files: list[dict[str, Any]] = []
        page_token: str | None = None

        while True:
            response = (
                self.service.files()
                .list(
                    q=query,
                    fields="nextPageToken, files(id, name)",
                    orderBy="name",
                    pageToken=page_token,
                    supportsAllDrives=True,
                    includeItemsFromAllDrives=True,
                )
                .execute()
            )

            files.extend(response.get("files", []))
            page_token = response.get("nextPageToken")

            if not page_token:
                break

        return files

    def list_folders(self) -> list[GoogleFolder]:
        files = self._list_files(
            parent_id=GOOGLE_DRIVE_ROOT_FOLDER_ID,
            mime_type="application/vnd.google-apps.folder",
        )
        return [GoogleFolder(id=file["id"], name=file["name"]) for file in files]

    def list_spreadsheets(self, folder: GoogleFolder) -> list[GoogleSpreadsheet]:
        files = self._list_files(
            parent_id=folder.id,
            mime_type="application/vnd.google-apps.spreadsheet",
        )
        return [GoogleSpreadsheet(id=file["id"], name=file["name"]) for file in files]
