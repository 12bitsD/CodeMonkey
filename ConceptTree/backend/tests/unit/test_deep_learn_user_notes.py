from services.deep_learn.notes_repo import save_user_note


class FakeResult:
    def __init__(self, row):
        self.row = row

    def fetchone(self):
        return self.row


class FakeDb:
    def __init__(self):
        self.calls = []
        self.committed = False

    def execute(self, query, params):
        self.calls.append((query, params))
        return FakeResult(None)

    def commit(self):
        self.committed = True


def test_completion_note_is_saved_to_user_notes_with_deep_learning_link():
    db = FakeDb()
    note_id = save_user_note(
        db,
        user_id="u_1",
        plan_id="p_1",
        node_id="n_1",
        content="# 学习总结",
    )

    assert note_id.startswith("note_")
    assert db.committed is True
    query, params = db.calls[0]
    assert "INSERT INTO notes" in query
    assert params[0] == note_id
    assert params[1:4] == ("p_1", "n_1", "u_1")
    assert "/deep-learn/p_1/n_1" in params[4]
