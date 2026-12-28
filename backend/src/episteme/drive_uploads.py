"""Adding PDFs on the website. They go from the browser to Google Drive, and never through us.

A website like ours may not receive files of 50 MB. So the browser gets a pass from us that opens
this person's files for an hour. It uses that to show Google's own window for picking a file, to
send a PDF from the computer, and to open one. Then it tells us which file it is about.
"""

from typing import Annotated, Any

from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, StringConstraints

from episteme.drive import OpenDrive, TooLarge
from episteme.errors import FileGone, SourceError, explain, refuse
from episteme.files import DriveShelf, is_pdf
from episteme.models import Paper
from episteme.people import person_of
from episteme.search import PaperReply
from episteme.uploads import Place, UploadReply, attach, keep_pdf
from episteme.visits import Website

router = APIRouter(prefix="/api/drive")


class Pass(BaseModel):
    token: str
    # What Google's window for picking a file asks for. Neither is a secret.
    picker_key: str
    project: str


class NewFile(BaseModel):
    file_hash: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]


class Room(BaseModel):
    """Where the browser can put a PDF."""

    token: str
    folder_id: str
    # Set if this very file is there already.
    drive_id: str | None


class FileInDrive(BaseModel):
    drive_id: Annotated[str, StringConstraints(pattern=r"^[\w-]{5,200}$")]
    # True if the browser has just put it there, and False if it was there before.
    is_new: bool = False


class Upload(FileInDrive):
    to: Place = "my_papers"


class Attachment(FileInDrive):
    is_sure: bool = False


class Found(BaseModel):
    title: str
    drive_id: str


@router.post("/pass")
def give_pass(request: Request) -> Pass:
    website: Website = request.app.state.website
    drive = _open(request)
    return Pass(token=drive.token, picker_key=website.picker_key, project=website.google.project)


@router.post("/room")
def make_room(new: NewFile, request: Request) -> Room:
    drive = _open(request)
    try:
        found = drive.find(new.file_hash)
        return Room(token=drive.token, folder_id=drive.get_folder(), drive_id=found)
    except SourceError as error:
        raise explain(error) from error


@router.post("/uploads")
def upload(new: Upload, request: Request) -> UploadReply:
    drive = _open(request)
    content, name = _fetch(drive, new)
    openalex: Any = request.app.state.openalex
    try:
        return keep_pdf(person_of(request), openalex, content, name, new.to, new.drive_id)
    except HTTPException:
        _undo(drive, new)
        raise


@router.put("/papers/{paper_id}/pdf")
def add_to_paper(paper_id: int, new: Attachment, request: Request) -> PaperReply:
    drive = _open(request)
    content, name = _fetch(drive, new)
    try:
        return attach(person_of(request), paper_id, content, name, new.is_sure, new.drive_id)
    except HTTPException:
        _undo(drive, new)
        raise


@router.get("/papers/{paper_id}/pdf")
def find_pdf(paper_id: int, request: Request) -> Found:
    person = person_of(request)
    with person.session() as session:
        paper = session.get(Paper, paper_id)
        title, file_hash = (paper.title, paper.file_hash) if paper else ("", None)
    drive_id = DriveShelf(person).find(file_hash)
    if drive_id is None:
        raise refuse(404, "not_found", "Episteme does not have this PDF.")
    return Found(title=title, drive_id=drive_id)


def _open(request: Request) -> OpenDrive:
    try:
        return person_of(request).open_drive()
    except SourceError as error:
        raise explain(error) from error


def _fetch(drive: OpenDrive, new: FileInDrive) -> tuple[bytes, str]:
    """Read the file from Drive, and refuse anything but a PDF."""
    try:
        name = drive.look_at(new.drive_id).name
        content = drive.read(new.drive_id)
    except TooLarge as error:
        _undo(drive, new)
        raise refuse(413, "too_large", str(error)) from error
    except FileGone as error:
        raise refuse(404, "file_gone", "Google Drive did not find this file. Try again.") from error
    except SourceError as error:
        raise explain(error) from error
    if not is_pdf(content):
        _undo(drive, new)
        raise refuse(415, "not_a_pdf", "This file is not a PDF, or it is damaged.")
    return content, name[:300]


def _undo(drive: OpenDrive, new: FileInDrive) -> None:
    """Take back a file that the browser has just put into Drive for nothing.

    Only a file with our own mark. One that the person picked is never touched.
    """
    if not new.is_new:
        return
    try:
        if drive.look_at(new.drive_id).file_hash:
            drive.bin(new.drive_id)
    except SourceError:
        pass  # An extra file in the folder does no harm.
