"""Writes docs/fonts.md from the manifest."""

HOW_TO_ADD = """## How to add a font

1. Read the licence file of the font in its own repository. It has to be the SIL Open Font License 1.1 or the Apache License 2.0, complete, and somebody has to be named as the holder of the copyright. "Free for personal use" is not enough, and neither is a badge or a sentence in a README.
2. Add an entry to `scripts/fonts/sources.json`: the repository, a full commit, the paths of the font files and of the licence, and the SHA-256 of each. Copy the copyright line and any Reserved Font Name from the licence. `show` says at which weight, width or other axis the name is drawn in the list.
3. Take the variable font where there is one, otherwise at most eight cuts. Two files of a family may not have the same weight, width and slope. When they are different drawings, make them entries of their own with the same `group`.
4. Build and test:

   ```sh
   python3 -m venv VENV
   VENV/bin/pip install -r scripts/fonts/requirements.txt
   VENV/bin/python -I scripts/fonts/build.py WORK
   pnpm exec vitest run tests/fonts.test.ts
   ```

   `WORK` is any folder outside the repository. It receives the clones and can be used again.
5. Look at `public/fonts/<id>/name.svg`, set a title with accents and figures in the app, and check that the tags are right.

The build stops when a hash is wrong, a licence is not complete or a packed font differs from its source."""


def cell(text: str) -> str:
    for sign in "\\*_|<>[]":
        text = text.replace(sign, f"\\{sign}")
    return text


def merged(records: list[dict]) -> list[dict]:
    """Families that are several entries in the app are one line here."""
    lines: dict[str, dict] = {}
    for record in records:
        name = record["group"] or record["family"]
        line = lines.setdefault(name, {**record, "name": name, "files": []})
        line["files"] = [*line["files"], *record["files"]]
    return sorted(lines.values(), key=lambda line: line["name"].casefold())


def table(lines: list[dict]) -> str:
    rows = ["| Family | Designer | Foundry | Files | Licence |", "| --- | --- | --- | --- | --- |"]
    for line in lines:
        # A name the font does not give is not guessed.
        own = "published by the designer" if line["tier"] == "independent" else "not named"
        licence = f"[{line['licence']}](../public/fonts/{line['licenceFile']})"
        cells = [
            f"[{cell(line['name'])}]({line['sourceUrl']})",
            cell(", ".join(line["designers"])),
            cell(line["foundry"] or own),
            str(len(line["files"])),
            licence,
        ]
        rows.append(f"| {' | '.join(cells)} |")
    return "\n".join(rows)


def page(records: list[dict], left_out: list[dict]) -> str:
    lines = merged(records)
    files = [file for record in records for file in record["files"]]
    independent = [line for line in lines if line["tier"] == "independent"]
    others = [line for line in lines if line["tier"] != "independent"]
    foundries = {line["foundry"] for line in lines if line["foundry"]}
    free = {line["foundry"] for line in independent if line["foundry"]}
    apache = [line["name"] for line in lines if line["licence"] == "Apache-2.0"]
    signed = sum(file["signatureRemoved"] for file in files)
    flagged = sum(file["fsType"] & 0xF != 0 for file in files)
    megabytes = sum(file["bytes"] for file in files) / 1e6
    reasons: dict[str, list[str]] = {}
    for item in left_out:
        reasons.setdefault(item["reason"], []).append(item["name"])
    reasons_text = "\n".join(
        f"- {reason.rstrip('.')}: {', '.join(map(cell, names))}." for reason, names in reasons.items()
    )
    return f"""# Fonts

Soundprint comes with {len(lines)} font families in {len(files)} files ({megabytes:.0f} MB). {len(independent)} of them come from independent and libre type projects, with {len(free)} named foundries among them, and {len(others)} from larger collections. In all, {len(foundries)} foundries are named. The app fetches a font when it is first used, from the same place as the app itself.

This page is written by `scripts/fonts/build.py`. The complete record is [`public/fonts/manifest.json`](../public/fonts/manifest.json): repository, commit, version, hashes, axes, scripts, copyright and Reserved Font Names of every file.

## Licences

The fonts are not covered by the MIT License of Soundprint. Each keeps its own licence, whose text lies beside the font files as `LICENSE.txt`, together with the copyright, trademark, author and history files of its repository. All are under the SIL Open Font License 1.1, except {" and ".join(apache)}, which are under the Apache License 2.0.

- **Nothing about the fonts was changed.** Each file is whole, with its own name. It was only packed as WOFF2, which the [OFL FAQ](https://openfontlicense.org/ofl-faq/) (question 2.2) does not count as a modification. After packing, every table is compared with the source. The format itself forbids one table, the digital signature, which {signed} of the sources have.
- **Embedding is allowed.** {flagged} files carry an older flag that asks software to embed them only for editing or for preview and print. The licence of each says more than its flag, and it permits embedding without that limit.
- **What you make is yours.** A poster, a picture or a printed sheet made with these fonts is not bound by their licences.
- **To pass on the font files themselves**, keep their licence texts with them, do not sell them on their own, and do not use a Reserved Font Name for a version you changed.

## Families from independent and libre type projects

{table(independent)}

## Families from larger collections

{table(others)}

## Left out

These were looked at and are not included:

{reasons_text}

{HOW_TO_ADD}
"""
