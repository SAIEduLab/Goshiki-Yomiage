#![cfg_attr(test, allow(clippy::unwrap_used, clippy::expect_used))]

pub mod audio_assets;
pub mod data;
pub mod domain;

use std::sync::Mutex;

use tauri::{AppHandle, Emitter, State};

use crate::domain::session::SessionEngine;
use crate::domain::types::{
    AppError, AudioClipTarget, CatalogResponse, GameSettings, PlaybackStage, SESSION_UPDATED_EVENT,
    SessionSnapshot,
};

/// Tauri アプリケーション共有状態（純粋ドメインセッションエンジン）
#[derive(Debug)]
pub struct AppState {
    engine: Mutex<SessionEngine>,
}

impl Default for AppState {
    fn default() -> Self {
        let engine = SessionEngine::new(data::joka(), GameSettings::default());
        Self {
            engine: Mutex::new(engine),
        }
    }
}

impl AppState {
    fn lock_engine(&self) -> Result<std::sync::MutexGuard<'_, SessionEngine>, AppError> {
        self.engine.lock().map_err(|_| AppError::Internal {
            message: "セッション状態のロック取得に失敗しました".to_owned(),
        })
    }

    fn snapshot(&self) -> Result<SessionSnapshot, AppError> {
        Ok(self.lock_engine()?.snapshot())
    }

    fn update_settings_inner(&self, settings: GameSettings) -> Result<SessionSnapshot, AppError> {
        self.lock_engine()?.update_settings(settings)
    }

    fn start_session_inner(&self, settings: GameSettings) -> Result<SessionSnapshot, AppError> {
        let poems = data::all_poems();
        let joka = data::joka();
        self.lock_engine()?.start_session(&poems, joka, settings)
    }

    fn next_card_inner(&self) -> Result<SessionSnapshot, AppError> {
        self.lock_engine()?.next_card()
    }

    fn pause_session_inner(&self) -> Result<SessionSnapshot, AppError> {
        self.lock_engine()?.pause_session()
    }

    fn resume_session_inner(&self) -> Result<SessionSnapshot, AppError> {
        self.lock_engine()?.resume_session()
    }

    fn set_playback_stage_inner(&self, stage: PlaybackStage) -> Result<SessionSnapshot, AppError> {
        self.lock_engine()?.set_playback_stage(stage)
    }

    fn reset_session_inner(&self) -> Result<SessionSnapshot, AppError> {
        Ok(self.lock_engine()?.reset_session(data::joka()))
    }
}

fn emit_snapshot(app: &AppHandle, snapshot: &SessionSnapshot) {
    let _ = app.emit(SESSION_UPDATED_EVENT, snapshot);
}

#[tauri::command]
fn get_catalog() -> CatalogResponse {
    CatalogResponse {
        poems: data::all_poems(),
        joka: data::joka(),
        color_counts: data::color_counts(),
        audio_meta: audio_assets::audio_meta(),
    }
}

#[tauri::command]
fn get_audio_clip(target: AudioClipTarget) -> Result<tauri::ipc::Response, AppError> {
    let bytes = audio_assets::get_audio_clip(target)?;
    Ok(tauri::ipc::Response::new(bytes.to_vec()))
}

#[tauri::command]
fn get_session_snapshot(state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    state.snapshot()
}

