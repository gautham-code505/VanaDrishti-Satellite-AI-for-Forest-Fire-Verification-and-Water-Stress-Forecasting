"""Photos and voice notes from the field (ml/CONTRACT.md, "Photos and voice notes").

Checks that the bytes are what they claim to be, enforces sizes, and removes every photo's metadata (EXIF, XMP,
comments, and so GPS) before anything is stored: a photo must never carry a location.
"""

from __future__ import annotations

import struct

PHOTO_MIMES = ("image/jpeg", "image/webp")
VOICE_MIMES = ("audio/webm", "audio/ogg", "audio/mp4")
MAX_PHOTO_BYTES = 300 * 1024
MAX_VOICE_BYTES = 512 * 1024
MAX_VOICE_SECONDS = 60
MAX_PER_EVENT = 10


class AttachmentError(ValueError):
    def __init__(self, message: str, status: int = 422):
        super().__init__(message)
        self.status = status


def sniff(data: bytes) -> str | None:
    """The real type from the file signature."""
    if data[:3] == b"\xff\xd8\xff":
        return "image/jpeg"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    if data[:4] == b"\x1a\x45\xdf\xa3":
        return "audio/webm"
    if data[:4] == b"OggS":
        return "audio/ogg"
    if data[4:8] == b"ftyp":
        return "audio/mp4"
    return None


def strip_jpeg(data: bytes) -> bytes:
    """Drop APP1–APP15 (EXIF, XMP, ICC, ...) and COM segments; keep the image itself untouched."""
    if data[:2] != b"\xff\xd8":
        raise AttachmentError("Not a JPEG")
    out, i = bytearray(b"\xff\xd8"), 2
    while i < len(data):
        if data[i] != 0xFF:
            raise AttachmentError("Damaged JPEG")
        marker = data[i + 1]
        if marker == 0xFF:  # fill byte
            i += 1
            continue
        if marker == 0xD9:  # end of image
            out += data[i:i + 2]
            return bytes(out)
        if marker == 0xDA or 0xD0 <= marker <= 0xD7 or marker == 0x01:  # start of scan: the rest is image data
            out += data[i:]
            return bytes(out)
        if i + 4 > len(data):
            raise AttachmentError("Damaged JPEG")
        length = struct.unpack(">H", data[i + 2:i + 4])[0]
        segment = data[i:i + 2 + length]
        if not (0xE1 <= marker <= 0xEF or marker == 0xFE):
            out += segment
        i += 2 + length
    raise AttachmentError("Damaged JPEG")


def strip_webp(data: bytes) -> bytes:
    """Drop EXIF and XMP chunks and clear their flags in VP8X."""
    if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
        raise AttachmentError("Not a WebP")
    chunks, i = [], 12
    while i + 8 <= len(data):
        tag, size = data[i:i + 4], struct.unpack("<I", data[i + 4:i + 8])[0]
        body = data[i + 8:i + 8 + size]
        if len(body) < size:
            raise AttachmentError("Damaged WebP")
        if tag not in (b"EXIF", b"XMP "):
            if tag == b"VP8X" and body:
                body = bytes([body[0] & ~0x0C]) + body[1:]  # clear EXIF (0x08) and XMP (0x04) flags
            chunks.append(tag + struct.pack("<I", size) + body + (b"\x00" if size % 2 else b""))
        i += 8 + size + (size % 2)
    payload = b"WEBP" + b"".join(chunks)
    return b"RIFF" + struct.pack("<I", len(payload)) + payload


def check(kind: str, mime: str, data: bytes, duration: float | None) -> bytes:
    """Validate one upload; returns the bytes to store (photos with metadata removed)."""
    if kind == "PHOTO":
        if mime not in PHOTO_MIMES:
            raise AttachmentError(f"A photo must be one of {', '.join(PHOTO_MIMES)}")
        if len(data) > MAX_PHOTO_BYTES:
            raise AttachmentError("Photo is larger than 300 KB: compress it on the phone", 413)
    else:
        if mime not in VOICE_MIMES:
            raise AttachmentError(f"A voice note must be one of {', '.join(VOICE_MIMES)}")
        if duration is None or not 0 < duration <= MAX_VOICE_SECONDS:
            raise AttachmentError("A voice note needs durationSeconds, at most 60")
        if len(data) > MAX_VOICE_BYTES:
            raise AttachmentError("Voice note is larger than 512 KB", 413)
    if not data or sniff(data) != mime:
        raise AttachmentError(f"The file is not really {mime}")
    if mime == "image/jpeg":
        return strip_jpeg(data)
    if mime == "image/webp":
        return strip_webp(data)
    return data
