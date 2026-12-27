import importlib.util,json,tempfile,unittest,zipfile
from pathlib import Path
spec=importlib.util.spec_from_file_location('baseline',Path(__file__).parents[1]/'scripts/baseline.py');b=importlib.util.module_from_spec(spec);spec.loader.exec_module(b)
class BaselineTests(unittest.TestCase):
 def test_real_baseline_restore_and_integrity(self):
  root=Path(__file__).parents[1]/'baselines/0.35.4';b.verify(root/'source.zip',root/'manifest.json')
  with tempfile.TemporaryDirectory() as tmp:
   dest=Path(tmp)/'restored';b.restore(root/'source.zip',root/'manifest.json',dest)
   m=json.loads((root/'manifest.json').read_text());self.assertEqual(len(m['files']),len([p for p in dest.rglob('*') if p.is_file()]))
   for n,v in m['files'].items():self.assertEqual(b.digest((dest/n).read_bytes()),v['sha256'])
   with self.assertRaises(ValueError):b.restore(root/'source.zip',root/'manifest.json',dest)
   self.assertTrue((dest/'package.json').exists())
 def test_tamper_rejected_before_restore(self):
  root=Path(__file__).parents[1]/'baselines/0.35.4'
  with tempfile.TemporaryDirectory() as tmp:
   p=Path(tmp)/'changed.zip';p.write_bytes((root/'source.zip').read_bytes()+b'tampered');dest=Path(tmp)/'target'
   with self.assertRaises(ValueError):b.restore(p,root/'manifest.json',dest)
   self.assertFalse(dest.exists())
 def test_unsafe_and_private_entries_rejected(self):
  with tempfile.TemporaryDirectory() as tmp:
   for name in ['../escape','/absolute','data/settings.json','node_modules/x','x\\escape']:
    p=Path(tmp)/'bad.zip'
    with zipfile.ZipFile(p,'w') as z:z.writestr(name,'private')
    with self.assertRaises(ValueError):b.entries(p)
 def test_capture_immutable_schema_and_unknown_owner_config(self):
  root=Path(__file__).parents[1]/'baselines/0.35.4'
  with tempfile.TemporaryDirectory() as tmp:
   b.capture(root/'source.zip',tmp)
   inv=json.loads((Path(tmp)/'inventory.json').read_text());self.assertEqual(inv['configuration']['effective_provider_model'],'not_observed');self.assertEqual(len(inv['issues']),49)
   schema=json.loads((Path(tmp)/'schema.json').read_text());self.assertEqual(schema['unresolved'],[]);self.assertTrue(any(t['name']=='tasks' for t in schema['tables']))
   with self.assertRaises(ValueError):b.capture(root/'source.zip',tmp)
if __name__=='__main__':unittest.main()
