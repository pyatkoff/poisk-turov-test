<?php
/** Published hotel identities already accepted by the AnyTour typed catalogue bridge.
 * The owner's original 492 hotel roster remains unchanged.
 * Typed source: max-search-bot/knowledge/hotels/manifest.json accepted_binding.accepted_chain.
 * Native source: accepted HotelDatabase catalog reads for commercial packets 6..10.
 * Cohorts are append-only so already-started monthly target identities remain stable.
 */
declare(strict_types=1);
require_once __DIR__.'/top-hotels-v1.php';

function v2_published_hotel_monitor_bindings(): array
{
    return [
        ['anytour_id'=>1554,'local_tv_id'=>9374,'name'=>"SUNRISE ARABIAN BEACH RESORT"],
        ['anytour_id'=>81,'local_tv_id'=>241,'name'=>"ALBATROS MAKADI RESORT"],
        ['anytour_id'=>80,'local_tv_id'=>240,'name'=>"HAPPY LIFE VILLAGE"],
        ['anytour_id'=>99,'local_tv_id'=>268,'name'=>"JAZ MAKADI SARAYA RESORT (EX. IBEROTEL MAKADI SARAYA RESORT)"],
        ['anytour_id'=>877,'local_tv_id'=>1981,'name'=>"JAZ NEO NAAMA BAY (EX. SOLYMAR NAAMA BAY)"],
        ['anytour_id'=>1654,'local_tv_id'=>12111,'name'=>"MOVENPICK RESORT SHARM EL SHEIKH NAAMA BAY"],
        ['anytour_id'=>228,'local_tv_id'=>498,'name'=>"TITANIC BEACH SPA & AQUA PARK"],
        ['anytour_id'=>4101,'local_tv_id'=>157359,'name'=>"AVIA RESORT & SPA"],
        ['anytour_id'=>477,'local_tv_id'=>1077,'name'=>"CLUB AQUA PLAZA (EX. SUNEOCLUB AQUA PLAZA)"],
        ['anytour_id'=>3726,'local_tv_id'=>109900,'name'=>"DREAM FUN WORLD"],
        ['anytour_id'=>2077,'local_tv_id'=>28666,'name'=>"PRIMASOL HANE FAMILY RESORT (EX. FAMILY HANE RESORT)"],
        ['anytour_id'=>2432,'local_tv_id'=>46672,'name'=>"JADORE DELUXE HOTEL & SPA"],
        ['anytour_id'=>3742,'local_tv_id'=>111129,'name'=>"SIDE MOON PALACE HOTEL"],
        ['anytour_id'=>3737,'local_tv_id'=>111045,'name'=>"VOX MARIS RESORT ADULTS ONLY 16+"],
        ['anytour_id'=>516,'local_tv_id'=>1146,'name'=>"AKRA ANTALYA"],
    ];
}

/** These are native catalog_hotels.id identities, not legacy AnyTour integers.
 * Evidence: accepted catalog reads and publication manifests for packets 6..10.
 */
function v2_published_native_hotel_monitor_bindings(): array
{
    return [
        ['local_tv_id'=>482,'name'=>"SUNRISE Mamlouk Palace Resort"],
        ['local_tv_id'=>476,'name'=>"SUNRISE Garden Beach Resort"],
        ['local_tv_id'=>81173,'name'=>"White Hills Resort"],
        ['local_tv_id'=>9373,'name'=>"SUNRISE Diamond Beach Resort"],
        ['local_tv_id'=>32577,'name'=>"SUNRISE Montemare Resort"],
        ['local_tv_id'=>4191,'name'=>"Tropitel Sahl Hasheesh"],
        ['local_tv_id'=>416,'name'=>"SUNRISE Crystal Bay Resort"],
        ['local_tv_id'=>12112,'name'=>"SUNRISE Aqua Joy Resort"],
        ['local_tv_id'=>478,'name'=>"SUNRISE Holidays Resort"],
        ['local_tv_id'=>77914,'name'=>"SUNRISE TUCANA RESORT"],
        ['local_tv_id'=>237,'name'=>"SUNRISE ALMA BAY RESORT (EX. GRAND SEAS BY SUNRISE)"],
        ['local_tv_id'=>32575,'name'=>"SUNRISE ALORA AQUA PARK RESORT (EX. CAESAR PALACE)"],
        ['local_tv_id'=>112914,'name'=>"SUNRISE ANJUM RESORT"],
        ['local_tv_id'=>64895,'name'=>"MERAKI RESORT ADULTS ONLY 16+"],
        ['local_tv_id'=>262,'name'=>"JAZ AQUAMARINE RESORT (EX. IBEROTEL AQUAMARINE RESORT)"],
        ['local_tv_id'=>12117,'name'=>"JAZ BLUEMARINE"],
        ['local_tv_id'=>232,'name'=>"JAZ ELITE CASA DEL MAR BEACH (EX. JAZ CASA DEL MAR BEACH)"],
        ['local_tv_id'=>233,'name'=>"JAZ CASA DEL MAR RESORT"],
        ['local_tv_id'=>13872,'name'=>"JAZ MAKADINA"],
        ['local_tv_id'=>13873,'name'=>"JAZ MAKADI OASIS RESORT & CLUB (EX. IBEROTEL MAKADI OASIS CLUB)"],
        ['local_tv_id'=>280,'name'=>"JAZ MAKADI STAR & SPA"],
        ['local_tv_id'=>456,'name'=>"JAZ NEO DAR EL MADINA"],
        ['local_tv_id'=>265,'name'=>"JAZ LAMAYA RESORT (EX. IBEROTEL LAMAYA RESORT)"],
        ['local_tv_id'=>454,'name'=>"JAZ SOLAYA (EX. SOL Y MAR SOLAYA)"],
        ['local_tv_id'=>12119,'name'=>"STEIGENBERGER AL DAU BEACH"],
        ['local_tv_id'=>26044,'name'=>"STEIGENBERGER AQUA MAGIC"],
        ['local_tv_id'=>66150,'name'=>"STEIGENBERGER PURE LIFE STYLE ADULTS ONLY 16+"],
        ['local_tv_id'=>21475,'name'=>"BARON PALACE RESORT SAHL HASHEESH"],
        ['local_tv_id'=>1963,'name'=>"BARON RESORT"],
    ];
}

