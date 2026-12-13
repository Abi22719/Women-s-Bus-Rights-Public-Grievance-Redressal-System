"""End-to-end backend tests for the Government Grievance Management System upgrade."""

from datetime import datetime, timedelta
from test_app import client, store  # noqa: F401


class FakeMongoCollection:
    def __init__(self):
        self.docs = {}
        self.indexes = []

    def create_index(self, field, unique=False):
        self.indexes.append((field, unique))

    def update_one(self, flt, update, upsert=False):
        key = flt.get("tracking_code")
        doc = update.get("$set") or {}
        if key in self.docs or upsert:
            self.docs[key] = dict(doc)

    def find_one(self, flt, projection=None):
        key = flt.get("tracking_code")
        doc = self.docs.get(key)
        return dict(doc) if doc else None

    def count_documents(self, _flt):
        return len(self.docs)


class FakeMongoClient:
    def __init__(self):
        self.dbs = {}

    def __getitem__(self, name):
        if name not in self.dbs:
            col = FakeMongoCollection()

            class _FakeDB:
                def __init__(self, c):
                    self.col = c

                def __getitem__(self, cname):
                    return self.col

                def command(self, cmd):
                    return {"ok": 1.0, "cmd": cmd}

            self.dbs[name] = _FakeDB(col)
        return self.dbs[name]


def test_department_routing_rules_and_honest_external_status(client):
    mtc = client.post(
        "/api/v1/routing/resolve",
        json={"bus_operator": "MTC Chennai", "route_number": "21G", "district": "Chennai", "boarding_stop": "Guindy"},
    )
    assert mtc.status_code == 200
    mtc_data = mtc.get_json()["data"]
    assert mtc_data["department_code"] == "MTC_CHENNAI"
    assert mtc_data["external_integration_available"] is False
    assert any("cmhelpline.tnega.org" in c["portal_url"] for c in mtc_data["official_channels"])

    rto = client.post(
        "/api/v1/routing/resolve",
        json={"bus_operator": "Private Operator", "route_number": "P12", "district": "Salem"},
    )
    assert rto.status_code == 200
    assert rto.get_json()["data"]["department_code"] == "TNSTA_RTO"

    tnstc_mdu = client.post(
        "/api/v1/routing/resolve",
        json={"route_number": "47A", "district": "Madurai"},
    )
    assert tnstc_mdu.status_code == 200
    assert tnstc_mdu.get_json()["data"]["department_code"] == "TNSTC_MADURAI"


