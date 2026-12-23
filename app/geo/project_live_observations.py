"""Customer overview counts for the project's saved GEO observations."""
from collections import Counter

from sqlalchemy import or_, select

from app.geo.content.sample_provenance import sample_provenance
from app.geo.content.time_windows import (
    now_utc_naive, shanghai_day_bounds_utc_naive, shanghai_day_of_utc_naive,
)
from app.geo.project_demo import STOP
from app.models import GeoAnswerSnapshot as Answer


def counts(total, mentioned=0):
    return {
        'sample_count': total,
        'mentioned_count': mentioned,
        'unknown_mention_count': 0,
        'mention_rate': round(100 * mentioned / total, 4) if total else None,
    }


async def load_live_observations(session, records):
    start, _ = shanghai_day_bounds_utc_naive(STOP)
    query = select(Answer.id, Answer.prompt_id, Answer.engine, Answer.captured_at,
                   Answer.mentions_brand, Answer.simulated, Answer.sample_mode, Answer.note).where(
        Answer.tenant_id == records.project.tenant_id,
        Answer.prompt_id.in_(records.prompts),
        Answer.captured_at >= start,
        Answer.captured_at <= now_utc_naive(),
        Answer.simulated.is_(False),
        Answer.mentions_brand.is_not(None),
        or_(Answer.sample_mode == 'openai_compat', Answer.note.contains('真采样'),
            Answer.note.contains('openai_compat')),
    ).order_by(Answer.id).limit(2000)

    daily, engines, probe = Counter(), Counter(), Counter()
    last_day = None
    # Reuse the project observations' provenance rules. Fetch only the metadata
    # required for counting, in batches within the existing read transaction.
    rows = (await session.execute(query)).all()
    while rows:
        for row in rows:
            source = sample_provenance(row)
            if source['sample_kind'] != 'real' or source['analysis_status'] != 'completed':
                continue
            is_probe = records.prompts[row.prompt_id].is_brand_probe
            if is_probe and row.prompt_id != 85:
                continue
            day = shanghai_day_of_utc_naive(row.captured_at)
            last_day = day if last_day is None else max(last_day, day)
            if is_probe:
                probe[row.mentions_brand] += 1
            else:
                daily[day, row.mentions_brand] += 1
                engines[row.engine, row.mentions_brand] += 1
        if len(rows) < 2000:
            break
        rows = (await session.execute(query.where(Answer.id > rows[-1].id))).all()

    def grouped(tally, key):
        return [{key: str(value), **counts(tally[value, False] + tally[value, True], tally[value, True])}
                for value in sorted({value for value, _ in tally})]

    return {
        'start_date': STOP.isoformat(),
        'end_date': last_day.isoformat() if last_day else None,
        'daily': grouped(daily, 'date'),
        'engines': grouped(engines, 'engine_key'),
        'brand_probe': counts(probe.total(), probe[True]),
    }
