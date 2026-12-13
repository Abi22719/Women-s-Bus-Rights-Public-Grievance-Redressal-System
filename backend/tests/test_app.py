"""Backend tests covering foundation endpoints, scrypt auth, rate limiting, RBAC, and password reset."""

import copy
from datetime import datetime, timedelta
import re
import threading
import pytest
from app import create_app
from app.auth.security import auth_rate_limiter, hash_password
from app.errors import DatabaseError


class InMemoryAuthStore:
    """In-memory relational mock for testing auth & RBAC routes cleanly without a live DB."""

    def __init__(self):
        self.lock = threading.Lock()
        self.next_user_id = 2
        self.next_complaint_id = 1
        self.users = [
            {
                "id": 1,
                "full_name": "Kavitha Admin",
                "email": "admin@womenbusrights.org",
                "phone": "9840011223",
                "password_hash": hash_password("Admin@1234!"),
                "role": "admin",
                "depot_code": "HQ-01",
                "preferred_language": "en",
                "privacy_consent": 1,
                "is_active": 1,
                "created_at": datetime.utcnow(),
                "last_login_at": None,
            }
        ]
        self.sessions = []
        self.reset_tokens = []
        self.otp_verifications = []
        self.attempts = []
        self.complaints = []
        self.evidence = []
        self.updates = []
        self.drafts = []
        self.id_counters = {}
        self.id_registry = []
        self.audit_logs = []
        self.ai_logs = []
        self.recurrence_reviews = {}
        self.notifications = []
        self.notification_deliveries = []
        self.notification_preferences = {}
        self.escalation_rules = []
        self.privacy_requests = []
        self.voice_transcripts = []
        self.routing_records = {}
        self.settings = {}
        self.mapped_stops = [
            {
                "id": 1,
                "stop_name": "Guindy Race Course",
                "town_area": "Guindy",
                "district": "Chennai",
                "latitude": 13.0067,
                "longitude": 80.2206,
                "is_reference_only": 1,
            },
            {
                "id": 2,
                "stop_name": "Periyar Bus Stand",
                "town_area": "Periyar",
                "district": "Madurai",
                "latitude": 9.9145,
                "longitude": 78.1112,
                "is_reference_only": 1,
            },
        ]

    def _enrich_complaint(self, c: dict) -> dict:
        out = dict(c)
        cid = c["id"]
        out["evidence_count"] = sum(1 for e in self.evidence if e["complaint_id"] == cid)
        out["notes_count"] = sum(1 for u in self.updates if u["complaint_id"] == cid)
        off_id = c.get("assigned_officer_id")
        off = next((u for u in self.users if u["id"] == off_id), None) if off_id is not None else None
        out["assigned_officer_name"] = off["full_name"] if off else None
        out["assigned_officer_depot"] = off.get("depot_code") if off else None
        return out

    def query_one(self, sql: str, params=()):
        s = " ".join(sql.split()).lower()
        if "from users where phone =" in s:
            return next((u for u in self.users if u.get("phone") == params[0]), None)
        if "from users where email =" in s and "id !=" in s:
            return next((u for u in self.users if u.get("email") == params[0] and u["id"] != int(params[1])), None)
        if "from users where email =" in s:
            return next((u for u in self.users if u.get("email") == params[0]), None)
        if "from users where id =" in s:
            return next((u for u in self.users if u["id"] == int(params[0])), None)
        if "from complaint_drafts where user_id =" in s:
            uid = int(params[0])
            return next((dict(d) for d in self.drafts if d["user_id"] == uid), None)
        if "from complaints where idempotency_key =" in s:
            return next((dict(c) for c in self.complaints if c.get("idempotency_key") == params[0]), None)
        if "count(*) as total_complaints" in s and "where reporter_user_id =" in s:
            uid = int(params[0])
            mine = [c for c in self.complaints if c.get("reporter_user_id") == uid]
            return {
                "total_complaints": len(mine),
                "submitted_count": sum(1 for c in mine if c["status"] == "submitted"),
                "under_review_count": sum(1 for c in mine if c["status"] == "under_review"),
                "investigation_count": sum(
                    1 for c in mine if c["status"] in {"assigned", "investigation", "action_taken"}
                ),
                "resolved_count": sum(1 for c in mine if c["status"] == "resolved"),
            }
        if "where c.tracking_code =" in s:
            comp = next((c for c in self.complaints if c["tracking_code"] == params[0]), None)
            return self._enrich_complaint(comp) if comp else None
        if "where c.id =" in s:
            comp = next((c for c in self.complaints if c["id"] == int(params[0])), None)
            return self._enrich_complaint(comp) if comp else None
        if "from complaint_department_routing where complaint_id =" in s:
            cid = int(params[0])
            rec = self.routing_records.get(cid)
            return dict(rec) if rec else None
        if "from complaints where tracking_code =" in s:
            return next((dict(c) for c in self.complaints if c["tracking_code"] == params[0]), None)
        if "from user_sessions s join users u" in s:
            jti, uid = params[0], int(params[1])
            sess = next((x for x in self.sessions if x["token_jti"] == jti and x["user_id"] == uid), None)
            if not sess:
                return None
            user = next((u for u in self.users if u["id"] == uid), None)
            if not user:
                return None
            return {
                "id": sess["id"],
                "expires_at": sess["expires_at"],
                "revoked_at": sess["revoked_at"],
                "user_id": user["id"],
                "full_name": user["full_name"],
                "email": user["email"],
                "phone": user["phone"],
                "role": user["role"],
                "preferred_language": user["preferred_language"],
                "phone_verified": user.get("phone_verified", 0),
                "is_active": user["is_active"],
            }
        if "from ai_triage_logs atl" in s and "where atl.complaint_id =" in s:
            cid = int(params[0])
            matches = [a for a in self.ai_logs if a["complaint_id"] == cid]
            if not matches:
                return None
            latest = dict(matches[-1])
            rev_id = latest.get("reviewer_user_id")
            rev_user = next((u for u in self.users if u["id"] == rev_id), None) if rev_id is not None else None
            latest["reviewer_name"] = rev_user["full_name"] if rev_user else None
            return latest
        if "from password_reset_tokens where token_hash =" in s:
            return next((r for r in self.reset_tokens if r["token_hash"] == params[0]), None)
        if "from otp_verifications where phone = %s and purpose = 'register' and verified_token_hash =" in s:
            return next(
                (
                    dict(o)
                    for o in self.otp_verifications
                    if o["phone"] == params[0]
                    and o["purpose"] == "register"
                    and o.get("verified_token_hash") == params[1]
                ),
                None,
            )
        if "from otp_verifications where phone = %s and purpose = %s and consumed_at is null" in s:
            matches = [
                o
                for o in self.otp_verifications
                if o["phone"] == params[0] and o["purpose"] == params[1] and o.get("consumed_at") is None
            ]
            return dict(matches[-1]) if matches else None
        if "from privacy_requests where user_id = %s and status = 'pending_review'" in s:
            uid = int(params[0])
            return next((dict(r) for r in self.privacy_requests if r["user_id"] == uid and r["status"] == "pending_review"), None)
        if "from notification_preferences where user_id =" in s:
            return dict(self.notification_preferences[int(params[0])]) if int(params[0]) in self.notification_preferences else None
        if "from notifications where recipient_user_id = %s and dedup_key = %s" in s:
            return next((dict(n) for n in self.notifications if n["recipient_user_id"] == int(params[0]) and n["dedup_key"] == params[1]), None)
        if "from notifications where id =" in s:
            return next((dict(n) for n in self.notifications if n["id"] == int(params[0])), None)
        if "from complaint_evidence ce join complaints c" in s:
            eid = int(params[0])
            ev = next((e for e in self.evidence if e["id"] == eid), None)
            if not ev:
                return None
            comp = next((c for c in self.complaints if c["id"] == ev["complaint_id"]), None)
            out = dict(ev)
            out["reporter_user_id"] = comp.get("reporter_user_id") if comp else None
            out["assigned_officer_id"] = comp.get("assigned_officer_id") if comp else None
            return out
        return None

    def query_all(self, sql: str, params=()):
        s = " ".join(sql.split()).lower()
        if "from mapped_bus_stops" in s:
            rows = [dict(x) for x in self.mapped_stops]
            if "and district =" in s and params:
                rows = [r for r in rows if r["district"] == params[0]]
            return rows
        if "from users" in s and "complaint_updates" not in s and "admin_audit_logs" not in s:
            if "where role = 'admin'" in s:
                return [dict(u) for u in self.users if u.get("role") == "admin" and u.get("is_active", 1)]
            return [dict(u) for u in self.users]
        if "where tracking_code is not null and status not in" in s:
            return [
                dict(c)
                for c in self.complaints
                if c.get("tracking_code") and c.get("status") not in {"resolved", "closed", "rejected"}
            ]
        if "from notifications where recipient_user_id =" in s:
            uid = int(params[0])
            return [dict(n) for n in reversed(self.notifications) if n["recipient_user_id"] == uid]
        if "from notification_deliveries" in s:
            return [dict(d) for d in self.notification_deliveries]
        if "from escalation_rules" in s:
            return [dict(r) for r in self.escalation_rules]
        if "from privacy_requests where user_id =" in s:
            uid = int(params[0])
            return [dict(r) for r in reversed(self.privacy_requests) if r["user_id"] == uid]
        if "select status, officer_accepted_at from complaints where assigned_officer_id =" in s:
            oid = int(params[0])
            return [dict(c) for c in self.complaints if c.get("assigned_officer_id") == oid]
        if s.startswith("select c.*") and "where c.assigned_officer_id =" in s:
            oid = int(params[0])
            return [self._enrich_complaint(c) for c in self.complaints if c.get("assigned_officer_id") == oid]
        if s.startswith("select c.*") and "from complaints c" in s:
            return [self._enrich_complaint(c) for c in self.complaints if c.get("tracking_code")]
        if "from complaints where reporter_user_id =" in s:
            uid = int(params[0])
            return [dict(c) for c in self.complaints if c.get("reporter_user_id") == uid]
        if "from complaints" in s and "complaint_evidence" not in s and "complaint_updates" not in s:
            return [dict(c) for c in self.complaints if c.get("tracking_code")]
        if s.startswith("select ce.") and "from complaint_evidence ce join complaints c" in s:
            out = []
            oid_filter = int(params[0]) if "where c.assigned_officer_id =" in s and params else None
            for e in self.evidence:
                comp = next((c for c in self.complaints if c["id"] == e["complaint_id"]), None)
                if not comp:
                    continue
                if oid_filter is not None and comp.get("assigned_officer_id") != oid_filter:
                    continue
                row = dict(e)
                row["tracking_code"] = comp.get("tracking_code")
                row["category"] = comp.get("category")
                row["route_number"] = comp.get("route_number")
                row["district"] = comp.get("district")
                row["complaint_status"] = comp.get("status")
                out.append(row)
            return out
        if "from complaint_evidence where complaint_id =" in s:
            cid = int(params[0])
            return [dict(e) for e in self.evidence if e["complaint_id"] == cid]
        if "from voice_transcripts where complaint_id =" in s:
            cid = int(params[0])
            return [dict(v) for v in self.voice_transcripts if v["complaint_id"] == cid]
        if "from complaint_evidence" in s:
            return [dict(e) for e in self.evidence]
        if "from admin_settings" in s:
            return [{"setting_key": k, "setting_value": v} for k, v in self.settings.items()]
        if "from complaint_recurrence_reviews" in s:
            out = []
            for rev in self.recurrence_reviews.values():
                row = dict(rev)
                actor = next((u for u in self.users if u["id"] == rev.get("reviewer_user_id")), None)
                row["reviewer_name"] = actor["full_name"] if actor else None
                out.append(row)
            return out
        if "from admin_audit_logs" in s:
            out = []
            for al in reversed(self.audit_logs):
                actor = next((u for u in self.users if u["id"] == al.get("actor_user_id")), None)
                row = dict(al)
                row["actor_name"] = actor["full_name"] if actor else None
                row["actor_role"] = actor["role"] if actor else None
                out.append(row)
            return out
        if "from complaint_updates cu" in s and "where cu.complaint_id =" in s:
            cid = int(params[0])
            exclude_internal = "is_internal = 0" in s
            out = []
            for u in self.updates:
                if u["complaint_id"] == cid:
                    if exclude_internal and u.get("is_internal"):
                        continue
                    actor = next((usr for usr in self.users if usr["id"] == u.get("actor_user_id")), None)
                    row = dict(u)
                    row["actor_name"] = actor["full_name"] if actor else None
                    row["actor_role"] = actor["role"] if actor else None
                    row["actor_depot"] = actor.get("depot_code") if actor else None
                    out.append(row)
            return out
        if "from complaint_updates cu" in s and "where c.reporter_user_id =" in s:
            uid = int(params[0])
            my_ids = {c["id"] for c in self.complaints if c.get("reporter_user_id") == uid}
            out = []
            for u in self.updates:
                if u["complaint_id"] in my_ids and not u.get("is_internal"):
                    comp = next(c for c in self.complaints if c["id"] == u["complaint_id"])
                    actor = next((usr for usr in self.users if usr["id"] == u.get("actor_user_id")), None)
                    out.append(
                        {
                            "id": u["id"],
                            "tracking_code": comp["tracking_code"],
                            "route_number": comp["route_number"],
                            "district": comp["district"],
                            "previous_status": u["previous_status"],
                            "new_status": u["new_status"],
                            "remarks": u["remarks"],
                            "created_at": u["created_at"],
                            "actor_name": actor["full_name"] if actor else None,
                            "actor_role": actor["role"] if actor else None,
                        }
                    )
            return out
        return []

    def execute_write(self, sql: str, params=()):
        s = " ".join(sql.split()).lower()
        if s.startswith("insert into users") and "'citizen'" in s:
            uid = self.next_user_id
            self.next_user_id += 1
            self.users.append(
                {
                    "id": uid,
                    "full_name": params[0],
                    "email": params[1],
                    "phone": params[2],
                    "password_hash": params[3],
                    "role": "citizen",
                    "depot_code": None,
                    "preferred_language": params[4],
                    "phone_verified": int(params[5]) if len(params) > 5 else 0,
                    "privacy_consent": 1,
                    "is_active": 1,
                    "created_at": datetime.utcnow(),
                    "last_login_at": None,
                }
            )
            return uid
        if s.startswith("insert into users"):
            uid = self.next_user_id
            self.next_user_id += 1
            self.users.append(
                {
                    "id": uid,
                    "full_name": params[0],
                    "email": params[1],
                    "phone": params[2],
                    "password_hash": params[3],
                    "role": params[4],
                    "depot_code": params[5],
                    "preferred_language": params[6],
                    "privacy_consent": 1,
                    "is_active": 1,
                    "created_at": datetime.utcnow(),
                    "last_login_at": None,
                }
            )
            return uid
        if s.startswith("insert into user_sessions"):
            sid = len(self.sessions) + 1
            self.sessions.append(
                {
                    "id": sid,
                    "user_id": int(params[0]),
                    "token_jti": params[1],
                    "remember_me": params[2],
                    "expires_at": datetime.strptime(params[5], "%Y-%m-%d %H:%M:%S"),
                    "revoked_at": None,
                }
            )
            return sid
        if s.startswith("insert into login_attempts"):
            self.attempts.append(params)
            return len(self.attempts)
        if s.startswith("insert into otp_verifications"):
            oid = len(self.otp_verifications) + 1
            self.otp_verifications.append(
                {
                    "id": oid,
                    "phone": params[0],
                    "purpose": params[1],
                    "otp_hash": params[2],
                    "verified_token_hash": None,
                    "attempts": 0,
                    "max_attempts": int(params[3]),
                    "expires_at": datetime.strptime(params[4], "%Y-%m-%d %H:%M:%S"),
                    "verified_at": None,
                    "consumed_at": None,
                }
            )
            return oid
        if s.startswith("update otp_verifications set consumed_at = utc_timestamp where phone ="):
            for o in self.otp_verifications:
                if o["phone"] == params[0] and o["purpose"] == params[1] and o.get("consumed_at") is None:
                    o["consumed_at"] = datetime.utcnow()
            return 0
        if s.startswith("update otp_verifications set attempts = attempts + 1"):
            for o in self.otp_verifications:
                if o["id"] == int(params[0]):
                    o["attempts"] = int(o.get("attempts") or 0) + 1
            return 0
        if s.startswith("update otp_verifications set verified_at = utc_timestamp, verified_token_hash"):
            for o in self.otp_verifications:
                if o["id"] == int(params[1]):
                    o["verified_at"] = datetime.utcnow()
                    o["verified_token_hash"] = params[0]
            return 0
        if s.startswith("update otp_verifications set verified_at = utc_timestamp, consumed_at"):
            for o in self.otp_verifications:
                if o["id"] == int(params[0]):
                    o["verified_at"] = datetime.utcnow()
                    o["consumed_at"] = datetime.utcnow()
            return 0
        if s.startswith("update otp_verifications set consumed_at = utc_timestamp where id"):
            for o in self.otp_verifications:
                if o["id"] == int(params[0]):
                    o["consumed_at"] = datetime.utcnow()
            return 0
        if s.startswith("update users set phone_verified = 1"):
            uid = int(params[0])
            for u in self.users:
                if u["id"] == uid:
                    u["phone_verified"] = 1
                    u["last_login_at"] = datetime.utcnow()
            return 0
        if s.startswith("update users set last_login_at"):
            for u in self.users:
                if u["id"] == int(params[0]):
                    u["last_login_at"] = datetime.utcnow()
            return 0
        if s.startswith("update user_sessions set revoked_at = utc_timestamp where token_jti"):
            for x in self.sessions:
                if x["token_jti"] == params[0]:
                    x["revoked_at"] = datetime.utcnow()
            return 0
        if s.startswith("update user_sessions set revoked_at = utc_timestamp where user_id"):
            for x in self.sessions:
                if x["user_id"] == int(params[0]) and x["revoked_at"] is None:
                    x["revoked_at"] = datetime.utcnow()
            return 0
        if s.startswith("insert into password_reset_tokens"):
            rid = len(self.reset_tokens) + 1
            self.reset_tokens.append(
                {
                    "id": rid,
                    "user_id": int(params[0]),
                    "token_hash": params[1],
                    "expires_at": datetime.strptime(params[2], "%Y-%m-%d %H:%M:%S"),
                    "used_at": None,
                }
            )
            return rid
        if s.startswith("update users set password_hash"):
            for u in self.users:
                if u["id"] == int(params[1]):
                    u["password_hash"] = params[0]
            return 0
        if s.startswith("update password_reset_tokens set used_at"):
            for r in self.reset_tokens:
                if r["id"] == int(params[0]):
                    r["used_at"] = datetime.utcnow()
            return 0
        if s.startswith("update users set role"):
            for u in self.users:
                if u["id"] == int(params[3]):
                    u["role"] = params[0]
                    if params[1] is not None:
                        u["depot_code"] = params[1]
                    u["is_active"] = params[2]
            return 0
        if s.startswith("update users set full_name"):
            for u in self.users:
                if u["id"] == int(params[3]):
                    u["full_name"] = params[0]
                    u["email"] = params[1]
                    u["preferred_language"] = params[2]
            return 0
        if s.startswith("insert into complaint_id_counters"):
            year = int(params[0])
            if year not in self.id_counters:
                self.id_counters[year] = int(params[1])
            return 0
        if s.startswith("update complaint_id_counters set last_seq"):
            self.id_counters[int(params[1])] = int(params[0])
            return 0
        if s.startswith("insert into complaint_id_registry"):
            code = params[0]
            if any(r["complaint_id_code"] == code for r in self.id_registry):
                raise DatabaseError("Duplicate registry code", details={"mysql_code": 1062})
            rid = len(self.id_registry) + 1
            self.id_registry.append(
                {
                    "id": rid,
                    "complaint_id_code": code,
                    "seq_year": int(params[1]),
                    "seq_number": int(params[2]),
                    "complaint_row_id": None,
                    "reporter_user_id": params[3],
                    "created_at": datetime.utcnow(),
                }
            )
            return rid
        if s.startswith("update complaint_id_registry set complaint_row_id"):
            for r in self.id_registry:
                if r["id"] == int(params[1]):
                    r["complaint_row_id"] = int(params[0])
            return 0
        if s.startswith("insert into complaints"):
            tracking_code = params[0]
            idempotency_key = params[1]
            if tracking_code and any(c["tracking_code"] == tracking_code for c in self.complaints):
                raise DatabaseError("Duplicate tracking code", details={"mysql_code": 1062})
            if idempotency_key and any(c.get("idempotency_key") == idempotency_key for c in self.complaints):
                raise DatabaseError("Duplicate idempotency key", details={"mysql_code": 1062})
            cid = self.next_complaint_id
            self.next_complaint_id += 1
            now = datetime.strptime(params[21], "%Y-%m-%d %H:%M:%S") if len(params) > 21 else datetime.utcnow()
            self.complaints.append(
                {
                    "id": cid,
                    "tracking_code": tracking_code,
                    "idempotency_key": idempotency_key,
                    "reporter_user_id": params[2],
                    "reporter_name": params[3],
                    "reporter_phone": params[4],
                    "reporter_email": params[5],
                    "assigned_officer_id": None,
                    "bus_registration": params[6],
                    "route_number": params[7],
                    "district": params[8],
                    "town_area": params[9],
                    "boarding_stop": params[10],
                    "latitude": params[11],
                    "longitude": params[12],
                    "location_source": params[13],
                    "location_consent": params[14],
                    "incident_time": datetime.strptime(params[15], "%Y-%m-%d %H:%M:%S"),
                    "category": params[16],
                    "priority": params[17],
                    "status": "submitted",
                    "language_code": params[18],
                    "description": params[19],
                    "is_anonymous": params[20],
                    "assigned_at": None,
                    "officer_accepted_at": None,
                    "investigation_findings": None,
                    "action_taken_summary": None,
                    "info_requested_at": None,
                    "info_request_note": None,
                    "closure_reason": None,
                    "created_at": now,
                    "updated_at": now,
                }
            )
            return cid
        if s.startswith("update complaints set tracking_code"):
            for c in self.complaints:
                if c["id"] == int(params[1]):
                    c["tracking_code"] = params[0]
            return 0
        if s.startswith("insert into complaint_drafts"):
            did = len(self.drafts) + 1
            self.drafts.append(
                {
                    "id": did,
                    "user_id": int(params[0]),
                    "current_step": int(params[1]),
                    "draft_json": params[2],
                    "updated_at": datetime.utcnow(),
                }
            )
            return did
        if s.startswith("update complaint_drafts set"):
            for d in self.drafts:
                if d["user_id"] == int(params[2]):
                    d["current_step"] = int(params[0])
                    d["draft_json"] = params[1]
                    d["updated_at"] = datetime.utcnow()
            return 0
        if s.startswith("delete from complaint_drafts"):
            self.drafts = [d for d in self.drafts if d["user_id"] != int(params[0])]
            return 0
        if s.startswith("insert into voice_transcripts"):
            vid = len(self.voice_transcripts) + 1
            self.voice_transcripts.append(
                {
                    "id": vid,
                    "complaint_id": int(params[0]) if params[0] is not None else None,
                    "language_code": params[1],
                    "transcript_text": params[2],
                    "duration_seconds": int(params[3] or 0),
                    "created_at": datetime.utcnow(),
                }
            )
            return vid
        if s.startswith("insert into complaint_evidence"):
            eid = len(self.evidence) + 1
            self.evidence.append(
                {
                    "id": eid,
                    "complaint_id": int(params[0]),
                    "file_name": params[1],
                    "file_type": params[2],
                    "media_kind": params[3],
                    "file_size_bytes": params[4] if len(params) > 4 else 1024,
                    "storage_path": params[5] if len(params) > 5 else None,
                    "sha256_hash": params[6] if len(params) > 6 else None,
                    "scan_status": params[7] if len(params) > 7 else "clean",
                    "notes": None,
                    "uploaded_at": datetime.utcnow(),
                }
            )
            return eid
        if s.startswith("update users set full_name = %s, preferred_language = %s where id = %s"):
            for u in self.users:
                if u["id"] == int(params[2]):
                    u["full_name"] = params[0]
                    u["preferred_language"] = params[1]
            return 0
        if s.startswith("update complaints set assigned_officer_id"):
            for c in self.complaints:
                if c["id"] == int(params[4]):
                    c["assigned_officer_id"] = int(params[0])
                    c["assigned_at"] = datetime.strptime(params[1], "%Y-%m-%d %H:%M:%S")
                    c["status"] = params[2]
                    c["updated_at"] = datetime.strptime(params[3], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set officer_accepted_at = coalesce(officer_accepted_at, %s), status = %s, action_taken_summary = coalesce"):
            for c in self.complaints:
                if c["id"] == int(params[6]):
                    if not c.get("officer_accepted_at"):
                        c["officer_accepted_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
                    c["status"] = params[1]
                    if params[2] is not None:
                        c["action_taken_summary"] = params[2]
                    if params[3] is not None:
                        c["investigation_findings"] = params[3]
                    if params[4] is not None:
                        c["closure_reason"] = params[4]
                    c["updated_at"] = datetime.strptime(params[5], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set officer_accepted_at = coalesce(officer_accepted_at, %s), investigation_findings"):
            for c in self.complaints:
                if c["id"] == int(params[5]):
                    if not c.get("officer_accepted_at"):
                        c["officer_accepted_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
                    c["investigation_findings"] = params[1]
                    if params[2] is not None:
                        c["action_taken_summary"] = params[2]
                    c["status"] = params[3]
                    c["updated_at"] = datetime.strptime(params[4], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set officer_accepted_at = coalesce(officer_accepted_at, %s), status = %s, updated_at"):
            for c in self.complaints:
                if c["id"] == int(params[3]):
                    if not c.get("officer_accepted_at"):
                        c["officer_accepted_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
                    c["status"] = params[1]
                    c["updated_at"] = datetime.strptime(params[2], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set info_requested_at"):
            for c in self.complaints:
                if c["id"] == int(params[3]):
                    c["info_requested_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
                    c["info_request_note"] = params[1]
                    c["updated_at"] = datetime.strptime(params[2], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set updated_at = %s where id = %s"):
            for c in self.complaints:
                if c["id"] == int(params[1]):
                    c["updated_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set status = 'urgent', priority = 'high'"):
            for c in self.complaints:
                if c["id"] == int(params[1]):
                    c["status"] = "urgent"
                    c["priority"] = "high"
                    c["updated_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("insert into complaint_department_routing"):
            cid = int(params[0])
            self.routing_records[cid] = {
                "complaint_id": cid,
                "tracking_code": params[1],
                "bus_operator": params[2],
                "department_code": params[3],
                "department_name": params[4],
                "authority_office": params[5],
                "official_channels_json": params[6],
                "external_integration_available": 0,
                "external_submission_confirmed": 0,
                "external_channel": None,
                "external_reference_number": None,
                "external_notes": None,
                "external_confirmed_at": None,
                "escalated_at": None,
                "escalation_reason": None,
            }
            return cid
        if s.startswith("update complaint_department_routing set bus_operator ="):
            cid = int(params[6])
            rec = self.routing_records.setdefault(cid, {"complaint_id": cid})
            if params[0] is not None:
                rec["bus_operator"] = params[0]
            rec["department_code"] = params[1]
            rec["department_name"] = params[2]
            rec["authority_office"] = params[3]
            rec["official_channels_json"] = params[4]
            return 0
        if s.startswith("update complaint_department_routing set external_submission_confirmed ="):
            cid = int(params[7])
            rec = self.routing_records.setdefault(cid, {"complaint_id": cid})
            rec["external_submission_confirmed"] = int(params[0])
            rec["external_channel"] = params[1]
            rec["external_reference_number"] = params[2]
            rec["external_notes"] = params[3]
            rec["external_confirmed_at"] = (
                datetime.strptime(params[4], "%Y-%m-%d %H:%M:%S") if params[4] else None
            )
            rec["external_confirmed_by"] = params[5]
            return 0
        if s.startswith("update complaint_department_routing set escalated_at ="):
            cid = int(params[4])
            rec = self.routing_records.setdefault(cid, {"complaint_id": cid})
            rec["escalated_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
            rec["escalation_reason"] = params[1]
            rec["escalated_by"] = params[2]
            return 0
        if s.startswith("update complaints set status = %s, closure_reason"):
            for c in self.complaints:
                if c["id"] == int(params[3]):
                    c["status"] = params[0]
                    if params[1] is not None:
                        c["closure_reason"] = params[1]
                    c["updated_at"] = datetime.strptime(params[2], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set status"):
            for c in self.complaints:
                if c["id"] == int(params[3]):
                    c["status"] = params[0]
                    c["assigned_officer_id"] = params[1]
                    c["updated_at"] = datetime.strptime(params[2], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("insert into complaint_updates"):
            uid = len(self.updates) + 1
            if len(params) >= 8:
                self.updates.append(
                    {
                        "id": uid,
                        "complaint_id": int(params[0]),
                        "actor_user_id": params[1],
                        "previous_status": params[2],
                        "new_status": params[3],
                        "entry_kind": params[4],
                        "remarks": params[5],
                        "is_internal": 1 if params[6] else 0,
                        "created_at": datetime.strptime(params[7], "%Y-%m-%d %H:%M:%S"),
                    }
                )
            elif len(params) >= 7:
                self.updates.append(
                    {
                        "id": uid,
                        "complaint_id": int(params[0]),
                        "actor_user_id": params[1],
                        "previous_status": params[2],
                        "new_status": params[3],
                        "entry_kind": "status_update",
                        "remarks": params[4],
                        "is_internal": 1 if params[5] else 0,
                        "created_at": datetime.strptime(params[6], "%Y-%m-%d %H:%M:%S"),
                    }
                )
            elif len(params) >= 6:
                self.updates.append(
                    {
                        "id": uid,
                        "complaint_id": int(params[0]),
                        "actor_user_id": params[1],
                        "previous_status": params[2],
                        "new_status": params[3],
                        "remarks": params[4],
                        "is_internal": 0,
                        "created_at": datetime.strptime(params[5], "%Y-%m-%d %H:%M:%S"),
                    }
                )
            else:
                self.updates.append(
                    {
                        "id": uid,
                        "complaint_id": int(params[0]),
                        "actor_user_id": params[1],
                        "previous_status": None,
                        "new_status": "submitted",
                        "remarks": params[2],
                        "is_internal": 0,
                        "created_at": datetime.strptime(params[3], "%Y-%m-%d %H:%M:%S")
                        if len(params) >= 4
                        else datetime.utcnow(),
                    }
                )
            return uid
        if s.startswith("insert into admin_audit_logs"):
            aid = len(self.audit_logs) + 1
            self.audit_logs.append(
                {
                    "id": aid,
                    "actor_user_id": params[0],
                    "action_type": params[1],
                    "target_type": params[2],
                    "target_id": params[3],
                    "summary": params[4],
                    "details_json": params[5],
                    "ip_address": params[6],
                    "created_at": datetime.strptime(params[7], "%Y-%m-%d %H:%M:%S"),
                }
            )
            return aid
        if s.startswith("insert into admin_settings"):
            self.settings[str(params[0])] = str(params[1])
            return 0
        if s.startswith("insert into ai_triage_logs"):
            lid = len(self.ai_logs) + 1
            self.ai_logs.append(
                {
                    "id": lid,
                    "complaint_id": int(params[0]),
                    "suggested_category": params[1],
                    "suggested_priority": params[2],
                    "confidence_score": params[3],
                    "language_detected": params[4],
                    "extracted_keywords": params[5],
                    "ai_summary": params[6],
                    "model_version": params[7],
                    "final_category": params[8],
                    "human_decision": "pending",
                    "reviewer_user_id": None,
                    "review_remarks": None,
                    "reviewed_at": None,
                    "created_at": datetime.strptime(params[9], "%Y-%m-%d %H:%M:%S"),
                }
            )
            return lid
        if s.startswith("update ai_triage_logs set final_category = %s, human_decision = %s"):
            lid = int(params[5])
            for item in self.ai_logs:
                if item["id"] == lid:
                    item["final_category"] = params[0]
                    item["human_decision"] = params[1]
                    item["reviewer_user_id"] = int(params[2])
                    item["review_remarks"] = params[3]
                    item["reviewed_at"] = datetime.strptime(params[4], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update complaints set category = %s, updated_at = %s where id = %s"):
            cid = int(params[2])
            for c in self.complaints:
                if c["id"] == cid:
                    c["category"] = params[0]
                    c["updated_at"] = datetime.strptime(params[1], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("insert into complaint_recurrence_reviews"):
            ckey = params[0]
            self.recurrence_reviews[ckey] = {
                "cluster_key": ckey,
                "cluster_type": params[1],
                "complaint_codes_json": params[2],
                "decision": params[3],
                "review_notes": params[4],
                "reviewer_user_id": int(params[5]),
                "reviewed_at": datetime.strptime(params[6], "%Y-%m-%d %H:%M:%S"),
            }
            return len(self.recurrence_reviews)
        if s.startswith("insert into notifications"):
            nid = len(self.notifications) + 1
            self.notifications.append(
                {
                    "id": nid,
                    "recipient_user_id": int(params[0]),
                    "recipient_role": params[1],
                    "complaint_id": params[2],
                    "tracking_code": params[3],
                    "event_type": params[4],
                    "title": params[5],
                    "preview_text": params[6],
                    "dedup_key": params[7],
                    "is_read": 0,
                    "read_at": None,
                    "created_at": datetime.strptime(params[8], "%Y-%m-%d %H:%M:%S"),
                }
            )
            return nid
        if s.startswith("insert into notification_deliveries"):
            did = len(self.notification_deliveries) + 1
            self.notification_deliveries.append(
                {
                    "id": did,
                    "notification_id": int(params[0]),
                    "channel": params[1],
                    "status": params[2],
                    "provider_name": params[3],
                    "error_message": params[4],
                    "attempted_at": datetime.strptime(params[5], "%Y-%m-%d %H:%M:%S"),
                }
            )
            return did
        if s.startswith("update notifications set is_read = 1") and "where id =" in s:
            nid, uid = int(params[1]), int(params[2])
            for n in self.notifications:
                if n["id"] == nid and n["recipient_user_id"] == uid:
                    n["is_read"] = 1
                    n["read_at"] = n["read_at"] or datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("update notifications set is_read = 1"):
            uid = int(params[1])
            for n in self.notifications:
                if n["recipient_user_id"] == uid and not n["is_read"]:
                    n["is_read"] = 1
                    n["read_at"] = datetime.strptime(params[0], "%Y-%m-%d %H:%M:%S")
            return 0
        if s.startswith("insert into notification_preferences"):
            uid = int(params[0])
            self.notification_preferences[uid] = {
                "user_id": uid,
                "in_app_enabled": params[1],
                "email_enabled": params[2],
                "sms_enabled": params[3],
                "status_updates_enabled": params[4],
                "escalation_alerts_enabled": params[5],
            }
            return uid
        if s.startswith("insert into escalation_rules"):
            rid = len(self.escalation_rules) + 1
            self.escalation_rules.append(
                {
                    "id": rid,
                    "rule_code": params[0],
                    "rule_name": params[1],
                    "trigger_condition": params[2],
                    "threshold_hours": int(params[3]),
                    "target_role": params[4],
                    "is_active": int(params[5]),
                    "service_policy_note": params[6],
                }
            )
            return rid
        if s.startswith("update escalation_rules set threshold_hours"):
            code = params[4]
            for r in self.escalation_rules:
                if r["rule_code"] == code:
                    r["threshold_hours"] = int(params[0])
                    r["is_active"] = int(params[1])
                    if params[2]:
                        r["service_policy_note"] = params[2]
            return 0
        if s.startswith("insert into privacy_requests"):
            pid = len(self.privacy_requests) + 1
            self.privacy_requests.append(
                {
                    "id": pid,
                    "user_id": int(params[0]),
                    "request_type": params[1],
                    "status": "pending_review",
                    "reason": params[2],
                    "reviewer_note": None,
                    "created_at": datetime.utcnow(),
                    "resolved_at": None,
                }
            )
            return pid
        return 0

    def run_in_transaction(self, fn):
        store = self

        class _Cursor:
            def __init__(self):
                self.lastrowid = 0
                self._rows = []

            def execute(self, sql: str, params=()):
                s = " ".join(sql.split()).lower()
                self._rows = []
                if s.startswith("select last_seq from complaint_id_counters"):
                    yr = int(params[0])
                    if yr in store.id_counters:
                        self._rows = [{"last_seq": store.id_counters[yr]}]
                    return
                if s.startswith("select 1 as hit from complaint_id_registry"):
                    code = params[0]
                    if any(r["complaint_id_code"] == code for r in store.id_registry):
                        self._rows = [{"hit": 1}]
                    return
                if s.startswith("select 1 as hit from complaints where tracking_code"):
                    code = params[0]
                    if any(c.get("tracking_code") == code for c in store.complaints):
                        self._rows = [{"hit": 1}]
                    return
                if s.startswith("select"):
                    if "from users where role = 'admin'" in s:
                        self._rows = store.query_all(sql, params)
                    else:
                        row = store.query_one(sql, params)
                        self._rows = [row] if row is not None else []
                    return
                self.lastrowid = store.execute_write(sql, params)

            def fetchone(self):
                return self._rows[0] if self._rows else None

            def fetchall(self):
                return list(self._rows)

        with self.lock:
            snap = copy.deepcopy(
                (
                    self.next_complaint_id,
                    self.complaints,
                    self.evidence,
                    self.updates,
                    self.drafts,
                    self.id_counters,
                    self.id_registry,
                    self.routing_records,
                )
            )
            try:
                return fn(_Cursor())
            except Exception:
                (
                    self.next_complaint_id,
                    self.complaints,
                    self.evidence,
                    self.updates,
                    self.drafts,
                    self.id_counters,
                    self.id_registry,
                    self.routing_records,
                ) = snap
                raise


@pytest.fixture()
def store(monkeypatch):
    auth_rate_limiter.reset_all()
    mem = InMemoryAuthStore()

    from app.auth import routes as auth_routes
    from app.admin import routes as admin_routes
    from app.passenger import routes as passenger_routes
    from app.complaints import routes as complaint_routes
    from app.evidence import routes as evidence_routes
    from app.evidence import service as evidence_service
    from app.locations import routes as location_routes
    from app.officer import routes as officer_routes
    from app.ai import routes as ai_routes
    from app.ai import service as ai_service_mod
    from app.analytics import routes as analytics_routes
    from app.notifications import routes as notif_routes
    from app.notifications import service as notif_service
    from app.routing import routes as routing_routes
    from app.routing import service as routing_service
    from app.common import audit as common_audit
    from app.common import decorators as auth_decorators

    for mod in (
        auth_routes,
        admin_routes,
        passenger_routes,
        complaint_routes,
        evidence_routes,
        evidence_service,
        location_routes,
        officer_routes,
        ai_routes,
        ai_service_mod,
        analytics_routes,
        notif_routes,
        notif_service,
        routing_routes,
        routing_service,
        common_audit,
        auth_decorators,
    ):
        if hasattr(mod, "query_one"):
            monkeypatch.setattr(mod, "query_one", mem.query_one)
        if hasattr(mod, "query_all"):
            monkeypatch.setattr(mod, "query_all", mem.query_all)
        if hasattr(mod, "execute_write"):
            monkeypatch.setattr(mod, "execute_write", mem.execute_write)
        if hasattr(mod, "run_in_transaction"):
            monkeypatch.setattr(mod, "run_in_transaction", mem.run_in_transaction)
    return mem


@pytest.fixture()
def client(store, tmp_path):
    app = create_app("testing")
    app.config["UPLOAD_FOLDER"] = tmp_path / "private_evidence"
    return app.test_client()


def test_root_index(client):
    res = client.get("/")
    assert res.status_code == 200
    assert res.get_json()["health_endpoint"] == "/api/v1/health"


def test_domain_metadata_loads(client):
    res = client.get("/api/v1/meta/domain")
    assert res.status_code == 200
    assert len(res.get_json()["data"]["complaintCategories"]) >= 5


def test_404_centralized_error_handler(client):
    res = client.get("/api/v1/does-not-exist")
    assert res.status_code == 404
    assert res.get_json()["error"]["code"] == "NOT_FOUND"


def test_ai_triage_tamil_and_english(client):
    res = client.post(
        "/api/v1/ai/triage-preview",
        json={"text": "இலவச பேருந்து பயணச் சீட்டு மறுக்கப்பட்டது"},
    )
    assert res.status_code == 200
    data = res.get_json()["data"]
    assert data["language_detected"] == "ta"
    assert data["suggested_category"] == "free_bus_refusal"
    assert data["suggested_priority"] == "high"


def test_passenger_registration_hashes_password_and_sets_cookie(client, store):
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Priya Natarajan",
            "phone": "9876543210",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "preferred_language": "ta",
            "privacy_consent": True,
        },
    )
    assert res.status_code == 201
    body = res.get_json()
    assert body["data"]["user"]["role"] == "citizen"
    assert body["data"]["user"]["preferred_language"] == "ta"
    assert body["data"]["token"]

    saved = next(u for u in store.users if u["phone"] == "9876543210")
    assert saved["password_hash"].startswith("$argon2id$")
    assert saved["password_hash"] != "StrongPassword@123"
    assert "HttpOnly" in res.headers.get("Set-Cookie", "")


def test_public_registration_blocks_privileged_roles(client):
    res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Rogue User",
            "phone": "9876500001",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
            "role": "admin",
        },
    )
    assert res.status_code == 403
    assert res.get_json()["error"]["code"] == "FORBIDDEN"


def test_spoofed_headers_rejected_and_rbac_enforced(client):
    # Fake token with X-User-Role header must be rejected
    spoof = client.get(
        "/api/v1/admin/overview",
        headers={"Authorization": "Bearer fake-token", "X-User-Role": "admin"},
    )
    assert spoof.status_code == 401

    # Registered citizen cannot access admin routes
    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Ananya",
            "phone": "9123456780",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    citizen_token = reg.get_json()["data"]["token"]
    forbidden = client.get(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {citizen_token}"},
    )
    assert forbidden.status_code == 403

    # Admin login succeeds and can create officer account
    admin_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!", "remember_me": True},
    )
    assert admin_login.status_code == 200
    admin_token = admin_login.get_json()["data"]["token"]

    create_officer = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={
            "full_name": "Meenakshi Officer",
            "phone": "9840044556",
            "email": "officer@womenbusrights.org",
            "role": "officer",
            "depot_code": "TBM-04",
            "password": "OfficerPass@123",
        },
    )
    assert create_officer.status_code == 201
    assert create_officer.get_json()["data"]["user"]["role"] == "officer"


def test_login_rate_limiting_and_logout_revocation(client):
    for _ in range(5):
        bad = client.post(
            "/api/v1/auth/login",
            json={"identifier": "9840011223", "password": "WrongPassword!1"},
        )
        assert bad.status_code == 401

    locked = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9840011223", "password": "Admin@1234!"},
    )
    assert locked.status_code == 429
    assert locked.get_json()["error"]["code"] == "RATE_LIMITED"
    assert "Retry-After" in locked.headers

    # Valid login via email (distinct bucket) then logout revokes session
    ok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    )
    assert ok.status_code == 200
    token = ok.get_json()["data"]["token"]

    me_before = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_before.status_code == 200

    out = client.post("/api/v1/auth/logout", headers={"Authorization": f"Bearer {token}"})
    assert out.status_code == 200

    me_after = client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert me_after.status_code == 401


def test_password_reset_workflow_revokes_old_sessions(client):
    login_res = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9840011223", "password": "Admin@1234!"},
    )
    old_token = login_res.get_json()["data"]["token"]

    forgot_res = client.post("/api/v1/auth/forgot-password", json={"identifier": "9840011223"})
    assert forgot_res.status_code == 200
    reset_token = forgot_res.get_json()["data"]["dev_reset_token"]

    reset_res = client.post(
        "/api/v1/auth/reset-password",
        json={
            "token": reset_token,
            "password": "NewStrongPass@999",
            "confirm_password": "NewStrongPass@999",
        },
    )
    assert reset_res.status_code == 200

    # Old session must be revoked
    assert client.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {old_token}"}).status_code == 401

    # Single-use reset token cannot be reused
    reuse_res = client.post(
        "/api/v1/auth/reset-password",
        json={
            "token": reset_token,
            "password": "AnotherPass@999",
            "confirm_password": "AnotherPass@999",
        },
    )
    assert reuse_res.status_code == 422

    # Old password fails, new password succeeds
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
        ).status_code
        == 401
    )
    assert (
        client.post(
            "/api/v1/auth/login",
            json={"identifier": "admin@womenbusrights.org", "password": "NewStrongPass@999"},
        ).status_code
        == 200
    )


def test_passenger_dashboard_privacy_and_details(client):
    # Register Passenger A & Passenger B
    reg_a = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Passenger A",
            "phone": "9811111111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok_a = reg_a.get_json()["data"]["token"]

    reg_b = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Passenger B",
            "phone": "9822222222",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok_b = reg_b.get_json()["data"]["token"]

    # Passenger A submits complaint with district & evidence
    comp_a = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={
            "route_number": "21G",
            "district": "Chennai",
            "boarding_stop": "Guindy",
            "category": "free_bus_refusal",
            "description": "Zero-ticket refused on route 21G.",
            "evidence_filenames": ["ticket-proof.jpg"],
        },
    )
    assert comp_a.status_code == 201
    code_a = comp_a.get_json()["data"]["tracking_code"]

    # Passenger B submits a separate complaint
    comp_b = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_b}"},
        json={
            "route_number": "101",
            "district": "Tiruvallur",
            "boarding_stop": "Avadi",
            "category": "bus_skip",
            "description": "Bus did not stop for women commuters.",
        },
    )
    assert comp_b.status_code == 201
    code_b = comp_b.get_json()["data"]["tracking_code"]

    # Passenger A overview only counts Passenger A's complaint
    overview_a = client.get("/api/v1/passenger/overview", headers={"Authorization": f"Bearer {tok_a}"})
    assert overview_a.status_code == 200
    assert overview_a.get_json()["data"]["stats"]["total_complaints"] == 1
    assert overview_a.get_json()["data"]["recent_complaints"][0]["tracking_code"] == code_a

    # Passenger A can view own complaint details including evidence & timeline
    detail_a = client.get(f"/api/v1/passenger/complaints/{code_a}", headers={"Authorization": f"Bearer {tok_a}"})
    assert detail_a.status_code == 200
    assert detail_a.get_json()["data"]["evidence"][0]["file_name"] == "ticket-proof.jpg"
    assert len(detail_a.get_json()["data"]["timeline"]) == 1

    # Strict privacy: Passenger A cannot view Passenger B's complaint
    forbidden = client.get(f"/api/v1/passenger/complaints/{code_b}", headers={"Authorization": f"Bearer {tok_a}"})
    assert forbidden.status_code == 403

    # Passenger A updates own profile
    prof = client.patch(
        "/api/v1/passenger/profile",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"full_name": "Passenger A Updated", "email": "passa@example.com", "preferred_language": "ta"},
    )
    assert prof.status_code == 200
    assert prof.get_json()["data"]["profile"]["full_name"] == "Passenger A Updated"
    assert prof.get_json()["data"]["profile"]["preferred_language"] == "ta"


