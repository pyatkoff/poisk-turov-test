# ANEX selected package calculation

Observed 2026-09-28 in the official public agent frontend, not inferred from APD
or FreightMonitor. This is implementation evidence; offline fixtures are not
supplier acceptance. The current Search3 specification remains #1646.

Primary sources:
- https://agent.anextour.ru/_next/static/chunks/1udgln78pgir4.js
- https://agent.anextour.ru/_next/static/chunks/13hw4d__9yhhs.js
- https://agent.anextour.ru/_next/static/chunks/3k5d_6let514q.js
- https://agent.anextour.ru/_next/static/chunks/35epmo161dihn.js

The agent client uses axiosBearer against https://api.anextour.ru. Each request
is POST multipart FormData; lang=ru. The implementation reuses the existing
ANEX_B2B_TOKEN loader without changing credentials, auth configuration or scopes.
Whether the deployed token and parser CATCLAIM work for this API still requires
one separately reserved runtime acceptance. Never try another auth carrier.

| Stage | Path | Form fields besides lang |
| --- | --- | --- |
| Begin temporary calculation | /bron/start | cat_claim, client-generated numeric id, currency |
| Read transport choices | /bron/transports | id |
| Select transport pair | /bron/SetTransport | id, recalculate=false, transport[routeIndex]=uid |
| Calculate full package | /bron/calcfull | id |

The public client generates a numeric temporary id, separate from booked claims.
Its transport formatter groups regular flight variants in consecutive pairs;
charter directions are individually selectable. Never combine arbitrary GDS legs.
Returned claimDocument supplies hotel key, room/meal/placement, dates, nights,
adult/child counts, transports and moneys.money. The price formatter uses gross
money.price; money.net is agency money. This adapter accepts only one explicit
RUB gross row. It does not reconstruct FX, rounding, fuel or additional charges.
Missing/ambiguous currency or price stays unverified.

The official bron client also treats the top-level `code: -1` envelope as a
supplier rejection (observed in the first two frontend chunks above). A returned
claimDocument does not override that failure. The adapter rejects numeric or
string `-1` before reading the document, seals the attempted stage and exposes
only `ANEX_QUOTE_SUPPLIER_REJECTED`; supplier message text is not retained.
Offline coverage exercises this envelope at all four stages and proves that a
retained valid-looking document cannot produce choices or a verified price.
This does not identify the cause of the earlier live attempt's unknown failure.

Booking is a DIFFERENT /bron/save call in the official client, taking personal
form values. Save, buyer/tourist writes, draft booking, payment, services and
fare changes are outside this adapter's allowlist and authorization.

The isolated ANEX endpoint adds quote_start and quote_calculate. Existing
generation/search/offer/local-hotel validation runs first; native references stay
server-side. Every supplier stage has a durable UNKNOWN reservation before HTTP
and no retry. Unversioned retained attempts preserve their original four-call,
one-selected-pair contract; they are never upgraded or reopened. Unsupported or
malformed versions fail closed.
Returned package identity and selected transport UIDs must match at every stage.
Only calcfull can produce quote_verified, with expiry no later than the search
context. Personal/raw supplier documents are neither persisted nor projected.

## Current infant contract precedence — 2026-10-26

The listing correction below supersedes only the older listing-admission advice
in "Observed age-zero boundary". That investigation and its live receipt remain
historical evidence; they must not restore the superseded rejection of every
explicit supplier infant=0 row.

| Boundary | Existing source behavior | Remaining evidence limit |
| --- | --- | --- |
| Search listing | Preserve all requested ages0/1 in CHILD/AGES. Adults and non-infant children must match; an explicit supplier infant count may be0 or the exact requested infant count. Preserve supplier_infants separately and infant_charge as unknown with null amount/inclusion. Missing, malformed or conflicting nonzero counts are rejected. | Listing admission does not prove that the infant is included in the price or bound to a quote participant. |
| Selected whole-family quote | Every existing quote stage must prove the requested ADL/CHD/INF participants with distinct keys, exact retained family and selected package/transport identity. Only the existing explicit RUB gross calcfull result can verify the whole party after these checks. | Search counts, APD, a successful start alone or an adults-only total cannot replace that proof. Original expiry and UNKNOWN/no-replay guards remain. |
| Separate infant charge | Keep it unknown until an explicit applicable supplier fact establishes the charge and its inclusion. Use a verified whole-family gross once; never add an estimated infant fee to it. | Missing is not0. Neither supplier infant=0 nor a difference between search and selected totals establishes a fee. |

