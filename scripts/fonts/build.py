#!/usr/bin/env python3
"""Builds the font library of Soundprint from `sources.json`.

    python3 -m venv VENV && VENV/bin/pip install -r scripts/fonts/requirements.txt
    VENV/bin/python -I scripts/fonts/build.py WORK [--fresh]

WORK receives clones of the upstream repositories and the packed fonts, and may be kept for the
next run. `--fresh` packs and compares every font again. Everything written is listed in
docs/fonts.md. Biome sets the layout of the JSON files, so `pnpm install` has to come first.
"""

import argparse
import hashlib
import json
import re
import shutil
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.dont_write_bytecode = True
sys.path.insert(0, str(HERE))  # `python -I` leaves the folder of the script out.

import credits  # noqa: E402
import licences  # noqa: E402
import specimen  # noqa: E402
from measuring import WEIGHTS, Reading, weight_name  # noqa: E402
from packing import compare, pack  # noqa: E402
from upstream import Upstream  # noqa: E402

ROOT = HERE.parents[1]
FONTS = ROOT / "public" / "fonts"
CATALOGUE = ROOT / "src" / "fonts" / "catalogue.json"
MANIFEST = FONTS / "manifest.json"
DOCS = ROOT / "docs" / "fonts.md"
WORKERS = 4

# OS/2 fsType. The licence decides; the flag is what software goes by.
EMBEDDING = {0: "installable", 2: "restricted", 4: "preview and print", 8: "editable"}


