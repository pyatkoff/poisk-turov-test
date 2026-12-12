"""Private, noindex Search3 review pages. Run with xml-price.json in a clean directory."""
from pathlib import Path
import collections, json, hashlib, re, datetime as dt, sys, time
import urllib.parse as u
from handoff import MEALS as meals, check_route, in_calendar
from urllib.request import urlopen
import xml.etree.ElementTree as ET

def read(url):
    from urllib.error import URLError, HTTPError
    for attempt in range(3):
        try:
            return fetch(url)
        except (URLError,TimeoutError) as e:
            if attempt==2 or isinstance(e,HTTPError) and e.code<500: raise
            time.sleep(2**attempt)

def fetch(url):
    with urlopen(url,timeout=25) as f:
        if f.geturl()!=url: raise ValueError('redirect')
        return f.read(12_000_000)

def api(url):
    data=json.loads(read(url))
    if not data.get('ok'): raise ValueError('catalog unavailable')
    return data

def name(x):
    return re.sub(r'^(Путевки|Туры) в ','',x.findtext('name'))

def sig(k):
    return hashlib.sha256(json.dumps([k,name(tv[k]),m[k],items[m[k]]['name'],items[m[k]]['country']['name']],ensure_ascii=False).encode()).hexdigest()[:24]

def load(p):
    return json.loads(Path(p).read_text())

def save(p,obj):
    Path(p).write_text(json.dumps(obj,ensure_ascii=False))

def setup():
    global tv,m,mx,items,countries,today
    snapshot=load('xml-price.json')
    assert snapshot['reviewOnly'] and snapshot['days']==90
    today=dt.date.fromisoformat(snapshot['asOf'][:10])
    xml=read('https://app.anytoour.ru/feed/hotel-posts-all.xml')
    if b'<!DOCTYPE' in xml.upper() or b'\x00' in xml: raise ValueError('unsupported XML')
    rows=ET.fromstring(xml).findall('./shop/offers/offer')
    mx={x.get('id'):x for x in rows if x.get('id','').startswith('max_')}
    tv={int(x.get('id')[3:]):x for x in rows if x.get('id','').startswith('tg_')}
    for code,x in mx.items():
        tv.setdefault(int(code[4:]),x)
    ids=sorted(tv)
    assert ids==snapshot['ids'] and 0<len(ids)<=2500
    base='https://anytoour.ru/_preview/search3-local-candidate/data/'
    countries={x['name']:x for x in api(base+'search3-destination-read-v1.php?action=countries&departureId=1')['items']}
    m={};items={}
    from concurrent.futures import ThreadPoolExecutor
    def fetch_batch(i):
        chunk=ids[i:i+40]
        r=api(base+'hotel-details-read-v1.php?catalog=anytour'+''.join('&legacyHotelIds%5B%5D='+str(k) for k in chunk))
        assert r['source']=='anytour-canonical-catalog' and r['requestedLegacyIds']==chunk
        return r,chunk
    with ThreadPoolExecutor(3) as pool:
        batches=list(pool.map(fetch_batch,range(0,len(ids),40)))
    for r,chunk in batches:
        for h in r['items']:
            assert h['catalog']=='anytour' and type(h['id']) is int and h['id']>0
            items[h['id']]=h
        for x in r['links']:
            k=x['legacyHotelId']
            assert k in chunk and k not in m
            m[k]=x['anytourHotelId']

    verified=set(Path(__file__).with_name('verified.txt').read_text().splitlines())
    counts=collections.Counter(m.values())
    m={k:v for k,v in m.items() if v in items and counts[v]==1 and sig(k) in verified and items[v]['country']['name'] in countries}
    save('checks.json',{k:'OK' for k in m})
    logo=read('https://anytoour.ru/images/logo.svg')
    assert logo.startswith(b'<svg') and hashlib.sha256(logo).hexdigest()=='3c033c7697dbb8879f6a867f659a7964efc180518f92655391c289b74ce2e049'
    Path('logo.svg').write_bytes(logo)

def route(k,o):
 h=items[m[k]]
 q=dict(country=countries[h['country']['name']]['id'],hotel=m[k],origin='Москва',adults=2)
 if o and in_calendar(o,today):
  q.update({'from':o['departureDate'],'to':o['departureDate'],'minNights':o['nights'],'maxNights':o['nights']})
  if o['meal'] in meals.values():q['meals']=o['meal']
 q['searched']=1
 return 'https://anytoour.ru/poisk-turov/?'+u.urlencode(q)
def archived(o):
 return (o.get("archiveOnly",False) or o["departureDate"]<=str(today)
         or o["priceDate"]<str(today-dt.timedelta(days=6)))

