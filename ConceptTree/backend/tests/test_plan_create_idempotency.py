def test_create_plan_replays_same_response_for_same_idempotency_key(client, db, auth_headers_a):
    payload = {
        "title": "Graph recovery",
        "originalInput": "Graph recovery",
        "targetNodeId": "n1",
        "nodes": [{
            "id": "n1",
            "name": "Node",
            "status": "unlearned",
            "x": 0,
            "y": 0,
            "why": None,
            "what": [],
            "mastery": [],
            "prompt": None,
            "resources": [],
            "isTarget": True,
            "domain": None,
        }],
        "edges": [],
    }
    headers = {**auth_headers_a, "Idempotency-Key": "graph-run-1"}

    first = client.post("/api/plans", json=payload, headers=headers)
    second = client.post("/api/plans", json=payload, headers=headers)

    assert first.status_code == 200, first.text
    assert second.status_code == 200, second.text
    assert first.json() == second.json()
    with db.cursor() as cursor:
        cursor.execute("SELECT COUNT(*) AS count FROM plans")
        assert cursor.fetchone()[0] == 1
        cursor.execute("SELECT COUNT(*) AS count FROM nodes")
        assert cursor.fetchone()[0] == 1
        cursor.execute("SELECT COUNT(*) AS count FROM idempotency_keys")
        assert cursor.fetchone()[0] == 1
