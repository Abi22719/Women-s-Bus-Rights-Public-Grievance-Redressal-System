"""Deterministic Tamil Nadu transport authority routing rules, official channels, and grievance report generator."""

from __future__ import annotations

import json
import re

OFFICIAL_HELPLINES = [
    {"name": "Women Helpline", "number": "181", "coverage": "24x7 National & Tamil Nadu"},
    {"name": "Police Women Safety", "number": "1091", "coverage": "24x7 Tamil Nadu Police"},
    {"name": "Emergency Response Support", "number": "112", "coverage": "24x7 Emergency"},
    {"name": "Tamil Nadu CM Helpline", "number": "1100", "coverage": "State Public Grievance Cell"},
]

EXTERNAL_CHANNELS = {
    "tn_cm_helpline": {
        "id": "tn_cm_helpline",
        "name": "Tamil Nadu CM Helpline (Mudhalvarin Mugavari)",
        "portal_url": "https://cmhelpline.tnega.org/",
        "helpline": "1100",
        "supports_api_integration": False,
        "notes": "Official state public grievance portal. Direct automated API submission requires government portal authorization and is not connected; please submit using your downloaded complaint report.",
    },
    "tnstc_grievance": {
        "id": "tnstc_grievance",
        "name": "TNSTC Public Grievance & Feedback Desk",
        "portal_url": "https://www.tnstc.gov.in/",
        "helpline": "044-25305555",
        "supports_api_integration": False,
        "notes": "State Transport Undertaking grievance portal for intercity and mofussil TNSTC bus services.",
    },
    "mtc_chennai": {
        "id": "mtc_chennai",
        "name": "Metropolitan Transport Corporation (MTC Chennai)",
        "portal_url": "https://mtcbus.tn.gov.in/",
        "helpline": "044-23455858",
        "supports_api_integration": False,
        "notes": "Official MTC Chennai urban transit grievance & depot feedback channel.",
    },
    "tnsta_rto": {
        "id": "tnsta_rto",
        "name": "Tamil Nadu State Transport Authority (RTO Enforcement)",
        "portal_url": "https://tnsta.gov.in/",
        "helpline": "1800-425-5430",
        "supports_api_integration": False,
        "notes": "Handles stage-carriage permit violations, private operators, and road transport enforcement.",
    },
}

DEPARTMENT_CATALOG = [
    {
        "department_code": "MTC_CHENNAI",
        "department_name": "Metropolitan Transport Corporation (MTC Chennai) — Grievance Cell",
        "authority_office": "MTC Pallavan House Head Office & District Depot Vigilance",
        "operator_match": ["mtc", "metropolitan transport", "chennai city"],
        "districts": ["chennai"],
        "primary_channel": "mtc_chennai",
    },
    {
        "department_code": "SETC_TN",
        "department_name": "State Express Transport Corporation (SETC Tamil Nadu)",
        "authority_office": "SETC Head Office Grievance & Highway Operations Wing",
        "operator_match": ["setc", "express", "state express"],
        "districts": [],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTC_VILLUPURAM",
        "department_name": "TNSTC Villupuram Division — Regional Grievance Office",
        "authority_office": "TNSTC Villupuram / Kancheepuram / Vellore Divisional Depot Control",
        "operator_match": ["tnstc villupuram", "villupuram"],
        "districts": [
            "chengalpattu",
            "cuddalore",
            "kallakurichi",
            "kancheepuram",
            "ranipet",
            "tirupathur",
            "tiruvallur",
            "tiruvannamalai",
            "vellore",
            "viluppuram",
        ],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTC_COIMBATORE",
        "department_name": "TNSTC Coimbatore Division — Regional Grievance Office",
        "authority_office": "TNSTC Coimbatore / Erode / Nilgiris Divisional Depot Control",
        "operator_match": ["tnstc coimbatore", "coimbatore"],
        "districts": ["coimbatore", "erode", "nilgiris", "tiruppur"],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTC_MADURAI",
        "department_name": "TNSTC Madurai Division — Regional Grievance Office",
        "authority_office": "TNSTC Madurai / Dindigul / Virudhunagar Divisional Depot Control",
        "operator_match": ["tnstc madurai", "madurai"],
        "districts": ["dindigul", "madurai", "ramanathapuram", "sivaganga", "theni", "virudhunagar"],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTC_SALEM",
        "department_name": "TNSTC Salem Division — Regional Grievance Office",
        "authority_office": "TNSTC Salem / Dharmapuri / Krishnagiri Divisional Depot Control",
        "operator_match": ["tnstc salem", "salem"],
        "districts": ["dharmapuri", "krishnagiri", "namakkal", "salem"],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTC_KUMBAKONAM",
        "department_name": "TNSTC Kumbakonam Division — Regional Grievance Office",
        "authority_office": "TNSTC Kumbakonam / Trichy / Thanjavur Divisional Depot Control",
        "operator_match": ["tnstc kumbakonam", "kumbakonam", "trichy"],
        "districts": [
            "ariyalur",
            "karur",
            "mayiladuthurai",
            "nagapattinam",
            "perambalur",
            "pudukkottai",
            "thanjavur",
            "tiruchirappalli",
            "tiruvarur",
        ],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTC_TIRUNELVELI",
        "department_name": "TNSTC Tirunelveli Division — Regional Grievance Office",
        "authority_office": "TNSTC Tirunelveli / Nagercoil / Thoothukudi Divisional Depot Control",
        "operator_match": ["tnstc tirunelveli", "tirunelveli"],
        "districts": ["kanyakumari", "tenkasi", "thoothukudi", "tirunelveli"],
        "primary_channel": "tnstc_grievance",
    },
    {
        "department_code": "TNSTA_RTO",
        "department_name": "Tamil Nadu State Transport Authority (District RTO Enforcement)",
        "authority_office": "Regional Transport Office — Stage Carriage & Passenger Safety Wing",
        "operator_match": ["private", "private operator", "rto", "mini bus"],
        "districts": [],
        "primary_channel": "tnsta_rto",
    },
]

