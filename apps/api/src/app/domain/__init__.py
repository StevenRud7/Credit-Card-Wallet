"""The rewards engine: PURE Python. No database, network, or framework imports.

Inputs are the frozen dataclasses in `types.py`; outputs are plain dataclasses.
`tests/domain/test_purity.py` fails if anything here imports outside `app.domain`.
"""
