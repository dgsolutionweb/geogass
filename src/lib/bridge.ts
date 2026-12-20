import { invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import * as mock from "./mock";

export const isTauri =
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

const userAgent = typeof navigator !== "undefined" ? navigator.userAgent : "";

export const isMacPlatform = /Mac/i.test(userAgent);
export const isWindowsPlatform = /Win/i.test(userAgent);
export const isLinuxPlatform =
  !isMacPlatform && !isWindowsPlatform && /Linux|X11/i.test(userAgent);

/**
 * Calls a Rust command through Tauri's IPC. When the Vite dev server is opened
 * in a normal browser (for visual checks), a mock backend answers the same
 * commands. A production build opened outside Tauri fails loudly instead.
 */
export async function invoke<T>(
  command: string,
  args?: Record<string, unknown>,
): Promise<T> {
  if (isTauri) {
    return tauriInvoke<T>(command, args);
  }
  if (import.meta.env.DEV) {
    return mock.invoke<T>(command, args ?? {});
  }
  throw new Error("Este recurso só funciona dentro do aplicativo GeoGass.");
}

export async function listen<T>(
  event: string,
  handler: (payload: T) => void,
): Promise<() => void> {
  if (isTauri) {
    return tauriListen<T>(event, (e) => handler(e.payload));
  }
  if (import.meta.env.DEV) {
    return mock.listen<T>(event, handler);
  }
  return () => undefined;
}