def test_complaint_id_generated_post_insert_and_duplicate_prevented(client, store):
    payload = {
        "idempotency_key": "unique-click-guard-001",
        "reporter_name": "Kavya",
        "reporter_phone": "9876543210",
        "district": "Madurai",
        "town_area": "Periyar",
        "route_number": "48A",
        "boarding_stop": "Periyar Bus Stand",
        "incident_date": "2026-12-03",
        "incident_time_only": "08:30",
        "category": "bus_passed_without_stopping",
        "description": "Bus passed Periyar stop without halting for women commuters.",
        "confirmed": True,
    }

    first = client.post("/api/v1/complaints", json=payload)
    assert first.status_code == 201
    first_data = first.get_json()["data"]
    code = first_data["tracking_code"]
    assert re.match(r"^WBR-\d{4}-\d{6}$", code)
    assert first_data["complaint_id"] == code
    assert first_data["category"] == "bus_passed_without_stopping"
    assert first_data["created_at"]
    assert len(store.complaints) == 1

    # Accidental duplicate submission with identical idempotency key must not insert a second row
    second = client.post("/api/v1/complaints", json=payload)
    assert second.status_code == 200
    assert second.get_json()["data"]["duplicate_prevented"] is True
    assert second.get_json()["data"]["tracking_code"] == code
    assert len(store.complaints) == 1


