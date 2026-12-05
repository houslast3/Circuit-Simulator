<?php
/* CircuitoLab — API PHP (SQLite ou MySQL/MariaDB).
   Contas, sessões, projetos na nuvem, chaves de IA e administração.

   Local:  php -S 127.0.0.1:8000 serve.php   (ou serve.bat)
   Hospedagem compartilhada (InfinityFree e similares):
     - funciona sem config.php (SQLite em api/data) ou com api/config.php (MySQL);
     - diagnóstico: /api/index.php?action=diag
     - se o servidor desativar iconv/mbstring, a API usa alternativas internas.
*/
declare(strict_types=1);

@ini_set('display_errors', '0');
@ini_set('log_errors', '1');
error_reporting(E_ALL);

const APP_NAME = 'CircuitoLab';
const API_REV = 2;
const TOKEN_DAYS = 30;
const DATA_HTACCESS = "<IfModule mod_authz_core.c>\n  Require all denied\n</IfModule>\n<IfModule !mod_authz_core.c>\n  Order allow,deny\n  Deny from all\n</IfModule>\n";

/* ------------------------------------------------------------- configuração */
function config(): array {
  static $cfg = null;
  if (is_array($cfg)) return $cfg;
  $cfg = [
    'driver' => 'sqlite',
    'sqlite' => '',
    'data_dir' => '',
    'mysql' => ['host' => '', 'name' => '', 'user' => '', 'pass' => '', 'port' => 3306, 'charset' => 'utf8mb4'],
    'admin_password' => '1234',
  ];
  $file = __DIR__ . '/config.php';
  if (is_file($file)) {
    try {
      $user = include $file;
      if (is_array($user)) {
        foreach ($user as $k => $v) {
          if ($k === 'mysql' && is_array($v)) $cfg['mysql'] = array_merge($cfg['mysql'], $v);
          else if ($k !== 'mysql') $cfg[$k] = $v;
        }
      }
    } catch (Throwable $e) {
      error_log('[CircuitoLab config] ' . $e->getMessage());
    }
  }
  return $cfg;
}

function driverName(): string {
  $cfg = config();
  return strtolower(trim((string)($cfg['driver'] ?? 'sqlite'))) === 'mysql' ? 'mysql' : 'sqlite';
}

function isAbsolutePath(string $path): bool {
  return (bool)preg_match('#^([A-Za-z]:[\\\\/]|/|\\\\\\\\)#', $path);
}

function sqlitePath(?array $cfg = null): string {
  if ($cfg === null) $cfg = config();
  $file = trim((string)(getenv('CIRCUITOLAB_DB') ?: ''));
  if ($file === '') $file = trim((string)($cfg['sqlite'] ?? ''));
  if ($file === '') {
    $dir = trim((string)($cfg['data_dir'] ?? ''));
    if ($dir === '') $dir = __DIR__ . '/data';
    else if (!isAbsolutePath($dir)) $dir = __DIR__ . '/' . ltrim($dir, '/\\');
    $file = rtrim($dir, '/\\') . '/circuitolab.sqlite';
  } else if (!isAbsolutePath($file)) {
    $file = __DIR__ . '/' . ltrim($file, '/\\');
  }
  return $file;
}

function relPath(string $path): string {
  $base = rtrim(str_replace('\\', '/', __DIR__), '/') . '/';
  $p = str_replace('\\', '/', $path);
  return strpos($p, $base) === 0 ? substr($p, strlen($base)) : $p;
}

/* Cria a proteção do banco caso a pasta seja nova (Apache lê o .htaccess). */
function protectDataDir(string $dir): void {
  try {
    $ht = rtrim($dir, '/\\') . '/.htaccess';
    if (!is_file($ht)) @file_put_contents($ht, DATA_HTACCESS);
    $idx = rtrim($dir, '/\\') . '/index.html';
    if (!is_file($idx)) @file_put_contents($idx, '<!doctype html><meta charset="utf-8"><title>403</title>');
  } catch (Throwable $e) { /* silencioso */ }
}

/* --------------------------------------------------------------- conexão */
function dbSqlite(array $cfg): PDO {
  if (!extension_loaded('pdo_sqlite')) {
    throw new RuntimeException('A extensão pdo_sqlite não está disponível. Ative o driver "mysql" em api/config.php.');
  }
  $file = sqlitePath($cfg);
  $dir = dirname($file);
  if (!is_dir($dir) && !@mkdir($dir, 0775, true) && !is_dir($dir)) {
    throw new RuntimeException('Não foi possível criar a pasta do banco (' . $dir . '). Ajuste "data_dir" em api/config.php.');
  }
  if (!is_writable($dir)) @chmod($dir, 0775);
  if (!is_writable($dir)) {
    throw new RuntimeException('A pasta do banco não tem permissão de escrita (' . $dir . '). Use chmod 775 em api/data ou configure o MySQL em api/config.php.');
  }
  protectDataDir($dir);
  if (!is_file($file)) {
    $h = @fopen($file, 'c');
    if ($h === false) throw new RuntimeException('Não foi possível criar ' . basename($file) . '. Verifique as permissões de api/data ou configure o MySQL em api/config.php.');
    fclose($h);
  }
  if (!is_writable($file)) @chmod($file, 0664);
  if (!is_writable($file)) {
    throw new RuntimeException('O banco ' . basename($file) . ' está sem permissão de escrita. Use chmod 664 nele ou configure o MySQL em api/config.php.');
  }
  try {
    $pdo = new PDO('sqlite:' . $file, null, null, [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
      PDO::ATTR_TIMEOUT => 8,
    ]);
  } catch (PDOException $e) {
    throw new RuntimeException('Não foi possível abrir o SQLite ' . basename($file) . ': ' . $e->getMessage(), 0, $e);
  }
  /* WAL é mais rápido, mas alguns planos compartilhados não permitem.
     Se falhar, seguimos no modo padrão (DELETE) sem quebrar nada. */
  try { $pdo->exec('PRAGMA journal_mode=WAL'); }
  catch (Throwable $e) { try { $pdo->exec('PRAGMA journal_mode=DELETE'); } catch (Throwable $e2) { /* ignore */ } }
  try { $pdo->exec('PRAGMA foreign_keys=ON'); } catch (Throwable $e) { /* ignore */ }
  try { $pdo->exec('PRAGMA busy_timeout=8000'); } catch (Throwable $e) { /* ignore */ }
  return $pdo;
}

