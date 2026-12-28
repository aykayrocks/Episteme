"""A stand-in for everybody's Google Drive. It shows Episteme only what the real one would."""

import re
from dataclasses import dataclass, field
from typing import Any
from urllib.parse import unquote

import httpx2

FOLDER = "application/vnd.google-apps.folder"
SEND_HERE = "https://www.googleapis.com/upload/drive/v3/files?upload_id="


@dataclass
class File:
    owner: str
    name: str
    content: bytes = b""
    kind: str = "application/pdf"
    marks: dict[str, str] = field(default_factory=dict)
    parents: list[str] = field(default_factory=list)
    is_binned: bool = False


class FakeDrive:
    def __init__(self) -> None:
        self.files: dict[str, File] = {}
        self.is_full = False
        self.is_down = False
        self.refusal = ""  # A reason to refuse every download.
        self.asked: list[str] = []
        self._started: dict[str, File] = {}

    def add(self, owner: str, content: bytes, name: str = "paper.pdf", **marks: str) -> str:
        """Someone puts a file there and lets Episteme use it."""
        id_ = f"file-{len(self.files) + 1}"
        self.files[id_] = File(owner, name, content, marks=marks)
        return id_

    def pdfs(self, owner: str) -> list[File]:
        return [
            one
            for one in self.files.values()
            if one.owner == owner and one.kind != FOLDER and not one.is_binned
        ]

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        self.asked.append(f"{request.method} {request.url.path}")
        if self.is_down:
            return httpx2.Response(503)
        if "upload_id" in request.url.params:
            return self._receive(request)
        owner = request.headers.get("authorization", "").removeprefix("Bearer pass-of-")
        if not owner:
            return httpx2.Response(401)
        if request.url.path.startswith("/upload/"):
            return self._start(request, owner)
        id_ = unquote(request.url.path).removeprefix("/drive/v3/files").strip("/")
        if id_:
            return self._use(request, owner, id_)
        if request.method == "POST":
            about = _read(request)
            made = File(owner, about["name"], kind=about["mimeType"], marks=about["appProperties"])
            return self._keep(made)
        mark = re.fullmatch(
            r"appProperties has \{ key='(\w+)' and value='(\w+)' \} and trashed = false",
            request.url.params["q"],
        )
        assert mark, "Google would not understand this question."
        found = [
            {"id": number}
            for number, one in self.files.items()
            if one.owner == owner and one.marks.get(mark[1]) == mark[2] and not one.is_binned
        ]
        return httpx2.Response(200, json={"files": found})

    def _use(self, request: httpx2.Request, owner: str, id_: str) -> httpx2.Response:
        file = self.files.get(id_)
        if file is None or file.owner != owner:
            return _refuse(404, "notFound")
        if request.method == "PATCH":
            file.is_binned = _read(request)["trashed"]
        elif request.url.params.get("alt") == "media":
            if self.refusal:
                return _refuse(403, self.refusal)
            return httpx2.Response(200, content=file.content)
        return httpx2.Response(200, json={"name": file.name, "appProperties": file.marks})

    def _start(self, request: httpx2.Request, owner: str) -> httpx2.Response:
        if self.is_full:
            return _refuse(403, "storageQuotaExceeded")
        about = _read(request)
        number = str(len(self._started))
        kind = request.headers["x-upload-content-type"]
        self._started[number] = File(
            owner, about["name"], b"", kind, about["appProperties"], about["parents"]
        )
        return httpx2.Response(200, headers={"Location": f"{SEND_HERE}{number}"})

    def _receive(self, request: httpx2.Request) -> httpx2.Response:
        file = self._started.pop(request.url.params["upload_id"])
        file.content = request.content
        return self._keep(file)

    def _keep(self, file: File) -> httpx2.Response:
        id_ = f"file-{len(self.files) + 1}"
        self.files[id_] = file
        return httpx2.Response(200, json={"id": id_})


def _read(request: httpx2.Request) -> Any:
    return httpx2.Response(200, content=request.content).json()


def _refuse(status: int, reason: str) -> httpx2.Response:
    error = {"code": status, "message": "No.", "errors": [{"reason": reason}]}
    return httpx2.Response(status, json={"error": error})
