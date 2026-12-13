"""Replay a real-card golden month through the running API and compare every number.

The golden scenario (`tests/golden/real_month_november.yaml` by default) is the engine's
expected result. This sends the same wallet and spending to a running API in
`AUTH_MODE=dev_local` (wallet cards, activations, choices, transactions), then checks the
dashboard endpoints against the scenario: totals, earned per card, and every missed
purchase with its better card. So the database, engine loader, services and endpoints
must all agree with the engine.

    uv run python -m app.scripts.replay_golden_month            # replay, check, clean up
    uv run python -m app.scripts.replay_golden_month --keep     # leave it for the dashboard
    uv run python -m app.scripts.replay_golden_month --cleanup  # remove a kept replay

Only things it created are removed: wallet cards nicknamed "Replay ..." and transactions
noted "golden replay". It refuses to run if the dev user already has other cards, so
the comparison isn't mixed with real data. Dev tool: needs the dev dependencies
(httpx, PyYAML) and the verified catalog seeded (`pnpm data:seed`).
"""

from __future__ import annotations

import argparse
import sys
from collections import defaultdict
from decimal import ROUND_HALF_UP, Decimal
from pathlib import Path
from typing import Any

import httpx
import yaml

GOLDEN = Path(__file__).resolve().parents[3] / "tests" / "golden" / "real_month_november.yaml"
NOTE = "golden replay"
PREFIX = "Replay "


def cents(value: object) -> int:
    return int(Decimal(str(value)).quantize(Decimal(1), rounding=ROUND_HALF_UP))


class Replay:
    def __init__(self, api: str) -> None:
        self.http = httpx.Client(base_url=api.rstrip("/") + "/api/v1", timeout=30)

    def call(self, method: str, path: str, **kw: Any) -> Any:
        resp = self.http.request(method, path, **kw)
        if resp.status_code >= 400:
            raise SystemExit(f"{method} {path} -> {resp.status_code}: {resp.text}")
        return resp.json() if resp.content else None

    def cleanup(self) -> int:
        removed = 0
        txs = self.call("GET", "/transactions", params={"limit": 500})["transactions"]
        for tx in txs:
            if tx["note"] == NOTE:
                self.call("DELETE", f"/transactions/{tx['id']}")
                removed += 1
        for card in self.call("GET", "/wallet/cards")["cards"]:
            if (card["nickname"] or "").startswith(PREFIX):
                self.call("DELETE", f"/wallet/cards/{card['id']}")
                removed += 1
        return removed

    def replay(self, scenario: dict[str, Any]) -> dict[str, str]:
        ids: dict[str, str] = {}
        for w in scenario["wallet"]:
            card = self.call(
                "POST",
                "/wallet/cards",
                json={
                    "card_slug": w["card"],
                    "opened_on": str(w["opened_on"]),
                    "nickname": f"{PREFIX}{w['id']}",
                },
            )
            ids[w["id"]] = card["id"]
            for activation in w.get("activations", []):
                year, quarter = str(activation).split("-Q")
                self.call("PUT", f"/wallet/cards/{card['id']}/activations/{year}/{quarter}")
            for choice in w.get("choices", []):
                self.call(
                    "PUT",
                    f"/wallet/cards/{card['id']}/choice",
                    json={"category_slug": choice["category"]},
                )
        tx_ids: dict[str, str] = {}
        for t in scenario["transactions"]:
            amount = int(t["amount_cents"])
            body = {
                "occurred_on": str(t["date"]),
                "amount_cents": abs(amount),
                "kind": "refund" if amount < 0 else "purchase",
                "merchant_slug": t.get("merchant"),
                "category_slug": t["category"],
                "user_card_id": ids[t["card"]] if t.get("card") else None,
                "via_portal": bool(t.get("portal", False)),
                "note": NOTE,
            }
            if not t.get("merchant"):
                body["merchant_text"] = f"Replay {t['id']}"
            tx_ids[t["id"]] = self.call("POST", "/transactions", json=body)["id"]
        return ids | {f"tx:{k}": v for k, v in tx_ids.items()}