/** Four completed publications and 25 active native catalogue stock identities.
 * The stock catalogue read confirms identity only, never availability or a price.
 */
function v2_publication_stock_monitor_bindings_20261102(): array
{
    return [
        ['local_tv_id'=>358,'name'=>"RIXOS SHARM EL SHEIKH ADULTS ONLY"],
        ['local_tv_id'=>37668,'name'=>"RIXOS PREMIUM SEAGATE"],
        ['local_tv_id'=>174,'name'=>"PICKALBATROS DANA BEACH RESORT"],
        ['local_tv_id'=>55574,'name'=>"PICKALBATROS WHITE BEACH RESORT"],
        ['local_tv_id'=>383,'name'=>"JAZ GRAND MARSA (EX. JAZ GRAND RESTA)"],
        ['local_tv_id'=>269,'name'=>"JAZ SAMAYA RESORT (EX. IBEROTEL SAMAYA)"],
        ['local_tv_id'=>67897,'name'=>"JAZ MARAYA"],
        ['local_tv_id'=>75725,'name'=>"JAZ COSTA MARES ADULT ONLY (EX. IBEROTEL COSTA MARES)"],
        ['local_tv_id'=>108090,'name'=>"JAZ ELITE AMARA"],
        ['local_tv_id'=>73342,'name'=>"JAZ SOMA BEACH (EX. SOLYMAR SOMA BEACH)"],
        ['local_tv_id'=>278,'name'=>"JAZ BELVEDERE"],
        ['local_tv_id'=>281,'name'=>"JAZ MIRABEL BEACH"],
        ['local_tv_id'=>246,'name'=>"JAZ FAYROUZ RESORT (EX. HILTON SHARM FAYROUZ RESORT)"],
        ['local_tv_id'=>384,'name'=>"JAZ NEO REEF MARSA (EX. SOLYMAR REEF MARSA)"],
        ['local_tv_id'=>263,'name'=>"STEIGENBERGER CORAYA BEACH ADULTS ONLY 16+"],
        ['local_tv_id'=>267,'name'=>"IBEROTEL MAKADI BEACH"],
        ['local_tv_id'=>150,'name'=>"PICKALBATROS CITADEL RESORT SAHL HASHEESH"],
        ['local_tv_id'=>172,'name'=>"PICKALBATROS SANDS PORT GHALIB"],
        ['local_tv_id'=>275,'name'=>"PICKALBATROS THE PALACE PORT GHALIB"],
        ['local_tv_id'=>173,'name'=>"PICKALBATROS OASIS PORT GHALIB"],
        ['local_tv_id'=>110,'name'=>"PICKALBATROS JUNGLE AQUA PARK RESORT NEVERLAND"],
        ['local_tv_id'=>57028,'name'=>"PICKALBATROS AQUA PARK SHARM"],
        ['local_tv_id'=>125,'name'=>"PICKALBATROS AQUA BLU RESORT SHARM EL SHEIKH"],
        ['local_tv_id'=>178,'name'=>"DESERT ROSE RESORT"],
        ['local_tv_id'=>371,'name'=>"REEF OASIS BEACH RESORT"],
        ['local_tv_id'=>132,'name'=>"BEACH ALBATROS RESORT HURGADA"],
        ['local_tv_id'=>69155,'name'=>"STEIGENBERGER RESORT ALAYA MARSA ALAM ADULTS ONLY"],
        ['local_tv_id'=>69409,'name'=>"STEIGENBERGER RESORT RAS SOMA"],
        ['local_tv_id'=>4184,'name'=>"SENTIDO REEF OASIS SENSES RESORT (EX. REEF OASIS SENSES RESORT)"],
    ];
}

/** Twelve new native catalogue stock identities from bounded accepted catalog reads.
 * Goal: use the owner's existing collector for the next publication stock.
 * Keep the 492, typed15, native29 and stock29 cohorts and pending target keys intact.
 * This is an input addition only; no price, availability, quote or send acceptance.
 */
function v2_publication_stock_monitor_bindings_20261102b(): array
{
    return [
        ['local_tv_id'=>389,'name'=>"PICKALBATROS ROYAL MODERNA SHARM EL SHEIKH"],
        ['local_tv_id'=>109,'name'=>"PICKALBATROS AQUA VISTA RESORT"],
        ['local_tv_id'=>293,'name'=>"PICKALBATROS LAGUNA VISTA BEACH"],
        ['local_tv_id'=>107965,'name'=>"PICKALBATROS LAGUNA CLUB RESORT (EX. ALBATROS LAGUNA VISTA GARDEN)"],
        ['local_tv_id'=>393,'name'=>"PICKALBATROS ROYAL GRAND RESORT ADULTS ONLY 16+"],
        ['local_tv_id'=>78898,'name'=>"PICKALBATROS BLU SPA RESORT HURGHADA ADULTS ONLY 16+"],
        ['local_tv_id'=>83105,'name'=>"PICKALBATROS VITA RESORT PORTOFINO MARSA ALAM"],
        ['local_tv_id'=>79059,'name'=>"PICKALBATROS WATER VALLEY RESORT NEVERLAND HURGHADA"],
        ['local_tv_id'=>115918,'name'=>"RIXOS RADAMIS SHARM EL SHEIKH"],
        ['local_tv_id'=>56092,'name'=>"GRAVITY HOTEL & AQUA PARK HURGHADA"],
        ['local_tv_id'=>80964,'name'=>"MERAKI RESORT SHARM EL SHEIKH"],
        ['local_tv_id'=>107,'name'=>"BEACH ALBATROS RESORT MARSA ALAM"],
    ];
}

/** Nine new active native catalogue rows from accepted stock read41532640369.
 * Add input only, preserve every admitted target and incomplete search.
 * Combined Fanara Resort/Residence scope is not publication acceptance.
 */
