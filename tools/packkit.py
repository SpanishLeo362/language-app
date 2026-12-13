"""packkit: helpers for writing a Hablo lesson pack (format v1).

Contains NO book content. A pack is built by a short per-section script that
lives OUTSIDE this repository (in the Claude project's files), because the
script itself holds book extracts. See docs/MAKING-A-PACK.md and
tools/example_build.py (invented sample content only).

Usage inside a build script:

    import sys; sys.path.insert(0, "<path to repo>/tools")
    from packkit import Pack
    pk = Pack("es-l116-libro1-s1.2", lang="es", ...)
    pk.V(...); pk.P(...); pk.G(...); pk.S(...)
    pk.L(title, title_en, goal, teaches, [pk.E(...), ...])
    pk.write(sys.argv[1])          # validates, then writes the JSON

The helpers keep the exact conventions of the Section 1.1 pack:
language-scoped ids for vocab / phrases / grammar (es:v:slug, es:p:slug,
es:g:slug) so later packs reinforce the same spaced-repetition card, and
pack-scoped ids for sentences, lessons and exercises.
"""
import json
import os
import sys
from collections import Counter

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

LANGS = {
    "es": {"targetName": "Spanish", "ttsLocale": "es-ES"},
    "fr": {"targetName": "French", "ttsLocale": "fr-FR"},
}

EXERCISE_TYPES = {
    "choose", "match_pairs", "fill_blank", "word_bank", "translate",
    "listen_choose", "listen_type", "listen_fill", "read_choose",
    "speak_repeat", "speak_answer", "write_free",
}
SKILLS = {"reading", "writing", "listening", "speaking"}


