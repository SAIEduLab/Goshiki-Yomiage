//! 純粋なセッション状態機械（`SessionEngine`）
//!
//! Tauri・I/O に一切依存しない純粋ドメイン層。

use crate::domain::deck::{
    build_deck, normalize_karafuda_allowed_colors, normalize_selected_colors,
    resolve_karafuda_pool_colors,
};
use crate::domain::types::{
    AppError, CardRole, DrawnCard, GameSettings, Joka, PlaybackStage, Poem, SessionPhase,
    SessionProgress, SessionSnapshot,
};

/// 試合セッションの状態機械
#[derive(Debug, Clone)]
pub struct SessionEngine {
    phase: SessionPhase,
    playback_stage: PlaybackStage,
    settings: GameSettings,
    joka: Joka,
    deck: Vec<DrawnCard>,
    next_index: usize,
    current_card: Option<DrawnCard>,
    history: Vec<DrawnCard>,
    total_target_cards: u32,
    total_karafuda_cards: u32,
    drawn_target_cards: u32,
    drawn_karafuda_cards: u32,
    karafuda_pool_empty: bool,
    notice: Option<String>,
}

impl SessionEngine {
    /// 初期状態（`SessionPhase::Idle`）のエンジンを生成する。
    pub fn new(joka: Joka, mut settings: GameSettings) -> Self {
        let karafuda_pool_empty = match normalize_selected_colors(&settings.selected_colors) {
            Ok(selected) => {
                settings.karafuda.allowed_colors = normalize_karafuda_allowed_colors(
                    settings.karafuda.allowed_colors.as_deref(),
                    &selected,
                );
                resolve_karafuda_pool_colors(&selected, settings.karafuda.allowed_colors.as_deref())
                    .is_empty()
            }
            Err(_) => true,
        };
        Self {
            phase: SessionPhase::Idle,
            playback_stage: PlaybackStage::Idle,
            settings,
            joka,
            deck: Vec::new(),
            next_index: 0,
            current_card: None,
            history: Vec::new(),
            total_target_cards: 0,
            total_karafuda_cards: 0,
            drawn_target_cards: 0,
            drawn_karafuda_cards: 0,
            karafuda_pool_empty,
            notice: None,
        }
    }

    /// 現在の完全スナップショットを構築して返す。
    pub fn snapshot(&self) -> SessionSnapshot {
        SessionSnapshot {
            phase: self.phase,
            playback_stage: self.playback_stage,
            settings: self.settings.clone(),
            joka: self.joka.clone(),
            current_card: self.current_card.clone(),
            history: self.history.clone(),
            progress: self.progress(),
            karafuda_pool_empty: self.karafuda_pool_empty,
            notice: self.notice.clone(),
        }
    }

    /// 現在のフェーズを返す。
    pub const fn phase(&self) -> SessionPhase {
        self.phase
    }

    /// 現在の再生ステージを返す。
    pub const fn playback_stage(&self) -> PlaybackStage {
        self.playback_stage
    }

    /// 現在の設定への参照を返す。
    pub const fn settings(&self) -> &GameSettings {
        &self.settings
    }

    /// 序歌への参照を返す。
    pub const fn joka(&self) -> &Joka {
        &self.joka
    }

    /// 現在表示中の札への参照を返す。
    pub const fn current_card(&self) -> Option<&DrawnCard> {
        self.current_card.as_ref()
    }

    /// 次にドロー予定の札を返す。
    pub fn peek_next_card(&self) -> Option<&DrawnCard> {
        self.deck.get(self.next_index)
    }

    /// 現在の進行カウンタを算出する。
    pub fn progress(&self) -> SessionProgress {
        let total_cards = self
            .total_target_cards
            .saturating_add(self.total_karafuda_cards);
        let drawn_total = self
            .drawn_target_cards
            .saturating_add(self.drawn_karafuda_cards);
        let remaining_target_cards = self
            .total_target_cards
            .saturating_sub(self.drawn_target_cards);
        let remaining_karafuda_cards = self
            .total_karafuda_cards
            .saturating_sub(self.drawn_karafuda_cards);

        SessionProgress {
            drawn_total,
            total_cards,
            total_target_cards: self.total_target_cards,
            drawn_target_cards: self.drawn_target_cards,
            remaining_target_cards,
            total_karafuda_cards: self.total_karafuda_cards,
            drawn_karafuda_cards: self.drawn_karafuda_cards,
            remaining_karafuda_cards,
        }
    }

