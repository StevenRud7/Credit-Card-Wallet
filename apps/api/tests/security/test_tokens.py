import base64

from app.security.tokens import generate_token, hash_token, token_matches


def test_token_has_256_bits_and_is_unique() -> None:
    tokens = {generate_token() for _ in range(200)}
    assert len(tokens) == 200
    raw = base64.urlsafe_b64decode(next(iter(tokens)) + "==")
    assert len(raw) == 32


def test_only_hash_is_stored_and_matches() -> None:
    token = generate_token()
    stored = hash_token(token)
    assert len(stored) == 32
    assert token.encode() not in stored
    assert token_matches(token, stored)
    assert not token_matches(generate_token(), stored)