class Pack:
    def __init__(self, pack_id, lang, source, unit, level="A2-B1",
                 pack_version=1, created_at=None, support="en", known_ids=()):
        """
        pack_id     e.g. "es-l116-libro1-s1.2"  (<lang>-<book>-s<section>)
        lang        "es" or "fr"
        source      dict: bookId, bookTitle, unitOfBook, section, sectionTitle,
                    pages, answerKeyPages, transcriptPages (privateUseOnly is added)
        unit        dict: order (int), title, titleEn, summary, canDo (list)
        known_ids   ids defined in EARLIER packs that this pack may reference
                    (e.g. load them with ids_from_pack()).
        """
        import datetime
        self.id = pack_id
        self.lang = lang
        meta = LANGS.get(lang, {"targetName": lang, "ttsLocale": lang})
        self.language = {"target": lang, "targetName": meta["targetName"],
                         "support": support, "ttsLocale": meta["ttsLocale"], "level": level}
        self.source = dict(source, privateUseOnly=True)
        self.unit = dict({"id": f"{pack_id}:unit"}, **unit)
        self.pack_version = pack_version
        self.created_at = created_at or datetime.date.today().isoformat()
        self.vocab, self.phrases, self.grammar, self.sentences, self.lessons = [], [], [], [], []
        self.known = set(known_ids)

    # ------------------------------------------------------------ items
    def _example(self, ex, exen, ref):
        if not ex:
            return None
        d = {self.lang_key: ex, "en": exen}
        if ref:
            d["ref"] = ref
        return d

    @property
    def lang_key(self):
        # The pack format always uses the key "es" for target-language text,
        # whatever the language (see FORMAT-NOTES.md).
        return "es"

    def V(self, slug, text, en, pos, gender=None, ex=None, exen=None, ref=None,
          note=None, tags=None, fem=None):
        d = {"id": f"{self.lang}:v:{slug}", "es": text, "en": en, "pos": pos}
        if gender: d["gender"] = gender
        if fem: d["feminine"] = fem
        if note: d["note"] = note
        e = self._example(ex, exen, ref)
        if e: d["example"] = e
        if tags: d["tags"] = tags
        self.vocab.append(d)
        return d["id"]

    def P(self, slug, kind, text, en, literal=None, note=None, ex=None, exen=None, ref=None):
        """kind: idiom | expression | collocation | connector (see schema)."""
        d = {"id": f"{self.lang}:p:{slug}", "kind": kind, "es": text, "en": en}
        if literal: d["literal"] = literal
        if note: d["note"] = note
        e = self._example(ex, exen, ref)
        if e: d["example"] = e
        self.phrases.append(d)
        return d["id"]

    def G(self, slug, title, explanation, rules=None, table=None, examples=None, ref=None, kind="grammar"):
        """examples: list of (text, en, ref) tuples or dicts. table: {"columns": [...], "rows": [[...]]}"""
        d = {"id": f"{self.lang}:g:{slug}", "kind": kind, "title": title, "explanation": explanation}
        if rules: d["rules"] = rules
        if table: d["table"] = table
        if examples:
            d["examples"] = [x if isinstance(x, dict) else
                             {k: v for k, v in zip(("es", "en", "ref"), x) if v} for x in examples]
        if ref: d["ref"] = ref
        self.grammar.append(d)
        return d["id"]

    def S(self, text, en, ref, speaker=None, ids=None):
        n = len(self.sentences) + 1
        d = {"id": f"{self.id}:s:{n:02d}", "es": text, "en": en, "ref": ref}
        if speaker: d["speaker"] = speaker
        if ids: d["itemIds"] = list(ids)
        self.sentences.append(d)
        return d["id"]

    # ------------------------------------------------------------ id lookups
    def _ids(self, kind, slugs):
        out = []
        for s in slugs:
            i = f"{self.lang}:{kind}:{s}"
            if i not in self.all_ids():
                raise AssertionError(f"unknown id {i}")
            out.append(i)
        return out

    def v(self, *slugs): return self._ids("v", slugs)
    def p(self, *slugs): return self._ids("p", slugs)
    def g(self, *slugs): return self._ids("g", slugs)

    def all_ids(self):
        return (self.known | {x["id"] for x in self.vocab} | {x["id"] for x in self.phrases}
                | {x["id"] for x in self.grammar} | {x["id"] for x in self.sentences})

    # ------------------------------------------------------------ lessons
    @staticmethod
    def E(type_, skill, ids, **kw):
        d = {"type": type_, "skill": skill, "itemIds": list(ids)}
        d.update(kw)
        return d

    def L(self, title, title_en, goal, teaches, exercises):
        n = len(self.lessons) + 1
        lid = f"{self.id}:L{n:02d}"
        for k, e in enumerate(exercises, 1):
            e["id"] = f"{lid}:e{k:02d}"
            if e["type"] == "word_bank" and "accept" not in e:
                e["accept"] = [" ".join(e["tiles"])]
        self.lessons.append({"id": lid, "order": n, "title": title, "titleEn": title_en,
                             "goal": goal, "teaches": list(teaches),
                             "xp": 10 + 2 * len(exercises), "exercises": exercises})
        return lid

    # ------------------------------------------------------------ output
    def build(self):
        return {
            "format": "lh-lessonpack", "formatVersion": 1, "packId": self.id,
            "packVersion": self.pack_version, "createdAt": self.created_at,
            "language": self.language, "source": self.source, "unit": self.unit,
            "items": {"vocab": self.vocab, "phrases": self.phrases,
                      "sentences": self.sentences, "grammar": self.grammar},
            "lessons": self.lessons,
        }

    def write(self, path):
        from validate_pack import check_pack
        pack = self.build()
        errors, warnings = check_pack(pack, extra_known=self.known)
        for w in warnings:
            print("warning:", w)
        if errors:
            raise SystemExit("PACK NOT WRITTEN:\n  " + "\n  ".join(errors))
        with open(path, "w", encoding="utf-8") as f:
            json.dump(pack, f, ensure_ascii=False, indent=1)
        print(summary(pack))
        return pack


def ids_from_pack(path):
    """Language-scoped ids (vocab/phrases/grammar) defined in an earlier pack file."""
    with open(path, encoding="utf-8") as f:
        p = json.load(f)
    it = p.get("items", {})
    return {x["id"] for k in ("vocab", "phrases", "grammar") for x in it.get(k, [])}


def summary(pack):
    it = pack["items"]
    ex = [e for l in pack["lessons"] for e in l["exercises"]]
    lines = [f'{pack["packId"]} v{pack["packVersion"]}: vocab {len(it["vocab"])}, phrases {len(it["phrases"])}, '
             f'grammar {len(it["grammar"])}, sentences {len(it["sentences"])}, lessons {len(pack["lessons"])}, exercises {len(ex)}',
             "skills: " + ", ".join(f"{k} {v}" for k, v in sorted(Counter(e["skill"] for e in ex).items())),
             "types:  " + ", ".join(f"{k} {v}" for k, v in sorted(Counter(e["type"] for e in ex).items()))]
    return "\n".join(lines)
