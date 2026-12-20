import { useEffect, useMemo, useRef, useState } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { Crosshair, LocateFixed, MapPinOff, Minus, Plus, X } from "lucide-react";
import type { Alternative, AnalysisResult } from "../types";
import { invoke } from "../lib/bridge";
import { cx, confidencePercent, precisionLabel } from "../lib/format";

interface MapTarget {
  lat: number;
  lon: number;
  zoom: number;
  title: string;
  subtitle: string;
}

interface MapCanvasProps {
  result: AnalysisResult;
  preview: Alternative | null;
  onClearPreview: () => void;
  onOpenPrint: () => void;
}

const PRECISION_ZOOM: Record<string, number> = {
  exact: 17,
  street: 16,
  neighborhood: 14,
  city: 12,
  region: 8,
  country: 5,
  unknown: 11,
};

function zoomForLocation(precision: string, geocodeStatus: string): number {
  const base = PRECISION_ZOOM[precision] ?? 11;
  if (geocodeStatus === "geocoded") return Math.min(base, 12);
  return base;
}

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const PIN_SVG = `
<svg viewBox="0 0 52 62" width="48" height="57" aria-hidden="true">
  <ellipse cx="26" cy="58.5" rx="10.5" ry="3.2" fill="#1B1A18" opacity="0.2"/>
  <path d="M26 3.5 C 15.6 3.5 7.2 11.8 7.2 22.2 C 7.2 35 26 55.5 26 55.5 C 26 55.5 44.8 35 44.8 22.2 C 44.8 11.8 36.4 3.5 26 3.5 Z" fill="#D8542E" stroke="#FBF8F1" stroke-width="2.2"/>
  <circle cx="26" cy="22" r="8.6" fill="#FBF8F1"/>
  <circle cx="26" cy="22" r="4" fill="#1B1A18"/>
</svg>`;

const MARKER_HTML = `<div class="gg-marker"><span class="gg-marker-pin">${PIN_SVG}</span></div>`;

