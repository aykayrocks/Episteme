"""The database tables, described as Python classes."""

from sqlalchemy import String, Text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column


class Base(DeclarativeBase):
    """SQLAlchemy collects every table that inherits from this class."""


class Setting(Base):
    """One preference of the user, such as which AI provider to use.

    API keys do not belong here. They will go in the operating system's password store.
    """

    __tablename__ = "settings"

    key: Mapped[str] = mapped_column(String(100), primary_key=True)
    value: Mapped[str] = mapped_column(Text)
