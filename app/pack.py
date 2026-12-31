# Puts the app together: the linked resources plus the code, written the way Android wants an APK laid out
# (files that must be read in place are stored uncompressed and start on a 4-byte boundary), and always
# byte-for-byte the same for the same input.
import sys, zipfile
base, dex, out = sys.argv[1:4]
src = zipfile.ZipFile(base)
items = [(i.filename, src.read(i.filename)) for i in src.infolist()] + [("classes.dex", open(dex, "rb").read())]
with zipfile.ZipFile(out, "w") as z:
    for name, data in sorted(items):
        info = zipfile.ZipInfo(name, date_time=(2026, 1, 1, 0, 0, 0))
        info.external_attr = 0o644 << 16
        stored = name.endswith((".arsc", ".png"))
        info.compress_type = zipfile.ZIP_STORED if stored else zipfile.ZIP_DEFLATED
        if stored:
            at = z.fp.tell() + 30 + len(name.encode())
            pad = (-at) % 4
            info.extra = b"\0" * pad            # zero padding in the header's extra field, as zipalign does
        z.writestr(info, data)
