<?php
/** In-memory PDO doubles only. No connection, grants or schema changes. */
declare(strict_types=1);
require_once __DIR__.'/../scripts/catalog/anytour_ananea_guards.php';

final class AnaneaMetadataStatement extends PDOStatement
{
    public function __construct(private Closure $answer) {}
    private array $rows=[];
    public function execute(?array $params=null): bool
    {
        $this->rows=($this->answer)($params??[]);
        return true;
    }
    public function fetchAll(int $mode=PDO::FETCH_DEFAULT,mixed ...$args): array
    {
        return $this->rows;
    }
}

final class AnaneaMetadata extends PDO
{
    public const TARGETS=['anytour_hotel_sources','anytour_hotels','local_tv_hotels','local_tv_legacy_links'];
    public array $binding=['db_name'=>'private_fixture','principal'=>'app@localhost','active_role'=>'NONE',
        'server_version'=>'8.0.40','lower_case_names'=>0];
    public bool $transaction=true;
    public int $partial=0;
    public bool $global=false;
    public bool $trigger=false;
    public bool $drift=false;
    public array $patterns=[];
    public array $direct=[];
    public array $existing=self::TARGETS;
    public int $inspected=0;
    public function __construct() {}
    public function copy(): self
    {
        $db=new self();
        foreach (get_object_vars($this) as $key=>$v) $db->$key=$v;
        return $db;
    }
    public function inTransaction(): bool { return $this->transaction; }
    public function getAttribute(int $attribute): mixed
    {
        return match ($attribute) {
            PDO::ATTR_DRIVER_NAME=>'mysql',
            PDO::ATTR_ERRMODE=>PDO::ERRMODE_EXCEPTION
        };
    }
    public function prepare(string $query,array $options=[]): PDOStatement|false
    {
        if (!str_starts_with($query,'SELECT ')) throw new LogicException('Unexpected SQL');
        return new AnaneaMetadataStatement(function(array $args)use($query): array {
            if (substr_count($query,'?')!==count($args)) throw new LogicException('Parameter count');
            if (str_contains($query,'CURRENT_USER()')) return [$this->binding];
            if (str_contains($query,'@@global.partial_revokes')) return [['partial_mode'=>$this->partial]];
            if (str_contains($query,'PRIVILEGES') && array_shift($args)!=="'app'@'localhost'") {
                throw new LogicException('Wrong principal');
            }
            if (str_contains($query,'USER_PRIVILEGES')) return $this->global?[['granted'=>1]]:[];
            if (str_contains($query,'SCHEMA_PRIVILEGES')) return $this->patterns;
            if (str_contains($query,'TABLE_PRIVILEGES')) return array_map(
                static fn($name)=>['target_name'=>$name],array_values(array_intersect($args,$this->direct)));
            if (str_contains($query,'information_schema.TABLES')) return array_map(
                static fn($name)=>['target_name'=>$name],array_values(array_intersect($args,$this->existing)));
            if (str_contains($query,'information_schema.TRIGGERS')) {
                ++$this->inspected;
                if ($this->drift) $this->patterns=[];
                return $this->trigger?[['present'=>1]]:[];
            }
            throw new LogicException('Unknown SQL');
        });
    }
}

function ananeaGuardCase(AnaneaMetadata $db,bool $allowed,array $targets=AnaneaMetadata::TARGETS): void
{
    $passed=false;
    try {
        AnyTourAnaneaGuards::noTriggers($db,$targets);
        $passed=true;
    } catch (RuntimeException $e) {
        if ($e->getMessage()!=='ANANEA_TRIGGER_GUARD' || $e->getPrevious()!==null) {
            throw new RuntimeException('Unsafe guard error');
        }
    }
    if ($passed!==$allowed || ($passed && $db->inspected!==1)) throw new RuntimeException('Wrong visibility result');
}

$empty=new AnaneaMetadata();
ananeaGuardCase($empty,false);
if ($empty->inspected!==0) throw new RuntimeException('Filtered metadata was trusted');
$schema=$empty->copy();
$schema->patterns=[['db_pattern'=>'private\_fixture','grant_type'=>'TRIGGER']];
ananeaGuardCase($schema->copy(),true);
ananeaGuardCase($schema->copy(),true,['local_tv_legacy_links']);
ananeaGuardCase($schema->copy(),true,['local_tv_hotels','anytour_hotels','anytour_hotel_sources']);
foreach ([[],['catalog_hotels'],['local_tv_hotels','local_tv_hotels'],['anytour_hotels',null]] as $bad) {
    ananeaGuardCase($schema->copy(),false,$bad);
}
foreach (['private_fixture','private\_fixtur_'] as $pattern) {
    $probe=$schema->copy();
    $probe->patterns[0]['db_pattern']=$pattern;
    ananeaGuardCase($probe,true);
    $probe->patterns[]=['db_pattern'=>'private\_fixture','grant_type'=>'SELECT'];
    ananeaGuardCase($probe,false);
}
foreach (['private\_fixture%','bad\q','private\_other'] as $pattern) {
    $probe=$schema->copy();
    $probe->patterns[0]['db_pattern']=$pattern;
    ananeaGuardCase($probe,false);
}
$probe=$schema->copy();
$probe->patterns[]=['db_pattern'=>'private%','grant_type'=>'SELECT'];
ananeaGuardCase($probe,false);
$probe=$schema->copy();
$probe->patterns[0]['grant_type']='SELECT';
ananeaGuardCase($probe,false);
foreach (['transaction'=>false,'trigger'=>true,'drift'=>true,'partial'=>1,'existing'=>['anytour_hotels']] as $key=>$v) {
    $probe=$schema->copy();
    $probe->$key=$v;
    ananeaGuardCase($probe,false);
}
foreach (['active_role'=>'role','lower_case_names'=>1,'principal'=>'unparseable'] as $key=>$v) {
    $probe=$schema->copy();
    $probe->binding[$key]=$v;
    ananeaGuardCase($probe,false);
}
$probe=$empty->copy();
$probe->direct=['anytour_hotels'];
ananeaGuardCase($probe->copy(),false);
ananeaGuardCase($probe->copy(),true,['anytour_hotels']);
$probe->direct=AnaneaMetadata::TARGETS;
ananeaGuardCase($probe->copy(),true);
$probe=$empty->copy();
$probe->global=true;
ananeaGuardCase($probe->copy(),true);
$probe->binding['server_version']='11.4.6-MariaDB';
$probe->binding['active_role']=null;
ananeaGuardCase($probe->copy(),true);
$probe->trigger=true;
ananeaGuardCase($probe,false);
echo "ANANEA_GUARDS_OK\n";
