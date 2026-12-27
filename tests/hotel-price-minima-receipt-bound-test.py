from pathlib import Path
import sqlite3,subprocess,sys,os
here=Path(__file__).resolve().parent
root=here.parent
php=os.environ.get("PHP_BIN","php")
source=root/"v2/data/hotel-price-minima-query-v2.php"
def source_sql(bound):
    code='require $argv[1];echo $argv[2]===\"true\" ? hpm2_receipt_offer_sql(1) : v2_hmp_offer_sql(1);'
    return subprocess.check_output([php,"-r",code,str(source),str(bound).lower()],text=True)
raw_bound=source_sql(True);raw_live=source_sql(False)
reference=subprocess.check_output([php,"-r",'require $argv[1];echo hpm2_receipt_offer_sql_unhinted(1);',str(source)],text=True)
hint="FROM tour_price_observations o FORCE INDEX (idx_price_segment) WHERE"
assert raw_bound.count(hint)==1
assert raw_bound==reference.replace("FROM tour_price_observations o WHERE",hint).replace("o.nights BETWEEN 5 AND 14","o.nights IN (5,6,7,8,9,10,11,12,13,14)")

db=sqlite3.connect(':memory:')
db.execute("""CREATE TABLE tour_price_observations (id INTEGER, hotel_id INTEGER, departure_id INTEGER,departure_date TEXT,nights INTEGER,adults INTEGER,children_count INTEGER,child_ages_signature TEXT,meal_id INTEGER,room_id INTEGER,room_type TEXT,operator_id INTEGER,currency TEXT,tour_id TEXT,source TEXT,price INTEGER,observed_at INTEGER)""")
cut=1798317246; high=100
def insert(i,price,when,room=1,meal=2,operator=1,tour="t"):
    db.execute("INSERT INTO tour_price_observations VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)",(i,106,1,"2027-01-03",7,2,0,"",meal,room,"standard",operator,"RUB",tour,"scheduled_monitor",price,when))
insert(1,100000,cut-100)
insert(2,120000,cut-30)       # newer exactly comparable row must replace id=1
insert(3,110000,cut-50,room=2,tour="r2")
insert(4,115000,cut-50,room=1,meal=3,tour="meal3")
insert(5,1,cut+1,room=3,tour="future")
insert(101,2,cut-1,room=4,tour="later_commit")
insert(6,5,cut-36*3600-1,room=5,tour="expired")
def sqlite_query(s):
    # SQLite cannot express the MySQL access-path hint; strip only that exact, separately checked hint. Emulate clock/date functions; ranking and filters unchanged.
    s=s.replace(hint,'FROM tour_price_observations o WHERE')
    s=s.replace("DATE_SUB(FROM_UNIXTIME(?),INTERVAL 36 HOUR)","(? - 129600)").replace("FROM_UNIXTIME(?)","?")
    s=s.replace("TIMESTAMPDIFF(SECOND,h.observed_at,NOW())","(fixed_now()-h.observed_at)").replace("UNIX_TIMESTAMP()","fixed_now()")
    s=s.replace("DATE_SUB(NOW(),INTERVAL 36 HOUR)","(fixed_now()-129600)").replace("NOW()","fixed_now()")
    return s
db.create_function("fixed_now",0,lambda:cut+10)
args=(106,1,"2027-01-01","2027-01-31")
bound=sqlite_query(raw_bound)
live=sqlite_query(raw_live)
def ids(q,args):return [r[0] for r in db.execute(q,args)]
assert ids(bound,args+(cut,cut,high))==[3,4,2]
assert ids(live,args)[:2]==[5,101]
insert(102,1,cut+5,room=6,tour="late_new")
assert ids(bound,args+(cut,cut,high))==[3,4,2] # new collection cannot change old receipt's minima
assert "AND o.id<=?" not in raw_live
assert raw_bound.count("?")==7
print("5 fixed-cutoff ranking checks passed with two late insertions; no supplier or production DB.")
