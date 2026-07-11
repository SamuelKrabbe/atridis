from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from scripts.config import GOOGLE_CREDENTIALS, GOOGLE_DRIVE_ROOT_FOLDER_ID
from scripts.sync.models import GoogleFolder, GoogleSpreadsheet

SCOPES = ("https://www.googleapis.com/auth/drive.readonly",)


class GoogleDriveClient:
    def __init__(self) -> None:
        credentials = Credentials.from_service_account_file(
            GOOGLE_CREDENTIALS,
            scopes=SCOPES,
        )

        self.service = build(
            "drive",
            "v3",
            credentials=credentials,
        )

    def _list_files(
        self,
        *,
        parent_id: str,
        mime_type: str,
    ) -> list[dict]:
        query = (
            f"'{parent_id}' in parents "
            f"and mimeType='{mime_type}'"
        )

        response = self.service.files().list(
            q=query,
            fields="files(id,name)",
            orderBy="name",
        ).execute()

        return response.get("files", [])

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
        folders = self.list_folders()

        for folder in folders:
            if folder.name == name:
                return folder

        raise ValueError(f'Folder "{name}" not found.')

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
        spreadsheets = self.list_spreadsheets(folder)

        for spreadsheet in spreadsheets:
            if spreadsheet.name == name:
                return spreadsheet

        raise ValueError(f'Spreadsheet "{name}" not found.')
