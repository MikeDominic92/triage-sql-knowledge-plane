"""Deterministic text utilities: tokenization, light stemming, hashed token vectors."""
from __future__ import annotations

import hashlib
import math
import re
from functools import lru_cache

from ..models import EMBEDDING_DIM

_TOKEN_RE = re.compile(r"[a-z0-9]+(?:[_'][a-z0-9]+)*")

STOPWORDS = frozenset(
    """
    a about above after again against all also am an and any are as at be because been before being
    below between both but by can could did do does doing done down during each few for from further
    had has have having he her here hers herself him himself his how i if in into is it its itself just
    me more most my myself no nor not now of off on once only or other our ours ourselves out over own
    same she should so some such than that the their theirs them themselves then there these they this
    those through to too under until up very was we were what when where which while who whom why will
    with would you your yours yourself yourselves let lets us via per since still yet got get getting
    hi hello hey thanks thank please team folks someone anyone anything something everything kind
    regards cheers asap today yesterday tomorrow week weeks last next new look looks looking see seems
    seem like need needs want wants know help sure ok okay able go going one two use using used
    s t don doesn isn aren wasn weren won didn can't cannot couldn shouldn wouldn i'm we're it's that's
    see sees seeing saw show shows showing showed say says said keep keeps kept many much long take takes
    taking usually every even instead really actually maybe already around lot lots whole kick kicks hit
    hits switch done tell told ask asked anymore though
    """.split()
)

# Generic support nouns that never make a ticket specific on their own.
GENERIC_TERMS = frozenset(
    """
    issue issues problem problems thing things stuff data number numbers wrong broken broke break
    work working works fix fixed off weird odd strange bad error errors update updated again check
    behavior result results report reports app system tool page account dashboard forecast ai day daily
    stop stopped strange lately advise flaky complain complaining
    """.split()
)


def stem(token: str) -> str:
    """Small deterministic suffix stripper so `doubled`, `double`, and `doubles` meet."""
    t = token
    if len(t) <= 3:
        return t
    if t.endswith("ies") and len(t) > 4:
        t = t[:-3] + "y"
    elif t.endswith("sses"):
        t = t[:-2]
    elif t.endswith("s") and not t.endswith(("ss", "us", "is")):
        t = t[:-1]
    for suffix in ("ing", "ed"):
        if t.endswith(suffix) and len(t) - len(suffix) >= 3:
            t = t[: -len(suffix)]
            if len(t) >= 2 and t[-1] == t[-2] and t[-1] not in "lsz":
                t = t[:-1]
            break
    else:
        if t.endswith("ly") and len(t) >= 6:
            t = t[:-2]
    if t.endswith("e") and len(t) > 3:
        t = t[:-1]
    return t


def raw_tokens(text: str) -> list[str]:
    return _TOKEN_RE.findall((text or "").lower().replace("-", " "))


def content_terms(text: str) -> list[str]:
    """Stemmed, stopword-free terms without digits (identifiers excluded)."""
    out: list[str] = []
    for tok in raw_tokens(text):
        tok = tok.replace("'", "")
        if tok in STOPWORDS or len(tok) < 3 or any(c.isdigit() for c in tok):
            continue
        out.append(stem(tok))
    return out


def index_terms(text: str) -> list[str]:
    """Terms used for BM25 indexing (keeps digit tokens like 429 or 5xx)."""
    out: list[str] = []
    for tok in raw_tokens(text):
        tok = tok.replace("'", "")
        if tok in STOPWORDS or len(tok) < 2:
            continue
        out.append(stem(tok))
    return out


@lru_cache(maxsize=4096)
def _bucket(term: str) -> tuple[int, float]:
    digest = hashlib.sha256(term.encode("utf-8")).digest()
    return digest[0] % EMBEDDING_DIM, (1.0 if digest[1] % 2 == 0 else -1.0)


def token_vector(text: str) -> list[float]:
    """Deterministic 64 dim hashed token vector (unigrams plus bigrams), L2 normalized."""
    terms = content_terms(text)
    vec = [0.0] * EMBEDDING_DIM
    feats = terms + [f"{a}_{b}" for a, b in zip(terms, terms[1:])]
    for feat in feats:
        idx, sign = _bucket(feat)
        vec[idx] += sign
    norm = math.sqrt(sum(v * v for v in vec))
    if norm == 0:
        return vec
    return [round(v / norm, 6) for v in vec]


def cosine(a: list[float], b: list[float]) -> float:
    dot = sum(x * y for x, y in zip(a, b))
    na = math.sqrt(sum(x * x for x in a))
    nb = math.sqrt(sum(y * y for y in b))
    if na == 0 or nb == 0:
        return 0.0
    return dot / (na * nb)


_SENTENCE_SPLIT = re.compile(r"(?<=[.!?])\s+")


def article_sentences(content_md: str) -> list[str]:
    sentences: list[str] = []
    for line in (content_md or "").splitlines():
        line = line.strip()
        if not line or line.startswith("#"):
            continue
        line = re.sub(r"^(\d+\.|[*-])\s+", "", line)
        for sent in _SENTENCE_SPLIT.split(line):
            sent = sent.strip()
            if len(sent) > 20:
                sentences.append(sent)
    return sentences


def sha256_hex(text: str) -> str:
    return hashlib.sha256(text.encode("utf-8")).hexdigest()
