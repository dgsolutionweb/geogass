import { IdleMap, MapCredit } from "./IdleMap";

export function EmptyState() {
  return (
    <section className="idle-pane" aria-label="Como funciona">
      <IdleMap />
      <div className="idle-veil" aria-hidden="true" />

      <div className="idle-content">
        <h1 className="idle-title">
          Um print.
          <br />
          <em>Um lugar.</em>
        </h1>
        <p className="idle-lede">
          Escolha uma janela do navegador ao lado. Em um clique, o GeoGass lê os
          textos, cruza as pistas e marca o lugar — ou quase exato — no mapa.
        </p>

        <ol className="idle-steps">
          <li>
            <span className="idle-num">1</span>
            <div>
              <strong>Selecione a janela</strong>
              <p>Navegadores abertos aparecem à esquerda, prontos para capturar.</p>
            </div>
          </li>
          <li>
            <span className="idle-num">2</span>
            <div>
              <strong>Capture</strong>
              <p>O print é redimensionado e lido pelo modelo escolhido.</p>
            </div>
          </li>
          <li>
            <span className="idle-num">3</span>
            <div>
              <strong>Confira o lugar</strong>
              <p>Mapa, pistas, OCR e confiança ficam lado a lado.</p>
            </div>
          </li>
        </ol>
      </div>

      <MapCredit className="idle-credit" />
    </section>
  );
}
