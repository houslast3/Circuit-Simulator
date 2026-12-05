# CircuitoLab — publication folder

Everything needed to publish the project and the technical report.

Tudo o que é preciso para publicar o projeto e o artigo técnico.

---

## English

### What is in here

| Path | Contents |
|---|---|
| `ARTICLE.md` | Full technical article in English (~8,400 words, about 20 pages with the figures; 10 sections, 3 appendices, 19 references — 18 with DOI) |
| `REFERENCES.bib` | The same references as BibTeX, ready for BibLaTeX |
| `figures/` | 12 screenshots captured from the running system (PNG) |

The application itself lives one level up in the repository root (`index.html`, `js/`, `css/`, `img/`, `api/`, `admin/`). This folder only holds the publication material, so it can be pushed to GitHub without mixing documentation with source.

### Screenshots

| Figure | File | What it shows |
|---|---|---|
| 0 | `figures/00-landing.png` | Landing page and sign-in gate |
| 1 | `figures/01-circuit-scope.png` | Schematic with net labels and the live oscilloscope |
| 2 | `figures/02-pcb-routed.png` | Minimal board (90 × 60 mm) after autorouting, DRC clean |
| 3 | `figures/03-firmware-editor.png` | Generated Arduino/ESP32 sketch and the compile profile |
| 4 | `figures/04-data-scope.png` | Eight-channel scope, V/I/P telemetry and the serial console |
| 5 | `figures/05-fabrication-gerber.png` | Gerber/Excellon set, BOM and the 1:1 SVG preview |
| 6 | `figures/06-catalog.png` | 275-component catalogue with 66 vendors |
| 7 | `figures/07-network.png` | Virtual router, DHCP, HTTP server and network events |
| 8 | `figures/08-robot-3d.png` | 3D robot built from the board's netlist |
| 9 | `figures/09-robot-running.png` | Robot in motion, sensors and scope live |
| 10 | `figures/10-pcb-robot-board.png` | 200 × 140 mm, 20-component robot board after routing |
| 11 | `figures/11-board-3d.png` | The same board extruded in 3D with its components |

All screenshots were taken from this build (December 2026) at 1478 × 900 CSS pixels, except the landing and 3D board images, which are the project's own promotional captures at 1536 × 1024 and 1584 × 905.

### Running it

```bash
# static — no server-side anything, accounts fall back to localStorage
python -m http.server 8087 --bind 127.0.0.1

# with accounts, cloud projects and the admin panel (PHP 7.4+ with PDO)
php -S 127.0.0.1:8000 serve.php
```

Open `http://127.0.0.1:8087/index.html`, create an account, and pick an example from the start screen. `Examples → Blink ESP32` is the smallest complete path (schematic → PCB → firmware → scope); the robot example is the dense one used in the article.

For shared hosting (InfinityFree and similar), follow `../INFINITYFREE.md`. The one-line health check is `GET /api/index.php?action=diag`, which must answer `{"ok":true,"checks":{"connect":true,"write":true}}`.

### Reading the article

`ARTICLE.md` is self-contained: abstract, related work, architecture, methods (DSL, solver, transpiler, router, network, physics, AI loop), implementation metrics, two worked results, a nine-tool comparison, limitations, threats to validity and reproduction appendices. Figures are referenced by relative path, so the Markdown renders on GitHub without changes.

Headline numbers, all measured on the running system:

- 275 components, 66 vendors, 2,164 pads, 9 categories;
- 33,896 lines of JavaScript, 1,889 of CSS, 1,342 of HTML, 923 of PHP;
- 32 complete examples;
- 20-component / 35-net board routed with 108 vias, 4,544 mm of copper, 5 DRC errors reported;
- 347-line sketch compiled with the `xtensa-esp32-elf-g++ 12.2` profile;
- robot physics at 30–33 fps with sensors derived from the netlist.

### License and credits

The application and this documentation were written by Lucas Lima Freitag. Third-party assets: `js/vendor/three.min.js` (three.js, MIT). No package manager, bundler or build step is involved.

---

## Português

### O que tem aqui

