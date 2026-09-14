"""Google API failures: which a retry can clear, and what to tell the user"""
import httplib2
from google.auth.exceptions import RefreshError, TransportError
from googleapiclient.errors import HttpError

# Throttling and server-side failures: the same request can succeed later.
TRANSIENT_STATUSES: frozenset[int] = frozenset({408, 429, 500, 502, 503, 504})

# A dropped, refused or timed-out connection and a failed DNS lookup surface as
# OSError subclasses, or as httplib2's own ServerNotFoundError.
NETWORK_ERRORS: tuple[type[BaseException], ...] = (
    OSError,
    TransportError,
    httplib2.ServerNotFoundError,
)


def is_transient(exc: BaseException) -> bool:
    """Returns whether sending the same request again could succeed."""
    if isinstance(exc, HttpError):
        return exc.status_code in TRANSIENT_STATUSES
    return isinstance(exc, NETWORK_ERRORS)


def short_reason(exc: BaseException) -> str:
    """Names a failure in a few words, for a retry notice."""
    if isinstance(exc, HttpError):
        return f"HTTP {exc.status_code}"
    return type(exc).__name__


def _api_disabled(exc: HttpError) -> bool:
    # Google words this as a 403 too, but sharing the file would not help.
    text: str = f"{exc.reason} {exc.error_details}".lower()
    return any(
        marker in text
        for marker in ("has not been used", "is disabled", "service_disabled",
                       "accessnotconfigured")
    )


def describe_error(exc: BaseException, what: str) -> str:
    """Explains a failed read to the user, with the fix when there is one.

    Args:
        exc: What the request raised
        what: The thing being read, as the message should name it, e.g.
            "spreadsheet 'Input data 2026'"

    Returns:
        A sentence or two, never the exception's repr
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
