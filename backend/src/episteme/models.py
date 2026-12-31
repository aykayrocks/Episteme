"""The database tables, described as Python classes."""

from datetime import UTC, date, datetime
from typing import Any

from sqlalchemy import (
    JSON,
    DateTime,
    Dialect,
    ForeignKey,
    Index,
    LargeBinary,
    String,
    Text,
    TypeDecorator,
    UniqueConstraint,
    false,
    func,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def now() -> datetime:
    return datetime.now(UTC)


class Moment(TypeDecorator[datetime]):
    """A moment in UTC. SQLite forgets the time zone, and then a browser shows the wrong day."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_result_value(self, value: datetime | None, dialect: Dialect) -> datetime | None:
        if value is None:
            return None
        return value.astimezone(UTC) if value.tzinfo else value.replace(tzinfo=UTC)


class Base(DeclarativeBase):
    """SQLAlchemy collects every table that inherits from this class."""

    type_annotation_map = {datetime: Moment()}


# The one user of a copy of Episteme that runs on someone's own computer.
LOCAL_USER = 1


class User(Base):
    """Someone with a library. Deleting the row deletes everything that they own."""

    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    joined_at: Mapped[datetime] = mapped_column(default=now)

    # Only on the website. Google's own number for the account. None for a visitor who has not
    # signed in, and for the user of a copy on someone's own computer.
    google_id: Mapped[str | None] = mapped_column(String(255), index=True, unique=True)
    # A long random text that a browser sends back, locked, to say whose it is. Numbers can be used
    # again after somebody leaves. This never is.
    code: Mapped[str | None] = mapped_column(String(64), index=True, unique=True)
    name: Mapped[str | None] = mapped_column(Text)
    email: Mapped[str | None] = mapped_column(Text)
    # The free tries of the AI (see tries.py), and whether the person has agreed to their rules.
    tries_used: Mapped[int] = mapped_column(default=0, server_default="0")
    knows_try_rules: Mapped[bool] = mapped_column(default=False, server_default=false())


class FreeRequests(Base):
    """How often all free tries together asked Gemini in one day. It says nothing about anybody."""

    __tablename__ = "free_requests"

    day: Mapped[date] = mapped_column(primary_key=True)
    count: Mapped[int]


class Owned:
    """A row that belongs to one person. people.py makes sure that nobody else sees it."""

    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)


class Setting(Owned, Base):
    """One preference of the user, such as which AI provider to use.

    API keys do not belong here. They go in the operating system's password store (see keys.py).
    """

    __tablename__ = "settings"

    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text)


class KeptText(Owned, Base):
    """What one PDF says. Only the website has these, because it keeps no PDFs (files.py)."""

    __tablename__ = "kept_texts"
    __table_args__ = (UniqueConstraint("owner_id", "file_hash", name="uq_kept_texts_file_hash"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # The same fingerprint as in Paper.
    file_hash: Mapped[str] = mapped_column(String(64))
    # The rest is the same as in FileText.
    is_pdf: Mapped[bool]
    pages: Mapped[list[str]] = mapped_column(JSON)
    page_count: Mapped[int]
    is_partial: Mapped[bool]


class UploadPiece(Owned, Base):
    """A part of a large PDF on its way to the website. See upload_pieces.py."""

    __tablename__ = "upload_pieces"
    __table_args__ = (
        UniqueConstraint("owner_id", "ticket", "number", name="uq_upload_pieces_number"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # A random text that the page made up for this one file.
    ticket: Mapped[str] = mapped_column(String(64))
    number: Mapped[int]
    content: Mapped[bytes] = mapped_column(LargeBinary)
    sent_at: Mapped[datetime] = mapped_column(default=now)


class CollectionPaper(Base):
    """One paper's place in one collection. A paper can be in many collections."""

    __tablename__ = "collection_papers"

    collection_id: Mapped[int] = mapped_column(
        ForeignKey("collections.id", ondelete="CASCADE"), primary_key=True
    )
    paper_id: Mapped[int] = mapped_column(
        ForeignKey("papers.id", ondelete="CASCADE"), primary_key=True, index=True
    )
    added_at: Mapped[datetime] = mapped_column(default=now)


class Paper(Owned, Base):
    """One paper. We give it our own ID, so it survives a change of source.

    A paper comes from an online source, from a PDF the user uploaded, or from both.
    """

    __tablename__ = "papers"
    # Two people can keep the same paper. Each has a row of their own, with their own notes.
    __table_args__ = (
        UniqueConstraint("owner_id", "openalex_id", name="uq_papers_openalex_id"),
        UniqueConstraint("owner_id", "file_hash", name="uq_papers_file_hash"),
    )

    id: Mapped[int] = mapped_column(primary_key=True)
    # Other sources will recognise a paper by its DOI, its permanent public identifier.
    doi: Mapped[str | None] = mapped_column(String(300), index=True)
    openalex_id: Mapped[str | None] = mapped_column(String(20))

    title: Mapped[str] = mapped_column(Text)
    authors: Mapped[list[str]] = mapped_column(JSON)
    year: Mapped[int | None]
    venue: Mapped[str | None] = mapped_column(Text)
    abstract: Mapped[str | None] = mapped_column(Text)
    # The name of the website that gave the abstract, if it was not OpenAlex.
    abstract_from: Mapped[str | None] = mapped_column(String(50))
    url: Mapped[str | None] = mapped_column(Text)
    pdf_url: Mapped[str | None] = mapped_column(Text)
    # A web page with a free copy, whether or not we know a PDF. None also means "not asked yet".
    free_url: Mapped[str | None] = mapped_column(Text)
    cited_by_count: Mapped[int | None]
    is_retracted: Mapped[bool] = mapped_column(default=False)
    # OpenAlex's numbers for the fields, such as medicine. None means that we have not asked yet.
    field_ids: Mapped[list[int] | None] = mapped_column(JSON(none_as_null=True))

    # Where OpenAlex found the paper, such as "arxiv". None means that we have not asked yet.
    indexed_in: Mapped[list[str] | None] = mapped_column(JSON(none_as_null=True))

    # What only a citation needs: type, volume, issue, first_page and last_page. An unknown one is
    # left out. None means that we have not asked yet.
    publication: Mapped[dict[str, str] | None] = mapped_column(JSON(none_as_null=True))

    # The fingerprint (SHA-256) of the PDF or text of the paper. files.py keeps what belongs to it.
    # Only a PDF has a name.
    file_hash: Mapped[str | None] = mapped_column(String(64))
    file_name: Mapped[str | None] = mapped_column(Text)
    # True if Episteme downloaded the PDF, and False if the user uploaded it.
    is_file_found: Mapped[bool] = mapped_column(default=False)
    # True if Episteme tried to download a free copy and got none.
    has_looked_online: Mapped[bool] = mapped_column(default=False)

    # What the user made with this paper. profile.py describes the profile and the questions.
    profile: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
    questions: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list)
    saved_method: Mapped[dict[str, Any] | None] = mapped_column(JSON(none_as_null=True))
    # The user's own notes, the newest first: id, text and written_at. The date is None for a note
    # from before a paper could have several.
    notes: Mapped[list[dict[str, Any]]] = mapped_column(JSON, default=list, server_default="[]")
    tags: Mapped[list[str]] = mapped_column(JSON, default=list)
    # "to_read", "reading" or "finished". None means that the user did not plan to read it.
    reading_status: Mapped[str | None] = mapped_column(String(20))
    # When the status last changed. It decides the order of the reading list.
    reading_since: Mapped[datetime | None]

    # Set for every paper in My papers. Adding a PDF, except for a comparison, or adding the paper
    # to a collection, also sets it. Papers without it are cleared out when nothing needs them.
    bookmarked_at: Mapped[datetime | None]
    # Set while the paper is on the comparison list (see compare_list.py), saved or not.
    listed_at: Mapped[datetime | None]
    added_at: Mapped[datetime] = mapped_column(default=now)

    collections: Mapped[list["Collection"]] = relationship(
        secondary="collection_papers",
        back_populates="papers",
        order_by="func.lower(Collection.name)",
    )

    @property
    def is_saved(self) -> bool:
        return self.bookmarked_at is not None

    @property
    def is_listed(self) -> bool:
        return self.listed_at is not None

    @property
    def collection_ids(self) -> list[int]:
        return [collection.id for collection in self.collections]

    @property
    def has_profile(self) -> bool:
        """False as well if there is more to read now than when the profile was made."""
        if self.profile is None or self.profile["source"]["file_hash"] != self.file_hash:
            return False
        return self.full_text != "online"

    @property
    def full_text(self) -> str:
        """Where the AI gets the text of the whole paper from.

        "yours": the user's PDF. "found": a PDF or text that Episteme downloaded. "online": a free
        copy that Episteme will try to download. "refused": it tried, and no website gave one.
        "none": no free copy is known, so there is only the abstract.
        """
        if self.file_hash:
            return "found" if self.is_file_found else "yours"
        if not self.pdf_url or not self.openalex_id:
            return "none"
        return "refused" if self.has_looked_online else "online"

    def keep(self) -> None:
        self.bookmarked_at = self.bookmarked_at or now()

    def take_over(self, other: "Paper") -> None:
        """Move what the user made with another record of this paper to this one."""
        self.bookmarked_at = self.bookmarked_at or other.bookmarked_at
        self.listed_at = self.listed_at or other.listed_at
        other.listed_at = None
        self.profile = other.profile or self.profile
        self.saved_method = other.saved_method or self.saved_method
        self.questions = [*(self.questions or []), *(other.questions or [])]
        # A stable sort, so notes without a date keep their order, below the others.
        notes = [*(self.notes or []), *(other.notes or [])]
        notes.sort(key=lambda note: note["written_at"] or "", reverse=True)
        self.notes = [{**note, "id": len(notes) - i} for i, note in enumerate(notes)]
        self.tags = list(dict.fromkeys([*(self.tags or []), *(other.tags or [])]))
        if self.reading_status is None:
            self.reading_status = other.reading_status
            self.reading_since = other.reading_since
        other.profile = other.saved_method = None
        other.questions = []
        other.notes = []
        other.forget_organising()

    def forget_organising(self) -> None:
        """Remove the tags and the reading progress."""
        self.tags = []
        self.reading_status = self.reading_since = None