def normalize(k,o):
 if not o or k not in m:return None
 c=countries[items[m[k]]['country']['name']]
 if str(o['countryId']) not in c['tourvisorIds'] or o['hotelId']!=k or o['departureId']!=1:return None
 if archived(o) or o['priceDate']>str(today) or not 1<=o['nights']<=28:return None
 assert all(z['minPrice']<=z['medianPrice']<=z['maxPrice'] and z['minPrice']>0 for z in o['series'])
 return dict(o,meal=meals.get(o['mealId'],''),source='PRICE')
def price_window():
 data=load('xml-price.json')
 cutoff=today-dt.timedelta(days=data['days']-1)
 for o in data['items']:
  o['series']=[x for x in o['series'] if dt.date.fromisoformat(x['date'])>=cutoff]
 return data

def generate():
 data=price_window()
 prices={o['hotelId']:o for o in data['items']}
 offers={k:normalize(k,prices.get(k)) for k in m}
 save('selected.json',offers)
 save('routes.json',{k:route(k,offers[k]) for k in m})
 print('selected',collections.Counter(o['source'] if o else '-' for o in offers.values()))

setup()
generate()

import csv,html,zipfile,shutil,base64
E=lambda x:html.escape(str(x),quote=True)
def rub(n):
 return f'{n:,.0f} руб.'.replace(',',' ')
def day(value):
 return dt.date.fromisoformat(value).strftime('%d.%m.%Y')
def clean(x):return E(" ".join(html.unescape(re.sub('<[^>]*>',' ',str(x or ''))).split()))
root=Path('review');root.mkdir(exist_ok=True)
(root/'hotels').mkdir(exist_ok=True)
shutil.copy('logo.svg',root/'logo.svg')
css=Path(__file__).with_name('style.css').read_text()+'''
.options{margin:14px 0;width:100%}aside:has(.options[open]){position:static}.options label{display:block;font-size:14px;font-weight:600;min-width:0;margin:10px 0}.options input,.options select{border:1px solid var(--l);border-radius:11px;width:100%;padding:11px;margin:6px 0 0;background:white;min-width:0}.options button{margin-top:14px}.options .row label{flex:1}.options summary{color:var(--b)}.note{margin:18px 0}'''
(root/'style.css').write_text(css)
def doc(title,content,up='../'):
 return f'<!doctype html><html lang="ru"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex,nofollow"><title>{E(title)} · AnyTour</title><link rel="stylesheet" href="{up}style.css"><body><header><a href="{up}index.html"><img width="125" src="{up}logo.svg" alt="AnyTour"></a><a href="{up}index.html">Каталог отелей</a></header><main><div class="crumb">AnyTour · Проверка карточек · {stamp}</div>'+content+'</main></body></html>'
def chart(o):
 if not o or not o['series']:return ''
 a=o['series'];hi=max(x['maxPrice'] for x in a);t='';bars=''
 for r in a:
  d=E(r['date']);p=r['minPrice']
  bars+=f'''<button title="{d} · {rub(p)}" onclick="this.parentNode.nextElementSibling.textContent=this.title"><i style="height:{p*90/hi:.1f}%"></i>{d[8:]}.{d[5:7]}</button>'''
  t+=f'<tr><td>{d}</td><td>{rub(p)}</td><td>{rub(r["medianPrice"])}</td><td>{rub(r["maxPrice"])}</td><td>{r["observationCount"]}</td></tr>'
 low=min(a,key=lambda r:r['minPrice'])
 summary=f'<p>Минимум за период — <b>{rub(low["minPrice"])}</b> ({day(low["date"])}). Минимум за последний день — {rub(a[-1]["minPrice"])} ({day(a[-1]["date"])}).</p>' if len(a)>1 else '<p>Пока есть данные только за один день.</p>'
 return f'''<section id="history"><h2>История цены тура</h2>{summary}<p>Дней с ценами за последние 90 дней — {len(a)}. Сравниваем один отель, оператора, вылет, номер, питание, длительность и состав туристов. Дни без наблюдений пропущены.</p><div id="hist">{bars}</div><output>{a[-1]['date']} · {rub(a[-1]['minPrice'])}</output><details><summary>Все данные PRICE по дням</summary><div class="scroll"><table><tr><th>Дата</th><th>Мин.</th><th>Медиана</th><th>Макс.</th><th>Набл.</th></tr>{t}</table></div></details></section>'''