def test_authenticated_draft_and_multipart_evidence_upload(client, store, tmp_path):
    client.application.config["UPLOAD_FOLDER"] = tmp_path

    reg = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Divya",
            "phone": "9899999999",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok = reg.get_json()["data"]["token"]

    # Save draft
    save = client.put(
        "/api/v1/complaints/draft",
        headers={"Authorization": f"Bearer {tok}"},
        json={"current_step": 3, "draft": {"district": "Chennai", "route_number": "21G"}},
    )
    assert save.status_code == 200

    loaded = client.get("/api/v1/complaints/draft", headers={"Authorization": f"Bearer {tok}"})
    assert loaded.get_json()["data"]["has_draft"] is True
    assert loaded.get_json()["data"]["current_step"] == 3

    # Multipart submission with photo evidence clears draft
    import io
    import json as pyjson

    res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok}"},
        content_type="multipart/form-data",
        data={
            "payload": pyjson.dumps(
                {
                    "idempotency_key": "multi-ev-001",
                    "district": "Chennai",
                    "town_area": "Guindy",
                    "route_number": "21G",
                    "boarding_stop": "Guindy",
                    "category": "refused_travel",
                    "description": "Eligible passenger refused travel on 21G.",
                    "confirmed": True,
                }
            ),
            "evidence": (
                io.BytesIO(b"\xff\xd8\xff\xe0\x00\x10JFIF\x00\x01\x01\x00\x00\x01\x00\x01\x00\x00ticket"),
                "ticket.jpg",
            ),
        },
    )
    assert res.status_code == 201
    assert res.get_json()["data"]["evidence_count"] == 1
    assert store.evidence[0]["media_kind"] == "photo"

    # Draft should be cleared after successful submit
    after = client.get("/api/v1/complaints/draft", headers={"Authorization": f"Bearer {tok}"})
    assert after.get_json()["data"]["has_draft"] is False

    # Evidence config endpoint ready for Module 8
    ev_cfg = client.get("/api/v1/evidence/config")
    assert ev_cfg.status_code == 200
    assert "photo" in ev_cfg.get_json()["data"]["accepted_media_kinds"]