Source snapshot: FEATURE87ba43199d96eae6d3048feb9138c65fb810ae21,
anex-normalizer blob634ab892a3d3a5cc501305da5947e4868ca5b21f and
anex-search-smoke blobeb809924285dbce38474580f1917f37197cd3077.
The existing smoke now expects the synthetic174-row infant0 shape to survive
normalization/deduplication with unknown charge and final_price_verified=false.
That fixture is not a replay or a new interpretation of the historical live receipt.
This documentation correction changes no request, parser, quote guard, runtime
installation or live acceptance. ANEX/APD and paused SAMO behavior stay unchanged.

## Infant family binding — listing correction 2026-10-22

The original request keeps every child in CHILD/AGES, including ages0/1. The
internal/public `children` count continues to mean that entire requested list;
`infants` is a subset, not an extra passenger or a separate calculated charge.
For a requested infant family, the search normalizer accepts an explicit supplier
infant count of zero or the requested count, while adults and non-infant children
must match exactly. Missing, malformed or conflicting nonzero counts stay rejected.
`infants` means the requested subset; `supplier_infants` preserves the actual
returned count separately. The original requirement that a search row already
declare every infant was an unproved inference, not a supplier guarantee.

Every infant listing carries `infant_charge={status:unknown,amount:null,
included_in_search_price:null}`; the public tour projection carries the same safe
fact and requested infant count. The raw base price is unchanged. Neither zero
nor a positive returned head count establishes the fee or whether it is included.
Existing APD arithmetic still declines an infant party, so its adult/child fuel
rates cannot replace the infant fee or make this base listing price-ready.

Official ANEX guidance checked22Oct2026 describes an infant boarding-pass charge,
possible insurance, and automatic inclusion in the final booking calculation:
https://anextour.ru/help/service/doplaty-turkey . Conditions vary by destination
and carrier (for example regular fares in the UAE are quoted by tariff):
https://anextour.ru/help/service/doplaty-uae . These public rules justify treating
the infant supplement as a separate price component; they do not supply a fee for
the saved Egypt offers or prove a quote-only API parameter. No static amount is
copied into runtime. A supplier gross already covering the family is used once;
an estimated infant charge must never be added on top of that total.

This is a backend search-contract correction. SEARCH consumes the new unknown
charge fact before runtime exposure; consumer presentation and real whole-party
quote acceptance remain separately recorded. It authorizes no replay of the
consumed174-row or208-row cases and introduces no new supplier action.

Primary public sources retrieved on2026-10-21 without supplier API/auth calls:
- https://dokuwiki.samo.ru/doku.php?id=onlinest:api:searchtour:prices
  (68139B; SHA256 `9ee4123ae1e2dc42fff16b74e7a2976844f4ede8016f95f79f2f63fea7ad57ed`).
- https://agent.anextour.ru/_next/static/chunks/3j9cb9-tia3ma.js
  (380799B; SHA256 `3e66ab84677135c2d5c33a57a97de85247838ad723e348fe46696e31a8a5d143`):
  module474441 `_formatBookingHotels` independently counts typed claim participants.
- https://agent.anextour.ru/_next/static/chunks/32kpnbkz1bf7b.js
  (SHA256 `15e637a35f19e4eee9484bd0744906956a70431c211c66b1de9c5b943eb0a2ac`):
  module559458 defines ADL, CHD and INF as separate classes.

Every infant quote stage must prove all requested adults, non-infant children and
infants from explicit typed participants with distinct keys. Missing/unknown types,
contradictory age/human classes or disagreeing present summary counters fail closed.
The saved full ages and infant count must agree before client construction. Legacy
non-infant behavior is preserved. Only the existing explicit RUB gross calcfull
total can verify the entire party; separate infant fee remains unknown. No APD,
fuel, currency, booking, personal-data write or additional endpoint is introduced.