function dbMysql(array $cfg): PDO {
  if (!extension_loaded('pdo_mysql')) {
    throw new RuntimeException('A extensão pdo_mysql não está disponível nesta hospedagem.');
  }
  $m = is_array($cfg['mysql'] ?? null) ? $cfg['mysql'] : [];
  $host = trim((string)($m['host'] ?? ''));
  $name = trim((string)($m['name'] ?? ''));
  $user = trim((string)($m['user'] ?? ''));
  if ($host === '' || $name === '' || $user === '') {
    throw new RuntimeException('Configure host, name e user do MySQL em api/config.php (o host do InfinityFree não é localhost).');
  }
  $charset = preg_replace('/[^a-zA-Z0-9_]/', '', (string)($m['charset'] ?? 'utf8mb4')) ?: 'utf8mb4';
  $dsn = 'mysql:host=' . $host . ';port=' . ((int)($m['port'] ?? 3306)) . ';dbname=' . $name . ';charset=' . $charset;
  try {
    $pdo = new PDO($dsn, $user, (string)($m['pass'] ?? ''), [
      PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
      PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
      PDO::ATTR_TIMEOUT => 8,
    ]);
  } catch (PDOException $e) {
    throw new RuntimeException('Não foi possível conectar ao MySQL (' . $host . '/' . $name . '): ' . $e->getMessage(), 0, $e);
  }
  return $pdo;
}

function db(): PDO {
  static $pdo = null;
  if ($pdo instanceof PDO) return $pdo;
  $cfg = config();
  $new = driverName() === 'mysql' ? dbMysql($cfg) : dbSqlite($cfg);
  schema($new);
  $pdo = $new;
  return $pdo;
}

function dbDriver(PDO $pdo): string {
  try { return strtolower((string)$pdo->getAttribute(PDO::ATTR_DRIVER_NAME)); }
  catch (Throwable $e) { return 'sqlite'; }
}

function dbHint(Throwable $e): string {
  $msg = $e->getMessage();
  if (preg_match('/unable to open database|readonly|read-only|permission|denied|not writable|sem permiss/i', $msg)) {
    return 'O banco está sem permissão de escrita. No InfinityFree ajuste a pasta api/data para 755/775 (e o arquivo .sqlite para 644/664) ou use o MySQL em api/config.php.';
  }
  if (preg_match('/could not find driver|pdo_sqlite|pdo_mysql/i', $msg)) {
    return 'A extensão de banco necessária não está ativa nesta hospedagem: ' . $msg;
  }
  if (preg_match('/mysql|sqlstate|access denied|unknown database/i', $msg)) {
    return 'Falha no MySQL. Confira host, nome do banco, usuário e senha em api/config.php. Detalhe: ' . $msg;
  }
  return $msg;
}

