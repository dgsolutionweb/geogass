/**
 * Browser-only mock backend used by `npm run dev` outside Tauri (and by the
 * Playwright visual checks). In the real app every command below is handled by
 * Rust. This module is never bundled into the production build path unless the
 * developer explicitly opens the Vite dev server in a browser.
 */
import type {
  AnalysisResult,
  CaptureResult,
  ConnectionInfo,
  ModelOption,
  ProgressEvent,
  SettingsView,
  WindowInfo,
  WindowsResponse,
} from "../types";

const MODELS: ModelOption[] = [
  {
    id: "google/gemini-3.1-flash-lite",
    name: "Gemini 3.1 Flash Lite",
    provider: "Google",
    tagline: "Melhor leitura de textos pequenos e sinais visuais.",
    badge: "Recomendado",
    inputPerMillion: 0.25,
    outputPerMillion: 1.5,
    approxCostUsd: 0.002,
  },
  {
    id: "google/gemini-2.5-flash-lite",
    name: "Gemini 2.5 Flash Lite",
    provider: "Google",
    tagline: "Muito rápido e ainda mais barato por análise.",
    badge: "Mais econômico",
    inputPerMillion: 0.1,
    outputPerMillion: 0.4,
    approxCostUsd: 0.0006,
  },
  {
    id: "qwen/qwen3-vl-30b-a3b-instruct",
    name: "Qwen3 VL 30B",
    provider: "Qwen",
    tagline: "Forte em textos em chinês, japonês e coreano.",
    badge: null,
    inputPerMillion: 0.15,
    outputPerMillion: 0.6,
    approxCostUsd: 0.0009,
  },
  {
    id: "openai/gpt-5-nano",
    name: "GPT-5 Nano",
    provider: "OpenAI",
    tagline: "Econômico e consistente em páginas em inglês.",
    badge: null,
    inputPerMillion: 0.05,
    outputPerMillion: 0.4,
    approxCostUsd: 0.0005,
  },
  {
    id: "mistralai/mistral-small-3.2-24b-instruct",
    name: "Mistral Small 3.2",
    provider: "Mistral",
    tagline: "Ultrarrápido; bom para rascunhos e testes.",
    badge: null,
    inputPerMillion: 0.075,
    outputPerMillion: 0.2,
    approxCostUsd: 0.0004,
  },
];

const WINDOWS: WindowInfo[] = [
  {
    id: 8142,
    title: "48 horas em Lisboa: o roteiro que eu faria de novo — Blog da Marta",
    appName: "Google Chrome",
    browser: "chrome",
    width: 1440,
    height: 900,
  },
  {
    id: 7710,
    title: "Onde comer bem em Lisboa sem gastar muito — Guia 2026",
    appName: "Arc",
    browser: "arc",
    width: 1280,
    height: 820,
  },
  {
    id: 6903,
    title: "Notas de viagem: Porto, Douro e o melhor pastel de nata",
    appName: "Safari",
    browser: "safari",
    width: 1366,
    height: 860,
  },
  {
    id: 5501,
    title: "Chill mix para trabalhar — playlist",
    appName: "Spotify",
    browser: "app",
    width: 1180,
    height: 760,
  },
  {
    id: 4410,
    title: "Rascunhos de roteiro",
    appName: "Notas",
    browser: "app",
    width: 900,
    height: 640,
  },
];

const query = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : new URLSearchParams();
const noKey = query.has("nokey");
const noLocation = query.has("noloc");
const worstCase = query.has("worst");

let settings: SettingsView = {
  hasApiKey: !noKey,
  keySource: noKey ? "none" : "keychain",
  keyHint: noKey ? null : "••••7c2a",
  model: MODELS[0].id,
  saveHistory: true,
  models: MODELS,
  spend: {
    totalCostUsd: 0,
    analysisCount: 0,
    lastCostUsd: null,
    lastAnalysisAt: null,
  },
  version: "0.1.0",
};

const history: AnalysisResult[] = [];
const pending = new Map<string, CaptureResult>();
const listeners = new Map<string, Set<(payload: unknown) => void>>();
let captureCounter = 0;
const delay = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));

