"""U11 & U12 — 3-Tier Hierarchical Multi-Agent Digital Agency Graph:
Main Executive Personal Assistant -> Group Heads / Bosses -> Node-Connected Chat Worker Agents."""
import json, secrets, time
from pathlib import Path


class AgencyGraph:
    def __init__(self, engine, pipeline_engine=None):
        self.engine = engine
        self.pipeline_engine = pipeline_engine
        self.db = engine.db
        self.workspace = Path(getattr(engine.tools, "workspace", Path(engine.root) / "Workspace"))
        self.workspace.mkdir(parents=True, exist_ok=True)
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS agency_agents("
            "id TEXT PRIMARY KEY, chat_id TEXT NOT NULL, name TEXT NOT NULL, "
            "role TEXT NOT NULL, group_id TEXT, browser_profile TEXT NOT NULL, "
            "workspace_folder TEXT NOT NULL, status TEXT NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS agency_edges("
            "id TEXT PRIMARY KEY, from_agent_id TEXT NOT NULL, to_agent_id TEXT NOT NULL, "
            "channel TEXT NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS agency_groups("
            "id TEXT PRIMARY KEY, name TEXT NOT NULL, head_agent_id TEXT NOT NULL, "
            "parent_assistant_id TEXT NOT NULL, status TEXT NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS agency_messages("
            "id TEXT PRIMARY KEY, from_agent_id TEXT NOT NULL, to_agent_id TEXT NOT NULL, "
            "group_id TEXT, kind TEXT NOT NULL, created_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.commit()
        self._ensure_main_assistant()

    def _ensure_main_assistant(self):
        row = self.db.execute("SELECT id FROM agency_agents WHERE id='agent-main-assistant'").fetchone()
        if not row:
            now = time.time()
            rec = {
                "id": "agent-main-assistant",
                "chat_id": "chat-main-assistant",
                "name": "Main Executive Personal Assistant (Big Boss)",
                "role": "main_assistant",
                "specialty": "Founder Executive Orchestrator across all Group Heads & Worker Agents",
                "group_id": None,
                "browser_profile": "AgentProfile-MainExecutive",
                "workspace_folder": "Workspace/Agency/MainExecutive",
                "capabilities": ["global_visibility", "group_delegation", "group_interruption", "cross_surface_pipelines", "voice_and_text"],
                "status": "ready",
                "created_at": now
            }
            with self.db:
                self.db.execute(
                    "INSERT INTO agency_agents VALUES(?,?,?,?,?,?,?,?,?,?)",
                    (rec["id"], rec["chat_id"], rec["name"], rec["role"], None, rec["browser_profile"], rec["workspace_folder"], rec["status"], now, json.dumps(rec))
                )

    def register_agent(self, name: str, role: str = "worker_agent", specialty: str = "", chat_id: str | None = None, group_id: str | None = None, agent_id: str | None = None) -> dict:
        clean_name = (name or "").strip()[:160]
        if not clean_name:
            raise ValueError("INVALID_AGENT: Agent name is required.")
        if role not in ("worker_agent", "group_head", "main_assistant"):
            raise ValueError("INVALID_AGENT_ROLE: Role must be worker_agent, group_head, or main_assistant.")
        aid = agent_id or ("agent-" + secrets.token_hex(6))
        cid = chat_id or ("chat-" + aid.replace("agent-", ""))
        slug = "".join(c if c.isalnum() else "-" for c in clean_name.lower()).strip("-")[:32] or aid
        profile = f"AgentProfile-{slug}-{aid[-4:]}"
        folder = f"Workspace/Agency/{slug}-{aid[-4:]}"
        (self.workspace / "Agency" / f"{slug}-{aid[-4:]}").mkdir(parents=True, exist_ok=True)
        now = time.time()
        rec = {
            "id": aid,
            "chat_id": cid,
            "name": clean_name,
            "role": role,
            "specialty": (specialty or clean_name)[:400],
            "group_id": group_id,
            "browser_profile": profile,
            "workspace_folder": folder,
            "capabilities": ["isolated_browser", "scoped_pc_files", "node_handoff", "progress_wait_sense", "agent_clone"],
            "status": "ready",
            "active_task_summary": None,
            "created_at": now
        }
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO agency_agents VALUES(?,?,?,?,?,?,?,?,?,?)",
                (aid, cid, clean_name, role, group_id, profile, folder, "ready", now, json.dumps(rec))
            )
        return rec

    def clone_agent(self, source_agent_id: str, new_name: str | None = None) -> dict:
        """U10.4: 1-Click Clone/Copy of any Chat-Agent with its specialty, capabilities, and isolated browser profile."""
        row = self.db.execute("SELECT data FROM agency_agents WHERE id=?", (source_agent_id,)).fetchone()
        if not row:
            raise ValueError("AGENT_NOT_FOUND: Source agent ID does not exist.")
        src = json.loads(row[0])
        clone_title = (new_name or f"{src['name']} (Copy)").strip()[:160]
        cloned = self.register_agent(
            name=clone_title,
            role=src["role"] if src["role"] != "main_assistant" else "worker_agent",
            specialty=src.get("specialty", ""),
            group_id=src.get("group_id")
        )
        cloned["cloned_from"] = source_agent_id
        with self.db:
            self.db.execute("UPDATE agency_agents SET data=? WHERE id=?", (json.dumps(cloned), cloned["id"]))
        return cloned

    def connect_nodes(self, from_agent_id: str, to_agent_id: str, channel: str = "artifact_and_instruction_handoff") -> dict:
        """U11.2: Connects two Chat-Agents as directed nodes in a pipeline (from_agent -> to_agent)."""
        if from_agent_id == to_agent_id:
            raise ValueError("INVALID_EDGE: Cannot connect an agent node to itself.")
        a1 = self.db.execute("SELECT data FROM agency_agents WHERE id=?", (from_agent_id,)).fetchone()
        a2 = self.db.execute("SELECT data FROM agency_agents WHERE id=?", (to_agent_id,)).fetchone()
        if not a1 or not a2:
            raise ValueError("AGENT_NOT_FOUND: Both source and target agent IDs must exist before connecting.")
        eid = f"edge-{from_agent_id}-{to_agent_id}"
        now = time.time()
        edge = {
            "id": eid,
            "from_agent_id": from_agent_id,
            "to_agent_id": to_agent_id,
            "channel": channel,
            "created_at": now
        }
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO agency_edges VALUES(?,?,?,?,?,?)",
                (eid, from_agent_id, to_agent_id, channel, now, json.dumps(edge))
            )
        return edge

    def create_group(self, name: str, head_name: str, worker_specs: list[dict], connect_chain: bool = True) -> dict:
        """U12.1: Creates a multi-agent Group with a Group Head (Boss), connected Worker Nodes, and links the Head to the Main Personal Assistant."""
        clean_group = (name or "").strip()[:160]
        if not clean_group:
            raise ValueError("INVALID_GROUP: Group name is required.")
        gid = "group-" + secrets.token_hex(6)
        head = self.register_agent(
            name=head_name or f"{clean_group} Head (Boss)",
            role="group_head",
            specialty=f"Group Head & Supervisor for {clean_group} — divides tasks, monitors progress, and can interrupt workers.",
            group_id=gid
        )
        # Connect Main Executive Personal Assistant -> Group Head
        self.connect_nodes("agent-main-assistant", head["id"], channel="executive_delegation")

        workers = []
        for spec in worker_specs:
            w = self.register_agent(
                name=spec.get("name", "Worker Agent"),
                role="worker_agent",
                specialty=spec.get("specialty", ""),
                group_id=gid
            )
            # Connect Group Head -> Worker for supervision/interruption
            self.connect_nodes(head["id"], w["id"], channel="head_supervision_and_interrupt")
            workers.append(w)

        # Connect Worker 1 -> Worker 2 -> Worker 3 in a node chain
        chain_edges = []
        if connect_chain and len(workers) >= 2:
            for i in range(len(workers) - 1):
                edge = self.connect_nodes(workers[i]["id"], workers[i + 1]["id"], channel="node_pipeline_handoff")
                chain_edges.append(edge)

        now = time.time()
        group_rec = {
            "id": gid,
            "name": clean_group,
            "head_agent_id": head["id"],
            "head_agent": head,
            "parent_assistant_id": "agent-main-assistant",
            "worker_agent_ids": [w["id"] for w in workers],
            "workers": workers,
            "pipeline_edges": chain_edges,
            "status": "active",
            "created_at": now
        }
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO agency_groups VALUES(?,?,?,?,?,?,?)",
                (gid, clean_group, head["id"], "agent-main-assistant", "active", now, json.dumps(group_rec))
            )
        return group_rec

    def provision_default_agency_blueprint(self) -> dict:
        """Provisions the Founder's exact Pinterest (2-worker + Boss) and Facebook (3-worker + Boss) Digital Agency hierarchy under the Main Assistant."""
        existing = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_groups").fetchall()]
        names = {g["name"] for g in existing}
        created_groups = []
        if "Pinterest Growth Agency" not in names:
            p_group = self.create_group(
                name="Pinterest Growth Agency",
                head_name="Pinterest Group Head (Boss)",
                worker_specs=[
                    {"name": "Pinterest ChatGPT Image Creator", "specialty": "Generates high-quality Pinterest visuals in ChatGPT and downloads verified files to PC folder."},
                    {"name": "Pinterest Dedicated Publisher", "specialty": "Receives downloaded images over Node handoff and publishes pins with SEO descriptions in isolated Pinterest browser."}
                ],
                connect_chain=True
            )
            created_groups.append(p_group)
        if "Facebook Trend & Media Agency" not in names:
            fb_group = self.create_group(
                name="Facebook Trend & Media Agency",
                head_name="Facebook Group Head (Boss)",
                worker_specs=[
                    {"name": "Facebook Trend Scout", "specialty": "Scans live social & web trends in dedicated browser and passes trend briefs to Media Creator."},
                    {"name": "Facebook ChatGPT Media Creator", "specialty": "Generates trend-aligned images/videos in ChatGPT and downloads assets to PC folder."},
                    {"name": "Facebook Page Publisher", "specialty": "Receives verified media assets and publishes posts with descriptions in isolated Facebook browser."}
                ],
                connect_chain=True
            )
            created_groups.append(fb_group)
        return self.get_graph_overview()

    def handoff_between_nodes(self, from_agent_id: str, to_agent_id: str, artifacts: list[dict], instruction: str = "") -> dict:
        """U11.3: Sends verified file/asset artifacts and instructions from one Chat-Agent node to a connected downstream Chat-Agent node."""
        edge = self.db.execute(
            "SELECT data FROM agency_edges WHERE from_agent_id=? AND to_agent_id=?",
            (from_agent_id, to_agent_id)
        ).fetchone()
        if not edge:
            raise ValueError(f"UNCONNECTED_NODES: No directed node connection from {from_agent_id} to {to_agent_id}.")
        mid = "msg-" + secrets.token_hex(8)
        now = time.time()
        packet = {
            "id": mid,
            "from_agent_id": from_agent_id,
            "to_agent_id": to_agent_id,
            "kind": "node_artifact_handoff",
            "instruction": instruction or "Process incoming verified artifacts from upstream peer node.",
            "artifacts": artifacts,
            "status": "delivered_and_queued",
            "created_at": now
        }
        with self.db:
            self.db.execute(
                "INSERT INTO agency_messages VALUES(?,?,?,?,?,?,?)",
                (mid, from_agent_id, to_agent_id, None, "node_artifact_handoff", now, json.dumps(packet))
            )
        return packet

    def interrupt_group(self, group_id: str, reason: str = "Group Head priority redirection", new_directive: str = "") -> dict:
        """U12.2: Allows the Group Head (or Main Personal Assistant) to interrupt all Worker Agents in a group and reprioritize their tasks."""
        row = self.db.execute("SELECT data FROM agency_groups WHERE id=?", (group_id,)).fetchone()
        if not row:
            raise ValueError("GROUP_NOT_FOUND: Group ID does not exist.")
        group = json.loads(row[0])
        head_id = group["head_agent_id"]
        interrupted_workers = []
        now = time.time()
        with self.db:
            for wid in group["worker_agent_ids"]:
                w_row = self.db.execute("SELECT data FROM agency_agents WHERE id=?", (wid,)).fetchone()
                if not w_row:
                    continue
                w = json.loads(w_row[0])
                w["status"] = "interrupted_by_head" if not new_directive else "reassigned_by_head"
                w["active_task_summary"] = new_directive or f"Paused by {head_id}: {reason}"
                self.db.execute("UPDATE agency_agents SET status=?, data=? WHERE id=?", (w["status"], json.dumps(w), wid))
                mid = "msg-" + secrets.token_hex(8)
                msg = {
                    "id": mid,
                    "from_agent_id": head_id,
                    "to_agent_id": wid,
                    "group_id": group_id,
                    "kind": "head_interrupt",
                    "reason": reason,
                    "new_directive": new_directive,
                    "created_at": now
                }
                self.db.execute("INSERT INTO agency_messages VALUES(?,?,?,?,?,?,?)", (mid, head_id, wid, group_id, "head_interrupt", now, json.dumps(msg)))
                interrupted_workers.append({"worker_id": wid, "name": w["name"], "new_status": w["status"]})
        return {
            "group_id": group_id,
            "group_name": group["name"],
            "authorized_by_head": head_id,
            "interrupted_workers": interrupted_workers,
            "reason": reason,
            "new_directive": new_directive
        }

    def dispatch_from_main_assistant(self, instruction: str, target_group_query: str = "") -> dict:
        """U12.3: Founder speaks/types to the Main Executive Personal Assistant -> Main Assistant delegates to matching Group Head -> Group Head divides work across Worker Nodes."""
        clean_instr = (instruction or "").strip()[:4000]
        if not clean_instr:
            raise ValueError("INVALID_DISPATCH: Supply a founder instruction for the Main Personal Assistant.")
        groups = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_groups ORDER BY created_at ASC").fetchall()]
        if not groups:
            self.provision_default_agency_blueprint()
            groups = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_groups ORDER BY created_at ASC").fetchall()]

        q = (target_group_query or clean_instr).lower()
        selected_group = next((g for g in groups if any(tok in q for tok in g["name"].lower().split() if len(tok) > 2)), groups[0])
        head_id = selected_group["head_agent_id"]
        workers = selected_group["workers"]
        now = time.time()

        # 1. Record Main Assistant -> Group Head delegation message
        exec_msg_id = "msg-" + secrets.token_hex(8)
        exec_msg = {
            "id": exec_msg_id,
            "from_agent_id": "agent-main-assistant",
            "to_agent_id": head_id,
            "group_id": selected_group["id"],
            "kind": "executive_to_head_delegation",
            "founder_instruction": clean_instr,
            "created_at": now
        }

        # 2. Group Head decomposes & divides work across each Worker Node in the group
        worker_assignments = []
        with self.db:
            self.db.execute(
                "INSERT INTO agency_messages VALUES(?,?,?,?,?,?,?)",
                (exec_msg_id, "agent-main-assistant", head_id, selected_group["id"], "executive_to_head_delegation", now, json.dumps(exec_msg))
            )
            for idx, w in enumerate(workers):
                subtask = f"[Step {idx + 1}/{len(workers)} · {w['name']}] Execute role '{w.get('specialty', '')}' for founder order: {clean_instr}"
                w["status"] = "assigned_not_executed"
                w["active_task_summary"] = subtask
                self.db.execute("UPDATE agency_agents SET status=?, data=? WHERE id=?", (w["status"], json.dumps(w), w["id"]))
                w_msg_id = "msg-" + secrets.token_hex(8)
                w_msg = {
                    "id": w_msg_id,
                    "from_agent_id": head_id,
                    "to_agent_id": w["id"],
                    "group_id": selected_group["id"],
                    "kind": "head_to_worker_division",
                    "subtask": subtask,
                    "step_order": idx + 1,
                    "created_at": now
                }
                self.db.execute(
                    "INSERT INTO agency_messages VALUES(?,?,?,?,?,?,?)",
                    (w_msg_id, head_id, w["id"], selected_group["id"], "head_to_worker_division", now, json.dumps(w_msg))
                )
                worker_assignments.append({
                    "step": idx + 1,
                    "worker_id": w["id"],
                    "worker_name": w["name"],
                    "browser_profile": w["browser_profile"],
                    "workspace_folder": w["workspace_folder"],
                    "assigned_subtask": subtask
                })

        return {
            "dispatched_by": "agent-main-assistant",
            "delegated_to_group": selected_group["name"],
            "group_id": selected_group["id"],
            "group_head_id": head_id,
            "group_head_name": selected_group["head_agent"]["name"],
            "founder_instruction": clean_instr,
            "worker_assignments": worker_assignments,
            "handoff_chain_active": False,
            "execution_started": False,
            "note": "Assignments recorded locally; no autonomous workers were started."
        }

    def get_graph_overview(self) -> dict:
        agents = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_agents ORDER BY created_at ASC").fetchall()]
        edges = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_edges ORDER BY created_at ASC").fetchall()]
        groups = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_groups ORDER BY created_at ASC").fetchall()]
        messages = [json.loads(r[0]) for r in self.db.execute("SELECT data FROM agency_messages ORDER BY created_at DESC LIMIT 30").fetchall()]
        return {
            "main_assistant_id": "agent-main-assistant",
            "total_agents": len(agents),
            "total_groups": len(groups),
            "total_edges": len(edges),
            "agents": agents,
            "groups": groups,
            "edges": edges,
            "recent_messages": messages
        }
