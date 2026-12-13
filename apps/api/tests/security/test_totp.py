"""TOTP (RFC 6238) / HOTP (RFC 4226) against the RFCs' test vectors, plus recovery codes,
envelope encryption of the secret, and log redaction of 2FA material."""

from __future__ import annotations

import base64
import os
import uuid
from urllib.parse import parse_qs, urlsplit

import pytest
from cryptography.exceptions import InvalidTag

from app.security import totp
from app.security.envelope import rewrap, seal, unseal
from app.security.keys import EnvKeyProvider
from app.security.redaction import SECRET_REDACTED, redact

RFC_SHA1 = b"12345678901234567890"
RFC_SHA256 = b"12345678901234567890123456789012"
RFC_SHA512 = b"1234567890123456789012345678901234567890123456789012345678901234"

# RFC 6238 Appendix B (8 digits).
RFC6238 = [
    (59, "94287082", "46119246", "90693936"),
    (1111111109, "07081804", "68084774", "25091201"),
    (1111111111, "14050471", "67062674", "99943326"),
    (1234567890, "89005924", "91819424", "93441116"),
    (2000000000, "69279037", "90698825", "38618901"),
    (20000000000, "65353130", "77737706", "47863826"),
]

# RFC 4226 Appendix D (6 digits, counters 0..9).
RFC4226 = [
    "755224",
    "287082",
    "359152",
    "969429",
    "338314",
    "254676",
    "287922",
    "162583",
    "399871",
    "520489",
]


@pytest.mark.parametrize(("at", "sha1", "sha256", "sha512"), RFC6238)
def test_rfc6238_vectors(at: int, sha1: str, sha256: str, sha512: str) -> None:
    assert totp.totp(RFC_SHA1, at, digits=8, digest="sha1") == sha1
    assert totp.totp(RFC_SHA256, at, digits=8, digest="sha256") == sha256
    assert totp.totp(RFC_SHA512, at, digits=8, digest="sha512") == sha512


@pytest.mark.parametrize(("counter", "expected"), list(enumerate(RFC4226)))
def test_rfc4226_vectors(counter: int, expected: str) -> None:
    assert totp.hotp(RFC_SHA1, counter) == expected


def test_accepts_one_step_of_drift_either_way_only() -> None:
    secret = totp.new_secret()
    now = 1_800_000_000.0
    step = totp.time_step(now)
    for offset in (-1, 0, 1):
        code = totp.hotp(secret, step + offset)
        assert totp.match_step(secret, code, at=now) == step + offset
    for offset in (-2, 2):
        assert totp.match_step(secret, totp.hotp(secret, step + offset), at=now) is None


def test_a_used_step_and_older_ones_are_refused() -> None:
    secret = totp.new_secret()
    now = 1_800_000_000.0
    step = totp.time_step(now)
    code = totp.hotp(secret, step)
    assert totp.match_step(secret, code, at=now, after_step=step - 1) == step
    assert totp.match_step(secret, code, at=now, after_step=step) is None
    # An older code can't follow a newer one either.
    assert totp.match_step(secret, totp.hotp(secret, step - 1), at=now, after_step=step) is None
    assert totp.match_step(secret, totp.hotp(secret, step + 1), at=now, after_step=step) == step + 1


def test_codes_are_normalized_and_garbage_refused() -> None:
    secret = totp.new_secret()
    now = 1_800_000_000.0
    code = totp.totp(secret, now)
    assert totp.match_step(secret, f"{code[:3]} {code[3:]}", at=now) is not None
    for bad in ("", "12345", "1234567", "abcdef", "12345a"):
        assert totp.match_step(secret, bad, at=now) is None


def test_provisioning_uri_carries_the_secret_and_issuer() -> None:
    secret = totp.new_secret()
    uri = totp.provisioning_uri(secret, "Ada Lovelace")
    parts = urlsplit(uri)
    assert (parts.scheme, parts.netloc) == ("otpauth", "totp")
    assert parts.path == "/Rewards%20Planner:Ada%20Lovelace"
    query = parse_qs(parts.query)
    assert query["secret"] == [totp.secret_to_base32(secret)]
    assert query["issuer"] == ["Rewards Planner"]
    assert (query["digits"], query["period"], query["algorithm"]) == (["6"], ["30"], ["SHA1"])
    # 160 bits = exactly 32 base32 characters, so no padding is dropped.
    assert base64.b32decode(totp.secret_to_base32(secret)) == secret


def test_recovery_codes_are_random_80_bit_and_normalize() -> None:
    codes = totp.new_recovery_codes()
    assert len(codes) == totp.RECOVERY_CODE_COUNT == len(set(codes))
    for code in codes:
        assert len(code) == 19
        assert code.count("-") == 3
        assert totp.looks_like_recovery_code(code)
        assert totp.hash_recovery_code(code) == totp.hash_recovery_code(
            " " + code.upper().replace("-", " ") + " "
        )
    assert not totp.looks_like_recovery_code("123456")


def _keys(version: int = 1, previous: dict[int, bytes] | None = None) -> EnvKeyProvider:
    keys = dict(previous or {})
    keys[version] = os.urandom(32)
    return EnvKeyProvider(keys, version)


def test_envelope_round_trip_is_bound_to_purpose_and_user() -> None:
    keys = _keys()
    user = uuid.uuid4()
    sealed = seal(b"secret-bytes", "mfa_totp", user, keys)
    assert b"secret-bytes" not in sealed.ciphertext
    assert unseal(sealed, "mfa_totp", user, keys) == b"secret-bytes"
    with pytest.raises(InvalidTag):
        unseal(sealed, "mfa_totp", uuid.uuid4(), keys)
    with pytest.raises(InvalidTag):
        unseal(sealed, "user_email", user, keys)


def test_envelope_rewrap_moves_to_the_new_key_without_changing_ciphertext() -> None:
    old = _keys(1)
    user = uuid.uuid4()
    sealed = seal(b"abc", "mfa_totp", user, old)
    new = _keys(2, previous={1: old.master_key(1)})
    moved = rewrap(sealed, "mfa_totp", user, new)
    assert moved.key_version == 2
    assert moved.ciphertext == sealed.ciphertext
    assert unseal(moved, "mfa_totp", user, EnvKeyProvider({2: new.master_key(2)}, 2)) == b"abc"


def test_redaction_scrubs_two_factor_material() -> None:
    secret = totp.secret_to_base32(totp.new_secret())
    uri = totp.provisioning_uri(totp.new_secret(), "Ada")
    code = totp.new_recovery_codes(1)[0]
    text = redact(f"uri={uri} key {secret} recovery {code} id=0190f3a4-5b6c-7d8e-9f01-23456789abcd")
    assert secret not in text
    assert code not in text
    assert "otpauth" not in text
    assert text.count(SECRET_REDACTED) == 3
    assert "0190f3a4-5b6c-7d8e-9f01-23456789abcd" in text  # UUIDs are left alone
