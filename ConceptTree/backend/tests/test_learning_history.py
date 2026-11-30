from database import DbSession
from services.learning_history import get_learning_history


def _session(connection):
    return DbSession(connection, lambda _connection: None)


def _create_plan(session, plan_id="p1", user_id="u_a"):
    session.execute(
        "INSERT INTO plans (id, user_id, title) VALUES (?, ?, ?)",
        (plan_id, user_id, "Learning history"),
    )
    node_ids = ("n1", "n2") if plan_id == "p1" else (f"{plan_id}_n1", f"{plan_id}_n2")
    for node_id in node_ids:
        session.execute(
            "INSERT INTO nodes (id, plan_id, name) VALUES (?, ?, ?)",
            (node_id, plan_id, node_id),
        )


class TestGetLearningHistory:
    def test_returns_empty_history_for_new_user(self, db):
        history = get_learning_history(user_id="u_a", plan_id="nonexistent", db=_session(db))

        assert history["last_node"] is None
        assert history["last_session"] is None
        assert history["learned_nodes"] == []
        assert history["skipped_nodes"] == []

    def test_returns_last_learned_node(self, db):
        session = _session(db)
        _create_plan(session)
        session.execute(
            "INSERT INTO learning_sessions (id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ["s1", "u_a", "p1", "n1", "矩阵乘法", "learned"],
        )
        session.commit()

        history = get_learning_history(user_id="u_a", plan_id="p1", db=session)

        assert history["last_node"] == "矩阵乘法"
        assert "n1" in history["learned_nodes"]

    def test_distinguishes_learned_and_skipped(self, db):
        session = _session(db)
        _create_plan(session)
        session.execute(
            "INSERT INTO learning_sessions (id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ["s1", "u_a", "p1", "n1", "节点1", "learned"],
        )
        session.execute(
            "INSERT INTO learning_sessions (id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ["s2", "u_a", "p1", "n2", "节点2", "skipped"],
        )
        session.commit()

        history = get_learning_history(user_id="u_a", plan_id="p1", db=session)

        assert "n1" in history["learned_nodes"]
        assert "n2" in history["skipped_nodes"]
        assert "n2" not in history["learned_nodes"]

    def test_deduplicates_repeated_actions(self, db):
        session = _session(db)
        _create_plan(session)
        for session_id in ("s1", "s2"):
            session.execute(
                "INSERT INTO learning_sessions (id, user_id, plan_id, node_id, node_name, action) "
                "VALUES (?, ?, ?, ?, ?, ?)",
                [session_id, "u_a", "p1", "n1", "节点1", "learned"],
            )
        session.commit()

        history = get_learning_history(user_id="u_a", plan_id="p1", db=session)

        assert history["learned_nodes"].count("n1") == 1

    def test_isolated_by_user_and_plan(self, db):
        session = _session(db)
        _create_plan(session)
        session.execute(
            "INSERT INTO learning_sessions (id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ["s1", "u_a", "p1", "n1", "节点1", "learned"],
        )
        _create_plan(session, plan_id="p2", user_id="u_b")
        session.execute(
            "INSERT INTO learning_sessions (id, user_id, plan_id, node_id, node_name, action) "
            "VALUES (?, ?, ?, ?, ?, ?)",
            ["s2", "u_b", "p2", "p2_n2", "节点2", "learned"],
        )
        session.commit()

        history = get_learning_history(user_id="u_a", plan_id="p1", db=session)

        assert history["learned_nodes"] == ["n1"]
        assert "n2" not in history["learned_nodes"]