    /// 設定を検証・更新する（速度・音量・間合い・モード・自動進行は試合中も即時反映）。
    pub fn update_settings(
        &mut self,
        mut settings: GameSettings,
    ) -> Result<SessionSnapshot, AppError> {
        settings.validate()?;
        settings.selected_colors = normalize_selected_colors(&settings.selected_colors)?;
        settings.karafuda.allowed_colors = normalize_karafuda_allowed_colors(
            settings.karafuda.allowed_colors.as_deref(),
            &settings.selected_colors,
        );

        self.settings = settings;
        if self.phase == SessionPhase::Idle {
            self.karafuda_pool_empty = resolve_karafuda_pool_colors(
                &self.settings.selected_colors,
                self.settings.karafuda.allowed_colors.as_deref(),
            )
            .is_empty();
        }
        Ok(self.snapshot())
    }

    /// 新規セッションを開始する。
    pub fn start_session(
        &mut self,
        all_poems: &[Poem],
        joka: Joka,
        mut settings: GameSettings,
    ) -> Result<SessionSnapshot, AppError> {
        settings.validate()?;
        settings.selected_colors = normalize_selected_colors(&settings.selected_colors)?;
        settings.karafuda.allowed_colors = normalize_karafuda_allowed_colors(
            settings.karafuda.allowed_colors.as_deref(),
            &settings.selected_colors,
        );

        let built = build_deck(all_poems, &settings)?;

        self.settings = settings;
        self.joka = joka;
        self.deck = built.cards;
        self.next_index = 0;
        self.current_card = None;
        self.history.clear();
        self.total_target_cards = built.target_count;
        self.total_karafuda_cards = built.karafuda_count;
        self.drawn_target_cards = 0;
        self.drawn_karafuda_cards = 0;
        self.karafuda_pool_empty = built.karafuda_pool_empty;
        self.notice = built.notice;
        self.playback_stage = PlaybackStage::Idle;

        if self.settings.include_joka {
            self.phase = SessionPhase::Joka;
        } else {
            self.draw_next_into_current();
        }

        Ok(self.snapshot())
    }

    /// 次の札へ進行する。
    ///
    /// - `Joka` -> 1枚目をドローして `Playing`
    /// - `Playing` / `Paused` -> 現在札を履歴へ送り、残札があれば `Playing`、尽きれば `Finished`
    /// - `Idle` / `Finished` -> `AppError::InvalidStateTransition`
    pub fn next_card(&mut self) -> Result<SessionSnapshot, AppError> {
        match self.phase {
            SessionPhase::Joka => {
                self.playback_stage = PlaybackStage::Idle;
                self.draw_next_into_current();
                Ok(self.snapshot())
            }
            SessionPhase::Playing | SessionPhase::Paused => {
                if let Some(previous) = self.current_card.take() {
                    self.history.push(previous);
                }
                self.playback_stage = PlaybackStage::Idle;
                self.draw_next_into_current();
                Ok(self.snapshot())
            }
            SessionPhase::Idle | SessionPhase::Finished => Err(AppError::InvalidStateTransition {
                phase: self.phase,
                action: "next_card".to_owned(),
            }),
        }
    }

    /// 試合を一時停止する（`Playing` -> `Paused`、`playback_stage = Idle`）。
    pub fn pause_session(&mut self) -> Result<SessionSnapshot, AppError> {
        if self.phase != SessionPhase::Playing {
            return Err(AppError::InvalidStateTransition {
                phase: self.phase,
                action: "pause_session".to_owned(),
            });
        }
        self.phase = SessionPhase::Paused;
        self.playback_stage = PlaybackStage::Idle;
        Ok(self.snapshot())
    }

    /// 一時停止から復帰する（`Paused` -> `Playing`）。
    pub fn resume_session(&mut self) -> Result<SessionSnapshot, AppError> {
        if self.phase != SessionPhase::Paused {
            return Err(AppError::InvalidStateTransition {
                phase: self.phase,
                action: "resume_session".to_owned(),
            });
        }
        self.phase = SessionPhase::Playing;
        self.playback_stage = PlaybackStage::Idle;
        Ok(self.snapshot())
    }

    /// フロント音声シーケンサの進行ステージを `SessionSnapshot` へ同期する。
    ///
    /// - `PlaybackStage::Idle` は任意フェーズで安全に設定可能。
    /// - それ以外のアクティブステージは `Joka` または `Playing` でのみ許可する。
    pub fn set_playback_stage(
        &mut self,
        stage: PlaybackStage,
    ) -> Result<SessionSnapshot, AppError> {
        if stage != PlaybackStage::Idle
            && !matches!(self.phase, SessionPhase::Joka | SessionPhase::Playing)
        {
            return Err(AppError::InvalidStateTransition {
                phase: self.phase,
                action: "set_playback_stage".to_owned(),
            });
        }
        self.playback_stage = stage;
        Ok(self.snapshot())
    }

