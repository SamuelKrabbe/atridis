"""Read-only Drive client: the folders and spreadsheets under one root."""
from typing import Any

from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from scripts.config import GOOGLE_CREDENTIALS, GOOGLE_DRIVE_ROOT_FOLDER_ID
from scripts.sync.models import GoogleFolder, GoogleSpreadsheet

SCOPES = ("https://www.googleapis.com/auth/drive.readonly",)

class GoogleDriveClient:
    """Lists what sits under GOOGLE_DRIVE_ROOT_FOLDER_ID.

    Authenticates with the service-account key at GOOGLE_CREDENTIALS and asks
    for drive.readonly, so the sync cannot alter anything in Drive.
    """

    def __init__(self) -> None:
        credentials = Credentials.from_service_account_file(
            str(GOOGLE_CREDENTIALS),
            scopes=SCOPES,
        )
        self.service = build("drive", "v3", credentials=credentials)

    def _list_files(
        self,
        *,
        parent_id: str,
        mime_type: str,
    ) -> list[dict[str, Any]]:
        """Returns every untrashed child of one folder, of one MIME type.

        Drive answers one page at a time, so the pages are walked to the end
        before returning.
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

        return [
            GoogleFolder(
                id=file["id"],
                name=file["name"],
            )
            for file in files
        ]

    def get_folder(self, name: str) -> GoogleFolder:
        """Returns the root's subfolder with this name.

        Raises:
            ValueError: No folder under the root carries that name.
        """
        folders = self.list_folders()

        folder = next((f for f in folders if f.name == name), None)
        if not folder:
            raise ValueError(f'Folder "{name}" not found.')

        return folder

    def list_spreadsheets(
        self,
        folder: GoogleFolder,
    ) -> list[GoogleSpreadsheet]:
        files = self._list_files(
            parent_id=folder.id,
            mime_type="application/vnd.google-apps.spreadsheet",
        )

        return [
            GoogleSpreadsheet(
                id=file["id"],
                name=file["name"],
            )
            for file in files
        ]

    def get_spreadsheet(
        self,
        folder: GoogleFolder,
        name: str,
    ) -> GoogleSpreadsheet:
        """Returns the spreadsheet with this name inside a folder.

        Raises:
            ValueError: That folder holds no spreadsheet with that name.
        """
        spreadsheets = self.list_spreadsheets(folder)

        spreadsheet = next((s for s in spreadsheets if s.name == name), None)
        if not spreadsheet:
            raise ValueError(f'Spreadsheet "{name}" not found.')

        return spreadsheet