_DEPT_BY_CODE = {d["department_code"]: d for d in DEPARTMENT_CATALOG}


def get_department_by_code(department_code: str) -> dict | None:
    return _DEPT_BY_CODE.get((department_code or "").strip().upper())


def _is_mtc_route(route_number: str) -> bool:
    r = (route_number or "").strip().upper()
    return bool(re.match(r"^(M|S|T|V|A|C)?\d{1,3}[A-Z]{0,2}$", r)) and (
        r.startswith("M") or r in {"21G", "27B", "570", "18A", "23C", "29C", "47A", "102", "500"}
    )


def resolve_department_routing(
    *,
    bus_operator: str | None = None,
    route_number: str | None = None,
    district: str | None = None,
    town_area: str | None = None,
    boarding_stop: str | None = None,
    category: str | None = None,
) -> dict:
    """Identify the responsible Tamil Nadu transport authority & honest external submission channels."""
    op_norm = (bus_operator or "").strip().lower()
    route_norm = (route_number or "").strip().upper()
    dist_norm = (district or "").strip().lower()
    loc_norm = f"{town_area or ''} {boarding_stop or ''}".strip().lower()

    chosen = None
    reason = "Matched based on district and transit jurisdiction."

    if op_norm:
        for dept in DEPARTMENT_CATALOG:
            if any(token in op_norm for token in dept["operator_match"]):
                chosen = dept
                reason = f"Matched by specified bus operator ({bus_operator.strip()})."
                break

    if chosen is None and ("setc" in route_norm.lower() or route_norm.startswith("SETC")):
        chosen = _DEPT_BY_CODE["SETC_TN"]
        reason = "Matched SETC express corridor route pattern."

    if chosen is None and (
        dist_norm == "chennai"
        or (dist_norm in {"chengalpattu", "kancheepuram", "tiruvallur"} and _is_mtc_route(route_norm))
        or any(hub in loc_norm for hub in ("koyambedu", "guindy", "tambaram", "broadway", "t. nagar", "adyar"))
    ):
        chosen = _DEPT_BY_CODE["MTC_CHENNAI"]
        reason = "Matched Metropolitan Transport Corporation (Chennai Urban & Suburban Jurisdiction)."

    if chosen is None and dist_norm:
        for dept in DEPARTMENT_CATALOG:
            if dist_norm in dept["districts"]:
                chosen = dept
                reason = f"Matched regional TNSTC division covering {district.strip()} district."
                break

    if chosen is None:
        chosen = _DEPT_BY_CODE["TNSTC_KUMBAKONAM"] if not op_norm else _DEPT_BY_CODE["TNSTA_RTO"]
        if not dist_norm and not op_norm:
            chosen = {
                "department_code": "TN_TRANSPORT_GRIEVANCE",
                "department_name": "Tamil Nadu Transport & TNSTC Central Grievance Desk",
                "authority_office": f"District Transport & Women Commuter Protection Cell ({district or 'Statewide'})",
                "primary_channel": "tnstc_grievance",
            }
            reason = "Defaulted to Tamil Nadu Transport Central Grievance Desk pending depot verification."

    primary_channel = EXTERNAL_CHANNELS.get(chosen["primary_channel"], EXTERNAL_CHANNELS["tnstc_grievance"])
    authority_office = chosen["authority_office"]
    if district and district.strip() and district.strip().lower() not in authority_office.lower():
        authority_office = f"{authority_office} — {district.strip()} Jurisdiction"

    channels = [
        EXTERNAL_CHANNELS["tn_cm_helpline"],
        primary_channel,
    ]
    if primary_channel["id"] != "tnsta_rto":
        channels.append(EXTERNAL_CHANNELS["tnsta_rto"])

    routing_basis = {
        "bus_operator": (bus_operator or "").strip() or None,
        "route_number": (route_number or "").strip() or None,
        "district": (district or "").strip() or None,
        "incident_location": (boarding_stop or town_area or "").strip() or None,
        "category": (category or "").strip() or None,
        "reason": reason,
    }

    return {
        "bus_operator": (bus_operator or "").strip() or None,
        "department_code": chosen["department_code"],
        "department_name": chosen["department_name"],
        "authority_office": authority_office,
        "routing_reason": reason,
        "routing_basis": routing_basis,
        "official_channels": channels,
        "official_helplines": OFFICIAL_HELPLINES,
        "external_integration_available": False,
        "honest_integration_notice": (
            "No automated external government API integration is active. "
            "Your complaint has NOT been automatically filed on CM Helpline or TNSTC portals; "
            "download your complaint report below and submit via the official government links, "
            "then record your confirmation reference here."
        ),
    }


