"""Location lookup, Tamil Nadu districts, and reference bus-stop blueprint."""

import math
from flask import Blueprint, request
from app.common.responses import success_response
from app.database import query_all

locations_bp = Blueprint("locations", __name__, url_prefix="/api/v1/locations")

TAMIL_NADU_DISTRICTS = [
    "Ariyalur",
    "Chengalpattu",
    "Chennai",
    "Coimbatore",
    "Cuddalore",
    "Dharmapuri",
    "Dindigul",
    "Erode",
    "Kallakurichi",
    "Kancheepuram",
    "Kanyakumari",
    "Karur",
    "Krishnagiri",
    "Madurai",
    "Mayiladuthurai",
    "Nagapattinam",
    "Namakkal",
    "Nilgiris",
    "Perambalur",
    "Pudukkottai",
    "Ramanathapuram",
    "Ranipet",
    "Salem",
    "Sivaganga",
    "Tenkasi",
    "Thanjavur",
    "Theni",
    "Thoothukudi",
    "Tiruchirappalli",
    "Tirunelveli",
    "Tirupathur",
    "Tiruppur",
    "Tiruvallur",
    "Tiruvannamalai",
    "Tiruvarur",
    "Vellore",
    "Viluppuram",
    "Virudhunagar",
]


def _haversine_km(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    r = 6371.0
    d_lat = math.radians(lat2 - lat1)
    d_lon = math.radians(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(math.radians(lat1)) * math.cos(math.radians(lat2)) * math.sin(d_lon / 2) ** 2
    )
    return 2 * r * math.atan2(math.sqrt(a), math.sqrt(1 - a))


@locations_bp.get("/districts")
def list_districts():
    return success_response(
        data={"districts": TAMIL_NADU_DISTRICTS},
        message="Tamil Nadu districts loaded.",
    )


@locations_bp.get("/bus-stops")
def list_reference_bus_stops():
    """Return reference bus stops near coordinates or matching district/search text."""
    district = (request.args.get("district") or "").strip()
    q = (request.args.get("q") or "").strip()
    lat_raw = request.args.get("lat")
    lng_raw = request.args.get("lng")

    sql = (
        "SELECT id, stop_name, town_area, district, latitude, longitude, is_reference_only "
        "FROM mapped_bus_stops WHERE 1=1"
    )
    params = []
    if district:
        sql += " AND district = %s"
        params.append(district)
    if q:
        like_q = f"%{q}%"
        sql += " AND (stop_name LIKE %s OR town_area LIKE %s OR district LIKE %s)"
        params.extend([like_q, like_q, like_q])
    sql += " LIMIT 50"

    rows = query_all(sql, params)
    ref_lat = ref_lng = None
    try:
        if lat_raw is not None and lng_raw is not None:
            ref_lat = float(lat_raw)
            ref_lng = float(lng_raw)
    except ValueError:
        ref_lat = ref_lng = None

    results = []
    for row in rows:
        lat_val = float(row["latitude"])
        lng_val = float(row["longitude"])
        item = {
            "id": int(row["id"]),
            "stop_name": row["stop_name"],
            "town_area": row["town_area"],
            "district": row["district"],
            "latitude": lat_val,
            "longitude": lng_val,
            "verification_status": "reference_only_unverified",
        }
        if ref_lat is not None and ref_lng is not None:
            item["distance_km"] = round(_haversine_km(ref_lat, ref_lng, lat_val, lng_val), 2)
        results.append(item)

    if ref_lat is not None and ref_lng is not None:
        results.sort(key=lambda r: r.get("distance_km", 9999.0))

    return success_response(
        data={
            "bus_stops": results[:20],
            "notice": "Reference stops only; entry or selection does not indicate official verification.",
        },
        message="Reference bus stops retrieved.",
        meta={"count": len(results[:20])},
    )