function v2_publication_stock_monitor_bindings_20261102c(): array
{
    return [
        ['local_tv_id'=>264,'name'=>"JAZ DAHABEYA (EX. IBEROTEL DAHABEYA)"],
        ['local_tv_id'=>12107,'name'=>"JAZ FANARA RESORT & RESIDENCE (EX. IBEROTEL CLUB)"],
        ['local_tv_id'=>13869,'name'=>"JAZ NEO SARAYA PALMS (EX. JAZ MAKADI SARAYA PALMS)"],
        ['local_tv_id'=>245,'name'=>"JAZ SHARM DREAMS RESORT"],
        ['local_tv_id'=>43204,'name'=>"STEIGENBERGER ALCAZAR"],
        ['local_tv_id'=>13870,'name'=>"STEIGENBERGER MAKADI ADULTS ONLY"],
        ['local_tv_id'=>282,'name'=>"JAZ MIRABEL CLUB"],
        ['local_tv_id'=>1983,'name'=>"JAZ NEO SHARKS BAY (EX. JAZ SHARKS BAY)"],
        ['local_tv_id'=>111801,'name'=>"JAZ ELITE ASTERIA"],
    ];
}

/** Four active native stock identities from accepted bounded read41537721856.
 * Add monitor inputs only; no published price or availability is asserted.
 * Preserve all six prior cohorts and their unfinished monthly search identities.
 */
function v2_publication_stock_monitor_bindings_20261103(): array
{
    return [
        ['local_tv_id'=>287,'name'=>"KEMPINSKI HOTEL SOMA BAY"],
        ['local_tv_id'=>435,'name'=>"SHERATON SOMA BAY RESORT"],
        ['local_tv_id'=>109149,'name'=>"THE BREAKERS DIVING & SURFING LODGE"],
        ['local_tv_id'=>62505,'name'=>"ROBINSON SOMA BAY"],
    ];
}

/** Eighteen proven active native stock identities from bounded reads41603842788/41605170445.
 * Append input only; preserve all590 previous IDs, monthly targets and incomplete searches.
 * Stella465 is already in the original492 and is deliberately not repeated.
 */
function v2_publication_stock_monitor_bindings_20261103b(): array
{
    return [
        ['local_tv_id'=>432,'name'=>"SHERATON MIRAMAR RESORT"],
        ['local_tv_id'=>328,'name'=>"MOVENPICK RESORT & SPA EL GOUNA"],
        ['local_tv_id'=>382,'name'=>"RENAISSANCE GOLDEN VIEW BEACH"],
        ['local_tv_id'=>341,'name'=>"NUBIAN VILLAGE"],
        ['local_tv_id'=>340,'name'=>"NUBIAN ISLAND"],
        ['local_tv_id'=>272,'name'=>"CONTINENTAL HOTEL HURGHADA"],
        ['local_tv_id'=>260,'name'=>"PARK REGENCY SHARM EL SHEIKH (EX. HYATT REGENCY SSH)"],
        ['local_tv_id'=>21476,'name'=>"CLEOPATRA LUXURY RESORT MAKADI BAY (EX. ALDIANA MAKADI)"],
        ['local_tv_id'=>4181,'name'=>"HILTON MARSA ALAM NUBIAN RESORT"],
        ['local_tv_id'=>273,'name'=>"PALM ROYALE SOMA BAY (EX. SENTIDO PALM ROYALE)"],
        ['local_tv_id'=>441,'name'=>"SIVA GRAND BEACH"],
        ['local_tv_id'=>473,'name'=>"SUNNY DAYS EL PALACIO (EX. SUNNY DAYS RESORTS SPA & AQUA PARK)"],
        ['local_tv_id'=>483,'name'=>"SUNRISE ROYAL MAKADI RESORT"],
        ['local_tv_id'=>408,'name'=>"SAVOY SHARM EL SHEIKH"],
        ['local_tv_id'=>249,'name'=>"HILTON PLAZA"],
        ['local_tv_id'=>315,'name'=>"HURGADA MARRIOTT BEACH RESORT"],
        ['local_tv_id'=>21477,'name'=>"MOVENPICK WATERPARK RESORT & SPA SOMA BAY"],
        ['local_tv_id'=>250,'name'=>"SWISS INN RESORT HURGHADA (EX. HILTON RESORT)"],
    ];
}

/** Six accepted hotel titles resolved against the actual native catalog in bounded read41616228743. These are native identities,not invented legacy AnyTour integers. */
function v2_legacy_publication_monitor_bindings_20261103(): array
{
    return [
        ['local_tv_id'=>310,'name'=>"PICKALBATROS GOLF BEACH RESORT (EX. GOLF BEACH RESORT MANAGED BY RIXOS)"],
        ['local_tv_id'=>469,'name'=>"SULTAN GARDENS RESORT"],
        ['local_tv_id'=>67910,'name'=>"RIXOS PREMIUM MAGAWISH SUITES & VILLAS"],
        ['local_tv_id'=>381,'name'=>"REHANA ROYAL BEACH RESORT AQUA PARK & SPA"],
        ['local_tv_id'=>68323,'name'=>"SUNRISE SOLARA AQUA PARK RESORT (EX.CAESAR DREAMS RESORT BY SUNRISE)"],
        ['local_tv_id'=>1971,'name'=>"PICKALBATROS PALACE RESORT SHARM EL SHEIKH (EX. CYRENE GRAND)"],
    ];
}

/** Six newly admitted reserve identities proven in accepted bounded catalog reads. Input admission only;no price or availability assertion. */
function v2_publication_stock_monitor_bindings_20261103c(): array
{
    return [
        ['local_tv_id'=>62504,'name'=>"SINDBAD CLUB"],
        ['local_tv_id'=>231,'name'=>"GRAND MAKADI"],
        ['local_tv_id'=>15693,'name'=>"THE MAKADI SPA ADULTS ONLY 18+"],
        ['local_tv_id'=>65779,'name'=>"TITANIC ROYAL HOTEL"],
        ['local_tv_id'=>932,'name'=>"TITANIC PALACE RESORT & SPA"],
        ['local_tv_id'=>497,'name'=>"TITANIC RESORT & AQUA PARK"],
    ];
}

