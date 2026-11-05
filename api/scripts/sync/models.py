"""Pastas e planilhas do Drive que a sincronização lê"""
from dataclasses import dataclass


@dataclass(slots=True, frozen=True)
class GoogleFolder:
    """Uma pasta do Drive"""
    id: str
    name: str

@dataclass(slots=True, frozen=True)
class GoogleSpreadsheet:
    """Uma planilha do Drive"""
    id: str
    name: str