#[tauri::command]
fn update_settings(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: GameSettings,
) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.update_settings_inner(settings)?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn start_session(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: GameSettings,
) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.start_session_inner(settings)?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn next_card(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.next_card_inner()?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn pause_session(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.pause_session_inner()?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn resume_session(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.resume_session_inner()?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn set_playback_stage(
    app: AppHandle,
    app_state: State<'_, AppState>,
    stage: PlaybackStage,
) -> Result<SessionSnapshot, AppError> {
    let snapshot = app_state.set_playback_stage_inner(stage)?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

#[tauri::command]
fn reset_session(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.reset_session_inner()?;
    emit_snapshot(&app, &snapshot);
    Ok(snapshot)
}

/// Tauri アプリケーションのエントリポイント
pub fn run() -> Result<(), tauri::Error> {
    tauri::Builder::default()
        .manage(AppState::default())
        .invoke_handler(tauri::generate_handler![
            get_catalog,
            get_audio_clip,
            get_session_snapshot,
            update_settings,
            start_session,
            next_card,
            pause_session,
            resume_session,
            set_playback_stage,
            reset_session,
        ])
        .run(tauri::generate_context!())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::types::{
        AudioPart, CardRole, Color, EmbeddedVoiceId, KarafudaPreset, KarafudaSettings,
        SessionPhase, SpeechBackendKind, SpeechSettings,
    };

    #[test]
    fn get_catalog_returns_100_poems_five_colors_joka_and_404_audio_meta() {
        let catalog = get_catalog();
        assert_eq!(catalog.poems.len(), 100);
        assert_eq!(catalog.color_counts.len(), 5);
        for cc in &catalog.color_counts {
            assert_eq!(cc.count, 20);
        }
        assert_ne!(catalog.joka.title, "");
        assert_eq!(
            catalog.audio_meta.total_clip_count,
            audio_assets::EXPECTED_TOTAL_CLIP_COUNT
        );
        assert_eq!(catalog.audio_meta.default_voice, EmbeddedVoiceId::Metan);
        assert_eq!(catalog.audio_meta.mime_type, "audio/ogg");
        assert_eq!(catalog.audio_meta.voices.len(), 2);
        assert!(
            catalog
                .audio_meta
                .combined_credit_text
                .contains("VOICEVOX:四国めたん")
        );
        assert!(
            catalog
                .audio_meta
                .combined_credit_text
                .contains("VOICEVOX:ずんだもん")
        );
        for voice in EmbeddedVoiceId::ALL {
            let profile = catalog.audio_meta.voices.iter().find(|p| p.id == voice);
            assert!(profile.is_some(), "missing voice profile for {voice:?}");
            if let Some(p) = profile {
                assert_eq!(p.clip_count, audio_assets::EXPECTED_CLIP_COUNT_PER_VOICE);
                assert!(p.credit_text.starts_with("VOICEVOX:"));
            }
        }
    }

    #[test]
    fn get_audio_clip_serves_all_404_embedded_ogg_clips_via_ipc_response() -> Result<(), AppError> {
        use tauri::ipc::IpcResponse;

        for part in [AudioPart::Kami, AudioPart::Shimo] {
            let mut voice_blobs = Vec::with_capacity(EmbeddedVoiceId::ALL.len());
            for voice in EmbeddedVoiceId::ALL {
                let resp = get_audio_clip(AudioClipTarget::Joka { voice, part })?;
                let body = resp.body().map_err(|err| AppError::Internal {
                    message: err.to_string(),
                })?;
                let tauri::ipc::InvokeResponseBody::Raw(bytes) = body else {
                    return Err(AppError::Internal {
                        message: format!("expected raw binary IPC response for joka {voice:?}"),
                    });
                };
                assert!(bytes.len() > 1000);
                assert_eq!(&bytes[..4], b"OggS");
                voice_blobs.push(bytes);
            }
            assert_ne!(
                voice_blobs[0], voice_blobs[1],
                "metan and zundamon joka {part:?} clips must be distinct"
            );
        }

        for poem_id in 1_u8..=100 {
            for part in [AudioPart::Kami, AudioPart::Shimo] {
                let mut voice_blobs = Vec::with_capacity(EmbeddedVoiceId::ALL.len());
                for voice in EmbeddedVoiceId::ALL {
                    let resp = get_audio_clip(AudioClipTarget::Poem {
                        voice,
                        poem_id,
                        part,
                    })?;
                    let body = resp.body().map_err(|err| AppError::Internal {
                        message: err.to_string(),
                    })?;
                    let tauri::ipc::InvokeResponseBody::Raw(bytes) = body else {
                        return Err(AppError::Internal {
                            message: format!(
                                "expected raw binary IPC response for poem {poem_id} {voice:?}"
                            ),
                        });
                    };
                    assert!(bytes.len() > 1000);
                    assert_eq!(&bytes[..4], b"OggS");
                    voice_blobs.push(bytes);
                }
                assert_ne!(
                    voice_blobs[0], voice_blobs[1],
                    "metan and zundamon poem {poem_id} {part:?} clips must be distinct"
                );
            }
        }
        Ok(())
    }

    #[test]
    fn app_state_runs_full_25_card_session_with_karafuda_stage_sync_and_voice_switch()
    -> Result<(), AppError> {
        let state = AppState::default();
        assert_eq!(state.snapshot()?.phase, SessionPhase::Idle);

        let mut settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: true,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
            },
            speech: SpeechSettings {
                backend: SpeechBackendKind::Embedded,
                voice: EmbeddedVoiceId::Metan,
                playback_rate: 1.15,
                ..SpeechSettings::default()
            },
        };

        let start = state.start_session_inner(settings.clone())?;
        assert_eq!(start.phase, SessionPhase::Joka);
        assert_eq!(start.settings.speech.voice, EmbeddedVoiceId::Metan);
        assert_eq!(start.progress.total_cards, 25);
        assert_eq!(start.progress.total_target_cards, 20);
        assert_eq!(start.progress.total_karafuda_cards, 5);

        settings.speech.voice = EmbeddedVoiceId::Zundamon;
        let switched = state.update_settings_inner(settings)?;
        assert_eq!(switched.settings.speech.voice, EmbeddedVoiceId::Zundamon);

        let mut seen_target = 0_u32;
        let mut seen_karafuda = 0_u32;

        for expected_seq in 1_u32..=25 {
            let snap = state.next_card_inner()?;
            assert_eq!(snap.phase, SessionPhase::Playing);
            let card = snap
                .current_card
                .as_ref()
                .ok_or_else(|| AppError::Internal {
                    message: "expected current card".to_owned(),
                })?;
            assert_eq!(card.sequence_number, expected_seq);
            match card.role {
                CardRole::Target => seen_target += 1,
                CardRole::Karafuda => seen_karafuda += 1,
            }
            let synced = state.set_playback_stage_inner(PlaybackStage::ReadingKami)?;
            assert_eq!(synced.playback_stage, PlaybackStage::ReadingKami);
            let completed = state.set_playback_stage_inner(PlaybackStage::Completed)?;
            assert_eq!(completed.playback_stage, PlaybackStage::Completed);
        }

        assert_eq!(seen_target, 20);
        assert_eq!(seen_karafuda, 5);

        let finished = state.next_card_inner()?;
        assert_eq!(finished.phase, SessionPhase::Finished);
        assert!(finished.current_card.is_none());
        assert_eq!(finished.history.len(), 25);

        let reset = state.reset_session_inner()?;
        assert_eq!(reset.phase, SessionPhase::Idle);
        assert_eq!(reset.history, Vec::new());
        assert_eq!(reset.settings.speech.voice, EmbeddedVoiceId::Zundamon);
        Ok(())
    }

    #[test]
    fn get_audio_clip_rejects_out_of_range_poem_id_for_all_voices() {
        for voice in EmbeddedVoiceId::ALL {
            let zero = get_audio_clip(AudioClipTarget::Poem {
                voice,
                poem_id: 0,
                part: AudioPart::Kami,
            });
            assert!(matches!(zero, Err(AppError::PoemNotFound { id: 0 })));

            let over = get_audio_clip(AudioClipTarget::Poem {
                voice,
                poem_id: 101,
                part: AudioPart::Shimo,
            });
            assert!(matches!(over, Err(AppError::PoemNotFound { id: 101 })));
        }
    }
}