/* ---------------------------------------------------------------- esquema */
function schema(PDO $pdo): void {
  $my = dbDriver($pdo) === 'mysql';
  $id = $my ? 'BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY' : 'INTEGER PRIMARY KEY AUTOINCREMENT';
  $pk = $my ? 'VARCHAR(80) NOT NULL PRIMARY KEY' : 'TEXT PRIMARY KEY';
  $v40 = $my ? 'VARCHAR(40)' : 'TEXT';
  $v64 = $my ? 'VARCHAR(64)' : 'TEXT';
  $v80 = $my ? 'VARCHAR(80)' : 'TEXT';
  $v190 = $my ? 'VARCHAR(190)' : 'TEXT';
  $v300 = $my ? 'VARCHAR(300)' : 'TEXT';
  $text = $my ? 'MEDIUMTEXT' : 'TEXT';
  $big = $my ? 'BIGINT' : 'INTEGER';
  $int = $my ? 'INT' : 'INTEGER';
  $bool = $my ? 'TINYINT' : 'INTEGER';

  $pdo->exec('CREATE TABLE IF NOT EXISTS users (
    id ' . $id . ',
    email ' . $v190 . ' NOT NULL UNIQUE,
    name ' . $v80 . " NOT NULL DEFAULT '',
    pass_hash VARCHAR(255) NOT NULL,
    created $big NOT NULL,
    last_login $big NOT NULL DEFAULT 0,
    logins $int NOT NULL DEFAULT 0,
    mode $v40 NOT NULL DEFAULT 'simplified'
  )");

  $pdo->exec('CREATE TABLE IF NOT EXISTS auth_tokens (
    token VARCHAR(80) NOT NULL PRIMARY KEY,
    user_id ' . $big . ' NULL,
    email ' . $v190 . " NOT NULL,
    role $v40 NOT NULL DEFAULT 'user',
    client $v80 NOT NULL DEFAULT '',
    created $big NOT NULL,
    last $big NOT NULL
  )");

  $pdo->exec('CREATE TABLE IF NOT EXISTS projects (
    id ' . $pk . ',
    user_id ' . $big . ' NOT NULL,
    email ' . $v190 . ' NOT NULL,
    name ' . $v190 . ' NOT NULL,
    data ' . $text . ' NOT NULL,
    parts ' . $int . ' NOT NULL DEFAULT 0,
    nets ' . $int . ' NOT NULL DEFAULT 0,
    robots ' . $int . ' NOT NULL DEFAULT 0,
    created ' . $big . ' NOT NULL,
    updated ' . $big . ' NOT NULL
  )');

  $pdo->exec('CREATE TABLE IF NOT EXISTS api_keys (
    user_id ' . $big . " NOT NULL,
    email $v190 NOT NULL,
    provider $v40 NOT NULL,
    `key` $text NOT NULL,
    updated $big NOT NULL,
    PRIMARY KEY (user_id, provider)
  )");

  $pdo->exec('CREATE TABLE IF NOT EXISTS settings (
    k VARCHAR(80) NOT NULL PRIMARY KEY,
    v ' . $text . ' NOT NULL,
    updated ' . $big . ' NOT NULL
  )');

  $pdo->exec('CREATE TABLE IF NOT EXISTS events (
    id ' . $id . ",
    email $v190 NOT NULL DEFAULT '',
    kind $v40 NOT NULL,
    detail $v300 NOT NULL DEFAULT '',
    ip $v64 NOT NULL DEFAULT '',
    t $big NOT NULL
  )");

  $pdo->exec('CREATE TABLE IF NOT EXISTS visits (
    id ' . $id . ",
    email $v190 NOT NULL,
    client $v80 NOT NULL,
    mode $v40 NOT NULL DEFAULT 'simplified',
    ip $v64 NOT NULL DEFAULT '',
    ua $v300 NOT NULL DEFAULT '',
    screen $v64 NOT NULL DEFAULT '',
    lang $v40 NOT NULL DEFAULT '',
    first $big NOT NULL,
    last $big NOT NULL,
    seconds $big NOT NULL DEFAULT 0,
    open $bool NOT NULL DEFAULT 1,
    active $bool NOT NULL DEFAULT 1
  )");

  $indexes = [
    'CREATE INDEX idx_projects_user ON projects(user_id, updated)',
    'CREATE INDEX idx_visits_email ON visits(email, last)'
  ];
  foreach ($indexes as $q) {
    try {
      if (!$my) $q = str_replace('CREATE INDEX ', 'CREATE INDEX IF NOT EXISTS ', $q);
      $pdo->exec($q);
    } catch (Throwable $e) { /* índice já existe */ }
  }

  $row = $pdo->query("SELECT v FROM settings WHERE k = 'admin_pass_hash'")->fetch();
  if (!$row) {
    $cfg = config();
    $pass = (string)($cfg['admin_password'] ?? '1234');
    if ($pass === '') $pass = '1234';
    try {
      $pdo->prepare('INSERT INTO settings(k, v, updated) VALUES(?, ?, ?)')
        ->execute(['admin_pass_hash', password_hash($pass, PASSWORD_DEFAULT), time()]);
    } catch (Throwable $e) { /* outra requisição criou primeiro */ }
  }
}

/* ----------------------------------------------------------------- saída */
function jout(array $data, int $status = 200): void {
  while (ob_get_level() > 0) { @ob_end_clean(); }
  http_response_code($status);
  header('Content-Type: application/json; charset=utf-8');
  header('Cache-Control: no-store');
  header('X-Content-Type-Options: nosniff');
  echo json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
  exit;
}

function fail(string $msg, int $status = 400, array $extra = []): void {
  jout(array_merge(['ok' => false, 'error' => $msg], $extra), $status);
}

function body(): array {
  $raw = file_get_contents('php://input');
  if ($raw === false || trim($raw) === '') return $_POST ?: [];
  $j = json_decode($raw, true);
  if (is_array($j)) return $j;
  parse_str($raw, $out);
  return is_array($out) ? $out : [];
}

function now(): int { return time(); }

function clientIp(): string {
  foreach (['HTTP_X_FORWARDED_FOR', 'HTTP_CLIENT_IP', 'REMOTE_ADDR'] as $k) {
    if (!empty($_SERVER[$k])) {
      $v = explode(',', (string)$_SERVER[$k])[0];
      return substr(trim($v), 0, 64);
    }
  }
  return '';
}

function normEmail(string $email): string {
  $e = trim($email);
  return function_exists('mb_strtolower') ? mb_strtolower($e) : strtolower($e);
}

function validEmail(string $email): bool {
  return (bool)preg_match('/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/', $email);
}

/* O token pode chegar por Authorization, X-Auth-Token, corpo JSON ou ?token=.
   Hospedagens CGI às vezes escondem o Authorization; por isso os fallbacks. */
function bearer(): string {
  $h = (string)($_SERVER['HTTP_AUTHORIZATION'] ?? '');
  if ($h === '') $h = (string)($_SERVER['REDIRECT_HTTP_AUTHORIZATION'] ?? '');
  if ($h === '') $h = (string)($_SERVER['HTTP_X_AUTH_TOKEN'] ?? '');
  if ($h === '' && function_exists('getallheaders')) {
    foreach (getallheaders() as $k => $v) {
      if (strcasecmp((string)$k, 'Authorization') === 0 || strcasecmp((string)$k, 'X-Auth-Token') === 0) { $h = (string)$v; break; }
    }
  }
  if (preg_match('/Bearer\s+(.+)/i', $h, $m)) return trim($m[1]);
  if ($h !== '' && !preg_match('/\s/', $h)) return trim($h);
  $in = isset($GLOBALS['cl_in']) && is_array($GLOBALS['cl_in']) ? $GLOBALS['cl_in'] : [];
  if (!empty($in['token']) && is_string($in['token'])) return trim($in['token']);
  return trim((string)($_GET['token'] ?? ''));
}

