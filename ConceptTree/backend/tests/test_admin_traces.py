from starlette.requests import Request

from main import get_request_context


def test_admin_traces_requires_auth(client):
    response = client.get('/api/admin/traces')
    assert response.status_code == 401


def test_admin_traces_returns_request_details(client, db, auth_headers_a):
    with db.cursor() as cursor:
        cursor.execute("UPDATE users SET role = 'admin' WHERE id = 'u_a'")
    db.commit()
    client.get('/api/admin/traces', headers=auth_headers_a)
    response = client.get('/api/admin/traces', headers=auth_headers_a)
    assert response.status_code == 200, response.text
    items = response.json()['data']['items']
    trace = next(item for item in items if item['path'] == '/api/admin/traces')
    assert trace['method'] == 'GET'
    assert trace['statusCode'] == 200
    assert trace['durationMs'] >= 0
    assert trace['requestId']
    assert trace['timestamp']
    assert trace['actorEmail'] == 'a@example.com'


def test_deep_learn_trace_uses_case_context_from_the_request_state():
    request = Request({
        'type': 'http',
        'method': 'POST',
        'path': '/api/deep-learn/sessions/session-1/initialize',
        'headers': [],
        'path_params': {'session_id': 'session-1'},
        'state': {
            'deep_learn_context': {
                'planId': 'plan-1',
                'nodeId': 'node-1',
                'sessionId': 'session-1',
            },
        },
    })

    result = get_request_context(
        request,
        '/api/deep-learn/sessions/{session_id}/initialize',
    )

    assert result['context'] == {
        'planId': 'plan-1',
        'nodeId': 'node-1',
        'sessionId': 'session-1',
    }


def test_deep_learn_create_trace_contains_full_case_context(client, db, auth_headers_a):
    with db.cursor() as cursor:
        cursor.execute(
            "INSERT INTO plans (id, user_id, title) VALUES (%s, %s, %s)",
            ('plan-trace', 'u_a', 'Trace plan'),
        )
        cursor.execute(
            "INSERT INTO nodes (id, plan_id, name) VALUES (%s, %s, %s)",
            ('node-trace', 'plan-trace', 'Trace node'),
        )
        cursor.execute("UPDATE users SET role = 'admin' WHERE id = 'u_a'")
    db.commit()

    created = client.post(
        '/api/deep-learn/sessions',
        headers=auth_headers_a,
        json={'plan_id': 'plan-trace', 'node_id': 'node-trace', 'language': 'zh-CN'},
    )
    assert created.status_code == 200, created.text
    session_id = created.json()['data']['session_id']

    response = client.get('/api/admin/traces', headers=auth_headers_a)
    trace = next(
        item for item in response.json()['data']['items']
        if item['path'] == '/api/deep-learn/sessions'
    )
    assert trace['context'] == {
        'planId': 'plan-trace',
        'nodeId': 'node-trace',
        'sessionId': session_id,
    }