def test_location_consent_validation_bus_stops_and_public_privacy(client, store):
    # Reference bus stops & districts endpoints
    dist_res = client.get("/api/v1/locations/districts")
    assert dist_res.status_code == 200
    assert "Chennai" in dist_res.get_json()["data"]["districts"]

    stops_res = client.get("/api/v1/locations/bus-stops?lat=13.006&lng=80.220")
    assert stops_res.status_code == 200
    stops = stops_res.get_json()["data"]["bus_stops"]
    assert stops[0]["stop_name"] == "Guindy Race Course"
    assert stops[0]["verification_status"] == "reference_only_unverified"

    # Submitting coordinates without location_consent must fail (422)
    no_consent = client.post(
        "/api/v1/complaints",
        json={
            "route_number": "21G",
            "district": "Chennai",
            "town_area": "Guindy",
            "boarding_stop": "Guindy Race Course",
            "category": "bus_passed_without_stopping",
            "description": "Bus did not halt at Guindy Race Course.",
            "latitude": 13.0067,
            "longitude": 80.2206,
            "location_source": "gps",
            "location_consent": False,
        },
    )
    assert no_consent.status_code == 422

    # Out-of-range coordinates must fail (422)
    bad_coords = client.post(
        "/api/v1/complaints",
        json={
            "route_number": "21G",
            "district": "Chennai",
            "town_area": "Guindy",
            "boarding_stop": "Guindy Race Course",
            "category": "bus_passed_without_stopping",
            "description": "Bus did not halt at Guindy Race Course.",
            "latitude": 120.0,
            "longitude": 80.2206,
            "location_source": "manual",
            "location_consent": True,
        },
    )
    assert bad_coords.status_code == 422

    # Valid submission with consent stores coords, while public tracking omits precise lat/lng
    ok = client.post(
        "/api/v1/complaints",
        json={
            "route_number": "21G",
            "district": "Chennai",
            "town_area": "Guindy",
            "boarding_stop": "Guindy Race Course",
            "category": "bus_passed_without_stopping",
            "description": "Bus did not halt at Guindy Race Course.",
            "latitude": 13.0067,
            "longitude": 80.2206,
            "location_source": "gps",
            "location_consent": True,
        },
    )
    assert ok.status_code == 201
    code = ok.get_json()["data"]["tracking_code"]

    public_view = client.get(f"/api/v1/complaints/{code}")
    assert public_view.status_code == 200
    public_comp = public_view.get_json()["data"]["complaint"]
    assert "latitude" not in public_comp
    assert "longitude" not in public_comp


