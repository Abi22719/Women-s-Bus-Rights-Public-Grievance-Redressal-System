"""Transactional unique Complaint ID generator (WBR-YYYY-XXXXXX) with non-reuse guarantee."""

from datetime import datetime, timezone
import re

COMPLAINT_ID_PATTERN = re.compile(r"^WBR-\d{4}-\d{6}$")
START_SEQUENCE = 100000


def format_complaint_id(year: int, sequence: int) -> str:
    """Format a complaint identifier strictly as WBR-YYYY-XXXXXX."""
    return f"WBR-{int(year):04d}-{int(sequence):06d}"


def is_valid_complaint_id_format(complaint_id: str) -> bool:
    """Return True when complaint_id matches WBR-YYYY-XXXXXX."""
    return bool(complaint_id and COMPLAINT_ID_PATTERN.match(complaint_id.strip().upper()))


def allocate_next_complaint_id(
    cursor,
    seq_year: int | None = None,
    reporter_user_id: int | None = None,
) -> tuple[str, int, int]:
    """Allocate the next unique, non-reusable WBR-YYYY-XXXXXX code inside an active transaction."""
    target_year = int(seq_year or datetime.now(timezone.utc).year)

    cursor.execute(
        "SELECT last_seq FROM complaint_id_counters WHERE seq_year = %s FOR UPDATE",
        (target_year,),
    )
    counter_row = cursor.fetchone()
    if counter_row is None:
        cursor.execute(
            "INSERT IGNORE INTO complaint_id_counters (seq_year, last_seq) VALUES (%s, %s)",
            (target_year, START_SEQUENCE),
        )
        cursor.execute(
            "SELECT last_seq FROM complaint_id_counters WHERE seq_year = %s FOR UPDATE",
            (target_year,),
        )
        counter_row = cursor.fetchone() or {"last_seq": START_SEQUENCE}

    next_seq = max(int(counter_row.get("last_seq") or START_SEQUENCE) + 1, START_SEQUENCE + 1)

    while True:
        candidate = format_complaint_id(target_year, next_seq)
        cursor.execute(
            "SELECT 1 AS hit FROM complaint_id_registry WHERE complaint_id_code = %s LIMIT 1",
            (candidate,),
        )
        in_registry = cursor.fetchone()
        cursor.execute(
            "SELECT 1 AS hit FROM complaints WHERE tracking_code = %s LIMIT 1",
            (candidate,),
        )
        in_complaints = cursor.fetchone()
        if not in_registry and not in_complaints:
            break
        next_seq += 1

    cursor.execute(
        "UPDATE complaint_id_counters SET last_seq = %s WHERE seq_year = %s",
        (next_seq, target_year),
    )
    cursor.execute(
        "INSERT INTO complaint_id_registry (complaint_id_code, seq_year, seq_number, reporter_user_id) "
        "VALUES (%s, %s, %s, %s)",
        (candidate, target_year, next_seq, reporter_user_id),
    )
    registry_id = int(cursor.lastrowid)
    return candidate, next_seq, registry_id
