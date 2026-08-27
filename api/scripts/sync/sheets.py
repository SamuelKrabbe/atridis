"""Read-only Sheets client: worksheet names and cell values."""
from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from scripts.config import GOOGLE_CREDENTIALS
from scripts.sync.models import GoogleSpreadsheet

SCOPES = ("https://www.googleapis.com/auth/spreadsheets.readonly",)

class GoogleSheetsClient:
    """Reads worksheets out of one spreadsheet at a time.

    Authenticates with the service-account key at GOOGLE_CREDENTIALS and asks
    for spreadsheets.readonly, so the sync cannot alter anything in Drive.
    """

    def __init__(self) -> None:
        credentials = Credentials.from_service_account_file(
            GOOGLE_CREDENTIALS,
            scopes=SCOPES,
        )
        self.service = build("sheets", "v4", credentials=credentials)

    def list_sheet_names(self, spreadsheet: GoogleSpreadsheet) -> list[str]:
        result = (
            self.service.spreadsheets()
            .get(spreadsheetId=spreadsheet.id)
            .execute()
        )
        sheets = result.get("sheets", [])
        return [sheet["properties"]["title"] for sheet in sheets]

    def get_sheet_values(
        self, spreadsheet: GoogleSpreadsheet, sheet_name: str
    ) -> list[list[str]]:
        """Returns one worksheet's cells as strings, row by row.

        A row stops at its last filled cell, so the rows are not all the same
        length.
        """
        result = (
            self.service.spreadsheets()
            .values()
            .get(spreadsheetId=spreadsheet.id, range=sheet_name)
            .execute()
        )
        values = result.get("values", [])
        return [[str(cell) for cell in row] for row in values]

