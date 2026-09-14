"""Read-only Sheets client: worksheet names and cell values"""
from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from scripts.sync.models import GoogleSpreadsheet


def sheet_range(sheet_name: str) -> str:
    """Returns the A1 range covering a whole worksheet.

    Unquoted, a name that reads as a cell such as "A1", or one holding "!" or an
    apostrophe, would be parsed as a range rather than as the worksheet.
    """
    return "'" + sheet_name.replace("'", "''") + "'"


class GoogleSheetsClient:
    """Reads worksheets out of one spreadsheet at a time."""

    def __init__(self, credentials: Credentials) -> None:
        self.service = build("sheets", "v4", credentials=credentials)

    def list_sheet_names(self, spreadsheet: GoogleSpreadsheet) -> list[str]:
        """Returns the worksheet titles, in tab order."""
        result = (
            self.service.spreadsheets()
            .get(spreadsheetId=spreadsheet.id, fields="sheets.properties.title")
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
            .get(spreadsheetId=spreadsheet.id, range=sheet_range(sheet_name))
            .execute()
        )
        values = result.get("values", [])
        return [[str(cell) for cell in row] for row in values]
