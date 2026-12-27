"""Per-chat permanent skill, browser, drive, and channel memory store with sibling cloning support."""
import copy, json, re, secrets, time


class ChatMemoryStore:
    """Stores per-chat learned preferences (browser route, signed-in accounts, YouTube channel,
    preferred download drives/folders, learned procedures, and pending clarifications) in SQLite.
    Supports 1-click sibling chat cloning so cloned chats inherit all taught knowledge."""

    def __init__(self, db):
        self.db = db
        self.db.execute(
            "CREATE TABLE IF NOT EXISTS chat_skill_memory("
            "chat_id TEXT PRIMARY KEY, parent_chat_id TEXT, sibling_group_id TEXT, "
            "updated_at REAL NOT NULL, data TEXT NOT NULL)"
        )
        self.db.commit()

    def _default_record(self, chat_id: str) -> dict:
        return {
            "chat_id": str(chat_id),
            "parent_chat_id": None,
            "sibling_group_id": f"sib-{chat_id[:12]}",
            "browser_preference": None,  # e.g. 'chrome_extension' or 'dedicated_agent_browser'
            "browser_profile": f"AgentProfile-{chat_id}",
            "accounts": {},              # e.g. {'chatgpt': 'signed_in', 'youtube_channel': 'My Channel'}
            "folders": {},               # e.g. {'drive_c': 'C:/PCVoiceAgent-Downloads', 'drive_d': 'D:/PCVoiceAgent-Downloads'}
            "learned_procedures": [],
            "pending_clarification": None,
            "last_execution_receipt": None,
            "updated_at": time.time()
        }

    def get(self, chat_id: str) -> dict:
        cid = str(chat_id or "default")
        row = self.db.execute("SELECT data FROM chat_skill_memory WHERE chat_id=?", (cid,)).fetchone()
        if not row:
            rec = self._default_record(cid)
            self.save(cid, rec)
            return rec
        try:
            loaded = json.loads(row[0])
            base = self._default_record(cid)
            base.update(loaded)
            return base
        except Exception:
            rec = self._default_record(cid)
            self.save(cid, rec)
            return rec

    def save(self, chat_id: str, record: dict) -> dict:
        cid = str(chat_id or "default")
        now = time.time()
        record["chat_id"] = cid
        record["updated_at"] = now
        with self.db:
            self.db.execute(
                "INSERT OR REPLACE INTO chat_skill_memory(chat_id, parent_chat_id, sibling_group_id, updated_at, data) "
                "VALUES(?,?,?,?,?)",
                (
                    cid,
                    record.get("parent_chat_id"),
                    record.get("sibling_group_id") or f"sib-{cid[:12]}",
                    now,
                    json.dumps(record)
                )
            )
        return record

    def clone_to_sibling(self, source_chat_id: str, new_chat_id: str | None = None) -> dict:
        """Clones all learned browser/account/channel/folder bindings from source_chat_id into a new sibling chat."""
        src = self.get(source_chat_id)
        target_id = str(new_chat_id or secrets.token_hex(12))
        group_id = src.get("sibling_group_id") or f"sib-{str(source_chat_id)[:12]}"
        if src.get("sibling_group_id") != group_id:
            src["sibling_group_id"] = group_id
            self.save(source_chat_id, src)

        cloned = copy.deepcopy(src)
        cloned["chat_id"] = target_id
        cloned["parent_chat_id"] = str(source_chat_id)
        cloned["sibling_group_id"] = group_id
        cloned["browser_profile"] = f"AgentProfile-{target_id}"
        cloned["pending_clarification"] = None
        cloned["last_execution_receipt"] = None
        self.save(target_id, cloned)
        return {
            "source_chat_id": str(source_chat_id),
            "sibling_chat_id": target_id,
            "sibling_group_id": group_id,
            "inherited_memory": cloned,
            "siblings": self.list_siblings(target_id)
        }

    def list_siblings(self, chat_id: str) -> list[dict]:
        rec = self.get(chat_id)
        group_id = rec.get("sibling_group_id") or f"sib-{str(chat_id)[:12]}"
        rows = self.db.execute(
            "SELECT chat_id, parent_chat_id, updated_at, data FROM chat_skill_memory WHERE sibling_group_id=? ORDER BY updated_at ASC",
            (group_id,)
        ).fetchall()
        result = []
        for cid, parent_id, upd, raw in rows:
            try:
                d = json.loads(raw)
            except Exception:
                d = {}
            result.append({
                "chat_id": cid,
                "parent_chat_id": parent_id,
                "browser_profile": d.get("browser_profile") or f"AgentProfile-{cid}",
                "browser_preference": d.get("browser_preference"),
                "accounts": d.get("accounts") or {},
                "folders": d.get("folders") or {},
                "updated_at": upd
            })
        return result

    def extract_and_learn_from_user_message(self, chat_id: str, text: str) -> dict:
        """Detects when the user teaches or clarifies a browser, account, YouTube channel, or folder preference
        and stores it permanently in this chat's memory."""
        raw = str(text or "").strip()
        low = raw.lower()
        rec = self.get(chat_id)
        learned_now = {}

        # 1. Browser preference learning
        if re.search(r"\b(?:use|open\s+in|select|switch\s+to)\s+(?:my\s+)?(?:personal\s+chrome|chrome\s+browser|existing\s+chrome|main\s+chrome|chrome\s+tab)\b", low):
            rec["browser_preference"] = "personal_chrome"
            learned_now["browser_preference"] = "personal_chrome"
        elif re.search(r"\b(?:use|open\s+in|select|switch\s+to)\s+(?:the\s+)?(?:dedicated\s+browser|agent\s+browser|isolated\s+browser|playwright\s+browser|dedicated\s+profile)\b", low):
            rec["browser_preference"] = "dedicated_agent_browser"
            learned_now["browser_preference"] = "dedicated_agent_browser"
        elif re.search(r"\b(?:use|open\s+in)\s+(?:microsoft\s+)?edge\b", low):
            rec["browser_preference"] = "edge_browser"
            learned_now["browser_preference"] = "edge_browser"

        # 2. YouTube channel learning
        m_yt = re.search(
            r"(?:youtube\s+channel(?:\s+name|\s+is)?|upload\s+to\s+(?:my\s+)?(?:youtube\s+)?channel|channel\s+called|channel\s+named)\s*[:=-]?\s*[\"']?([A-Za-z0-9_.\- &]{2,60})[\"']?",
            raw,
            re.I
        )
        if m_yt:
            ch_name = m_yt.group(1).strip().rstrip(".,;!")
            if ch_name.lower() not in ("and", "then", "from", "with", "in", "on", "the", "my"):
                rec.setdefault("accounts", {})["youtube_channel"] = ch_name
                learned_now["youtube_channel"] = ch_name

        # 3. ChatGPT / Gemini account or tab learning
        if re.search(r"\b(?:chatgpt\s+is\s+signed\s+in|use\s+my\s+chatgpt\s+account|chatgpt\s+plus\s+account)\b", low):
            rec.setdefault("accounts", {})["chatgpt"] = "signed_in_confirmed"
            learned_now["chatgpt_account"] = "signed_in_confirmed"
        if re.search(r"\b(?:gemini\s+is\s+signed\s+in|use\s+my\s+gemini\s+account|google\s+gemini\s+account)\b", low):
            rec.setdefault("accounts", {})["gemini"] = "signed_in_confirmed"
            learned_now["gemini_account"] = "signed_in_confirmed"

        # 4. Explicit Windows path learning (e.g. D:\MyFolder or C:\Videos)
        m_path = re.search(r"\b([CDcd]:[\\/][A-Za-z0-9_.\-\\/ ]{1,120})", raw)
        if m_path:
            clean_path = m_path.group(1).strip().rstrip(".,;!")
            drive_key = "drive_" + clean_path[0].lower()
            rec.setdefault("folders", {})[drive_key] = clean_path
            learned_now[drive_key] = clean_path

        # 5. Reusable workflow/procedure rule learning
        if re.search(r"\b(?:always\s+remember|from\s+now\s+on|whenever\s+i\s+ask|remember\s+for\s+this\s+chat)\b", low):
            rule_text = raw[:300]
            if rule_text not in rec.setdefault("learned_procedures", []):
                rec["learned_procedures"].append(rule_text)
                learned_now["learned_procedure"] = rule_text

        if learned_now:
            self.save(chat_id, rec)
        return {"memory": rec, "learned_now": learned_now}