def hashed(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def file_name(path: str) -> str:
    """`Big Shoulders[opsz,wght].ttf` would need escapes in an address."""
    stem = Path(path).stem.replace("[", "-").replace("]", "")
    return re.sub(r"[^A-Za-z0-9._-]+", "-", stem) + ".woff2"


def packed(source: bytes, cached: Path) -> bytes:
    """Only fonts that passed the comparison are ever put into the cache."""
    if cached.is_file():
        return cached.read_bytes()
    data = pack(source)
    compare(source, data)
    waiting = cached.with_suffix(".part")
    waiting.write_bytes(data)
    waiting.rename(cached)
    return data


def shown(family: dict) -> tuple[int, dict[str, float]]:
    """The file and the position on its axes that the specimen is drawn with."""
    show = dict(family.get("show", {}))
    italic, weight = bool(show.pop("italic", 0)), show.get("wght", 400)
    distance = [
        (file.get("italic", False) != italic) * 10_000
        + abs(file.get("weight", weight) - weight)
        + abs(file.get("width", 100) - show.get("wdth", 100))
        for file in family["files"]
    ]
    return distance.index(min(distance)), show


def make(family: dict, sources: list[bytes], cache: Path) -> dict:
    """Everything that is slow, for one family. Runs in a process of its own."""
    try:
        files = []
        for file, source in zip(family["files"], sources):
            data = packed(source, cache / f"{file['sha256']}.woff2")
            files.append({"source": file, "data": data, "reading": Reading(source)})
        index, axes = shown(family)
        text = family.get("specimen", family["name"])
        svg, shrink = specimen.draw(sources[index], family["name"], text, axes)
        return {"family": family, "files": files, "svg": svg, "shrink": shrink}
    except Exception as error:
        raise RuntimeError(f"{family['id']}: {error}") from error


def common(lists: list[list[str]]) -> list[str]:
    return [item for item in lists[0] if all(item in other for other in lists)]


def plainness(file: dict) -> tuple[bool, float]:
    source = file["source"]
    return source.get("italic", False), abs(source.get("weight", 400) - 400)


def catalogue_entry(made: dict) -> dict:
    family, files = made["family"], made["files"]
    readings = [file["reading"] for file in files]
    entry = {key: family[key] for key in ("id", "name", "group") if key in family}
    for key in ("designers", "foundry", "tier", "tags"):
        entry[key] = family[key]
    entry["licence"] = family["licence"]["id"]
    entry["sourceUrl"] = family["sourceUrl"]
    if "show" in family:
        entry["show"] = family["show"]
    # Lists of plain words are kept as one line: this file is part of the app.
    entry["scripts"] = " ".join(common([reading.scripts for reading in readings]))
    if family.get("alphabet") is False:
        entry["alphabet"] = False
    else:
        missing = sorted(set("".join(reading.missing_western for reading in readings)))
        if missing:
            entry["missingWestern"] = "".join(missing)

    faces, weights = [], {}
    for file, reading in zip(files, readings):
        source = file["source"]
        face = {key: source[key] for key in ("weight", "width", "italic", "name") if key in source}
        face["files"] = [f"{family['id']}/{file_name(source['path'])}"]
        face["bytes"] = len(file["data"])
        if reading.axes != readings[0].axes:
            face["axes"] = reading.axes
        faces.append(face)
        if "weight" in source:
            weight = source["weight"]
            label = source.get("name") or weight_name(reading.style)
            if label in ("", "Regular") and weight != 400:
                label = WEIGHTS.get(weight, str(weight))
            if weight not in weights.values():
                weights[label or "Regular"] = weight
        else:
            for label, weight in reading.weights.items():
                if weight not in weights.values():
                    weights.setdefault(label, weight)
    if readings[0].axes:
        entry["axes"] = readings[0].axes
    weights = family.get("weights", weights)
    if len(faces) > 1 or readings[0].weights:
        entry["weights"] = dict(sorted(weights.items(), key=lambda item: item[1]))

    offered = {tag for reading in readings for tag in reading.features}
    offered -= set(family.get("brokenFeatures", []))
    if offered:
        entry["features"] = " ".join(sorted(offered, key=lambda tag: (tag.startswith("ss"), tag)))
    labels = {tag: name for r in reversed(readings) for tag, name in r.feature_names.items()}
    if labels:
        entry["featureNames"] = dict(sorted(labels.items()))
    if "cap" in family:
        # As 1.x had rounded it, so that old links keep their baselines.
        entry["cap"] = family["cap"]
    elif any(reading.cap_is_wrong for reading in readings):
        # One height serves the whole family, so it is that of the plainest cut.
        entry["cap"] = min(files, key=plainness)["reading"].cap
    if "loose" in family:
        entry["loose"] = family["loose"]
    entry["faces"] = faces
    return entry


def manifest_entry(made: dict, entry: dict, papers: list[str]) -> dict:
    family = made["family"]
    licence = family["licence"]["id"]
    reserved = family["reservedFontName"]
    files = []
    for file, face in zip(made["files"], entry["faces"]):
        source, reading, data = file["source"], file["reading"], file["data"]
        flags = reading.embedding
        files.append(
            {
                "file": face["files"][0],
                "format": "woff2",
                "bytes": len(data),
                "sha256": hashed(data),
                "source": {
                    "path": source["path"],
                    "format": reading.format,
                    "sha256": source["sha256"],
                },
                "version": reading.version,
                "italic": source.get("italic", False),
                "weight": source.get("weight"),
                "styles": reading.styles,
                "characters": len(reading.characters),
                "fsType": flags,
                "embeddingFlag": EMBEDDING.get(flags & 0xF, "unknown"),
                "signatureRemoved": reading.signed,
            }
        )
    record = {
        "id": family["id"],
        "family": family["name"],
        "group": family.get("group"),
        "designers": family["designers"],
        "foundry": family["foundry"],
        "tier": family["tier"],
        "sourceUrl": family["sourceUrl"],
        "repository": family["repository"],
        "upstream": family.get("upstream"),
        "commit": family["commit"],
        "licence": licence,
        "licenceFile": f"{family['id']}/LICENSE.txt",
        "licenceSource": family["licence"],
        "notices": papers,
        "copyright": family["copyright"],
        "reservedFontName": reserved,
        "redistribution": "allowed: bundled with software, unmodified, together with its licence",
        "embedding": "allowed by the licence",
        "attribution": f"{family['copyright']}. Licensed under {licence}.",
        "scripts": entry["scripts"].split(),
        "missingWestern": entry.get("missingWestern", ""),
        "weights": entry.get("weights", {}),
        "axes": entry.get("axes", []),
        "files": files,
    }
    if family.get("notes"):
        record["notes"] = family["notes"]
    return record


def clear(folder: Path) -> None:
    """Takes away what an earlier run wrote, and stops at anything it did not."""
    if not folder.is_dir():
        return
    for child in folder.iterdir():
        ours = child == MANIFEST or (child.is_dir() and (child / "name.svg").is_file())
        if not ours:
            raise SystemExit(f"{child} is not from this script. Move it away first.")
    shutil.rmtree(folder)


def write_json(path: Path, value: object) -> None:
    # In one line: Biome then breaks only what does not fit.
    path.write_text(json.dumps(value, ensure_ascii=False) + "\n", encoding="utf-8")


def main() -> None:
    options = argparse.ArgumentParser()
    options.add_argument("work", type=Path)
    options.add_argument("--fresh", action="store_true")
    chosen = options.parse_args()
    cache = chosen.work.resolve() / "packed"
    if chosen.fresh:
        shutil.rmtree(cache, ignore_errors=True)
    cache.mkdir(parents=True, exist_ok=True)

    selection = json.loads((HERE / "sources.json").read_text(encoding="utf-8"))
    families = selection["families"]
    upstream = Upstream(chosen.work.resolve())
    papers: dict[str, dict[str, bytes]] = {}
    jobs = []
    for family in families:

        def read(file: dict, family: dict = family) -> bytes:
            return upstream.read(
                family["repository"], family["commit"], file["path"], file["sha256"]
            )

        if not family["copyright"]:
            raise SystemExit(f"{family['id']}: nobody is named as holder of the copyright")
        licence = read(family["licence"])
        try:
            licences.check(licence, family["licence"]["id"], family["licence"].get("reviewed"))
        except RuntimeError as error:
            raise SystemExit(f"{family['id']}: {error}") from error
        papers[family["id"]] = {"LICENSE.txt": licence}
        for notice in family["notices"]:
            name = f"{Path(notice['path']).stem.upper()}.txt"
            papers[family["id"]][name] = read(notice)
        jobs.append((family, [read(file) for file in family["files"]]))
    print(f"{len(jobs)} families read and their hashes are right")

    with ProcessPoolExecutor(WORKERS) as pool:
        waiting = [pool.submit(make, family, sources, cache) for family, sources in jobs]
        made = [job.result() for job in waiting]

    clear(FONTS)
    entries, records = [], []
    for item in made:
        family = item["family"]
        folder = FONTS / family["id"]
        folder.mkdir(parents=True)
        entry = catalogue_entry(item)
        for file, face in zip(item["files"], entry["faces"]):
            target = FONTS / face["files"][0]
            if target.exists():
                raise SystemExit(f"{target} is written twice")
            target.write_bytes(file["data"])
        for name, data in papers[family["id"]].items():
            (folder / name).write_bytes(data)
        (folder / "name.svg").write_text(item["svg"], encoding="utf-8")
        entries.append(entry)
        notices = sorted(papers[family["id"]].keys() - {"LICENSE.txt"})
        records.append(manifest_entry(item, entry, notices))
        if item["shrink"] < 0.95:
            print(f"  {family['id']}: name drawn at {item['shrink']:.0%} to stay in its box")
        if len(item["svg"]) > 2 * specimen.MOST_BYTES:
            print(f"  {family['id']}: name.svg has {len(item['svg'])} bytes")
        caps = [file["reading"].cap or 0 for file in item["files"]]
        if "cap" in entry and max(caps) - min(caps) > 0.02:
            print(f"  {family['id']}: capitals differ from file to file: {caps}")

    write_json(CATALOGUE, entries)
    write_json(MANIFEST, {"families": records})
    DOCS.write_text(credits.page(records, selection["leftOut"]), encoding="utf-8")
    generated = [CATALOGUE, MANIFEST, DOCS, HERE / "sources.json"]
    subprocess.run(
        ["pnpm", "exec", "biome", "format", "--write", *map(str, generated)], cwd=ROOT, check=True
    )
    total = sum(file.stat().st_size for file in FONTS.rglob("*") if file.is_file())
    print(f"{len(records)} families, {total / 1e6:.1f} MB")


if __name__ == "__main__":
    main()