def compare(replay: Replay, scenario: dict[str, Any], ids: dict[str, str]) -> list[str]:
    expect = scenario["expect"]
    dates = sorted(str(t["date"]) for t in scenario["transactions"])
    window = {"from": dates[0], "to": dates[-1]}
    problems: list[str] = []

    totals = replay.call("GET", "/rewards/summary", params=window)["totals"]
    for key in ("earned", "optimal", "missed"):
        want = cents(expect["totals"][key])
        if totals[f"{key}_cents"] != want:
            problems.append(f"total {key}: API {totals[f'{key}_cents']}, golden {want}")

    by_card_golden: dict[str, Decimal] = defaultdict(Decimal)
    for t in scenario["transactions"]:
        by_card_golden[ids[t["card"]]] += Decimal(str(expect["transactions"][t["id"]]["earned"]))
    by_card = replay.call("GET", "/rewards/summary", params=window | {"group_by": "card"})
    for group in by_card["groups"]:
        want = cents(by_card_golden.get(group["key"], Decimal(0)))
        if group["earned_cents"] != want:
            problems.append(f"{group['label']} earned: API {group['earned_cents']}, golden {want}")

    missed = replay.call("GET", "/rewards/missed", params=window | {"limit": 100})
    api_missed = {m["transaction_id"]: m for m in missed["items"]}
    for golden_id, e in expect["transactions"].items():
        tx_id = ids[f"tx:{golden_id}"]
        want = cents(e["missed"])
        item = api_missed.pop(tx_id, None)
        if want == 0:
            if item is not None:
                problems.append(f"{golden_id}: API missed {item['missed_cents']}, golden 0")
            continue
        if item is None:
            problems.append(f"{golden_id}: golden missed {want}, API lists nothing")
            continue
        for key in ("earned", "optimal", "missed"):
            if item[f"{key}_cents"] != cents(e[key]):
                problems.append(
                    f"{golden_id} {key}: API {item[f'{key}_cents']}, golden {cents(e[key])}"
                )
        best = e.get("best_card")
        if best and (item["best_card"] or {}).get("id") != ids[best]:
            problems.append(f"{golden_id}: API best card {item['best_card']}, golden {best}")
    problems.extend(f"API lists an unexpected miss: {tx}" for tx in api_missed)
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--api", default="http://127.0.0.1:8000")
    parser.add_argument("--scenario", type=Path, default=GOLDEN)
    parser.add_argument("--keep", action="store_true", help="leave the replay for the dashboard")
    parser.add_argument("--cleanup", action="store_true", help="only remove a kept replay")
    args = parser.parse_args([a for a in (sys.argv[1:] if argv is None else argv) if a != "--"])

    replay = Replay(args.api)
    health = replay.call("GET", "/health")
    if health.get("auth_mode") != "dev_local":
        print("The API must run with AUTH_MODE=dev_local (the replay uses the dev user).")
        return 2
    removed = replay.cleanup()
    if args.cleanup:
        print(f"Removed {removed} replay records.")
        return 0
    if replay.call("GET", "/wallet/cards")["cards"]:
        print(
            "The dev user already has wallet cards; the replay would mix with them.\n"
            "Remove them (or use another database) and run again."
        )
        return 2

    scenario = yaml.safe_load(args.scenario.read_text(encoding="utf-8"))
    dates = sorted(str(t["date"]) for t in scenario["transactions"])
    others = replay.call(
        "GET", "/transactions", params={"from": dates[0], "to": dates[-1], "limit": 1}
    )["total_count"]
    if others:
        print(f"The dev user already has {others} transactions from {dates[0]} to {dates[-1]}.")
        return 2
    ids = replay.replay(scenario)
    problems = compare(replay, scenario, ids)
    count = len(scenario["transactions"])
    if problems:
        print(f"MISMATCH ({len(problems)}) replaying {scenario['name']} ({count} transactions):")
        for p in problems:
            print(f"  - {p}")
    else:
        t = scenario["expect"]["totals"]
        print(
            f"OK: {scenario['name']}, {count} transactions through the API match the engine "
            f"(earned {t['earned']}, optimal {t['optimal']}, missed {t['missed']} cents)."
        )
    if args.keep:
        print("Kept: open the dashboard (Last 12 months) to see it. Remove with --cleanup.")
    else:
        replay.cleanup()
    return 1 if problems else 0


if __name__ == "__main__":
    sys.exit(main())
