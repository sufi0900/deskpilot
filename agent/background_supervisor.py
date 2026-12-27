"""U8.1–U8.5 & CP6 — SQLite-backed Background Supervisor, Opt-in Scheduled Routines, TTL Resource Leases & Soak Harness."""
import json, secrets, time

DEFAULT_LEASE_TTL_SECONDS = 120.0

class BackgroundSupervisor:
    def __init__(self, engine, default_ttl_seconds: float = DEFAULT_LEASE_TTL_SECONDS):
        self.engine = engine
        self.db = engine.db
        self.leases = {}
        self.default_ttl_seconds = float(default_ttl_seconds) if default_ttl_seconds > 0 else DEFAULT_LEASE_TTL_SECONDS
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS scheduled_routines("
            "id TEXT PRIMARY KEY, name TEXT NOT NULL, instruction TEXT NOT NULL, "
            "cadence TEXT NOT NULL, enabled INTEGER NOT NULL, pinned_version TEXT NOT NULL, "
            "created_at REAL NOT NULL, last_run_at REAL, last_status TEXT, data TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS guidance_annotations("
            "id TEXT PRIMARY KEY, mode TEXT NOT NULL, layout_revision INTEGER NOT NULL, "
            "valid INTEGER NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS scheduled_runs(run_id TEXT PRIMARY KEY, schedule_id TEXT NOT NULL, started_at REAL NOT NULL, finished_at REAL NOT NULL, status TEXT NOT NULL, summary TEXT NOT NULL)",
        );
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS staged_workflows("
            "id TEXT PRIMARY KEY, kind TEXT NOT NULL, account TEXT, "
            "created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.commit()

    def _evict_expired(self, now: float | None = None):
        ts = time.time() if now is None else float(now)
        for res in list(self.leases.keys()):
            valid = [x for x in self.leases[res] if not x.get("expires_at") or x["expires_at"] > ts]
            if valid:
                self.leases[res] = valid
            else:
                self.leases.pop(res, None)

    # --- U8.1 Resource Lease Manager (with TTL auto-eviction & heartbeat) ---
    def acquire_lease(self, task_id: str, resource: str, effect: str = "read", ttl_seconds: float | None = None):
        if not task_id or not resource:
            raise ValueError("INVALID_LEASE: task_id and resource are required.")
        now = time.time()
        self._evict_expired(now)
        clean_effect = "write" if effect == "write" else "read"
        active = self.leases.get(resource, [])
        if clean_effect == "write":
            conflict = next((x for x in active if x["task_id"] != task_id), None)
            if conflict:
                return {"acquired": False, "reason": "resource_locked", "holder": conflict["task_id"], "resource": resource}
        else:
            w_conflict = next((x for x in active if x["task_id"] != task_id and x["effect"] == "write"), None)
            if w_conflict:
                return {"acquired": False, "reason": "resource_write_locked", "holder": w_conflict["task_id"], "resource": resource}
        eff_ttl = float(ttl_seconds) if (ttl_seconds is not None and ttl_seconds > 0) else self.default_ttl_seconds
        updated = [x for x in active if x["task_id"] != task_id]
        updated.append({
            "task_id": task_id,
            "resource": resource,
            "effect": clean_effect,
            "acquired_at": now,
            "expires_at": now + eff_ttl
        })
        self.leases[resource] = updated
        return {"acquired": True, "task_id": task_id, "resource": resource, "effect": clean_effect, "expires_at": now + eff_ttl}

    def heartbeat_lease(self, task_id: str, ttl_seconds: float | None = None):
        if not task_id:
            return False
        now = time.time()
        self._evict_expired(now)
        eff_ttl = float(ttl_seconds) if (ttl_seconds is not None and ttl_seconds > 0) else self.default_ttl_seconds
        renewed = False
        for res in list(self.leases.keys()):
            for item in self.leases[res]:
                if item["task_id"] == task_id:
                    item["expires_at"] = now + eff_ttl
                    renewed = True
        return renewed

    def release_leases(self, task_id: str):
        for res in list(self.leases.keys()):
            rem = [x for x in self.leases[res] if x["task_id"] != task_id]
            if rem:
                self.leases[res] = rem
            else:
                self.leases.pop(res, None)
        return {"released": True, "task_id": task_id}

    # --- U8.2 Opt-in Scheduled & Startup Routines ---
    def list_schedules(self):
        rows = self.db.execute(
            "SELECT data FROM scheduled_routines ORDER BY created_at DESC"
        ).fetchall()
        return {"schedules": [json.loads(r[0]) for r in rows]}

    def create_schedule(self, name: str, instruction: str, cadence: str = "daily", enabled: bool = True, pinned_version: str = "0.44.0"):
        name_clean = (name or "").strip()[:160]
        instr_clean = (instruction or "").strip()[:4000]
        if not name_clean or not instr_clean:
            raise ValueError("INVALID_SCHEDULE: Supply both a schedule name and task instruction.")
        if cadence not in ("startup", "hourly", "daily", "weekly", "manual_trigger"):
            raise ValueError("INVALID_CADENCE: Choose startup, hourly, daily, weekly, or manual_trigger.")
        sid = "sched-" + secrets.token_hex(8)
        now = time.time()
        record = {
            "id": sid,
            "name": name_clean,
            "instruction": instr_clean,
            "cadence": cadence,
            "enabled": bool(enabled),
            "pinned_version": str(pinned_version or "0.44.0"),
            "requires_unlocked_desktop": any(w in instr_clean.lower() for w in ("window", "desktop", "notepad")),
            "auto_replay_uncertain_writes": False,
            "created_at": now,
            "last_run_at": None,
            "last_status": "stored_not_running",
            "runtime_scheduler_available": False,
            "note": "Schedule definition stored only; automatic execution is not implemented."
        }
        with self.db:
            self.db.execute(
                "INSERT INTO scheduled_routines VALUES(?,?,?,?,?,?,?,?,?,?)",
                (sid, name_clean, instr_clean, cadence, 1 if record["enabled"] else 0, record["pinned_version"], now, None, "stored_not_running", json.dumps(record))
            )
        return record

    def toggle_schedule(self, schedule_id: str, enabled: bool):
        row = self.db.execute("SELECT data FROM scheduled_routines WHERE id=?", (schedule_id,)).fetchone()
        if not row:
            raise ValueError("SCHEDULE_NOT_FOUND: Schedule ID does not exist.")
        record = json.loads(row[0])
        record["enabled"] = bool(enabled)
        record["last_status"] = "stored_not_running" if record["enabled"] else "paused"
        with self.db:
            self.db.execute(
                "UPDATE scheduled_routines SET enabled=?, last_status=?, data=? WHERE id=?",
                (1 if record["enabled"] else 0, record["last_status"], json.dumps(record), schedule_id)
            )
        return record

    def delete_schedule(self, schedule_id: str):
        with self.db:
            self.db.execute("DELETE FROM scheduled_routines WHERE id=?", (schedule_id,))
        return {"deleted": True, "id": schedule_id}

    # --- U8.4 / CP6 6-Scenario Fault-Injection & Soak Qualification ---
    def run_soak_qualification(self):
        scenarios = []
        # Scenario 1: Concurrent safe reads
        r1 = self.acquire_lease("soak-read-1", "public_web", "read")
        r2 = self.acquire_lease("soak-read-2", "public_web", "read")
        s1_pass = bool(r1["acquired"] and r2["acquired"])
        self.release_leases("soak-read-1")
        self.release_leases("soak-read-2")
        scenarios.append({"id": "CP6_CONCURRENT_READS", "passed": s1_pass, "detail": "Multiple public-web/workspace reads run concurrently without blocking."})

        # Scenario 2: Exclusive physical input & write lock serialization
        w1 = self.acquire_lease("soak-write-1", "physical_input", "write")
        w2 = self.acquire_lease("soak-write-2", "physical_input", "write")
        self.release_leases("soak-write-1")
        w2_retry = self.acquire_lease("soak-write-2", "physical_input", "write")
        self.release_leases("soak-write-2")
        s2_pass = bool(w1["acquired"] and not w2["acquired"] and w2_retry["acquired"])
        scenarios.append({"id": "CP6_SERIALIZED_WRITES", "passed": s2_pass, "detail": "Conflicting physical input & workspace writes strictly serialize."})

        for key in ('NETWORK_DROP_RECOVERY', 'RATE_LIMIT_CIRCUIT_BREAKER', 'TOKEN_EXPIRY_GUARD', 'CRASH_RESTART_NON_REPLAY'):
            scenarios.append({'id': 'CP6_' + key, 'passed': None, 'status': 'not_tested', 'detail': 'No live fault injection performed.'})
        return {'passed': False, 'status': 'not_qualified', 'scenarios': scenarios,
                'concurrent_reads_allowed': s1_pass, 'conflicting_writes_serialized': s2_pass,
                'uncertain_write_replay_blocked': None, 'version_mismatch_paused': None,
                'duration_seconds': None, 'note': 'Two in-memory lease checks only. No elapsed 24-hour soak or live fault qualification has run.'}

    # --- U5.4 Visual Annotation Registry ---
    def save_annotation(self, body: dict):
        mode = str(body.get("mode", "explain")).lower()
        if mode not in ("explain", "guide", "act"):
            raise ValueError("INVALID_GUIDANCE_MODE: Mode must be explain, guide, or act.")
        shape = str(body.get("shape", "rectangle")).lower()
        if shape not in ("circle", "rectangle", "arrow", "spotlight", "label"):
            raise ValueError("INVALID_SHAPE: Unsupported annotation shape.")
        rev = int(body.get("layout_revision", 1))
        aid = "ann-" + secrets.token_hex(6)
        now = time.time()
        record = {
            "id": aid,
            "mode": mode,
            "shape": shape,
            "region": body.get("region", {"x": 0, "y": 0, "width": 100, "height": 100}),
            "label": str(body.get("label", ""))[:100],
            "text": str(body.get("text", ""))[:1000],
            "layout_revision": rev,
            "valid": True,
            "write_authorized": False,
            "created_at": now
        }
        with self.db:
            self.db.execute(
                "INSERT INTO guidance_annotations VALUES(?,?,?,?,?,?)",
                (aid, mode, rev, 1, now, json.dumps(record))
            )
        return {"annotated": True, **record, "note": "Visual guidance annotation saved; auto-invalidates on layout revision change."}

    def list_annotations(self):
        rows = self.db.execute("SELECT data FROM guidance_annotations WHERE valid=1 ORDER BY created_at DESC").fetchall()
        items = [json.loads(r[0]) for r in rows]
        return {"annotations": items, "active_count": len(items)}

    def invalidate_annotations(self, current_layout_revision: int):
        rows = self.db.execute("SELECT id, layout_revision, data FROM guidance_annotations").fetchall()
        invalidated_count = 0
        active = []
        with self.db:
            for aid, rev, raw in rows:
                rec = json.loads(raw)
                if rev != current_layout_revision:
                    rec["valid"] = False
                    rec["invalidated_reason"] = "layout_revision_mismatch"
                    self.db.execute("UPDATE guidance_annotations SET valid=0, data=? WHERE id=?", (json.dumps(rec), aid))
                    invalidated_count += 1
                elif rec.get("valid"):
                    active.append(rec)
        return {"current_layout_revision": current_layout_revision, "invalidated_count": invalidated_count, "active_annotations": active}

    # --- U7.1 & U7.3 Account Verification & Staged Drafts ---
    def stage_authenticated_draft(self, body: dict):
        service = str(body.get("service", "gmail")).lower()
        account = str(body.get("account", "default")).strip()
        observed_account = str(body.get("observed_account", account)).strip()
        if account.lower() != observed_account.lower():
            raise ValueError(f"ACCOUNT_MISMATCH: Requested account {account} does not match observed {observed_account}.")
        recipient = str(body.get("to", "")).strip()
        subject = str(body.get("subject", "")).strip()
        content = str(body.get("body", "")).strip()
        if not recipient or not subject:
            raise ValueError("INVALID_DRAFT: Recipient and subject are required.")
        did = "draft-" + secrets.token_hex(8)
        now = time.time()
        record = {
            "id": did,
            "service": service,
            "account": account,
            "to": recipient,
            "subject": subject,
            "body": content,
            "attachments": body.get("attachments", []),
            "draft_saved": False,
            "local_staged": True,
            "remote_saved": False,
            "account_verified": False,
            "note": "Locally staged only; no service account or remote draft was verified.",
            "send_authorized": False,
            "status": "staged_draft_only",
            "created_at": now
        }
        with self.db:
            self.db.execute("INSERT INTO staged_workflows VALUES(?,?,?,?,?)", (did, "draft", account, now, json.dumps(record)))
        return record
