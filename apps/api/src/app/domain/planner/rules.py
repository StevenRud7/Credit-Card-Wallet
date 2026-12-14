"""Issuer application rules, evaluated from DATA (PROJECT_BRIEF.md 7.5).

Rules come from `card-data/catalog/issuer-rules.yaml` (seeded to `issuer_rules`). This
module knows rule TYPES, never issuers: one evaluator per `rule_type`, driven entirely by
the rule's `params` and `scope`. Adding a rule type = one evaluator in `EVALUATORS` + tests.

Params per rule type (validated by `carddata`; see the YAML file's header):
- `max_new_accounts_in_window`, `application_velocity`: `max_accounts` (the most accounts
  that may already be opened in the window for an application to pass: 5/24 -> 4),
  `window` ({months: N} or {days: N}), `counts`.
- `max_open_cards`: `max_open` (blocked when that many are open), `counts`.
- `bonus_once_per_lifetime`: `trigger`, `on`.
- `bonus_cooldown_months`: `months`, `trigger`, `on`.
- `not_while_holding`: `on`.
- `custom`: shown as a caution, never evaluated.
Every rule has an `effect`: `no_approval` (blocks the application) or `no_bonus` (approved,
but the welcome offer isn't paid).

`counts` = {issuers: all | same, card_kinds: [...], include_authorized_users, cards?}.
`trigger` = held (you have or had the card) | opened | bonus_received. `on` = this_card or
a list of card slugs.

Dates
- An account counts in a window on date `d` when `opened_on <= d < opened_on + window`,
  so it stops counting on `opened_on + window` (the date a block "clears").
- `Account.closed_on` is the last day the card was open (inclusive), like the wallet.
- Cooldowns run from the trigger: `held` from the day after the card closed (an open card
  never clears), `opened` from the open date, `bonus_received` from the bonus date. When
  the bonus date isn't known, the open date is used (the earliest it could be).

Accounts flagged `counts_toward_new_accounts=False` (the wallet's "counts toward 5/24" set
off, e.g. an authorized-user card the issuer ignores) are left out of every count.

Rules that aren't verified (`enforced=False`) never block: when they would apply, they are
returned as cautions. So are `custom` rules (always) and rules whose params can't be read.
"""

from __future__ import annotations

from collections.abc import Callable, Mapping, Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from enum import StrEnum

from app.domain.periods import add_months


class RuleEffect(StrEnum):
    NO_APPROVAL = "no_approval"
    NO_BONUS = "no_bonus"


class RuleType(StrEnum):
    MAX_NEW_ACCOUNTS_IN_WINDOW = "max_new_accounts_in_window"
    APPLICATION_VELOCITY = "application_velocity"
    MAX_OPEN_CARDS = "max_open_cards"
    BONUS_ONCE_PER_LIFETIME = "bonus_once_per_lifetime"
    BONUS_COOLDOWN_MONTHS = "bonus_cooldown_months"
    NOT_WHILE_HOLDING = "not_while_holding"
    CUSTOM = "custom"


class CardKind(StrEnum):
    PERSONAL = "personal"
    BUSINESS = "business"


class ApplicationResult(StrEnum):
    APPROVED = "approved"
    DENIED = "denied"
    PENDING = "pending"


class Status(StrEnum):
    ALLOWED = "allowed"
    # Approval is fine, but the welcome offer wouldn't be paid.
    BONUS_INELIGIBLE = "bonus_ineligible"
    BLOCKED = "blocked"


@dataclass(frozen=True, slots=True)
class IssuerRule:
    slug: str
    issuer: str
    name: str
    rule_type: str
    params: Mapping[str, object]
    scope: Mapping[str, object]
    explanation: str = ""
    # Verified rules are enforced; the others are only shown as cautions.
    enforced: bool = True


@dataclass(frozen=True, slots=True)
class Product:
    """A card product as the planner sees it. `slug`/`issuer` are None for a card that
    isn't in the catalog (a free-text application)."""

    slug: str | None
    name: str
    issuer: str | None
    card_kind: CardKind = CardKind.PERSONAL


@dataclass(frozen=True, slots=True)
class Account:
    """A card account in a member's history: a wallet card, an approved (or pending)
    application that isn't in the wallet, or a card the plan schedules."""

    product: Product
    opened_on: date
    # Last day open (inclusive); None = still open.
    closed_on: date | None = None
    counts_toward_new_accounts: bool = True
    bonus_received_on: date | None = None
    planned: bool = False

    def is_open_on(self, on: date) -> bool:
        return self.opened_on <= on and (self.closed_on is None or on <= self.closed_on)


@dataclass(frozen=True, slots=True)
class Application:
    applied_on: date
    result: ApplicationResult
    product: Product
    bonus_received_on: date | None = None


