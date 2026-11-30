from utils.observability import (
    get_request_traces,
    record_request,
    reset_observability_for_tests,
)


def test_request_traces_are_newest_first_and_filterable():
    reset_observability_for_tests()
    record_request(
        'GET', '/api/admin/notes', 200, 12.34,
        request_id='req-1', path='/api/admin/notes',
        actorId='u_1', actorEmail='user@example.com',
        event='深度学习 · 初始化', context={'planId': 'p_1', 'nodeId': 'n_1'},
    )
    record_request('POST', '/api/ai/chat', 500, 99.99, request_id='req-2', path='/api/ai/chat')

    traces = get_request_traces()
    assert [trace['requestId'] for trace in traces] == ['req-2', 'req-1']
    assert traces[0]['durationMs'] == 99.99
    assert traces[0]['statusCode'] == 500
    assert traces[1]['actorEmail'] == 'user@example.com'
    assert traces[1]['event'] == '深度学习 · 初始化'
    assert traces[1]['context']['nodeId'] == 'n_1'
    assert get_request_traces(status='error')[0]['requestId'] == 'req-2'
    assert get_request_traces(method='get')[0]['requestId'] == 'req-1'
    assert get_request_traces(query='req-1')[0]['path'] == '/api/admin/notes'


def test_request_traces_reset():
    reset_observability_for_tests()
    record_request('GET', '/health', 200, 1)
    assert get_request_traces()
    reset_observability_for_tests()
    assert get_request_traces() == []
