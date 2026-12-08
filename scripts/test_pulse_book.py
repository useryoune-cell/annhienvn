import asyncio
import json
import os
import tempfile

import httpx


async def main():
    with tempfile.TemporaryDirectory() as folder:
        os.environ['DATA_DIR'] = folder
        os.environ['APP_ENV'] = 'test'
        from backend.main import app, db
        from backend.health import pulse_trend

        high = [{'condition': 'rest', 'quality': .75, 'bpm': 110}] * 3
        assert pulse_trend(high)['kind'] == 'repeated_high'
        assert pulse_trend(high[:2])['kind'] == 'insufficient'
        assert pulse_trend([{'condition': 'activity', 'quality': .75, 'bpm': 110}] * 3)['kind'] == 'insufficient'
        assert pulse_trend([{'condition': 'rest', 'quality': .48, 'bpm': 110}] * 3)['kind'] == 'insufficient'

        transport = httpx.ASGITransport(app=app)
        async with httpx.AsyncClient(transport=transport, base_url='http://testserver') as owner, \
                   httpx.AsyncClient(transport=transport, base_url='http://testserver') as member:
            response = await owner.post('/api/register', json={'name': 'Owner', 'email': 'pulse-owner@example.test', 'password': 'password123'})
            assert response.status_code == 201, response.text
            response = await owner.post('/api/family', json={'name': 'Pulse family'})
            assert response.status_code == 201, response.text
            code = db.one('SELECT invite_code FROM families LIMIT 1')['invite_code']
            response = await member.post('/api/join', json={'code': code, 'name': 'Member'})
            assert response.status_code == 201, response.text
            from backend.core import now, uid
            low_id = uid()
            db.run('''INSERT INTO pulse_readings(id,family_id,member_id,bpm,quality,seconds,condition,shared,created)
                      VALUES (?,?,?,?,?,?,?,?,?)''', (low_id, db.one('SELECT id FROM families LIMIT 1')['id'],
                                                        response.json()['member']['id'], 48, .27, 20, 'rest', 1, now()))
            assert (await member.get('/api/health/pulse-readings/mine')).json()['readings'] == []
            assert (await owner.get('/api/health/dashboard')).json()['pulseReadings'] == []
            features = {'redAcDc': .018, 'greenAcDc': .024, 'blueAcDc': 0,
                        'redGreenRatio': .75, 'redGreenCorrelation': .8}
            research = {'features': features, 'referenceSpO2': 98, 'device': 'Test phone', 'consent': True}
            assert (await member.post('/api/health/spo2-research/samples', json={**research, 'consent': False})).status_code == 400
            sample = await member.post('/api/health/spo2-research/samples', json=research)
            assert sample.status_code == 201, sample.text
            sample_id = sample.json()['id']
            assert len((await member.get('/api/health/spo2-research/samples/mine')).json()) == 1
            assert (await owner.get('/api/health/spo2-research/samples/mine')).json() == []
            assert (await owner.delete('/api/health/spo2-research/samples/' + sample_id)).status_code == 404
            assert (await member.delete('/api/health/spo2-research/samples/' + sample_id)).status_code == 200
            private = {'bpm': 72, 'quality': .75, 'seconds': 20, 'condition': 'rest', 'shared': False}
            assert (await member.post('/api/health/pulse-readings', json={**private, 'quality': .48})).status_code == 422
            response = await member.post('/api/health/pulse-readings', json=private)
            assert response.status_code == 201, response.text
            private_id = response.json()['id']
            assert len((await member.get('/api/health/pulse-readings/mine')).json()['readings']) == 1
            assert (await owner.get('/api/health/pulse-readings/mine')).json()['readings'] == []
            assert (await owner.get('/api/health/dashboard')).json()['pulseReadings'] == []
            assert (await owner.get('/api/health/pulse-readings/shared/' + private_id)).status_code == 404
            assert (await owner.delete('/api/health/pulse-readings/' + private_id)).status_code == 404
            features = {'redAcDc': 1.1, 'greenAcDc': 1.4, 'blueAcDc': 1.2,
                        'redGreenRatio': .8, 'redGreenCorrelation': .7}
            shared = {**private, 'bpm': 74, 'shared': True, 'spo2Percent': 89,
                      'spo2Mae': 6.5, 'rgbFeatures': features}
            response = await member.post('/api/health/pulse-readings', json=shared)
            assert response.status_code == 201, response.text
            dashboard = (await owner.get('/api/health/dashboard')).json()
            assert [row['bpm'] for row in dashboard['pulseReadings']] == [74]
            assert dashboard['pulseReadings'][0]['spo2_percent'] == 89
            assert json.loads(dashboard['pulseReadings'][0]['rgb_features']) == features
            assert (await owner.get('/api/health/pulse-readings/shared/' + response.json()['id'])).json()['spo2_percent'] == 89
            assert (await member.get('/api/health/pulse-readings/shared/' + response.json()['id'])).status_code == 403
            for bpm in (110, 112, 109):
                alert_reading = await member.post('/api/health/pulse-readings', json={**shared, 'bpm': bpm})
                assert alert_reading.status_code == 201, alert_reading.text
            dashboard = (await owner.get('/api/health/dashboard')).json()
            assert len(dashboard['pulseAlerts']) == 1 and dashboard['pulseAlerts'][0]['kind'] == 'repeated_high'
            assert next(item for item in dashboard['pulseTrends'] if item['name'] == 'Member')['kind'] == 'repeated_high'
            assert not any(row['id'] == private_id for row in dashboard['pulseReadings'])
            bad = await member.post('/api/health/pulse-readings', json={**shared, 'condition': 'unknown'})
            assert bad.status_code == 400
            bad_spo2 = await member.post('/api/health/pulse-readings', json={**shared, 'spo2Percent': 105})
            assert bad_spo2.status_code == 400
            assert (await member.delete('/api/health/pulse-readings/' + private_id)).status_code == 200
            assert [row['bpm'] for row in (await member.get('/api/health/pulse-readings/mine')).json()['readings']] == [109, 112, 110, 74]
            assert len((await owner.get('/api/health/dashboard')).json()['pulseAlerts']) == 1
            assert (await member.delete('/api/health/pulse-readings/' + response.json()['id'])).status_code == 200
            assert (await owner.get('/api/health/dashboard')).json()['pulseAlerts'] == []
        db.connection.close()


if __name__ == '__main__':
    asyncio.run(main())
