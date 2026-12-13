"""Module 15: Anonymized Route Analytics, District Drill-Down, Map Aggregation, and CSV Export APIs."""

from __future__ import annotations

from collections import defaultdict
import csv
from datetime import datetime
import io
from flask import Blueprint, Response, request
from app.common.responses import success_response
from app.database import query_all
from app.errors import ValidationError

analytics_bp = Blueprint("analytics", __name__, url_prefix="/api/v1/analytics")

# Reference district centroids (approximate city/town centers for anonymized map aggregation only)
DISTRICT_CENTROIDS = {
    "ariyalur": (11.1401, 79.0786),
    "chengalpattu": (12.6921, 79.9760),
    "chennai": (13.0827, 80.2707),
    "coimbatore": (11.0168, 76.9558),
    "cuddalore": (11.7480, 79.7714),
    "dharmapuri": (12.1211, 78.1582),
    "dindigul": (10.3673, 77.9803),
    "erode": (11.3410, 77.7172),
    "kallakurichi": (11.7384, 78.9639),
    "kancheepuram": (12.8342, 79.7036),
    "kanyakumari": (8.0883, 77.5385),
    "karur": (10.9601, 78.0766),
    "krishnagiri": (12.5186, 78.2137),
    "madurai": (9.9252, 78.1198),
    "mayiladuthurai": (11.1035, 79.6550),
    "nagapattinam": (10.7672, 79.8449),
    "namakkal": (11.2189, 78.1674),
    "nilgiris": (11.4102, 76.6950),
    "perambalur": (11.2342, 78.8807),
    "pudukkottai": (10.3833, 78.8001),
    "ramanathapuram": (9.3639, 78.8395),
    "ranipet": (12.9277, 79.3193),
    "salem": (11.6643, 78.1460),
    "sivaganga": (9.8433, 78.4809),
    "tenkasi": (8.9591, 77.3152),
    "thanjavur": (10.7870, 79.1378),
    "theni": (10.0104, 77.4768),
    "thoothukudi": (8.7642, 78.1348),
    "tiruchirappalli": (10.7905, 78.7047),
    "tirunelveli": (8.7139, 77.7567),
    "tirupathur": (12.4950, 78.5678),
    "tiruppur": (11.1085, 77.3411),
    "tiruvallur": (13.1438, 79.9089),
    "tiruvannamalai": (12.2253, 79.0747),
    "tiruvarur": (10.7725, 79.6368),
    "vellore": (12.9165, 79.1325),
    "viluppuram": (11.9401, 79.4861),
    "virudhunagar": (9.5680, 77.9624),
}

