import { useEffect, useRef } from "react";
import * as L from "leaflet";
import "leaflet/dist/leaflet.css";
import { invoke } from "../lib/bridge";
import { cx } from "../lib/format";

/**
 * A quiet, non-interactive OpenStreetMap backdrop used behind editorial
 * overlays (welcome, analyzing and error states). Keeping it real — instead of
 * a decorative fake map — makes the idle canvas feel like part of the product.
 */
export function IdleMap({ className }: { className?: string }) {
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const map = L.map(container, {
      zoomControl: false,
      attributionControl: false,
      dragging: false,
      touchZoom: false,
      scrollWheelZoom: false,
      doubleClickZoom: false,
      boxZoom: false,
      keyboard: false,
      tapHold: false,
      zoomSnap: 0.25,
      fadeAnimation: false,
      zoomAnimation: false,
      markerZoomAnimation: false,
      inertia: false,
    });

    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      minZoom: 2,
      maxZoom: 19,
    }).addTo(map);

    map.setView([25, -11], 2.25, { animate: false });

    const observer = new ResizeObserver(() => {
      map.invalidateSize({ animate: false });
    });
    observer.observe(container);

    return () => {
      observer.disconnect();
      map.remove();
    };
  }, []);

  return <div ref={containerRef} className={cx("idle-map", className)} aria-hidden="true" />;
}

export function MapCredit({ className }: { className?: string }) {
  return (
    <span className={cx("map-credit", className)}>
      Mapa ©{" "}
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
    </span>
  );
}
