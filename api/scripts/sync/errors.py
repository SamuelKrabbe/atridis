"""Falhas da API do Google: quais vale repetir e o que dizer ao usuário"""
import httplib2
from google.auth.exceptions import RefreshError, TransportError
from googleapiclient.errors import HttpError

# Limite de taxa e falhas do servidor: o mesmo pedido pode dar certo depois.
TRANSIENT_STATUSES: frozenset[int] = frozenset({408, 429, 500, 502, 503, 504})

# Queda, recusa ou timeout de conexão e falha de DNS chegam como subclasses de
# OSError ou como o ServerNotFoundError do httplib2.
NETWORK_ERRORS: tuple[type[BaseException], ...] = (
    OSError,
    TransportError,
    httplib2.ServerNotFoundError,
)


def is_transient(exc: BaseException) -> bool:
    if isinstance(exc, HttpError):
        return exc.status_code in TRANSIENT_STATUSES
    return isinstance(exc, NETWORK_ERRORS)


def short_reason(exc: BaseException) -> str:
    if isinstance(exc, HttpError):
        return f"HTTP {exc.status_code}"
    return type(exc).__name__


def _api_disabled(exc: HttpError) -> bool:
    # Também é um 403, mas compartilhar o arquivo não resolve.
    text: str = f"{exc.reason} {exc.error_details}".lower()
    return any(
        marker in text
        for marker in ("has not been used", "is disabled", "service_disabled",
                       "accessnotconfigured")
    )


def describe_error(exc: BaseException, what: str) -> str:
    """Explica uma leitura que falhou em uma ou duas frases, com a correção.

    Args:
        what: O que estava sendo lido, já como a mensagem deve nomeá-lo, por
            exemplo "spreadsheet 'Input data 2026'"
    """
    if isinstance(exc, HttpError):
        status: int = exc.status_code
        reason: str = (exc.reason or "no reason given").rstrip(".") + "."
        if status == 403 and _api_disabled(exc):
            return (
                f"Google refused to read {what}: {reason} Enable that API in the service "
                "account's Cloud project, wait a minute, and run the sync again."
            )
        if status == 403:
            return (
                f"Access to {what} was denied. Share it, or a folder above it, with the "
                "service account as Viewer."
            )
        if status == 404:
            return (
                f"Google reports {what} as not found. It may have been deleted or moved, or "
                "never shared with the service account."
            )
        if status == 429:
            return (
                f"Google's rate limit stopped the read of {what}, and retrying did not clear "
                "it. Wait a minute and run the sync again."
            )
        if status >= 500:
            return (
                f"Google failed with HTTP {status} while reading {what}, and retrying did "
                "not clear it. Try again later."
            )
        return f"Google answered HTTP {status} while reading {what}: {reason}"
    if isinstance(exc, RefreshError):
        return (
            f"The service-account key was rejected while reading {what} ({exc}). The key "
            "may have been revoked or deleted, so download a new one; a system clock that "
            "is far off causes this too."
        )
    if isinstance(exc, NETWORK_ERRORS):
        return (
            f"Could not reach Google while reading {what} ({exc}). Check the internet "
            "connection and any proxy settings."
        )
    return f"Unexpected {type(exc).__name__} while reading {what}: {exc}"