def test_evidence_upload_security_scanning_access_control_and_metadata(client, store, tmp_path):
    import io
    import json as pyjson

    # Register Passenger A (owner), Passenger B (unauthorized), and create an Officer
    reg_a = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kavitha",
            "phone": "9841011111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok_a = reg_a.get_json()["data"]["token"]

    reg_b = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Nithya",
            "phone": "9841022222",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok_b = reg_b.get_json()["data"]["token"]

    admin_login = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    )
    admin_tok = admin_login.get_json()["data"]["token"]
    officer_create = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Revathi",
            "phone": "9841033333",
            "role": "officer",
            "depot_code": "GDY-02",
            "password": "OfficerPass@123",
        },
    )
    assert officer_create.status_code == 201
    officer_id = officer_create.get_json()["data"]["user"]["id"]
    officer_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9841033333", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    valid_payload = pyjson.dumps(
        {
            "idempotency_key": "mod8-sec-001",
            "district": "Chennai",
            "town_area": "Guindy",
            "route_number": "21G",
            "boarding_stop": "Guindy",
            "category": "bus_passed_without_stopping",
            "description": "Bus passed without stopping near Guindy.",
            "confirmed": True,
        }
    )

    # 1. Spoofed PE executable renamed to .jpg must be blocked (422)
    spoof_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        content_type="multipart/form-data",
        data={
            "payload": valid_payload,
            "evidence": (io.BytesIO(b"MZ\x90\x00executable-payload"), "fake-photo.jpg"),
        },
    )
    assert spoof_res.status_code == 422

    # 2. EICAR test signature embedded in file must be blocked (422)
    eicar_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        content_type="multipart/form-data",
        data={
            "payload": valid_payload,
            "evidence": (
                io.BytesIO(b"ID3X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"),
                "note.mp3",
            ),
        },
    )
    assert eicar_res.status_code == 422

    # 3. Embedded HTML/script payload disguised as .png must be blocked (422)
    script_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        content_type="multipart/form-data",
        data={
            "payload": valid_payload,
            "evidence": (io.BytesIO(b"<script>alert(1)</script>"), "xss.png"),
        },
    )
    assert script_res.status_code == 422

    # 4. Valid PNG photo, MP4 video, WAV audio, and WebM audio upload cleanly
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRpng-body"
    mp4_bytes = b"\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00mp42isomvideo-body"
    wav_bytes = b"RIFF\x24\x00\x00\x00WAVEfmt audio-body"
    webm_audio_bytes = b"\x1a\x45\xdf\xa3\x9f\x42\x86\x81\x01webm-audio-body"

    ok_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        content_type="multipart/form-data",
        data={
            "payload": valid_payload,
            "evidence": [
                (io.BytesIO(png_bytes), "../Original Photo!!.png"),
                (io.BytesIO(mp4_bytes), "clip.mp4"),
                (io.BytesIO(wav_bytes), "voice.wav"),
                (io.BytesIO(webm_audio_bytes), "memo.webm", "audio/webm"),
            ],
        },
    )
    assert ok_res.status_code == 201
    ok_data = ok_res.get_json()["data"]
    tracking_code = ok_data["tracking_code"]
    assert ok_data["evidence_count"] == 4
    kinds = [ev["media_kind"] for ev in ok_data["evidence"]]
    assert kinds == ["photo", "video", "audio", "audio"]

    # Storage path uses UUID filename inside private_evidence folder, NOT user filename
    stored_row = store.evidence[0]
    assert stored_row["scan_status"] == "clean"
    assert stored_row["sha256_hash"] is not None
    assert "Original_Photo" not in stored_row["storage_path"]
    assert (tmp_path / "private_evidence" / stored_row["storage_path"]).is_file()

    # Access control on protected file stream & listing
    ev_id = stored_row["id"]
    anon_client = client.application.test_client()
    assert anon_client.get(f"/api/v1/evidence/{ev_id}/file").status_code == 401
    client.delete_cookie("wbr_session")
    assert client.get(
        f"/api/v1/evidence/{ev_id}/file",
        headers={"Authorization": f"Bearer {tok_b}"},
    ).status_code == 403
    assert client.get(
        f"/api/v1/evidence/complaint/{tracking_code}",
        headers={"Authorization": f"Bearer {tok_b}"},
    ).status_code == 403

    owner_file = client.get(
        f"/api/v1/evidence/{ev_id}/file",
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    assert owner_file.status_code == 200
    assert owner_file.data == png_bytes
    assert owner_file.headers.get("X-Content-Type-Options") == "nosniff"
    assert "no-store" in (owner_file.headers.get("Cache-Control") or "")

    # Unassigned officer is rejected (403); once assigned by Admin, Officer can inspect complaint & stream evidence
    assert client.get(
        f"/api/v1/officer/complaints/{tracking_code}",
        headers={"Authorization": f"Bearer {officer_tok}"},
    ).status_code == 403
    assert client.get(
        f"/api/v1/evidence/{ev_id}/file",
        headers={"Authorization": f"Bearer {officer_tok}"},
    ).status_code == 403

    assign_mod8 = client.post(
        f"/api/v1/admin/complaints/{tracking_code}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": officer_id, "remarks": "Assigned for Guindy evidence check."},
    )
    assert assign_mod8.status_code == 200

    officer_detail = client.get(
        f"/api/v1/officer/complaints/{tracking_code}",
        headers={"Authorization": f"Bearer {officer_tok}"},
    )
    assert officer_detail.status_code == 200
    assert len(officer_detail.get_json()["data"]["evidence"]) == 4

    officer_file = client.get(
        f"/api/v1/evidence/{ev_id}/file",
        headers={"Authorization": f"Bearer {officer_tok}"},
    )
    assert officer_file.status_code == 200

    # Follow-up upload: 1 slot left (max 5), adding 1 succeeds, adding a 6th fails (422)
    extra_mp3 = b"ID3\x03\x00\x00\x00\x00\x00\x00audio-mp3-frame"
    add_res = client.post(
        f"/api/v1/evidence/complaint/{tracking_code}",
        headers={"Authorization": f"Bearer {tok_a}"},
        content_type="multipart/form-data",
        data={"evidence": (io.BytesIO(extra_mp3), "followup.mp3")},
    )
    assert add_res.status_code == 201

    overflow_res = client.post(
        f"/api/v1/evidence/complaint/{tracking_code}",
        headers={"Authorization": f"Bearer {tok_a}"},
        content_type="multipart/form-data",
        data={"evidence": (io.BytesIO(extra_mp3), "sixth.mp3")},
    )
    assert overflow_res.status_code == 422


def test_module9_unique_id_non_reuse_concurrency_and_rollback(client, store, tmp_path, monkeypatch):
    from concurrent.futures import ThreadPoolExecutor
    import io
    import json as pyjson

    # 1. Simultaneous submissions create strictly unique WBR-YYYY-XXXXXX codes
    def submit_concurrent(idx: int):
        c = client.application.test_client()
        return c.post(
            "/api/v1/complaints",
            json={
                "idempotency_key": f"concurrent-mod9-{idx}",
                "route_number": "21G",
                "boarding_stop": f"Stop {idx}",
                "category": "bus_passed_without_stopping",
                "description": f"Concurrent complaint submission check #{idx}.",
                "confirmed": True,
            },
        )

    with ThreadPoolExecutor(max_workers=6) as pool:
        responses = list(pool.map(submit_concurrent, range(6)))

    assert all(r.status_code == 201 for r in responses)
    codes = [r.get_json()["data"]["tracking_code"] for r in responses]
    assert len(set(codes)) == 6
    assert all(re.match(r"^WBR-\d{4}-100\d{3}$", code) for code in codes)

    # 2. Deleting issued complaints never allows previously issued IDs to be reused
    highest_seq = max(int(c.rsplit("-", 1)[1]) for c in codes)
    store.complaints.clear()

    after_delete = client.post(
        "/api/v1/complaints",
        json={
            "idempotency_key": "after-delete-mod9",
            "route_number": "27B",
            "boarding_stop": "Koyambedu",
            "category": "driver_failed_to_stop",
            "description": "Submitted after deletion of earlier complaint rows.",
            "confirmed": True,
        },
    )
    assert after_delete.status_code == 201
    new_code = after_delete.get_json()["data"]["tracking_code"]
    assert new_code not in codes
    assert int(new_code.rsplit("-", 1)[1]) == highest_seq + 1
    assert len(store.id_registry) == 7

    # 3. Failure inside transaction rolls back DB state & removes written evidence files cleanly
    orig_execute_write = store.execute_write

    def failing_update_write(sql, params=()):
        if "insert into complaint_updates" in " ".join(sql.split()).lower():
            raise DatabaseError("Simulated DB failure mid-transaction.")
        return orig_execute_write(sql, params)

    monkeypatch.setattr(store, "execute_write", failing_update_write)
    before_count = len(store.complaints)
    before_registry = len(store.id_registry)
    png_bytes = b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDRrollback-test"

    fail_res = client.post(
        "/api/v1/complaints",
        content_type="multipart/form-data",
        data={
            "payload": pyjson.dumps(
                {
                    "idempotency_key": "retry-after-fail-mod9",
                    "route_number": "101",
                    "boarding_stop": "Central",
                    "category": "bus_stop_negligence",
                    "description": "Testing atomic rollback on simulated failure.",
                    "confirmed": True,
                }
            ),
            "evidence": (io.BytesIO(png_bytes), "rollback.png"),
        },
    )
    assert fail_res.status_code == 503
    assert len(store.complaints) == before_count
    assert len(store.id_registry) == before_registry
    assert list((tmp_path / "private_evidence").rglob("*.png")) == []

    # 4. Safe retry with the same idempotency_key succeeds once DB recovers
    monkeypatch.setattr(store, "execute_write", orig_execute_write)
    retry_res = client.post(
        "/api/v1/complaints",
        json={
            "idempotency_key": "retry-after-fail-mod9",
            "route_number": "101",
            "boarding_stop": "Central",
            "category": "bus_stop_negligence",
            "description": "Testing atomic rollback on simulated failure.",
            "confirmed": True,
        },
    )
    assert retry_res.status_code == 201
    retry_code = retry_res.get_json()["data"]["tracking_code"]
    assert int(retry_code.rsplit("-", 1)[1]) == highest_seq + 2


def test_module10_tracking_timeline_privacy_rejection_and_history(client, store):
    # Register Passenger A, Passenger B, and provision Transport Officer
    reg_a = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Revathi Passenger",
            "phone": "9842011111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok_a = reg_a.get_json()["data"]["token"]

    reg_b = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Lakshmi Other",
            "phone": "9842022222",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    tok_b = reg_b.get_json()["data"]["token"]

    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]
    off_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Senthil",
            "phone": "9842033333",
            "role": "officer",
            "depot_code": "KMB-01",
            "password": "OfficerPass@123",
        },
    )
    officer_id = off_res.get_json()["data"]["user"]["id"]
    officer_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9842033333", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    # Passenger A submits two complaints
    comp_1 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={
            "idempotency_key": "mod10-c1",
            "district": "Chennai",
            "town_area": "Koyambedu",
            "route_number": "27B",
            "bus_registration": "TN-01-N-9988",
            "boarding_stop": "Koyambedu CMBT",
            "category": "bus_passed_without_stopping",
            "description": "Private description mentioning specific personal commute details.",
            "latitude": 13.0694,
            "longitude": 80.2054,
            "location_source": "manual",
            "location_consent": True,
            "confirmed": True,
        },
    )
    assert comp_1.status_code == 201
    code_1 = comp_1.get_json()["data"]["tracking_code"]

    # Citizen cannot update complaint status (403)
    forbidden_upd = client.patch(
        f"/api/v1/officer/complaints/{code_1}/status",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={"status": "resolved", "remarks": "Attempted unauthorized status change."},
    )
    assert forbidden_upd.status_code == 403

    # Assign complaint to Officer Senthil before officer transitions
    assert client.post(
        f"/api/v1/admin/complaints/{code_1}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": officer_id, "remarks": "Assigned to Officer Senthil for investigation."},
    ).status_code == 200

    # Officer transitions through full 7-stage pipeline appending preserved history
    transitions = [
        ("received", "Received by central grievance cell."),
        ("under_review", "Reviewed route manifest for 27B."),
        ("assigned", "Assigned to Koyambedu depot inspector."),
        ("investigation", "Inspecting CCTV and trip sheet records."),
        ("action_taken", "Warning memo issued to trip crew."),
        ("closed", "Case verified resolved and closed."),
    ]
    for st, remark in transitions:
        upd = client.patch(
            f"/api/v1/officer/complaints/{code_1}/status",
            headers={"Authorization": f"Bearer {officer_tok}"},
            json={"status": st, "remarks": remark},
        )
        assert upd.status_code == 200

    # Unauthenticated caller sees ONLY limited non-sensitive public tracking fields
    anon_client = client.application.test_client()
    pub_res = anon_client.get(f"/api/v1/complaints/track/{code_1}")
    assert pub_res.status_code == 200
    pub_data = pub_res.get_json()["data"]
    assert pub_data["access_scope"] == "public_limited"
    pub_comp = pub_data["complaint"]
    assert pub_comp["status"] == "closed"
    assert pub_comp["public_remarks"] == "Case verified resolved and closed."
    for sensitive in ("description", "boarding_stop", "bus_registration", "latitude", "longitude", "reporter_phone"):
        assert sensitive not in pub_comp
    # All 8 updates preserved (initial submitted + assign + 6 transitions), without officer names
    assert len(pub_data["timeline"]) == 8
    assert "actor_name" not in pub_data["timeline"][-1]

    # Different passenger (tok_b) also receives limited public scope only
    other_res = anon_client.get(
        f"/api/v1/complaints/{code_1}",
        headers={"Authorization": f"Bearer {tok_b}"},
    )
    assert other_res.status_code == 200
    assert other_res.get_json()["data"]["access_scope"] == "public_limited"
    assert "description" not in other_res.get_json()["data"]["complaint"]

    # Owning passenger (tok_a) receives authorized full view with officer attribution & private description
    owner_res = anon_client.get(
        f"/api/v1/complaints/{code_1}",
        headers={"Authorization": f"Bearer {tok_a}"},
    )
    assert owner_res.status_code == 200
    owner_data = owner_res.get_json()["data"]
    assert owner_data["access_scope"] == "authorized_full"
    assert "Private description" in owner_data["complaint"]["description"]
    assert owner_data["timeline"][-1]["actor_name"] == "Officer Senthil"

    # Second complaint rejected with explanation
    comp_2 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {tok_a}"},
        json={
            "idempotency_key": "mod10-c2",
            "district": "Chennai",
            "route_number": "101",
            "boarding_stop": "Central",
            "category": "other_bus_issue",
            "description": "Incomplete bus timing duplicate submission.",
            "confirmed": True,
        },
    )
    code_2 = comp_2.get_json()["data"]["tracking_code"]
    assert client.post(
        f"/api/v1/admin/complaints/{code_2}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": officer_id, "remarks": "Assigned for verification."},
    ).status_code == 200
    rej_res = client.patch(
        f"/api/v1/officer/complaints/{code_2}/status",
        headers={"Authorization": f"Bearer {officer_tok}"},
        json={"status": "rejected", "remarks": "Duplicate entry for an already active grievance."},
    )
    assert rej_res.status_code == 200

    pub_rej = anon_client.get(f"/api/v1/complaints/{code_2}")
    assert pub_rej.status_code == 200
    assert pub_rej.get_json()["data"]["complaint"]["status"] == "rejected"
    assert "Duplicate entry" in pub_rej.get_json()["data"]["complaint"]["rejection_reason"]


