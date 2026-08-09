from dataclasses import dataclass


@dataclass(slots=True, frozen=True)
class GoogleFolder:
    id: str
    name: str

@dataclass(slots=True, frozen=True)
class GoogleSpreadsheet:
    id: str
    name: str
