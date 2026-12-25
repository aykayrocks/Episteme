"""Check that symbols which a PDF stores as other letters are read as what the reader sees."""

import pytest
from test_uploads import make_pdf

from episteme.paper_text import clean
from episteme.pdf import read_pdf
from episteme.symbols import FONTS, UNREADABLE


def read(stored: str, name: str, details: str = "/Encoding /WinAnsiEncoding") -> str:
    """Read a PDF that holds these letters in a font with this name."""
    font = f"<< /Type /Font /Subtype /Type1 /BaseFont /ABCDEF+{name} {details} >>"
    [page] = read_pdf(make_pdf(stored, font=font), 1).pages
    return page.strip()


@pytest.mark.parametrize(
    ("font", "stored", "shown"),
    [
        ("AdvPi1", "m", "μ"),
        ("AdvPi1", "4", ">"),
        # Here the Greek letters are in the order of their own alphabet, so "m" is not "μ".
        ("AdvPSMP13", "l", "μ"),
        ("AdvPSMP13", "m", "ν"),
        ("AdvP80675", ",", "<"),
        ("AdvP80675", "6", "±"),
        ("Symbol", "m", "μ"),
        # The same font, with the other way to mark that it holds only some letters.
        ("UvwxyzAdvPi1", "m", "μ"),
    ],
)
def test_reads_fonts_with_symbols_in_the_place_of_letters(
    font: str, stored: str, shown: str
) -> None:
    details = "" if font == "Symbol" else "/Encoding /WinAnsiEncoding"
    assert read(stored, font, details) == shown


@pytest.mark.parametrize(
    ("font", "glyph", "shown"),
    [
        ("AdvP4C4E74", "C6", "±"),
        ("AdvP4C4E74", "onequarter", "="),
        ("AdvPSSym", "C176", "°"),
        ("MathematicalPi-One", "H9262", "μ"),
        ("MinionPro-Regular", "T_h", "Th"),
        ("MuseoSans", "two.tnum", "2"),
        # We do not know these.
        ("SomeFont", "C6", UNREADABLE),
        ("SomeFont", "gid00030", UNREADABLE),
    ],
)
def test_reads_glyphs_by_their_name(font: str, glyph: str, shown: str) -> None:
    assert read("A", font, f"/Encoding << /Differences [65 /{glyph}] >>") == shown


def test_does_not_guess_in_an_unknown_symbol_font() -> None:
    assert read("m", "SomeGreek") == UNREADABLE


def test_leaves_ordinary_fonts_alone() -> None:
    text = "20 mM, p < 0.05 and C6"
    assert read(text, "Helvetica") == text


def test_tables_have_one_character_for_each_letter() -> None:
    for table in FONTS.values():
        assert all(len(stored) == len(shown) == 1 for stored, shown in table.items())


@pytest.mark.parametrize(
    ("raw", "cleaned"),
    [
        ("at 25 \u25e6C", "at 25 °C"),
        ("the map f \u2218 g", "the map f \u2218 g"),
        ("p \u0338= 0", "p ≠ 0"),
        ("20 \ue5f2M", f"20 {UNREADABLE}M"),
        ("Monash\x07University", "Monash University"),
    ],
)
def test_repairs_symbols_in_the_text(raw: str, cleaned: str) -> None:
    assert [one.text for one in clean([raw])] == [cleaned]