def test_module11_admin_portal_management_officer_assignment_audit_and_security(client, store):
    # Create Citizen and Officer + login Admin
    reg_cit = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Uma Passenger",
            "phone": "9843011111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    cit_id = reg_cit.get_json()["data"]["user"]["id"]
    cit_tok = reg_cit.get_json()["data"]["token"]

    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]

    off_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Karpagam",
            "phone": "9843022222",
            "role": "officer",
            "depot_code": "KMB-09",
            "password": "OfficerPass@123",
        },
    )
    assert off_res.status_code == 201
    officer_id = off_res.get_json()["data"]["user"]["id"]
    off_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9843022222", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    # Security: Citizens and Officers must be blocked (403) from Admin endpoints
    for tok in (cit_tok, off_tok):
        assert client.get("/api/v1/admin/complaints", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
        assert client.get("/api/v1/admin/audit-logs", headers={"Authorization": f"Bearer {tok}"}).status_code == 403
        assert client.get("/api/v1/admin/settings", headers={"Authorization": f"Bearer {tok}"}).status_code == 403

    # Passenger submits 2 complaints (make complaint #1 overdue by 10 days)
    c1 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {cit_tok}"},
        json={
            "idempotency_key": "mod11-c1",
            "district": "Chennai",
            "route_number": "21G",
            "boarding_stop": "Guindy",
            "category": "bus_passed_without_stopping",
            "description": "Overdue complaint awaiting officer review.",
            "confirmed": True,
        },
    )
    assert c1.status_code == 201
    code_1 = c1.get_json()["data"]["tracking_code"]
    store.complaints[0]["created_at"] = datetime.utcnow() - timedelta(days=10)

    c2 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {cit_tok}"},
        json={
            "idempotency_key": "mod11-c2",
            "district": "Madurai",
            "route_number": "48A",
            "boarding_stop": "Periyar Bus Stand",
            "category": "refused_travel",
            "description": "Fresh complaint submitted today in Madurai.",
            "confirmed": True,
        },
    )
    assert c2.status_code == 201
    code_2 = c2.get_json()["data"]["tracking_code"]

    # Overview KPIs & analytics
    ov = client.get("/api/v1/admin/overview", headers={"Authorization": f"Bearer {admin_tok}"})
    assert ov.status_code == 200
    ov_data = ov.get_json()["data"]
    assert ov_data["metrics"]["total_complaints"] == 2
    assert ov_data["metrics"]["new_complaints"] == 2
    assert ov_data["metrics"]["overdue_count"] == 1
    assert len(ov_data["by_month"]) >= 1
    assert len(ov_data["by_district"]) == 2
    assert len(ov_data["by_route"]) == 2

    # Filters & Pagination
    madurai_only = client.get(
        "/api/v1/admin/complaints?district=Madurai&page=1&page_size=5",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert madurai_only.status_code == 200
    assert madurai_only.get_json()["data"]["pagination"]["total"] == 1
    assert madurai_only.get_json()["data"]["complaints"][0]["tracking_code"] == code_2

    overdue_only = client.get(
        "/api/v1/admin/complaints?overdue_only=1",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert overdue_only.status_code == 200
    assert overdue_only.get_json()["data"]["complaints"][0]["tracking_code"] == code_1

    # Reject assigning to Citizen (only authorized officers may be assigned)
    bad_assign = client.post(
        f"/api/v1/admin/complaints/{code_1}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": cit_id},
    )
    assert bad_assign.status_code == 422

    # Assign to authorized Officer succeeds and creates officer assignment record
    good_assign = client.post(
        f"/api/v1/admin/complaints/{code_1}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": officer_id, "remarks": "Assigned to KMB-09 inspector."},
    )
    assert good_assign.status_code == 200
    assert good_assign.get_json()["data"]["status"] == "assigned"

    officers_res = client.get("/api/v1/admin/officers", headers={"Authorization": f"Bearer {admin_tok}"})
    assert officers_res.status_code == 200
    assert len(officers_res.get_json()["data"]["assignments"]) == 1
    assert officers_res.get_json()["data"]["assignments"][0]["tracking_code"] == code_1

    # Add Internal Note — visible ONLY in Admin detail, NEVER leaked on Public Track or Passenger Detail
    note_res = client.post(
        f"/api/v1/admin/complaints/{code_1}/notes",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"note": "INTERNAL CONFID: Escorted crew check with depot manager."},
    )
    assert note_res.status_code == 201

    adm_detail = client.get(
        f"/api/v1/admin/complaints/{code_1}",
        headers={"Authorization": f"Bearer {admin_tok}"},
    ).get_json()["data"]
    assert any(item["is_internal"] and "INTERNAL CONFID" in item["remarks"] for item in adm_detail["timeline"])

    pub_track = client.get(f"/api/v1/complaints/track/{code_1}").get_json()["data"]
    assert not any("INTERNAL CONFID" in (item.get("remarks") or "") for item in pub_track["timeline"])

    psg_detail = client.get(
        f"/api/v1/passenger/complaints/{code_1}",
        headers={"Authorization": f"Bearer {cit_tok}"},
    ).get_json()["data"]
    assert not any("INTERNAL CONFID" in (item.get("remarks") or "") for item in psg_detail["timeline"])

    # Update status with closure reason + update settings + verify Audit Logs
    close_res = client.patch(
        f"/api/v1/admin/complaints/{code_2}/status",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"status": "closed", "remarks": "Resolved after depot counseling.", "reason": "Crew counseled & signed log."},
    )
    assert close_res.status_code == 200

    settings_put = client.put(
        "/api/v1/admin/settings",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"sla_overdue_days": 5, "max_evidence_files": 4, "require_rejection_reason": True, "allow_anonymous_complaints": True},
    )
    assert settings_put.status_code == 200
    assert settings_put.get_json()["data"]["settings"]["sla_overdue_days"] == "5"

    logs_res = client.get("/api/v1/admin/audit-logs", headers={"Authorization": f"Bearer {admin_tok}"})
    assert logs_res.status_code == 200
    actions = {l["action_type"] for l in logs_res.get_json()["data"]["audit_logs"]}
    assert {"CREATE_USER", "ASSIGN_OFFICER", "INTERNAL_NOTE", "UPDATE_STATUS", "UPDATE_SETTINGS"} <= actions

    dist_res = client.get("/api/v1/admin/districts", headers={"Authorization": f"Bearer {admin_tok}"})
    assert dist_res.status_code == 200
    assert len(dist_res.get_json()["data"]["districts"]) >= 38


def test_module12_officer_dashboard_scoping_actions_and_audit(client, store):
    # Create Passenger, two Officers (Officer A assigned, Officer B other), and login Admin
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]

    pass_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Passenger Deepa",
            "phone": "9844011111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    assert pass_res.status_code == 201
    pass_tok = pass_res.get_json()["data"]["token"]

    off_a_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Arul",
            "phone": "9844022222",
            "email": "arul@womenbusrights.org",
            "role": "officer",
            "depot_code": "ADY-03",
            "password": "OfficerPass@123",
        },
    )
    off_a_id = off_a_res.get_json()["data"]["user"]["id"]
    off_a_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9844022222", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    off_b_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Bala",
            "phone": "9844033333",
            "role": "officer",
            "depot_code": "TBM-05",
            "password": "OfficerPass@123",
        },
    )
    off_b_id = off_b_res.get_json()["data"]["user"]["id"]
    off_b_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9844033333", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    # Passenger submits two complaints (one will be assigned to Officer A, one to Officer B)
    c1_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod12-c1",
            "district": "Chennai",
            "town_area": "Adyar",
            "route_number": "23C",
            "bus_registration": "TN-01-N-4455",
            "boarding_stop": "Adyar Depot",
            "category": "bus_passed_without_stopping",
            "description": "Morning MTC 23C skipped waiting women passengers.",
            "confirmed": True,
        },
    )
    assert c1_res.status_code == 201
    code_a = c1_res.get_json()["data"]["tracking_code"]

    c2_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod12-c2",
            "district": "Chengalpattu",
            "town_area": "Tambaram",
            "route_number": "91",
            "boarding_stop": "Tambaram West",
            "category": "driver_failed_to_stop",
            "description": "Driver stopped 50m away from designated bay.",
            "confirmed": True,
        },
    )
    assert c2_res.status_code == 201
    code_b = c2_res.get_json()["data"]["tracking_code"]

    # Assign code_a -> Officer A, code_b -> Officer B
    assert client.post(
        f"/api/v1/admin/complaints/{code_a}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": off_a_id, "remarks": "Assigned to Adyar depot officer."},
    ).status_code == 200
    assert client.post(
        f"/api/v1/admin/complaints/{code_b}/assign",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"officer_id": off_b_id, "remarks": "Assigned to Tambaram depot officer."},
    ).status_code == 200

    # Security: Officer B CANNOT access Officer A's case across detail/accept/notes/findings/request-info/status
    for method, endpoint, body in [
        ("get", f"/api/v1/officer/complaints/{code_a}", None),
        ("post", f"/api/v1/officer/complaints/{code_a}/accept", {}),
        ("post", f"/api/v1/officer/complaints/{code_a}/notes", {"note": "Unauthorized peek"}),
        ("post", f"/api/v1/officer/complaints/{code_a}/findings", {"investigation_findings": "Unauthorized findings"}),
        ("post", f"/api/v1/officer/complaints/{code_a}/request-info", {"message": "Unauthorized ask"}),
        ("patch", f"/api/v1/officer/complaints/{code_a}/status", {"status": "resolved", "remarks": "Unauthorized close"}),
    ]:
        res = getattr(client, method)(
            endpoint,
            headers={"Authorization": f"Bearer {off_b_tok}"},
            json=body,
        )
        assert res.status_code == 403

    # Officer A queue shows ONLY code_a and initial metrics
    q_res = client.get("/api/v1/officer/queue", headers={"Authorization": f"Bearer {off_a_tok}"})
    assert q_res.status_code == 200
    q_data = q_res.get_json()["data"]
    assert [row["tracking_code"] for row in q_data["queue"]] == [code_a]
    assert q_data["metrics"]["assigned_complaints"] == 1
    assert q_data["metrics"]["new_assignments"] == 1
    assert q_data["metrics"]["pending_count"] == 1

    # Officer A workflow: accept -> note (internal) -> findings -> request-info (public) -> status action_taken -> resolved
    acc_res = client.post(
        f"/api/v1/officer/complaints/{code_a}/accept",
        headers={"Authorization": f"Bearer {off_a_tok}"},
        json={"remarks": "Accepted for Adyar depot inspection."},
    )
    assert acc_res.status_code == 200
    assert acc_res.get_json()["data"]["status"] == "investigation"

    note_res = client.post(
        f"/api/v1/officer/complaints/{code_a}/notes",
        headers={"Authorization": f"Bearer {off_a_tok}"},
        json={"note": "Checked Adyar trip register and CCTV camera 2.", "is_internal": True},
    )
    assert note_res.status_code == 201

    find_res = client.post(
        f"/api/v1/officer/complaints/{code_a}/findings",
        headers={"Authorization": f"Bearer {off_a_tok}"},
        json={
            "investigation_findings": "Bus TN-01-N-4455 passed Bay 2 at 08:22 without halting.",
            "action_taken_summary": "Issued show-cause memo and scheduled crew briefing.",
        },
    )
    assert find_res.status_code == 200
    assert find_res.get_json()["data"]["status"] == "action_taken"

    req_info = client.post(
        f"/api/v1/officer/complaints/{code_a}/request-info",
        headers={"Authorization": f"Bearer {off_a_tok}"},
        json={"message": "Please confirm whether the bus was headed toward Besant Nagar."},
    )
    assert req_info.status_code == 200

    res_status = client.patch(
        f"/api/v1/officer/complaints/{code_a}/status",
        headers={"Authorization": f"Bearer {off_a_tok}"},
        json={
            "status": "resolved",
            "remarks": "Crew counseled and mandatory stop compliance order issued.",
            "closure_reason": "Resolved after verified depot action.",
        },
    )
    assert res_status.status_code == 200

    # Verify queue completed_cases & resolved metric updated + timeline preserves internal vs public entries
    q_after = client.get("/api/v1/officer/queue", headers={"Authorization": f"Bearer {off_a_tok}"}).get_json()["data"]
    assert q_after["metrics"]["resolved_count"] == 1
    assert q_after["metrics"]["pending_count"] == 0
    assert [c["tracking_code"] for c in q_after["completed_cases"]] == [code_a]

    detail = client.get(
        f"/api/v1/officer/complaints/{code_a}",
        headers={"Authorization": f"Bearer {off_a_tok}"},
    ).get_json()["data"]
    assert detail["complaint"]["status"] == "resolved"
    assert "show-cause memo" in detail["complaint"]["action_taken_summary"]
    assert any(t["is_internal"] and "CCTV camera 2" in t["remarks"] for t in detail["timeline"])

    # Verify Officer Profile & Evidence list endpoints
    prof_res = client.get("/api/v1/officer/profile", headers={"Authorization": f"Bearer {off_a_tok}"})
    assert prof_res.status_code == 200
    assert prof_res.get_json()["data"]["profile"]["depot_code"] == "ADY-03"
    assert prof_res.get_json()["data"]["metrics"]["resolved_count"] == 1

    ev_res = client.get("/api/v1/officer/evidence", headers={"Authorization": f"Bearer {off_a_tok}"})
    assert ev_res.status_code == 200

    # Verify Admin audit logs recorded every officer investigation action
    logs_res = client.get("/api/v1/admin/audit-logs", headers={"Authorization": f"Bearer {admin_tok}"})
    audit_actions = {l["action_type"] for l in logs_res.get_json()["data"]["audit_logs"]}
    assert {
        "OFFICER_ACCEPT_COMPLAINT",
        "OFFICER_ADD_NOTE",
        "OFFICER_RECORD_FINDINGS",
        "OFFICER_REQUEST_INFO",
        "OFFICER_UPDATE_STATUS",
    } <= audit_actions


