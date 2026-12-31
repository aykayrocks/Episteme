"""A stand-in for the websites that have free PDFs. It refuses everything a test did not add."""

import httpx2


class FakeInternet:
    def __init__(self) -> None:
        self.files: dict[str, bytes] = {}
        self.redirects: dict[str, str] = {}
        self.broken: set[str] = set()  # Websites that are down.
        self.asked: list[str] = []

    def __call__(self, request: httpx2.Request) -> httpx2.Response:
        address = str(request.url)
        self.asked.append(address)
        if request.url.host in self.broken:
            return httpx2.Response(503)
        if address in self.redirects:
            return httpx2.Response(302, headers={"Location": self.redirects[address]})
        if address in self.files:
            return httpx2.Response(200, content=self.files[address])
        return httpx2.Response(403)