/** One promoted reserve identity from the accepted native catalog read. Input admission only. */
function v2_publication_stock_monitor_bindings_20261103d(): array
{
    return [
        ['local_tv_id'=>60589,'name'=>"JAZ NEO IVORY (EX. SOLYMAR IVORY SUITES)"],
    ];
}

/** One promoted native reserve identity from an accepted catalog read. */
function v2_publication_stock_monitor_bindings_20261103e(): array
{
    return [
        ['local_tv_id'=>68907,'name'=>"AMARINA ABU SOMA RESORT & AQUAPARK"],
    ];
}

/** Two promoted reserve identities proven by accepted native catalog reads. */
function v2_publication_stock_monitor_bindings_20261103f(): array
{
    return [
        ['local_tv_id'=>343,'name'=>"OLD PALACE RESORT SAHL HASHESH"],
        ['local_tv_id'=>83563,'name'=>"SERRY BEACH RESORT"],
    ];
}

/** One promoted native reserve identity, proven in the accepted bounded catalogue read. */
function v2_publication_stock_monitor_bindings_20261103g(): array
{
    return [
        ['local_tv_id'=>235,'name'=>"GRAND RESORT HURGHADA"],
    ];
}

/** Four promoted native reserve identities from accepted country1 catalogue reads. */
function v2_publication_stock_monitor_bindings_20261103h(): array
{
    return [
        ['local_tv_id'=>73343,'name'=>"THE GRAND PALACE ADULTS ONLY 18+"],
        ['local_tv_id'=>418,'name'=>"SERENITY ALPHA BEACH (EX. SERENITY MAKADI BEACH)"],
        ['local_tv_id'=>464,'name'=>"STEIGENBERGER GOLF RESORT EL GOUNA"],
        ['local_tv_id'=>103021,'name'=>"THE CHEDI EL GOUNA"],
    ];
}

/** Two promoted El Gouna reserve identities from the accepted bounded catalogue read. */
function v2_publication_stock_monitor_bindings_20261103i(): array
{
    return [
        ['local_tv_id'=>129,'name'=>"COOKS CLUB EL GOUNA ADULTS ONLY 16+"],
        ['local_tv_id'=>74258,'name'=>"CASA COOK EL GOUNA ADULTS ONLY"],
    ];
}

/** One promoted Sharm reserve identity proven by the accepted bounded native catalogue read. */
function v2_publication_stock_monitor_bindings_20261103j(): array
{
    return [
        ['local_tv_id'=>165,'name'=>"CORAL SEA WATER WORLD (EX. CORAL SEA RESORT)"],
    ];
}

/** Four proven native publication/reserve inputs from accepted bounded catalogue reads. */
function v2_publication_stock_monitor_bindings_20261103k(): array
{
    return [
        ['local_tv_id'=>111,'name'=>"PICKALBATROS PALACE RESORT HURGHADA"],
        ['local_tv_id'=>163,'name'=>"CORAL SEA HOLIDAY RESORT & AQUA PARK"],
        ['local_tv_id'=>12116,'name'=>"CORAL SEA AQUA CLUB"],
        ['local_tv_id'=>56091,'name'=>"ANCIENT SANDS GOLF RESORT & RESIDENCES"],
    ];
}

/** Three proven native publication/reserve identities from accepted bounded catalogue reads. */
function v2_publication_stock_monitor_bindings_20261103l(): array
{
    return [
        ['local_tv_id'=>103124,'name'=>"IBEROTEL LUXOR"],
        ['local_tv_id'=>488,'name'=>"THE THREE CORNERS FAYROUZ PLAZA BEACH RESORT"],
        ['local_tv_id'=>102031,'name'=>"STEIGENBERGER NILE PALACE LUXOR"],
    ];
}

/** Proven native publication inputs from the closed bounded catalogue read. */
function v2_publication_stock_monitor_bindings_20261103m(): array
{
    return [
        ['local_tv_id'=>98723,'name'=>"CLEOPATRA LUXURY RESORT SHARM ADULTS ONLY 16+"],
        ['local_tv_id'=>139,'name'=>"BRAYKA BAY RESORT"],
        ['local_tv_id'=>342,'name'=>"THE OBEROI SAHL HASHEESH"],
    ];
}

/** Four native publication inputs proven by accepted bounded catalogue reads. */
function v2_publication_stock_monitor_bindings_20261103n(): array
{
    return [
        ['local_tv_id'=>1291,'name'=>"AKRA KEMER (EX. KEMER BARUT COLLECTION)"],
        ['local_tv_id'=>15869,'name'=>"AKRA SORGUN TUI BLUE SENSATORI"],
        ['local_tv_id'=>253,'name'=>"SAFIR SHARM WATERFALLS (EX. HILTON)"],
        ['local_tv_id'=>75377,'name'=>"LIBERTY FABAY"],
    ];
}

/** Two native hotel identities from the accepted bounded Turkey catalogue read. */
function v2_publication_stock_monitor_bindings_20261103o(): array
{
    return [
        ['local_tv_id'=>74503,'name'=>"NG PHASELIS BAY"],
        ['local_tv_id'=>1582,'name'=>"VOYAGE BELEK GOLF & SPA"],
    ];
}

function v2_publication_stock_monitor_bindings_20261103p(): array
{
    return [
        ['local_tv_id'=>1449,'name'=>"RIXOS PREMIUM BELEK THE LAND OF LEGENDS FREE ACCESS"],
        ['local_tv_id'=>1453,'name'=>"RIXOS PREMIUM TEKIROVA THE LAND OF LEGENDS FREE ACCESS"],
        ['local_tv_id'=>1151,'name'=>"DELPHIN PALACE DELUXE COLLECTION"],
        ['local_tv_id'=>1583,'name'=>"VOYAGE SORGUN"],
    ];
}

function v2_publication_stock_monitor_bindings_20261103q(): array
{
    return [
        ['local_tv_id'=>1379,'name'=>"MIRACLE RESORT"],
        ['local_tv_id'=>1133,'name'=>"CONCORDE DE LUXE RESORT"],
        ['local_tv_id'=>27316,'name'=>"REGNUM CARYA GOLF & SPA"],
        ['local_tv_id'=>1559,'name'=>"TITANIC DELUXE LARA"],
        ['local_tv_id'=>3405,'name'=>"MAXX ROYAL BELEK GOLF & SPA"],
    ];
}

