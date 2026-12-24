"""Checks that a licence file is one we may ship fonts under, by its words and not by its name."""

import hashlib
import re

# The words of the OFL 1.1 from the preamble to the end, without case and punctuation.
OFL_START = "the goals of the open font license"
OFL_WORDS = "17890df88542074b0d84a71cd4feeb8d33721898fde7ead63beb96f2a2b55a8e"
# https://openfontlicense.org/open-font-license-official-text/
OFL_CLAUSES = [
    "neither the font software nor any of its individual components in original or modified "
    "versions may be sold by itself",
    "may be bundled redistributed and or sold with any software provided that each copy contains "
    "the above copyright notice and this license",
    "no modified version of the font software may use the reserved font name",
    "shall not be used to promote endorse or advertise any modified version",
    "must be distributed entirely under this license and must not be distributed under any other "
    "license",
    "this license becomes null and void if any of the above conditions are not met",
    "the font software is provided as is without warranty of any kind",
]
APACHE_CLAUSES = [
    "apache license version 2 0 january 2004",
    "grant of copyright license",
    "redistribution you may reproduce and distribute copies of the work",
]


def decode(data: bytes) -> str:
    if data[:2] in (b"\xff\xfe", b"\xfe\xff"):
        return data.decode("utf-16")
    if data[1:2] == b"\0":
        return data.decode("utf-16-le")
    try:
        return data.decode("utf-8-sig")
    except UnicodeDecodeError:
        return data.decode("cp1252")


def words(text: str) -> str:
    return " ".join(re.findall(r"[a-z0-9]+", text.lower()))


def check(data: bytes, licence: str, reviewed: str | None) -> None:
    """`reviewed` is a note by the person who read a text that departs from the usual one."""
    text = words(decode(data))
    clauses = {"OFL-1.1": OFL_CLAUSES, "Apache-2.0": APACHE_CLAUSES}[licence]
    absent = [clause for clause in clauses if clause not in text]
    if absent:
        raise RuntimeError(f"licence lacks: {absent[0]}")
    if licence == "OFL-1.1" and not reviewed:
        body = text[text.index(OFL_START) :]
        if hashlib.sha256(body.encode()).hexdigest() != OFL_WORDS:
            raise RuntimeError("licence is not word for word the OFL; read it and note why it is right")