# An approved application this close to a wallet card of the same product is that card.
MATCH_DAYS = 60


@dataclass(frozen=True, slots=True)
class History:
    """Everything the rules look at for one household member."""

    accounts: tuple[Account, ...] = ()
    # Every application date (any result): spacing between applications.
    application_dates: tuple[date, ...] = ()

    def with_pick(self, product: Product, on: date) -> History:
        return History(
            accounts=(*self.accounts, Account(product, on, planned=True)),
            application_dates=(*self.application_dates, on),
        )

    def last_application(self) -> date | None:
        # Authorized-user cards that don't count aren't your applications.
        opened = (a.opened_on for a in self.accounts if a.counts_toward_new_accounts)
        dates = [*self.application_dates, *opened]
        return max(dates) if dates else None


def build_history(cards: Sequence[Account], applications: Sequence[Application]) -> History:
    """Wallet cards plus applications. An approved application for a product the member
    holds, within `MATCH_DAYS` of that card's open date, is that card (it lends the card
    its bonus date); other approved and pending applications become accounts of their own
    (pending ones conservatively, as if approved). Denied ones only count as applications.
    """
    accounts = list(cards)
    matched: set[int] = set()
    extra: list[Account] = []
    for app in sorted(applications, key=lambda a: a.applied_on):
        if app.result is ApplicationResult.DENIED:
            continue
        hit = next(
            (
                i
                for i, card in enumerate(accounts)
                if i not in matched
                and app.product.slug is not None
                and card.product.slug == app.product.slug
                and abs((card.opened_on - app.applied_on).days) <= MATCH_DAYS
            ),
            None,
        )
        if hit is not None:
            matched.add(hit)
            card = accounts[hit]
            if card.bonus_received_on is None and app.bonus_received_on is not None:
                accounts[hit] = Account(
                    card.product,
                    card.opened_on,
                    card.closed_on,
                    card.counts_toward_new_accounts,
                    app.bonus_received_on,
                    card.planned,
                )
            continue
        extra.append(Account(app.product, app.applied_on, bonus_received_on=app.bonus_received_on))
    return History(
        accounts=(*accounts, *extra),
        application_dates=tuple(sorted(a.applied_on for a in applications)),
    )


@dataclass(frozen=True, slots=True)
class RuleHit:
    rule: IssuerRule
    effect: RuleEffect
    # The date the rule stops applying; None = not by itself (close a card, or never).
    clears_on: date | None
    # Plain language: what in your history triggers it.
    detail: str


@dataclass(frozen=True, slots=True)
class Eligibility:
    on: date
    blocks: tuple[RuleHit, ...] = ()
    bonus_blocks: tuple[RuleHit, ...] = ()
    cautions: tuple[RuleHit, ...] = ()

    @property
    def status(self) -> Status:
        if self.blocks:
            return Status.BLOCKED
        if self.bonus_blocks:
            return Status.BONUS_INELIGIBLE
        return Status.ALLOWED

    @property
    def clears_on(self) -> date | None:
        """When every block has cleared (None: blocked with no end date, or not blocked)."""
        return _latest(self.blocks)

    @property
    def bonus_clears_on(self) -> date | None:
        return _latest(self.bonus_blocks)


def _latest(hits: Sequence[RuleHit]) -> date | None:
    if not hits or any(h.clears_on is None for h in hits):
        return None
    return max(h.clears_on for h in hits if h.clears_on is not None)


# ---------------------------------------------------------------- scope and counting


def applies_to(rule: IssuerRule, product: Product) -> bool:
    """Whether a rule covers an application for `product` (its `scope`)."""
    if product.issuer is None or product.issuer != rule.issuer:
        return False
    cards = rule.scope.get("cards")
    if isinstance(cards, list) and product.slug in cards:
        return True
    if rule.scope.get("all_issuer_cards"):
        kind = rule.scope.get("card_kind")
        return kind is None or kind == product.card_kind.value
    return False


def _counted(rule: IssuerRule, account: Account) -> bool:
    if not account.counts_toward_new_accounts:
        return False
    counts = rule.params.get("counts")
    if not isinstance(counts, Mapping):
        raise ValueError("counts must be a mapping")
    issuers = counts.get("issuers", "all")
    if issuers == "same" and account.product.issuer != rule.issuer:
        return False
    kinds = counts.get("card_kinds")
    if isinstance(kinds, list) and account.product.card_kind.value not in kinds:
        return False
    cards = counts.get("cards")
    return not (isinstance(cards, list) and account.product.slug not in cards)


def _int(rule: IssuerRule, name: str) -> int:
    value = rule.params.get(name)
    if isinstance(value, bool) or not isinstance(value, int):
        raise ValueError(f"{name} must be a whole number")
    return value


