"""Reads out of a font file what the app and the manifest say about it."""

import io
import re

from fontTools.pens.boundsPen import BoundsPen
from fontTools.ttLib import TTFont

# What a person may want to switch on or off. Everything else is the shaper's business.
FEATURES = [
    *("calt", "liga", "dlig", "hlig", "swsh", "cswh", "salt", "titl"),
    *("case", "smcp", "c2sc", "unic", "frac", "zero", "lnum", "onum", "tnum", "pnum"),
    *(f"ss{n:02}" for n in range(1, 21)),
]
AXES = {
    "wght": "Weight",
    "wdth": "Width",
    "opsz": "Optical size",
    "slnt": "Slant",
    "ital": "Italic",
}
WEIGHTS = {
    **{100: "Thin", 200: "ExtraLight", 300: "Light", 400: "Regular", 500: "Medium"},
    **{600: "SemiBold", 700: "Bold", 800: "ExtraBold", 900: "Black", 950: "ExtraBlack"},
}
WESTERN = "ÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸŒÆÑÁÍÓÚÃÕÅØßàâäçéèêëîïôöùûüÿœæñáíóúãõåø¿¡«»"
KANA = [*range(0x3042, 0x3094), *range(0x30A2, 0x30F4)]
# Sample characters. A script counts when a font has nearly all of them.
SCRIPTS = {
    "latin": "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz",
    "latin-western": WESTERN,
    "latin-central": "ĄĆĘŁŃŚŹŻČĎĚŇŘŠŤŮŽŐŰĂąćęłńśźżčďěňřšťůžőűă",
    "vietnamese": "ĂÂĐÊÔƠƯạảấầẩẫậắằẳẵặẹẻẽếềểễệỉịọỏốồổỗộớờởỡợụủứừửữựỳỵỷỹ",
    "cyrillic": [*range(0x410, 0x450), 0x401, 0x451],
    "greek": "ΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩαβγδεζηθικλμνξοπρστυφχψωάέήίόύώ",
    "hebrew": range(0x5D0, 0x5EB),
    "arabic": [*range(0x627, 0x63B), *range(0x641, 0x64B)],
    "armenian": [*range(0x531, 0x557), *range(0x561, 0x587)],
    "georgian": range(0x10D0, 0x10F1),
    "devanagari": range(0x915, 0x929),
    "bengali": [*range(0x995, 0x9A9), *range(0x9AA, 0x9B1)],
    "gujarati": [*range(0xA95, 0xAA9), *range(0xAAA, 0xAB1)],
    "tamil": "கஙசஞடணதநபமயரலவழளறன",
    "thai": range(0xE01, 0xE2F),
    "tifinagh": range(0x2D30, 0x2D4F),
    "japanese": [*KANA, *map(ord, "日本語東京音楽文字春夏秋冬山川")],
    "korean": range(0xAC00, 0xD7A4, 588),
    "chinese-simplified": "这为们国时来个说学对发会经现动种体关问实",
}


def codes(sample) -> set[int]:
    return {ord(c) if isinstance(c, str) else c for c in sample}


def weight_name(style: str) -> str:
    """`Condensed Light Italic` is the weight Light."""
    slopes = r"\b(Italic|Oblique|Slanted)\b"
    widths = r"\b(((Semi|Extra|Ultra)[- ]?)?(Condensed|Expanded)|Normal|Narrow|Wide)\b"
    return re.sub(r"\s+", " ", re.sub(f"{slopes}|{widths}", "", style, flags=re.I)).strip()


class Reading:
    """One file, measured at the position it opens with."""

    def __init__(self, data: bytes):
        font = TTFont(io.BytesIO(data), lazy=True)
        self.format = "otf" if font.sfntVersion == "OTTO" else "ttf"
        self.signed = "DSIG" in font
        self.embedding = font["OS/2"].fsType
        self.characters = font.getBestCmap()
        names = font["name"]
        self.version = re.sub(r"\s+", " ", names.getDebugName(5) or "").strip() or None
        self.style = (names.getDebugName(17) or names.getDebugName(2) or "Regular").strip()

        self.axes = []
        self.weights: dict[str, float] = {}
        self.styles = max(1, len(font["fvar"].instances)) if "fvar" in font else 1
        if "fvar" in font:
            axes = font["fvar"].axes
            for axis in axes:
                if axis.minValue == axis.maxValue:
                    continue  # A slider that cannot move.
                name = AXES.get(axis.axisTag) or names.getDebugName(axis.axisNameID)
                entry = {"tag": axis.axisTag, "name": name or axis.axisTag}
                for key in ("minValue", "defaultValue", "maxValue"):
                    entry[key.removesuffix("Value")] = tidy(getattr(axis, key))
                self.axes.append(entry)
            if any(axis["tag"] == "wght" for axis in self.axes):
                for instance in font["fvar"].instances:
                    label = weight_name(names.getDebugName(instance.subfamilyNameID) or "")
                    weight = instance.coordinates["wght"]
                    usual = WEIGHTS.get(weight, "Regular")
                    self.weights.setdefault(label or usual, tidy(weight))

        self.features, self.feature_names = features(font)
        self.cap = self.measured_cap(font)
        stated = getattr(font["OS/2"], "sCapHeight", 0) / font["head"].unitsPerEm
        # A font that states nothing is measured by the text engine itself.
        self.cap_is_wrong = bool(self.cap and stated and abs(self.cap - stated) > 0.01)

    def measured_cap(self, font: TTFont) -> float | None:
        """Height of the H in ems."""
        if ord("H") not in self.characters:
            return None
        glyphs = font.getGlyphSet()
        pen = BoundsPen(glyphs)
        glyphs[self.characters[ord("H")]].draw(pen)
        return round(pen.bounds[3] / font["head"].unitsPerEm, 3) if pen.bounds else None

    @property
    def scripts(self) -> list[str]:
        have = self.characters.keys()
        samples = ((name, codes(sample)) for name, sample in SCRIPTS.items())
        return [name for name, sample in samples if len(sample & have) >= 0.97 * len(sample)]

    @property
    def missing_western(self) -> str:
        return "".join(c for c in WESTERN if ord(c) not in self.characters)


def features(font: TTFont) -> tuple[list[str], dict[str, str]]:
    if "GSUB" not in font or not font["GSUB"].table.FeatureList:
        return [], {}
    found, labels = set(), {}
    for record in font["GSUB"].table.FeatureList.FeatureRecord:
        tag, parameters = record.FeatureTag, record.Feature.FeatureParams
        if tag not in FEATURES or not record.Feature.LookupListIndex:
            continue
        found.add(tag)
        # Designers may name their stylistic sets.
        label = parameters and font["name"].getDebugName(getattr(parameters, "UINameID", 0))
        if label:
            labels[tag] = re.sub(r"\s+", " ", label).strip()
    return [tag for tag in FEATURES if tag in found], labels


def tidy(value: float) -> float:
    value = round(value, 3)
    return int(value) if value == int(value) else value