The existing own-session `quote_receipt` can additionally report a validated
`retained_first_page` aggregate. It compares the already retained pre-normalization
raw-row digest with SHA256 of `[]`; the digest itself and supplier identifiers
never leave the server. An empty raw page is distinguished from a nonempty page
with no retained offers (rows rejected or hotel-filtered). It cannot identify the
individual rejection, raw party counters, HTTP timing, market availability or a
root cause. Missing, malformed, continued or blocked snapshots omit this field:
unknown is not empty. This diagnostic read does not renew expiry, start requests,
create quote authority or reopen any attempt. No new endpoint or query is added.

## Bounded repeated pricing — owner authorization 2026-10-07

Only newly created version-2 attempts have repeated-pricing capability. The same
temporary calculation id may allocate at most three distinct retained flight
pairs: two initialization calls, then SetTransport + calcfull for each new pair,
at most eight durably reserved calls. The pair decision, active-pair marker and
call debit are saved together before HTTP. Failed or unknown decisions consume
their slots; the budget, initialization and temporary id are never reset.

The existing PHP session lock serializes mutable work. Its checkpoint releases
and reacquires that lock, then verifies the complete expected retained state.
Concurrent reentry sees the active reservation and cannot mutate it. A checkpoint
failure does not trigger a second stale write; a lost session comparison escapes.
For other failed final checkpoints, in-memory promotion is replaced by the pending
reservation before the endpoint can close its session.

Any supplier/stage failure seals the entire mutable context. Retained active,
UNKNOWN or incomplete stages also block every new pair and cached-price promotion.
No replacement session, replay, auth change or booking call recovers such a seal.
The immutable binding includes the exact offer, search/generation, supplier claim,
selected currency and retained child ages. Foreign bindings cannot spend calls.
The current clock is checked before every HTTP call, after its response and after
the result checkpoint; expiry never grants a renewed budget or a verified result.
Retained choices and cached prices also recheck the current clock after the gateway's
hotel identity/metadata work. A request entering before expiry cannot promote a
cached quote if that work crosses the original deadline; an invalid current clock
returns an unverified unknown result. These reads do not mutate retained state,
renew its deadline or perform supplier/checkpoint calls, including legacy attempts.

An open-context A -> B -> A cache hit returns A's original exact gross total,
pair reference, verified_at and expires_at. It makes no supplier/factory/checkpoint
call, spends no pair slot and leaves the mutable supplier head at B. A healthy
quote_start therefore returns the last completed supplier calculation plus the
retained safe choices inventory. The fourth uncached pair is locked; already
verified pairs remain readable until expiry while the context stays open.

Fresh version-2 responses add only the capability marker
`repricing={enabled,max_pairs:3,used_pairs,remaining_pairs}` and retain the existing
choices projection in verified responses. Counts are derived from durable pair
decisions; disabled contexts report remaining_pairs=0. Legacy responses have no
marker. Receipts project up to eight sanitized stage facts with pair ordinals,
without private supplier ids or opaque choice references.

This bounded source contract uses the existing frontend endpoints and unchanged
gross/identity/selected-UID authority. Offline repeated-pair fixtures do not prove
that the installed token and live supplier session accept repeated SetTransport
and calcfull; that requires separately reserved runtime acceptance. No APD, fuel,
transport markup, FX or price-delta arithmetic is introduced.

Target: NEXT visual-search -> shared prototype-search/data.js -> existing
isolated ANEX endpoint. This source package alone does not publish UI or establish
live acceptance. Installation must use the existing checked INT install-runtime
and install-anex-preview mechanisms, each with its own reservation and receipt.


## Bounded flight-list deadline (23 October 2026)

