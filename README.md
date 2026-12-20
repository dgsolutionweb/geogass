# GeoGass

### Um print. Um lugar.

Aplicativo de desktop para macOS que identifica onde um print de tela foi tirado — ou que lugar ele retrata — usando OCR e geolocalização por modelos de visão da OpenRouter, com validação no OpenStreetMap.

![Tauri 2](https://img.shields.io/badge/Tauri-2-1B1A18?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2024-1B1A18?logo=rust&logoColor=white)
![React](https://img.shields.io/badge/React-19-1B1A18?logo=react&logoColor=white)
![Licença](https://img.shields.io/badge/licen%C3%A7a-MIT-D8542E)

![Tela inicial do GeoGass](docs/screenshot-welcome.png)

O GeoGass fica ao lado do navegador: você escolhe a janela aberta, captura com um clique (ou `⌘↵`) e recebe país, cidade, endereço, coordenadas, confiança e as pistas que levaram àquela conclusão. O mapa é interativo, o OCR fica disponível na íntegra e o valor gasto com cada análise é somado automaticamente.

> As capturas deste README foram feitas com o backend de demonstração do modo de desenvolvimento (dados fictícios e tiles reais do OpenStreetMap). A interface é a mesma do aplicativo empacotado.

---

## Sumário

- [O que o app faz](#o-que-o-app-faz)
- [Capturas](#capturas)
- [Como funciona](#como-funciona)
- [Instalação e primeira execução](#instalação-e-primeira-execução)
- [Valor gasto e consumo](#valor-gasto-e-consumo)
- [Modelos e custos](#modelos-e-custos)
- [Privacidade e segurança](#privacidade-e-segurança)
- [Design](#design)
- [Arquitetura](#arquitetura)
- [Desenvolvimento](#desenvolvimento)
- [Testes](#testes)
- [Estrutura do projeto](#estrutura-do-projeto)
- [Limitações e decisões conhecidas](#limitações-e-decisões-conhecidas)
- [Licença](#licença)

---

## O que o app faz

- **Lista janelas de navegador** — Chrome, Safari, Firefox, Edge, Brave, Arc, Opera, Vivaldi, Zen, DuckDuckGo e outros. A aba **Todas** inclui também janelas de outros aplicativos.
- **Captura em um clique** — botão **Capturar e localizar** ou `⌘↵`. O print é redimensionado para até 1800 px no lado maior e codificado em JPEG (qualidade 86) antes de ser enviado.
- **OCR + geolocalização** — um modelo de visão lê todos os textos visíveis e infere o lugar usando endereços, domínios, idioma, moeda, placas, pontos turísticos, mapas e outros indícios. O padrão é o **Gemini 3.1 Flash Lite**.
- **Validação no mapa** — as coordenadas retornadas são conferidas por geocodificação reversa no OpenStreetMap/Nominatim. Se o modelo nomear um lugar sem coordenadas, o app tenta geocodificação direta. Divergência entre o país indicado e o país do pin reduz a confiança e gera um aviso.
- **Mapa interativo** — Leaflet com tiles do OpenStreetMap, pin próprio, zoom, recentralização, hipóteses alternativas clicáveis e links para Google Maps e OpenStreetMap.
- **Inspetor de resultados** — cidade e país, precisão, endereço do pin, resumo, confiança, coordenadas copiáveis, pistas usadas, hipóteses alternativas, texto do OCR, print original e custo/tokens da chamada em abas separadas.
- **Valor gasto** — gasto acumulado no app visível o tempo todo na barra lateral, detalhado em **Configurações › Consumo** junto com o uso da conta OpenRouter. O acumulado não muda ao limpar o histórico.
- **Histórico local** — até 12 análises com print e OCR, com revisão, remoção individual e limpeza em dois cliques.
- **Privacidade por padrão** — chave da OpenRouter no Keychain do sistema, histórico apenas local e nenhum plugin de filesystem/shell exposto ao frontend.

## Capturas

| Resultado da análise | Análise em andamento |
| --- | --- |
| ![Resultado com mapa, pistas e OCR](docs/screenshot-result.png) | ![Tela de análise em andamento](docs/screenshot-analyzing.png) |

| Configurações e consumo | Texto reconhecido (OCR) |
| --- | --- |
| ![Configurações com valor gasto e uso da conta](docs/screenshot-settings.png) | ![Aba de OCR no inspetor](docs/screenshot-ocr.png) |

## Como funciona

1. **Escolha da janela** — o backend Rust consulta as janelas visíveis com `xcap`. No macOS, a captura usa `screencapture -l -o -x` (nítida em telas Retina) e recorre ao `xcap` como alternativa.
2. **Captura** — a imagem é achatada sobre branco, redimensionada e codificada em JPEG. O arquivo fica em `pending/` até a análise; a prévia aparece imediatamente no inspetor.
3. **Leitura e localização** — o print é enviado à OpenRouter com um prompt de OCR + OSINT e resposta em JSON estruturado. O backend tenta `json_schema` estrito e, se o modelo não aceitar, faz fallback para `json_object` e depois para JSON livre no prompt.
4. **Validação** — com coordenadas, o app faz geocodificação reversa (`/reverse`) e compara o país do pin com o país indicado pelo modelo. Sem coordenadas, tenta localizar o lugar por busca (`/search`). Falhas do Nominatim não derrubam a análise: viram um aviso.
5. **Resultado** — o mapa abre no zoom adequado à precisão (`exact` 17, `street` 16, `neighborhood` 14, `city` 12, `region` 8, `country` 5) e o inspetor mostra o dossiê completo.

## Instalação e primeira execução

### Requisitos

| Requisito | Versão / observação |
| --- | --- |
| macOS | 12 ou superior (alvo principal e testado) |
| Rust | 1.92+ (edição 2024) |
| Node.js | 20+ com npm |
| OpenRouter | Conta com créditos e uma chave em [openrouter.ai/keys](https://openrouter.ai/keys) |

### Compilar e abrir

```bash
npm install

# desenvolvimento: sobe o Vite e abre o app Tauri
npm run tauri dev

# build de produção: gera o GeoGass.app
npm run tauri build -- --bundles app

# abre o app gerado
open src-tauri/target/release/bundle/macos/GeoGass.app
```

O bundle final fica em `src-tauri/target/release/bundle/macos/GeoGass.app` (≈ 7 MB, arm64). Para gerar também o `.dmg`, use `npm run tauri build`.

### Primeira execução

1. **Chave da OpenRouter** — o modal de configurações abre automaticamente. Cole a chave `sk-or-v1-…`, opcionalmente teste com **Testar conexão** e salve. No macOS ela fica no Keychain; se o Keychain não estiver disponível, é gravada em `credentials.json` com permissão `0600`.
2. **Gravação de Tela** — se o aviso aparecer na barra lateral, clique em **Abrir Ajustes**, ative o GeoGass em *Ajustes do Sistema › Privacidade e Segurança › Gravação de Tela* e reabra o app (`⌘Q` e abra de novo). Em desenvolvimento, a permissão costuma ser herdada do terminal.
3. **Janela** — escolha uma janela na barra lateral e clique em **Capturar e localizar** (ou `⌘↵`).

> **Atualizando uma build local:** como o app é assinado localmente (ad-hoc, sem Developer ID), uma nova compilação pode fazer o macOS pedir permissão para acessar a chave salva no Keychain e para capturar a tela. Ao abrir uma build recém-compilada, clique em **Permitir Sempre** no diálogo do Keychain e reative a Gravação de Tela se necessário.

### Variáveis de ambiente opcionais

| Variável | Efeito |
| --- | --- |
| `OPENROUTER_API_KEY` | Usada quando não há chave salva no Keychain/arquivo. A interface mostra a origem “ambiente”. |
| `GEOGASS_OPENROUTER_BASE_URL` | Substitui `https://openrouter.ai/api/v1` (usado nos testes com servidor local). |
| `GEOGASS_NOMINATIM_BASE_URL` | Substitui `https://nominatim.openstreetmap.org`. |

## Valor gasto e consumo

O gasto é controlado por um registro local (`stats.json`, na pasta de dados do app) com:

- **total acumulado em dólares** de todas as análises feitas no GeoGass;
- **quantidade de análises** e custo médio;
- **custo da última análise** e data/hora.

De onde vem cada valor:

1. Se a OpenRouter devolver `usage.costUsd` (o request pede `usage.include = true`), esse é o valor usado.
2. Se o modelo não informar o custo, o app usa o preço de referência do modelo curado (tabela abaixo).
3. Para modelos personalizados sem custo informado, a análise entra na contagem com custo zero e a interface avisa “custo não informado”.

O registro é **independente do histórico**: desligar “Salvar histórico” ou clicar em “Limpar” não zera o valor gasto. Ao atualizar de uma versão anterior sem `stats.json`, o acumulado é reconstruído a partir das análises existentes no histórico.

Você encontra o valor em três lugares:

- **Barra lateral** — campo **Valor gasto**, sempre visível, com média por análise;
- **Configurações › Consumo** — valor gasto no app e **Uso na conta OpenRouter** (total acumulado da chave, consultado em `GET /key`, com limite e saldo restante quando houver);
- **Abas OCR** — custo e tokens daquela análise específica.

Os arquivos ficam em `~/Library/Application Support/com.geogass.desktop/`:

| Arquivo | Conteúdo |
| --- | --- |
| `stats.json` | valor gasto acumulado, contagem e última análise |
| `history.json` | até 12 análises com print e OCR (se ativado) |
| `config.json` | modelo escolhido e preferência de histórico |
| `credentials.json` | fallback da chave, somente se o Keychain não estiver disponível (permissão `0600`) |

## Modelos e custos

Preços de referência da OpenRouter em dezembro/2026 (por milhão de tokens):

| Modelo | ID OpenRouter | Entrada | Saída | ≈ por análise* |
| --- | --- | ---: | ---: | ---: |
| **Gemini 3.1 Flash Lite** (padrão) | `google/gemini-3.1-flash-lite` | US$ 0,25 | US$ 1,50 | US$ 0,0020 |
| Gemini 2.5 Flash Lite | `google/gemini-2.5-flash-lite` | US$ 0,10 | US$ 0,40 | US$ 0,0006 |
| Qwen3 VL 30B | `qwen/qwen3-vl-30b-a3b-instruct` | US$ 0,15 | US$ 0,60 | US$ 0,0009 |
| GPT-5 Nano | `openai/gpt-5-nano` | US$ 0,05 | US$ 0,40 | US$ 0,0005 |
| Mistral Small 3.2 | `mistralai/mistral-small-3.2-24b-instruct` | US$ 0,075 | US$ 0,20 | US$ 0,0004 |

\* Estimativa para ~2.500 tokens de entrada e ~900 de saída. O custo real aparece no rodapé do OCR e no registro de gastos quando a OpenRouter devolve `usage.cost`.

O padrão equilibra qualidade de OCR em textos pequenos e custo de frações de centavo por print. Em **Configurações › Outro modelo** é possível usar qualquer ID de modelo com visão da OpenRouter. O prompt e o schema ficam em `src-tauri/src/openrouter.rs`.

## Privacidade e segurança

- **Chave da OpenRouter:** Keychain do sistema via crate `keyring`, com fallback em arquivo local `0600`. Ela nunca é devolvida ao frontend (somente os quatro últimos caracteres) nem gravada em logs.
- **Print:** enviado apenas à OpenRouter (OCR + localização). As coordenadas resultantes vão ao OpenStreetMap/Nominatim. Os tiles do mapa são carregados de `tile.openstreetmap.org`.
- **Histórico e gastos:** ficam somente neste computador, na pasta de dados do app.
- **Rede:** o WebView só pode se conectar ao IPC do Tauri e a `tile.openstreetmap.org` (CSP definida em `tauri.conf.json`). As chamadas à OpenRouter e ao Nominatim acontecem no backend Rust, com timeouts e User-Agent `GeoGass/<versão>`.
- **Links externos:** botões e atribuição do mapa são abertos pelo comando Rust `open_external`, que só aceita `http`/`https`. O WebView nunca navega para fora do app.
- **Permissões Tauri:** apenas `core:default` e `core:window:allow-start-dragging`. Nenhum plugin de shell, filesystem ou HTTP é exposto ao frontend.

## Design

A interface foi refeita como uma **mesa de cartografia editorial**, em contraste com o padrão visual anterior:

- **Tipografia:** Newsreader (serifada, com itálico) para títulos e lugares; Geist para controles e leitura; Geist Mono para coordenadas, IDs e custos.
- **Cor:** osso claro (`#F4F2EC`), tinta (`#1B1A18`) e um único acento vermilion (`#D8542E`) reservado ao pin, à seleção ativa e a detalhes de estado.
- **Layout de bancada:** trilho de captura e histórico à esquerda, mapa em tela cheia no centro e inspetor com abas à direita. O estado vazio usa um mapa real do OpenStreetMap como pano de fundo, sem ilustrações decorativas.
- **Movimento:** transições curtas em `transform`/`opacity`, easing `cubic-bezier(0.23, 1, 0.32, 1)`, sem animação em ações de teclado, `prefers-reduced-motion` respeitado e nenhuma animação contínua decorativa no mapa.
- **Acessibilidade:** abas com `role="tablist"` e navegação por setas, foco visível, rótulos ARIA nos controles e estados de foco/disabled claros.

Direção de design e movimento baseada nas skills de Emil Kowalski (`emil-design-eng`, `animate`, `choreograph`, `break-ui`).

## Arquitetura

```
┌──────────────────────────── Tauri WebView (React 19 + TypeScript) ────────────────────────────┐
│  Toolbar: contexto da análise, links, status da OpenRouter, configurações                     │
│  Rail: janelas do navegador, captura, histórico, valor gasto                                  │
│  Canvas: mapa Leaflet + pin + controles            Inspector: Localização / Pistas · OCR · Print │
│  Modais: configurações (chave, consumo, modelo, privacidade), lightbox, toasts                │
└──────────────────────────────────────────────┬────────────────────────────────────────────────┘
                                               │ invoke / eventos (IPC)
┌──────────────────────────────────────────────▼────────────────────────────────────────────────┐
│ Rust — src-tauri/src                                                                          │
│  capture.rs     lista janelas (xcap), captura (screencapture -l / xcap), redimensiona JPEG     │
│  openrouter.rs  prompt OCR + OSINT, JSON Schema estrito com fallbacks, parser tolerante        │
│  geocode.rs     Nominatim reverse/forward (timeout 12 s)                                      │
│  pipeline.rs    validação, divergência de país, fallback de pin, montagem do resultado         │
│  store.rs       config, histórico, registro de gastos (stats.json), chave no Keychain           │
│  lib.rs         estado, comandos Tauri, eventos de progresso, abertura segura de links         │
└───────────────────────────────────────────────────────────────────────────────────────────────┘
```

Comandos Tauri principais: `get_settings`, `save_api_key`, `remove_api_key`, `save_preferences`, `test_api_key`, `list_windows`, `capture_window`, `analyze_capture`, `get_history`, `get_spend_stats`, `delete_history_item`, `clear_history`, `check_screen_permission`, `request_screen_permission`, `open_external`, `open_screen_permission_settings`.

## Desenvolvimento

```bash
npm install
npm run dev        # http://127.0.0.1:1420 (backend de demonstração no browser)
npm run tauri dev  # app Tauri com backend Rust real
npm run build      # typecheck + build do frontend
```

Fora do Tauri, o Vite em modo desenvolvimento usa um backend de demonstração em `src/lib/mock.ts` com janelas fictícias, um print SVG e resultados simulados. Parâmetros de URL úteis para revisar estados da interface:

| URL | Estado simulado |
| --- | --- |
| `/` | estado inicial e análise em Lisboa |
| `/?nokey=1` | primeira execução sem chave (modal automático) |
| `/?noloc=1` | print sem pistas de localização (“Local incerto”) |
| `/?worst=1` | dados no limite superior do parser (textos longos, 1.284 análises, US$ 12.345,68) |
| modelo personalizado com `fail`, `broken` ou `erro` | falha de API para conferir a tela de erro |

O mock é usado apenas em desenvolvimento; o app empacotado fala exclusivamente com o backend Rust.

## Testes

```bash
# 19 testes unitários e de integração; 1 smoke test manual ignorado
cargo test --manifest-path src-tauri/Cargo.toml

# smoke test manual: lista janelas reais e captura a primeira janela de navegador
# (precisa de um navegador aberto e permissão de Gravação de Tela)
cargo test --manifest-path src-tauri/Cargo.toml live_lists -- --ignored --nocapture

npm run build
```

Os testes de `pipeline.rs` sobem um servidor HTTP local e exercitam o pipeline sem chave real: formato da requisição (modelo, imagem, `response_format`, `usage`, Authorization), fallback `json_schema` → `json_object`, validação reversa, geocodificação direta quando faltam coordenadas e divergência de país com redução de confiança. Os testes de `store.rs` cobrem o registro de gastos: custo informado vs. preço de referência, derivação a partir do histórico e persistência independente do histórico.

A interface foi conferida com Playwright em 1440×900 e 1200×780: estado vazio, filtros de janelas, análise em andamento, resultado, abas com teclado, cópia de coordenadas, hipóteses alternativas no mapa, lightbox, erro, ausência de chave, ausência de localização, dados no limite superior, `prefers-reduced-motion` e ausência de overflow horizontal. A build de release foi aberta no macOS para conferir o modal de primeira execução, listagem real de janelas e derivação do valor gasto a partir do histórico real.

## Estrutura do projeto

```text
.
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig.json
├── LICENSE
├── README.md
├── docs/                          # capturas usadas no README
├── public/favicon.svg
├── src/
│   ├── main.tsx
│   ├── App.tsx                    # estado, atalhos, fluxo de captura e atualização do gasto
│   ├── styles.css                 # tokens, layout, componentes, movimento e responsividade
│   ├── types.ts                   # espelho TypeScript dos modelos Rust
│   ├── lib/
│   │   ├── bridge.ts              # invoke/listen do Tauri ou mock em desenvolvimento
│   │   ├── mock.ts                # backend de demonstração e fixtures de estados
│   │   └── format.ts              # coordenadas, confiança, moeda, links, clipboard
│   └── components/
│       ├── TitleBar.tsx           # toolbar com contexto, ações e status
│       ├── Sidebar.tsx            # trilho de janelas, captura, histórico e valor gasto
│       ├── EmptyState.tsx         # boas-vindas editorial sobre mapa real
│       ├── IdleMap.tsx            # mapa de fundo não interativo + crédito
│       ├── MapCanvas.tsx          # mapa Leaflet, pin, hipóteses, controles e atribuição
│       ├── ResultView.tsx         # canvas + inspetor com abas
│       ├── AnalyzingView.tsx      # etapas da análise e prévia do print
│       ├── ErrorView.tsx          # estado de erro
│       ├── SettingsModal.tsx      # chave, consumo, modelos e privacidade
│       ├── Lightbox.tsx
│       ├── Toasts.tsx
│       └── primitives.tsx         # marca, ícones de navegador, switch, spinner
└── src-tauri/
    ├── Cargo.toml
    ├── tauri.conf.json
    ├── capabilities/default.json
    ├── icons/
    └── src/
        ├── main.rs
        ├── lib.rs
        ├── models.rs              # tipos serializados, SpendStats e modelos curados
        ├── capture.rs             # listagem, captura e preparação da imagem
        ├── openrouter.rs          # prompt, schema, chamada e parser
        ├── geocode.rs             # Nominatim reverse/forward
        ├── pipeline.rs            # validação e montagem do resultado (+ testes HTTP)
        └── store.rs               # config, histórico, gastos e credenciais (+ testes)
```

## Limitações e decisões conhecidas

- A localização é uma **inferência** do modelo a partir do print. A validação no OpenStreetMap confere onde o pin caiu, não se o lugar inferido é o correto; leia a confiança junto com as pistas.
- O OCR é feito pelo mesmo modelo de visão (não há um motor de OCR separado), o que reduz custo e latência e permite usar pistas visuais além do texto.
- Prints sem pistas geográficas retornam “Local incerto”, sem pin, com a confiança limitada a 45%.
- O Nominatim público tem política de uso (1 req/s). O app faz no máximo duas chamadas por análise; para uso intensivo, aponte `GEOGASS_NOMINATIM_BASE_URL` para uma instância própria. Os tiles públicos do OpenStreetMap seguem a mesma lógica: para uso em escala, use um provedor próprio.
- O histórico embute o print em base64 no JSON e é limitado a 12 itens.
- Preços de modelos mudam; a tabela é uma referência de dezembro/2026 e o custo real de cada análise é o informado pela OpenRouter quando disponível.
- **macOS** é a plataforma validada. O código foi estruturado para Windows e Linux (`xcap`, `keyring` com features específicas, abertura de links por plataforma), mas essas plataformas não foram testadas nesta entrega.
- A build local é assinada em modo ad-hoc e não é notarizada; para distribuir fora do próprio Mac, assine com um Developer ID e notarize.

## Licença

Distribuído sob a licença [MIT](LICENSE).
