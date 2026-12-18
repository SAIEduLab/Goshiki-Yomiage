import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { type z } from "zod";
import {
  type AppError,
  AppErrorSchema,
  type AudioClipTarget,
  AudioClipTargetSchema,
  type CatalogResponse,
  CatalogResponseSchema,
  type GameSettings,
  GameSettingsSchema,
  type PlaybackStage,
  PlaybackStageSchema,
  SESSION_UPDATED_EVENT,
  type SessionSnapshot,
  SessionSnapshotSchema,
} from "./types";

export class IpcCallError extends Error {
  public readonly appError: AppError;

  public constructor(appError: AppError) {
    super(appError.code);
    this.name = "IpcCallError";
    this.appError = appError;
  }
}

export function parseAppError(raw: unknown): AppError {
  const direct = AppErrorSchema.safeParse(raw);
  if (direct.success) {
    return direct.data;
  }

  if (typeof raw === "string") {
    try {
      const parsedJson: unknown = JSON.parse(raw);
      const fromJson = AppErrorSchema.safeParse(parsedJson);
      if (fromJson.success) {
        return fromJson.data;
      }
    } catch {
      // Fall through to plain message wrapping.
    }
    return { code: "internal", message: raw };
  }

  if (raw instanceof Error) {
    return { code: "internal", message: raw.message };
  }

  return { code: "internal", message: "予期しないIPCエラーが発生しました。" };
}

async function invokeValidated<T>(
  command: string,
  args: Record<string, unknown> | undefined,
  responseSchema: z.ZodType<T>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = args === undefined ? await invoke(command) : await invoke(command, args);
  } catch (caught: unknown) {
    throw new IpcCallError(parseAppError(caught));
  }

  const parsed = responseSchema.safeParse(raw);
  if (!parsed.success) {
    throw new IpcCallError({
      code: "internal",
      message: `IPC応答スキーマ不一致 (${command}): ${parsed.error.message}`,
    });
  }
  return parsed.data;
}

export interface GoshikiIpcClient {
  getCatalog(): Promise<CatalogResponse>;
  getAudioClip(target: AudioClipTarget): Promise<ArrayBuffer>;
  getSessionSnapshot(): Promise<SessionSnapshot>;
  updateSettings(settings: GameSettings): Promise<SessionSnapshot>;
  startSession(settings: GameSettings): Promise<SessionSnapshot>;
  nextCard(): Promise<SessionSnapshot>;
  pauseSession(): Promise<SessionSnapshot>;
  resumeSession(): Promise<SessionSnapshot>;
  setPlaybackStage(stage: PlaybackStage): Promise<SessionSnapshot>;
  resetSession(): Promise<SessionSnapshot>;
  onSessionUpdated(handler: (snapshot: SessionSnapshot) => void): Promise<UnlistenFn>;
}

export const ipc: GoshikiIpcClient = {
  getCatalog(): Promise<CatalogResponse> {
    return invokeValidated("get_catalog", undefined, CatalogResponseSchema);
  },

  async getAudioClip(target: AudioClipTarget): Promise<ArrayBuffer> {
    const validated = AudioClipTargetSchema.parse(target);
    let raw: unknown;
    try {
      raw = await invoke("get_audio_clip", { target: validated });
    } catch (caught: unknown) {
      throw new IpcCallError(parseAppError(caught));
    }

    if (raw instanceof ArrayBuffer) {
      return raw;
    }
    throw new IpcCallError({
      code: "internal",
      message: "IPC応答スキーマ不一致 (get_audio_clip): ArrayBuffer ではありません。",
    });
  },

  getSessionSnapshot(): Promise<SessionSnapshot> {
    return invokeValidated("get_session_snapshot", undefined, SessionSnapshotSchema);
  },

  updateSettings(settings: GameSettings): Promise<SessionSnapshot> {
    const validated = GameSettingsSchema.parse(settings);
    return invokeValidated(
      "update_settings",
      { settings: validated },
      SessionSnapshotSchema,
    );
  },

  startSession(settings: GameSettings): Promise<SessionSnapshot> {
    const validated = GameSettingsSchema.parse(settings);
    return invokeValidated(
      "start_session",
      { settings: validated },
      SessionSnapshotSchema,
    );
  },

  nextCard(): Promise<SessionSnapshot> {
    return invokeValidated("next_card", undefined, SessionSnapshotSchema);
  },

  pauseSession(): Promise<SessionSnapshot> {
    return invokeValidated("pause_session", undefined, SessionSnapshotSchema);
  },

  resumeSession(): Promise<SessionSnapshot> {
    return invokeValidated("resume_session", undefined, SessionSnapshotSchema);
  },

  setPlaybackStage(stage: PlaybackStage): Promise<SessionSnapshot> {
    const validated = PlaybackStageSchema.parse(stage);
    return invokeValidated(
      "set_playback_stage",
      { stage: validated },
      SessionSnapshotSchema,
    );
  },

  resetSession(): Promise<SessionSnapshot> {
    return invokeValidated("reset_session", undefined, SessionSnapshotSchema);
  },

  onSessionUpdated(handler: (snapshot: SessionSnapshot) => void): Promise<UnlistenFn> {
    return listen<unknown>(SESSION_UPDATED_EVENT, (event) => {
      const parsed = SessionSnapshotSchema.safeParse(event.payload);
      if (parsed.success) {
        handler(parsed.data);
      } else {
        console.error("Invalid session-updated event payload:", parsed.error.message);
      }
    });
  },
};
