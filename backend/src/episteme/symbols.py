"""Reading the symbols that a PDF shows right but stores wrong.

A PDF keeps the shape of each letter and, separately, which letter it is. Some publishers print
symbols with old fonts that have the shape of a "μ" in the place of the "m", and the file then says
"m". So "20 μM" is read as "20 mM", which is 1,000 times more, and "p < 0.05" as "p , 0.05".

Nothing in such a file is damaged, so we have to know the fonts. The tables below come from papers
in PubMed Central, which also has the publisher's own text of each paper: we looked up what stands
there in the place of each symbol. A symbol that we do not know becomes UNREADABLE, never a guess.
"""

import logging
import re
from collections.abc import Iterator
from typing import Any

from pypdf import PdfReader
from pypdf._cmap import get_encoding
from pypdf._codecs import adobe_glyphs, charset_encoding
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

UNREADABLE = "\ufffd"
# Drawings can hold other drawings, each with its own fonts.
DEEPEST_DRAWING = 5
# TeX prints "≠" as this stroke with "=" on top.
STROKE = "\u0338"

Table = dict[str, str]


def _table(pairs: str) -> Table:
    """Read "mμ lλ" as: the place of "m" has a "μ", and that of "l" a "λ"."""
    return {pair[0]: pair[1:] for pair in pairs.split()}


# Symbol fonts put most Greek letters on the key that sounds alike. The others differ by font.
GREEK_KEYS = _table("aα bβ dδ gγ kκ lλ mμ nν pπ rρ sσ tτ zζ DΔ FΦ GΓ LΛ SΣ")
# Other fonts have the Greek alphabet in its own order.
GREEK_ORDER = _table("aα bβ cγ dδ eε fζ gη hθ iι jκ kλ lμ mν nξ pπ qρ rσ tτ uφ vχ xω DΔ UΦ XΩ")
# "Mathematical Pi", a font that many journals used, and its copies.
MATH_KEYS = _table(",< .> 1+ 2− 3× 5= 6± 8° 9′ ;∼ $≥ #≤")

PLUS = 135
# TeX numbers its symbols. Some fonts call them "C0", "C1" and so on.
TEX_SYMBOLS = {
    0: "−", 1: "·", 2: "×", 3: "∗", 4: "÷", 5: "⋄", 6: "±", 7: "∓", 8: "⊕", 9: "⊖", 10: "⊗",
    14: "°", 15: "•", 17: "≡", 18: "⊆", 19: "⊇", 20: "≤", 21: "≥", 24: "∼", 25: "≈", 26: "⊂",
    27: "⊃", 28: "≪", 29: "≫", 32: "←", 33: "→", 34: "↑", 35: "↓", 36: "↔", 39: "≃", 41: "⇒",
    44: "⇔", 47: "∝", 48: "′", 49: "∞", 50: "∈", 52: "△", 54: STROKE, 56: "∀", 57: "∃", 59: "∅",
    62: "⊤", 63: "⊥", 91: "∪", 92: "∩", 94: "∧", 95: "∨", 102: "{", 103: "}", 104: "⟨", 105: "⟩",
    106: "|", 107: "∥", 112: "√", 114: "∇", 120: "§",
    # These are not TeX's own. The fonts have them here, where others have "‡", "¼" and "þ".
    PLUS: "+", 136: "=", 188: "=", 254: "+",
}  # fmt: skip
TEX_GREEK = {
    0: "Γ", 1: "Δ", 2: "Θ", 3: "Λ", 4: "Ξ", 5: "Π", 6: "Σ", 7: "Υ", 8: "Φ", 9: "Ψ", 10: "Ω",
    11: "α", 12: "β", 13: "γ", 14: "δ", 15: "ε", 16: "ζ", 17: "η", 18: "θ", 19: "ι", 20: "κ",
    21: "λ", 22: "μ", 23: "ν", 24: "ξ", 25: "π", 26: "ρ", 27: "σ", 28: "τ", 29: "υ", 30: "φ",
    31: "χ", 32: "ψ", 33: "ω", 34: "ε", 39: "φ",
}  # fmt: skip
TEX_NAMES = {
    "zero": 48, "one": 49, "two": 50, "four": 52, "six": 54, "eight": 56, "exclam": 33,
    "quoteright": 39, "slash": 47, "asciicircum": 94, "j": 106, "k": 107, "x": 120,
    "onequarter": 188, "thorn": 254,
}  # fmt: skip
TEX_GREEK_NAMES = {"exclam": 33, "quoteright": 39}

