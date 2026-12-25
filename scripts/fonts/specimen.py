"""Draws the name of a family in its own letters, as one SVG path."""

import math
from html import escape

import pathops
import uharfbuzz as hb

# Every name has capitals of the same height on the same line of the same box.
CAPITALS, HEIGHT, BASELINE, MARGIN = 100, 220, 160, 2
MOST_BYTES = 6000


def number(value: float, digits: int) -> str:
    text = f"{value:.{digits}f}"
    if "." in text:
        text = text.rstrip("0").rstrip(".")
    text = text.replace("0.", ".", 1) if text.startswith(("0.", "-0.")) else text
    return "0" if text in ("-0", "", "-") else text


def command(letter: str, values: list[str]) -> str:
    out = letter
    for i, value in enumerate(values):
        out += value if i == 0 or value.startswith("-") else f" {value}"
    return out


def path(outline: list, digits: int) -> str:
    """Steps from point to point. Each starts at the rounded end of the last, so no error adds up."""
    out, x, y = [], 0.0, 0.0
    for letter, points in outline:
        if letter == "z":
            out.append("z")
            continue
        end = tuple(round(value, digits) for value in points[-1])
        dx, dy = end[0] - x, end[1] - y
        if letter == "M":
            out.append(command("M", [number(v, digits) for v in end]))
        elif letter == "l" and round(dy, digits) == 0:
            if round(dx, digits) != 0:
                out.append(command("h", [number(dx, digits)]))
        elif letter == "l" and round(dx, digits) == 0:
            out.append(command("v", [number(dy, digits)]))
        else:
            steps = [v for px, py in [*points[:-1], end] for v in (px - x, py - y)]
            out.append(command(letter, [number(v, digits) for v in steps]))
        x, y = end
    return "".join(out)


Point = tuple[float, float]


def flat(outline: list) -> list[list[Point]]:
    """The contours as polygons."""
    contours: list[list[Point]] = []
    for letter, points in outline:
        if letter == "M":
            contours.append([points[0]])
        elif letter == "l":
            contours[-1].append(points[0])
        elif letter in "qc":
            corners = [contours[-1][-1], *points]
            for step in range(1, 9):
                t, rest = step / 8, corners
                while len(rest) > 1:
                    pairs = zip(rest, rest[1:])
                    rest = [
                        (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t) for a, b in pairs
                    ]
                contours[-1].append(rest[0])
    return contours


def joined(outline: list) -> list:
    """The outer edge of parts that touch. Pixel and pattern fonts have hundreds of them."""
    whole = pathops.Path()
    pen = whole.getPen()
    for letter, points in outline:
        draw = {"M": pen.moveTo, "l": pen.lineTo, "q": pen.qCurveTo, "c": pen.curveTo}
        if letter == "z":
            pen.closePath()
        else:
            draw[letter](*points)
    whole.simplify(fix_winding=True)
    letters = {"MOVE": "M", "LINE": "l", "QUAD": "q", "CUBIC": "c", "CLOSE": "z"}
    return [(letters[verb.name], list(points)) for verb, points in whole]


def signed_area(contour: list[Point]) -> float:
    """Holes run the other way round and count as less than nothing."""
    ends = zip(contour, contour[1:] + contour[:1])
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in ends) / 2


def straightened(points: list[Point], slack: float) -> list[Point]:
    """Leaves out points that lie within `slack` of the line without them (Douglas-Peucker)."""
    keep, open_parts = {0, len(points) - 1}, [(0, len(points) - 1)]
    while open_parts:
        first, last = open_parts.pop()
        (ax, ay), (bx, by) = points[first], points[last]
        length = math.hypot(bx - ax, by - ay)
        far, at = slack, None
        for i in range(first + 1, last):
            x, y = points[i]
            if length:
                away = abs((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / length
            else:
                away = math.hypot(x - ax, y - ay)
            if away > far:
                far, at = away, i
        if at is not None:
            keep.add(at)
            open_parts += [(first, at), (at, last)]
    return [points[i] for i in sorted(keep)]


def area(outline: list) -> float:
    return sum(map(signed_area, flat(outline)))


def simpler(outline: list, slack: float) -> list:
    """For names of thousands of specks: polygons without what is too small to see in a list."""
    out = []
    for contour in flat(outline):
        points = straightened([*contour, contour[0]], slack)[:-1]
        if abs(signed_area(contour)) < 4 * slack * slack or len(points) < 3:
            continue
        out += [("M", [points[0]]), *(("l", [point]) for point in points[1:]), ("z", [])]
    return out


def draw(data: bytes, title: str, text: str, axes: dict[str, float]) -> tuple[str, float]:
    """The SVG, and how far it had to shrink to stay in the box (1: not at all)."""
    # HarfBuzz reads no WOFF2, and some sources would hide what they lack behind a box glyph.
    face = hb.Face(data)
    font = hb.Font(face)
    if axes:
        font.set_variations(axes)
    buffer = hb.Buffer()
    buffer.add_str(text)
    buffer.guess_segment_properties()
    hb.shape(font, buffer)
    if any(info.codepoint == 0 for info in buffer.glyph_infos):
        raise RuntimeError(f"cannot set its own name: {text}")

    outline: list = []
    pen = hb.DrawFuncs()
    at = [0.0, 0.0]
    place = lambda x, y: (at[0] + x, at[1] + y)  # noqa: E731
    pen.set_move_to_func(lambda x, y, _: outline.append(("M", [place(x, y)])))
    pen.set_line_to_func(lambda x, y, _: outline.append(("l", [place(x, y)])))
    pen.set_quadratic_to_func(
        lambda a, b, x, y, _: outline.append(("q", [place(a, b), place(x, y)]))
    )
    pen.set_cubic_to_func(
        lambda a, b, c, d, x, y, _: outline.append(("c", [place(a, b), place(c, d), place(x, y)]))
    )
    pen.set_close_path_func(lambda _: outline.append(("z", [])))
    penx = 0.0
    for info, position in zip(buffer.glyph_infos, buffer.glyph_positions):
        at[:] = [penx + position.x_offset, position.y_offset]
        font.draw_glyph(info.codepoint, pen, None)
        penx += position.x_advance

    points = [point for _, group in outline for point in group]
    left, right = min(x for x, _ in points), max(x for x, _ in points)
    top, bottom = max(y for _, y in points), min(y for _, y in points)
    glyph = font.get_nominal_glyph(ord("H"))
    bounds = font.get_glyph_extents(glyph) if glyph else None
    capital = bounds.y_bearing if bounds else top
    # Scripts may swing far beyond their capitals.
    scale = CAPITALS / capital
    shrink = min(1, BASELINE / (top * scale), (HEIGHT - BASELINE) / max(-bottom * scale, 1e-9))
    scale *= shrink
    placed = [
        (letter, [((x - left) * scale + MARGIN, BASELINE - y * scale) for x, y in group])
        for letter, group in outline
    ]
    width = number((right - left) * scale + 2 * MARGIN, 0)
    # Exact first, then with less and less detail, until the list can afford it.
    parts = placed
    for digits, slack in [(1, 0), (0, 0.3), (0, 0.5), (0, 0.8), (0, 1.2)]:
        if slack == 0.3:
            parts = joined(placed)
        shape = path(simpler(parts, slack) if slack else parts, digits)
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {HEIGHT}">'
            f'<title>{escape(title)}</title><path d="{shape}"/></svg>\n'
        )
        if len(svg) <= MOST_BYTES:
            break
    if parts is not placed and abs(area(simpler(parts, slack)) / area(parts) - 1) > 0.1:
        raise RuntimeError("too little is left of the drawn name")
    return svg, shrink
