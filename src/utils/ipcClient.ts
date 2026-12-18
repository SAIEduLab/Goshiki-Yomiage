import {
  type GoshikiIpcClient,
  IpcCallError,
  ipc,
  parseAppError,
} from "../contracts/ipc";
import { formatAppError } from "../contracts/types";

export { type GoshikiIpcClient, IpcCallError, formatAppError, ipc, parseAppError };

/**
 * Tauri デスクトップランタイム内で動作しているかを安全に判定する（無検証キャスト不使用）。
 */
export function isTauriRuntimeAvailable(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

/**
 * キャッチした例外から日本語のエラー文言を取り出す。
 */
export function extractErrorMessage(caught: unknown): string {
  if (caught instanceof IpcCallError) {
    return formatAppError(caught.appError);
  }
  return formatAppError(parseAppError(caught));
}