function emit<T>(event: string, payload: T) {
  listeners.get(event)?.forEach((handler) => handler(payload));
}

function modelName(id: string): string {
  return MODELS.find((m) => m.id === id)?.name ?? id;
}

const MOCK_SCREENSHOT_SVG = `
<svg xmlns="http://www.w3.org/2000/svg" width="1440" height="900" viewBox="0 0 1440 900">
  <defs>
    <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#F6D2B4"/><stop offset="0.62" stop-color="#F0B48B"/><stop offset="1" stop-color="#E7A17A"/>
    </linearGradient>
    <linearGradient id="river" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0" stop-color="#8FB8BE"/><stop offset="1" stop-color="#B4D2D1"/>
    </linearGradient>
    <clipPath id="hero"><rect x="190" y="326" width="1060" height="300" rx="22"/></clipPath>
  </defs>
  <rect width="1440" height="900" fill="#F7F2E8"/>
  <!-- browser chrome -->
  <rect width="1440" height="88" fill="#E9E4DA"/>
  <circle cx="28" cy="30" r="7" fill="#FF5F57"/><circle cx="50" cy="30" r="7" fill="#FEBC2E"/><circle cx="72" cy="30" r="7" fill="#28C840"/>
  <rect x="160" y="12" width="470" height="42" rx="12" fill="#F9F6F0"/>
  <circle cx="186" cy="33" r="6" fill="#E06436"/>
  <text x="200" y="38" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#2B3831">48 horas em Lisboa: o roteiro que eu faria de novo</text>
  <rect x="652" y="12" width="610" height="42" rx="14" fill="#DDD7CB"/>
  <text x="700" y="38" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#46534C">blogdamarta.com.br/lisboa-fim-de-semana</text>
  <circle cx="1380" cy="33" r="14" fill="#C9C1B2"/>
  <!-- site header -->
  <text x="190" y="154" font-family="Georgia, serif" font-size="19" font-weight="700" letter-spacing="3" fill="#C65228">BLOG DA MARTA</text>
  <text x="1094" y="154" font-family="Helvetica, Arial, sans-serif" font-size="15" letter-spacing="1.5" fill="#5C655E">ROTEIROS   DICAS   SOBRE</text>
  <line x1="190" y1="176" x2="1250" y2="176" stroke="#D8D0C2" stroke-width="1.5"/>
  <!-- headline -->
  <text x="186" y="262" font-family="Georgia, serif" font-size="82" font-weight="700" letter-spacing="-2" fill="#1E2B25">48 horas em Lisboa</text>
  <text x="190" y="300" font-family="Helvetica, Arial, sans-serif" font-size="21" fill="#536057">O roteiro que eu faria de novo — sem fila, sem pressa e com pastel de nata no caminho.</text>
  <!-- hero illustration -->
  <g clip-path="url(#hero)">
    <rect x="190" y="326" width="1060" height="300" fill="url(#sky)"/>
    <circle cx="980" cy="426" r="64" fill="#FBE2C2" opacity="0.9"/>
    <!-- skyline -->
    <rect x="220" y="458" width="150" height="168" fill="#E8A07A"/>
    <rect x="370" y="420" width="110" height="206" fill="#F2C58F"/>
    <rect x="480" y="472" width="170" height="154" fill="#DD8A66"/>
    <rect x="650" y="436" width="130" height="190" fill="#F4D4A8"/>
    <rect x="780" y="476" width="150" height="150" fill="#E9A583"/>
    <rect x="930" y="444" width="140" height="182" fill="#F0BE8D"/>
    <rect x="1070" y="482" width="170" height="144" fill="#DB8764"/>
    <!-- roofs -->
    <polygon points="360,420 425,382 490,420" fill="#B85739"/>
    <polygon points="640,436 715,392 790,436" fill="#C15F3F"/>
    <polygon points="920,444 1000,400 1080,444" fill="#B85739"/>
    <!-- windows -->
    <g fill="#3E4B43" opacity="0.72">
      <rect x="250" y="490" width="18" height="24" rx="2"/><rect x="290" y="490" width="18" height="24" rx="2"/><rect x="330" y="490" width="18" height="24" rx="2"/>
      <rect x="250" y="540" width="18" height="24" rx="2"/><rect x="290" y="540" width="18" height="24" rx="2"/><rect x="330" y="540" width="18" height="24" rx="2"/>
      <rect x="402" y="456" width="18" height="24" rx="2"/><rect x="442" y="456" width="18" height="24" rx="2"/>
      <rect x="402" y="506" width="18" height="24" rx="2"/><rect x="442" y="506" width="18" height="24" rx="2"/>
      <rect x="510" y="504" width="20" height="26" rx="2"/><rect x="556" y="504" width="20" height="26" rx="2"/><rect x="602" y="504" width="20" height="26" rx="2"/>
      <rect x="510" y="556" width="20" height="26" rx="2"/><rect x="556" y="556" width="20" height="26" rx="2"/><rect x="602" y="556" width="20" height="26" rx="2"/>
      <rect x="680" y="474" width="20" height="26" rx="2"/><rect x="728" y="474" width="20" height="26" rx="2"/>
      <rect x="680" y="526" width="20" height="26" rx="2"/><rect x="728" y="526" width="20" height="26" rx="2"/>
      <rect x="812" y="508" width="20" height="24" rx="2"/><rect x="856" y="508" width="20" height="24" rx="2"/><rect x="900" y="508" width="20" height="24" rx="2"/>
      <rect x="960" y="480" width="20" height="26" rx="2"/><rect x="1006" y="480" width="20" height="26" rx="2"/>
      <rect x="1100" y="512" width="20" height="26" rx="2"/><rect x="1146" y="512" width="20" height="26" rx="2"/><rect x="1192" y="512" width="20" height="26" rx="2"/>
    </g>
    <!-- tram -->
    <rect x="520" y="544" width="168" height="42" rx="8" fill="#F2B632"/>
    <rect x="532" y="552" width="30" height="20" rx="3" fill="#FFF4D6"/><rect x="570" y="552" width="30" height="20" rx="3" fill="#FFF4D6"/><rect x="608" y="552" width="30" height="20" rx="3" fill="#FFF4D6"/><rect x="646" y="552" width="30" height="20" rx="3" fill="#FFF4D6"/>
    <text x="544" y="578" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="700" fill="#3A3423">ELÉTRICO 28</text>
    <line x1="500" y1="540" x2="710" y2="540" stroke="#4A4035" stroke-width="2"/>
    <!-- river -->
    <rect x="190" y="596" width="1060" height="44" fill="url(#river)"/>
    <path d="M240 616 q30 -8 60 0 t60 0 M840 618 q30 -8 60 0 t60 0 M1080 612 q24 -7 48 0 t48 0" stroke="#D7E8E5" stroke-width="3" fill="none" opacity="0.75" stroke-linecap="round"/>
  </g>
  <!-- caption -->
  <text x="190" y="652" font-family="Helvetica, Arial, sans-serif" font-size="14" font-style="italic" fill="#7A827A">Praça do Comércio ao entardecer, vista da Rua Augusta · foto da autora</text>
  <!-- body -->
  <g fill="#4B5850">
    <rect x="190" y="696" width="650" height="13" rx="6.5" opacity="0.55"/><rect x="190" y="722" width="620" height="13" rx="6.5" opacity="0.55"/><rect x="190" y="748" width="560" height="13" rx="6.5" opacity="0.55"/>
  </g>
  <!-- callout -->
  <rect x="190" y="786" width="660" height="76" rx="14" fill="#FBEDE3"/>
  <rect x="190" y="786" width="7" height="76" rx="3.5" fill="#E06436"/>
  <text x="220" y="818" font-family="Helvetica, Arial, sans-serif" font-size="19" font-weight="700" fill="#2A362F">Onde ficar: Baixa, a duas quadras da Rua Augusta, 1200.</text>
  <text x="220" y="844" font-family="Helvetica, Arial, sans-serif" font-size="16" fill="#6B5A4E">Perto do Elétrico 28 e do Miradouro da Senhora do Monte.</text>
  <!-- sidebar card -->
  <rect x="906" y="696" width="344" height="166" rx="18" fill="#17312A"/>
  <text x="934" y="732" font-family="Helvetica, Arial, sans-serif" font-size="13" font-weight="700" letter-spacing="2" fill="#F2A37D">DICA DA MARTA</text>
  <text x="934" y="766" font-family="Georgia, serif" font-size="23" fill="#F7F2E8">Pegue o Elétrico 28</text>
  <text x="934" y="794" font-family="Georgia, serif" font-size="23" fill="#F7F2E8">antes das 9h.</text>
  <text x="934" y="828" font-family="Helvetica, Arial, sans-serif" font-size="15" fill="#B9C9C0">Desça em Alfama e volte a pé.</text>
</svg>`;