| Caminho | Conteúdo |
|---|---|
| `ARTICLE.md` | Artigo técnico completo em inglês (~8.400 palavras, cerca de 20 páginas com as figuras; 10 seções, 3 apêndices, 19 referências — 18 com DOI) |
| `REFERENCES.bib` | As mesmas referências em BibTeX, prontas para BibLaTeX |
| `figures/` | 12 capturas de tela tiradas do sistema rodando (PNG) |

A aplicação em si fica um nível acima, na raiz do repositório (`index.html`, `js/`, `css/`, `img/`, `api/`, `admin/`). Esta pasta guarda apenas o material de publicação, para poder ir ao GitHub sem misturar documentação com código.

### Capturas de tela

| Figura | Arquivo | O que mostra |
|---|---|---|
| 0 | `figures/00-landing.png` | Vitrine inicial e tela de entrada |
| 1 | `figures/01-circuit-scope.png` | Esquema com etiquetas de rede e osciloscópio ao vivo |
| 2 | `figures/02-pcb-routed.png` | Placa mínima (90 × 60 mm) roteada, DRC limpo |
| 3 | `figures/03-firmware-editor.png` | Sketch Arduino/ESP32 gerado e o perfil de compilação |
| 4 | `figures/04-data-scope.png` | Osciloscópio de 8 canais, telemetria V/I/P e console serial |
| 5 | `figures/05-fabrication-gerber.png` | Gerber/Excellon, lista de materiais e pré-visualização 1:1 |
| 6 | `figures/06-catalog.png` | Catálogo com 275 componentes e 66 fornecedores |
| 7 | `figures/07-network.png` | Roteador virtual, DHCP, servidor HTTP e eventos de rede |
| 8 | `figures/08-robot-3d.png` | Robô 3D montado a partir da netlist da placa |
| 9 | `figures/09-robot-running.png` | Robô em movimento, sensores e osciloscópio ao vivo |
| 10 | `figures/10-pcb-robot-board.png` | Placa de robô de 200 × 140 mm com 20 componentes, roteada |
| 11 | `figures/11-board-3d.png` | A mesma placa em 3D, com os componentes posicionados |

Todas as capturas foram feitas desta versão (dezembro de 2026) a 1478 × 900 pixels CSS, exceto a vitrine e a placa 3D, que são imagens promocionais do próprio projeto (1536 × 1024 e 1584 × 905).

### Como rodar

```bash
# estático — sem nada no servidor; as contas caem no localStorage
python -m http.server 8087 --bind 127.0.0.1

# com contas, projetos na nuvem e painel administrativo (PHP 7.4+ com PDO)
php -S 127.0.0.1:8000 serve.php
```

Abra `http://127.0.0.1:8087/index.html`, crie uma conta e escolha um exemplo na tela inicial. `Exemplos → Blink ESP32` é o caminho completo mais curto (esquema → PCB → firmware → osciloscópio); o exemplo de robô é o mais denso, usado no artigo.

Para hospedagem compartilhada (InfinityFree e similares), siga o `../INFINITYFREE.md`. O diagnóstico de uma linha é `GET /api/index.php?action=diag`, que precisa responder `{"ok":true,"checks":{"connect":true,"write":true}}`.

### Sobre o artigo

O `ARTICLE.md` é autossuficiente: resumo, trabalhos relacionados, arquitetura, métodos (DSL, solver, transpilador, roteador, rede, física, ciclo de IA), métricas de implementação, dois resultados completos, comparação com nove ferramentas, limitações, ameaças à validade e apêndices de reprodução. As figuras são referenciadas por caminho relativo, então o Markdown renderiza no GitHub sem ajustes.

Números principais, todos medidos no sistema rodando:

- 275 componentes, 66 fornecedores, 2.164 pads, 9 categorias;
- 33.896 linhas de JavaScript, 1.889 de CSS, 1.342 de HTML e 923 de PHP;
- 32 exemplos completos;
- placa de 20 componentes e 35 redes roteada com 108 vias, 4.544 mm de cobre e 5 erros de DRC reportados;
- sketch de 347 linhas compilado no perfil `xtensa-esp32-elf-g++ 12.2`;
- física do robô a 30–33 fps, com sensores derivados da netlist.

### Licença e créditos

A aplicação e esta documentação foram escritas por Lucas Lima Freitag. Recursos de terceiros: `js/vendor/three.min.js` (three.js, MIT). Não há gerenciador de pacotes, bundler nem etapa de build.