# Mathematical Pi can also give its symbols numbers, such as "H9262" for "μ".
PI_NUMBERS = {
    9251: "α", 9252: "β", 9253: "γ", 9254: "δ", 9255: "ε", 9256: "ζ", 9257: "η", 9258: "θ",
    9260: "κ", 9261: "λ", 9262: "μ", 9263: "ν", 9266: "π", 9267: "ρ", 9268: "σ", 9270: "τ",
    9273: "χ", 9275: "ω", 9278: "φ", 9280: "ε", 9004: "Δ", 9024: "Ω", 11001: "+", 11002: "−",
    11003: "×", 11005: "=", 11006: "±", 11011: "∼", 11021: "<", 11022: ">", 11349: "≤",
    11350: "≥", 11545: "+",
}  # fmt: skip

# What we know of each font that has other symbols than the file says.
FONTS: dict[str, Table] = {
    "AdvPi1": GREEK_KEYS | _table("*∼ +± .• 1∅ 4> 8° CΨ OΩ YΘ"),
    "AdvPi2": GREEK_KEYS | _table("eε wχ xξ %‰ 0≳ 4≤ ?→"),
    "AdvPi3": _table("#© 1® =≠"),
    "AdvGreekM": GREEK_KEYS | _table("uθ wφ xχ"),
    "AdvGRTI": GREEK_KEYS | _table("hη"),
    "AdvGRTU": GREEK_KEYS | _table("hη"),
    "AdvMathPi1": GREEK_KEYS | _table("hη"),
    "AdvP3E2F88": GREEK_KEYS,
    "AdvP3EAA99": _table("bβ cγ mμ sσ"),
    "AdvP43B38B": GREEK_KEYS | _table("hθ wφ"),
    "AdvP4A5FDB": GREEK_KEYS | _table("hη vω xχ"),
    "AdvP697C": GREEK_KEYS | _table("cχ eε jφ wω WΩ ~∼ »≈"),
    "AdvP7DA6": GREEK_KEYS | _table("hη vω xχ «ε ,< .>"),
    "AdvPS3D56D5": _table("hη"),
    "AdvPS3F4C13": GREEK_KEYS | _table("eε hη v∂ UΩ"),
    "AdvPS4721B4": GREEK_KEYS | _table("cχ hη qθ uω yψ 3ε 4φ"),
    "AdvPS4BD310": GREEK_KEYS,
    "AdvOT3f84ef53": GREEK_KEYS,
    "MT-Symbol": GREEK_KEYS,
    "Symbol-Italic": _table("aa DΔ rρ yψ"),
    "PI_chars_1": _table("mμ *∼ @′ OΩ SΣ XΞ"),
    "PI_chars_3": _table("$★ 1®"),
    "AdvPSMP10": GREEK_ORDER,
    "AdvPSMP11": GREEK_ORDER,
    "AdvPSMP13": GREEK_ORDER,
    "AdvPSMP4": _table("[> \\<"),
    "Universal-GreekwithMathPi": MATH_KEYS,
    "AdvP80675": MATH_KEYS,
    "AdvPS7DA6": GREEK_KEYS | _table("xχ") | MATH_KEYS,
    "AdvPS586B": MATH_KEYS,
    "AdvP586B": MATH_KEYS,
    "AdvOT8817665d": MATH_KEYS,
    "AdvP7DED": MATH_KEYS,
    "AdvPSUnvGMP": MATH_KEYS,
    "AdvP414BFB": MATH_KEYS,
    "AdvP4072C": _table("6°"),
    "AdvP4C9543": _table("0′ §±"),
    "AdvPSSym": _table("‡≥ ·× –± £≤") | {"ª": UNREADABLE},
    "AdvPS44A44B": _table("$· d– e− D+ G± ]• ^•"),
    "AdvPS3FDD77": _table("#′ .. /⋯ 3⊂ I⊃ h≡ w∼ y≅ z≈"),
    "AdvPS40C6FB": _table("/→"),
    "AdvPS4731B1": _table("%≤ :∠ N∞ R≥ S≥ [≫"),
    "AdvTir_symb": _table("9× ?+ B≤ C≥"),
    "AdvP44E6F4": _table("u°"),
    "AdvP7CAC": _table("H®"),
    "AdvEls-ent4": _table("o< r≤"),
    "AdvEls-ent5": _table("Z≥"),
    "AdvEls-ent7": _table("B∼ E≈"),
    "AdvP0004": _table("B“"),
    "AdvP0005": _table("^”"),
    "AdvP4C4E51": _table(":. ;,"),
    "TeXCMMathsItalic": _table(":. ;,"),
    "RMTMI": _table("1Δ 6Σ 8Φ"),
    "RBLMI": _table("0Γ"),
    "wasy10": _table("h‰"),
    **{f"TeX-matha{size}": _table("˘± ˆ× ´\ufffd") for size in range(5, 13)},
}
TEX_SYMBOL_FONTS = {
    "AdvP4C4E74", "AdvP4C4E46", "AdvMacMthSyN", "AdvMT_SY", "AdvMathSymb", "AdvBMa1",
    "MinionMathSymbols", "TeX_CM_Maths_Symbols", "CM_Maths_Symbols",
}  # fmt: skip
TEX_GREEK_FONTS = {"AdvP4C4E51", "AdvMT_MI", "TeX_CM_Maths_Italic", "RBLMI", "RMTMI", "RMTMIB"}
KNOWN_FONTS = {*FONTS, *TEX_SYMBOL_FONTS, *TEX_GREEK_FONTS}