const MOCK_SCREENSHOT = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(MOCK_SCREENSHOT_SVG.trim())}`;

function buildNoLocationResult(capture: CaptureResult, model: string): AnalysisResult {
  return {
    id: `mock-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    elapsedMs: 2310,
    window: capture.window,
    model,
    screenshot: capture.screenshot,
    summary:
      "O print parece ser uma página genérica de configurações, sem endereços, domínios regionais ou outros indícios de lugar.",
    location: {
      located: false,
      placeName: "",
      city: "",
      region: "",
      country: "",
      countryCode: "",
      latitude: null,
      longitude: null,
      confidence: 0.28,
      precision: "unknown",
      geocodeStatus: "none",
      mapContext: null,
    },
    evidence: [
      {
        clue: "Aparência do sistema · Tema claro",
        kind: "text",
        why: "Texto de interface genérico, sem referência regional.",
      },
      {
        clue: "Idioma da página: português",
        kind: "language",
        why: "Ajuda a estimar a região, mas não define cidade ou país.",
      },
    ],
    alternatives: [],
    limitations: [
      "Nenhuma pista geográfica explícita foi encontrada no print.",
      "O idioma sozinho não é suficiente para um pin confiável.",
    ],
    usage: { promptTokens: 1920, completionTokens: 420, totalTokens: 2340, costUsd: 0.00105 },
    ocrText: `Configurações
Aparência do sistema
Tema claro
Tamanho do texto: padrão
Mostrar animações
Idioma da página: português`,
  };
}

