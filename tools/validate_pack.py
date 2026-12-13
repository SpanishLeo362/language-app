"""Check Hablo lesson-pack files before they are given to Leonidas.

    python3 tools/validate_pack.py PACK.json [EARLIER_PACK.json ...]

The first file is checked. Any further files are earlier packs of the same
language: their vocab / phrase / grammar ids may be referenced by the first.
Exit code 0 = OK, 1 = errors. Contains no book content.

Checks: the JSON Schema in schema/lessonpack.schema.json (if the `jsonschema`
package is installed: pip install jsonschema), the same checks the app makes
on import, and integrity rules (unique ids, every itemId defined, answer
index in range, one blank per ___, id prefixes match the language and pack).
"""
import json
import os
import re
import sys
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
SCHEMA = os.path.join(HERE, "..", "schema", "lessonpack.schema.json")
TYPES = {"choose", "match_pairs", "fill_blank", "word_bank", "translate", "listen_choose",
         "listen_type", "listen_fill", "read_choose", "speak_repeat", "speak_answer", "write_free"}
PACK_ID = re.compile(r"^[a-z]{2}-[a-z0-9]+(-[a-z0-9]+)*-s[0-9]+(\.[0-9]+)*$")


def schema_errors(pack):
    try:
        import jsonschema
    except ImportError:
        return [], ["jsonschema not installed: schema check skipped (pip install jsonschema)"]
    with open(SCHEMA, encoding="utf-8") as f:
        schema = json.load(f)
    v = jsonschema.Draft202012Validator(schema)
    errs = sorted(v.iter_errors(pack), key=lambda e: list(e.path))
    return [f"schema: {'/'.join(map(str, e.path)) or '(top)'}: {e.message}" for e in errs[:30]], []


def check_pack(pack, extra_known=()):
    errors, warnings = schema_errors(pack)
    err = errors.append

    # --- the app's own import checks (js/app.js validatePack)
    if pack.get("format") != "lh-lessonpack": err("format must be 'lh-lessonpack'")
    if pack.get("formatVersion") != 1: err("formatVersion must be 1")
    pid = pack.get("packId", "")
    if not pid: err("missing packId")
    elif not PACK_ID.match(pid): warnings.append(f"packId '{pid}' does not follow <lang>-<book>-s<section>")
    lang = (pack.get("language") or {}).get("target")
    if not lang: err("missing language.target")
    if not isinstance((pack.get("unit") or {}).get("order"), (int, float)): err("unit.order must be a number")
    items = pack.get("items") or {}
    if not isinstance(items.get("vocab"), list): err("items.vocab missing")
    lessons = pack.get("lessons") or []
    if not lessons: err("no lessons")
    if not (pack.get("source") or {}).get("privateUseOnly"): warnings.append("source.privateUseOnly should be true")

    # --- ids
    defined = []
    for kind, tag in (("vocab", "v"), ("phrases", "p"), ("grammar", "g")):
        for x in items.get(kind, []) or []:
            i = x.get("id", "")
            defined.append(i)
            if lang and not i.startswith(f"{lang}:{tag}:"):
                err(f"{kind} id '{i}' should start with '{lang}:{tag}:'")
    for x in items.get("sentences", []) or []:
        i = x.get("id", "")
        defined.append(i)
        if not i.startswith(f"{pid}:s:"): err(f"sentence id '{i}' should start with '{pid}:s:'")
    dup = [i for i, n in Counter(defined).items() if n > 1]
    if dup: err(f"duplicate item ids: {dup[:10]}")
    again = sorted(set(defined) & set(extra_known))
    if again:
        warnings.append(f"{len(again)} item(s) already defined in an earlier pack (the app merges them into the "
                        f"same card and keeps the first definition): {again[:8]}")
    known = set(defined) | set(extra_known)

    ex_ids = []
    for L in lessons:
        lid = L.get("id", "")
        if not lid.startswith(f"{pid}:L"): err(f"lesson id '{lid}' should start with '{pid}:L'")
        for i in L.get("teaches", []):
            if i not in known: err(f"{lid}: teaches unknown id {i}")
        if not L.get("exercises"): err(f"{lid}: no exercises")
        for e in L.get("exercises", []):
            eid = e.get("id", "?")
            ex_ids.append(eid)
            if e.get("type") not in TYPES: err(f"{eid}: unknown type {e.get('type')}")
            if not e.get("itemIds"): warnings.append(f"{eid}: no itemIds (won't feed spaced repetition)")
            for i in e.get("itemIds", []):
                if i not in known: err(f"{eid}: unknown itemId {i}")
            if "options" in e and "answer" in e and not (0 <= e["answer"] < len(e["options"])):
                err(f"{eid}: answer index out of range")
            if "options" in e and len(set(e["options"])) != len(e["options"]):
                err(f"{eid}: duplicate options")
            if "blanks" in e and e.get("text", "").count("___") != len(e["blanks"]):
                err(f"{eid}: number of ___ does not match blanks")
            if e.get("type") == "fill_blank" and "___" not in e.get("text", ""):
                err(f"{eid}: fill_blank text has no ___")
            if e.get("type") == "word_bank" and e.get("tiles") and not e.get("accept"):
                warnings.append(f"{eid}: word_bank without accept (app uses tiles joined)")
            if e.get("type") in ("listen_choose", "listen_type", "listen_fill") and not e.get("audioText"):
                err(f"{eid}: {e.get('type')} needs audioText")
    dup = [i for i, n in Counter(ex_ids).items() if n > 1]
    if dup: err(f"duplicate exercise ids: {dup[:10]}")
    return errors, warnings


def main(argv):
    if len(argv) < 2:
        print(__doc__)
        return 2
    with open(argv[1], encoding="utf-8") as f:
        pack = json.load(f)
    extra = set()
    for p in argv[2:]:
        with open(p, encoding="utf-8") as f:
            q = json.load(f)
        extra |= {x["id"] for k in ("vocab", "phrases", "grammar") for x in q.get("items", {}).get(k, [])}
    errors, warnings = check_pack(pack, extra)
    for w in warnings: print("warning:", w)
    for e in errors: print("ERROR:", e)
    sys.path.insert(0, HERE)
    from packkit import summary
    try:
        print(summary(pack))
    except Exception:
        pass
    print("RESULT:", "OK" if not errors else f"{len(errors)} error(s)")
    return 0 if not errors else 1


if __name__ == "__main__":
    sys.exit(main(sys.argv))
