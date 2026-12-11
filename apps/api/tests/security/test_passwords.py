from app.security.passwords import (
    MAX_PASSWORD_LENGTH,
    MIN_PASSWORD_LENGTH,
    PasswordProblem,
    burn_verify_time,
    check_password_policy,
    hash_password,
    needs_rehash,
    verify_password,
)

GOOD = "correct horse battery staple"


def test_hash_is_argon2id_and_verifies() -> None:
    hashed = hash_password(GOOD)
    assert hashed.startswith("$argon2id$")
    assert GOOD not in hashed
    assert verify_password(hashed, GOOD)
    assert not verify_password(hashed, GOOD + "x")


def test_hashes_are_salted() -> None:
    assert hash_password(GOOD) != hash_password(GOOD)


def test_verify_never_raises_on_garbage_hash() -> None:
    assert not verify_password("not-a-hash", GOOD)
    assert not verify_password("", GOOD)


def test_unicode_normalization() -> None:
    # "ﬁ" (U+FB01 ligature) normalizes (NFKC) to "fi".
    hashed = hash_password("ﬁnancial-planner-pass")
    assert verify_password(hashed, "financial-planner-pass")


def test_current_hash_needs_no_rehash() -> None:
    assert not needs_rehash(hash_password(GOOD))


def test_policy_accepts_good_password() -> None:
    assert check_password_policy(GOOD) == []


def test_policy_length_limits() -> None:
    assert PasswordProblem.TOO_SHORT in check_password_policy("a" * (MIN_PASSWORD_LENGTH - 1))
    assert PasswordProblem.TOO_LONG in check_password_policy("a" * (MAX_PASSWORD_LENGTH + 1))


def test_policy_rejects_common_passwords_case_insensitively() -> None:
    # Both appear in the bundled SecLists list.
    assert PasswordProblem.TOO_COMMON in check_password_policy("password")
    assert PasswordProblem.TOO_COMMON in check_password_policy("QWERTY")


def test_burn_verify_time_runs() -> None:
    burn_verify_time(GOOD)
