import math

from backend.spo2_calibration import predict, train_research_model


def main():
    try:
        train_research_model([], 'Test phone')
        raise AssertionError('Training should require paired samples')
    except ValueError:
        pass
    rows = []
    for member in range(12):
        for step in range(10):
            red = .01 + .001 * step
            green = .02 + .0008 * step
            rows.append({'member_id': f'member-{member}', 'device': 'Test phone',
                         'reference_spo2': 90 + step,
                         'features': {'redAcDc': red, 'greenAcDc': green,
                                      'blueAcDc': .001 + .0001 * step,
                                      'redGreenRatio': red / green,
                                      'redGreenCorrelation': .6 + .005 * step}})
    model = train_research_model(rows, 'Test phone')
    assert model['status'] == 'research_only'
    assert model['validation']['testedParticipants'] >= 2
    assert model['validation']['rmse'] < 2
    assert math.isfinite(predict(model, rows[0]['features']))
    assert predict(model, {**rows[0]['features'], 'redAcDc': 1}) is None


if __name__ == '__main__':
    main()