def window_end(opened_on: date, window: Mapping[str, object]) -> date:
    """The date an account opened on `opened_on` stops counting in `window`."""
    months, days = window.get("months"), window.get("days")
    if isinstance(months, int) and not isinstance(months, bool):
        return add_months(opened_on, months)
    if isinstance(days, int) and not isinstance(days, bool):
        return opened_on + timedelta(days=days)
    raise ValueError("window must be {months: N} or {days: N}")


def window_label(window: Mapping[str, object]) -> str:
    months, days = window.get("months"), window.get("days")
    if months is not None:
        return f"{months} months"
    return f"{days} days"


def _plural(n: int, word: str) -> str:
    return f"{n} {word}" if n == 1 else f"{n} {word}s"


def _kinds_label(rule: IssuerRule) -> str:
    counts = rule.params.get("counts")
    words: list[str] = []
    if isinstance(counts, Mapping):
        if counts.get("issuers") == "same" or counts.get("cards"):
            words.append(rule.issuer)
        kinds = counts.get("card_kinds")
        if isinstance(kinds, list) and len(kinds) == 1:
            words.append(str(kinds[0]))
    return " ".join(words)


def _effect(rule: IssuerRule) -> RuleEffect:
    return RuleEffect(str(rule.params.get("effect")))


def _on_slugs(rule: IssuerRule, product: Product) -> set[str]:
    on = rule.params.get("on")
    if on == "this_card":
        return {product.slug} if product.slug else set()
    if isinstance(on, list):
        return {str(s) for s in on}
    raise ValueError("`on` must be this_card or a list of card slugs")


# ---------------------------------------------------------------- evaluators

type Evaluator = Callable[[IssuerRule, Product, History, date], RuleHit | None]


def eval_window_count(
    rule: IssuerRule, product: Product, history: History, on: date
) -> RuleHit | None:
    """`max_new_accounts_in_window` and `application_velocity`: too many counted accounts
    opened in the window. Clears when enough of them age out."""
    window = rule.params.get("window")
    if not isinstance(window, Mapping):
        raise ValueError("window must be {months: N} or {days: N}")
    max_accounts = _int(rule, "max_accounts")
    ends = sorted(
        end
        for a in history.accounts
        if a.opened_on <= on and _counted(rule, a) and on < (end := window_end(a.opened_on, window))
    )
    if len(ends) <= max_accounts:
        return None
    kinds = _kinds_label(rule)
    noun = f"new {kinds} card" if kinds else "new card"
    detail = (
        f"{_plural(len(ends), noun)} in the last {window_label(window)} "
        f"({max_accounts} or fewer needed)"
    )
    return RuleHit(rule, _effect(rule), ends[len(ends) - max_accounts - 1], detail)


def eval_max_open(rule: IssuerRule, product: Product, history: History, on: date) -> RuleHit | None:
    """`max_open_cards`: already holding the most counted cards allowed. No end date."""
    max_open = _int(rule, "max_open")
    held = [a for a in history.accounts if a.is_open_on(on) and _counted(rule, a)]
    if len(held) < max_open:
        return None
    kinds = _kinds_label(rule)
    noun = f"{kinds} card" if kinds else "card"
    detail = f"{_plural(len(held), noun)} open (at most {max_open}); close one first"
    return RuleHit(rule, _effect(rule), None, detail)


def _trigger_dates(
    rule: IssuerRule, product: Product, history: History, on: date
) -> list[tuple[Account, date | None]]:
    """Accounts that trigger a bonus rule, with the trigger's start (None: ongoing)."""
    slugs = _on_slugs(rule, product)
    trigger = rule.params.get("trigger")
    out: list[tuple[Account, date | None]] = []
    for a in history.accounts:
        if a.product.slug not in slugs or a.opened_on > on:
            continue
        if trigger == "held":
            out.append((a, None if a.is_open_on(on) else a.closed_on))
        elif trigger == "opened":
            out.append((a, a.opened_on))
        elif trigger == "bonus_received":
            received = a.bonus_received_on or a.opened_on
            if received <= on:
                out.append((a, received))
        else:
            raise ValueError("trigger must be held, opened or bonus_received")
    return out


def _trigger_words(rule: IssuerRule, account: Account) -> str:
    match rule.params.get("trigger"):
        case "held":
            return f"you have or had the {account.product.name}"
        case "opened":
            return f"you opened the {account.product.name} on {account.opened_on.isoformat()}"
        case _:
            if account.bonus_received_on is not None:
                return (
                    f"you got the {account.product.name} bonus on "
                    f"{account.bonus_received_on.isoformat()}"
                )
            return (
                f"you got the {account.product.name} bonus (counted from its open date, "
                f"{account.opened_on.isoformat()})"
            )