The new ordinary infant case [6359923483](https://github.com/pyatkoff/poisk-turov-test/issues/4709#issuecomment-6359923483)
retained a successful start (HTTP200, 773ms), followed by transports timing out
after25004ms (cURL28, HTTP0, zero received bytes). Its sealed UNKNOWN context is
consumed/no-replay. This identifies the existing flat25s client ceiling, not a
supplier-wide outage or evidence that a longer wait will necessarily succeed.

The original October change raised only transports to 45s. Two different starts
observed on 27 December timed out at 25,003ms and 25,004ms. Both receipts
recorded cURL 28, HTTP 0 and zero received bytes. The start ceiling is now 30s,
at most half the operation budget on the wire. In the offline transport fixture,
a simulated 26s response can reach envelope validation and a 31s response times
out. Neither case retries. Only a fresh case after installation can show whether
this helps the actual supplier. The separate search timeout belongs to the
read client. SetTransport and calcfull retain 25s ceilings. Connection setup
stays capped at 10s. One monotonic 60s budget
begins before pacing on the client's first request and is shared by all its
sequential stages. Each native call uses the smaller of its stage ceiling and
the remaining budget in milliseconds. An exhausted budget opens no cURL handle
and does not invent HTTP status or cURL errno. The existing65s browser deadline
is unchanged, leaving room for the response/checkpoint boundary.

The existing runtime creates one client for start+transports and a new client for
SetTransport+calcfull. The budget is per such browser operation, not refreshed
per supplier call and not extended across user selections. Token pacing, fixed
URLs/payload/auth/TLS/redirect policy, byte limits, request counts and sealed
UNKNOWN/no-replay behavior are unchanged; there is no retry. Offline native-branch
fixtures check the stage ceilings, remaining-budget clipping across public calls,
zero new cURL after expiry, HTTP failures and handle closure without networking.
Source/CI/review, stock install-runtime and a separately claimed new live case are
distinct gates; no old failed or accepted quote may be replayed for this change.

## Retained quote transport diagnostics (23 October 2026)

The existing package client records monotonic `elapsed_ms` around each actual
transport invocation, on success or failure. This duration excludes token pacing,
response parsing, session checkpoints and UI time; it is not a supplier timestamp.
The native cURL branch also retains numeric HTTP status, received bytes and
`curl_errno` before throwing on a failed/partial transfer. No response text,
credential, URL, claim or passenger data is added to diagnostics.

The existing own-session `quote_receipt` may project these retained stage fields:
integer `elapsed_ms` in 0..120000 and `curl_errno` in 0..999, alongside the existing
HTTP/byte bounds. Both new fields require the retained diagnostic action to match
the projected stage. Missing, untyped or out-of-range values remain absent; old
receipts are not backfilled with zero or reconstructed durations. The reader
remains pure, bounded and supplier-call-free, with unchanged session/expiry and
no-replay guards. `supplier_calls: 0` describes the receipt read only.

Offline native-branch fixtures exercise HTTP401 and transport timeout28 without
network access. Source/CI, stock installation and the next naturally justified
live capture remain separate; no consumed search/quote is replayed for timing.

## First-page normalization diagnostics (21 October 2026)

The existing own-session `quote_receipt.retained_first_page` may additionally contain
`normalization`: at most300 processed rows, accepted/rejected row counts, the first
failed existing predicate per rejected row, requested-hotel filtered rows and the
retained unique offer count. Fixed rejection codes distinguish row/reference,
hotel/date/night/package fields, adult/child/infant, grouping, price and currency.
The bounded `party_counts` histogram contains only parsed adult/child/infant counts
(e.g. `2/0/1`); absent and malformed values remain `missing` and `invalid`, never0.
Rows can fail multiple predicates: the first-failure partition does not claim that
all other fields are valid. Duplicate accepted rows may reduce retained offers.

These facts are captured during the existing successful foreground first-page
request, bound to its private search reference and raw-page digest, and kept in the
existing gateway session outside the authoritative snapshot. Neither binding,
raw rows/identifiers, labels, prices, credentials nor response bodies are returned.
The regular public search result is unchanged. Receipt validation rejects unknown
codes, malformed/inconsistent counters or foreign bindings; legacy sessions do
not gain invented facts. Existing first-page-only eligibility still applies.
The read neither requests supplier data nor mutates the session/expiry/authority.

This is observability, not a relaxation of party validation or final-price proof.
Existing family case6325407802 is consumed/no-replay; its missing historical fields
cannot be reconstructed by this addition. Only a future justified new ordinary
case can establish actual supplier counter semantics. Source, CI, independent
review, stock installation and that future live acceptance remain separate stages.

## Observed age-zero boundary — 22 October 2026

**Historical listing restriction:** this section records the then-installed
normalizer's174-row rejection and the investigation before the listing correction
above. Its instruction against accepting infant0 is superseded for unverified
search listings only. The recorded rejection/counts/digests, no-replay restriction,
unknown separate fee and strict whole-family quote requirements remain unchanged.
Use "Current infant contract precedence" for the next action; do not repeat this
case or reinstate its old listing predicate.


PR4802 was independently reviewed, merged as5a703baf, and installed through the
existing runtime and endpoint carriers (39685334326 and39685594872). In the one
new ordinary Moscow→Egypt14–20Feb2027/7n/2A+[0]/AI case, the current-session receipt
reported174 raw rows, all with parsed counters adult2/child0/infant0. Every row
failed the existing `infant` predicate; normalized rows and requested-hotel
filtered rows were both0. Thus the specific local rejection and the returned
counter values are established. This is not an empty supplier page or a proved
transport outage. The historical31Jan case still lacks these exact facts.

The installed request path has no falsy-age filter: the existing real Client
validates and serializes CHILD1 and AGES`0`. The focused offline Search→Client
regression checks that complete query boundary and the observed rejection shape
through an injected transport. It is source/offline evidence, not a capture of the
actual live request URL or proof of the supplier's interpretation of age0.
The public SearchTour contract documents CHILD/AGES and separate response counters;
its zero-infant example supplies no supported nonzero-infant guarantee.

Consequently live infant support remains UNCONFIRMED. Accepting returned infant0
as the requested whole family, changing age0 to1, inventing an INFANT parameter,
or treating a missing infant charge as0 would discard the unresolved binding.
The next provider contract result must establish how the requested infant appears
in the supported search/package claim and typed quote participants. Until then the
strict whole-family quote checks and unknown infant fee remain in force; no whole-family
flight/final-price acceptance is claimed. The completed14Feb case is consumed and
must not be rerun, repolled or varied as a fallback. Tourvisor remains independent.

Evidence: #4709/6327863689 (single Find/one regular own-session receipt, no expand,
quote, Continue or retry); retained DOM/receipt JSON SHA256
`3b15c5c92b2e7ebc6555b2ab7d5175b0ea551b502b987f7a1c115b24963245ad`.

