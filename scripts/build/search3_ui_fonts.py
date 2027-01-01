"""Rebuild optional Inter subsets. Requires fonttools 4.61.1 and brotli 1.2.0."""
from pathlib import Path
import tempfile
from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from fontTools.pens.recordingPen import DecomposingRecordingPen

ASSETS = Path(__file__).resolve().parents[2] / "v2/visual-search/assets"
LATIN = ("U+0020-007E,U+00A0,U+00A9,U+00AB,U+00B0,U+00B7,U+00BB,U+2000-206F,"
         "U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD")
# Keep the entire Latin alphabet together, including the lowercase o used
# for auto-hinting. Forms, help and room names can then share one face.
FORM = ("U+0020-0021,U+0025-003A,U+003F,U+0041-005A,U+0061-007A,U+007C,"
        "U+00A0,U+00A9,U+00AB,U+00B0,U+00B7,U+00BB,U+2009,U+2013-2014,U+2026,U+203A,U+2212")
RUSSIAN = "U+0301,U+0401,U+0410-044F,U+0451,U+2116"
WEIGHTS = (400, 500, 550, 600, 650, 700, 750, 800, 850, 900)


def build(source, target):
    base = TTFont(source, recalcTimestamp=False)
    variant = instantiateVariableFont(base, {"wght": (400, 400, 900)}, inplace=False)
    variant.save(target)
    rendered = TTFont(target)
    if base.getBestCmap() != rendered.getBestCmap():
        raise ValueError("Font repertoire changed")
    verify_glyphs(base, rendered, target)


def verify_glyphs(base, rendered, target):
    codes = rendered.getBestCmap().keys()
    for weight in WEIGHTS:
        left, right = [f.getGlyphSet(location={"wght": weight}) for f in (base, rendered)]
        for code in codes:
            name, other = base.getBestCmap()[code], rendered.getBestCmap()[code]
            a, b = DecomposingRecordingPen(left), DecomposingRecordingPen(right)
            left[name].draw(a)
            right[other].draw(b)
            if a.value != b.value or abs(left[name].width - right[other].width) > .002:
                raise ValueError(f"{target.name} shape changed for {name} at {weight}")


def form_subset(source, target):
    subset.main([str(source), "--flavor=woff2", "--layout-features=kern,liga,calt,ccmp,locl,tnum",
                 "--unicodes=" + FORM, "--output-file=" + str(target)])
    base, rendered = TTFont(source), TTFont(target)
    expected = set(subset.parse_unicodes(FORM))
    if not expected.issubset(rendered.getBestCmap()):
        raise ValueError("Missing initial form glyph")
    verify_glyphs(base, rendered, target)


def russian_subset(source, target):
    subset.main([str(source), "--flavor=woff2", "--layout-features=*",
                 "--unicodes=" + RUSSIAN, "--output-file=" + str(target)])
    base, rendered = TTFont(source), TTFont(target)
    if set(subset.parse_unicodes(RUSSIAN)) != set(rendered.getBestCmap()):
        raise ValueError("Unexpected Russian glyph set")
    verify_glyphs(base, rendered, target)


def main():
    with tempfile.TemporaryDirectory() as work:
        latin = Path(work) / "latin.woff2"
        subset.main([str(ASSETS / "inter-latin.woff2"), "--flavor=woff2",
                     "--layout-features=kern,liga,calt,ccmp,locl,tnum",
                     "--unicodes=" + LATIN, "--output-file=" + str(latin)])
        for src, name in ((latin, "inter-home-v1.woff2"),
                          (ASSETS / "inter-cyrillic.woff2", "inter-home-ru-v1.woff2")):
            out = Path(work) / name
            build(src, out)
            (ASSETS / name).write_bytes(out.read_bytes())
            print(f"{name} {out.stat().st_size} bytes, verified {len(WEIGHTS)} weights")

        russian = Path(work) / "inter-first-ru-v1.woff2"
        russian_subset(ASSETS / "inter-home-ru-v1.woff2", russian)
        (ASSETS / russian.name).write_bytes(russian.read_bytes())
        print(f"{russian.name} {russian.stat().st_size} bytes, verified {len(WEIGHTS)} weights")

        form = Path(work) / "inter-form-v1.woff2"
        form_subset(ASSETS / "inter-home-v1.woff2", form)
        (ASSETS / form.name).write_bytes(form.read_bytes())
        print(f"{form.name} {form.stat().st_size} bytes, verified {len(WEIGHTS)} weights")


if __name__ == "__main__":
    main()
