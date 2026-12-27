"""Installer checksum and failure recovery; no external download."""
import hashlib,importlib.util
from pathlib import Path
import pytest

def module(tmp_path,monkeypatch,corrupt=False):
    root=Path(__file__).resolve().parents[1]
    spec=importlib.util.spec_from_file_location('setup_sound_events',root/'scripts/setup_sound_events.py')
    m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)
    monkeypatch.setattr(m,'__file__',str(tmp_path/'scripts/setup_sound_events.py'))
    blobs={'model.int8.onnx':b'model','class_labels_indices.csv':b'labels'}
    monkeypatch.setattr(m,'FILES',{k:hashlib.sha256(v).hexdigest() for k,v in blobs.items()})
    def download(repo,name,revision,local_dir):
        assert repo==m.REPO and revision==m.REVISION
        p=Path(local_dir)/name;p.write_bytes(b'corrupt' if corrupt else blobs[name]);return str(p)
    monkeypatch.setattr(m,'hf_hub_download',download)
    return m

def test_pinned_install_and_repeat(tmp_path,monkeypatch):
    m=module(tmp_path,monkeypatch);m.main();m.main()
    d=tmp_path/'data/SoundEvents'
    assert (d/'model.int8.onnx').read_bytes()==b'model'
    assert (d/'class_labels_indices.csv').read_bytes()==b'labels'
    assert m.REVISION in (d/'download-manifest.json').read_text()

def test_checksum_failure_keeps_existing_files(tmp_path,monkeypatch):
    d=tmp_path/'data/SoundEvents';d.mkdir(parents=True)
    (d/'model.int8.onnx').write_bytes(b'previous model')
    (d/'class_labels_indices.csv').write_bytes(b'previous labels')
    m=module(tmp_path,monkeypatch,True)
    with pytest.raises(RuntimeError,match='checksum mismatch'):m.main()
    assert (d/'model.int8.onnx').read_bytes()==b'previous model'
    assert (d/'class_labels_indices.csv').read_bytes()==b'previous labels'
