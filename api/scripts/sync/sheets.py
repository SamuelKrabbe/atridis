"""Cliente Sheets somente leitura: nomes das abas e valores das células"""
from google.oauth2.service_account import Credentials
from googleapiclient.discovery import build

from scripts.sync.models import GoogleSpreadsheet


def sheet_range(sheet_name: str) -> str:
    """Devolve o intervalo A1 de uma aba inteira.

    As aspas são obrigatórias: sem elas, um nome como "A1", ou com "!" ou
    apóstrofo, vira um intervalo em vez da aba.
    """
    return "'" + sheet_name.replace("'", "''") + "'"


class GoogleSheetsClient:
    """Lê as abas de uma planilha."""

    def __init__(self, credentials: Credentials) -> None:
        self.service = build("sheets", "v4", credentials=credentials)

    def list_sheet_names(self, spreadsheet: GoogleSpreadsheet) -> list[str]:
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
        """Devolve as células de uma aba como strings, linha a linha.

        Cada linha termina na última célula preenchida, então as linhas podem
        ter tamanhos diferentes.
        """
        result = (
            self.service.spreadsheets()
            .values()
            .get(spreadsheetId=spreadsheet.id, range=sheet_range(sheet_name))
            .execute()
        )
        values = result.get("values", [])
        return [[str(cell) for cell in row] for row in values]
