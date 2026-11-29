"""Build RTFM-EV's MCO Advanced text models from a HDDen/meshcore-open checkout.

    python scripts/build_mco_text_models.py <checkout>

Writes ``app/mcotxt_models.py`` (the seven frozen MCOtxt v1 tables, checked
against their upstream wire hash) and ``app/mcmp_model_en_ru.bin`` (the MCMP
v2/v3 language model, repacked so it loads without a large JSON parse).
Both are MIT licensed, see ``docs/sources-of-truth.md``.
"""

from __future__ import annotations

import hashlib
import json
import re
import sys
import zlib
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
LANGUAGES = ("en", "ru", "fr", "de", "it", "uk", "be")


def _ints(source: str, name: str) -> list[int]:
    body = re.search(rf"{name} = <int>\[(.*?)\];", source, re.S)
    assert body, name
    return [int(tok, 0) for tok in re.findall(r"0x[0-9A-Fa-f]+|\d+", body.group(1))]


def wire_hash(language: str, language_id: int, model: dict) -> str:
    """Upstream's canonical-JSON SHA-256 of one table set."""
    symbols = model["primary"] + model["extension"]
    doc = {
        "codecVersion": 1,
        "language": language,
        "languageId": language_id,
        "primarySymbols": model["primary"],
        "extensionSymbols": model["extension"],
        "startTop4Indexes": model["start"],
        "punctStartTop4Indexes": model["punct_start"],
        "top4Indexes": model["top4"],
        "uppercaseMap": [
            {"lowercaseSymbolIndex": symbols.index(low), "uppercaseCodepoint": up}
            for up, low in sorted(model["upper"].items())
        ],
    }
    text = json.dumps(doc, sort_keys=True, separators=(",", ":"), ensure_ascii=False)
    return hashlib.sha256(text.encode()).hexdigest()


def build_mcotxt(checkout: Path) -> None:
    out = [
        '"""MCOtxt v1 language tables, generation 0. Generated: do not edit.',
        "",
        "Built by ``scripts/build_mco_text_models.py`` from HDDen/meshcore-open",
        "``lib/MCOtxt/models/generated/v1`` (MIT License, Copyright (c) 2025 zjs81).",
        "The tables are frozen upstream; ``WIRE_HASH`` is checked by the tests.",
        '"""',
        "",
        "# fmt: off",
        "MODELS: dict[str, dict] = {",
    ]
    for language_id, lang in enumerate(LANGUAGES):
        source = (checkout / "lib/MCOtxt/models/generated/v1" / f"model_{lang}.dart").read_text(
            "utf-8"
        )
        cap = lang.capitalize()
        upper_body = re.search(
            rf"mcotxt{cap}UppercaseToLowercase = <int, int>\{{(.*?)\}};", source, re.S
        )
        assert upper_body
        model = {
            "primary": _ints(source, f"mcotxt{cap}PrimarySymbols"),
            "extension": _ints(source, f"mcotxt{cap}ExtensionSymbols"),
            "start": _ints(source, f"mcotxt{cap}StartTop4Indexes"),
            "punct_start": _ints(source, f"mcotxt{cap}PunctStartTop4Indexes"),
            "top4": _ints(source, f"mcotxt{cap}Top4Indexes"),
            "upper": {
                int(up, 16): int(low, 16)
                for up, low in re.findall(
                    r"(0x[0-9A-Fa-f]+): (0x[0-9A-Fa-f]+),", upper_body.group(1)
                )
            },
        }
        expected = re.search(rf"mcotxt{cap}WireHash = '([0-9a-f]{{64}})'", source)
        assert expected and wire_hash(lang, language_id, model) == expected.group(1), lang
        out.append(f'    "{lang}": {{')
        out.append(f'        "id": {language_id},')
        out.append(f'        "hash": "{expected.group(1)}",')
        for key in ("primary", "extension"):
            text = "".join(chr(cp) for cp in model[key])
            out.append(f'        "{key}": {json.dumps(text)},')
        for key in ("start", "punct_start"):
            out.append(f'        "{key}": {tuple(model[key])},')
        out.append('        "top4": (')
        for i in range(0, len(model["top4"]), 24):
            out.append("            " + ", ".join(str(v) for v in model["top4"][i : i + 24]) + ",")
        out.append("        ),")
        uppers = "".join(chr(up) for up in model["upper"])
        lowers = "".join(chr(low) for low in model["upper"].values())
        out.append(f'        "upper": ({json.dumps(uppers)}, {json.dumps(lowers)}),')
        out.append("    },")
    out += ["}", "# fmt: on", ""]
    (ROOT / "app/mcotxt_models.py").write_bytes("\n".join(out).encode())


def _varint(value: int) -> bytes:
    out = bytearray()
    while True:
        byte = value & 0x7F
        value >>= 7
        out.append(byte | (0x80 if value else 0))
        if not value:
            return bytes(out)


def build_mcmp(checkout: Path) -> None:
    raw = (checkout / "assets/models/model-en-ru.json").read_bytes()
    model = json.loads(raw)
    vocab = list(model["v"])
    for symbol in ("\x03", "\x04"):
        if symbol not in vocab:
            vocab.append(symbol)
    # Dart sorts by UTF-16 code unit, which differs from code point order.
    vocab.sort(key=lambda s: s.encode("utf-16-be"))
    assert all(len(s) == 1 for s in vocab)
    index = {s: i for i, s in enumerate(vocab)}
    blob = bytearray(hashlib.sha256(raw).digest())
    blob += _varint(model["o"])
    text = "".join(vocab).encode()
    blob += _varint(len(text)) + text
    for table in model["c"]:
        blob += _varint(len(table))
        for ctx, counts in table.items():
            entry = b"".join(
                _varint(index[sym]) + _varint(int(count))
                for sym, count in counts.items()
                if sym in index
            )
            assert all(sym in index for sym in counts)
            ctx_bytes = ctx.encode()
            blob += _varint(len(ctx_bytes)) + ctx_bytes + _varint(len(entry)) + entry
    packed = zlib.compress(bytes(blob), 9)
    (ROOT / "app/mcmp_model_en_ru.bin").write_bytes(packed)
    print(f"mcmp model: {len(raw)} -> {len(packed)} bytes, {len(vocab)} symbols")


if __name__ == "__main__":
    build_mcotxt(Path(sys.argv[1]))
    build_mcmp(Path(sys.argv[1]))
