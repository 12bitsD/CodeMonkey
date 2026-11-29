from __future__ import annotations

import re

_DOLLAR_TAG_RE = re.compile(r"\$[A-Za-z0-9_]*\$")


def _consume_single_quote(sql: str, i: int, current: list[str]) -> int:
    current.append("'")
    pos = i + 1
    while pos < len(sql):
        ch = sql[pos]
        current.append(ch)
        pos += 1
        if ch != "'":
            continue
        if pos < len(sql) and sql[pos] == "'":
            current.append("'")
            pos += 1
            continue
        break
    return pos


def _consume_dollar_block(
    sql: str,
    i: int,
    tag: str,
    current: list[str],
) -> int:
    end = sql.find(tag, i + len(tag))
    if end == -1:
        current.append(sql[i:])
        return len(sql)
    stop = end + len(tag)
    current.append(sql[i:stop])
    return stop


def split_sql_statements(sql: str) -> list[str]:
    statements: list[str] = []
    current: list[str] = []
    i = 0

    while i < len(sql):
        ch = sql[i]
        dollar_match = _DOLLAR_TAG_RE.match(sql, i) if ch == "$" else None
        if ch == "'":
            i = _consume_single_quote(sql, i, current)
        elif dollar_match:
            i = _consume_dollar_block(sql, i, dollar_match.group(0), current)
        elif ch == ";":
            statement = "".join(current).strip()
            if statement:
                statements.append(statement)
            current = []
            i += 1
        else:
            current.append(ch)
            i += 1

    tail = "".join(current).strip()
    if tail:
        statements.append(tail)

    return statements