def controls(o):
    when=dt.date.fromisoformat(o['departureDate']).isoformat() if o else ''
    nights=o['nights'] if o else 7
    return ("""<details class="options" """+('' if o else 'open')+"""><summary>Выбрать даты и туристов</summary>
    <form id="personal"><label>Вылет из Москвы<input required id="start" type="date" value="START_DAY"></label>
    <div class="row"><label>Ночей<input required id="stay" type="number" min="1" max="28" value="STAY_N"></label>
    <label>Взрослых<input required id="adults" type="number" min="1" max="6" value="2"></label></div>
    <label>Детей <select id="kids"><option>0</option><option>1</option><option>2</option><option>3</option></select></label>
    <div id="ages"></div><button class="action">Рассчитать на мои даты →</button></form></details>
    <script>
    const get=id=>document.getElementById(id);
    // Match the browser-local Search3 calendar, including across DST changes.
    function syncDates(){
        const now=new Date(),dateAt=offset=>new Date(Date.UTC(now.getFullYear(),now.getMonth(),now.getDate()+offset)).toISOString().slice(0,10);
        const start=get('start');
        start.min=dateAt(1);
        start.max=dateAt(181);
        const link=document.querySelector('aside a.action'),url=new URL(link.href),q=url.searchParams;
        if(q.has('from') && (q.get('from')<start.min || q.get('from')>start.max)){
            for(const k of ['from','to','minNights','maxNights','meals'])q.delete(k);
            link.href=url.href;
            link.textContent='Открыть стандартный поиск →';
            start.value='';
            get('personal').parentElement.open=true;
        }
    }
    syncDates();
    window.addEventListener('pageshow',syncDates);
    document.querySelector('aside a.action').addEventListener('click',syncDates);
    get('kids').onchange=()=>{
        get('ages').innerHTML=Array.from({length:Number(get('kids').value)},(_,i)=>
            '<label>Возраст ребёнка '+(i+1)+' на дату возвращения<input type="number" min="0" max="17" required></label>').join('');
    };
    get('personal').onsubmit=e=>{
        e.preventDefault();
        syncDates();
        if(!e.target.reportValidity())return;
        let u=new URL(document.querySelector('aside a.action').href), p=u.searchParams;
        for(let k of ['from','to'])p.set(k,get('start').value);
        for(let k of ['minNights','maxNights'])p.set(k,String(get('stay').valueAsNumber));
        p.set('adults',String(get('adults').valueAsNumber));
        let ages=Array.from(document.querySelectorAll('#ages input'),x=>String(x.valueAsNumber));
        if(ages.length)p.set('ages',ages.join(','));else p.delete('ages');
        location.assign(u.href);
    };
    </script>""").replace("START_DAY",when).replace("STAY_N",str(nights))

def archive_panel(o):
 if not o or not o['series'] or not archived(o):return ''
 return (f'<section><h2>Архив PRICE</h2><p>Это прошлые наблюдения. Для расчёта выберите новые даты.</p>'
         f'<p>Москва · вылет {day(o["departureDate"])} · {int(o["nights"])} ночей · 2 взрослых<br>'
         f'{clean(o["roomType"])} · {clean(meals.get(o["mealId"],"Питание не уточнено"))}</p></section>'+chart(o))

def held(k,title,raw):
    evidence=pending.get(k)
    reason='Нет подтверждённого перехода в Search3'
    details=''
    if evidence and evidence['feed']==title:
        reason='Нужна привязка Tourvisor к Search3'
        details=f'<p>{clean(evidence["supplier"])} · {clean(evidence["country"])} · {clean(evidence["region"])}</p>'
        details+=f'<p>Источник — Tourvisor, ID {k}. Снимок справочника от 12 декабря 2026 г.</p>'
        if raw and raw['series'] and raw['countryId']==evidence['countryId'] and raw['departureId']==1 and raw['hotelId']==k and not archived(raw):
            details+=f'<section><h2>Исторические данные</h2><p>Москва · {day(raw["departureDate"])} · {int(raw["nights"])} ночей · 2 взрослых<br>{clean(raw["roomType"])}</p></section>'+chart(raw)
        elif raw and raw['countryId']==evidence['countryId'] and raw['departureId']==1 and raw['hotelId']==k:
            details+=archive_panel(raw)
    return doc(title,f'<h1>{E(title)}</h1><div class="note"><h3>{reason}</h3><p>Переход отключён до проверки связи. TV {k}</p></div><article class="info">{details}</article>')