class Collection(Owned, Base):
    """A folder of papers, such as "Air pollution project"."""

    __tablename__ = "collections"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(100))
    description: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(default=now)

    papers: Mapped[list[Paper]] = relationship(
        secondary="collection_papers",
        back_populates="collections",
        order_by=CollectionPaper.added_at.desc(),
    )

    # "Thesis" and "THESIS" are the same name.
    __table_args__ = (Index("uq_collections_name", "owner_id", func.lower(name), unique=True),)


class Comparison(Owned, Base):
    """A finished comparison of several papers. compare.py describes the result."""

    __tablename__ = "comparisons"

    id: Mapped[int] = mapped_column(primary_key=True)
    result: Mapped[dict[str, Any]] = mapped_column(JSON)
    made_at: Mapped[datetime] = mapped_column(default=now)
    # Both are None if the user did not save it. Then it is only in the History.
    saved_name: Mapped[str | None] = mapped_column(String(100))
    saved_at: Mapped[datetime | None]


class SavedSearch(Owned, Base):
    """The answer to a recent search, kept so that repeating it costs nothing."""

    __tablename__ = "saved_searches"

    owner_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    request: Mapped[str] = mapped_column(Text, primary_key=True)
    total: Mapped[int]
    paper_ids: Mapped[list[int]] = mapped_column(JSON)
    fetched_at: Mapped[datetime] = mapped_column(default=now)