function auth(): array {
  $token = bearer();
  if ($token === '') fail('Sessão necessária. Entre na sua conta.', 401);
  $pdo = db();
  $st = $pdo->prepare('SELECT * FROM auth_tokens WHERE token = ? LIMIT 1');
  $st->execute([$token]);
  $row = $st->fetch();
  if (!$row) fail('Sessão expirada. Entre novamente.', 401);
  if ((int)$row['last'] < now() - TOKEN_DAYS * 86400) {
    $pdo->prepare('DELETE FROM auth_tokens WHERE token = ?')->execute([$token]);
    fail('Sessão expirada. Entre novamente.', 401);
  }
  $pdo->prepare('UPDATE auth_tokens SET last = ? WHERE token = ?')->execute([now(), $token]);
  return $row;
}

function adminAuth(): array {
  $a = auth();
  if (($a['role'] ?? '') !== 'admin') fail('Apenas o administrador pode fazer isso.', 403);
  return $a;
}

function newToken(array $user, string $role = 'user', string $client = ''): string {
  $token = bin2hex(random_bytes(32));
  $pdo = db();
  $pdo->prepare('INSERT INTO auth_tokens(token, user_id, email, role, client, created, last) VALUES(?,?,?,?,?,?,?)')
    ->execute([$token, $user['id'] ?? null, $user['email'], $role, substr($client, 0, 80), now(), now()]);
  return $token;
}

function userOut(array $u): array {
  return [
    'id' => (int)$u['id'], 'email' => $u['email'], 'name' => $u['name'] ?? '',
    'created' => (int)$u['created'], 'last_login' => (int)($u['last_login'] ?? 0),
    'logins' => (int)($u['logins'] ?? 0), 'mode' => $u['mode'] ?? 'simplified'
  ];
}

function logEvent(string $email, string $kind, string $detail = ''): void {
  try {
    db()->prepare('INSERT INTO events(email, kind, detail, ip, t) VALUES(?,?,?,?,?)')
      ->execute([$email, $kind, $detail, clientIp(), now()]);
  } catch (Throwable $e) { /* silencioso */ }
}

