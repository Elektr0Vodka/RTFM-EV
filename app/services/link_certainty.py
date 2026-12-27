"""How sure is a logged link? The edge log says that a code fitted; this says whether
that code can also have been someone else's.

A log row marked ``unique`` had, when it came in, one known node with that code. That is
no proof in two cases, judged by the contacts of today:

- the node is a companion, which does not relay, so a node we do not know used that code;
- another repeater has the same code.

Such an end is only sure where the node named itself: as the sender of an advert. The log does not say
which end was the sender, so one doubtful end is accepted when only adverts used the pair:
a relay pair heard in nothing but adverts can slip through. Nothing
here makes a new guess about whose the code is, and a match with the only repeater that
has the code can still be a repeater we do not know.
"""

from collections import Counter

from app.models import CONTACT_TYPE_CLIENT, CONTACT_TYPE_REPEATER, LinkPair
from app.repository.link_edges import LinkEdgesRepository, PairEvidence
from app.services.advert_links import DIRECT_HOP_WIDTH
from app.services.link_edges import current_self_node


def doubtful_ends(pair: PairEvidence, types: dict[str, int], repeater_codes: Counter[str]) -> int:
    """How many ends of a uniquely matched pair may be another node than the log says."""
    chars = 2 * (pair.unique_width or 0)
    doubtful = 0
    for end in (pair.a_pubkey, pair.b_pubkey):
        kind = types.get(end)
        others = repeater_codes[end[:chars]] - (kind == CONTACT_TYPE_REPEATER)
        if kind == CONTACT_TYPE_CLIENT or (kind is not None and others > 0):
            doubtful += 1
    return doubtful


async def links_since(since: int | None) -> list[LinkPair]:
    pairs = await LinkEdgesRepository.window_pairs(since)
    types = await LinkEdgesRepository.contact_types()
    me = current_self_node()
    if me is not None:
        types.pop(me.pubkey, None)
    repeater_codes = Counter(
        key[:chars]
        for key, kind in types.items()
        if kind == CONTACT_TYPE_REPEATER
        for chars in (2, 4, 6)
    )

    sure: set[tuple[str, str]] = set()
    senders: list[tuple[str, str]] = []
    for pair in pairs:
        key = (pair.a_pubkey, pair.b_pubkey)
        if pair.confirmed:
            sure.add(key)
        elif pair.unique_width is not None:
            doubtful = doubtful_ends(pair, types, repeater_codes)
            if doubtful == 0:
                sure.add(key)
            # We hear a sender itself without any code; the log has that as width 3.
            elif doubtful == 1 and (
                me is None or me.pubkey not in key or pair.unique_width == DIRECT_HOP_WIDTH
            ):
                senders.append(key)
    if senders:
        sure.update(set(senders) - await LinkEdgesRepository.pairs_beyond_adverts(senders, since))

    return [
        LinkPair(
            a=pair.a_pubkey,
            b=pair.b_pubkey,
            last_seen=pair.last_seen,
            first_seen=pair.first_seen,
            count=pair.count,
            confident=(pair.a_pubkey, pair.b_pubkey) in sure,
        )
        for pair in pairs
    ]
