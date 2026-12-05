<?php
/* CircuitoLab — roteador do servidor PHP embutido.
   php -S 127.0.0.1:8000 serve.php */
$path = parse_url($_SERVER['REQUEST_URI'] ?? '/', PHP_URL_PATH) ?: '/';
$path = rawurldecode($path);

// nunca entrega o banco SQLite nem arquivos internos da API
if (preg_match('#^/(api/data|data|api/\.)#', $path)) {
  http_response_code(403);
  header('Content-Type: text/plain; charset=utf-8');
  echo '403 — acesso negado';
  return true;
}

// /api/... vai para o controlador
if (preg_match('#^/api(/|$)#', $path)) {
  require __DIR__ . '/api/index.php';
  return true;
}

// arquivos estáticos existentes (css, js, imagens, admin...)
$file = __DIR__ . $path;
if ($path !== '/' && is_file($file)) return false;

// diretório com index.html
if ($path !== '/' && is_dir($file)) {
  $idx = rtrim($file, '/\\') . '/index.html';
  if (is_file($idx)) { readfile($idx); return true; }
}

if ($path === '/' && is_file(__DIR__ . '/index.html')) { readfile(__DIR__ . '/index.html'); return true; }

http_response_code(404);
header('Content-Type: text/html; charset=utf-8');
echo '<!doctype html><meta charset="utf-8"><title>404</title><body style="font-family:system-ui;background:#080d14;color:#dbe7f3;padding:40px"><h1>404</h1><p>Arquivo não encontrado.</p><a style="color:#22d3ee" href="/">voltar ao CircuitoLab</a></body>';
return true;
