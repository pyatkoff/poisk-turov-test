import json
from pathlib import Path
import subprocess


APP = (Path(__file__).resolve().parents[1] / 'v2/visual-search/app.js').read_text()
BOOT = 'async function bootRealData(){' + APP.split('async function bootRealData(){', 1)[1].split(
    "\ndocument.addEventListener('click'", 1
)[0]


def boot(query, prepared=None, hotel=False):
    # Exercise the entire boot so a speculative result render before the
    # lifecycle branch cannot slip through the test.
    script = """
    const events=[], [search,prepared,hotel]=JSON.parse(process.argv[1]);
    const location={search}, state={filters:{resorts:[]},hasSearched:false}, draft={},
     document={}, $=()=>({}), $$=()=>[], data={live:true,init:async()=>({})},
     window={AnyTourPublicBootstrapV1:prepared&&{selected:true,prepare:async()=>({catalog:{},...prepared})}},
     startDay='',endDay='',emptyInitialForm=false,homeFormOnly=false,savedTourReturn=null,
     searchEditSession=null,filterDraft=null,modalType='',inlineSearchPicker=null,
     applyCatalog=()=>{},restoreURL=()=>{},currentDraftDestination=()=>({}),destinationIds=()=>hotel?[42]:[],
     restoreURLHotel=async()=>{if(hotel)events.push('restore')},updateFixtureDescription=()=>{},
     renderFilters=()=>events.push('filters'),
     renderResults=()=>events.push('render'),updateSearchUI=()=>events.push(catalogReady?'ui':'pending'),
     runSearch=()=>events.push('run');
    let catalogReady=false,urlStateHydrated=false,catalogError='',publicUrlFailure=null,catalogLoadGeneration=0;
    """ + BOOT + """
    bootRealData().then(()=>{
      if(catalogError)throw Error(catalogError);
      console.log(JSON.stringify([state.hasSearched,events]));
    });
    """
    return json.loads(subprocess.check_output(
        ['node', '-e', script, json.dumps([query, prepared, hotel])], text=True
    ))


def test_explicit_live_searched_url_starts_search():
    assert boot('?searched=1') == [True, ['pending', 'ui', 'render', 'ui', 'run']]
    expected = [True, ['pending', 'run']]
    assert boot('', {'autoSearch': True}) == expected
    assert boot('?searched=1', {'autoSearch': True}) == expected
    assert boot('?searched=1', {'autoSearch': True}, hotel=True) == [
        True, ['pending', 'ui', 'render', 'restore', 'ui', 'run']
    ]


def test_live_plain_open_does_not_unconditionally_start():
    expected = [False, ['pending', 'ui', 'render', 'render', 'ui']]
    assert boot('') == expected
    assert boot('?searched=1', {'autoSearch': False}) == expected