    /// セッションを `Idle` へリセットする（設定と序歌は保持）。
    pub fn reset_session(&mut self, joka: Joka) -> SessionSnapshot {
        self.phase = SessionPhase::Idle;
        self.playback_stage = PlaybackStage::Idle;
        self.joka = joka;
        self.deck.clear();
        self.next_index = 0;
        self.current_card = None;
        self.history.clear();
        self.total_target_cards = 0;
        self.total_karafuda_cards = 0;
        self.drawn_target_cards = 0;
        self.drawn_karafuda_cards = 0;
        self.karafuda_pool_empty = resolve_karafuda_pool_colors(
            &self.settings.selected_colors,
            self.settings.karafuda.allowed_colors.as_deref(),
        )
        .is_empty();
        self.notice = None;
        self.snapshot()
    }

    fn draw_next_into_current(&mut self) {
        if let Some(card) = self.deck.get(self.next_index).cloned() {
            self.next_index = self.next_index.saturating_add(1);
            match card.role {
                CardRole::Target => {
                    self.drawn_target_cards = self.drawn_target_cards.saturating_add(1);
                }
                CardRole::Karafuda => {
                    self.drawn_karafuda_cards = self.drawn_karafuda_cards.saturating_add(1);
                }
            }
            self.current_card = Some(card);
            self.phase = SessionPhase::Playing;
        } else {
            self.current_card = None;
            self.phase = SessionPhase::Finished;
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::types::{
        Color, EmbeddedVoiceId, KamiVerse, KarafudaPreset, KarafudaSettings, ShimoVerse,
        SpeechBackendKind, SpeechSettings,
    };

    fn sample_joka() -> Joka {
        Joka {
            title: "序歌（難波津の歌）".to_owned(),
            author: "王仁".to_owned(),
            author_kana: "わに".to_owned(),
            kami: KamiVerse {
                kanji: [
                    "難波津に".to_owned(),
                    "咲くやこの花".to_owned(),
                    "冬ごもり".to_owned(),
                ],
                fuda_kana: [
                    "なにはづに".to_owned(),
                    "さくやこのはな".to_owned(),
                    "ふゆごもり".to_owned(),
                ],
                modern_kana: [
                    "なにわづに".to_owned(),
                    "さくやこのはな".to_owned(),
                    "ふゆごもり".to_owned(),
                ],
                tts_reading: [
                    "なにわずに".to_owned(),
                    "さくやこのはな".to_owned(),
                    "ふゆごもり".to_owned(),
                ],
            },
            shimo: ShimoVerse {
                kanji: ["今を春べと".to_owned(), "咲くやこの花".to_owned()],
                fuda_kana: ["いまをはるべと".to_owned(), "さくやこのはな".to_owned()],
                modern_kana: ["いまをはるべと".to_owned(), "さくやこのはな".to_owned()],
                tts_reading: ["いまをはるべと".to_owned(), "さくやこのはな".to_owned()],
            },
        }
    }

    fn sample_poems() -> Vec<Poem> {
        let specs: [(u8, Color, &str); 6] = [
            (1, Color::Blue, "あきのたの"),
            (2, Color::Blue, "あきかぜに"),
            (3, Color::Pink, "はるすぎて"),
            (4, Color::Yellow, "あしびきの"),
            (5, Color::Green, "たごのうらに"),
            (6, Color::Orange, "おくやまに"),
        ];
        specs
            .into_iter()
            .map(|(id, color, first)| Poem {
                id,
                color,
                author: format!("作者{id}"),
                author_kana: format!("さくしゃ{id}"),
                kimariji_standard: first.to_owned(),
                kami: KamiVerse {
                    kanji: [first.to_owned(), "にのく".to_owned(), "さんのく".to_owned()],
                    fuda_kana: [first.to_owned(), "にのく".to_owned(), "さんのく".to_owned()],
                    modern_kana: [first.to_owned(), "にのく".to_owned(), "さんのく".to_owned()],
                    tts_reading: [first.to_owned(), "にのく".to_owned(), "さんのく".to_owned()],
                },
                shimo: ShimoVerse {
                    kanji: ["よんのく".to_owned(), "ごのく".to_owned()],
                    fuda_kana: ["よんのく".to_owned(), "ごのく".to_owned()],
                    modern_kana: ["よんのく".to_owned(), "ごのく".to_owned()],
                    tts_reading: ["よんのく".to_owned(), "ごのく".to_owned()],
                },
            })
            .collect()
    }

    #[test]
    fn invalid_transitions_are_rejected_in_idle_joka_paused_and_finished() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        assert_eq!(engine.phase(), SessionPhase::Idle);
        assert!(matches!(
            engine.next_card(),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Idle,
                ..
            })
        ));
        assert!(matches!(
            engine.pause_session(),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Idle,
                ..
            })
        ));
        assert!(matches!(
            engine.resume_session(),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Idle,
                ..
            })
        ));
        assert!(matches!(
            engine.set_playback_stage(PlaybackStage::ReadingKami),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Idle,
                ..
            })
        ));
        assert_eq!(
            engine
                .set_playback_stage(PlaybackStage::Idle)
                .unwrap()
                .playback_stage,
            PlaybackStage::Idle
        );

        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: true,
            ..GameSettings::default()
        };
        let _ = engine.start_session(&poems, joka, settings).unwrap();
        // Joka 中は pause 不可（Paused 不変条件: current_card == Some）
        assert!(matches!(
            engine.pause_session(),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Joka,
                ..
            })
        ));
        assert_eq!(
            engine
                .set_playback_stage(PlaybackStage::ReadingKami)
                .unwrap()
                .playback_stage,
            PlaybackStage::ReadingKami
        );
    }

    #[test]
    fn full_lifecycle_with_joka_pause_resume_stage_sync_and_finish() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: true,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Heavy,
                ratio_percent: 50,
                max_count: Some(1),
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: None,
            },
            speech: SpeechSettings {
                backend: SpeechBackendKind::Embedded,
                playback_rate: 1.25,
                ..SpeechSettings::default()
            },
        };

        let snap = engine
            .start_session(&poems, joka.clone(), settings)
            .unwrap();
        assert_eq!(snap.phase, SessionPhase::Joka);
        assert!(snap.current_card.is_none());
        assert_eq!(snap.history, Vec::new());
        assert_eq!(snap.progress.total_cards, 3);
        assert_eq!(snap.progress.total_target_cards, 2);
        assert_eq!(snap.progress.total_karafuda_cards, 1);
        assert_eq!(snap.progress.drawn_total, 0);
        assert_eq!(snap.progress.remaining_target_cards, 2);
        assert_eq!(snap.progress.remaining_karafuda_cards, 1);

        // Card 1
        let snap1 = engine.next_card().unwrap();
        assert_eq!(snap1.phase, SessionPhase::Playing);
        assert_eq!(snap1.playback_stage, PlaybackStage::Idle);
        assert!(snap1.current_card.is_some());
        assert_eq!(snap1.progress.drawn_total, 1);
        assert_eq!(
            engine
                .set_playback_stage(PlaybackStage::ReadingShimoFirst)
                .unwrap()
                .playback_stage,
            PlaybackStage::ReadingShimoFirst
        );

        // Pause & Resume
        let paused = engine.pause_session().unwrap();
        assert_eq!(paused.phase, SessionPhase::Paused);
        assert_eq!(paused.playback_stage, PlaybackStage::Idle);
        assert_eq!(paused.current_card, snap1.current_card);
        assert!(matches!(
            engine.set_playback_stage(PlaybackStage::ReadingKami),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Paused,
                ..
            })
        ));

        let resumed = engine.resume_session().unwrap();
        assert_eq!(resumed.phase, SessionPhase::Playing);
        assert_eq!(resumed.current_card, snap1.current_card);

        // Card 2 -> Pause -> next_card allowed from Paused
        let snap2 = engine.next_card().unwrap();
        assert_eq!(snap2.history.len(), 1);
        let _ = engine.pause_session().unwrap();
        let snap3 = engine.next_card().unwrap();
        assert_eq!(snap3.history.len(), 2);
        assert_eq!(snap3.progress.remaining_target_cards, 0);
        assert_eq!(snap3.progress.remaining_karafuda_cards, 0);

        // Finish & Reset
        let finished = engine.next_card().unwrap();
        assert_eq!(finished.phase, SessionPhase::Finished);
        assert!(finished.current_card.is_none());
        assert_eq!(finished.history.len(), 3);
        assert!(matches!(
            engine.next_card(),
            Err(AppError::InvalidStateTransition {
                phase: SessionPhase::Finished,
                ..
            })
        ));

        let reset = engine.reset_session(joka);
        assert_eq!(reset.phase, SessionPhase::Idle);
        assert!(reset.current_card.is_none());
        assert_eq!(reset.history, Vec::new());
        assert_eq!(reset.settings.selected_colors, vec![Color::Blue]);
        assert!((reset.settings.speech.playback_rate - 1.25).abs() < f64::EPSILON);
    }

    #[test]
    fn start_without_joka_draws_first_card_immediately() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            ..GameSettings::default()
        };

        let snap = engine.start_session(&poems, joka, settings).unwrap();
        assert_eq!(snap.phase, SessionPhase::Playing);
        assert!(snap.current_card.is_some());
        assert_eq!(snap.progress.drawn_total, 1);
        assert_eq!(snap.progress.remaining_target_cards, 1);
        assert!(engine.peek_next_card().is_some());
    }

    #[test]
    fn update_settings_applies_live_playback_rate_and_rejects_invalid_values() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
        let initial = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            ..GameSettings::default()
        };
        let _ = engine.start_session(&poems, joka, initial.clone()).unwrap();

        let mut live_update = initial;
        live_update.speech.voice = EmbeddedVoiceId::Zundamon;
        live_update.speech.playback_rate = 1.5;
        live_update.speech.auto_advance = true;
        live_update.speech.volume = 0.75;
        let updated = engine.update_settings(live_update.clone()).unwrap();
        assert_eq!(updated.phase, SessionPhase::Playing);
        assert_eq!(updated.settings.speech.voice, EmbeddedVoiceId::Zundamon);
        assert!((updated.settings.speech.playback_rate - 1.5).abs() < f64::EPSILON);
        assert!(updated.settings.speech.auto_advance);

        let mut invalid = live_update;
        invalid.speech.playback_rate = 2.5;
        assert!(matches!(
            engine.update_settings(invalid),
            Err(AppError::InvalidSettings { ref field, .. }) if field == "speech.playbackRate"
        ));

        let reset = engine.reset_session(sample_joka());
        assert_eq!(reset.phase, SessionPhase::Idle);
        assert_eq!(reset.settings.speech.voice, EmbeddedVoiceId::Zundamon);
    }

    #[test]
    fn session_with_activate_below_remaining_enforces_endgame_karafuda_and_final_target() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        let mut snap = engine.start_session(&all, joka, settings).unwrap();
        assert_eq!(snap.phase, SessionPhase::Playing);
        assert_eq!(snap.progress.total_cards, 25);

        let mut drawn = Vec::with_capacity(25);
        for seq in 1_u32..=25 {
            let card = snap.current_card.clone().unwrap();
            assert_eq!(card.sequence_number, seq);
            if seq <= 16 {
                assert_eq!(card.role, CardRole::Target);
            }
            if card.role == CardRole::Karafuda {
                assert!(
                    (1..5).contains(&snap.progress.remaining_target_cards),
                    "karafuda at seq #{seq} with remaining_target_cards={}",
                    snap.progress.remaining_target_cards
                );
            }
            drawn.push(card);
            snap = engine.next_card().unwrap();
        }

        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(drawn.last().map(|c| c.role), Some(CardRole::Target));
        assert_eq!(snap.progress.remaining_target_cards, 0);
        assert_eq!(snap.progress.remaining_karafuda_cards, 0);
    }

    #[test]
    fn update_settings_auto_removes_overlapping_karafuda_colors() {
        let mut engine = SessionEngine::new(sample_joka(), GameSettings::default());
        let settings = GameSettings {
            selected_colors: vec![Color::Blue, Color::Pink],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: Some(12),
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: Some(vec![Color::Pink, Color::Yellow, Color::Yellow]),
            },
            ..GameSettings::default()
        };

        let updated = engine.update_settings(settings).unwrap();
        assert_eq!(
            updated.settings.karafuda.allowed_colors,
            Some(vec![Color::Yellow])
        );
        assert_eq!(updated.settings.karafuda.fixed_count, Some(12));
        assert!(!updated.karafuda_pool_empty);

        let cleared = GameSettings {
            selected_colors: vec![Color::Blue, Color::Pink, Color::Yellow],
            ..updated.settings
        };
        let after_overlap = engine.update_settings(cleared).unwrap();
        assert_eq!(after_overlap.settings.karafuda.allowed_colors, Some(vec![]));
        assert!(after_overlap.karafuda_pool_empty);
    }
}
