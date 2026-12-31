from fastapi.testclient import TestClient

GAP = {
    "title": "ANOVA with data from Kenya",
    "why": "Among the 5 papers analysed, 3 use ANOVA and 1 has data from Kenya.",
    "question": "Does ANOVA work as well with data from Kenya?",
    "comparison_id": 4,
    "kind": "authors",
    "proof": [
        {
            "paper_id": 1,
            "title": "Sleep",
            "quotes": [{"text": "We used ANOVA.", "page": 3, "section": "methods"}],
        }
    ],
}


def test_saves_a_gap_once_and_forgets_it(client: TestClient) -> None:
    first = client.post("/api/gaps", json=GAP)
    again = client.post("/api/gaps", json=GAP)
    other = client.post("/api/gaps", json=GAP | {"comparison_id": 5})

    assert first.status_code == 201
    assert first.json() == GAP | {"id": first.json()["id"]}
    assert again.json() == first.json()
    assert client.get("/api/gaps").json() == [other.json(), first.json()]

    assert client.delete(f"/api/gaps/{first.json()['id']}").status_code == 204
    assert client.get("/api/gaps").json() == [other.json()]


def test_refuses_a_gap_without_a_title(client: TestClient) -> None:
    assert client.post("/api/gaps", json=GAP | {"title": " "}).status_code == 422


def test_a_gap_saved_before_there_were_kinds_is_about_the_papers(client: TestClient) -> None:
    old = {name: value for name, value in GAP.items() if name != "kind"}
    assert client.post("/api/gaps", json=old).json()["kind"] == "papers"
