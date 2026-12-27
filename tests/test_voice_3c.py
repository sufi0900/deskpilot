import sys
from types import SimpleNamespace
from fastapi.testclient import TestClient
from agent.server import create_app


def test_per_recording_language_does_not_change_saved_preferences(tmp_path, monkeypatch):
    model = tmp_path / 'SpeechModel'
    model.mkdir()
    (model / 'model.bin').write_bytes(b'fixture')
    languages = []

    class Whisper:
        def __init__(self, *args, **kwargs):
            pass

        def transcribe(self, path, language, **kwargs):
            languages.append(language)
            return [SimpleNamespace(text='owner instruction', avg_logprob=-.1, no_speech_prob=.01)], SimpleNamespace(language=language or 'en')

    monkeypatch.setitem(sys.modules, 'faster_whisper', SimpleNamespace(WhisperModel=Whisper))
    monkeypatch.setattr('agent.server.prepare_audio', lambda path, **kwargs: {'audio': path, 'empty': False, 'metrics': {}})
    with TestClient(create_app(tmp_path, token='test')) as client:
        auth = {'X-Agent-Token': 'test'}
        client.post('/speech-settings', headers=auth, json={'language': 'en'})
        result = client.post('/voice', content=b'recording', headers={**auth, 'X-Speech-Language': 'ur'})
        assert result.status_code == 200 and result.json()['text'] == 'owner instruction'
        assert languages == ['ur']
        assert client.get('/speech-settings', headers=auth).json()['language'] == 'en'
        result = client.post('/voice', content=b'recording', headers={**auth, 'X-Speech-Language': 'unsupported'})
        assert result.status_code == 400
        assert languages == ['ur']
        assert not list(tmp_path.glob('*.webm'))