def test_full_passenger_to_officer_grievance_workflow_and_mongo_sync(client, store):
    mongo_client = FakeMongoClient()
    client.application.config["MONGO_ENABLED"] = True
    client.application.config["MONGO_CLIENT_OVERRIDE"] = mongo_client

    admin_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    )
    admin_tok = admin_login.get_json()["data"]["token"]

    # Admin creates a Transport Officer account
    off_create = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Lakshmi Officer",
            "email": "officer.mtc@womenbusrights.org",
            "phone": "9840099887",
            "role": "officer",
            "depot_code": "MTC-ADYAR",
            "password": "Officer@1234!",
        },
    )
    assert off_create.status_code == 201
    officer_id = off_create.get_json()["data"]["user"]["id"]

    # Citizen registers and saves a draft -> must NOT create a submitted complaint
    reg_cit = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Anitha Passenger",
            "phone": "9812345678",
            "password": "Passenger@1234!",
            "confirm_password": "Passenger@1234!",
            "privacy_consent": True,
        },
    )
    cit_tok = reg_cit.get_json()["data"]["token"]

    draft_res = client.put(
        "/api/v1/complaints/draft",
        headers={"Authorization": f"Bearer {cit_tok}"},
        json={"current_step": 2, "draft": {"district": "Chennai", "route_number": "21G"}},
    )
    assert draft_res.status_code == 200
    assert len(store.complaints) == 0

    # Citizen submits final complaint with bus_operator -> MongoDB + Routing + Receipt Token created
    sub = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {cit_tok}"},
        json={
            "idempotency_key": "grievance-e2e-001",
            "bus_operator": "MTC Chennai",
            "route_number": "21G",
            "district": "Chennai",
            "town_area": "Guindy",
            "boarding_stop": "Guindy Race Course",
            "category": "driver_failed_to_stop",
            "description": "Bus driver ignored women passengers waiting at Guindy bus stop.",
            "confirmed": True,
        },
    )
    assert sub.status_code == 201
    sub_data = sub.get_json()["data"]
    code = sub_data["tracking_code"]
    receipt_token = sub_data["receipt_token"]
    assert sub_data["mongo_synced"] is True
    assert sub_data["department_routing"]["department_code"] == "MTC_CHENNAI"
    assert sub_data["department_routing"]["external_integration_available"] is False

    # Verify MongoDB document contains complete grievance data
    mongo_doc = mongo_client["women_bus_rights"]["complaints"].find_one({"tracking_code": code})
    assert mongo_doc is not None
    assert mongo_doc["bus_details"]["bus_operator"] == "MTC Chennai"
    assert mongo_doc["department_routing"]["department_code"] == "MTC_CHENNAI"

    # Download formatted TXT and JSON grievance report
    rep_txt = client.get(f"/api/v1/complaints/{code}/report?format=txt&receipt_token={receipt_token}")
    assert rep_txt.status_code == 200
    assert code in rep_txt.get_data(as_text=True)
    assert "MTC Chennai" in rep_txt.get_data(as_text=True)

    # Unauthorized external confirmation (anonymous client without token) rejected with 403; valid receipt token confirms & logs notification
    anon_client = client.application.test_client()
    bad_ext = anon_client.post(
        f"/api/v1/complaints/{code}/external-confirmation",
        json={"confirmed": True, "external_channel": "tn_cm_helpline", "external_reference_number": "CMH-991"},
    )
    assert bad_ext.status_code == 403

    ok_ext = client.post(
        f"/api/v1/complaints/{code}/external-confirmation",
        json={
            "confirmed": True,
            "external_channel": "tn_cm_helpline",
            "external_reference_number": "CMH-2026-9911",
            "receipt_token": receipt_token,
        },
    )
    assert ok_ext.status_code == 200
    assert ok_ext.get_json()["data"]["department_routing"]["external_submission_confirmed"] is True

    # Citizen cannot call Officer endpoints (RBAC check)
    cit_off = client.get("/api/v1/officer/queue", headers={"Authorization": f"Bearer {cit_tok}"})
    assert cit_off.status_code == 403

    # Admin assigns officer, then Officer logs in and assigns department + findings + action taken + escalates
    assign_res = client.post(
        f"/api/v1/admin/complaints/{code}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": officer_id},
    )
    assert assign_res.status_code == 200

    off_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "officer.mtc@womenbusrights.org", "password": "Officer@1234!"},
    )
    off_tok = off_login.get_json()["data"]["token"]

    dept_res = client.patch(
        f"/api/v1/officer/complaints/{code}/department",
        headers={"Authorization": f"Bearer {off_tok}"},
        json={"department_code": "MTC_CHENNAI", "remarks": "Routed to MTC Adyar Depot Control."},
    )
    assert dept_res.status_code == 200

    findings_res = client.post(
        f"/api/v1/officer/complaints/{code}/findings",
        headers={"Authorization": f"Bearer {off_tok}"},
        json={
            "investigation_findings": "Verified depot trip sheet and CCTV log for 21G.",
            "action_taken_summary": "Issued warning memo to driver and instructed mandatory stop compliance.",
        },
    )
    assert findings_res.status_code == 200

    # Officer report CSV & JSON
    off_rep = client.get("/api/v1/officer/report?format=csv", headers={"Authorization": f"Bearer {off_tok}"})
    assert off_rep.status_code == 200
    assert code in off_rep.get_data(as_text=True)

    # Admin overdue escalation on aged complaint
    store.complaints[0]["created_at"] = datetime.utcnow() - timedelta(days=10)
    esc_res = client.post(
        "/api/v1/admin/escalate-overdue",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"reason": "Exceeded 7-day SLA review period"},
    )
    assert esc_res.status_code == 200
    assert esc_res.get_json()["data"]["escalated_count"] == 1
    assert code in esc_res.get_json()["data"]["escalated_codes"]

    # Passenger tracking page API shows all Module 5 fields & updated MongoDB document
    track_res = client.get(f"/api/v1/complaints/{code}", headers={"Authorization": f"Bearer {cit_tok}"})
    assert track_res.status_code == 200
    tracked = track_res.get_json()["data"]["complaint"]
    assert tracked["department_assigned"].startswith("Metropolitan Transport Corporation")
    assert "Lakshmi Officer" in tracked["officer_assignment_status"]
    assert "Verified depot trip sheet" in tracked["investigation_progress"]
    assert "warning memo" in tracked["action_taken"]
    assert tracked["status"] == "urgent"

    updated_mongo = mongo_client["women_bus_rights"]["complaints"].find_one({"tracking_code": code})
    assert updated_mongo["status"] == "urgent"
    assert updated_mongo["escalation"]["is_escalated"] is True
    assert updated_mongo["external_grievance"]["confirmed"] is True

    # Admin summary report endpoint
    adm_rep = client.get("/api/v1/admin/reports/summary?format=json", headers={"Authorization": f"Bearer {admin_tok}"})
    assert adm_rep.status_code == 200
    assert adm_rep.get_json()["data"]["external_confirmed_count"] == 1