export function MapCanvas({ result, preview, onClearPreview, onOpenPrint }: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const markerRef = useRef<L.Marker | null>(null);
  const hasFocusedOnceRef = useRef(false);
  const reduceMotionRef = useRef(false);
  const [tileFailed, setTileFailed] = useState(false);

  const previewActive = Boolean(
    preview && preview.located && preview.latitude != null && preview.longitude != null,
  );

  const target = useMemo<MapTarget | null>(() => {
    const location = result.location;
    if (previewActive && preview && preview.latitude != null && preview.longitude != null) {
      const title = preview.placeName || preview.city || preview.country || "Hipótese";
      const region = [preview.city, preview.country].filter(Boolean).join(", ");
      return {
        lat: preview.latitude,
        lon: preview.longitude,
        zoom: 13,
        title,
        subtitle: `Hipótese · ${region || "local aproximado"} · ${confidencePercent(preview.confidence)}%`,
      };
    }
    if (!location.located || location.latitude == null || location.longitude == null) {
      return null;
    }
    const primary = location.city || location.placeName || location.country || "Local identificado";
    const title =
      location.country && location.country !== primary
        ? `${primary}, ${location.country}`
        : primary;
    const specifics = [
      location.placeName && location.placeName !== primary ? location.placeName : "",
      location.geocodeStatus === "geocoded" ? precisionLabel(location.precision) : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const confidence = `${confidencePercent(location.confidence)}% de confiança`;
    return {
      lat: location.latitude,
      lon: location.longitude,
      zoom: zoomForLocation(location.precision, location.geocodeStatus),
      title,
      subtitle: specifics ? `${specifics} · ${confidence}` : confidence,
    };
  }, [preview, previewActive, result.location]);

  const targetKey = target
    ? `${target.lat}|${target.lon}|${target.zoom}|${target.title}|${target.subtitle}|${previewActive ? "preview" : "main"}`
    : "none";

  useEffect(() => {
    const container = containerRef.current;
    if (!container || mapRef.current) return;

    reduceMotionRef.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const map = L.map(container, {
      zoomControl: false,
      attributionControl: false,
      minZoom: 2,
      maxZoom: 19,
      worldCopyJump: true,
      zoomSnap: 0.5,
      wheelPxPerZoomLevel: 110,
      zoomAnimation: !reduceMotionRef.current,
      fadeAnimation: !reduceMotionRef.current,
      markerZoomAnimation: false,
    });
    map.setView([24, -14], 2, { animate: false });

    const tiles = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      minZoom: 2,
      maxZoom: 19,
    });
    let loaded = false;
    let errors = 0;
    tiles.on("tileload", () => {
      if (!loaded) {
        loaded = true;
        setTileFailed(false);
      }
    });
    tiles.on("tileerror", () => {
      errors += 1;
      if (!loaded && errors >= 4) setTileFailed(true);
    });
    tiles.addTo(map);

    mapRef.current = map;
    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      markerRef.current = null;
      mapRef.current = null;
      map.remove();
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (markerRef.current) {
      map.removeLayer(markerRef.current);
      markerRef.current = null;
    }

    if (!target) {
      hasFocusedOnceRef.current = false;
      map.setView([24, -14], 2, { animate: false });
      return;
    }

    const icon = L.divIcon({
      className: "gg-marker-wrap",
      html: MARKER_HTML,
      iconSize: [48, 57],
      iconAnchor: [24, 57],
      tooltipAnchor: [0, -62],
    });
    const marker = L.marker([target.lat, target.lon], {
      icon,
      keyboard: false,
      riseOnHover: true,
    }).addTo(map);

    marker.bindTooltip(
      `<strong>${escapeHtml(target.title)}</strong><span>${escapeHtml(target.subtitle)}</span>`,
      {
        permanent: true,
        direction: "top",
        offset: [0, -8],
        opacity: 1,
        className: "gg-tooltip",
      },
    );
    markerRef.current = marker;

    const coordinates: L.LatLngExpression = [target.lat, target.lon];
    if (!hasFocusedOnceRef.current || reduceMotionRef.current) {
      map.setView(coordinates, target.zoom, { animate: false });
    } else {
      map.flyTo(coordinates, target.zoom, {
        duration: 0.85,
        easeLinearity: 0.26,
      });
    }
    hasFocusedOnceRef.current = true;
  }, [target, targetKey]);

  const focusTarget = () => {
    const map = mapRef.current;
    if (!map || !target) return;
    if (reduceMotionRef.current) {
      map.setView([target.lat, target.lon], target.zoom, { animate: false });
    } else {
      map.flyTo([target.lat, target.lon], target.zoom, {
        duration: 0.6,
        easeLinearity: 0.3,
      });
    }
  };

  return (
    <div className={cx("map-canvas", previewActive && "is-preview")}>
      <div ref={containerRef} className="leaflet-host" aria-label="Mapa do local identificado" />

      <div className="map-attribution">
        ©{" "}
        <a
          href="https://www.openstreetmap.org/copyright"
          onClick={(event) => {
            event.preventDefault();
            void invoke("open_external", {
              url: "https://www.openstreetmap.org/copyright",
            }).catch(() => undefined);
          }}
        >
          OpenStreetMap
        </a>{" "}
        contributors
      </div>

      <div className="map-controls" role="group" aria-label="Controles do mapa">
        <button
          type="button"
          onClick={() => mapRef.current?.zoomIn()}
          aria-label="Aproximar mapa"
          title="Aproximar"
        >
          <Plus size={15} strokeWidth={2} />
        </button>
        <button
          type="button"
          onClick={() => mapRef.current?.zoomOut()}
          aria-label="Afastar mapa"
          title="Afastar"
        >
          <Minus size={15} strokeWidth={2} />
        </button>
        {target && (
          <button
            type="button"
            onClick={focusTarget}
            aria-label="Centralizar no pin"
            title="Centralizar no pin"
          >
            <LocateFixed size={14} strokeWidth={1.9} />
          </button>
        )}
      </div>

      {previewActive && preview && (
        <div className="map-preview-chip" role="status">
          <Crosshair size={12} aria-hidden="true" />
          <span>
            Hipótese: <strong>{preview.placeName || preview.city || preview.country}</strong>
          </span>
          <button
            type="button"
            onClick={onClearPreview}
            aria-label="Voltar ao pin principal"
            title="Voltar ao pin principal"
          >
            <X size={12} />
          </button>
        </div>
      )}

      {!target && (
        <div className="map-no-pin">
          <MapPinOff size={20} aria-hidden="true" />
          <strong>Sem pin confiável</strong>
          <p>O modelo não encontrou pistas suficientes para posicionar este lugar no mapa.</p>
        </div>
      )}

      {tileFailed && (
        <div className="map-tile-warning" role="status">
          Mapa base indisponível sem internet — o pin continua na posição correta.
        </div>
      )}

      <button
        type="button"
        className="print-chip"
        onClick={onOpenPrint}
        title="Ampliar print capturado"
      >
        <span className="print-chip-thumb">
          <img src={result.screenshot} alt="" draggable={false} />
        </span>
        <span className="print-chip-copy">
          <span className="print-chip-label">Print</span>
          <strong>{result.window.appName}</strong>
        </span>
      </button>
    </div>
  );
}
