"""A stand-in for Europe PMC. It has only the abstracts that a test gives it."""

import httpx2


class FakeEuropePMC:
    def __init__(self) -> None:
        self.abstracts: dict[str, str] = {}  # By DOI.
        self.is_down = False
        self.asked: list[str] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        query = request.url.params["query"]
        self.asked.append(query)
        if self.is_down:
            raise httpx2.ReadTimeout("too slow", request=request)
        found = [
            {"doi": doi, "abstractText": text}
            for doi, text in self.abstracts.items()
            if f'DOI:"{doi.lower()}"' in query
        ]
        return httpx2.Response(200, json={"resultList": {"result": found}})
