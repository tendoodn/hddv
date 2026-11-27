import sqlite3
import unittest
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from tempfile import TemporaryDirectory

SCHEMA=Path(__file__).with_name('001-schema.sql').read_text()
MST='0123456789'

def reserve(db, id, identity, sha, revision=0, size=60, vault='vault-a'):
    db.execute('INSERT INTO uploads(id,vault_id,mst,identity,sha256,expected_revision,compressed_bytes,raw_bytes,object_key,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)', (id,vault,MST,identity,sha,revision,size,100,vault+'/'+MST+'/'+sha+'.xml.gz',1000))

def finalize(db, id):
    db.execute("UPDATE uploads SET state='ready' WHERE id=? AND state='pending'", (id,))

def usage(db):
    return db.execute('SELECT allocated_bytes FROM cloud_budget WHERE id=1').fetchone()[0]

class SchemaTests(unittest.TestCase):
    def setUp(self):
        self.db=sqlite3.connect(':memory:')
        self.db.executescript(SCHEMA)
        self.db.execute('INSERT INTO vaults(vault_id,mst,cap_bytes) VALUES(?,?,?)', ('vault-a',MST,100))
    def tearDown(self):
        self.db.close()
    def enable(self):
        self.db.execute('UPDATE cloud_budget SET cap_bytes=100 WHERE id=1')
        self.db.execute('UPDATE vaults SET enabled=1')
    def test_default_denied(self):
        with self.assertRaisesRegex(sqlite3.IntegrityError,'vault_disabled'): reserve(self.db,'a','inv','a'*64)
        self.assertEqual(usage(self.db),0)
    def test_pending_unpublished(self):
        self.enable();reserve(self.db,'a','inv','a'*64)
        self.assertEqual(usage(self.db),60)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM revisions').fetchone()[0],0)
        self.assertEqual(self.db.execute('SELECT state FROM objects').fetchone()[0],'pending')
    def test_quota_includes_pending(self):
        self.enable();reserve(self.db,'a','inv','a'*64)
        with self.assertRaisesRegex(sqlite3.IntegrityError,'vault_quota'): reserve(self.db,'b','inv2','b'*64)
        self.assertEqual(usage(self.db),60)
    def test_global_limit(self):
        self.enable();reserve(self.db,'a','inv','a'*64)
        self.db.execute('INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES(?,?,1,100)',('vault-b',MST))
        with self.assertRaisesRegex(sqlite3.IntegrityError,'global_quota'): reserve(self.db,'b','inv','b'*64,vault='vault-b')
        self.assertEqual(self.db.execute("SELECT allocated_bytes FROM vaults WHERE vault_id='vault-b'").fetchone()[0],0)
    def test_publish_and_dedup(self):
        self.enable();reserve(self.db,'a','inv','a'*64);finalize(self.db,'a')
        reserve(self.db,'b','inv','a'*64,revision=1);finalize(self.db,'b')
        self.assertEqual(usage(self.db),60)
        self.assertEqual(self.db.execute('SELECT revision FROM revisions ORDER BY revision').fetchall(),[(1,),(2,)])
    def test_stale_revision(self):
        self.enable();reserve(self.db,'a','inv','a'*64);finalize(self.db,'a')
        with self.assertRaisesRegex(sqlite3.IntegrityError,'revision_conflict'): reserve(self.db,'b','inv','b'*64,size=20)
        self.assertEqual(usage(self.db),60)
    def test_pending_same_invoice_rolls_back(self):
        self.enable();reserve(self.db,'a','inv','a'*64,size=20)
        with self.assertRaises(sqlite3.IntegrityError): reserve(self.db,'b','inv','b'*64,size=20)
        self.assertEqual(usage(self.db),20)
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM objects').fetchone()[0],1)
    def test_disabled_during_upload(self):
        self.enable();reserve(self.db,'a','inv','a'*64)
        self.db.execute('UPDATE vaults SET enabled=0')
        with self.assertRaisesRegex(sqlite3.IntegrityError,'finalize_denied'): finalize(self.db,'a')
        self.assertEqual(self.db.execute('SELECT COUNT(*) FROM revisions').fetchone()[0],0)
        self.assertEqual(usage(self.db),60)
    def test_two_connections_cannot_exceed_cap(self):
        with TemporaryDirectory() as folder:
            path=Path(folder)/'test.db'
            with sqlite3.connect(path) as db:
                db.executescript(SCHEMA);db.execute('UPDATE cloud_budget SET cap_bytes=100');db.execute('INSERT INTO vaults(vault_id,mst,enabled,cap_bytes) VALUES(?,?,1,100)',('vault-a',MST))
            def attempt(n):
                try:
                    with sqlite3.connect(path,timeout=5) as db: reserve(db,str(n),'inv'+str(n),str(n)*64)
                    return True
                except sqlite3.IntegrityError: return False
            with ThreadPoolExecutor(max_workers=2) as pool: result=list(pool.map(attempt,[1,2]))
            self.assertEqual(sum(result),1)
            with sqlite3.connect(path) as db: self.assertEqual(usage(db),60)

if __name__=='__main__': unittest.main(verbosity=2)