### Official search-to-quote boundary inspected 22 October 2026

The first two assets are linked by the official [agent search page](https://agent.anextour.ru/search/tour).
The third is the previously retained official booking asset with the same pinned
hash. They provide these narrower, independently checkable source facts:

| Official asset / module | Observed behavior | Limit of this evidence |
| --- | --- | --- |
| [1h772e4nh6ahm.js](https://agent.anextour.ru/_next/static/chunks/1h772e4nh6ahm.js), people field | Adding age 0 increments CHILD and joins the unchanged age into AGES. Parsing excludes empty entries, preserving the string 0. The form distinguishes infants under 2 and restricts their count relative to accompanying adults. | Frontend form behavior, not a live SearchTour response contract. |
| [1aecwlppxy2vn.js](https://agent.anextour.ru/_next/static/chunks/1aecwlppxy2vn.js), modules 64743/373098 | Search parameter preparation includes CHILD and extracts/sorts/joins age digits without discarding 0. The separate seated-tourist count is adults plus requested ages 2 and older. The tour-card mapper uses that count from search inputs. | A seated count is not the full party count or evidence that the returned infant 0 represents the requested infant. The mapper's display behavior does not establish server semantics. |
| [3j9cb9-tia3ma.js](https://agent.anextour.ru/_next/static/chunks/3j9cb9-tia3ma.js), module 693655 | The official start request supplies cat_claim, id, currency and lang. It does not forward CHILD/AGES from the search form. | The inspected start function does not document how an infant absent from a claim is attached. This is not proof that the supplier has no supported mechanism elsewhere. |

Content hashes (SHA256; respectively 771799, 38919, 380799 bytes):
`b8b32aafa59c266b445a57a590ea306c020b6f2fcffc3cdea2d065e1448cc88b`,
`6bbc3efd68ec2971e2656303ad5f8d46c43a7e2cb2a6d215c76dde640ea63ffc`,
`3e66ab84677135c2d5c33a57a97de85247838ad723e348fe46696e31a8a5d143`.
Assets were read as public static text, without executing the page or making a
search, start, quote, receipt, booking or lead call. The bounded asset retrieval
had two static-file timeouts; no claim of a complete frontend audit is made.

Inference: the request age is preserved in both our client and the official
frontend, while our current search-to-quote path still lacks evidence binding the
requested infant to a returned claim. The 174 rejected rows alone cannot distinguish
supplier search convention from an unsupported/omitted infant addition. Calling
this a supplier outage, changing age 0, or merely removing the infant predicate
would not establish that missing relationship.

The minimal next contract evidence must identify the existing supported
**quote-only** mechanism, if any, that binds one requested infant and an
accompanying adult to the selected transient claim. It must establish its exact
request fields, response identity and participant semantics, and whether it has
booking/reservation side effects. Then the same bounded own-tour path can prove
typed ADL/CHD/INF participants with distinct keys and supplier gross for the entire
party across the existing quote stages. No live call is justified merely to guess
a parameter or synthesize a participant. Booking/save or personal-data submission
is outside this contract investigation. Infant fee remains unknown until explicitly
returned; a listing or an adults-only calculation cannot become final_verified.


## Retained selected-pair handoff — 2026-10-23, source only

Implements the bounded INT dependency in #2506/6371833166 for the accepted
receiver1095 input at e9b725c64763fbf0882de1d254b7689b9f4c7496.
This is not a new supplier or messenger transport and does not activate the bot.

The existing search session retains canonical origin and hotel display labels
already obtained by existing catalogue reads. Followup metadata refreshes only
that same internal context. No extra lookup, DB/schema, file store, supplier
parameter, public response or HTTP action is introduced. Old sessions lacking
labels stay held; browser strings cannot repair them. The exact context digest
used by quotes is factored unchanged and shared with the new adapter.

Internal PHP API: anytour_anex_handoff_freeze(selector, state, checkpoint, now, clock?).
Caller must hold the existing PHP session lock and select the current retained
context through its canonical owner. Selector contains exactly generation,
search_ref, offer_ref, local_hotel_id and choice_ref; no observation, amount,
authority flag or caller record ID is accepted. This function is not registered
as a public action. It never creates a client or calls a supplier/receiver.

This delta supports ANEX concrete, complete version2 **selected pair** only.
It rechecks current search/generation/exact saved offer/local ID, the original
quote context digest and opaque selection-to-choice hash, all reservation/stage
and sealed/UNKNOWN guards, observed timestamp and original quote expiry.
There is no first-pair substitution. Manager-deferred, estimated, TV and Andromeda
record owners are not implemented by this adapter and must remain unavailable.

The record uses only retained names, exact room/meal/placement, ordered repeated
child ages, supplied outward/inward labels and the chosen pair's RUB gross.
A missing optional label remains empty; no operator is guessed from an ID.
No flight label is parsed into invented structured segments. No fuel, infant,
FX, markup or APD arithmetic is performed. Receiver bounds reject explicitly;
names/prices are not truncated or converted into another tour.

The existing at-most-three pair slot owns one immutable random record_id,
revision1, original encoded observation and its digest. Same terms return the
same record/bytes without another checkpoint. Changed terms cannot overwrite it.
Private search/offer/choice/supplier identifiers stay outside the observation.
The pair's existing context digest plus exact private selection, observation
time and exported terms bind provenance inside that retained slot. There is
no second database, queue or file ledger. Failed/uncertain checkpoint returns
held with no record and never mints another record in that slot in memory;
a foreign context from a session transition is never overwritten.
The default clock reads live time; injected clocks must also remain live.
The post-checkpoint clock check prevents crossing the original quote deadline
from exporting a fresh-looking result.

Successful output: status=ready, record={binding,observation}, record_sha256.
Held output names the precise missing field and owner without returning private
facts. The record is shaped like the accepted receiver's observation:
finalPriceVerified=false, authority=browser-observation-only, checked observed
whole-party amount, original expiry and selected-pair basis. These labels remain
conservative even though its source is the server-retained pair; they do not
change the quote's existing public authority or make a browser authoritative.

Source/CI/merge, installation, loaded SEARCH invocation, dedicated signer/key
custody and connected native receipt remain separate. This source-only packet
is not installed or callable from HTTP. A normal reviewed installation must
include the new helper before the changed API importer; existing carrier file
allowlists are not expanded here. SEARCH owns subsequent producer invocation
and UI lifecycle; the authorized deployment owner owns dedicated signing material.
No secret is read/generated/installed, neighboring receiver code is unchanged,
and no consumed search/quote/receipt is replayed to populate this record.