function visitUpsert(string $email, array $in): array {
  $pdo = db();
  $client = substr(trim((string)($in['client'] ?? '')), 0, 80);
  if ($client === '') $client = 'web-' . substr(sha1($email . clientIp() . ($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 16);
  $mode = substr((string)($in['mode'] ?? 'simplified'), 0, 40);
  $seconds = max(0, (int)($in['seconds'] ?? 0));
  $st = $pdo->prepare('SELECT * FROM visits WHERE email = ? AND client = ? AND open = 1 ORDER BY last DESC LIMIT 1');
  $st->execute([$email, $client]);
  $row = $st->fetch();
  if ($row) {
    $pdo->prepare('UPDATE visits SET last = ?, mode = ?, seconds = ?, active = 1, open = 1 WHERE id = ?')
      ->execute([now(), $mode, max((int)($row['seconds'] ?? 0), $seconds), $row['id']]);
    return ['id' => (int)$row['id'], 'client' => $client];
  }
  $pdo->prepare('INSERT INTO visits(email, client, mode, ip, ua, screen, lang, first, last, seconds, open, active) VALUES(?,?,?,?,?,?,?,?,?,?,1,1)')
    ->execute([
      $email, $client, $mode, clientIp(),
      substr((string)($in['ua'] ?? ($_SERVER['HTTP_USER_AGENT'] ?? '')), 0, 300),
      substr((string)($in['screen'] ?? ''), 0, 40),
      substr((string)($in['lang'] ?? ''), 0, 40),
      now(), now(), $seconds
    ]);
  return ['id' => (int)$pdo->lastInsertId(), 'client' => $client];
}

function projectMeta(array $p, bool $withData = false): array {
  $out = [
    'id' => $p['id'], 'name' => $p['name'], 'parts' => (int)$p['parts'],
    'nets' => (int)$p['nets'], 'robots' => (int)$p['robots'],
    'createdAt' => gmdate('c', (int)$p['created']), 'updatedAt' => gmdate('c', (int)$p['updated']),
    '_ts' => (int)$p['updated'], 'email' => $p['email'] ?? null
  ];
  if ($withData) {
    // payload preserva o JSON original (objetos vazios não viram listas).
    $out['payload'] = (string)$p['data'];
    $d = json_decode((string)$p['data'], true);
    if (is_array($d)) $out = array_merge($d, $out);
  }
  return $out;
}

/* Transliteração sem depender de iconv (desativado no InfinityFree). */
function asciiFold(string $s): string {
  if ($s === '') return '';
  static $map = [
    'á' => 'a', 'à' => 'a', 'â' => 'a', 'ã' => 'a', 'ä' => 'a', 'å' => 'a', 'ª' => 'a',
    'é' => 'e', 'è' => 'e', 'ê' => 'e', 'ë' => 'e',
    'í' => 'i', 'ì' => 'i', 'î' => 'i', 'ï' => 'i',
    'ó' => 'o', 'ò' => 'o', 'ô' => 'o', 'õ' => 'o', 'ö' => 'o', 'º' => 'o',
    'ú' => 'u', 'ù' => 'u', 'û' => 'u', 'ü' => 'u',
    'ç' => 'c', 'ñ' => 'n', 'ý' => 'y', 'ÿ' => 'y',
    'Á' => 'A', 'À' => 'A', 'Â' => 'A', 'Ã' => 'A', 'Ä' => 'A', 'Å' => 'A',
    'É' => 'E', 'È' => 'E', 'Ê' => 'E', 'Ë' => 'E',
    'Í' => 'I', 'Ì' => 'I', 'Î' => 'I', 'Ï' => 'I',
    'Ó' => 'O', 'Ò' => 'O', 'Ô' => 'O', 'Õ' => 'O', 'Ö' => 'O',
    'Ú' => 'U', 'Ù' => 'U', 'Û' => 'U', 'Ü' => 'U',
    'Ç' => 'C', 'Ñ' => 'N', 'Ý' => 'Y'
  ];
  // O mapa cobre o português sem depender de iconv (desativado no InfinityFree).
  $out = strtr($s, $map);
  $out = preg_replace('/[\x{0300}-\x{036F}]/u', '', $out) ?? $out;
  // Caracteres restantes: tenta iconv quando existir. Em alguns sistemas ele
  // translitera "ó" como "'o" ou "`o"; as aspas soltas viram lixo no slug.
  if (preg_match('/[^\x20-\x7E]/', $out) && function_exists('iconv')) {
    $ascii = @iconv('UTF-8', 'ASCII//TRANSLIT//IGNORE', $out);
    if (is_string($ascii) && $ascii !== '') $out = $ascii;
  }
  $out = preg_replace('/[`\'´^~"¨]/u', '', $out) ?? $out;
  $out = preg_replace('/[^\x20-\x7E]/', '', $out) ?? $out;
  return $out;
}

function slugId(string $name): string {
  $s = strtolower(preg_replace('/[^a-zA-Z0-9]+/', '-', asciiFold($name)) ?? '');
  $s = trim($s, '-');
  if ($s === '') $s = 'projeto';
  return substr($s, 0, 48) . '-' . base_convert((string)time(), 10, 36) . '-' . bin2hex(random_bytes(3));
}

/* ---------------------------------------------------------------- roteador */
$action = strtolower(trim((string)($_GET['action'] ?? '')));
$method = strtoupper((string)($_SERVER['REQUEST_METHOD'] ?? 'GET'));
$in = body();
$GLOBALS['cl_in'] = $in;

if ($method === 'OPTIONS') {
  header('Access-Control-Allow-Origin: *');
  header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');
  header('Access-Control-Allow-Methods: GET, POST, OPTIONS');
  http_response_code(204);
  exit;
}
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Headers: Content-Type, Authorization, X-Auth-Token');

try {
  if ($action === '' || $action === 'health') {
    $dbOk = false;
    try { $dbOk = (int)db()->query('SELECT 1')->fetchColumn() === 1; }
    catch (Throwable $e) { $dbOk = false; }
    jout([
      'ok' => true, 'app' => APP_NAME, 'api' => API_REV, 'php' => PHP_VERSION,
      'driver' => driverName(), 'sqlite' => extension_loaded('pdo_sqlite'),
      'mysql' => extension_loaded('pdo_mysql'), 'db' => $dbOk, 'time' => now()
    ]);
  }

  /* Diagnóstico da hospedagem. Não expõe senha nem caminho absoluto. */
  if ($action === 'diag') {
    $cfg = config();
    $driver = driverName();
    $out = [
      'ok' => true,
      'app' => APP_NAME,
      'api' => API_REV,
      'php' => PHP_VERSION,
      'sapi' => PHP_SAPI,
      'driver' => $driver,
      'config' => is_file(__DIR__ . '/config.php') ? 'api/config.php' : 'padrão (sem config.php)',
      'ext' => [
        'pdo' => extension_loaded('PDO'),
        'pdo_sqlite' => extension_loaded('pdo_sqlite'),
        'pdo_mysql' => extension_loaded('pdo_mysql'),
        'mbstring' => function_exists('mb_strtolower'),
        'iconv' => function_exists('iconv'),
        'json' => function_exists('json_encode'),
      ],
      'checks' => [],
      'warnings' => []
    ];
    if (!function_exists('iconv')) {
      $out['warnings'][] = 'iconv desativado no servidor — o CircuitoLab usa a transliteração interna (sem impacto).';
    }
    if (!function_exists('mb_strtolower')) {
      $out['warnings'][] = 'mbstring ausente — e-mails são normalizados com strtolower (sem impacto).';
    }
    if ($driver === 'sqlite') {
      $file = sqlitePath($cfg);
      $dir = dirname($file);
      $out['database'] = [
        'file' => relPath($file),
        'dir' => relPath($dir),
        'dir_exists' => is_dir($dir),
        'dir_writable' => is_dir($dir) ? is_writable($dir) : false,
        'file_exists' => is_file($file),
        'file_writable' => is_file($file) ? is_writable($file) : false,
        'size' => is_file($file) ? filesize($file) : 0
      ];
    } else {
      $m = is_array($cfg['mysql'] ?? null) ? $cfg['mysql'] : [];
      $out['database'] = [
        'host' => (string)($m['host'] ?? ''),
        'name' => (string)($m['name'] ?? ''),
        'user' => (string)($m['user'] ?? '')
      ];
    }
    try {
      $pdo = db();
      $out['checks']['connect'] = true;
      $out['checks']['tables'] = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn() >= 0;
      try {
        $pdo->beginTransaction();
        $pdo->prepare('INSERT INTO settings(k, v, updated) VALUES(?, ?, ?)')->execute(['diag_probe', 'x', now()]);
        $pdo->prepare('UPDATE settings SET v = ? WHERE k = ?')->execute(['y', 'diag_probe']);
        $st = $pdo->prepare('SELECT v FROM settings WHERE k = ?');
        $st->execute(['diag_probe']);
        $okWrite = (string)$st->fetchColumn() === 'y';
        $pdo->prepare('DELETE FROM settings WHERE k = ?')->execute(['diag_probe']);
        $pdo->commit();
        $out['checks']['write'] = $okWrite;
      } catch (Throwable $e) {
        try { $pdo->rollBack(); } catch (Throwable $e2) { /* ignore */ }
        $out['checks']['write'] = false;
        $out['warnings'][] = 'Falha ao gravar no banco: ' . $e->getMessage();
      }
      $slug = slugId('Diagnóstico ação');
      $out['checks']['slug'] = $slug;
      if (!preg_match('/^[a-z0-9-]+$/', $slug)) $out['warnings'][] = 'Slug inesperado: ' . $slug;
      if ($driver === 'sqlite') {
        $out['checks']['users'] = (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn();
        $out['checks']['projects'] = (int)$pdo->query('SELECT COUNT(*) FROM projects')->fetchColumn();
        $size = is_file(sqlitePath($cfg)) ? (int)filesize(sqlitePath($cfg)) : 0;
        $out['checks']['size_mb'] = round($size / 1048576, 2);
      }
      $out['ok'] = !empty($out['checks']['connect']) && !empty($out['checks']['write']);
    } catch (Throwable $e) {
      $out['ok'] = false;
      $out['checks']['connect'] = false;
      $out['error'] = dbHint($e);
      $out['detail'] = $e->getMessage();
    }
    /* O arquivo pode ter sido criado agora pelo db(); reflete o estado real. */
    if ($driver === 'sqlite') {
      $file = sqlitePath($cfg);
      $out['database']['file_exists'] = is_file($file);
      $out['database']['file_writable'] = is_file($file) ? is_writable($file) : false;
      $out['database']['size'] = is_file($file) ? filesize($file) : 0;
    }
    if ($out['ok']) {
      $out['next'] = 'Tudo certo. Salve um projeto no simulador para confirmar.';
    } else if ($driver === 'sqlite') {
      $out['next'] = 'Ajuste as permissões de api/data (755/775) e do .sqlite (644/664). Se o plano não deixar gravar, use o MySQL em api/config.php.';
    } else {
      $out['next'] = 'Confira host, nome do banco, usuário e senha em api/config.php (no InfinityFree o host não é localhost).';
    }
    if ($driver === 'sqlite' && !empty($out['checks']['size_mb']) && $out['checks']['size_mb'] > 8) {
      $out['warnings'][] = 'O SQLite está perto do limite de 10 MB por arquivo do InfinityFree. Considere o MySQL em api/config.php.';
    }
    jout($out, 200);
  }

  if ($action === 'register') {
    $email = normEmail((string)($in['email'] ?? ''));
    $name = trim((string)($in['name'] ?? ''));
    $pass = (string)($in['password'] ?? '');
    if (!validEmail($email)) fail('Informe um e-mail válido.');
    if (strlen($pass) < 4) fail('A senha precisa ter ao menos 4 caracteres.');
    $pdo = db();
    $st = $pdo->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $st->execute([$email]);
    if ($st->fetch()) fail('Este e-mail já está cadastrado. Use Entrar.');
    $pdo->prepare('INSERT INTO users(email, name, pass_hash, created, last_login, logins, mode) VALUES(?,?,?,?,?,?,?)')
      ->execute([$email, $name !== '' ? substr($name, 0, 80) : explode('@', $email)[0], password_hash($pass, PASSWORD_DEFAULT), now(), now(), 1, 'simplified']);
    $id = (int)$pdo->lastInsertId();
    $u = ['id' => $id, 'email' => $email, 'name' => $name !== '' ? $name : explode('@', $email)[0], 'created' => now(), 'last_login' => now(), 'logins' => 1, 'mode' => 'simplified'];
    $token = newToken($u, 'user', (string)($in['client'] ?? ''));
    logEvent($email, 'register', 'novo cadastro');
    $visit = visitUpsert($email, $in);
    jout(['ok' => true, 'token' => $token, 'user' => userOut($u), 'visit' => $visit]);
  }

  if ($action === 'login') {
    $email = normEmail((string)($in['email'] ?? ''));
    $pass = (string)($in['password'] ?? '');
    if ($email === 'admin' || $email === 'admin@local') {
      // O login administrativo usa a mesma tela: e-mail "admin" + senha.
      $hash = (string)db()->query("SELECT v FROM settings WHERE k='admin_pass_hash'")->fetchColumn();
      if (!$hash || !password_verify($pass, $hash)) fail('Senha administrativa incorreta.', 401);
      $u = ['id' => 0, 'email' => 'admin@local', 'name' => 'Administrador', 'created' => now(), 'last_login' => now(), 'logins' => 1, 'mode' => 'admin', 'role' => 'admin'];
      $token = newToken($u, 'admin', (string)($in['client'] ?? ''));
      logEvent('admin@local', 'admin', 'entrou');
      jout(['ok' => true, 'token' => $token, 'user' => userOut($u), 'role' => 'admin']);
    }
    if (!validEmail($email)) fail('Informe um e-mail válido.');
    $pdo = db();
    $st = $pdo->prepare('SELECT * FROM users WHERE email = ? LIMIT 1');
    $st->execute([$email]);
    $u = $st->fetch();
    if (!$u) fail('E-mail não cadastrado. Crie uma conta.', 404, ['needRegister' => true]);
    if (!password_verify($pass, (string)$u['pass_hash'])) fail('Senha incorreta.', 401);
    $pdo->prepare('UPDATE users SET last_login = ?, logins = logins + 1 WHERE id = ?')->execute([now(), $u['id']]);
    $u['last_login'] = now();
    $u['logins'] = (int)$u['logins'] + 1;
    $token = newToken($u, 'user', (string)($in['client'] ?? ''));
    logEvent($email, 'login', 'entrou');
    $visit = visitUpsert($email, $in);
    jout(['ok' => true, 'token' => $token, 'user' => userOut($u), 'visit' => $visit]);
  }

  if ($action === 'admin_login') {
    $pass = (string)($in['password'] ?? '');
    $hash = (string)db()->query("SELECT v FROM settings WHERE k='admin_pass_hash'")->fetchColumn();
    if (!$hash || !password_verify($pass, $hash)) fail('Senha administrativa incorreta.', 401);
    $u = ['id' => 0, 'email' => 'admin@local', 'name' => 'Administrador', 'created' => now(), 'last_login' => now(), 'logins' => 1, 'mode' => 'admin'];
    $token = newToken($u, 'admin', (string)($in['client'] ?? ''));
    logEvent('admin@local', 'admin', 'entrou');
    jout(['ok' => true, 'token' => $token, 'user' => userOut($u), 'role' => 'admin']);
  }

  if ($action === 'me') {
    $a = auth();
    $pdo = db();
    $u = null;
    if (($a['role'] ?? '') === 'admin') {
      $u = ['id' => 0, 'email' => 'admin@local', 'name' => 'Administrador', 'created' => 0, 'last_login' => now(), 'logins' => 1, 'mode' => 'admin'];
    } else {
      $st = $pdo->prepare('SELECT * FROM users WHERE id = ? LIMIT 1');
      $st->execute([$a['user_id']]);
      $u = $st->fetch();
    }
    if (!$u) fail('Conta não encontrada.', 404);
    jout(['ok' => true, 'user' => userOut($u), 'role' => $a['role'], 'token' => bearer()]);
  }

  if ($action === 'logout') {
    $token = bearer();
    if ($token !== '') db()->prepare('DELETE FROM auth_tokens WHERE token = ?')->execute([$token]);
    jout(['ok' => true]);
  }

  if ($action === 'visit') {
    $a = auth();
    $v = visitUpsert($a['email'], $in);
    $seconds = max(0, (int)($in['seconds'] ?? 0));
    $open = !empty($in['close']) ? 0 : 1;
    $active = !empty($in['hidden']) ? 0 : 1;
    $st = db()->prepare('SELECT seconds FROM visits WHERE id = ?');
    $st->execute([$v['id']]);
    $seconds = max($seconds, (int)$st->fetchColumn());
    db()->prepare('UPDATE visits SET seconds = ?, open = ?, active = ?, last = ? WHERE id = ?')
      ->execute([$seconds, $open, $active, now(), $v['id']]);
    jout(['ok' => true, 'visit' => $v]);
  }

  if ($action === 'keys') {
    $a = auth();
    $st = db()->prepare('SELECT provider, `key` FROM api_keys WHERE user_id = ?');
    $st->execute([$a['user_id']]);
    $keys = [];
    foreach ($st->fetchAll() as $r) $keys[$r['provider']] = $r['key'];
    jout(['ok' => true, 'keys' => $keys]);
  }

  if ($action === 'save_key') {
    $a = auth();
    $provider = substr(trim((string)($in['provider'] ?? '')), 0, 40);
    $key = (string)($in['key'] ?? '');
    if ($provider === '') fail('Provedor inválido.');
    $pdo = db();
    if (trim($key) === '') {
      $pdo->prepare('DELETE FROM api_keys WHERE user_id = ? AND provider = ?')->execute([$a['user_id'], $provider]);
    } else {
      // DELETE + INSERT funciona igual no SQLite e no MySQL.
      $pdo->beginTransaction();
      try {
        $pdo->prepare('DELETE FROM api_keys WHERE user_id = ? AND provider = ?')->execute([$a['user_id'], $provider]);
        $pdo->prepare('INSERT INTO api_keys(user_id, email, provider, `key`, updated) VALUES(?,?,?,?,?)')
          ->execute([$a['user_id'], $a['email'], $provider, $key, now()]);
        $pdo->commit();
      } catch (Throwable $e) {
        try { $pdo->rollBack(); } catch (Throwable $e2) { /* ignore */ }
        throw $e;
      }
    }
    jout(['ok' => true]);
  }

  if ($action === 'projects') {
    $a = auth();
    $st = db()->prepare('SELECT * FROM projects WHERE user_id = ? ORDER BY updated DESC');
    $st->execute([$a['user_id']]);
    $list = array_map(fn($p) => projectMeta($p, true), $st->fetchAll());
    jout(['ok' => true, 'projects' => $list]);
  }

  if ($action === 'project_get') {
    $a = auth();
    $id = (string)($_GET['id'] ?? $in['id'] ?? '');
    $st = db()->prepare('SELECT * FROM projects WHERE id = ? AND user_id = ? LIMIT 1');
    $st->execute([$id, $a['user_id']]);
    $p = $st->fetch();
    if (!$p) fail('Projeto não encontrado.', 404);
    jout(['ok' => true, 'project' => projectMeta($p, true)]);
  }

  if ($action === 'project_save') {
    $a = auth();
    $name = trim((string)($in['name'] ?? 'Projeto'));
    if ($name === '') $name = 'Projeto';
    $id = trim((string)($in['id'] ?? ''));
    $data = $in['data'] ?? null;
    if (is_array($data) || is_object($data)) $data = json_encode($data, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES);
    if (!is_string($data) || trim($data) === '') fail('Projeto sem circuito.');
    $parts = (int)($in['parts'] ?? 0);
    $nets = (int)($in['nets'] ?? 0);
    $robots = (int)($in['robots'] ?? 0);
    $pdo = db();
    if ($id !== '') {
      $st = $pdo->prepare('SELECT * FROM projects WHERE id = ? AND user_id = ? LIMIT 1');
      $st->execute([$id, $a['user_id']]);
      $p = $st->fetch();
    } else {
      $st = $pdo->prepare('SELECT * FROM projects WHERE name = ? AND user_id = ? LIMIT 1');
      $st->execute([$name, $a['user_id']]);
      $p = $st->fetch();
    }
    if ($p) {
      $pdo->prepare('UPDATE projects SET name = ?, data = ?, parts = ?, nets = ?, robots = ?, updated = ? WHERE id = ?')
        ->execute([$name, $data, $parts, $nets, $robots, now(), $p['id']]);
      $id = $p['id'];
      $created = (int)$p['created'];
    } else {
      if ($id === '') {
        $id = slugId($name);
      } else {
        // id de outra conta (raro) não pode ser reaproveitado
        $st = $pdo->prepare('SELECT user_id FROM projects WHERE id = ? LIMIT 1');
        $st->execute([$id]);
        if ($st->fetch()) $id = slugId($name);
      }
      $pdo->prepare('INSERT INTO projects(id, user_id, email, name, data, parts, nets, robots, created, updated) VALUES(?,?,?,?,?,?,?,?,?,?)')
        ->execute([$id, $a['user_id'], $a['email'], $name, $data, $parts, $nets, $robots, now(), now()]);
      $created = now();
    }
    $p = ['id' => $id, 'user_id' => $a['user_id'], 'email' => $a['email'], 'name' => $name, 'data' => $data,
      'parts' => $parts, 'nets' => $nets, 'robots' => $robots, 'created' => $created, 'updated' => now()];
    logEvent($a['email'], 'project', 'salvou ' . $name);
    jout(['ok' => true, 'project' => projectMeta($p, false)]);
  }

  if ($action === 'project_delete') {
    $a = auth();
    $id = (string)($in['id'] ?? $_GET['id'] ?? '');
    db()->prepare('DELETE FROM projects WHERE id = ? AND user_id = ?')->execute([$id, $a['user_id']]);
    jout(['ok' => true]);
  }

  /* ------------------------------------------------------------- admin */
  if ($action === 'admin_data') {
    adminAuth();
    $pdo = db();
    $users = $pdo->query('SELECT u.id, u.email, u.name, u.created, u.last_login, u.logins, u.mode,
      (SELECT COUNT(*) FROM projects p WHERE p.user_id = u.id) AS projects
      FROM users u ORDER BY u.created DESC')->fetchAll();
    $projects = $pdo->query('SELECT id, email, name, parts, nets, robots, created, updated FROM projects ORDER BY updated DESC LIMIT 500')->fetchAll();
    $visits = $pdo->query('SELECT * FROM visits ORDER BY last DESC LIMIT 300')->fetchAll();
    $events = $pdo->query('SELECT * FROM events ORDER BY t DESC LIMIT 300')->fetchAll();
    $keys = $pdo->query('SELECT email, provider, updated FROM api_keys ORDER BY updated DESC')->fetchAll();
    $totals = [
      'users' => (int)$pdo->query('SELECT COUNT(*) FROM users')->fetchColumn(),
      'projects' => (int)$pdo->query('SELECT COUNT(*) FROM projects')->fetchColumn(),
      'visits' => (int)$pdo->query('SELECT COUNT(*) FROM visits')->fetchColumn(),
      'open' => (int)$pdo->query('SELECT COUNT(*) FROM visits WHERE open = 1 AND active = 1')->fetchColumn(),
      'seconds' => (int)$pdo->query('SELECT COALESCE(SUM(seconds),0) FROM visits')->fetchColumn(),
      'keys' => (int)$pdo->query('SELECT COUNT(*) FROM api_keys')->fetchColumn()
    ];
    jout(['ok' => true, 'users' => $users, 'projects' => $projects, 'visits' => $visits, 'events' => $events, 'keys' => $keys, 'totals' => $totals]);
  }

  if ($action === 'admin_password') {
    adminAuth();
    $old = (string)($in['old'] ?? '');
    $new = (string)($in['new'] ?? '');
    if (strlen($new) < 4) fail('A nova senha precisa ter ao menos 4 caracteres.');
    $pdo = db();
    $hash = (string)$pdo->query("SELECT v FROM settings WHERE k='admin_pass_hash'")->fetchColumn();
    if (!$hash || !password_verify($old, $hash)) fail('Senha atual incorreta.', 401);
    $pdo->prepare("UPDATE settings SET v = ?, updated = ? WHERE k='admin_pass_hash'")->execute([password_hash($new, PASSWORD_DEFAULT), now()]);
    logEvent('admin@local', 'admin', 'senha administrativa alterada');
    jout(['ok' => true]);
  }

  if ($action === 'admin_sql') {
    adminAuth();
    $q = trim((string)($in['sql'] ?? ''));
    if ($q === '') fail('Digite uma consulta.');
    if (!preg_match('/^(select|show|describe|explain|pragma|insert|update|delete|with)\b/i', $q)) {
      fail('Use SELECT, SHOW, PRAGMA, INSERT, UPDATE ou DELETE.');
    }
    $pdo = db();
    try {
      $st = $pdo->query($q);
    } catch (Throwable $e) {
      fail('SQL: ' . $e->getMessage(), 400);
    }
    if ($st) {
      $rows = $st->fetchAll();
      jout(['ok' => true, 'rows' => $rows, 'changes' => $st->rowCount()]);
    }
    jout(['ok' => true, 'rows' => [], 'changes' => 0]);
  }

  if ($action === 'admin_close_visit') {
    adminAuth();
    $id = (int)($in['id'] ?? 0);
    db()->prepare('UPDATE visits SET open = 0, active = 0 WHERE id = ?')->execute([$id]);
    jout(['ok' => true]);
  }

  fail('Ação desconhecida: ' . $action, 404);
} catch (Throwable $e) {
  error_log('[CircuitoLab API] ' . $e->getMessage() . ' em ' . basename($e->getFile()) . ':' . $e->getLine());
  $isDb = $e instanceof PDOException || preg_match('/sqlite|mysql|pdo|database|banco/i', $e->getMessage());
  fail(
    $isDb ? dbHint($e) : 'Erro no servidor: ' . $e->getMessage(),
    500,
    ['hint' => 'Abra /api/index.php?action=diag para ver o estado do servidor.']
  );
}