def test_module13_ai_classification_pipeline_bilingual_and_human_review(client, store):
    from app.ai.preprocess import clean_text

    # 1. Data-cleaning pipeline strips accidental phone/email PII while keeping Tamil + English tokens
    cleaned = clean_text("Call 9876543210 or mail test@example.com — பேருந்து நிற்காமல் சென்றது!")
    assert "9876543210" not in cleaned
    assert "example.com" not in cleaned
    assert "நிற்காமல்" in cleaned

    # 2. English & Tamil predictions via /api/v1/ai/classify return canonical category, confidence, keywords & summary
    en_res = client.post(
        "/api/v1/ai/classify",
        json={"text": "Conductor refused zero ticket free Vidiyal travel for elderly woman passenger."},
    )
    assert en_res.status_code == 200
    en_data = en_res.get_json()["data"]
    assert en_data["suggested_category"] == "refused_travel"
    assert 0.35 <= en_data["confidence_score"] <= 0.99
    assert en_data["language_detected"] == "en"
    assert len(en_data["extracted_keywords"]) >= 1
    assert "AI triage summary" in en_data["summary"]
    assert "never be treated as proof" in en_data["advisory_notice"]

    ta_res = client.post(
        "/api/v1/ai/classify",
        json={"text": "அரசுப் பேருந்து 21G நிறுத்தத்தில் நிற்காமல் வேகமாகச் சென்றது."},
    )
    assert ta_res.status_code == 200
    ta_data = ta_res.get_json()["data"]
    assert ta_data["language_detected"] == "ta"
    assert ta_data["suggested_category"] == "bus_passed_without_stopping"

    # Pluggable transformer adapter hook responds cleanly
    tr_res = client.post(
        "/api/v1/ai/classify",
        json={
            "text": "Broken streetlight at bus stop shelter creates darkness at night.",
            "provider": "transformer",
        },
    )
    assert tr_res.status_code == 200
    assert "transformer" in tr_res.get_json()["data"]["provider"]
    assert tr_res.get_json()["data"]["suggested_category"] == "bus_stop_negligence"

    # 3. Provision Passenger, Admin, and Officer + check evaluation-report RBAC
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]

    pass_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Kaveri Passenger",
            "phone": "9866011111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    pass_tok = pass_res.get_json()["data"]["token"]

    off_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Meera",
            "phone": "9866022222",
            "role": "officer",
            "depot_code": "TBM-AI",
            "password": "OfficerPass@123",
        },
    )
    off_id = off_res.get_json()["data"]["user"]["id"]
    off_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9866022222", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    # Citizens blocked (403) from evaluation report; Admin succeeds
    assert (
        client.get("/api/v1/ai/evaluation-report", headers={"Authorization": f"Bearer {pass_tok}"}).status_code
        == 403
    )
    rep_res = client.get("/api/v1/ai/evaluation-report", headers={"Authorization": f"Bearer {admin_tok}"})
    assert rep_res.status_code == 200
    assert rep_res.get_json()["data"]["dataset_samples"] >= 100
    assert "zero passenger PII" in rep_res.get_json()["data"]["privacy_guarantee"]

    # 4. Submitting complaint classifies text automatically, persists pending AI prediction, and exposes to reviewers
    comp_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod13-c1",
            "district": "Chennai",
            "town_area": "Guindy",
            "route_number": "21G",
            "boarding_stop": "Guindy",
            "category": "other_bus_issue",
            "description": "Driver failed to stop at designated bus stop bay and halted 100 meters away in traffic.",
            "confirmed": True,
        },
    )
    assert comp_res.status_code == 201
    comp_data = comp_res.get_json()["data"]
    code = comp_data["tracking_code"]
    assert comp_data["ai_classification"]["human_decision"] == "pending"
    assert comp_data["ai_classification"]["suggested_category"] in {
        "driver_failed_to_stop",
        "bus_passed_without_stopping",
    }

    # Unassigned officer & citizen cannot submit human review (403)
    assert (
        client.post(
            f"/api/v1/ai/complaints/{code}/review",
            headers={"Authorization": f"Bearer {pass_tok}"},
            json={"decision": "confirmed"},
        ).status_code
        == 403
    )
    assert (
        client.post(
            f"/api/v1/ai/complaints/{code}/review",
            headers={"Authorization": f"Bearer {off_tok}"},
            json={"decision": "confirmed"},
        ).status_code
        == 403
    )

    # Assign complaint to Officer Meera; Officer reviews & overrides category -> persists + writes audit log
    assert (
        client.post(
            f"/api/v1/admin/complaints/{code}/assign",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"officer_id": off_id, "remarks": "Assign for AI category confirmation."},
        ).status_code
        == 200
    )

    off_detail = client.get(
        f"/api/v1/officer/complaints/{code}",
        headers={"Authorization": f"Bearer {off_tok}"},
    ).get_json()["data"]
    assert off_detail["ai_classification"]["human_decision"] == "pending"

    rev_res = client.post(
        f"/api/v1/ai/complaints/{code}/review",
        headers={"Authorization": f"Bearer {off_tok}"},
        json={
            "decision": "overridden",
            "final_category": "driver_failed_to_stop",
            "remarks": "Confirmed stopping 100m past designated bay.",
        },
    )
    assert rev_res.status_code == 200
    rev_data = rev_res.get_json()["data"]
    assert rev_data["category"] == "driver_failed_to_stop"
    assert rev_data["ai_classification"]["human_decision"] == "overridden"
    assert rev_data["ai_classification"]["reviewer_name"] == "Officer Meera"

    logs_res = client.get("/api/v1/admin/audit-logs", headers={"Authorization": f"Bearer {admin_tok}"})
    assert any(l["action_type"] == "AI_REVIEW_DECISION" for l in logs_res.get_json()["data"]["audit_logs"])


def test_module14_repeated_complaint_detection_thresholds_and_human_review(client, store):
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]

    pass_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Nandhini Passenger",
            "phone": "9888011111",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    pass_tok = pass_res.get_json()["data"]["token"]

    # Citizens blocked (403) from accessing admin recurrence analytics or review endpoint
    assert (
        client.get("/api/v1/admin/recurrence", headers={"Authorization": f"Bearer {pass_tok}"}).status_code
        == 403
    )

    # Submit 3 incidents: two very similar on Route 21G / Guindy Depot within 2 days, plus 1 distinct on Route 54 / Madurai
    c1 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod14-c1",
            "district": "Chennai",
            "town_area": "Guindy",
            "route_number": "21G",
            "boarding_stop": "Guindy Race Course",
            "incident_time": "2026-12-01T08:15:00",
            "category": "bus_passed_without_stopping",
            "description": "MTC 21G skipped waiting women passengers at Guindy Race Course stop without halting; call 9888011111.",
            "confirmed": True,
        },
    ).get_json()["data"]["tracking_code"]

    c2 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod14-c2",
            "district": "Chennai",
            "town_area": "Guindy",
            "route_number": "21G",
            "boarding_stop": "Guindy Race Course",
            "incident_time": "2026-12-02T08:25:00",
            "category": "bus_passed_without_stopping",
            "description": "Bus 21G drove past Guindy Race Course bus stop without stopping for waiting women riders.",
            "confirmed": True,
        },
    ).get_json()["data"]["tracking_code"]

    c3 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod14-c3",
            "district": "Madurai",
            "town_area": "Periyar",
            "route_number": "54",
            "boarding_stop": "Periyar Bus Stand",
            "incident_time": "2026-12-02T19:45:00",
            "category": "bus_stop_negligence",
            "description": "Streetlamp broken at Periyar bus shelter roof causing severe night darkness.",
            "confirmed": True,
        },
    ).get_json()["data"]["tracking_code"]

    # Verify detection with threshold 0.50 & window 7 days identifies c1+c2 similarity cluster, repeated route 21G, frequent stop Guindy Race Course
    rec_res = client.get(
        "/api/v1/admin/recurrence?threshold=0.50&window_days=14",
        headers={"Authorization": f"Bearer {admin_tok}"},
    )
    assert rec_res.status_code == 200
    rec = rec_res.get_json()["data"]
    assert "Do not automatically merge, reject, or accuse" in rec["safeguard_notice"]
    assert len(rec["similar_groups"]) == 1
    grp = rec["similar_groups"][0]
    assert set(grp["complaint_codes"]) == {c1, c2}
    assert c3 not in grp["complaint_codes"]
    assert grp["human_decision"] == "pending"
    # Privacy check: reporter phone number must NEVER leak in excerpt or member fields
    for member in grp["complaints"]:
        assert "9888011111" not in member["description_excerpt"]
        assert "reporter_phone" not in member
        assert "reporter_name" not in member

    assert any(r["route_number"] == "21G" and r["total_reports"] == 2 for r in rec["repeated_routes"])
    assert any(s["boarding_stop"] == "Guindy Race Course" and s["total_reports"] == 2 for s in rec["frequent_bus_stops"])
    assert any(d["district"] == "Chennai" and d["repeated_route_count"] >= 1 for d in rec["by_district_recurrence"])
    assert len(rec["monthly_trends"]) >= 1
    assert any(al["alert_type"] == "SIMILAR_CLUSTER" for al in rec["review_alerts"])

    # Tighter threshold (0.95) suppresses moderate similarity clusters cleanly
    strict_res = client.get(
        "/api/v1/admin/recurrence?threshold=0.95&window_days=14",
        headers={"Authorization": f"Bearer {admin_tok}"},
    ).get_json()["data"]
    assert len(strict_res["similar_groups"]) == 0

    # Time-window filtering: shift c1 back 35 days -> outside 7-day window so pair no longer clusters together
    for comp in store.complaints:
        if comp["tracking_code"] == c1:
            comp["incident_time"] = comp["incident_time"] - timedelta(days=35)
    win_res = client.get(
        "/api/v1/admin/recurrence?threshold=0.50&window_days=7",
        headers={"Authorization": f"Bearer {admin_tok}"},
    ).get_json()["data"]
    assert len(win_res["similar_groups"]) == 0

    # Restore timestamp & test Admin Human Review workflow: confirm related -> separate unrelated
    for comp in store.complaints:
        if comp["tracking_code"] == c1:
            comp["incident_time"] = comp["incident_time"] + timedelta(days=35)

    confirm_res = client.post(
        "/api/v1/admin/recurrence/review",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "cluster_key": grp["cluster_key"],
            "cluster_type": "similarity",
            "complaint_codes": [c1, c2],
            "decision": "confirmed_related",
            "review_notes": "Both reports concern morning 21G peak trip at Guindy.",
        },
    )
    assert confirm_res.status_code == 200
    assert confirm_res.get_json()["data"]["decision"] == "confirmed_related"

    # Separate unrelated hides active SIMILAR_CLUSTER alert while keeping individual complaints independent (not merged/rejected)
    sep_res = client.post(
        "/api/v1/admin/recurrence/review",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "cluster_key": grp["cluster_key"],
            "cluster_type": "similarity",
            "complaint_codes": [c1, c2],
            "decision": "separated_unrelated",
            "review_notes": "Separate shift buses involved; inspect independently.",
        },
    )
    assert sep_res.status_code == 200
    after_sep = client.get(
        "/api/v1/admin/recurrence?threshold=0.50&window_days=14",
        headers={"Authorization": f"Bearer {admin_tok}"},
    ).get_json()["data"]
    assert after_sep["similar_groups"][0]["human_decision"] == "separated_unrelated"
    assert not any(al["cluster_key"] == grp["cluster_key"] for al in after_sep["review_alerts"])
    # Original complaints remain untouched in their own statuses
    assert [c["status"] for c in store.complaints if c["tracking_code"] in {c1, c2}] == ["submitted", "submitted"]

    logs = client.get("/api/v1/admin/audit-logs", headers={"Authorization": f"Bearer {admin_tok}"}).get_json()["data"]["audit_logs"]
    assert any(l["action_type"] == "RECURRENCE_REVIEW_DECISION" for l in logs)