# Fonts that have only symbols, by the sound of their names.
SYMBOLIC = re.compile(r"greek|mathpi|mathematicalpi|symb|^AdvPi\d|^PI_", re.IGNORECASE)
# Adobe's Symbol font and its bold and slanted versions.
ADOBE_SYMBOL = re.compile(r"Symbol(?:MT)?(?:[-,](?:Bold|Italic|BoldItalic))?")
# Adobe has private codes for these signs, and for digits of another height.
PRIVATE = dict(zip("\uf6d9\uf6da\uf6db\uf8e8\uf8e9\uf8ea", "©®™®©™", strict=True)) | {
    chr(start + digit): str(digit) for start in (0xF638, 0xF730) for digit in range(10)
}
# A button that MDPI puts on its first pages, "check for updates", is written in this font. It has
# no letters that can be read, and nobody misses them. The cleaner drops this empty character.
BUTTON_FONT = "SourceSansRoman"
NOTHING = "\u200b"

# Names that some fonts made up for single symbols.
GLYPHS = {
    "Delta1": "Δ", "Gamma1": "Γ", "Omega1": "Ω", "uniE0C8": "=", "uniE0C9": "≡", "uniE0D5": "−",
    "equals": "=", "uniE103": "fi", "uniE104": "fl", "uF8020": "′",
}  # fmt: skip


def repair_fonts(reader: PdfReader, most_pages: int) -> None:
    """Tell pypdf what the symbol fonts of a file really show. Call this before reading text."""
    # This also keeps the objects alive. Python gives the number of a deleted one to the next.
    seen: dict[int, DictionaryObject] = {}
    for page in reader.pages[:most_pages]:
        for font in _find_fonts(page, seen, 0):
            try:
                _repair(font)
            except Exception as error:
                # One odd font must not cost the user the whole paper.
                logging.getLogger(__name__).warning("Could not check a font: %r", error)


def _find_fonts(
    holder: DictionaryObject, seen: dict[int, DictionaryObject], depth: int
) -> Iterator[DictionaryObject]:
    """Find the fonts of a page or a drawing, and those of the drawings in it."""
    resources = _get_dictionary(holder, "/Resources")
    for name in _get_dictionary(resources, "/Font"):
        font = _get_dictionary(_get_dictionary(resources, "/Font"), name)
        if id(font) not in seen:
            seen[id(font)] = font
            yield font
    drawings = _get_dictionary(resources, "/XObject")
    for name in drawings if depth < DEEPEST_DRAWING else ():
        drawing = _get_dictionary(drawings, name)
        if drawing.get("/Subtype") == "/Form" and id(drawing) not in seen:
            seen[id(drawing)] = drawing
            yield from _find_fonts(drawing, seen, depth + 1)


def _get_dictionary(holder: DictionaryObject, name: str) -> DictionaryObject:
    # Pages take their resources from their parent if they have none of their own.
    while name == "/Resources" and name not in holder and "/Parent" in holder:
        parent = holder["/Parent"].get_object()
        if not isinstance(parent, DictionaryObject):
            break
        holder = parent
    found = holder[name].get_object() if name in holder else None
    return found if isinstance(found, DictionaryObject) else DictionaryObject()


def _repair(font: DictionaryObject) -> None:
    kind = font.get("/Subtype")
    if kind not in {"/Type1", "/MMType1", "/TrueType", "/Type0"}:
        return
    encoding, known = get_encoding(font)
    is_simple = kind != "/Type0" and isinstance(encoding, dict)
    # What pypdf would read for each code.
    letters: dict[int, str] = dict(encoding) if is_simple and isinstance(encoding, dict) else {}
    letters |= {ord(code): text for code, text in known.items() if _is_code(code)}
    # Six letters in front, such as "ABCDEF+", mark a font that holds only the letters in use.
    name = re.sub(r"^/(?:[A-Z]{6}\+)?", "", str(font.get("/BaseFont", "/")))
    # Some files write them as "Abcdef", which looks like a part of the name.
    if name not in KNOWN_FONTS and name[6:] in KNOWN_FONTS:
        name = name[6:]

    glyphs = _name_glyphs(font) if is_simple else {}
    # Some files have every TeX symbol one place later. The plus, stored as "þ", gives it away.
    shift = 1 if name in TEX_SYMBOL_FONTS and letters.get(PLUS + 1) == "þ" else 0
    has_table = "/ToUnicode" in font
    repaired = {
        code: _read_glyph(name, code - shift, glyphs.get(code, ""), text, has_table)
        for code, text in letters.items()
    }
    if repaired != letters:
        table = DecodedStreamObject()
        table.set_data(_write_table(repaired, 1 if is_simple else 2))
        font[NameObject("/ToUnicode")] = table


