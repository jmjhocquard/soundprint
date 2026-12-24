"""Packs a font as WOFF2 and proves that the font inside is still the same."""

import io

from fontTools.ttLib import TTFont

# The only bit of the `head` flags that packing sets: "this font was losslessly converted".
CONVERTED = 1 << 11


def pack(source: bytes) -> bytes:
    # Nothing is calculated anew, so the tables stay what the foundry made.
    font = TTFont(io.BytesIO(source), recalcBBoxes=False, recalcTimestamp=False)
    font.flavor = "woff2"
    out = io.BytesIO()
    font.save(out, reorderTables=False)
    return out.getvalue()


def compare(source: bytes, packed: bytes) -> None:
    """Raises when anything differs but what the WOFF2 format itself changes.

    Those are: the signature (`DSIG`), which the format forbids because it can no longer
    be valid; the checksum and one flag in `head`; and how `glyf` and `loca` are written,
    so there the drawings are compared instead of the bytes.
    """
    before, after = (
        TTFont(io.BytesIO(data), recalcBBoxes=False, recalcTimestamp=False)
        for data in (source, packed)
    )
    tags = set(before.reader.keys()) - {"DSIG"}
    if tags != set(after.reader.keys()):
        raise RuntimeError(f"tables differ: {tags ^ set(after.reader.keys())}")
    for tag in sorted(tags - {"glyf", "loca", "head"}):
        if before.reader[tag] != after.reader[tag]:
            raise RuntimeError(f"table {tag} differs")

    head, packed_head = (dict(vars(font["head"])) for font in (before, after))
    for values in (head, packed_head):
        values["flags"] |= CONVERTED
        for name in ("checkSumAdjustment", "indexToLocFormat"):
            values.pop(name)
    if head != packed_head:
        raise RuntimeError("table head differs")

    if "glyf" in tags:
        if before.getGlyphOrder() != after.getGlyphOrder():
            raise RuntimeError("the order of the glyphs differs")
        for name in before.getGlyphOrder():
            # Expanded glyphs hold points, flags, instructions, parts and bounds.
            if before["glyf"][name] != after["glyf"][name]:
                raise RuntimeError(f"glyph {name} differs")