/** Dev-only stress fixture: realistic upper bounds from the Rust parser. */
function applyWorstCase(result: AnalysisResult): AnalysisResult {
  return {
    ...result,
    model: "custom-provider/very-long-vision-model-name-for-worst-case",
    window: {
      ...result.window,
      title:
        "San Fernando del Valle de Catamarca: guia completo de viagem, onde comer, onde ficar e o que fazer em quatro dias — Revista Viajar Sem Pressa",
    },
    summary:
      "O print reúne um roteiro detalhado por San Fernando del Valle de Catamarca, na Argentina, com endereços na Avenida Presidente Hipólito Yrigoyen e referências à Ruta Nacional 38. O pin fica no centro da cidade, mas as pistas também poderiam apontar para localidades vizinhas do vale.",
    location: {
      ...result.location,
      placeName: "Avenida Presidente Hipólito Yrigoyen 1234, esquina com Rua Sarmiento, Centro",
      city: "San Fernando del Valle de Catamarca",
      region: "Catamarca",
      country: "Argentina",
      countryCode: "AR",
      latitude: -28.4696,
      longitude: -65.7852,
      confidence: 0.58,
      precision: "street",
      mapContext: {
        formattedAddress:
          "Avenida Presidente Hipólito Yrigoyen 1234, San Fernando del Valle de Catamarca, Departamento Capital, Provincia de Catamarca, Argentina",
        reverseCity: "San Fernando del Valle de Catamarca",
        reverseRegion: "Catamarca",
        reverseCountry: "Argentina",
        reverseCountryCode: "AR",
      },
    },
    evidence: [
      {
        clue:
          "https://www.patagonia-argentina.com.ar/guia/verano-2026/catamarca/ruta-nacional-38?utm_source=boletim&utm_medium=email",
        kind: "domain",
        why: "URL longa sem espaços, com domínio .com.ar e caminho que cita Catamarca e a Ruta Nacional 38.",
      },
      {
        clue: "Avenida Presidente Hipólito Yrigoyen 1234 — San Fernando del Valle de Catamarca",
        kind: "text",
        why: "Endereço completo com logradouro, número, cidade e província.",
      },
      {
        clue: "Catedral Basílica de Nossa Senhora do Vale e Praça 25 de Mayo",
        kind: "landmark",
        why: "Dois pontos centrais da cidade argentina citados no roteiro.",
      },
      {
        clue: "Café com medialunas: US$ 4,00 · 12:30 · 28°C",
        kind: "visual",
        why: "Moeda argentina, preço local, horário e temperatura típica de verão.",
      },
      {
        clue: "塞罗·德·拉·克鲁斯 / Cerro de la Cruz",
        kind: "language",
        why: "Texto bilíngue em mandarim e espanhol usado em guias de turismo.",
      },
      {
        clue: "🧭 Dica do guia: leve água e protetor solar",
        kind: "other",
        why: "Aviso típico de passeios de trilha na região.",
      },
    ],
    alternatives: [
      {
        located: true,
        placeName: "San Miguel de Tucumán, centro histórico",
        city: "San Miguel de Tucumán",
        region: "Tucumán",
        country: "Argentina",
        latitude: -26.8241,
        longitude: -65.2226,
        confidence: 0.17,
      },
      {
        located: true,
        placeName: "Villa de Merlo",
        city: "Villa de Merlo",
        region: "San Luis",
        country: "Argentina",
        latitude: -32.3422,
        longitude: -65.0139,
        confidence: 0.04,
      },
      {
        located: false,
        placeName: "Salta capital (sem coordenadas confiáveis)",
        city: "Salta",
        region: "Salta",
        country: "Argentina",
        latitude: null,
        longitude: null,
        confidence: 0.02,
      },
    ],
    limitations: [
      "As coordenadas do pin ficam em Catamarca, mas o modelo também citou Tucumán; confira as pistas antes de confiar no pin.",
      "O endereço exato pode variar em uma ou duas quadras porque o número 1234 não aparece claramente no texto.",
    ],
    usage: { promptTokens: 2480, completionTokens: 910, totalTokens: 3390, costUsd: 0.0123 },
    ocrText: `REVISTA VIAJAR SEM PRESSA · EDIÇÃO VERÃO 2026
Quatro dias em San Fernando del Valle de Catamarca
Avenida Presidente Hipólito Yrigoyen 1234 — San Fernando del Valle de Catamarca, Catamarca, Argentina
Ruta Nacional 38 · Cerro de la Cruz · Praça 25 de Mayo · Catedral Basílica
https://www.patagonia-argentina.com.ar/guia/verano-2026/catamarca/ruta-nacional-38?utm_source=boletim&utm_medium=email
"Café com medialunas: US$ 4,00 · 12:30 · 28°C"
塞罗·德·拉·克鲁斯 / Cerro de la Cruz
🧭 Dica do guia: leve água e protetor solar`,
  };
}