def eval_once_per_lifetime(
    rule: IssuerRule, product: Product, history: History, on: date
) -> RuleHit | None:
    """`bonus_once_per_lifetime`: any triggering card in your history, forever."""
    hits = _trigger_dates(rule, product, history, on)
    if not hits:
        return None
    return RuleHit(rule, _effect(rule), None, _trigger_words(rule, hits[0][0]))


def eval_cooldown(rule: IssuerRule, product: Product, history: History, on: date) -> RuleHit | None:
    """`bonus_cooldown_months`: `months` since the trigger. `held` runs from the day after
    the card closed; a card you still hold never clears."""
    months = _int(rule, "months")
    latest: tuple[Account, date | None] | None = None
    held = rule.params.get("trigger") == "held"
    for account, trigger_on in _trigger_dates(rule, product, history, on):
        start = trigger_on + timedelta(days=1) if trigger_on is not None and held else trigger_on
        clears = None if start is None else add_months(start, months)
        if clears is not None and clears <= on:
            continue
        if latest is None or clears is None or (latest[1] is not None and clears > latest[1]):
            latest = (account, clears)
    if latest is None:
        return None
    account, clears = latest
    detail = f"{_trigger_words(rule, account)}; {months} months must pass"
    return RuleHit(rule, _effect(rule), clears, detail)


def eval_not_while_holding(
    rule: IssuerRule, product: Product, history: History, on: date
) -> RuleHit | None:
    """`not_while_holding`: you hold one of the named cards. Ends when you close it."""
    slugs = _on_slugs(rule, product)
    held = next((a for a in history.accounts if a.product.slug in slugs and a.is_open_on(on)), None)
    if held is None:
        return None
    detail = f"you have the {held.product.name}; close or change it first"
    return RuleHit(rule, _effect(rule), None, detail)


EVALUATORS: dict[str, Evaluator] = {
    RuleType.MAX_NEW_ACCOUNTS_IN_WINDOW: eval_window_count,
    RuleType.APPLICATION_VELOCITY: eval_window_count,
    RuleType.MAX_OPEN_CARDS: eval_max_open,
    RuleType.BONUS_ONCE_PER_LIFETIME: eval_once_per_lifetime,
    RuleType.BONUS_COOLDOWN_MONTHS: eval_cooldown,
    RuleType.NOT_WHILE_HOLDING: eval_not_while_holding,
}


@dataclass(frozen=True, slots=True)
class _Acc:
    blocks: list[RuleHit] = field(default_factory=list)
    bonus: list[RuleHit] = field(default_factory=list)
    cautions: list[RuleHit] = field(default_factory=list)


def evaluate(
    product: Product, history: History, rules: Sequence[IssuerRule], on: date
) -> Eligibility:
    """Every rule that covers an application for `product` on `on`."""
    acc = _Acc()
    for rule in rules:
        if not applies_to(rule, product):
            continue
        evaluator = EVALUATORS.get(rule.rule_type)
        if evaluator is None:
            acc.cautions.append(RuleHit(rule, RuleEffect.NO_APPROVAL, None, rule.explanation))
            continue
        try:
            hit = evaluator(rule, product, history, on)
        except ValueError, TypeError:
            acc.cautions.append(
                RuleHit(rule, RuleEffect.NO_APPROVAL, None, "We couldn't check this rule.")
            )
            continue
        if hit is None:
            continue
        if not rule.enforced:
            acc.cautions.append(hit)
        elif hit.effect is RuleEffect.NO_APPROVAL:
            acc.blocks.append(hit)
        else:
            acc.bonus.append(hit)
    return Eligibility(on, tuple(acc.blocks), tuple(acc.bonus), tuple(acc.cautions))


def earliest_allowed(
    product: Product, history: History, rules: Sequence[IssuerRule], start: date, until: date
) -> Eligibility:
    """The first evaluation on or after `start` (and no later than `until`) where no rule
    blocks, following each block's clear date. Returns the last evaluation when the card
    stays blocked (with no end date, or past `until`)."""
    on = start
    while True:
        result = evaluate(product, history, rules, on)
        clears = result.clears_on
        if result.status is not Status.BLOCKED or clears is None or clears > until:
            return result
        on = max(clears, on + timedelta(days=1))


def new_accounts(history: History, on: date, months: int, kinds: frozenset[CardKind]) -> list[date]:
    """Open dates of counted accounts of `kinds` opened in the `months` before `on` (the
    generic "x/24" count shown per member), oldest first."""
    return sorted(
        a.opened_on
        for a in history.accounts
        if a.counts_toward_new_accounts
        and a.product.card_kind in kinds
        and a.opened_on <= on < add_months(a.opened_on, months)
    )