function v2_publication_stock_monitor_bindings_20261104(): array
{
    return [
        ['local_tv_id'=>1417,'name'=>"PALOMA GRIDA"],
        ['local_tv_id'=>1348,'name'=>"SEVEN SEAS HOTEL LIFE (EX. OTIUM HOTEL LIFE)"],
    ];
}

function v2_publication_stock_monitor_bindings_20261104b(): array
{
    return [
        ['local_tv_id'=>1199,'name'=>"GLORIA SERENITY RESORT"],
        ['local_tv_id'=>1464,'name'=>"ROYAL WINGS"],
        ['local_tv_id'=>9322,'name'=>"PALOMA PASHA RESORT"],
        ['local_tv_id'=>1672,'name'=>"KEMPINSKI BARBAROSS BAY HOTEL"],
    ];
}

function v2_publication_stock_monitor_bindings_20261104c(): array
{
    return [
        ['local_tv_id'=>1659,'name'=>"TUI BLUE SARIGERME PARK"],
        ['local_tv_id'=>21695,'name'=>"TUI BLUE SENO ADULTS ONLY 16+"],
        ['local_tv_id'=>28668,'name'=>"RIXOS PREMIUM GOCEK ADULTS ONLY 13+"],
        ['local_tv_id'=>55205,'name'=>"EFTALIA OCEAN"],
        ['local_tv_id'=>1334,'name'=>"LEODIKYA KIRMAN PREMIUM (EX. KIRMAN LEODIKYA RESORT)"],
        ['local_tv_id'=>1715,'name'=>"VOYAGE TORBA"],
    ];
}

function v2_publication_stock_monitor_bindings_20261104d(): array
{
    return [
        ['local_tv_id'=>1543,'name'=>"SUSESI LUXURY RESORT"],
    ];
}

function v2_publication_stock_monitor_bindings_20261104e(): array
{
    return [
        ['local_tv_id'=>17480,'name'=>"TUI BLUE PALM GARDEN"],
        ['local_tv_id'=>1100,'name'=>"CLUB HOTEL SERA"],
    ];
}

/** Actual batch49 publication41961272340; native catalogue1422 is country4/active1 and canonically paired. */
function v2_publication_stock_monitor_bindings_20261105(): array
{
    return [
        ['local_tv_id'=>1422,'name'=>"PAPILLON ZEUGMA RELAXURY"],
    ];
}

/** Actual batch51 publication41969870445; native78251 country4/active1 and paired in both channels. */
function v2_publication_stock_monitor_bindings_20261105b(): array
{
    return [
        ['local_tv_id'=>78251,'name'=>"CULLINAN BELEK (EX. CULLINAN GOLF RESORT BELEK)"],
    ];
}

