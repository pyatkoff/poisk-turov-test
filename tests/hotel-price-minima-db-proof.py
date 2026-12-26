"""SQLite transaction rehearsal, not a MySQL production test."""
import sqlite3,tempfile
from pathlib import Path
sql="""PRAGMA foreign_keys=ON;
CREATE TABLE versions(receipt TEXT PRIMARY KEY,epoch INT,high INT,expected INT,state TEXT CHECK(state IN ('building','ready')));
CREATE TABLE items(receipt TEXT REFERENCES versions(receipt),hotel INT,state TEXT,price INTEGER,record TEXT,PRIMARY KEY(receipt,hotel),CHECK((state='offer' AND price>0 AND record IS NOT NULL) OR (state='no_fresh_observation' AND price IS NULL AND record IS NULL)));
CREATE TABLE head(singleton INT PRIMARY KEY CHECK(singleton=1),receipt TEXT REFERENCES versions(receipt));
INSERT INTO head VALUES(1,NULL);
CREATE VIEW ready_current AS SELECT i.* FROM head h JOIN versions v ON h.receipt=v.receipt AND v.state='ready' JOIN items i ON i.receipt=v.receipt;"""
with tempfile.TemporaryDirectory() as d:
    p=Path(d)/'price.db'; a=sqlite3.connect(p,isolation_level=None); a.executescript(sql);a.execute("PRAGMA journal_mode=WAL")
    b=sqlite3.connect(p,isolation_level=None);b.execute("PRAGMA foreign_keys=ON")
    def commit(r,e,h,rows,expected,fail=False):
        a.execute('BEGIN IMMEDIATE')
        try:
            old=a.execute('SELECT v.epoch,v.high FROM head h LEFT JOIN versions v ON h.receipt=v.receipt').fetchone()
            if old[0] is not None and (e<old[0] or h<old[1]):raise ValueError('stale version')
            a.execute('INSERT INTO versions VALUES(?,?,?,?,?)',(r,e,h,expected,'building'))
            a.executemany('INSERT INTO items VALUES(?,?,?,?,?)',[(r,*row) for row in rows])
            # Another process still sees the previous committed ready head, not building rows.
            if r=='B': assert b.execute('SELECT DISTINCT receipt FROM ready_current').fetchall()==[('A',)]
            if a.execute('SELECT count(*) FROM items WHERE receipt=?',(r,)).fetchone()[0]!=expected or fail:raise ValueError('partial version')
            a.execute("UPDATE versions SET state='ready' WHERE receipt=?",(r,))
            a.execute("UPDATE head SET receipt=? WHERE singleton=1",(r,))
            a.execute('COMMIT')
        except Exception:
            a.execute('ROLLBACK');raise
    commit('A',1,10,[(106,'offer',117000,'a'),(109,'no_fresh_observation',None,None)],2)
    assert b.execute('SELECT count(*) FROM ready_current').fetchone()[0]==2
    b.execute('BEGIN'); assert b.execute('SELECT receipt FROM head').fetchone()==('A',)
    # A running publisher pins version A. A new complete B commits without waiting for that reader.
    commit('B',2,20,[(106,'offer',110000,'b'),(109,'offer',90000,'c')],2)
    assert b.execute('SELECT receipt,price FROM ready_current WHERE hotel=106').fetchone()==('A',117000)
    assert b.execute("SELECT price FROM items WHERE receipt='A' AND hotel=106").fetchone()==(117000,)
    b.execute('COMMIT')
    assert b.execute('SELECT receipt,price FROM ready_current WHERE hotel=106').fetchone()==('B',110000)
    assert b.execute('SELECT COUNT(*) FROM ready_current GROUP BY hotel').fetchall()==[(1,),(1,)]
    for args in [('C',3,30,[(106,'offer',1,'x')],2),('D',0,9,[(106,'offer',2,'x')],1),('E',4,40,[(106,'offer',2,'x'),(106,'offer',3,'y')],2)]:
        try: commit(*args)
        except (ValueError,sqlite3.IntegrityError):pass
        else: raise AssertionError('unsafe version committed')
        assert b.execute('SELECT receipt FROM head').fetchone()==('B',)
    assert b.execute("SELECT count(*) FROM versions WHERE state='building'").fetchone()==(0,)
    assert b.execute("SELECT price FROM items WHERE receipt='A' AND hotel=106").fetchone()==(117000,)
print('10 atomic-vitrine SQLite assertions passed: pinned old read survives new version, partial/stale/duplicate refused.')
