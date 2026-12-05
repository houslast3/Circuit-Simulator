<?php
/* CircuitoLab — configuração do servidor.
   Este arquivo é opcional: sem ele a API usa SQLite em api/data/circuitolab.sqlite.
   Edite e envie por FTP quando a hospedagem pedir MySQL ou outra pasta de dados.

   Diagnóstico depois de subir: https://SEUSITE/api/index.php?action=diag
*/
return [

  /* 'sqlite' (padrão, sem configurar nada) ou 'mysql'.
     Use 'mysql' no InfinityFree se o plano não deixar gravar arquivos ou se o
     banco passar do limite de 10 MB por arquivo do SQLite. */
  'driver' => 'sqlite',

  /* SQLite: caminho do arquivo. Vazio = api/data/circuitolab.sqlite.
     Pode ser relativo à pasta api/ (ex.: 'data/circuitolab.sqlite'). */
  'sqlite' => '',

  /* Pasta alternativa para o banco quando api/data não tem permissão.
     Ex.: 'data' (relativa a api/) ou um caminho absoluto permitido pela conta. */
  'data_dir' => '',

  /* MySQL / MariaDB — usado quando 'driver' => 'mysql'.
     No InfinityFree, o host NÃO é localhost: copie em "Bancos de dados" do painel.
     Crie o banco e o usuário no painel; as tabelas são criadas automaticamente. */
  'mysql' => [
    'host' => 'sqlXXX.infinityfree.com',
    'name' => 'if0_00000000_circuitolab',
    'user' => 'if0_00000000',
    'pass' => '',
    'port' => 3306,
    'charset' => 'utf8mb4',
  ],

  /* Senha inicial do painel /admin, usada só na criação do banco.
     Depois de criado, troque a senha pelo próprio painel. */
  'admin_password' => '1234',

];
