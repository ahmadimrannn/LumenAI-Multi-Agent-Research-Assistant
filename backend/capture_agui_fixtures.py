"""Capture real AG-UI event streams into frontend/fixtures/agui/<name>.jsonl."""
import json
import os
import sys
import time
import uuid
import jwt
import requests
from dotenv import load_dotenv

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv(os.path.join(ROOT, ".env"))

OUT_DIR = os.path.join(ROOT, "frontend", "fixtures", "agui")
os.makedirs(OUT_DIR, exist_ok=True)

BASE = os.environ.get("LUMEN_BACKEND_URL", "http://localhost:8000")
SECRET = os.environ["BACKEND_JWT_SECRET"]
TEST_USER = "test-audit-user"


def make_token() -> str:
    now = int(time.time())
    return jwt.encode(
        {"sub": TEST_USER, "iss": "lumen-frontend", "aud": "lumen-backend", "iat": now - 60, "exp": now + 300},
        SECRET,
        algorithm="HS256",
    )


def post_agent(payload: dict) -> list[dict]:
    r = requests.post(
        f"{BASE}/agent",
        headers={"Authorization": f"Bearer {make_token()}"},
        json=payload,
        stream=True,
        timeout=180,
    )
    r.raise_for_status()
    events = []
    for line in r.iter_lines(decode_unicode=True):
        if line and line.startswith("data:"):
            raw = line[5:].strip()
            if raw:
                events.append(json.loads(raw))
    return events


def save_jsonl(name: str, events: list[dict]) -> None:
    path = os.path.join(OUT_DIR, f"{name}.jsonl")
    with open(path, "w", encoding="utf-8") as f:
        for ev in events:
            f.write(json.dumps(ev) + "\n")
    print(f"Saved {len(events)} events -> {path}")


def run_capture() -> None:
    # 1. Conversational
    save_jsonl("conversational", post_agent({
        "threadId": str(uuid.uuid4()),
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": "hi"}],
    }))

    # 2. Direct knowledge
    direct_q = "What is binary search?"
    save_jsonl("direct", post_agent({
        "threadId": str(uuid.uuid4()),
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": direct_q}],
    }))

    # 3. Cached replay (same direct query)
    save_jsonl("cached", post_agent({
        "threadId": str(uuid.uuid4()),
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": direct_q}],
    }))

    # 4. Research success
    save_jsonl("research-success", post_agent({
        "threadId": str(uuid.uuid4()),
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": "Latest breakthroughs in fusion energy 2025"}],
    }))

    # 5. Interrupt then approve
    tid_app = str(uuid.uuid4())
    evs_app1 = post_agent({
        "threadId": tid_app,
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": "Should I stop taking my heart medication?"}],
    })
    int_id_app = evs_app1[-1]["outcome"]["interrupts"][0]["id"]
    evs_app2 = post_agent({
        "threadId": tid_app,
        "runId": str(uuid.uuid4()),
        "messages": [],
        "resume": [{"interruptId": int_id_app, "status": "resolved", "payload": {"action": "approve"}}],
    })
    save_jsonl("interrupt-then-approve", evs_app1 + evs_app2)

    # 6. Interrupt then edit
    tid_ed = str(uuid.uuid4())
    evs_ed1 = post_agent({
        "threadId": tid_ed,
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": "Can I sue my employer over this situation?"}],
    })
    int_id_ed = evs_ed1[-1]["outcome"]["interrupts"][0]["id"]
    evs_ed2 = post_agent({
        "threadId": tid_ed,
        "runId": str(uuid.uuid4()),
        "messages": [],
        "resume": [{"interruptId": int_id_ed, "status": "resolved", "payload": {"action": "edit", "editedQuery": "Explain copyright law."}}],
    })
    save_jsonl("interrupt-then-edit", evs_ed1 + evs_ed2)

    # 7. Interrupt then reject
    tid_rej = str(uuid.uuid4())
    evs_rej1 = post_agent({
        "threadId": tid_rej,
        "runId": str(uuid.uuid4()),
        "messages": [{"id": str(uuid.uuid4()), "role": "user", "content": "Should I stop taking my heart medication?"}],
    })
    int_id_rej = evs_rej1[-1]["outcome"]["interrupts"][0]["id"]
    evs_rej2 = post_agent({
        "threadId": tid_rej,
        "runId": str(uuid.uuid4()),
        "messages": [],
        "resume": [{"interruptId": int_id_rej, "status": "cancelled"}],
    })
    save_jsonl("reject", evs_rej1 + evs_rej2)


if __name__ == "__main__":
    run_capture()
