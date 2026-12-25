"""Choose the papers to learn from, the same number from each of the 26 fields of OpenAlex.

    uv run python training/choose_papers.py

You only need this to start again with other papers. build_data.py uses the list in
papers_used.csv. That list came from two draws, --per-field 600 --seed 7 and --per-field 1400
--seed 8, cut down to the papers that gave at least one sentence.
"""

import argparse
import csv
from pathlib import Path

import httpx2

FIELDS = range(11, 37)  # OpenAlex numbers its fields: 11 is agriculture, 36 is health professions.
FILTER = (
    "has_pmcid:true,type:article,language:en,is_retracted:false,"
    "best_oa_location.license:cc-by,publication_year:2015-2025"
)
PER_PAGE = 200


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--per-field", type=int, default=1400)
    parser.add_argument("--seed", type=int, default=8)
    parser.add_argument("--out", type=Path, default=Path(__file__).parent / "papers_chosen.csv")
    options = parser.parse_args()

    field_of: dict[str, str] = {}
    with httpx2.Client(timeout=60) as client:
        for number in FIELDS:
            for page in range(1, -(-options.per_field // PER_PAGE) + 1):
                reply = client.get(
                    "https://api.openalex.org/works",
                    params={
                        "filter": f"{FILTER},primary_topic.field.id:{number}",
                        "select": "ids,primary_topic",
                        "sample": options.per_field,
                        "seed": options.seed,
                        "per_page": PER_PAGE,
                        "page": page,
                    },
                )
                reply.raise_for_status()
                for work in reply.json()["results"]:
                    paper_id = "PMC" + work["ids"]["pmcid"].rstrip("/").split("/")[-1].lstrip("PMC")
                    field_of[paper_id] = work["primary_topic"]["field"]["display_name"]
    with options.out.open("w", encoding="utf-8", newline="") as file:
        writer = csv.writer(file)
        writer.writerow(["paper_id", "field"])
        writer.writerows(sorted(field_of.items()))
    print(f"Chose {len(field_of)} papers.")


if __name__ == "__main__":
    main()