function buildMockResult(capture: CaptureResult, model: string): AnalysisResult {
  if (noLocation) return buildNoLocationResult(capture, model);
  if (worstCase) return applyWorstCase(baseMockResult(capture, model));
  return baseMockResult(capture, model);
}

function baseMockResult(capture: CaptureResult, model: string): AnalysisResult {
  return {
    id: `mock-${Date.now().toString(36)}`,
    createdAt: new Date().toISOString(),
    elapsedMs: 2840,
    window: capture.window,
    model,
    screenshot: capture.screenshot,
    summary:
      "O print mostra um roteiro em Lisboa, com endereço na Rua Augusta e o Elétrico 28. O pin fica na Baixa, a poucos passos da Praça do Comércio.",
    location: {
      located: true,
      placeName: "Rua Augusta, Baixa",
      city: "Lisboa",
      region: "Lisboa",
      country: "Portugal",
      countryCode: "PT",
      latitude: 38.7106,
      longitude: -9.1369,
      confidence: 0.87,
      precision: "street",
      geocodeStatus: "validated",
      mapContext: {
        formattedAddress: "Rua Augusta 1200, 1100-053 Lisboa, Portugal",
        reverseCity: "Lisboa",
        reverseRegion: "Lisboa",
        reverseCountry: "Portugal",
        reverseCountryCode: "PT",
      },
    },
    evidence: [
      {
        clue: "Rua Augusta, 1200 · Lisboa",
        kind: "text",
        why: "Endereço explícito no corpo do texto, com rua e cidade.",
      },
      {
        clue: "Elétrico 28",
        kind: "landmark",
        why: "Linha histórica que liga Martim Moniz à Estrela, em Lisboa.",
      },
      {
        clue: "Praça do Comércio ao entardecer",
        kind: "landmark",
        why: "Praça à beira do Tejo, ligada à Baixa pela Rua Augusta.",
      },
      {
        clue: "Miradouro da Senhora do Monte",
        kind: "landmark",
        why: "Mirante conhecido em Lisboa, citado na dica de roteiro.",
      },
      {
        clue: "blogdamarta.com.br",
        kind: "domain",
        why: "Domínio .com.br e texto em português do Brasil.",
      },
    ],
    alternatives: [
      {
        located: true,
        placeName: "Praça do Comércio",
        city: "Lisboa",
        region: "Lisboa",
        country: "Portugal",
        latitude: 38.7075,
        longitude: -9.1364,
        confidence: 0.08,
      },
      {
        located: true,
        placeName: "Alfama",
        city: "Lisboa",
        region: "Lisboa",
        country: "Portugal",
        latitude: 38.7118,
        longitude: -9.13,
        confidence: 0.03,
      },
    ],
    limitations: [],
    usage: { promptTokens: 1980, completionTokens: 760, totalTokens: 2740, costUsd: 0.00164 },
    ocrText: `BLOG DA MARTA
ROTEIROS   DICAS   SOBRE

48 horas em Lisboa
O roteiro que eu faria de novo — sem fila, sem pressa e com pastel de nata no caminho.

Praça do Comércio ao entardecer, vista da Rua Augusta · foto da autora

Onde ficar: Baixa, a duas quadras da Rua Augusta, 1200.
Perto do Elétrico 28 e do Miradouro da Senhora do Monte.

DICA DA MARTA
Pegue o Elétrico 28 antes das 9h.
Desça em Alfama e volte a pé.

blogdamarta.com.br/lisboa-fim-de-semana`,
  };
}

