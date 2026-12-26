"""Check where data is kept and how the program behaves when it cannot start."""

from pathlib import Path

import pytest

from episteme.__main__ import log_settings, main
from episteme.config import get_database_path


def test_data_folder_can_be_changed(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    monkeypatch.setenv("EPISTEME_DATA_DIR", str(tmp_path))

    assert get_database_path() == tmp_path / "episteme.db"


def test_damaged_database_stops_startup_with_a_clear_message(
    monkeypatch: pytest.MonkeyPatch, tmp_path: Path
) -> None:
    monkeypatch.setenv("EPISTEME_DATA_DIR", str(tmp_path))
    (tmp_path / "episteme.db").write_bytes(b"this is not a database" * 100)

    with pytest.raises(SystemExit) as stopped:
        main()

    assert "could not open its database" in str(stopped.value)


def test_each_line_of_the_log_starts_with_the_time() -> None:
    settings = log_settings()

    assert all(one["fmt"].startswith("%(asctime)s") for one in settings["formatters"].values())
    assert settings["loggers"]["episteme"]["level"] == "INFO"