PRIVACY_NOTICE = (
    "All analytics and map overlays are anonymized aggregates grouped by district, locality, or bus-stop hub. "
    "Exact private passenger coordinates, contact details, and evidence are omitted, and no synthetic route geometry "
    "or schedules are fabricated."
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


def _parse_date_param(raw: str | None, field: str, end_of_day: bool = False) -> datetime | None:
    val = (raw or "").strip()
    if not val:
        return None
    for fmt in ("%Y-%m-%d", "%Y-%m-%dT%H:%M:%S"):
        try:
            dt = datetime.strptime(val[:19], fmt)
            if end_of_day and len(val) == 10:
                return dt.replace(hour=23, minute=59, second=59)
            return dt
        except ValueError:
            continue
    raise ValidationError(f"Invalid {field} date format. Use YYYY-MM-DD.", details={"field": field})


def _coarsen_coord(lat, lng, district: str) -> tuple[float | None, float | None]:
    """Round coordinates to ~1.1km precision or fall back to district centroid; never expose exact point."""
    if lat is not None and lng is not None:
        try:
            return round(float(lat), 2), round(float(lng), 2)
        except (TypeError, ValueError):
            pass
    centroid = DISTRICT_CENTROIDS.get((district or "").strip().lower())
    return centroid if centroid else (None, None)


def _filter_rows(rows: list[dict], params: dict) -> list[dict]:
    district_f = (params.get("district") or "").strip().lower()
    town_f = (params.get("town_area") or "").strip().lower()
    route_f = (params.get("route_number") or "").strip().lower()
    cat_f = (params.get("category") or "").strip().lower()
    status_f = (params.get("status") or "").strip().lower()
    dt_from = params.get("dt_from")
    dt_to = params.get("dt_to")

    out = []
    for r in rows:
        if not r.get("tracking_code"):
            continue
        if district_f and (r.get("district") or "").strip().lower() != district_f:
            continue
        if town_f and town_f not in (r.get("town_area") or "").strip().lower():
            continue
        if route_f and route_f not in (r.get("route_number") or "").strip().lower():
            continue
        if cat_f and (r.get("category") or "").strip().lower() != cat_f:
            continue
        if status_f and (r.get("status") or "").strip().lower() != status_f:
            continue

        row_dt = _as_naive_utc(r.get("incident_time") or r.get("created_at"))
        if dt_from and row_dt and row_dt < dt_from:
            continue
        if dt_to and row_dt and row_dt > dt_to:
            continue
        out.append(r)
    return out


def _build_analytics_payload(all_rows: list[dict], stops_rows: list[dict], filter_params: dict) -> dict:
    filtered = _filter_rows(all_rows, filter_params)
    resolved_statuses = {"resolved", "closed"}

    total = len(filtered)
    resolved_total = sum(1 for r in filtered if (r.get("status") or "").lower() in resolved_statuses)

    by_cat = defaultdict(int)
    by_status = defaultdict(int)
    by_dist = defaultdict(lambda: {"count": 0, "resolved_count": 0})
    by_route = defaultdict(lambda: {"count": 0, "resolved_count": 0, "districts": set(), "stops": defaultdict(int)})
    by_month = defaultdict(lambda: {"total": 0, "resolved": 0})
    locality_map = defaultdict(lambda: {"count": 0, "resolved_count": 0, "routes": set()})
    stop_map = defaultdict(lambda: {"count": 0, "routes": set(), "lat": None, "lng": None})

    # Pre-index reference bus stops (by district + lower name) for safe locality coordinates
    ref_stop_coords = {}
    for st in stops_rows:
        key = ((st.get("district") or "").strip().lower(), (st.get("stop_name") or "").strip().lower())
        if st.get("latitude") is not None and st.get("longitude") is not None:
            ref_stop_coords[key] = (round(float(st["latitude"]), 3), round(float(st["longitude"]), 3))

    for r in filtered:
        cat = r.get("category") or "other_bus_issue"
        st = (r.get("status") or "submitted").lower()
        dist = (r.get("district") or "").strip() or "Unspecified"
        town = (r.get("town_area") or "").strip() or dist
        rt = (r.get("route_number") or "").strip().upper() or "-"
        stop = (r.get("boarding_stop") or "").strip() or "-"
        is_res = st in resolved_statuses

        by_cat[cat] += 1
        by_status[st] += 1
        by_dist[dist]["count"] += 1
        if is_res:
            by_dist[dist]["resolved_count"] += 1

        by_route[rt]["count"] += 1
        by_route[rt]["districts"].add(dist)
        by_route[rt]["stops"][stop] += 1
        if is_res:
            by_route[rt]["resolved_count"] += 1

        dt = _as_naive_utc(r.get("incident_time") or r.get("created_at"))
        if dt:
            mkey = dt.strftime("%Y-%m")
            by_month[mkey]["total"] += 1
            if is_res:
                by_month[mkey]["resolved"] += 1

        # Privacy-safe rounded locality aggregation (~1.1km grid or district centroid)
        clat, clng = _coarsen_coord(r.get("latitude"), r.get("longitude"), dist)
        if clat is not None and clng is not None:
            loc_key = (dist, town, clat, clng)
            locality_map[loc_key]["count"] += 1
            if is_res:
                locality_map[loc_key]["resolved_count"] += 1
            locality_map[loc_key]["routes"].add(rt)

        # Bus-stop hub aggregation (uses mapped stop reference or rounded locality coordinate)
        stop_key = (dist, stop)
        stop_map[stop_key]["count"] += 1
        stop_map[stop_key]["routes"].add(rt)
        if stop_map[stop_key]["lat"] is None:
            ref = ref_stop_coords.get((dist.lower(), stop.lower()))
            if ref:
                stop_map[stop_key]["lat"], stop_map[stop_key]["lng"] = ref
            elif clat is not None and clng is not None:
                stop_map[stop_key]["lat"], stop_map[stop_key]["lng"] = clat, clng

    cat_list = sorted([{"category": k, "count": v} for k, v in by_cat.items()], key=lambda x: x["count"], reverse=True)
    status_list = sorted([{"status": k, "count": v} for k, v in by_status.items()], key=lambda x: x["count"], reverse=True)
    dist_list = sorted(
        [{"district": k, "count": v["count"], "resolved_count": v["resolved_count"]} for k, v in by_dist.items()],
        key=lambda x: x["count"],
        reverse=True,
    )
    route_list = sorted(
        [
            {
                "route_number": k,
                "count": v["count"],
                "resolved_count": v["resolved_count"],
                "districts": sorted(v["districts"]),
                "top_stops": [
                    {"stop": sk, "count": sc}
                    for sk, sc in sorted(v["stops"].items(), key=lambda p: p[1], reverse=True)[:4]
                ],
            }
            for k, v in by_route.items()
        ],
        key=lambda x: x["count"],
        reverse=True,
    )
    month_list = [
        {"month": mk, "total": by_month[mk]["total"], "resolved": by_month[mk]["resolved"]}
        for mk in sorted(by_month.keys())
    ]

    latest_month = month_list[-1] if month_list else {"month": None, "total": 0, "resolved": 0}
    prev_month = month_list[-2] if len(month_list) >= 2 else None
    monthly_delta = (latest_month["total"] - prev_month["total"]) if prev_month else latest_month["total"]

    # Date-range comparison (explicit compare_from/compare_to)
    comparison = None
    if filter_params.get("compare_from") or filter_params.get("compare_to"):
        cmp_rows = _filter_rows(
            all_rows,
            {
                **filter_params,
                "dt_from": filter_params.get("compare_from"),
                "dt_to": filter_params.get("compare_to"),
            },
        )
        prev_cnt = len(cmp_rows)
        delta_cnt = total - prev_cnt
        delta_pct = round(((delta_cnt / prev_cnt) * 100.0), 1) if prev_cnt > 0 else (100.0 if total > 0 else 0.0)
        comparison = {
            "current_count": total,
            "previous_count": prev_cnt,
            "delta_count": delta_cnt,
            "delta_pct": delta_pct,
        }

    aggregated_locations = sorted(
        [
            {
                "district": dist,
                "town_area": town,
                "lat": clat,
                "lng": clng,
                "complaint_count": vals["count"],
                "resolved_count": vals["resolved_count"],
                "top_routes": sorted(vals["routes"])[:5],
            }
            for (dist, town, clat, clng), vals in locality_map.items()
        ],
        key=lambda x: x["complaint_count"],
        reverse=True,
    )

    district_distribution = []
    for d in dist_list:
        clat, clng = DISTRICT_CENTROIDS.get(d["district"].strip().lower(), (None, None))
        if clat is not None:
            district_distribution.append(
                {
                    "district": d["district"],
                    "lat": clat,
                    "lng": clng,
                    "count": d["count"],
                    "resolved_count": d["resolved_count"],
                }
            )

    frequent_bus_stops = sorted(
        [
            {
                "boarding_stop": stop,
                "district": dist,
                "lat": vals["lat"],
                "lng": vals["lng"],
                "count": vals["count"],
                "routes": sorted(vals["routes"]),
            }
            for (dist, stop), vals in stop_map.items()
            if stop != "-"
        ],
        key=lambda x: x["count"],
        reverse=True,
    )[:25]

    max_loc_cnt = max((loc["complaint_count"] for loc in aggregated_locations), default=1)
    heatmap_points = [
        [loc["lat"], loc["lng"], round(loc["complaint_count"] / max_loc_cnt, 3)]
        for loc in aggregated_locations
    ]

    # Non-PII filter options across all non-deleted records
    valid_all = [r for r in all_rows if r.get("tracking_code")]
    filter_options = {
        "districts": sorted({(r.get("district") or "").strip() for r in valid_all if (r.get("district") or "").strip()}),
        "towns": sorted({(r.get("town_area") or "").strip() for r in valid_all if (r.get("town_area") or "").strip()}),
        "routes": sorted({(r.get("route_number") or "").strip().upper() for r in valid_all if (r.get("route_number") or "").strip()}),
        "categories": sorted({(r.get("category") or "").strip() for r in valid_all if (r.get("category") or "").strip()}),
        "statuses": sorted({(r.get("status") or "").strip() for r in valid_all if (r.get("status") or "").strip()}),
    }

    return {
        "privacy_notice": PRIVACY_NOTICE,
        "cards": {
            "total_complaints": total,
            "most_reported_category": cat_list[0] if cat_list else None,
            "most_reported_district": dist_list[0] if dist_list else None,
            "most_reported_route": route_list[0] if route_list else None,
            "resolved_complaints": resolved_total,
            "resolution_rate_pct": round((resolved_total / total) * 100.0, 1) if total > 0 else 0.0,
            "latest_month": latest_month,
            "monthly_trend_delta": monthly_delta,
        },
        "charts": {
            "monthly_trend": month_list,
            "by_category": cat_list,
            "by_district": dist_list,
            "by_status": status_list,
            "by_route": route_list[:15],
        },
        "map": {
            "aggregated_locations": aggregated_locations,
            "district_distribution": district_distribution,
            "frequent_bus_stops": frequent_bus_stops,
            "route_patterns": route_list[:15],
            "heatmap_points": heatmap_points,
        },
        "comparison": comparison,
        "filter_options": filter_options,
        "filtered_rows_for_export": filtered,
    }


def _fetch_anonymized_complaint_rows() -> tuple[list[dict], list[dict]]:
    # Strictly select ONLY non-PII operational columns (never names, phones, emails, or reporter IDs)
    rows = query_all(
        "SELECT tracking_code, route_number, district, town_area, boarding_stop, "
        "latitude, longitude, category, status, incident_time, created_at "
        "FROM complaints WHERE tracking_code IS NOT NULL ORDER BY created_at DESC"
    )
    stops = query_all(
        "SELECT stop_name, town_area, district, latitude, longitude FROM mapped_bus_stops"
    )
    return rows, stops


def _read_filter_params() -> dict:
    return {
        "district": request.args.get("district", ""),
        "town_area": request.args.get("town_area", ""),
        "route_number": request.args.get("route_number", ""),
        "category": request.args.get("category", ""),
        "status": request.args.get("status", ""),
        "dt_from": _parse_date_param(request.args.get("date_from"), "date_from"),
        "dt_to": _parse_date_param(request.args.get("date_to"), "date_to", end_of_day=True),
        "compare_from": _parse_date_param(request.args.get("compare_from"), "compare_from"),
        "compare_to": _parse_date_param(request.args.get("compare_to"), "compare_to", end_of_day=True),
    }


@analytics_bp.get("/overview")
def get_anonymized_analytics_overview():
    """Return anonymized filterable route analytics, Chart.js series, and aggregated Leaflet map overlays."""
    filter_params = _read_filter_params()
    rows, stops = _fetch_anonymized_complaint_rows()
    payload = _build_analytics_payload(rows, stops, filter_params)
    payload.pop("filtered_rows_for_export", None)
    return success_response(data=payload, message="Anonymized route analytics retrieved.")


@analytics_bp.get("/district/<district_name>/routes")
def get_district_route_drilldown(district_name: str):
    """Drill down from a district into its aggregated bus routes and frequent stop patterns."""
    filter_params = _read_filter_params()
    filter_params["district"] = district_name.strip()
    rows, stops = _fetch_anonymized_complaint_rows()
    payload = _build_analytics_payload(rows, stops, filter_params)
    return success_response(
        data={
            "district": district_name.strip(),
            "privacy_notice": PRIVACY_NOTICE,
            "total_complaints": payload["cards"]["total_complaints"],
            "routes": payload["charts"]["by_route"],
            "frequent_bus_stops": payload["map"]["frequent_bus_stops"],
            "by_category": payload["charts"]["by_category"],
            "by_status": payload["charts"]["by_status"],
        },
        message="District-to-route analytics drill-down retrieved.",
    )


@analytics_bp.get("/export.csv")
def export_anonymized_analytics_csv():
    """Export strictly aggregated, anonymized route/district summary CSV (zero PII or exact GPS)."""
    filter_params = _read_filter_params()
    rows, stops = _fetch_anonymized_complaint_rows()
    payload = _build_analytics_payload(rows, stops, filter_params)
    filtered = payload["filtered_rows_for_export"]

    grouped = defaultdict(int)
    for r in filtered:
        key = (
            (r.get("district") or "Unspecified").strip(),
            (r.get("town_area") or "-").strip(),
            (r.get("route_number") or "-").strip().upper(),
            (r.get("boarding_stop") or "-").strip(),
            (r.get("category") or "other_bus_issue").strip(),
            (r.get("status") or "submitted").strip(),
        )
        grouped[key] += 1

    buf = io.StringIO()
    writer = csv.writer(buf)
    writer.writerow(["District", "Town_Area", "Bus_Route", "Bus_Stop_Area", "Category", "Status", "Complaint_Count"])
    for key, count in sorted(grouped.items(), key=lambda x: x[1], reverse=True):
        writer.writerow([*key, count])

    return Response(
        buf.getvalue(),
        mimetype="text/csv; charset=utf-8",
        headers={"Content-Disposition": "attachment; filename=anonymized-route-analytics.csv"},
    )
