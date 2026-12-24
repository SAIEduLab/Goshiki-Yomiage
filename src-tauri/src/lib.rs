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

fn emit_snapshot(app: &AppHandle, snapshot: &SessionSnapshot) -> Result<(), AppError> {
    app.emit(SESSION_UPDATED_EVENT, snapshot)
        .map_err(|err| AppError::Internal {
            message: format!("セッション更新イベントの送信に失敗しました: {err}"),
        })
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
    emit_snapshot(&app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
fn start_session(
    app: AppHandle,
    state: State<'_, AppState>,
    settings: GameSettings,
) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.start_session_inner(settings)?;
    emit_snapshot(&app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
fn next_card(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.next_card_inner()?;
    emit_snapshot(&app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
fn pause_session(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.pause_session_inner()?;
    emit_snapshot(&app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
fn resume_session(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.resume_session_inner()?;
    emit_snapshot(&app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
fn set_playback_stage(
    app: AppHandle,
    app_state: State<'_, AppState>,
    stage: PlaybackStage,
) -> Result<SessionSnapshot, AppError> {
    let snapshot = app_state.set_playback_stage_inner(stage)?;
    emit_snapshot(&app, &snapshot)?;
    Ok(snapshot)
}

#[tauri::command]
fn reset_session(app: AppHandle, state: State<'_, AppState>) -> Result<SessionSnapshot, AppError> {
    let snapshot = state.reset_session_inner()?;
    emit_snapshot(&app, &snapshot)?;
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
        AudioPart, CardRole, Color, CompetitiveFlow, EmbeddedVoiceId, KarafudaPreset,
        KarafudaSettings, KarafudaSource, ReadingStyle, SessionPhase, SpeechBackendKind,
        SpeechSettings,
    };

    #[test]
    fn get_catalog_returns_100_poems_five_colors_joka_and_1212_audio_meta() {
        let catalog = get_catalog();
        assert_eq!(catalog.poems.len(), 100);
        for poem in &catalog.poems {
            assert_ne!(poem.modern_translation, "");
        }
        assert_eq!(catalog.color_counts.len(), 5);
        for cc in &catalog.color_counts {
            assert_eq!(cc.count, 20);
        }
        assert_ne!(catalog.joka.title, "");
        assert_ne!(catalog.joka.modern_translation, "");
        assert_eq!(
            catalog.audio_meta.total_clip_count,
            audio_assets::EXPECTED_TOTAL_CLIP_COUNT
        );
        assert_eq!(catalog.audio_meta.total_clip_count, 1212);
        assert_eq!(catalog.audio_meta.default_voice, EmbeddedVoiceId::Metan);
        assert_eq!(catalog.audio_meta.mime_type, "audio/ogg");
        assert_eq!(catalog.audio_meta.voices.len(), 3);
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
        assert!(
            catalog
                .audio_meta
                .combined_credit_text
                .contains("VOICEVOX:波音リツ")
        );
        for voice in EmbeddedVoiceId::ALL {
            let profile = catalog.audio_meta.voices.iter().find(|p| p.id == voice);
            assert!(profile.is_some(), "missing voice profile for {voice:?}");
            if let Some(p) = profile {
                assert_eq!(p.clip_count, audio_assets::EXPECTED_CLIP_COUNT_PER_VOICE);
                assert_eq!(p.clip_count, 404);
                assert!(p.credit_text.starts_with("VOICEVOX:"));
            }
        }
    }

    #[test]
    fn get_audio_clip_serves_all_1212_embedded_ogg_clips_via_ipc_response() {
        use tauri::ipc::IpcResponse;

        let mut total_served: u32 = 0;

        for part in [AudioPart::Kami, AudioPart::Shimo] {
            let mut per_voice_styles = Vec::with_capacity(EmbeddedVoiceId::ALL.len());
            for voice in EmbeddedVoiceId::ALL {
                let mut style_blobs = Vec::with_capacity(ReadingStyle::ALL.len());
                for style in ReadingStyle::ALL {
                    let resp =
                        get_audio_clip(AudioClipTarget::Joka { voice, style, part }).unwrap();
                    let body = resp.body().unwrap();
                    let tauri::ipc::InvokeResponseBody::Raw(bytes) = body else {
                        panic!("expected raw binary IPC response for joka {voice:?} {style:?}");
                    };
                    assert!(bytes.len() > 1000);
                    assert_eq!(&bytes[..4], b"OggS");
                    total_served += 1;
                    style_blobs.push(bytes);
                }
                assert_ne!(
                    style_blobs[0], style_blobs[1],
                    "polite and competitive joka {voice:?} {part:?} clips must be distinct"
                );
                per_voice_styles.push(style_blobs);
            }
            for style_idx in 0..ReadingStyle::ALL.len() {
                for i in 0..per_voice_styles.len() {
                    for j in (i + 1)..per_voice_styles.len() {
                        assert_ne!(
                            per_voice_styles[i][style_idx], per_voice_styles[j][style_idx],
                            "voice#{i} and voice#{j} joka style#{style_idx} {part:?} clips must be distinct"
                        );
                    }
                }
            }
        }

        for poem_id in 1_u8..=100 {
            for part in [AudioPart::Kami, AudioPart::Shimo] {
                let mut per_voice_styles = Vec::with_capacity(EmbeddedVoiceId::ALL.len());
                for voice in EmbeddedVoiceId::ALL {
                    let mut style_blobs = Vec::with_capacity(ReadingStyle::ALL.len());
                    for style in ReadingStyle::ALL {
                        let resp = get_audio_clip(AudioClipTarget::Poem {
                            voice,
                            style,
                            poem_id,
                            part,
                        })
                        .unwrap();
                        let body = resp.body().unwrap();
                        let tauri::ipc::InvokeResponseBody::Raw(bytes) = body else {
                            panic!(
                                "expected raw binary IPC response for poem {poem_id} {voice:?} {style:?}"
                            );
                        };
                        assert!(bytes.len() > 1000);
                        assert_eq!(&bytes[..4], b"OggS");
                        total_served += 1;
                        style_blobs.push(bytes);
                    }
                    assert_ne!(
                        style_blobs[0], style_blobs[1],
                        "polite and competitive poem {poem_id} {voice:?} {part:?} clips must be distinct"
                    );
                    per_voice_styles.push(style_blobs);
                }
                for style_idx in 0..ReadingStyle::ALL.len() {
                    for i in 0..per_voice_styles.len() {
                        for j in (i + 1)..per_voice_styles.len() {
                            assert_ne!(
                                per_voice_styles[i][style_idx], per_voice_styles[j][style_idx],
                                "voice#{i} and voice#{j} poem {poem_id} style#{style_idx} {part:?} clips must be distinct"
                            );
                        }
                    }
                }
            }
        }

        assert_eq!(total_served, audio_assets::EXPECTED_TOTAL_CLIP_COUNT);
        assert_eq!(total_served, 1212);
    }

    #[test]
    fn app_state_runs_full_session_with_karafuda_stage_sync_and_voice_style_switch() {
        let state = AppState::default();
        assert_eq!(state.snapshot().unwrap().phase, SessionPhase::Idle);

        let mut settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: true,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: Some(5),
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: None,
            },
            speech: SpeechSettings {
                backend: SpeechBackendKind::Embedded,
                voice: EmbeddedVoiceId::Metan,
                reading_style: ReadingStyle::Polite,
                competitive_flow: CompetitiveFlow::Single,
                kaeshi_pause_ms: 1000,
                playback_rate: 1.15,
                ..SpeechSettings::default()
            },
        };

        let start = state.start_session_inner(settings.clone()).unwrap();
        assert_eq!(start.phase, SessionPhase::Joka);
        assert_eq!(start.settings.speech.voice, EmbeddedVoiceId::Metan);
        assert_eq!(start.settings.speech.reading_style, ReadingStyle::Polite);
        assert_eq!(start.progress.total_target_cards, 20);
        assert_eq!(start.progress.drawn_total, 0);
        assert_eq!(start.progress.remaining_target_cards, 20);
        assert_eq!(start.progress.drawn_karafuda_cards, 0);
        assert_eq!(start.progress.karafuda_pool_size, 80);

        settings.speech.voice = EmbeddedVoiceId::Zundamon;
        settings.speech.reading_style = ReadingStyle::Competitive;
        settings.speech.competitive_flow = CompetitiveFlow::Kaeshi;
        settings.speech.kaeshi_pause_ms = 1200;
        let switched = state.update_settings_inner(settings.clone()).unwrap();
        assert_eq!(switched.settings.speech.voice, EmbeddedVoiceId::Zundamon);
        assert_eq!(
            switched.settings.speech.reading_style,
            ReadingStyle::Competitive
        );
        assert_eq!(
            switched.settings.speech.competitive_flow,
            CompetitiveFlow::Kaeshi
        );
        assert_eq!(switched.settings.speech.kaeshi_pause_ms, 1200);

        settings.speech.voice = EmbeddedVoiceId::Ritsu;
        let switched_ritsu = state.update_settings_inner(settings).unwrap();
        assert_eq!(switched_ritsu.settings.speech.voice, EmbeddedVoiceId::Ritsu);
        assert_eq!(
            switched_ritsu.settings.speech.reading_style,
            ReadingStyle::Competitive
        );

        let (finished, seen_target, seen_karafuda, last_role) = run_session_to_finish(&state);
        assert_eq!(seen_target, 20);
        assert!(seen_karafuda <= 5);
        assert_eq!(last_role, Some(CardRole::Target));
        assert!(finished.current_card.is_none());
        assert_eq!(
            finished.history.len(),
            usize::try_from(seen_target + seen_karafuda).unwrap()
        );
        assert_eq!(finished.progress.remaining_target_cards, 0);
        assert_eq!(finished.progress.drawn_target_cards, 20);
        assert_eq!(finished.progress.drawn_karafuda_cards, seen_karafuda);

        let reset = state.reset_session_inner().unwrap();
        assert_eq!(reset.phase, SessionPhase::Idle);
        assert_eq!(reset.history, Vec::new());
        assert_eq!(reset.settings.speech.voice, EmbeddedVoiceId::Ritsu);
        assert_eq!(
            reset.settings.speech.reading_style,
            ReadingStyle::Competitive
        );
    }

    fn run_session_to_finish(state: &AppState) -> (SessionSnapshot, u32, u32, Option<CardRole>) {
        let mut seen_target = 0_u32;
        let mut seen_karafuda = 0_u32;
        let mut expected_seq = 0_u32;
        let mut last_role = None;

        loop {
            let snap = state.next_card_inner().unwrap();
            if snap.phase == SessionPhase::Finished {
                return (snap, seen_target, seen_karafuda, last_role);
            }
            assert_eq!(snap.phase, SessionPhase::Playing);
            expected_seq += 1;
            let card = snap.current_card.as_ref().unwrap();
            assert_eq!(card.sequence_number, expected_seq);
            match card.role {
                CardRole::Target => {
                    seen_target += 1;
                    assert_eq!(card.karafuda_source, None);
                }
                CardRole::Karafuda => {
                    seen_karafuda += 1;
                    assert_eq!(card.karafuda_source, Some(KarafudaSource::UnselectedColor));
                    assert!((1..5).contains(&snap.progress.remaining_target_cards));
                }
            }
            last_role = Some(card.role);

            let synced = state
                .set_playback_stage_inner(PlaybackStage::ReadingKami)
                .unwrap();
            assert_eq!(synced.playback_stage, PlaybackStage::ReadingKami);
            let completed = state
                .set_playback_stage_inner(PlaybackStage::Completed)
                .unwrap();
            assert_eq!(completed.playback_stage, PlaybackStage::Completed);
        }
    }

    #[test]
    fn app_state_refills_single_karafuda_color_pool_without_breaking_probability() {
        let state = AppState::default();
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 80,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: Some(vec![Color::Green]),
            },
            speech: SpeechSettings::default(),
        };

        let mut max_karafuda_in_single_game = 0_u32;
        for _ in 0..5 {
            let mut snap = state.start_session_inner(settings.clone()).unwrap();
            let mut prev_id: Option<u8> = None;
            let mut last_role = None;

            while snap.phase == SessionPhase::Playing {
                let card = snap.current_card.as_ref().unwrap();
                assert_ne!(prev_id, Some(card.poem.id));
                prev_id = Some(card.poem.id);
                match card.role {
                    CardRole::Target => {
                        assert_eq!(card.poem.color, Color::Blue);
                        assert_eq!(card.karafuda_source, None);
                    }
                    CardRole::Karafuda => {
                        assert_eq!(card.poem.color, Color::Green);
                        assert_eq!(card.karafuda_source, Some(KarafudaSource::UnselectedColor));
                    }
                }
                last_role = Some(card.role);
                snap = state.next_card_inner().unwrap();
            }

            assert_eq!(snap.phase, SessionPhase::Finished);
            assert_eq!(snap.progress.drawn_target_cards, 20);
            assert_eq!(last_role, Some(CardRole::Target));
            if snap.progress.drawn_karafuda_cards > max_karafuda_in_single_game {
                max_karafuda_in_single_game = snap.progress.drawn_karafuda_cards;
            }
        }

        // 緑20枚指定＋80%・上限なしのため、再セットにより必ず1試合20枚超のお手つきが発生する
        assert!(
            max_karafuda_in_single_game > 20,
            "expected >20 karafuda in at least one game via pool refill, got {max_karafuda_in_single_game}"
        );
    }

    #[test]
    fn get_audio_clip_rejects_out_of_range_poem_id_for_all_voices_and_styles() {
        for voice in EmbeddedVoiceId::ALL {
            for style in ReadingStyle::ALL {
                let zero = get_audio_clip(AudioClipTarget::Poem {
                    voice,
                    style,
                    poem_id: 0,
                    part: AudioPart::Kami,
                });
                assert!(matches!(zero, Err(AppError::PoemNotFound { id: 0 })));

                let over = get_audio_clip(AudioClipTarget::Poem {
                    voice,
                    style,
                    poem_id: 101,
                    part: AudioPart::Shimo,
                });
                assert!(matches!(over, Err(AppError::PoemNotFound { id: 101 })));
            }
        }
    }
}
