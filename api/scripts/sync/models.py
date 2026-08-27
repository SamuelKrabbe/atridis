"""The two Drive objects the sync addresses."""
from dataclasses import dataclass


@dataclass(slots=True, frozen=True)
class GoogleFolder:
    """A Drive folder.

    Attributes:
        id: Drive file id, which is what the API queries take.
        name: Display name, which is what the menus show.
    """
    id: str
    name: str

@dataclass(slots=True, frozen=True)
class GoogleSpreadsheet:
    """A Drive spreadsheet, identified the same way as a folder."""
    id: str
    name: str
