"""Example build script: the pattern for a real section's build script.

ALL CONTENT HERE IS INVENTED SAMPLE TEXT, not taken from any book.
Real build scripts contain book extracts, so they are kept in the Claude
project's files (lesson-packs/tools/), never in this repository.

    python3 tools/example_build.py /tmp/es-example-s0.1.json
"""
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from packkit import Pack  # noqa: E402

pk = Pack(
    "es-example-s0.1", lang="es",
    source={"bookId": "example", "bookTitle": "Example (invented)", "unitOfBook": "Unidad 0",
            "section": "0.1", "sectionTitle": "En el café", "pages": "1–2"},
    unit={"order": 0, "title": "En el café", "titleEn": "At the café",
          "summary": "Ordering a drink and saying what you would like.",
          "canDo": ["Order a drink politely", "Say what you would like with quisiera"]},
    created_at="2026-12-13",
)
V, P, G, S, L, E, v, p, g = pk.V, pk.P, pk.G, pk.S, pk.L, pk.E, pk.v, pk.p, pk.g

V("cafe", "el café", "coffee; café", "noun", "m", ex="Un café con leche, por favor.", exen="A white coffee, please.")
V("agua", "el agua", "water", "noun", "f", note="Feminine, but el agua (stressed a-).")
V("zumo", "el zumo", "juice", "noun", "m")
V("cuenta", "la cuenta", "the bill", "noun", "f")
V("quisiera", "quisiera", "I would like", "verb")
P("por-favor", "expression", "por favor", "please")
P("la-cuenta-por-favor", "expression", "la cuenta, por favor", "the bill, please")
G("quisiera", "Quisiera + noun / infinitive",
  "Quisiera is a polite way to say what you want.",
  rules=["quisiera + noun: Quisiera un café.", "quisiera + infinitive: Quisiera pagar."],
  examples=[("Quisiera un zumo de naranja.", "I'd like an orange juice.", None)])
S("Quisiera un café con leche, por favor.", "I'd like a white coffee, please.", "example", "Camarero", v("quisiera", "cafe"))

L("Pedir en el café", "Ordering at the café", "Order a drink politely.",
  v("cafe", "agua", "zumo", "cuenta", "quisiera") + p("por-favor") + g("quisiera"),
  [
   E("choose", "reading", v("zumo"), instruction="Choose the meaning.", prompt="el zumo",
     options=["juice", "water", "coffee", "the bill"], answer=0, difficulty=1),
   E("match_pairs", "reading", v("cafe", "agua", "cuenta"), instruction="Match the pairs.",
     pairs=[["el café", "coffee"], ["el agua", "water"], ["la cuenta", "the bill"]]),
   E("fill_blank", "writing", v("quisiera") + g("quisiera"), instruction="Type the missing word.",
     text="___ un café, por favor.", accept=["Quisiera"]),
   E("word_bank", "writing", v("cuenta") + p("la-cuenta-por-favor"), instruction="Build the sentence.",
     prompt="The bill, please.", tiles=["La", "cuenta,", "por", "favor."], distractors=["el", "agua"]),
   E("translate", "writing", v("quisiera", "agua"), instruction="Translate into Spanish.",
     prompt="I'd like some water.", accept=["Quisiera agua.", "Quisiera un poco de agua."]),
   E("listen_type", "listening", v("quisiera", "cafe"), instruction="Type what you hear.",
     audioText="Quisiera un café con leche.", accept=["Quisiera un café con leche."]),
   E("speak_repeat", "speaking", p("la-cuenta-por-favor"), instruction="Say it aloud.",
     prompt="La cuenta, por favor."),
   E("speak_answer", "speaking", v("quisiera"), instruction="Answer aloud.",
     prompt="¿Qué quiere tomar?", mustIncludeAny=["quisiera"], modelAnswers=["Quisiera un zumo, por favor."]),
  ])

if __name__ == "__main__":
    pk.write(sys.argv[1] if len(sys.argv) > 1 else "/tmp/es-example-s0.1.json")
