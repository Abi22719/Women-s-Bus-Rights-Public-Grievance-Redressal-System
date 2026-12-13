"""Module 14: AI-assisted repeated and similar complaint detection (Scikit-learn TF-IDF + spatial/temporal signals)."""

from __future__ import annotations

from collections import defaultdict
from datetime import datetime, timedelta, timezone
import hashlib
from sklearn.feature_extraction.text import TfidfVectorizer
from sklearn.metrics.pairwise import cosine_similarity

from app.ai.preprocess import clean_text, strip_pii_for_ai

RECURRENCE_SAFEGUARD_NOTICE = (
    "Similarity groups and recurrence alerts are decision-support signals only. "
    "Do not automatically merge, reject, or accuse any individual based on similarity alone."
)


def _as_naive_utc(value) -> datetime | None:
    if value is None:
        return None
    if isinstance(value, datetime):
        return value.replace(tzinfo=None)
    try:
        return datetime.fromisoformat(str(value).replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError:
        return None


def _iso_utc(value) -> str | None:
    dt = _as_naive_utc(value)
    return f"{dt.isoformat()}Z" if dt else None


def _norm_token(value: str | None) -> str:
    return " ".join((value or "").strip().lower().split())


def _cluster_key_for_codes(codes: list[str], prefix: str = "sim") -> str:
    ordered = sorted({str(c).strip().upper() for c in codes if c})
    digest = hashlib.sha256("|".join(ordered).encode("utf-8")).hexdigest()[:16]
    return f"{prefix}-{digest}"


def compute_text_similarity_matrix(cleaned_texts: list[str]) -> list[list[float]]:
    """Compute pairwise cosine similarity using combined word + Tamil/English char_wb TF-IDF."""
    n = len(cleaned_texts)
    if n == 0:
        return []
    if n == 1:
        return [[1.0]]

    # Filter edge case where all cleaned strings are empty
    if not any(t.strip() for t in cleaned_texts):
        return [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]

    word_vec = TfidfVectorizer(
        ngram_range=(1, 2),
        sublinear_tf=True,
        token_pattern=r"(?u)[\w\u0B80-\u0BFF]{2,}",
    )
    char_vec = TfidfVectorizer(
        analyzer="char_wb",
        ngram_range=(3, 5),
        sublinear_tf=True,
    )
    try:
        w_mat = word_vec.fit_transform(cleaned_texts)
        c_mat = char_vec.fit_transform(cleaned_texts)
        sim_w = cosine_similarity(w_mat)
        sim_c = cosine_similarity(c_mat)
        combined = (0.55 * sim_w) + (0.45 * sim_c)
        return [[round(float(combined[i][j]), 4) for j in range(n)] for i in range(n)]
    except ValueError:
        return [[1.0 if i == j else 0.0 for j in range(n)] for i in range(n)]


def _sanitize_member_record(row: dict) -> dict:
    """Return strictly non-PII complaint fields for authorized admin similarity review."""
    raw_desc = strip_pii_for_ai(row.get("description") or "")
    snippet = " ".join(raw_desc.split())[:160]
    if len(raw_desc.split()) > 0 and len(" ".join(raw_desc.split())) > 160:
        snippet = snippet.rstrip(" ,.;:") + "..."
    return {
        "tracking_code": row.get("tracking_code"),
        "route_number": row.get("route_number") or "-",
        "district": row.get("district") or "Unspecified",
        "town_area": row.get("town_area") or "-",
        "boarding_stop": row.get("boarding_stop") or "-",
        "category": row.get("category") or "other_bus_issue",
        "status": row.get("status") or "submitted",
        "priority": row.get("priority") or "medium",
        "incident_time": _iso_utc(row.get("incident_time") or row.get("created_at")),
        "created_at": _iso_utc(row.get("created_at")),
        "description_excerpt": snippet,
    }


def detect_repeated_complaints(
    complaints: list[dict],
    reviews_by_key: dict[str, dict] | None = None,
    similarity_threshold: float = 0.55,
    window_days: int = 14,
    now_utc: datetime | None = None,
) -> dict:
    """Detect similar complaint groups, repeated routes, frequent bus stops, district groups, and alerts."""
    threshold = max(0.20, min(0.95, float(similarity_threshold)))
    win_days = max(1, min(90, int(window_days)))
    ref_now = (now_utc or datetime.now(timezone.utc)).replace(tzinfo=None)
    window_cutoff = ref_now - timedelta(days=win_days)
    reviews = reviews_by_key or {}

    valid_rows = [r for r in complaints if r.get("tracking_code")]
    n = len(valid_rows)

    cleaned_corpus = [
        clean_text(
            f"{r.get('description') or ''} {r.get('boarding_stop') or ''} {r.get('route_number') or ''}"
        )
        for r in valid_rows
    ]
    sim_matrix = compute_text_similarity_matrix(cleaned_corpus)

    # Adjacency list for similarity clustering within configured time window
    adj: dict[int, list[tuple[int, float, dict]]] = defaultdict(list)
    for i in range(n):
        for j in range(i + 1, n):
            ri, rj = valid_rows[i], valid_rows[j]
            dt_i = _as_naive_utc(ri.get("incident_time") or ri.get("created_at"))
            dt_j = _as_naive_utc(rj.get("incident_time") or rj.get("created_at"))
            if dt_i and dt_j and abs((dt_i - dt_j).total_seconds()) > win_days * 86400:
                continue

            text_sim = sim_matrix[i][j]
            same_route = bool(
                _norm_token(ri.get("route_number"))
                and _norm_token(ri.get("route_number")) == _norm_token(rj.get("route_number"))
            )
            same_stop = bool(
                _norm_token(ri.get("boarding_stop"))
                and _norm_token(ri.get("boarding_stop")) == _norm_token(rj.get("boarding_stop"))
            )
            same_district = bool(
                _norm_token(ri.get("district"))
                and _norm_token(ri.get("district")) == _norm_token(rj.get("district"))
            )
            same_category = (ri.get("category") or "") == (rj.get("category") or "")

            days_apart = abs((dt_i - dt_j).total_seconds()) / 86400.0 if (dt_i and dt_j) else 0.0
            temporal_score = max(0.0, 1.0 - (days_apart / float(win_days)))

            bonus = 0.0
            if same_route:
                bonus += 0.16
            if same_stop and same_district:
                bonus += 0.14
            elif same_district:
                bonus += 0.05
            if same_category:
                bonus += 0.05

            composite = round(min(0.99, (0.78 * text_sim) + bonus + (0.06 * temporal_score)), 3)
            if composite >= threshold:
                signals = {
                    "text_similarity": round(text_sim, 3),
                    "same_route": same_route,
                    "same_stop": same_stop,
                    "same_district": same_district,
                    "days_apart": round(days_apart, 1),
                }
                adj[i].append((j, composite, signals))
                adj[j].append((i, composite, signals))

    visited = set()
    similar_groups = []
    for idx in range(n):
        if idx in visited or idx not in adj:
            continue
        comp_nodes = []
        edge_scores = []
        match_reasons = set()
        queue = [idx]
        visited.add(idx)
        while queue:
            cur = queue.pop(0)
            comp_nodes.append(cur)
            for nb, score, signals in adj[cur]:
                edge_scores.append(score)
                if signals["text_similarity"] >= 0.45:
                    match_reasons.add("text_similarity")
                if signals["same_route"]:
                    match_reasons.add("same_route")
                if signals["same_stop"]:
                    match_reasons.add("same_stop")
                if signals["same_district"]:
                    match_reasons.add("same_district")
                if nb not in visited:
                    visited.add(nb)
                    queue.append(nb)

        if len(comp_nodes) >= 2:
            members = [valid_rows[k] for k in comp_nodes]
            codes = sorted([m["tracking_code"] for m in members])
            ckey = _cluster_key_for_codes(codes, prefix="sim")
            rev = reviews.get(ckey) or {}
            avg_sim = round(sum(edge_scores) / max(1, len(edge_scores)), 3)
            dts = [
                _as_naive_utc(m.get("incident_time") or m.get("created_at"))
                for m in members
                if _as_naive_utc(m.get("incident_time") or m.get("created_at")) is not None
            ]
            span_days = round((max(dts) - min(dts)).total_seconds() / 86400.0, 1) if len(dts) >= 2 else 0.0
            similar_groups.append(
                {
                    "cluster_key": ckey,
                    "cluster_type": "similarity",
                    "complaint_codes": codes,
                    "complaint_count": len(members),
                    "similarity_score": avg_sim,
                    "match_signals": sorted(match_reasons),
                    "routes": sorted({m.get("route_number") or "-" for m in members}),
                    "districts": sorted({m.get("district") or "Unspecified" for m in members}),
                    "bus_stops": sorted({m.get("boarding_stop") or "-" for m in members}),
                    "window_span_days": span_days,
                    "human_decision": rev.get("decision") or "pending",
                    "review_notes": rev.get("review_notes") or "",
                    "reviewer_name": rev.get("reviewer_name"),
                    "reviewed_at": _iso_utc(rev.get("reviewed_at")),
                    "complaints": [_sanitize_member_record(m) for m in members],
                }
            )

    similar_groups.sort(key=lambda g: (g["complaint_count"], g["similarity_score"]), reverse=True)

    # Aggregations: Repeated routes, frequent bus stops, districts, and monthly recurrence trends
    route_buckets = defaultdict(list)
    stop_buckets = defaultdict(list)
    district_buckets = defaultdict(list)
    month_buckets = defaultdict(list)

    for r in valid_rows:
        rt = (r.get("route_number") or "").strip().upper() or "-"
        dist = (r.get("district") or "").strip() or "Unspecified"
        stop = (r.get("boarding_stop") or "").strip() or "-"
        route_buckets[(rt, dist)].append(r)
        stop_buckets[(dist, stop)].append(r)
        district_buckets[dist].append(r)
        dt = _as_naive_utc(r.get("incident_time") or r.get("created_at"))
        if dt:
            month_buckets[dt.strftime("%Y-%m")].append(r)

    repeated_routes = []
    for (rt, dist), items in route_buckets.items():
        if len(items) < 2 and not any(
            (_as_naive_utc(i.get("incident_time") or i.get("created_at")) or ref_now) >= window_cutoff
            for i in items
        ):
            continue
        in_win = sum(
            1
            for i in items
            if (_as_naive_utc(i.get("incident_time") or i.get("created_at")) or datetime.min) >= window_cutoff
        )
        if len(items) >= 2:
            repeated_routes.append(
                {
                    "route_number": rt,
                    "district": dist,
                    "total_reports": len(items),
                    "window_reports": in_win,
                    "stops_affected": len({(i.get("boarding_stop") or "-").strip().lower() for i in items}),
                    "categories": sorted({i.get("category") or "other_bus_issue" for i in items}),
                    "latest_incident": _iso_utc(
                        max(
                            (
                                _as_naive_utc(i.get("incident_time") or i.get("created_at")) or datetime.min
                                for i in items
                            ),
                            default=None,
                        )
                    ),
                    "tracking_codes": [i["tracking_code"] for i in items],
                }
            )
    repeated_routes.sort(key=lambda x: (x["window_reports"], x["total_reports"]), reverse=True)

    frequent_bus_stops = []
    for (dist, stop), items in stop_buckets.items():
        if len(items) >= 2:
            in_win = sum(
                1
                for i in items
                if (_as_naive_utc(i.get("incident_time") or i.get("created_at")) or datetime.min) >= window_cutoff
            )
            frequent_bus_stops.append(
                {
                    "boarding_stop": stop,
                    "district": dist,
                    "total_reports": len(items),
                    "window_reports": in_win,
                    "routes_affected": sorted({(i.get("route_number") or "-").strip() for i in items}),
                    "categories": sorted({i.get("category") or "other_bus_issue" for i in items}),
                    "tracking_codes": [i["tracking_code"] for i in items],
                }
            )
    frequent_bus_stops.sort(key=lambda x: (x["window_reports"], x["total_reports"]), reverse=True)

    by_district_recurrence = []
    recurring_route_keys = {(rr["route_number"], rr["district"]) for rr in repeated_routes}
    recurring_stop_keys = {(fs["district"], fs["boarding_stop"]) for fs in frequent_bus_stops}
    for dist, items in district_buckets.items():
        in_win = sum(
            1
            for i in items
            if (_as_naive_utc(i.get("incident_time") or i.get("created_at")) or datetime.min) >= window_cutoff
        )
        rep_rt_cnt = sum(1 for (rt, d) in recurring_route_keys if d == dist)
        rep_st_cnt = sum(1 for (d, _st) in recurring_stop_keys if d == dist)
        by_district_recurrence.append(
            {
                "district": dist,
                "total_complaints": len(items),
                "window_complaints": in_win,
                "repeated_route_count": rep_rt_cnt,
                "frequent_stop_count": rep_st_cnt,
            }
        )
    by_district_recurrence.sort(key=lambda x: (x["repeated_route_count"], x["total_complaints"]), reverse=True)

    monthly_trends = []
    for mkey in sorted(month_buckets.keys()):
        items = month_buckets[mkey]
        recurring_count = sum(
            1
            for i in items
            if (
                ((i.get("route_number") or "").strip().upper() or "-", (i.get("district") or "").strip() or "Unspecified")
                in recurring_route_keys
                or ((i.get("district") or "").strip() or "Unspecified", (i.get("boarding_stop") or "").strip() or "-")
                in recurring_stop_keys
            )
        )
        pct = round((recurring_count / len(items)) * 100.0, 1) if items else 0.0
        monthly_trends.append(
            {
                "month": mkey,
                "total_complaints": len(items),
                "recurring_complaints": recurring_count,
                "recurrence_rate_pct": pct,
            }
        )

    # Pattern Alerts for Human Review
    review_alerts = []
    for grp in similar_groups:
        if grp["human_decision"] == "separated_unrelated":
            continue
        if grp["complaint_count"] >= 2 and grp["similarity_score"] >= threshold:
            review_alerts.append(
                {
                    "alert_id": f"alert-{grp['cluster_key']}",
                    "alert_type": "SIMILAR_CLUSTER",
                    "severity": "high" if grp["complaint_count"] >= 3 or grp["similarity_score"] >= 0.72 else "medium",
                    "title": f"{grp['complaint_count']} similar complaints on {', '.join(grp['routes'])}",
                    "summary": (
                        f"Text + route/stop similarity score {round(grp['similarity_score'] * 100)}% "
                        f"within {grp['window_span_days']} day(s). Requires human confirmation."
                    ),
                    "cluster_key": grp["cluster_key"],
                    "tracking_codes": grp["complaint_codes"],
                    "human_decision": grp["human_decision"],
                }
            )
    for rr in repeated_routes:
        if rr["window_reports"] >= 3:
            review_alerts.append(
                {
                    "alert_id": f"route-{rr['route_number']}-{rr['district']}",
                    "alert_type": "ROUTE_RECURRENCE_SPIKE",
                    "severity": "high",
                    "title": f"Route {rr['route_number']} ({rr['district']}): {rr['window_reports']} reports in {win_days}d",
                    "summary": f"{rr['total_reports']} cumulative reports across {rr['stops_affected']} bus stop(s).",
                    "cluster_key": _cluster_key_for_codes(rr["tracking_codes"], prefix="route"),
                    "tracking_codes": rr["tracking_codes"],
                    "human_decision": "pending",
                }
            )
    for fs in frequent_bus_stops:
        if fs["window_reports"] >= 2:
            review_alerts.append(
                {
                    "alert_id": f"stop-{fs['district']}-{fs['boarding_stop']}",
                    "alert_type": "BUS_STOP_HOTSPOT",
                    "severity": "medium" if fs["window_reports"] == 2 else "high",
                    "title": f"Stop hotspot: {fs['boarding_stop']} ({fs['district']})",
                    "summary": f"{fs['window_reports']} report(s) within {win_days} day(s) involving routes {', '.join(fs['routes_affected'])}.",
                    "cluster_key": _cluster_key_for_codes(fs["tracking_codes"], prefix="stop"),
                    "tracking_codes": fs["tracking_codes"],
                    "human_decision": "pending",
                }
            )

    return {
        "threshold": threshold,
        "window_days": win_days,
        "safeguard_notice": RECURRENCE_SAFEGUARD_NOTICE,
        "summary": {
            "total_analyzed": n,
            "similar_groups_count": len(similar_groups),
            "pending_review_groups": sum(1 for g in similar_groups if g["human_decision"] == "pending"),
            "repeated_routes_count": len(repeated_routes),
            "frequent_stops_count": len(frequent_bus_stops),
            "alerts_count": len(review_alerts),
        },
        "similar_groups": similar_groups,
        "repeated_routes": repeated_routes,
        "frequent_bus_stops": frequent_bus_stops,
        "by_district_recurrence": by_district_recurrence,
        "monthly_trends": monthly_trends,
        "review_alerts": review_alerts,
    }