def serialize_routing_record(routing_row: dict | None, complaint_row: dict | None = None) -> dict:
    """Serialize stored DB routing row combined with verified external channel metadata."""
    if routing_row:
        raw_channels = routing_row.get("official_channels_json")
        channels = []
        if isinstance(raw_channels, str) and raw_channels.strip():
            try:
                channels = json.loads(raw_channels)
            except json.JSONDecodeError:
                channels = []
        if not channels:
            channels = [EXTERNAL_CHANNELS["tn_cm_helpline"], EXTERNAL_CHANNELS["tnstc_grievance"], EXTERNAL_CHANNELS["tnsta_rto"]]
        return {
            "bus_operator": routing_row.get("bus_operator"),
            "department_code": routing_row.get("department_code"),
            "department_name": routing_row.get("department_name"),
            "authority_office": routing_row.get("authority_office"),
            "official_channels": channels,
            "official_helplines": OFFICIAL_HELPLINES,
            "external_integration_available": bool(routing_row.get("external_integration_available")),
            "external_submission_confirmed": bool(routing_row.get("external_submission_confirmed")),
            "external_channel": routing_row.get("external_channel"),
            "external_reference_number": routing_row.get("external_reference_number"),
            "external_notes": routing_row.get("external_notes"),
            "external_confirmed_at": routing_row.get("external_confirmed_at").isoformat()
            if hasattr(routing_row.get("external_confirmed_at"), "isoformat")
            else routing_row.get("external_confirmed_at"),
            "escalated_at": routing_row.get("escalated_at").isoformat()
            if hasattr(routing_row.get("escalated_at"), "isoformat")
            else routing_row.get("escalated_at"),
            "escalation_reason": routing_row.get("escalation_reason"),
            "honest_integration_notice": (
                "No automated external government API integration is active. "
                "Do not assume external submission until confirmed."
            ),
        }

    resolved = resolve_department_routing(
        route_number=(complaint_row or {}).get("route_number"),
        district=(complaint_row or {}).get("district"),
        town_area=(complaint_row or {}).get("town_area"),
        boarding_stop=(complaint_row or {}).get("boarding_stop"),
        category=(complaint_row or {}).get("category"),
    )
    return {
        **resolved,
        "external_submission_confirmed": False,
        "external_channel": None,
        "external_reference_number": None,
        "external_notes": None,
        "external_confirmed_at": None,
        "escalated_at": None,
        "escalation_reason": None,
    }


