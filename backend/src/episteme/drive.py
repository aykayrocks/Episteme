"""Everything Episteme knows about Google Drive.

Each person's PDFs are in their own Drive. Google shows us only the files that they picked, and the
ones that Episteme put there. See https://developers.google.com/workspace/drive/api/guides/about-sdk
"""

import json
from dataclasses import dataclass
from typing import Any
from urllib.parse import quote

import httpx2
from sqlalchemy import Engine, select, update

from episteme.errors import DriveFull, FileGone, NoDrive, SourceError
from episteme.google import Google
from episteme.lock import Lock
from episteme.models import User

FILES = "https://www.googleapis.com/drive/v3/files"
NEW_FILES = "https://www.googleapis.com/upload/drive/v3/files"
FOLDER = "application/vnd.google-apps.folder"
FOLDER_NAME = "Episteme"
# Our own marks on what we make. Only Episteme sees them, and they stay when someone renames a file.
FOLDER_MARK = ("episteme", "folder")
HASH_MARK = "sha256"

LARGEST_PDF = 50 * 1024 * 1024
BUSY = {"rateLimitExceeded", "userRateLimitExceeded", "dailyLimitExceeded"}


class TooLarge(SourceError):
    """The file is larger than we accept."""


@dataclass(frozen=True)
class DriveFileInfo:
    name: str
    # The fingerprint, if Episteme put the file there. None for a file that the person picked.
    file_hash: str | None


class Drive:
    """Opens the Drive of one person after another."""

    def __init__(
        self, google: Google, lock: Lock, transport: httpx2.BaseTransport | None = None
    ) -> None:
        self._google = google
        self._lock = lock
        self._client = httpx2.Client(
            timeout=30, headers={"User-Agent": "Episteme"}, transport=transport
        )

    def open(self, engine: Engine, user_id: int) -> "OpenDrive":
        """Ask Google for a pass, which works for an hour. Raises NoDrive if there is none."""
        with engine.connect() as connection:
            found = select(User.drive_permission).where(User.id == user_id)
            locked = connection.execute(found).scalar_one_or_none()
        permission = self._lock.open("drive", locked)
        if not permission:
            raise NoDrive
        try:
            return OpenDrive(self._client, self._google.renew(permission))
        except NoDrive:
            # The person took the permission back at Google, or it ran out. Unless a new one came
            # in the meantime, Settings now offers to connect Drive again.
            with engine.begin() as connection:
                forget = update(User).where(User.id == user_id, User.drive_permission == locked)
                connection.execute(forget.values(drive_permission=None))
            raise


class OpenDrive:
    def __init__(self, client: httpx2.Client, token: str) -> None:
        self._client = client
        # It opens this person's files, so it never goes into a log.
        self.token = token

    def look_at(self, drive_id: str) -> DriveFileInfo:
        about = self._ask("GET", _address(drive_id), params={"fields": "name,appProperties"})
        marks = about.get("appProperties") or {}
        return DriveFileInfo(about.get("name") or "paper.pdf", marks.get(HASH_MARK))

    def read(self, drive_id: str) -> bytes:
        content = bytearray()
        try:
            with self._client.stream(
                "GET",
                _address(drive_id),
                params={"alt": "media", "supportsAllDrives": "true"},
                headers=self._headers(),
            ) as reply:
                if not reply.is_success:
                    reply.read()
                    raise _explain(reply)
                for piece in reply.iter_bytes():
                    content += piece
                    if len(content) > LARGEST_PDF:
                        raise TooLarge("This PDF is larger than 50 MB, which is the limit.")
        except httpx2.HTTPError as error:
            raise _no_answer(error) from None
        return bytes(content)

    def find(self, file_hash: str) -> str | None:
        """Find a file that Episteme put here before, so that it is not here twice."""
        return self._find_marked(HASH_MARK, file_hash)

    def get_folder(self) -> str:
        """Find the folder for Episteme's files, or make it."""
        if found := self._find_marked(*FOLDER_MARK):
            return found
        key, value = FOLDER_MARK
        about = {"name": FOLDER_NAME, "mimeType": FOLDER, "appProperties": {key: value}}
        made = self._ask("POST", FILES, params={"fields": "id"}, json=about)
        return str(made["id"])

    def add(self, content: bytes, name: str, kind: str, file_hash: str) -> str:
        """Put a file into the folder, unless it is there already."""
        if found := self.find(file_hash):
            return found
        about = {
            "name": name,
            "parents": [self.get_folder()],
            "appProperties": {HASH_MARK: file_hash},
        }
        # Google first wants to know about the file. It then says where to send it.
        try:
            start = self._client.post(
                NEW_FILES,
                params={"uploadType": "resumable"},
                json=about,
                headers=self._headers()
                | {"X-Upload-Content-Type": kind, "X-Upload-Content-Length": str(len(content))},
            )
            if not start.is_success:
                raise _explain(start)
            end = self._client.put(
                start.headers["Location"], content=content, headers={"Content-Type": kind}
            )
            if not end.is_success:
                raise _explain(end)
            return str(end.json()["id"])
        except (httpx2.HTTPError, ValueError, KeyError) as error:
            raise _no_answer(error) from None

    def bin(self, drive_id: str) -> None:
        """Put a file into the bin of Drive. The person can get it back for 30 days."""
        self._ask("PATCH", _address(drive_id), json={"trashed": True})

    def _find_marked(self, key: str, value: str) -> str | None:
        mark = f"appProperties has {{ key='{key}' and value='{value}' }}"
        params = {"q": f"{mark} and trashed = false", "fields": "files(id)", "pageSize": "1"}
        files = self._ask("GET", FILES, params=params).get("files") or []
        return str(files[0]["id"]) if files else None

    def _ask(self, method: str, address: str, **options: Any) -> dict[str, Any]:
        try:
            reply = self._client.request(method, address, headers=self._headers(), **options)
            if not reply.is_success:
                raise _explain(reply)
            found: dict[str, Any] = reply.json()
            return found
        except (httpx2.HTTPError, ValueError) as error:
            raise _no_answer(error) from None

    def _headers(self) -> dict[str, str]:
        return {"Authorization": f"Bearer {self.token}"}


def _address(drive_id: str) -> str:
    return f"{FILES}/{quote(drive_id, safe='')}"


def _no_answer(error: Exception) -> SourceError:
    # Only the kind of error. Its text can hold an address that lets anyone send a file.
    return SourceError(f"Google Drive gave no usable answer ({type(error).__name__}). Try again.")


def _explain(reply: httpx2.Response) -> SourceError:
    if reply.status_code == 404:
        return FileGone()
    if reply.status_code == 403:
        reason = _read_reason(reply)
        if reason == "storageQuotaExceeded":
            return DriveFull()
        if reason == "appNotAuthorizedToFile":
            return FileGone()
        if reason not in BUSY:
            return SourceError(
                "Google Drive does not let Episteme use this file. Its owner may not allow copies."
            )
    return SourceError("Google Drive is busy or does not work right now. Try again in a minute.")


def _read_reason(reply: httpx2.Response) -> str:
    try:
        return str(json.loads(reply.content)["error"]["errors"][0]["reason"])
    except (ValueError, KeyError, IndexError, TypeError):
        return ""