function v2_collection_priority_hotel_ids(?AnyTourAnexSearchMappingRegistry $registry = null): array
{
    return array_values(array_unique(array_merge(
        v2_priority_hotel_ids($registry),
        array_column(v2_published_hotel_monitor_bindings(), 'local_tv_id'),
        array_column(v2_published_native_hotel_monitor_bindings(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261102(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261102b(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261102c(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103b(), 'local_tv_id'),
        array_column(v2_legacy_publication_monitor_bindings_20261103(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103c(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103d(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103e(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103f(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103g(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103h(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103i(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103j(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103k(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103l(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103m(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103n(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103o(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103p(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261103q(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261104(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261104b(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261104c(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261104d(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261104e(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261105(), 'local_tv_id'),
        array_column(v2_publication_stock_monitor_bindings_20261105b(), 'local_tv_id')
    )));
}

/** Owner-private Site export, registry217, 2026-11-11:509 published +96 accepted/queued.
 * Exact saved Tourvisor namespace only; no ANEX/name/legacy inference.
 * Source projection SHA256: 83e81812a15ce16a1a792ab58c2d58d5c5a7de23928cee98344be8646cc3746a
 * Append-only input snapshot, not current price/availability or an automatic Site sync.
 * Keep v2_collection_priority_hotel_ids unchanged: it also defines the historical
 * TOP500 exclusion set. Adding these IDs there would regroup old monthly targets.
 */
function v2_sites_hotel_monitor_ids_20261111(): array
{
    return [
        106,109,110,111,114,124,125,129,132,134,139,140,150,163,165,172,173,174,178,195,212,213,231,232,
        233,235,237,240,241,245,246,247,249,250,253,254,260,262,263,264,265,267,268,269,272,273,275,278,
        280,281,282,287,288,293,302,310,315,319,325,328,340,341,342,343,352,358,364,365,371,380,381,382,
        383,384,386,389,393,408,415,416,418,432,435,441,443,454,456,462,464,465,466,468,469,476,478,482,
        483,488,496,497,498,501,502,512,513,613,681,703,713,748,800,817,818,932,948,949,954,955,956,961,
        964,967,968,969,970,973,975,981,983,990,996,1004,1013,1014,1015,1026,1029,1031,1032,1033,1035,1042,1051,1055,
        1065,1067,1070,1074,1077,1095,1096,1100,1101,1105,1112,1124,1126,1133,1134,1137,1139,1140,1141,1142,1143,1145,1146,1151,
        1154,1165,1173,1183,1186,1189,1196,1198,1199,1201,1203,1212,1216,1217,1218,1221,1228,1236,1246,1255,1257,1258,1260,1273,
        1287,1291,1292,1293,1294,1313,1330,1331,1334,1335,1336,1337,1338,1339,1344,1346,1348,1350,1352,1353,1354,1362,1368,1369,
        1370,1379,1380,1402,1410,1416,1417,1420,1421,1422,1429,1433,1436,1439,1440,1449,1451,1452,1453,1456,1459,1464,1465,1469,
        1474,1483,1486,1491,1493,1494,1501,1507,1512,1521,1530,1531,1543,1551,1555,1559,1569,1579,1582,1583,1585,1586,1588,1591,
        1614,1647,1649,1653,1659,1672,1684,1690,1699,1702,1712,1715,1716,1959,1960,1962,1963,1971,1972,1981,1983,2015,2050,2144,
        2175,2219,2222,2469,2514,2536,2559,2569,2575,2651,2673,2688,2791,2810,3405,3415,3434,3452,3469,4054,4060,4071,4074,4078,
        4079,4091,4095,4181,4184,4185,4191,4432,4499,5389,7938,7985,8008,8053,8964,9260,9287,9303,9321,9322,9354,9373,9374,9419,
        9432,9434,12107,12111,12112,12114,12116,12117,12119,13844,13869,13870,13872,13873,13941,14133,14135,14140,15693,15869,15871,15872,15873,15879,
        15889,15904,15905,15913,15917,16750,16794,17480,17595,17669,20288,20971,21475,21476,21477,21673,21695,21817,21847,22660,22791,23766,24462,24492,
        24778,24898,24909,26044,26530,27316,27349,27426,27642,27647,27652,28159,28325,28326,28327,28448,28509,28512,28581,28666,28668,28704,28754,28779,
        30095,30158,32232,32339,32342,32356,32575,32577,33313,35313,36451,36453,37168,37360,37364,37396,37527,37668,41149,41495,42662,42928,43060,43204,
        43236,45199,45496,45516,46670,46672,46770,47025,47027,47470,48863,49083,49342,49345,49365,50624,50659,50869,51238,52925,53514,53578,54193,54592,
        54605,54621,55205,55511,55574,55647,55721,55828,55925,56091,56092,57028,57039,57064,57066,57082,57217,57650,57652,58473,58987,59116,59563,60589,
        61159,61591,61760,62504,62505,63673,63674,63833,64371,64670,64672,64895,64914,65020,65254,65266,65712,65779,65782,65877,65895,66150,66496,66555,
        66564,67897,67910,68323,68661,68907,68984,69116,69155,69184,69261,69409,70030,70032,70033,70048,70233,70289,71147,71259,73055,73342,73343,73974,
        74032,74258,74503,75040,75041,75377,75725,76515,76588,77625,77914,78251,78898,78905,79059,79071,80605,80713,80915,80964,81154,81173,81358,81578,
        82545,82567,82606,82716,83105,83189,83563,88750,90236,91404,95159,95165,98723,101694,102031,102774,103021,103124,103731,107938,107940,107965,108090,108146,
        108167,108942,109149,109655,109786,109900,110289,111045,111129,111801,112914,113292,115918,116932,116934,117935,118475,119046,120117,120209,123374,123757,128087,128508,
        129161,129406,132002,132016,157359,
    ];
}

/** Twenty published pairs: original43860879803, native read43871777544, accepted feeds43874344520.
 * Exact Tourvisor IDs; append AFTER all existing cohorts, never alter TOP500 exclusions.
 */
function v2_published_expansion20_monitor_ids_20261116(): array
{
    return [88169,547,15774,12125,57335,2480,2417,2418,2468,12127,27481,23289,50262,72939,2489,85417,2466,2460,99713,43676];
}

/** Thirty-two published pairs: publication43922854551, binding43927951309, routes43928966057, feeds43929964963.
 * Exact Tourvisor namespace. Append after earlier cohorts without regrouping old targets.
 */
function v2_published_expansion32_monitor_ids_20261116(): array
{
    return [548,2947,4032,43675,48263,82790,24743,66547,60232,78033,43569,78002,2451,63208,2491,2470,64954,2479,2493,76318,53617,12124,76011,65108,123308,65938,80008,2436,2444,2445,218,63191];
}

/** Exact native catalog_hotels IDs from accepted registry217 and completed feed877.
 * Frozen original217 inventory SHA256 c8cee3897d32ae513b537ba55ce4d8fe5d850017789b60fea53eca8a9f9ce565.
 * Append only after old cohorts; preserve historical TOP500 exclusions and target keys.
 * Catalogue activity and departure eligibility are still checked by the existing planner.
 */
function v2_published_expansion217_monitor_ids_20261117(): array
{
    return [12120,64957,76029,66198,49750,123247,48184,32322,28272,7458,2490,2458,113544,73477,2588,2611,2612,2610,2931,78456,7831,2948,57536,61241,17424,17423,23718,22940,97001,74509,4283,52337,64648,78669,60788,2435,2481,24744,50261,78006,26043,2922,64130,42647,2457,65341,49084,75538,82649,37376,1148,75100,80478,27646,1150,40222,306,83106,113,108,133,123365,76125,76121,1028,1071,1149,1563,28460,112391,127009,17603,17682,66450,37470,99608,102321,37165,72910,82106,103273,1980,266,159,344,125550,143790,76208,104626,2554,65170,80397,82023,2549,2553,8917,8999,56236,110597,2519,2591,2936,8945,13837,80431,78845,8918,37172,17683,28662,83059,75658,60787,2592,2681,49850,65031,4522,8916,13840,99319,110940,102527,103272,32226,69179,112603,77942,46724,13996,63901,13845,45287,44984,23290,38640,128487,68939,77515,69774,23283,76032,2478,132068,158417,22740,78200,538,792,2984,4202,7898,66860,598,669,3022,4294,4309,4343,7856,8171,9395,12170,526,599,685,689,697,761,791,3021,22836,33310,57466,70051,542,596,649,706,765,768,825,4270,9404,35036,77358,60433,61611,126119,104035,126601,9230,32341,32412,41498,57025,61623,73257,4966,61615,65164,132294,7443,43689,54914,57672,61583,14130,46747,71241,108234,4919,82212,7449,69260,47460,64775];
}

/** Exact native catalog_hotels IDs: original123 completion order, actual reader44257794281.
 * Frozen reader input SHA256 8d13a4bc065fdbcc4ed920fccc9ee57c0adca12b626a671d36981c11dcfaf40a.
 * Recovery inventory SHA256 b10c580f83bb994e22f705c6712ff3a17e188dcc13825aec82f131222fda0843.
 * Append after217; factual catalog activity and departure eligibility remain mandatory.
 */
function v2_published_expansion123_monitor_ids_20261118(): array
{
    return [797,839,7897,8094,660,2074,2075,4262,4446,7935,8117,12201,45733,57720,74940,630,766,8127,43827,44661,56478,57867,58088,80057,574,595,632,126428,2968,3018,13110,796,42509,66861,45232,47213,77818,82631,102191,112772,116451,128830,103063,46569,68194,126101,68663,69130,82751,23723,66681,80225,80955,98713,104973,111414,4090,22785,22789,23721,82067,4076,4077,131884,70778,126417,52256,65253,15862,41494,22718,541,2006,9385,3006,82422,81140,8020,51931,74110,113553,115812,121699,140013,143372,15852,2986,4203,4403,8105,8169,15857,23264,23738,23755,70050,4235,8170,22777,22845,8019,13935,47185,49176,49287,55570,53706,23756,40895,43494,52090,66666,68971,74114,79323,79954,80233,110848,111489,118713,119052,127988,66375];
}

/**
 * Exact Tourvisor IDs from the published FEED55 production run 44699391595.
 * Append after existing cohorts so their target keys and saved attempts remain valid.
 */
function v2_published_expansion55_monitor_ids_20261121(): array
{
    return [
        108317, 11836, 11746, 11842, 11882, 8987, 2685, 8859, 2335, 58744, 73082, 2603,
        78834, 79460, 109586, 2404, 2602, 11751, 11775, 12126, 82504, 64918, 11791, 26844,
        2522, 1703, 11753, 2721, 77685, 15910, 331, 2794, 33531, 330, 11847, 11851,
        17608, 43743, 76288, 77810, 4533, 113978, 80748, 1589, 127349, 115677, 2161, 236,
        13853, 48795, 12104, 2686, 1518, 64330, 57682,
    ];
}

// Step 3 TVIDs outside the installed TOP500 input roster at the pinned readback.
function v2_published_step3_telegram_monitor_ids_20261210(): array
{
    return [
        229, 560, 562, 571, 590, 622, 671, 680, 731, 734,
        738, 740, 783, 793, 810, 1590, 1598, 1635, 1670, 1675,
        1998, 2032, 2045, 2063, 2244, 2412, 2413, 2414, 2423, 2434,
        2447, 2484, 2507, 2625, 2634, 2666, 2672, 2693, 2805, 2846,
        2856, 2932, 2997, 3027, 3034, 4056, 4313, 4317, 4369, 4372,
        4394, 4454, 4514, 4960, 7470, 7838, 7871, 7988, 7990, 8005,
        8007, 8017, 8078, 8162, 8220, 8876, 8892, 8934, 8953, 8978,
        9228, 11401, 11748, 11755, 11758, 11760, 11761, 11767, 11796, 11829,
        12141, 12143, 12189, 13841, 15758, 15788, 15794, 15859, 15916, 17368,
        17569, 20969, 22664, 23199, 23253, 23760, 24925, 26061, 26062, 28564,
        32213, 32230, 32354, 32571, 33306, 34556, 35165, 37931, 37932, 37936,
        37940, 39191, 40908, 42552, 43513, 43537, 43657, 43789, 44420, 44432,
        44480, 45152, 45573, 45674, 45728, 47026, 47466, 47496, 49251, 50644,
        52102, 52217, 52872, 54252, 54732, 55550, 55569, 56063, 57086, 57326,
        57332, 57631, 57680, 57721, 58095, 58474, 58538, 58676, 60132, 61633,
        62503, 62816, 62819, 63684, 63690, 64066, 64555, 64582, 64632, 64753,
        65249, 65251, 66289, 66523, 66525, 66558, 66561, 66637, 67096, 67243,
        67402, 68025, 68217, 68218, 69077, 69846, 70031, 70572, 71248, 71256,
        72203, 74122, 74239, 77986, 78714, 78860, 79076, 79499, 80074, 80757,
        80894, 81379, 83124, 83646, 100315, 102203, 103130, 103222, 103281, 103396,
        104497, 108039, 109849, 109852, 111554, 111709, 112365, 112751, 113788, 115740,
        116719, 116721, 116764, 116893, 118530, 125787, 126102, 126329, 126441, 126756,
        128156, 128515, 129510, 132315, 132999, 142309, 151010,
    ];
}

function v2_all_hotel_monitor_input_ids(?AnyTourAnexSearchMappingRegistry $registry = null): array
{
    return array_values(array_unique(array_merge(
        v2_collection_priority_hotel_ids($registry),
        v2_sites_hotel_monitor_ids_20261111(),
        v2_published_expansion20_monitor_ids_20261116(),
        v2_published_expansion32_monitor_ids_20261116(),
        v2_published_expansion217_monitor_ids_20261117(),
        v2_published_expansion123_monitor_ids_20261118(),
        v2_published_expansion55_monitor_ids_20261121(),
        v2_published_step3_telegram_monitor_ids_20261210(),
    )));
}

/** Keep every base and previously admitted cohort target intact. */
function v2_append_published_hotel_monthly_plan(array $plan, array $hotels, array $departures, string $today, int $months, int $departureId, bool $includeSitesRoster = false): array
{
    $seen=[];
    foreach($plan['targets'] as $target) $seen=array_merge($seen,$target['hotel_ids']);
    $seen=array_values(array_unique($seen));
    $cohorts=[
        'accepted_typed_15'=>array_column(v2_published_hotel_monitor_bindings(),'local_tv_id'),
        'accepted_native_29'=>array_column(v2_published_native_hotel_monitor_bindings(),'local_tv_id'),
        'publication_stock_20261102_29'=>array_column(v2_publication_stock_monitor_bindings_20261102(),'local_tv_id'),
        'publication_stock_20261102b_12'=>array_column(v2_publication_stock_monitor_bindings_20261102b(),'local_tv_id'),
        'publication_stock_20261102c_9'=>array_column(v2_publication_stock_monitor_bindings_20261102c(),'local_tv_id'),
        'publication_stock_20261103_4'=>array_column(v2_publication_stock_monitor_bindings_20261103(),'local_tv_id'),
        'publication_stock_20261103b_18'=>array_column(v2_publication_stock_monitor_bindings_20261103b(),'local_tv_id'),
        'legacy_publication_20261103_6'=>array_column(v2_legacy_publication_monitor_bindings_20261103(),'local_tv_id'),
        'publication_stock_20261103c_6'=>array_column(v2_publication_stock_monitor_bindings_20261103c(),'local_tv_id'),
        'publication_stock_20261103d_1'=>array_column(v2_publication_stock_monitor_bindings_20261103d(),'local_tv_id'),
        'publication_stock_20261103e_1'=>array_column(v2_publication_stock_monitor_bindings_20261103e(),'local_tv_id'),
        'publication_stock_20261103f_2'=>array_column(v2_publication_stock_monitor_bindings_20261103f(),'local_tv_id'),
        'publication_stock_20261103g_1'=>array_column(v2_publication_stock_monitor_bindings_20261103g(),'local_tv_id'),
        'publication_stock_20261103h_4'=>array_column(v2_publication_stock_monitor_bindings_20261103h(),'local_tv_id'),
        'publication_stock_20261103i_2'=>array_column(v2_publication_stock_monitor_bindings_20261103i(),'local_tv_id'),
        'publication_stock_20261103j_1'=>array_column(v2_publication_stock_monitor_bindings_20261103j(),'local_tv_id'),
        'publication_stock_20261103k_4'=>array_column(v2_publication_stock_monitor_bindings_20261103k(),'local_tv_id'),
        'publication_stock_20261103l_3'=>array_column(v2_publication_stock_monitor_bindings_20261103l(),'local_tv_id'),
        'publication_stock_20261103m_3'=>array_column(v2_publication_stock_monitor_bindings_20261103m(),'local_tv_id'),
        'publication_stock_20261103n_4'=>array_column(v2_publication_stock_monitor_bindings_20261103n(),'local_tv_id'),
        'publication_stock_20261103o_2'=>array_column(v2_publication_stock_monitor_bindings_20261103o(),'local_tv_id'),
        'publication_stock_20261103p_4'=>array_column(v2_publication_stock_monitor_bindings_20261103p(),'local_tv_id'),
        'publication_stock_20261103q_5'=>array_column(v2_publication_stock_monitor_bindings_20261103q(),'local_tv_id'),
        'publication_stock_20261104_2'=>array_column(v2_publication_stock_monitor_bindings_20261104(),'local_tv_id'),
        'publication_stock_20261104b_4'=>array_column(v2_publication_stock_monitor_bindings_20261104b(),'local_tv_id'),
        'publication_stock_20261104c_6'=>array_column(v2_publication_stock_monitor_bindings_20261104c(),'local_tv_id'),
        'publication_stock_20261104d_1'=>array_column(v2_publication_stock_monitor_bindings_20261104d(),'local_tv_id'),
        'publication_stock_20261104e_2'=>array_column(v2_publication_stock_monitor_bindings_20261104e(),'local_tv_id'),
        'publication_stock_20261105_1'=>array_column(v2_publication_stock_monitor_bindings_20261105(),'local_tv_id'),
        'publication_stock_20261105b_1'=>array_column(v2_publication_stock_monitor_bindings_20261105b(),'local_tv_id'),
    ];
    if($includeSitesRoster)$cohorts['sites_registry217_20261111']=v2_sites_hotel_monitor_ids_20261111();
    if($includeSitesRoster)$cohorts['published_expansion20_20261116']=v2_published_expansion20_monitor_ids_20261116();
    if($includeSitesRoster)$cohorts['published_expansion32_20261116']=v2_published_expansion32_monitor_ids_20261116();
    if($includeSitesRoster)$cohorts['published_expansion217_20261117']=v2_published_expansion217_monitor_ids_20261117();
    if($includeSitesRoster)$cohorts['published_expansion123_20261118']=v2_published_expansion123_monitor_ids_20261118();
    if($includeSitesRoster)$cohorts['published_expansion55_20261121']=v2_published_expansion55_monitor_ids_20261121();
    if($includeSitesRoster)$cohorts['published_step3_telegram_20261210']=v2_published_step3_telegram_monitor_ids_20261210();
    $keys=array_fill_keys(array_column($plan['targets'],'target_key'),true);
    $summary=['requested'=>0,'searchable'=>0,'state'=>'awaiting_catalog_or_route','hotel_ids'=>[],'cohorts'=>[]];
    foreach($cohorts as $cohort=>$ids){
        $additional=array_values(array_diff(array_unique($ids),$seen));
        $seen=array_merge($seen,$additional);
        if($additional===[])continue;
        $summary['requested']+=count($additional);
        $summary['hotel_ids']=array_merge($summary['hotel_ids'],$additional);
        try {
            // Separate planning deliberately preserves every older cohort hash.
            $extra=v2_top500_monthly_plan($additional,$hotels,$departures,$today,$months,$departureId);
        } catch(RuntimeException $e) {
            if($e->getMessage()!=='no priority hotels have both a factual active catalog mapping and an active departure route')throw $e;
            $summary['cohorts'][$cohort]=['requested'=>count($additional),'searchable'=>0,'state'=>'awaiting_catalog_or_route'];
            continue;
        }
        foreach($extra['targets'] as $target){
            if(isset($keys[$target['target_key']]))throw new RuntimeException('published hotel target collides with existing target');
            $keys[$target['target_key']]=true;
            $plan['targets'][]=$target;
        }
        foreach(['source_hotel_count','catalog_hotel_count','hotel_count','unavailable_count','missing_catalog_count','no_departure_count'] as $key)$plan[$key]+=$extra[$key];
        foreach(['missing_catalog_ids','no_departure_hotels'] as $key)$plan[$key]=array_merge($plan[$key],$extra[$key]);
        $plan['max_batch_size']=max($plan['max_batch_size'],$extra['max_batch_size']);
        $summary['searchable']+=$extra['hotel_count'];
        $summary['cohorts'][$cohort]=['requested'=>count($additional),'searchable'=>$extra['hotel_count'],'state'=>'included_in_existing_collector'];
    }
    if($summary['requested']===0)return $plan;
    $plan['batch_count']=count($plan['targets']);
    if($summary['searchable']>0)$summary['state']=$summary['searchable']===$summary['requested']?'included_in_existing_collector':'partially_awaiting_catalog_or_route';
    $plan['published_hotels']=$summary;
    return $plan;
}
