"""Describe located cough sounds using transient PCM features; never persist audio."""

from array import array
from math import log10, sqrt
from statistics import median
import sys


SAMPLE_RATE = 24000


def _rms(samples, start_ms, end_ms):
    start = int(start_ms * SAMPLE_RATE / 1000)
    end = min(len(samples), int(end_ms * SAMPLE_RATE / 1000))
    segment = samples[start:end]
    if not segment:
        return 0.0
    return sqrt(sum(value * value for value in segment) / len(segment))


def acoustic_detail(raw, assessment):
    """Use provider-located events, then compare sound energy within this recording."""
    duration_ms = len(raw) * 1000 // (SAMPLE_RATE * 2)
    located = [event for event in assessment.get('cough_events', [])
               if event['end_ms'] <= duration_ms]
    if not located:
        return {'version': 2, 'located_count': 0, 'bouts': [],
                'breathing_after_cough': 'uncertain'}

    samples = array('h')
    samples.frombytes(raw)
    if sys.byteorder != 'little':
        samples.byteswap()
    events = [{**event, 'rms': _rms(samples, event['start_ms'], event['end_ms'])}
              for event in located]
    groups = []
    for event in events:
        if not groups or event['start_ms'] - groups[-1][-1]['end_ms'] > 2000:
            groups.append([])
        groups[-1].append(event)

    levels = [median(event['rms'] for event in group) for group in groups]
    bouts = []
    for index, (group, level) in enumerate(zip(groups, levels)):
        earlier = [value for value in levels[:index] if value > 0]
        reference = median(earlier) if earlier else 0
        if not reference or not level:
            intensity = 'no_comparison'
        else:
            difference = 20 * log10(level / reference)
            intensity = 'stronger' if difference >= 3 else 'softer' if difference <= -3 else 'similar'
        bouts.append({'start_ms': group[0]['start_ms'], 'end_ms': group[-1]['end_ms'],
                      'cough_count': len(group), 'relative_intensity': intensity})
    return {'version': 2, 'located_count': len(events), 'bouts': bouts,
            'breathing_after_cough': assessment.get('breathing_after_cough', 'uncertain')}