def _is_code(code: Any) -> bool:
    return isinstance(code, str) and len(code) == 1


def _name_glyphs(font: DictionaryObject) -> dict[int, str]:
    """Read the names that the file itself gives to codes, such as 109: "mu"."""
    names = {}
    code = 0
    differences = _get_dictionary(font, "/Encoding").get("/Differences")
    for item in differences.get_object() if differences is not None else ():
        entry = item.get_object()
        if isinstance(entry, int):
            code = int(entry)
        else:
            names[code] = str(entry).removeprefix("/")
            code += 1
    return names


def _read_glyph(font: str, code: int, glyph: str, text: str, has_table: bool) -> str:
    """Return what a font shows for one code. The text is what the file says it is."""
    if font.startswith(BUTTON_FONT) and glyph.startswith("gid"):
        return NOTHING
    if glyph in GLYPHS:
        return GLYPHS[glyph]
    number = int(glyph[1:]) if re.fullmatch(r"[CH]\d+", glyph) else None
    if font in TEX_SYMBOL_FONTS or font in TEX_GREEK_FONTS:
        table, names = (
            (TEX_SYMBOLS, TEX_NAMES) if font in TEX_SYMBOL_FONTS else (TEX_GREEK, TEX_GREEK_NAMES)
        )
        place = names.get(glyph, number) if glyph else code
        if place in table:
            return table[place]
    if text in FONTS.get(font, {}):
        return FONTS[font][text]
    if number is not None and glyph[0] == "H" and number in PI_NUMBERS:
        return PI_NUMBERS[number]
    if number is not None and text in {"", f"/{glyph}"}:
        # Numbers from 128 up are places in Adobe's Symbol font.
        return _read_symbol(number) if glyph[0] == "C" and 128 <= number < 256 else UNREADABLE
    if "Symbol" in font and len(text) == 1 and 0xF020 <= ord(text) <= 0xF0FF:
        # Word writes the symbols of this font as private codes, which mean nothing elsewhere.
        return _read_symbol(ord(text) - 0xF000)
    if ADOBE_SYMBOL.fullmatch(font) and not has_table and not glyph and code < 256:
        return _read_symbol(code)
    if len(text) > 1 and text.startswith("/"):
        # pypdf gives the bare name of a glyph that it does not know, such as "/gid00030".
        return _read_name(text) or UNREADABLE
    if text == UNREADABLE or "\ue000" <= text <= "\uf8ff":
        # The file does not say what this is, but its name may tell.
        return _read_name(f"/{glyph}") or PRIVATE.get(text, text)
    is_symbolic = font in FONTS or (SYMBOLIC.search(font) and not has_table)
    if is_symbolic and text.isascii() and text.isalnum():
        return UNREADABLE
    return text


def _read_symbol(code: int) -> str:
    """Read one place of Adobe's Symbol font."""
    text = charset_encoding["/Symbol"][code]
    return PRIVATE.get(text, text)


def _read_name(name: str) -> str | None:
    """Read names such as "/T_h", the pair "Th", and "/two.tnum", a "2" as wide as other digits."""
    base = name.split(".")[0]
    if code := re.fullmatch(r"/(?:uni([0-9A-F]{4})|([0-9a-f]{4}))", base):
        letter = chr(int(code[1] or code[2], 16))
        return None if "\ue000" <= letter <= "\uf8ff" else letter
    parts = [adobe_glyphs.get(f"/{part}", "") for part in base[1:].split("_")]
    whole = "".join(PRIVATE.get(part, part) for part in parts)
    is_known = all(parts) and not any("\ue000" <= letter <= "\uf8ff" for letter in whole)
    return whole if is_known else None


def _write_table(letters: dict[int, str], size: int) -> bytes:
    """Write the list in which a PDF says which letter each code of a font is."""
    digits = 2 * size
    lines = [
        f"<{code:0{digits}X}> <{text.encode('utf-16-be').hex()}>"
        for code, text in letters.items()
        if text
    ]
    groups = [lines[start : start + 100] for start in range(0, len(lines), 100)]
    body = "\n".join(f"{len(group)} beginbfchar\n{'\n'.join(group)}\nendbfchar" for group in groups)
    span = f"1 begincodespacerange\n<{'0' * digits}> <{'F' * digits}>\nendcodespacerange"
    return f"begincmap\n{span}\n{body}\nendcmap".encode()