class TrendReport(Owned, Base):
    """What Episteme found about one topic. trends.py describes the result."""

    __tablename__ = "trend_reports"

    id: Mapped[int] = mapped_column(primary_key=True)
    words: Mapped[str] = mapped_column(Text)
    field: Mapped[int | None]
    years: Mapped[int]
    result: Mapped[dict[str, Any]] = mapped_column(JSON)
    made_at: Mapped[datetime] = mapped_column(default=now)


class SavedGap(Owned, Base):
    """A possible gap that the user saved for later. gaps.py describes the content."""

    __tablename__ = "saved_gaps"

    id: Mapped[int] = mapped_column(primary_key=True)
    content: Mapped[dict[str, Any]] = mapped_column(JSON)
    saved_at: Mapped[datetime] = mapped_column(default=now)


class SlowReply(Owned, Base):
    """The reply to a request that took long. Only the website has these. See slow_replies.py."""

    __tablename__ = "slow_replies"
    __table_args__ = (UniqueConstraint("owner_id", "ticket", name="uq_slow_replies_ticket"),)

    id: Mapped[int] = mapped_column(primary_key=True)
    # A random text that the page made up for this one request.
    ticket: Mapped[str] = mapped_column(String(64))
    started_at: Mapped[datetime] = mapped_column(default=now)
    # Both are None while we are still working on it.
    status: Mapped[int | None]
    body: Mapped[str | None] = mapped_column(Text)