def format_complaint_report_text(report: dict) -> str:
    """Format a human-readable grievance report ready for official CM Helpline / TNSTC upload or print."""
    routing = report.get("department_routing") or {}
    channels = routing.get("official_channels") or []
    helplines = routing.get("official_helplines") or OFFICIAL_HELPLINES

    lines = [
        "======================================================================",
        "WOMEN'S BUS RIGHTS PORTAL — OFFICIAL COMPLAINT GRIEVANCE REPORT",
        "======================================================================",
        f"Complaint Reference ID : {report.get('tracking_code')}",
        f"Current Portal Status  : {report.get('status')}",
        f"Submission Timestamp   : {report.get('created_at')}",
        f"Priority               : {report.get('priority')}",
        "",
        "--- PASSENGER DETAILS ---",
        f"Passenger Name         : {report.get('reporter_name') or 'Anonymous'}",
        f"Anonymous Filing       : {'Yes' if report.get('is_anonymous') else 'No'}",
        "",
        "--- BUS & INCIDENT DETAILS ---",
        f"Bus Operator           : {routing.get('bus_operator') or 'Not specified'}",
        f"Bus Route Number       : {report.get('route_number') or '-'}",
        f"Bus Registration       : {report.get('bus_registration') or 'Not specified'}",
        f"District               : {report.get('district') or '-'}",
        f"Town / Area            : {report.get('town_area') or '-'}",
        f"Boarding / Incident Stop: {report.get('boarding_stop') or '-'}",
        f"Incident Date & Time   : {report.get('incident_time') or '-'}",
        f"Complaint Category     : {report.get('category') or '-'}",
        "",
        "--- DETAILED COMPLAINT DESCRIPTION ---",
        report.get("description") or "(Authorized access required for full unmasked description)",
        "",
        "--- GOVERNMENT DEPARTMENT ROUTING ---",
        f"Responsible Department : {routing.get('department_name') or '-'}",
        f"Department Code        : {routing.get('department_code') or '-'}",
        f"Authority Office       : {routing.get('authority_office') or '-'}",
        f"Officer Assignment     : {report.get('officer_assignment_status') or 'Awaiting officer assignment'}",
        f"Investigation Progress : {report.get('investigation_findings') or 'Pending investigation'}",
        f"Action Taken           : {report.get('action_taken_summary') or 'Pending verified action'}",
        f"Resolution Remarks     : {report.get('closure_reason') or report.get('public_remarks') or '-'}",
        "",
        "--- EXTERNAL GOVERNMENT SUBMISSION STATUS ---",
        f"Automated Integration  : {'Available' if routing.get('external_integration_available') else 'Not Connected (Manual Submission Required)'}",
        f"External Submission    : {'Confirmed (' + str(routing.get('external_reference_number') or routing.get('external_channel') or 'Confirmed') + ')' if routing.get('external_submission_confirmed') else 'Not Confirmed Yet'}",
        "",
        "OFFICIAL GOVERNMENT GRIEVANCE CHANNELS:",
    ]
    for ch in channels:
        lines.append(f"  - {ch.get('name')}: {ch.get('portal_url')} (Helpline: {ch.get('helpline')})")
    lines.append("")
    lines.append("EMERGENCY & SUPPORT HELPLINES:")
    for hl in helplines:
        lines.append(f"  - {hl.get('name')}: {hl.get('number')} ({hl.get('coverage')})")
    lines.extend([
        "",
        "DISCLAIMER:",
        "This report documents a grievance logged on the independent Women's Bus Rights Portal.",
        "Submission here does NOT constitute automated receipt by Tamil Nadu CM Helpline or TNSTC",
        "unless external submission is explicitly confirmed with an official reference number.",
        "======================================================================",
    ])
    return "\n".join(lines)