def info_sections(info):
    def group(key):
        value=info.get(key)
        return value if isinstance(value,dict) else {}
    services,meals,facilities=map(group,['services','meals','infrastructure'])
    blocks=[
        ('Номера', [('',info.get('roomTypes')),('В номере',services.get('inRoom'))]),
        ('Пляж', [('',facilities.get('beach'))]),
        ('Питание', [('Типы питания',meals.get('list')),('Рестораны и расписание',meals.get('description'))]),
        ('Для детей', [('',services.get('child'))]),
        ('Территория и развлечения', [('На территории',facilities.get('territory')),('Развлечения',services.get('animation'))]),
        ('Услуги', [('Бесплатно',services.get('free')),('За дополнительную плату',services.get('servicesPay')),('Другие услуги',services.get('available'))])]
    result=[]
    for title,parts in blocks:
        body=[]
        for heading,raw in parts:
            if not isinstance(raw,str):continue
            entries=[clean(x) for x in re.split(r'(?i)</?(?:li|ul|ol|p|div|br)\b[^>]*>',raw)]
            lines=list(dict.fromkeys(x for x in entries if x and x not in ('-','—','нет данных')))
            if not lines:continue
            if heading:body.append(f'<h3>{heading}</h3>')
            body.append('<ul>'+''.join(f'<li>{x}</li>' for x in lines)+'</ul>')
        if body:result.append(f'<details class="hotel-facts"><summary>{title}</summary>{"".join(body)}</details>')
    return ''.join(result)

def card(k,h,title,o,url):
 country=clean(h['country']['name']);reg=clean((h.get('region') or {}).get('name'))
 imgs=[i for i in h.get('images',[]) if i.startswith('https://') and '/main400/' not in i] or [h.get('primaryImage') or tv[k].findtext('picture') or '']
 imgs=[x for x in dict.fromkeys(imgs) if x.startswith('https://')][:12]
 gallery=''.join(f'<a href="{E(i)}"><img alt="{E(title)} · {j+1}" src="{E(i)}"></a>' for j,i in enumerate(imgs[:5]))
 stars='★'*min(5,int(h.get('category') or 0))
 rating=f" · Рейтинг {float(h['rating']):.1f} / 5".replace('.',',') if h.get('rating') else ''
 info=clean(h.get('description')) or clean((tv[k].findtext('description') or '').partition('\n\n')[2].split('💰')[0].split('✈️')[0])
 sections='<section><h2>Об отеле</h2><p>'+info+'</p></section>' if info else ''
 for key,label in [('place','Расположение'),('address','Адрес'),('repair','Ремонт')]:
  if h.get(key):sections+=f'<p><b>{label}</b> · {clean(h[key])}</p>'
 sections+=info_sections(h.get('hotelInformation') or {})
 loc=h.get('coordinates') or {}
 if loc.get('latitude') and loc.get('longitude'):
  sections+=f'<a class="blue" href="https://yandex.ru/maps/?pt={float(loc["longitude"])},{float(loc["latitude"])},pm2blm&amp;z=16">На карте ↗</a>'
 cost='<h2>Туры из Москвы</h2><p>Выберите даты и состав туристов ниже. Свежей цены для карточки пока нет.</p>'
 if o:
  meal=E(o['meal'] or 'Без фильтра питания в поиске')
  cost=f'''<small>Найдено {day(o["priceDate"])}</small><br><b class="cost">{rub(o["price"])}</b> за двоих<p>Москва · {day(o["departureDate"])}<br>Ночей — {o["nights"]} · {meal}<br>{clean(o['roomType'])}</p><small>Минимум PRICE за {day(o['priceDate'])}. Наличие и сборы уточняются в поиске.</small>'''
 exact_date=o and in_calendar(o,today)
 if o and not exact_date:
  cost+='<p class="note">Дата вылета пока вне календаря поиска. Выберите другую дату для нового расчёта.</p>'
 sections+=chart(o)
 raw=prices.get(k)
 if not o and raw and raw['departureId']==1 and str(raw['countryId']) in countries[h['country']['name']]['tourvisorIds']:
  sections+=archive_panel(raw)
 return doc(title,f'''<h1>{E(title)} <span class="stars">{stars}</span></h1><p>{country} · {reg}{rating}</p><div class="gallery">{gallery}</div><div class="grid"><article class="info">{sections}<p>TV {k} · Search3 {h['id']}</p></article><aside>{cost}<a class="action" href="{E(url)}">{"Смотреть туры" if exact_date else "Открыть стандартный поиск"} →</a>{controls(o if exact_date else None)}<small>Окончательная стоимость после выбора рейса и подтверждения тура.</small></aside></div>
 <dialog id="viewer"><img id="photo" alt="Фото отеля"><div class="row"><button id="prev">Назад</button><button id="end">Закрыть</button><button id="next">Далее</button></div></dialog>
 <script>const photos={json.dumps(imgs).replace('<', chr(92)+'u003c')},d=document.querySelector('dialog');let n=0;
 function openPic(i){{n=(i+photos.length)%photos.length;d.querySelector('img').src=photos[n];if(!d.open)d.showModal()}}
 document.querySelectorAll('.gallery a').forEach((a,i)=>a.onclick=e=>{{e.preventDefault();openPic(i)}});document.getElementById('end').onclick=()=>d.close();
 document.getElementById('prev').onclick=()=>openPic(n-1);document.getElementById('next').onclick=()=>openPic(n+1);</script>''')
