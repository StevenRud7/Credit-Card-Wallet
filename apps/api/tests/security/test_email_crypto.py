import os
import uuid
from dataclasses import replace

import pytest
from cryptography.exceptions import InvalidTag
from pydantic import SecretStr

from app.security.blind_index import email_blind_index, normalize_email
from app.security.email_crypto import EncryptedEmail, encrypt_email, rewrap_email_key
from app.security.keys import EnvKeyProvider, decode_key
from app.services.email_access import email_for_own_settings, email_for_sending
from tests.conftest import make_settings, random_key

EMAIL = "Jane.Doe@Example.com"


@pytest.fixture
def keys() -> EnvKeyProvider:
    return EnvKeyProvider({1: os.urandom(32)}, current_version=1)


def test_roundtrip(keys: EnvKeyProvider) -> None:
    uid = uuid.uuid4()
    enc = encrypt_email(EMAIL, uid, keys)
    assert EMAIL.encode() not in enc.ciphertext
    assert enc.key_version == 1
    assert len(enc.nonce) == 12
    assert email_for_sending(enc, user_id=uid, keys=keys) == EMAIL


def test_same_email_encrypts_differently(keys: EnvKeyProvider) -> None:
    uid = uuid.uuid4()
    a, b = encrypt_email(EMAIL, uid, keys), encrypt_email(EMAIL, uid, keys)
    assert a.ciphertext != b.ciphertext
    assert a.nonce != b.nonce
    assert a.wrapped_key != b.wrapped_key


def test_ciphertext_is_bound_to_its_owner(keys: EnvKeyProvider) -> None:
    enc = encrypt_email(EMAIL, uuid.uuid4(), keys)
    with pytest.raises(InvalidTag):
        email_for_sending(enc, user_id=uuid.uuid4(), keys=keys)


def test_tampering_is_detected(keys: EnvKeyProvider) -> None:
    uid = uuid.uuid4()
    enc = encrypt_email(EMAIL, uid, keys)
    flipped = bytes([enc.ciphertext[0] ^ 1]) + enc.ciphertext[1:]
    with pytest.raises(InvalidTag):
        email_for_sending(replace(enc, ciphertext=flipped), user_id=uid, keys=keys)


def test_wrong_master_key_fails(keys: EnvKeyProvider) -> None:
    uid = uuid.uuid4()
    enc = encrypt_email(EMAIL, uid, keys)
    other = EnvKeyProvider({1: os.urandom(32)}, current_version=1)
    with pytest.raises(InvalidTag):
        email_for_sending(enc, user_id=uid, keys=other)


def test_key_rotation_rewraps_without_touching_ciphertext() -> None:
    uid = uuid.uuid4()
    k1, k2 = os.urandom(32), os.urandom(32)
    old = EnvKeyProvider({1: k1}, current_version=1)
    enc = encrypt_email(EMAIL, uid, old)

    both = EnvKeyProvider({1: k1, 2: k2}, current_version=2)
    rotated = rewrap_email_key(enc, uid, both)
    assert rotated.key_version == 2
    assert rotated.ciphertext == enc.ciphertext
    assert rotated.wrapped_key != enc.wrapped_key

    only_new = EnvKeyProvider({2: k2}, current_version=2)
    assert email_for_sending(rotated, user_id=uid, keys=only_new) == EMAIL
    # Already current: no-op.
    assert rewrap_email_key(rotated, uid, both) is rotated


def test_own_settings_requires_owner(keys: EnvKeyProvider) -> None:
    owner = uuid.uuid4()
    enc = encrypt_email(EMAIL, owner, keys)
    assert (
        email_for_own_settings(enc, owner_user_id=owner, requesting_user_id=owner, keys=keys)
        == EMAIL
    )
    with pytest.raises(PermissionError):
        email_for_own_settings(enc, owner_user_id=owner, requesting_user_id=uuid.uuid4(), keys=keys)


def test_key_provider_validation() -> None:
    with pytest.raises(ValueError, match="32 bytes"):
        EnvKeyProvider({1: b"short"}, current_version=1)
    with pytest.raises(ValueError, match="no key"):
        EnvKeyProvider({1: os.urandom(32)}, current_version=2)


def test_key_provider_from_settings() -> None:
    provider = EnvKeyProvider.from_settings(make_settings())
    assert len(provider.master_key(provider.current_version())) == 32
    with pytest.raises(RuntimeError, match="EMAIL_ENC_MASTER_KEY"):
        EnvKeyProvider.from_settings(make_settings(email_enc_master_key=None))


def test_decode_key_accepts_padded_and_unpadded() -> None:
    raw = os.urandom(32)
    import base64

    assert decode_key(base64.urlsafe_b64encode(raw).decode()) == raw
    assert decode_key(base64.urlsafe_b64encode(raw).decode().rstrip("=")) == raw
    assert decode_key(base64.b64encode(raw).decode()) == raw
    assert len(decode_key(SecretStr(random_key()).get_secret_value())) == 32


def test_blind_index_normalizes_and_is_keyed() -> None:
    key = os.urandom(32)
    a = email_blind_index("  Jane.Doe@Example.COM ", key)
    assert a == email_blind_index("jane.doe@example.com", key)
    assert len(a) == 32
    assert a != email_blind_index("jane.doe@example.com", os.urandom(32))
    # No provider-specific rules: dots and +tags stay significant.
    assert a != email_blind_index("janedoe@example.com", key)
    assert a != email_blind_index("jane.doe+x@example.com", key)
    assert normalize_email(" A@B.C ") == "a@b.c"
    with pytest.raises(ValueError, match="32 bytes"):
        email_blind_index("a@b.c", b"short")


def test_encrypted_email_is_frozen(keys: EnvKeyProvider) -> None:
    enc = encrypt_email(EMAIL, uuid.uuid4(), keys)
    assert isinstance(enc, EncryptedEmail)
    with pytest.raises(AttributeError):
        enc.key_version = 9  # type: ignore[misc]
