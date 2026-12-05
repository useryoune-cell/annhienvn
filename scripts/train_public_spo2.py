"""Train a phone-only research estimate from the MIT-licensed UW RGB dataset.

Requires numpy and h5py for offline training; neither is used by the web app.
"""

import argparse
import hashlib
import json
import math
from pathlib import Path

from backend.spo2_calibration import fit, predict

PUBLIC_FEATURES = ('redAcDc', 'greenAcDc', 'redGreenRatio', 'redGreenCorrelation')
PUBLIC_RIDGE = 200


def windows(path):
    import h5py
    import numpy as np

    with h5py.File(path) as source:
        data, groundtruth = source['dataset'][:], source['groundtruth'][:]
    if data.shape[0] != 6 or data.shape[1] != 6 or groundtruth.shape[0] != 6:
        raise ValueError('Unexpected UW dataset shape.')
    rows = []
    source_time, target_time = np.arange(480) / 30, np.arange(400) / 25
    index = np.arange(400)
    start, stop = np.maximum(0, index - 12), np.minimum(400, index + 13)
    for subject in range(6):
        for hand in range(2):
            rgb = data[subject, hand * 3:hand * 3 + 3].T
            active = np.flatnonzero(np.any(rgb > 0, axis=1))
            if not len(active):
                continue
            for finish in range(480, int(active[-1]) + 2, 120):
                clip = rgb[finish - 480:finish]
                signal = np.stack([np.interp(target_time, source_time, clip[:, channel])
                                   for channel in range(3)], axis=1)
                dc = signal.mean(axis=0)
                if np.any((dc[:2] < 8) | (dc[:2] > 245)):
                    continue
                wave = []
                for channel in range(3):
                    cumulative = np.r_[0, np.cumsum(signal[:, channel])]
                    wave.append(signal[:, channel] - (cumulative[stop] - cumulative[start]) / (stop - start))
                wave = np.stack(wave, axis=1)
                ac = np.sqrt(np.mean(wave * wave, axis=0))
                if np.any((ac[:2] < .06) | (ac[:2] > 30)):
                    continue
                correlation = abs(float(np.corrcoef(wave[:, 0], wave[:, 1])[0, 1]))
                if not math.isfinite(correlation) or correlation < .35:
                    continue
                normalized = np.divide(ac, dc, out=np.zeros_like(ac), where=dc > 0)
                features = {'redAcDc': float(normalized[0]), 'greenAcDc': float(normalized[1]),
                            'blueAcDc': float(normalized[2]),
                            'redGreenRatio': float(normalized[0] / normalized[1]),
                            'redGreenCorrelation': correlation}
                second = finish // 30
                labels = groundtruth[subject, [0, 1, 3, 4], max(0, second - 3):second]
                labels = labels[(labels >= 70) & (labels <= 100)]
                if len(labels) < 4:
                    continue
                rows.append({'member_id': str(subject), 'device': 'UW study phone',
                             'reference_spo2': float(np.median(labels)), 'features': features})
    return rows


def train(path):
    rows = windows(path)
    if len(rows) < 100 or len({row['member_id'] for row in rows}) != 6:
        raise ValueError('Not enough valid windows from all six study participants.')
    errors = []
    per_subject = {}
    for subject in sorted({row['member_id'] for row in rows}):
        training = [row for row in rows if row['member_id'] != subject]
        testing = [row for row in rows if row['member_id'] == subject]
        trial = fit(training, ridge=PUBLIC_RIDGE, features=PUBLIC_FEATURES)
        observed = [predict(trial, row['features'], allow_extrapolation=True) - row['reference_spo2']
                    for row in testing]
        errors.extend(observed)
        per_subject[subject] = round(sum(abs(value) for value in observed) / len(observed), 3)
    model = fit(rows, ridge=PUBLIC_RIDGE, features=PUBLIC_FEATURES)
    model.update(status='experimental_phone_only',
                 source='Hoffman et al., npj Digital Medicine 2022; DOI:10.1038/s41746-022-00665-y',
                 dataset='https://github.com/ubicomplab/oximetry-phone-cam-data',
                 datasetSha256=hashlib.sha256(path.read_bytes()).hexdigest(),
                 license='MIT', participants=6, samples=len(rows),
                 validation={'method': 'leave-one-participant-out',
                             'mae': round(sum(abs(value) for value in errors) / len(errors), 3),
                             'rmse': round(math.sqrt(sum(value * value for value in errors) / len(errors)), 3),
                             'bias': round(sum(errors) / len(errors), 3),
                             'perParticipantMae': per_subject},
                 method='Ridge regression on red and green pulse features; blue is extracted for the signal chart but omitted from prediction because its flash response varies strongly by phone.',
                 ridge=PUBLIC_RIDGE,
                 warning='Study phone and camera settings differ from this web app; no cross-device validation.')
    return model


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--input', type=Path, required=True, help='all_uw_data.h5 from the cited dataset')
    parser.add_argument('--output', type=Path, default=Path('public/spo2-research-model.json'))
    args = parser.parse_args()
    model = train(args.input)
    args.output.write_text(json.dumps(model, indent=2, ensure_ascii=False), encoding='utf-8')
    print(f"{model['samples']} windows; participant-held-out MAE {model['validation']['mae']} percentage points.")


if __name__ == '__main__':
    main()