function cloneSettings(): SettingsView {
  return { ...settings, models: settings.models.map((m) => ({ ...m })) };
}

async function handleCommand<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  switch (cmd) {
    case "get_settings":
      return cloneSettings() as T;
    case "save_api_key": {
      await delay(450);
      const key = String(args.apiKey ?? "").trim();
      if (!key.startsWith("sk-or-")) throw new Error('A chave da OpenRouter começa com "sk-or-". Confira o valor copiado.');
      if (key.length < 24) throw new Error("A chave parece incompleta. Copie novamente em openrouter.ai/keys.");
      settings = { ...settings, hasApiKey: true, keySource: "keychain", keyHint: `••••${key.slice(-4)}` };
      return cloneSettings() as T;
    }
    case "remove_api_key": {
      await delay(250);
      settings = { ...settings, hasApiKey: false, keySource: "none", keyHint: null };
      return cloneSettings() as T;
    }
    case "save_preferences": {
      await delay(200);
      const model = String(args.model ?? "").trim();
      if (!/^[A-Za-z0-9._:/-]+$/.test(model)) throw new Error('ID de modelo inválido. Use o formato "provedor/modelo", sem espaços.');
      settings = { ...settings, model, saveHistory: Boolean(args.saveHistory) };
      return cloneSettings() as T;
    }
    case "test_api_key": {
      await delay(750);
      const typed = String(args.apiKey ?? "").trim();
      const exists = typed.length > 0 || settings.hasApiKey;
      if (!exists) {
        return { ok: false, message: "Nenhuma chave configurada ainda.", label: null, usageUsd: null, limitUsd: null, limitRemainingUsd: null } satisfies ConnectionInfo as T;
      }
      if (typed && !typed.startsWith("sk-or-")) {
        return { ok: false, message: 'A chave da OpenRouter começa com "sk-or-".', label: null, usageUsd: null, limitUsd: null, limitRemainingUsd: null } satisfies ConnectionInfo as T;
      }
      return {
        ok: true,
        message: "Chave válida · US$ 0,42 usados de US$ 10,00 de limite.",
        label: "GeoGass (preview)",
        usageUsd: 0.42,
        limitUsd: 10,
        limitRemainingUsd: 9.58,
      } satisfies ConnectionInfo as T;
    }
    case "list_windows": {
      await delay(280);
      const includeAll = Boolean(args.includeAll);
      const windows = includeAll ? WINDOWS : WINDOWS.filter((w) => w.browser !== "app");
      return { windows, screenCaptureGranted: true, platform: "macos" } satisfies WindowsResponse as T;
    }
    case "capture_window": {
      await delay(650);
      const windowId = Number(args.windowId);
      const target = WINDOWS.find((w) => w.id === windowId);
      if (!target) throw new Error("A janela selecionada não está mais disponível. Atualize a lista e escolha outra.");
      captureCounter += 1;
      const capture: CaptureResult = {
        captureId: `mock-capture-${captureCounter}`,
        window: target,
        screenshot: MOCK_SCREENSHOT,
        width: 1440,
        height: 900,
        originalWidth: 2880,
        originalHeight: 1800,
      };
      pending.set(capture.captureId, capture);
      return capture as T;
    }
    case "analyze_capture": {
      const capture = pending.get(String(args.captureId));
      if (!capture) throw new Error("A captura expirou. Capture a janela novamente.");
      pending.delete(String(args.captureId));
      const model = String(args.model ?? settings.model);

      emit<ProgressEvent>("analysis-progress", {
        stage: "ocr",
        title: "Lendo textos e pistas",
        detail: `OCR e geolocalização com ${modelName(model)}`,
      });
      await delay(1150);
      emit<ProgressEvent>("analysis-progress", {
        stage: "geocoding",
        title: "Confirmando o local no mapa",
        detail: "Cruzando as coordenadas com o OpenStreetMap",
      });
      await delay(1050);

      // Lets UI checks exercise the error state with a custom model id.
      if (/fail|broken|erro/i.test(model)) {
        throw new Error("Chave da OpenRouter inválida ou revogada. Atualize a chave em Configurações.");
      }

      const result = buildMockResult(capture, model);
      const cost = result.usage?.costUsd ?? 0;
      settings = {
        ...settings,
        spend: {
          totalCostUsd: Math.round((settings.spend.totalCostUsd + cost) * 1_000_000) / 1_000_000,
          analysisCount: settings.spend.analysisCount + 1,
          lastCostUsd: cost,
          lastAnalysisAt: result.createdAt,
        },
      };
      if (settings.saveHistory) history.unshift(result);
      return result as T;
    }
    case "get_history":
      return [...history] as T;
    case "get_spend_stats":
      if (worstCase) {
        return {
          totalCostUsd: 12345.6789,
          analysisCount: 1284,
          lastCostUsd: 0.0123,
          lastAnalysisAt: new Date().toISOString(),
        } as T;
      }
      return { ...settings.spend } as T;
    case "delete_history_item": {
      const id = String(args.id);
      const index = history.findIndex((item) => item.id === id);
      if (index >= 0) history.splice(index, 1);
      return [...history] as T;
    }
    case "clear_history":
      history.length = 0;
      return [] as T;
    case "check_screen_permission":
    case "request_screen_permission":
      return true as T;
    case "open_external": {
      // Exposed only in the dev mock so UI checks can assert intercepted links.
      (window as unknown as { __lastExternalUrl?: string }).__lastExternalUrl = String(
        args.url ?? "",
      );
      return undefined as T;
    }
    case "open_screen_permission_settings":
      return undefined as T;
    default:
      throw new Error(`Comando de preview desconhecido: ${cmd}`);
  }
}

export async function invoke<T>(cmd: string, args: Record<string, unknown> = {}): Promise<T> {
  return handleCommand<T>(cmd, args);
}

export async function listen<T>(event: string, handler: (payload: T) => void): Promise<() => void> {
  const set = listeners.get(event) ?? new Set();
  set.add(handler as (payload: unknown) => void);
  listeners.set(event, set);
  return () => {
    set.delete(handler as (payload: unknown) => void);
  };
}