def test_module15_route_analytics_map_filters_drilldown_and_csv_privacy(client, store):
    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]

    pass_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Secret Passenger Name",
            "phone": "9899012345",
            "email": "secret.passenger@example.com",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    pass_tok = pass_res.get_json()["data"]["token"]

    # Submit complaints across two districts, towns, routes, and months with exact private GPS coordinates
    c1 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod15-c1",
            "district": "Chennai",
            "town_area": "Guindy",
            "route_number": "21G",
            "boarding_stop": "Guindy Race Course",
            "latitude": 13.006742,
            "longitude": 80.220619,
            "location_source": "gps",
            "location_consent": True,
            "incident_time": "2026-12-01T08:30:00",
            "category": "bus_passed_without_stopping",
            "description": "Bus 21G passed Guindy stop without stopping.",
            "confirmed": True,
        },
    ).get_json()["data"]["tracking_code"]

    c2 = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod15-c2",
            "district": "Chennai",
            "town_area": "T Nagar",
            "route_number": "27B",
            "boarding_stop": "T Nagar Terminus",
            "incident_time": "2026-12-02T17:15:00",
            "category": "refused_travel",
            "description": "Zero ticket refused at T Nagar Terminus.",
            "confirmed": True,
        },
    ).get_json()["data"]["tracking_code"]

    client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod15-c3",
            "district": "Madurai",
            "town_area": "Periyar",
            "route_number": "54",
            "boarding_stop": "Periyar Bus Stand",
            "incident_time": "2026-11-18T19:00:00",
            "category": "bus_stop_negligence",
            "description": "Broken lights at Periyar bus shelter.",
            "confirmed": True,
        },
    )

    # Mark c1 resolved via admin
    assert (
        client.patch(
            f"/api/v1/admin/complaints/{c1}/status",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"status": "resolved", "remarks": "Depot crew counseled.", "reason": "Verified fixed."},
        ).status_code
        == 200
    )

    # Public/anonymized overview returns all 6 cards, 5 chart series, and coarsened map data WITHOUT any PII
    ov = client.get("/api/v1/analytics/overview")
    assert ov.status_code == 200
    ov_json = ov.get_json()
    raw_text = str(ov_json)
    for pii in ("Secret Passenger Name", "9899012345", "secret.passenger@example.com", "13.006742", "80.220619"):
        assert pii not in raw_text

    data = ov_json["data"]
    assert data["cards"]["total_complaints"] == 3
    assert data["cards"]["resolved_complaints"] == 1
    assert data["cards"]["most_reported_district"]["district"] == "Chennai"
    assert len(data["charts"]["monthly_trend"]) == 2
    assert len(data["charts"]["by_category"]) == 3
    assert len(data["charts"]["by_status"]) == 2
    assert len(data["charts"]["by_route"]) == 3
    assert len(data["map"]["heatmap_points"]) >= 2
    # Rounded coordinate privacy check (~1.1km grid rounding)
    guindy_loc = next(l for l in data["map"]["aggregated_locations"] if l["town_area"] == "Guindy")
    assert guindy_loc["lat"] == 13.01
    assert guindy_loc["lng"] == 80.22

    # Filters & date-range comparison
    filt = client.get(
        "/api/v1/analytics/overview?district=Chennai&date_from=2026-12-01&date_to=2026-12-31"
        "&compare_from=2026-11-01&compare_to=2026-11-30"
    ).get_json()["data"]
    assert filt["cards"]["total_complaints"] == 2
    assert filt["comparison"]["current_count"] == 2
    assert filt["comparison"]["previous_count"] == 0

    # District -> Route drill-down
    drill = client.get("/api/v1/analytics/district/Chennai/routes")
    assert drill.status_code == 200
    drill_data = drill.get_json()["data"]
    assert drill_data["total_complaints"] == 2
    assert {r["route_number"] for r in drill_data["routes"]} == {"21G", "27B"}

    # Anonymized CSV export excludes PII
    csv_res = client.get("/api/v1/analytics/export.csv?district=Chennai")
    assert csv_res.status_code == 200
    assert "text/csv" in (csv_res.content_type or "")
    csv_text = csv_res.data.decode("utf-8")
    assert "District,Town_Area,Bus_Route,Bus_Stop_Area,Category,Status,Complaint_Count" in csv_text
    assert "21G" in csv_text
    assert "Secret Passenger Name" not in csv_text
    assert "9899012345" not in csv_text


def test_module16_notifications_channels_dedup_preferences_and_escalations(client, store):
    # Configure simulated failing SMS sender and working email sender to test delivery logging & resilience
    def _mock_email(to, subj, body):
        return True

    def _failing_sms(to, msg):
        raise RuntimeError("SMS gateway timeout")

    client.application.config["EMAIL_PROVIDER"] = "test_smtp"
    client.application.config["SMTP_HOST"] = "localhost"
    client.application.config["NOTIFICATION_EMAIL_SENDER"] = _mock_email
    client.application.config["SMS_PROVIDER"] = "test_sms"
    client.application.config["SMS_WEBHOOK_URL"] = "https://sms.invalid/send"
    client.application.config["NOTIFICATION_SMS_SENDER"] = _failing_sms

    admin_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "admin@womenbusrights.org", "password": "Admin@1234!"},
    ).get_json()["data"]["token"]

    off_1_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Nithya",
            "phone": "9811022222",
            "email": "nithya@womenbusrights.org",
            "role": "officer",
            "depot_code": "KMB-16",
            "password": "OfficerPass@123",
        },
    )
    off_1_id = off_1_res.get_json()["data"]["user"]["id"]
    off_1_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9811022222", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    off_2_res = client.post(
        "/api/v1/admin/users",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={
            "full_name": "Officer Kavya",
            "phone": "9811033333",
            "role": "officer",
            "depot_code": "TBM-16",
            "password": "OfficerPass@123",
        },
    )
    off_2_id = off_2_res.get_json()["data"]["user"]["id"]
    off_2_tok = client.post(
        "/api/v1/auth/login",
        json={"identifier": "9811033333", "password": "OfficerPass@123"},
    ).get_json()["data"]["token"]

    pass_res = client.post(
        "/api/v1/auth/register",
        json={
            "full_name": "Meena Passenger",
            "phone": "9811011111",
            "email": "meena@example.com",
            "password": "StrongPassword@123",
            "confirm_password": "StrongPassword@123",
            "privacy_consent": True,
        },
    )
    pass_tok = pass_res.get_json()["data"]["token"]

    # Enable SMS preference on Passenger so we verify SMS provider failure is recorded gracefully without breaking submission
    pref_res = client.put(
        "/api/v1/notifications/preferences",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "in_app_enabled": True,
            "email_enabled": True,
            "sms_enabled": True,
            "status_updates_enabled": True,
            "escalation_alerts_enabled": True,
        },
    )
    assert pref_res.status_code == 200
    assert pref_res.get_json()["data"]["preferences"]["sms_enabled"] is True

    # 1. Passenger submits complaint with sensitive phone number in description -> notifications created for passenger & admin WITHOUT exposing PII
    c_res = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod16-c1",
            "district": "Chennai",
            "town_area": "Koyambedu",
            "route_number": "27B",
            "boarding_stop": "CMBT Gate",
            "category": "bus_passed_without_stopping",
            "description": "Private description with phone 9811011111 must never appear in notification previews.",
            "confirmed": True,
        },
    )
    assert c_res.status_code == 201
    code = c_res.get_json()["data"]["tracking_code"]

    p_notifs = client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {pass_tok}"}).get_json()["data"]
    assert p_notifs["unread_count"] == 1
    first_notif = p_notifs["notifications"][0]
    assert first_notif["event_type"] == "complaint_submitted"
    assert "9811011111" not in first_notif["preview_text"]
    assert "Private description" not in first_notif["preview_text"]
    deliv_statuses = {d["channel"]: d["status"] for d in first_notif["deliveries"]}
    assert deliv_statuses["in_app"] == "delivered"
    assert deliv_statuses["email"] == "delivered"
    assert deliv_statuses["sms"] == "failed"

    adm_notifs = client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {admin_tok}"}).get_json()["data"]
    assert any(n["event_type"] == "admin_new_complaint" and n["tracking_code"] == code for n in adm_notifs["notifications"])

    # 2. Admin assigns Officer 1 -> reassigns to Officer 2 -> notifies Passenger, both Officers, and Admin
    assert (
        client.post(
            f"/api/v1/admin/complaints/{code}/assign",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"officer_id": off_1_id, "remarks": "Assign to Officer Nithya."},
        ).status_code
        == 200
    )
    assert (
        client.post(
            f"/api/v1/admin/complaints/{code}/assign",
            headers={"Authorization": f"Bearer {admin_tok}"},
            json={"officer_id": off_2_id, "remarks": "Reassign to Officer Kavya."},
        ).status_code
        == 200
    )

    off1_events = [
        n["event_type"]
        for n in client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {off_1_tok}"}).get_json()["data"]["notifications"]
    ]
    assert "officer_new_assignment" in off1_events
    assert "officer_reassigned" in off1_events

    off2_events = [
        n["event_type"]
        for n in client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {off_2_tok}"}).get_json()["data"]["notifications"]
    ]
    assert "officer_reassigned" in off2_events

    # 3. Officer 2 accepts -> requests info -> action taken -> resolved
    assert client.post(f"/api/v1/officer/complaints/{code}/accept", headers={"Authorization": f"Bearer {off_2_tok}"}, json={}).status_code == 200
    assert (
        client.post(
            f"/api/v1/officer/complaints/{code}/request-info",
            headers={"Authorization": f"Bearer {off_2_tok}"},
            json={"message": "Please share trip bus direction."},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/officer/complaints/{code}/status",
            headers={"Authorization": f"Bearer {off_2_tok}"},
            json={"status": "action_taken", "remarks": "Issued memo to crew."},
        ).status_code
        == 200
    )
    assert (
        client.patch(
            f"/api/v1/officer/complaints/{code}/status",
            headers={"Authorization": f"Bearer {off_2_tok}"},
            json={"status": "resolved", "remarks": "Resolved cleanly."},
        ).status_code
        == 200
    )

    pass_events = {
        n["event_type"]
        for n in client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {pass_tok}"}).get_json()["data"]["notifications"]
    }
    assert {
        "complaint_submitted",
        "assigned_for_review",
        "investigation_started",
        "additional_info_requested",
        "action_taken",
        "complaint_resolved",
    } <= pass_events

    # 4. Mark single read, cross-user 403 isolation, and Mark All Read
    nid_to_mark = p_notifs["notifications"][0]["id"]
    assert client.patch(f"/api/v1/notifications/{nid_to_mark}/read", headers={"Authorization": f"Bearer {off_2_tok}"}).status_code == 403
    assert client.patch(f"/api/v1/notifications/{nid_to_mark}/read", headers={"Authorization": f"Bearer {pass_tok}"}).status_code == 200
    assert client.post("/api/v1/notifications/read-all", headers={"Authorization": f"Bearer {pass_tok}"}).status_code == 200
    assert client.get("/api/v1/notifications", headers={"Authorization": f"Bearer {pass_tok}"}).get_json()["data"]["unread_count"] == 0

    # 5. Admin Escalation Rules & Sweep: create an unassigned old complaint and an assigned stale complaint -> deduplication prevents duplicates
    c_old = client.post(
        "/api/v1/complaints",
        headers={"Authorization": f"Bearer {pass_tok}"},
        json={
            "idempotency_key": "mod16-c-old",
            "district": "Chennai",
            "route_number": "101",
            "boarding_stop": "Central",
            "category": "other_bus_issue",
            "description": "Older complaint waiting for escalation check.",
            "confirmed": True,
        },
    ).get_json()["data"]["tracking_code"]

    for c in store.complaints:
        if c["tracking_code"] == c_old:
            c["created_at"] = datetime.utcnow() - timedelta(hours=200)

    # Citizens blocked (403) from escalation rules; Admin can configure and sweep
    assert client.get("/api/v1/notifications/escalation-rules", headers={"Authorization": f"Bearer {pass_tok}"}).status_code == 403
    rules_upd = client.put(
        "/api/v1/notifications/escalation-rules",
        headers={"Authorization": f"Bearer {admin_tok}"},
        json={"rules": [{"rule_code": "unassigned_24h", "threshold_hours": 12, "is_active": True}]},
    )
    assert rules_upd.status_code == 200

    sweep1 = client.post("/api/v1/notifications/escalations/run", headers={"Authorization": f"Bearer {admin_tok}"}).get_json()["data"]["sweep"]
    assert sweep1["unassigned_alerts"] >= 1
    assert sweep1["overdue_admin_alerts"] >= 1

    # Running sweep a second time on the same day emits 0 duplicates
    sweep2 = client.post("/api/v1/notifications/escalations/run", headers={"Authorization": f"Bearer {admin_tok}"}).get_json()["data"]["sweep"]
    assert sweep2["unassigned_alerts"] == 0
    assert sweep2["overdue_admin_alerts"] == 0










