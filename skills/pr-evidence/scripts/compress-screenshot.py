"""Print the smaller upload path. Leave the local PNG untouched."""
import sys
import tempfile
from io import BytesIO
from pathlib import Path


def upload_path(source):
    from PIL import Image

    if source.suffix.lower() != ".png":
        return source
    with Image.open(source, formats=["PNG"]) as image:
        if image.is_animated or image.mode not in ("RGB", "RGBA") or image.width * image.height > 16_000_000:
            return source
        if image.getexif() or image.info.get("icc_profile") or "gamma" in image.info:
            return source
        with source.open("rb") as png:
            if png.read(25)[24] != 8:  # PNG IHDR bit depth
                return source
        encoded = BytesIO()
        image.save(encoded, "WEBP", lossless=True, exact=True, method=3)
        if encoded.tell() >= source.stat().st_size:
            return source
        encoded.seek(0)
        with Image.open(encoded) as check:
            if check.size != image.size or check.convert("RGBA").tobytes() != image.convert("RGBA").tobytes():
                return source
        target = Path(tempfile.mkdtemp(prefix="drop-")) / source.with_suffix(".webp").name
        target.write_bytes(encoded.getvalue())
        return target


source = Path(sys.argv[1])
try:
    print(upload_path(source))
except Exception as error:
    print(f"Using the original screenshot ({error})", file=sys.stderr)
    print(source)