d=price_window();stamp=E(d['asOf']);offers=load('selected.json');urls=load('routes.json');checks=load('checks.json')
assert set(d['ids'])==set(tv)
prices={o['hotelId']:o for o in d['items']}
assert len(prices)==len(d['items'])
for r in prices.values():
 assert r['hotelId'] in tv and str(today-dt.timedelta(days=89))<=r['priceDate']<=str(today)
 assert all(str(today-dt.timedelta(days=89))<=p['date']<=r['priceDate'] and 0<p['minPrice']<=p['medianPrice']<=p['maxPrice'] for p in r['series'])
pending={r['tv']:r for r in load(Path(__file__).with_name('pending.json'))}
index=[];stats=collections.Counter()
with open(root/'search3.csv','w',encoding='utf-8-sig',newline='') as f:
 w=csv.writer(f,delimiter=';');w.writerow(['TVID','TG','MAX','Название XML','ID Search3','Отель Search3','Страна','Проверка Search3','Статус PRICE','Цена PRICE','Вылет','Дата цены','Дней истории','URL','Живая проверка выдачи'])
 for k,x in tv.items():
  key=str(k);title=name(x);h=items.get(m.get(k),{});o=offers.get(key);raw=prices.get(k,{})
  valid=h and checks.get(key)=='OK'
  if valid:
   check_route(urls[key],countries[h['country']['name']]['id'],m[k],o,today)
  if valid:
   status='ID и название сверены с проверенным реестром'
   if o and not in_calendar(o,today):status+=' · дата вне календаря, стандартный поиск'
   elif o and not o['meal']:status+=' · без фильтра питания'
   url=urls[key];s=card(k,h,title,o,url);stats['ok']+=1
   if o and o['series']:stats['price']+=1;stats['days']+=len(o['series'])
   if o:stats['outside_window' if not in_calendar(o,today) else 'with_meal' if o['meal'] else 'without_meal']+=1
  else:
   status='Нужна привязка к Search3' if not h else 'Проверить переход';url='';s=held(k,title,raw);stats['hold']+=1
  if 'id="hist"' in s:stats['archive' if archived(raw) else 'history']+=1
  (root/'hotels'/f'{k}.html').write_text(s)
  label=(rub(o['price']) if o else 'На свои даты') if valid else 'На проверке'
  index.append((0 if k==108 else 1 if valid and o else 2 if valid else 3,title,f'<li><a href="hotels/{k}.html"><b>{E(title)}</b> · {label}<br><small>{clean((h.get("country") or {}).get("name"))} · TV {k} · {status}</small></a></li>'))
  row=[k,'tg_'+key,'max_'+key if 'max_'+key in mx else '',title,m.get(k),h.get('name'),(h.get('country') or {}).get('name'),status,('Архив' if archived(raw) else 'Наблюдение за 7 дней') if raw else 'Нет наблюдений по условиям за 90 дней',raw.get('price'),raw.get('departureDate'),raw.get('priceDate'),len(raw.get('series',[])),url,'не проверялась в этом цикле']
  w.writerow(["'"+z if isinstance(z,str) and z.lstrip().startswith(('=','+','-','@')) else z for z in row])
print(stats)
(root/'index.html').write_text(doc('Каталог AnyTour',f'''<h1>Отели AnyTour</h1><p>Отелей в XML — {len(tv)} · Переходов — {stats['ok']} · С переходом и историей PRICE — {stats['price']} · Только архив PRICE — {stats['archive']} · На проверке — {stats['hold']}</p><p><a class="blue" href="search3.csv">Реестр переходов CSV</a> · <a class="blue" href="xml-price.json">Данные PRICE</a></p><input placeholder="Найти отель, страну или TVID" oninput="for(let li of document.querySelectorAll('li'))li.hidden=!li.textContent.toLowerCase().includes(this.value.toLowerCase())"><ul>'''+''.join(x[2] for x in sorted(index))+'</ul>',''))
save(root/'xml-price.json',d)
