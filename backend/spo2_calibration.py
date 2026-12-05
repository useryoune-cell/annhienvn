"""Supervised calibration for experimental camera SpO2 estimates.

Prediction uncertainty depends on the phone camera and measurement conditions.
"""

import hashlib
import json
import math
from statistics import mean

FEATURES = ('redAcDc', 'greenAcDc', 'blueAcDc', 'redGreenRatio', 'redGreenCorrelation')


def vector(features, names=FEATURES):
    return [float(features[name]) for name in names]


def solve(matrix, target):
    a = [row[:] + [value] for row, value in zip(matrix, target)]
    size = len(a)
    for column in range(size):
        pivot = max(range(column, size), key=lambda row: abs(a[row][column]))
        if abs(a[pivot][column]) < 1e-10:
            raise ValueError('Dữ liệu hiệu chuẩn không đủ độc lập.')
        a[column], a[pivot] = a[pivot], a[column]
        scale = a[column][column]
        a[column] = [value / scale for value in a[column]]
        for row in range(size):
            if row == column:
                continue
            factor = a[row][column]
            a[row] = [value - factor * other for value, other in zip(a[row], a[column])]
    return [row[-1] for row in a]


def fit(rows, ridge=2.0, features=FEATURES):
    raw = [vector(row['features'], features) for row in rows]
    centers = [mean(values) for values in zip(*raw)]
    scales = [max(.000001, math.sqrt(mean((row[index] - centers[index]) ** 2 for row in raw)))
              for index in range(len(features))]
    transformed = [[1.0] + [(value - centers[index]) / scales[index]
                            for index, value in enumerate(row)] for row in raw]
    size = len(features) + 1
    matrix = [[sum(row[i] * row[j] for row in transformed) + (ridge if i == j and i else 0)
               for j in range(size)] for i in range(size)]
    target = [sum(row[i] * sample['reference_spo2'] for row, sample in zip(transformed, rows))
              for i in range(size)]
    return {'features': features, 'center': centers, 'scale': scales,
            'weights': solve(matrix, target),
            'min': [min(row[i] for row in raw) for i in range(len(features))],
            'max': [max(row[i] for row in raw) for i in range(len(features))]}


def predict(model, features, allow_extrapolation=False):
    raw = vector(features, model.get('features', FEATURES))
    if any(not math.isfinite(value) or (not allow_extrapolation and (value < lower or value > upper))
           for value, lower, upper in zip(raw, model['min'], model['max'])):
        return None
    transformed = [1.0] + [(value - center) / scale for value, center, scale
                            in zip(raw, model['center'], model['scale'])]
    return sum(weight * value for weight, value in zip(model['weights'], transformed))


def train_research_model(rows, device):
    selected = [row for row in rows if row['device'].casefold() == device.casefold()]
    participants = {row['member_id'] for row in selected}
    low = sum(row['reference_spo2'] < 95 for row in selected)
    if len(selected) < 100 or len(participants) < 10 or low < 20:
        raise ValueError('Cần ít nhất 100 cặp đo, 10 người và 20 mẫu đối chiếu dưới 95% trên cùng mẫu điện thoại.')
    ordered = sorted(participants, key=lambda value: hashlib.sha256(value.encode()).digest())
    holdout = set(ordered[:max(2, len(ordered) // 5)])
    training = [row for row in selected if row['member_id'] not in holdout]
    testing = [row for row in selected if row['member_id'] in holdout]
    if len(testing) < 15 or sum(row['reference_spo2'] < 95 for row in testing) < 3:
        raise ValueError('Tập kiểm định tách theo người chưa có đủ mẫu, nhất là mẫu SpO₂ dưới 95%.')
    trial = fit(training)
    predicted = [(predict(trial, row['features']), row['reference_spo2']) for row in testing]
    predicted = [(estimate, reference) for estimate, reference in predicted if estimate is not None]
    if len(predicted) < 15:
        raise ValueError('Nhiều mẫu kiểm định nằm ngoài miền đặc trưng của tập huấn luyện.')
    errors = [estimate - reference for estimate, reference in predicted]
    metrics = {'mae': round(mean(abs(error) for error in errors), 3),
               'rmse': round(math.sqrt(mean(error * error for error in errors)), 3),
               'bias': round(mean(errors), 3),
               'p95AbsoluteError': round(sorted(abs(error) for error in errors)[math.ceil(.95 * len(errors)) - 1], 3),
               'testedSamples': len(errors), 'testedParticipants': len(holdout)}
    final = fit(selected)
    return {**final, 'status': 'research_only', 'device': device,
            'sampleCount': len(selected), 'participantCount': len(participants),
            'validation': metrics,
            'method': 'Ridge regression; validation holds out entire participants; phone model separated.'}


def read_samples(connection):
    return [dict(member_id=row[0], device=row[1], reference_spo2=row[2], features=json.loads(row[3]))
            for row in connection.execute('SELECT member_id,device,reference_spo2,features FROM spo2_research_samples')]
