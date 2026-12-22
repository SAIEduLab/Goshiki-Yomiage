//! 純粋なセッション状態機械（`SessionEngine`）
//!
//! Tauri・I/O に一切依存しない純粋ドメイン層。
//! 各ドローごとの独立確率抽選・既読本札お手つき・本札完読即終了を厳密に管理する。

use std::collections::{HashMap, HashSet};

use crate::domain::deck::{
    build_deck, effective_karafuda_probability_percent, normalize_karafuda_allowed_colors,
    normalize_selected_colors, resolve_karafuda_pool_colors,
};
use crate::domain::kimariji::compute_dynamic_kimariji;
use crate::domain::types::{
    AppError, CardRole, Color, DrawnCard, GameSettings, Joka, KarafudaSettings, KarafudaSource,
    PlaybackStage, Poem, SessionPhase, SessionProgress, SessionSnapshot,
};

/// 五色百人一首の 1 色あたり収録枚数（`Idle` 時の未選択色プール枚数算出用）
const POEMS_PER_COLOR: u32 = 20;

/// お手つき札の独立確率抽選・候補選択に用いる乱数プロバイダ（テスト決定性確保用）
pub trait KarafudaRng {
    /// `0..100` の一様整数を返す（確率判定用）
    fn roll_percent(&mut self) -> u8;

    /// `0..upper_exclusive` の一様インデックスを返す（`upper_exclusive > 0` 前提）
    fn pick_index(&mut self, upper_exclusive: usize) -> usize;
}

struct ThreadKarafudaRng;

impl KarafudaRng for ThreadKarafudaRng {
    fn roll_percent(&mut self) -> u8 {
        use rand::RngExt;
        rand::rng().random_range(0_u8..100_u8)
    }

    fn pick_index(&mut self, upper_exclusive: usize) -> usize {
        use rand::RngExt;
        if upper_exclusive <= 1 {
            return 0;
        }
        rand::rng().random_range(0..upper_exclusive)
    }
}

fn is_idle_karafuda_pool_empty(selected_colors: &[Color], karafuda: &KarafudaSettings) -> bool {
    let Ok(normalized_selected) = normalize_selected_colors(selected_colors) else {
        return !karafuda.include_already_read;
    };
    resolve_karafuda_pool_colors(&normalized_selected, karafuda.allowed_colors.as_deref())
        .is_empty()
        && !karafuda.include_already_read
}

fn estimate_idle_karafuda_pool_size(
    selected_colors: &[Color],
    allowed_colors: Option<&[Color]>,
) -> u32 {
    let Ok(normalized_selected) = normalize_selected_colors(selected_colors) else {
        return 0;
    };
    let pool_colors = resolve_karafuda_pool_colors(&normalized_selected, allowed_colors);
    u32::try_from(pool_colors.len())
        .unwrap_or(u32::MAX)
        .saturating_mul(POEMS_PER_COLOR)
}

/// 試合セッションの状態機械
#[derive(Debug, Clone)]
pub struct SessionEngine {
    phase: SessionPhase,
    playback_stage: PlaybackStage,
    settings: GameSettings,
    joka: Joka,
    target_queue: Vec<Poem>,
    target_index: usize,
    target_pool_snapshot: Vec<Poem>,
    dynamic_kimariji_map: HashMap<u8, String>,
    /// 試合開始時の未選択色（または許可指定色）お手つきマスタープール（使い切り再セット用）
    unselected_karafuda_master: Vec<Poem>,
    /// 現在周回の未選択色（または許可指定色）お手つき候補プール
    unselected_karafuda_pool: Vec<Poem>,
    /// 現在周回で再利用済みの既読本札 ID 集合（使い切り時に自動リセット）
    recycled_target_ids_used: HashSet<u8>,
    last_drawn_poem_id: Option<u8>,
    drawn_sequence: u32,
    current_card: Option<DrawnCard>,
    history: Vec<DrawnCard>,
    total_target_cards: u32,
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
                settings.selected_colors = selected;
                settings.karafuda.allowed_colors = normalize_karafuda_allowed_colors(
                    settings.karafuda.allowed_colors.as_deref(),
                    &settings.selected_colors,
                );
                is_idle_karafuda_pool_empty(&settings.selected_colors, &settings.karafuda)
            }
            Err(_) => !settings.karafuda.include_already_read,
        };
        Self {
            phase: SessionPhase::Idle,
            playback_stage: PlaybackStage::Idle,
            settings,
            joka,
            target_queue: Vec::new(),
            target_index: 0,
            target_pool_snapshot: Vec::new(),
            dynamic_kimariji_map: HashMap::new(),
            unselected_karafuda_master: Vec::new(),
            unselected_karafuda_pool: Vec::new(),
            recycled_target_ids_used: HashSet::new(),
            last_drawn_poem_id: None,
            drawn_sequence: 0,
            current_card: None,
            history: Vec::new(),
            total_target_cards: 0,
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

    /// 現在の進行カウンタを算出する。
    pub fn progress(&self) -> SessionProgress {
        let drawn_total = self
            .drawn_target_cards
            .saturating_add(self.drawn_karafuda_cards);
        let remaining_target_cards = self
            .total_target_cards
            .saturating_sub(self.drawn_target_cards);
        let karafuda_pool_size = if self.phase == SessionPhase::Idle {
            estimate_idle_karafuda_pool_size(
                &self.settings.selected_colors,
                self.settings.karafuda.allowed_colors.as_deref(),
            )
        } else {
            self.current_karafuda_candidate_count()
        };

        SessionProgress {
            drawn_total,
            total_target_cards: self.total_target_cards,
            drawn_target_cards: self.drawn_target_cards,
            remaining_target_cards,
            drawn_karafuda_cards: self.drawn_karafuda_cards,
            karafuda_pool_size,
        }
    }

    /// 設定を検証・更新する（速度・話者・読み上げスタイル・お手つき設定は試合中も即時反映し、進行中の本札キューは破壊しない）。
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
        if self.phase != SessionPhase::Idle {
            self.refill_unselected_karafuda_pool_if_empty();
            self.refresh_already_read_pool_if_exhausted();
        }
        self.karafuda_pool_empty = if self.phase == SessionPhase::Idle {
            is_idle_karafuda_pool_empty(&self.settings.selected_colors, &self.settings.karafuda)
        } else {
            self.unselected_karafuda_master.is_empty()
                && !self.settings.karafuda.include_already_read
        };
        Ok(self.snapshot())
    }

    /// 新規セッションを開始する。
    pub fn start_session(
        &mut self,
        all_poems: &[Poem],
        joka: Joka,
        settings: GameSettings,
    ) -> Result<SessionSnapshot, AppError> {
        let mut rng = ThreadKarafudaRng;
        self.start_session_with_rng(all_poems, joka, settings, &mut rng)
    }

    /// テスト決定性確保のため乱数プロバイダを注入して新規セッションを開始する。
    pub fn start_session_with_rng<R: KarafudaRng>(
        &mut self,
        all_poems: &[Poem],
        joka: Joka,
        mut settings: GameSettings,
        rng: &mut R,
    ) -> Result<SessionSnapshot, AppError> {
        settings.validate()?;
        settings.selected_colors = normalize_selected_colors(&settings.selected_colors)?;
        settings.karafuda.allowed_colors = normalize_karafuda_allowed_colors(
            settings.karafuda.allowed_colors.as_deref(),
            &settings.selected_colors,
        );

        let built = build_deck(all_poems, &settings)?;
        let total_target_cards = u32::try_from(built.target_cards.len()).unwrap_or(u32::MAX);

        self.settings = settings;
        self.joka = joka;
        self.target_pool_snapshot.clone_from(&built.target_cards);
        self.target_queue = built.target_cards;
        self.target_index = 0;
        self.dynamic_kimariji_map = built.dynamic_kimariji_map;
        self.unselected_karafuda_master
            .clone_from(&built.unselected_karafuda_pool);
        self.unselected_karafuda_pool = built.unselected_karafuda_pool;
        self.recycled_target_ids_used.clear();
        self.last_drawn_poem_id = None;
        self.drawn_sequence = 0;
        self.current_card = None;
        self.history.clear();
        self.total_target_cards = total_target_cards;
        self.drawn_target_cards = 0;
        self.drawn_karafuda_cards = 0;
        self.karafuda_pool_empty = built.karafuda_pool_empty;
        self.notice = built.notice;
        self.playback_stage = PlaybackStage::Idle;

        if self.settings.include_joka {
            self.phase = SessionPhase::Joka;
        } else {
            self.draw_next_into_current_with_rng(rng);
        }

        Ok(self.snapshot())
    }

    /// 次の札へ進行する。
    ///
    /// - `Joka` -> 1枚目をドローして `Playing`
    /// - `Playing` / `Paused` -> 現在札を履歴へ送り、残り本札があれば次札をドローして `Playing`、本札が尽きれば即座に `Finished`
    /// - `Idle` / `Finished` -> `AppError::InvalidStateTransition`
    pub fn next_card(&mut self) -> Result<SessionSnapshot, AppError> {
        let mut rng = ThreadKarafudaRng;
        self.next_card_with_rng(&mut rng)
    }

    /// テスト決定性確保のため乱数プロバイダを注入して次の札へ進行する。
    pub fn next_card_with_rng<R: KarafudaRng>(
        &mut self,
        rng: &mut R,
    ) -> Result<SessionSnapshot, AppError> {
        match self.phase {
            SessionPhase::Joka => {
                self.playback_stage = PlaybackStage::Idle;
                self.draw_next_into_current_with_rng(rng);
                Ok(self.snapshot())
            }
            SessionPhase::Playing | SessionPhase::Paused => {
                if let Some(previous) = self.current_card.take() {
                    self.history.push(previous);
                }
                self.playback_stage = PlaybackStage::Idle;
                self.draw_next_into_current_with_rng(rng);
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
        self.target_queue.clear();
        self.target_index = 0;
        self.target_pool_snapshot.clear();
        self.dynamic_kimariji_map.clear();
        self.unselected_karafuda_master.clear();
        self.unselected_karafuda_pool.clear();
        self.recycled_target_ids_used.clear();
        self.last_drawn_poem_id = None;
        self.drawn_sequence = 0;
        self.current_card = None;
        self.history.clear();
        self.total_target_cards = 0;
        self.drawn_target_cards = 0;
        self.drawn_karafuda_cards = 0;
        self.karafuda_pool_empty =
            is_idle_karafuda_pool_empty(&self.settings.selected_colors, &self.settings.karafuda);
        self.notice = None;
        self.snapshot()
    }

    fn refill_unselected_karafuda_pool_if_empty(&mut self) {
        if self.unselected_karafuda_pool.is_empty() && !self.unselected_karafuda_master.is_empty() {
            self.unselected_karafuda_pool
                .clone_from(&self.unselected_karafuda_master);
        }
    }

    fn has_non_consecutive_already_read_target(&self) -> bool {
        self.history.iter().any(|card| {
            card.role == CardRole::Target && self.last_drawn_poem_id != Some(card.poem.id)
        })
    }

    fn refresh_already_read_pool_if_exhausted(&mut self) {
        if !self.settings.karafuda.include_already_read || self.recycled_target_ids_used.is_empty()
        {
            return;
        }
        let has_unused_candidate = self.history.iter().any(|card| {
            card.role == CardRole::Target
                && !self.recycled_target_ids_used.contains(&card.poem.id)
                && self.last_drawn_poem_id != Some(card.poem.id)
        });
        if !has_unused_candidate && self.has_non_consecutive_already_read_target() {
            self.recycled_target_ids_used.clear();
        }
    }

    fn eligible_unselected_indices(&self) -> Vec<usize> {
        self.unselected_karafuda_pool
            .iter()
            .enumerate()
            .filter_map(|(idx, poem)| (self.last_drawn_poem_id != Some(poem.id)).then_some(idx))
            .collect()
    }

    fn eligible_already_read_indices(&self) -> Vec<usize> {
        if !self.settings.karafuda.include_already_read {
            return Vec::new();
        }
        self.history
            .iter()
            .enumerate()
            .filter_map(|(idx, card)| {
                let is_target = card.role == CardRole::Target;
                let not_recycled = !self.recycled_target_ids_used.contains(&card.poem.id);
                let not_consecutive = self.last_drawn_poem_id != Some(card.poem.id);
                if is_target && not_recycled && not_consecutive {
                    Some(idx)
                } else {
                    None
                }
            })
            .collect()
    }

    fn current_karafuda_candidate_count(&self) -> u32 {
        let unselected = self
            .unselected_karafuda_pool
            .iter()
            .filter(|poem| self.last_drawn_poem_id != Some(poem.id))
            .count();
        let already_read = if self.settings.karafuda.include_already_read {
            self.history
                .iter()
                .filter(|card| {
                    card.role == CardRole::Target
                        && !self.recycled_target_ids_used.contains(&card.poem.id)
                        && self.last_drawn_poem_id != Some(card.poem.id)
                })
                .count()
        } else {
            0
        };
        u32::try_from(unselected.saturating_add(already_read)).unwrap_or(u32::MAX)
    }

    fn draw_next_into_current_with_rng<R: KarafudaRng>(&mut self, rng: &mut R) {
        let remaining_targets = self.target_queue.len().saturating_sub(self.target_index);

        // 本札が尽きた時点で即座に試合完了（場に本札0枚で空札を読む事故を構造的に防止）
        if remaining_targets == 0 {
            self.current_card = None;
            self.phase = SessionPhase::Finished;
            return;
        }

        // 未選択色プール・既読本札プールが使い切られていれば自動再セットし、完全独立確率抽選を維持する
        self.refill_unselected_karafuda_pool_if_empty();
        self.refresh_already_read_pool_if_exhausted();

        let prob = effective_karafuda_probability_percent(&self.settings.karafuda);
        let threshold_allows =
            self.settings
                .karafuda
                .activate_below_remaining
                .is_none_or(|threshold| {
                    let remaining_u32 = u32::try_from(remaining_targets).unwrap_or(u32::MAX);
                    remaining_u32 < threshold
                });
        let under_max_count = self
            .settings
            .karafuda
            .max_count
            .is_none_or(|limit| self.drawn_karafuda_cards < u32::from(limit));

        let unselected_indices = self.eligible_unselected_indices();
        let already_read_indices = self.eligible_already_read_indices();
        let total_candidates = unselected_indices
            .len()
            .saturating_add(already_read_indices.len());

        let should_draw_karafuda = prob > 0
            && threshold_allows
            && under_max_count
            && total_candidates > 0
            && rng.roll_percent() < prob;

        if should_draw_karafuda {
            let chosen = rng
                .pick_index(total_candidates)
                .checked_rem(total_candidates)
                .unwrap_or(0);
            if let Some(&pool_idx) = unselected_indices.get(chosen) {
                let poem = self.unselected_karafuda_pool.swap_remove(pool_idx);
                self.commit_drawn_card(
                    poem,
                    CardRole::Karafuda,
                    Some(KarafudaSource::UnselectedColor),
                );
                return;
            }
            let recycled_offset = chosen.saturating_sub(unselected_indices.len());
            if let Some(&history_idx) = already_read_indices.get(recycled_offset)
                && let Some(history_card) = self.history.get(history_idx)
            {
                let poem = history_card.poem.clone();
                self.recycled_target_ids_used.insert(poem.id);
                self.commit_drawn_card(poem, CardRole::Karafuda, Some(KarafudaSource::AlreadyRead));
                return;
            }
        }

        if let Some(poem) = self.target_queue.get(self.target_index).cloned() {
            self.target_index = self.target_index.saturating_add(1);
            self.commit_drawn_card(poem, CardRole::Target, None);
        } else {
            self.current_card = None;
            self.phase = SessionPhase::Finished;
        }
    }

    fn commit_drawn_card(
        &mut self,
        poem: Poem,
        role: CardRole,
        karafuda_source: Option<KarafudaSource>,
    ) {
        let dynamic_kimariji = self
            .dynamic_kimariji_map
            .get(&poem.id)
            .cloned()
            .unwrap_or_else(|| compute_dynamic_kimariji(&poem, &self.target_pool_snapshot));

        self.drawn_sequence = self.drawn_sequence.saturating_add(1);
        match role {
            CardRole::Target => {
                self.drawn_target_cards = self.drawn_target_cards.saturating_add(1);
            }
            CardRole::Karafuda => {
                self.drawn_karafuda_cards = self.drawn_karafuda_cards.saturating_add(1);
            }
        }
        self.last_drawn_poem_id = Some(poem.id);
        self.current_card = Some(DrawnCard {
            sequence_number: self.drawn_sequence,
            poem,
            role,
            karafuda_source,
            dynamic_kimariji,
        });
        self.phase = SessionPhase::Playing;
        self.refill_unselected_karafuda_pool_if_empty();
        self.refresh_already_read_pool_if_exhausted();
    }
}

#[cfg(test)]
mod tests {
    use std::collections::{HashSet, VecDeque};

    use super::*;
    use crate::domain::types::{
        Color, CompetitiveFlow, EmbeddedVoiceId, KamiVerse, KarafudaPreset, KarafudaSettings,
        ReadingStyle, ShimoVerse, SpeechBackendKind, SpeechSettings,
    };

    /// テスト用の決定論的乱数プロバイダ
    struct ScriptedRng {
        rolls: VecDeque<u8>,
        picks: VecDeque<usize>,
        default_roll: u8,
        default_pick: usize,
    }

    impl ScriptedRng {
        fn always(roll: u8, pick: usize) -> Self {
            Self {
                rolls: VecDeque::new(),
                picks: VecDeque::new(),
                default_roll: roll,
                default_pick: pick,
            }
        }

        fn from_rolls(rolls: impl IntoIterator<Item = u8>, default_roll: u8) -> Self {
            Self {
                rolls: rolls.into_iter().collect(),
                picks: VecDeque::new(),
                default_roll,
                default_pick: 0,
            }
        }
    }

    impl KarafudaRng for ScriptedRng {
        fn roll_percent(&mut self) -> u8 {
            self.rolls.pop_front().unwrap_or(self.default_roll)
        }

        fn pick_index(&mut self, _upper_exclusive: usize) -> usize {
            self.picks.pop_front().unwrap_or(self.default_pick)
        }
    }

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
            modern_translation: "難波の港に咲くこの花よ、冬ごもりを終えて今こそ春だと咲いている。"
                .to_owned(),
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
                modern_translation: format!("歌{id}の現代語訳。"),
            })
            .collect()
    }

    #[test]
    fn invalid_transitions_are_rejected_in_idle_joka_paused_and_finished() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        assert_eq!(engine.phase(), SessionPhase::Idle);
        assert_eq!(engine.progress().karafuda_pool_size, 80);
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
                probability_percent: 50,
                max_count: Some(1),
                include_already_read: false,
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

        // 1枚目: roll=0 (<50) -> 空札、2枚目: max_count=1 で上限到達 -> 本札、3枚目: 本札、4枚目: Finished
        let mut rng = ScriptedRng::from_rolls([0, 0, 0], 0);
        let snap = engine
            .start_session_with_rng(&poems, joka.clone(), settings, &mut rng)
            .unwrap();
        assert_eq!(snap.phase, SessionPhase::Joka);
        assert!(snap.current_card.is_none());
        assert_eq!(snap.history, Vec::new());
        assert_eq!(snap.progress.total_target_cards, 2);
        assert_eq!(snap.progress.drawn_total, 0);
        assert_eq!(snap.progress.remaining_target_cards, 2);
        assert_eq!(snap.progress.drawn_karafuda_cards, 0);
        assert_eq!(snap.progress.karafuda_pool_size, 4);

        // Card 1: Karafuda
        let snap1 = engine.next_card_with_rng(&mut rng).unwrap();
        assert_eq!(snap1.phase, SessionPhase::Playing);
        assert_eq!(snap1.playback_stage, PlaybackStage::Idle);
        let card1 = snap1.current_card.as_ref().unwrap();
        assert_eq!(card1.role, CardRole::Karafuda);
        assert_eq!(card1.karafuda_source, Some(KarafudaSource::UnselectedColor));
        assert_eq!(snap1.progress.drawn_total, 1);
        assert_eq!(snap1.progress.drawn_karafuda_cards, 1);
        assert_eq!(snap1.progress.remaining_target_cards, 2);
        assert_eq!(snap1.progress.karafuda_pool_size, 3);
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

        // Card 2 (Target #1) -> Pause -> Card 3 (Target #2)
        let snap2 = engine.next_card_with_rng(&mut rng).unwrap();
        assert_eq!(snap2.history.len(), 1);
        assert_eq!(snap2.current_card.as_ref().unwrap().role, CardRole::Target);
        assert_eq!(snap2.current_card.as_ref().unwrap().karafuda_source, None);
        let _ = engine.pause_session().unwrap();
        let snap3 = engine.next_card_with_rng(&mut rng).unwrap();
        assert_eq!(snap3.history.len(), 2);
        assert_eq!(snap3.current_card.as_ref().unwrap().role, CardRole::Target);
        assert_eq!(snap3.progress.remaining_target_cards, 0);

        // Finish & Reset
        let finished = engine.next_card_with_rng(&mut rng).unwrap();
        assert_eq!(finished.phase, SessionPhase::Finished);
        assert!(finished.current_card.is_none());
        assert_eq!(finished.history.len(), 3);
        assert_eq!(
            finished.history.last().map(|c| c.role),
            Some(CardRole::Target)
        );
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
    }

    #[test]
    fn update_settings_applies_live_controls_without_destroying_active_target_queue() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
        let initial = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            ..GameSettings::default()
        };
        let started = engine.start_session(&poems, joka, initial.clone()).unwrap();
        assert_eq!(started.progress.total_target_cards, 2);

        let mut live_update = initial;
        live_update.selected_colors = vec![Color::Pink, Color::Yellow];
        live_update.speech.voice = EmbeddedVoiceId::Zundamon;
        live_update.speech.reading_style = ReadingStyle::Competitive;
        live_update.speech.competitive_flow = CompetitiveFlow::Kaeshi;
        live_update.speech.kaeshi_pause_ms = 1400;
        live_update.speech.playback_rate = 1.5;
        live_update.speech.auto_advance = true;
        live_update.speech.volume = 0.75;
        live_update.karafuda.reveal_role_immediately = false;
        let updated = engine.update_settings(live_update.clone()).unwrap();
        assert_eq!(updated.phase, SessionPhase::Playing);
        assert_eq!(updated.settings.speech.voice, EmbeddedVoiceId::Zundamon);
        assert_eq!(
            updated.settings.speech.reading_style,
            ReadingStyle::Competitive
        );
        assert_eq!(
            updated.settings.speech.competitive_flow,
            CompetitiveFlow::Kaeshi
        );
        assert_eq!(updated.settings.speech.kaeshi_pause_ms, 1400);
        assert!((updated.settings.speech.playback_rate - 1.5).abs() < f64::EPSILON);
        assert!(updated.settings.speech.auto_advance);
        assert!(!updated.settings.karafuda.reveal_role_immediately);
        // 進行中の本札キューは破壊されず残り1枚の青本札を引き切れる
        assert_eq!(updated.progress.total_target_cards, 2);
        assert_eq!(updated.progress.remaining_target_cards, 1);

        let next = engine.next_card().unwrap();
        assert_eq!(next.phase, SessionPhase::Playing);
        assert_eq!(next.current_card.as_ref().unwrap().poem.color, Color::Blue);
        let finished = engine.next_card().unwrap();
        assert_eq!(finished.phase, SessionPhase::Finished);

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
    fn update_settings_auto_removes_overlapping_karafuda_colors_and_respects_include_already_read()
    {
        let mut engine = SessionEngine::new(sample_joka(), GameSettings::default());
        let settings = GameSettings {
            selected_colors: vec![Color::Blue, Color::Pink],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: None,
                include_already_read: false,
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
        assert!(!updated.karafuda_pool_empty);
        assert_eq!(updated.progress.karafuda_pool_size, 20);

        let cleared = GameSettings {
            selected_colors: vec![Color::Blue, Color::Pink, Color::Yellow],
            ..updated.settings
        };
        let after_overlap = engine.update_settings(cleared).unwrap();
        assert_eq!(after_overlap.settings.karafuda.allowed_colors, Some(vec![]));
        assert!(after_overlap.karafuda_pool_empty);
        assert_eq!(after_overlap.progress.karafuda_pool_size, 0);

        // include_already_read を有効にすれば未選択色0でも karafuda_pool_empty == false
        let with_already_read = GameSettings {
            karafuda: KarafudaSettings {
                include_already_read: true,
                ..after_overlap.settings.karafuda
            },
            ..after_overlap.settings
        };
        let after_enable_recycle = engine.update_settings(with_already_read).unwrap();
        assert!(!after_enable_recycle.karafuda_pool_empty);
    }

    #[test]
    fn deterministic_early_safe_zone_max_count_and_immediate_finish_on_last_target() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        // 確率80%・常に0を返すRNG + activate_below_remaining=5 + max_count=3
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 80,
                max_count: Some(3),
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        let mut rng = ScriptedRng::always(0, 0);
        let mut snap = engine
            .start_session_with_rng(&all, joka, settings, &mut rng)
            .unwrap();
        let mut drawn = Vec::new();

        while snap.phase == SessionPhase::Playing {
            let card = snap.current_card.clone().unwrap();
            if card.sequence_number <= 16 {
                assert_eq!(
                    card.role,
                    CardRole::Target,
                    "seq #{} must be Target in early safe zone",
                    card.sequence_number
                );
                assert_eq!(card.karafuda_source, None);
            }
            if card.role == CardRole::Karafuda {
                assert_eq!(card.karafuda_source, Some(KarafudaSource::UnselectedColor));
                assert!(
                    (1..5).contains(&snap.progress.remaining_target_cards),
                    "karafuda appeared with remaining_target_cards={}",
                    snap.progress.remaining_target_cards
                );
            }
            drawn.push(card);
            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert_eq!(snap.phase, SessionPhase::Finished);
        assert!(snap.current_card.is_none());
        assert_eq!(snap.progress.drawn_target_cards, 20);
        assert_eq!(snap.progress.remaining_target_cards, 0);
        assert_eq!(snap.progress.drawn_karafuda_cards, 3);
        assert_eq!(drawn.len(), 23);
        // 17..=19 枚目で上限3枚のお手つきを引き、20..=23 枚目が残り4枚の本札、20枚目本札の直後に即終了
        assert_eq!(drawn.last().map(|c| c.role), Some(CardRole::Target));
    }

    #[test]
    fn deterministic_immediate_finish_even_when_karafuda_still_available_and_rng_rolls_zero() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        // 最後の本札を引いた直後は、max_count無制限・確率80%・未選択80枚残・RNG=0 でも即座に Finished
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
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        // 最初の20回は roll=99（本札を引き切る）、21回目は roll=0（空札が成立し得る値だが本札0枚なので即終了）
        let mut rolls = vec![99_u8; 20];
        rolls.push(0_u8);
        let mut rng = ScriptedRng::from_rolls(rolls, 0);

        let mut snap = engine
            .start_session_with_rng(&all, joka, settings, &mut rng)
            .unwrap();
        let mut count = 0_u32;
        while snap.phase == SessionPhase::Playing {
            let card = snap.current_card.as_ref().unwrap();
            assert_eq!(card.role, CardRole::Target);
            count += 1;
            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert_eq!(count, 20);
        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(snap.progress.drawn_target_cards, 20);
        assert_eq!(snap.progress.drawn_karafuda_cards, 0);
        assert_eq!(snap.progress.remaining_target_cards, 0);
        assert_eq!(snap.progress.karafuda_pool_size, 80);
    }

    #[test]
    fn deterministic_include_already_read_all_five_colors_prevents_consecutive_and_refills_on_exhaustion()
     {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        let settings = GameSettings {
            selected_colors: Color::ALL.to_vec(),
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 80,
                max_count: None,
                include_already_read: true,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        // 1〜2枚目は候補0のためrollを消費せず本札(T1, T2)。
        // 3〜6枚目はroll=0で連続4回空札を引き、T1->T2（1周目）に続き再セット後のT1->T2（2周目）を検証。
        // 7枚目はroll=99で新出本札T3を引き、8枚目はroll=0（T3直後でも既読{T1,T2}が復活し確率が途切れない）。
        // 以降はroll=99で残り本札を完読する。
        let mut rng = ScriptedRng::from_rolls([0, 0, 0, 0, 99, 0], 99);
        let mut snap = engine
            .start_session_with_rng(&all, joka, settings, &mut rng)
            .unwrap();
        assert!(!snap.karafuda_pool_empty);
        assert!(snap.notice.is_none());

        let mut drawn_cards = Vec::new();
        while snap.phase == SessionPhase::Playing {
            drawn_cards.push(snap.current_card.clone().unwrap());
            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(snap.progress.drawn_target_cards, 100);
        assert_eq!(snap.progress.remaining_target_cards, 0);
        assert_eq!(snap.progress.drawn_karafuda_cards, 5);

        // 1枚目・2枚目は連続防止のため既読お手つきが出ず本札
        assert_eq!(drawn_cards[0].role, CardRole::Target);
        assert_eq!(drawn_cards[1].role, CardRole::Target);
        // 3〜4枚目：1周目の既読再利用（T1 -> T2）
        assert_eq!(drawn_cards[2].role, CardRole::Karafuda);
        assert_eq!(
            drawn_cards[2].karafuda_source,
            Some(KarafudaSource::AlreadyRead)
        );
        assert_eq!(drawn_cards[2].poem.id, drawn_cards[0].poem.id);
        assert_eq!(drawn_cards[3].role, CardRole::Karafuda);
        assert_eq!(
            drawn_cards[3].karafuda_source,
            Some(KarafudaSource::AlreadyRead)
        );
        assert_eq!(drawn_cards[3].poem.id, drawn_cards[1].poem.id);
        // 5〜6枚目：使い切り自動リセット後の2周目再利用（T1 -> T2）
        assert_eq!(drawn_cards[4].role, CardRole::Karafuda);
        assert_eq!(drawn_cards[4].poem.id, drawn_cards[0].poem.id);
        assert_eq!(drawn_cards[5].role, CardRole::Karafuda);
        assert_eq!(drawn_cards[5].poem.id, drawn_cards[1].poem.id);
        // 7枚目：新出本札T3、8枚目：直前のT3を除いた既読{T1, T2}が復活して即空札成立
        assert_eq!(drawn_cards[6].role, CardRole::Target);
        assert_eq!(drawn_cards[7].role, CardRole::Karafuda);
        assert_eq!(
            drawn_cards[7].karafuda_source,
            Some(KarafudaSource::AlreadyRead)
        );
        assert_ne!(drawn_cards[7].poem.id, drawn_cards[6].poem.id);

        // 全試合を通して：連続同一歌ゼロ、既読お手つきは必ず先にTargetとして登場済み、最終札はTarget
        let mut seen_targets = HashSet::new();
        let mut recycled_counts: HashMap<u8, u32> = HashMap::new();
        let mut prev_id: Option<u8> = None;
        for card in &drawn_cards {
            assert_ne!(
                prev_id,
                Some(card.poem.id),
                "consecutive duplicate poem #{} at seq #{}",
                card.poem.id,
                card.sequence_number
            );
            match card.role {
                CardRole::Target => {
                    assert_eq!(card.karafuda_source, None);
                    assert!(seen_targets.insert(card.poem.id));
                }
                CardRole::Karafuda => {
                    assert_eq!(card.karafuda_source, Some(KarafudaSource::AlreadyRead));
                    assert!(
                        seen_targets.contains(&card.poem.id),
                        "recycled poem #{} was not previously drawn as Target",
                        card.poem.id
                    );
                    *recycled_counts.entry(card.poem.id).or_insert(0) += 1;
                }
            }
            prev_id = Some(card.poem.id);
        }
        assert_eq!(seen_targets.len(), 100);
        assert!(
            recycled_counts.values().any(|&count| count >= 2),
            "expected at least one already-read poem to be reused across multiple refill cycles"
        );
        assert_eq!(drawn_cards.last().map(|c| c.role), Some(CardRole::Target));
    }

    #[test]
    fn unselected_color_pool_refills_on_exhaustion_preserving_probability_and_no_consecutive() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        // 本札: 青20枚 / 空札指定: 緑20枚のみ / 既読本札OFF / 上限なし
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

        // 最初の45枚をすべて空札（緑20枚 x 2周 + 3周目の5枚）にし、以降20枚を青本札で完読
        let mut rng = ScriptedRng::from_rolls(vec![0_u8; 45], 99);
        let mut snap = engine
            .start_session_with_rng(&all, joka, settings.clone(), &mut rng)
            .unwrap();

        let mut karafuda_ids = Vec::new();
        let mut prev_id: Option<u8> = None;
        let mut checked_refill_boundary = false;

        while snap.phase == SessionPhase::Playing {
            let card = snap.current_card.clone().unwrap();
            assert_ne!(
                prev_id,
                Some(card.poem.id),
                "consecutive duplicate poem #{} at seq #{}",
                card.poem.id,
                card.sequence_number
            );
            prev_id = Some(card.poem.id);

            if card.role == CardRole::Karafuda {
                assert_eq!(card.poem.color, Color::Green);
                assert_eq!(card.karafuda_source, Some(KarafudaSource::UnselectedColor));
                karafuda_ids.push(card.poem.id);

                if karafuda_ids.len() == 19 {
                    assert_eq!(snap.progress.karafuda_pool_size, 1);
                } else if karafuda_ids.len() == 20 {
                    // 20枚目で使い切り即再セット（直前の1枚を除く19枚が利用可能）
                    assert_eq!(snap.progress.karafuda_pool_size, 19);
                    assert!(!snap.karafuda_pool_empty);
                    // 使い切り直後に設定変更（速度変更）しても空プール誤判定にならない
                    let mut live = settings.clone();
                    live.speech.playback_rate = 1.25;
                    let updated = engine.update_settings(live).unwrap();
                    assert!(!updated.karafuda_pool_empty);
                    assert_eq!(updated.progress.karafuda_pool_size, 19);
                    checked_refill_boundary = true;
                }
            } else {
                assert_eq!(card.poem.color, Color::Blue);
            }

            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert!(checked_refill_boundary);
        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(snap.progress.drawn_target_cards, 20);
        assert_eq!(snap.progress.drawn_karafuda_cards, 45);
        assert_eq!(karafuda_ids.len(), 45);

        // 1周目(0..20)と2周目(20..40)はいずれも緑20枚を重複なく1回ずつ消化
        let round1: HashSet<u8> = karafuda_ids[0..20].iter().copied().collect();
        let round2: HashSet<u8> = karafuda_ids[20..40].iter().copied().collect();
        assert_eq!(round1.len(), 20);
        assert_eq!(round2.len(), 20);
        assert_eq!(round1, round2);
        // 1周目最後の札と2周目最初の札は必ず異なる
        assert_ne!(karafuda_ids[19], karafuda_ids[20]);
    }

    #[test]
    fn max_count_above_single_pool_size_is_reached_via_refill() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        // 緑20枚のみ指定だが max_count=25 なので、再セットにより25枚ちょうどまで出る
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 80,
                max_count: Some(25),
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: Some(vec![Color::Green]),
            },
            speech: SpeechSettings::default(),
        };

        let mut rng = ScriptedRng::always(0, 0);
        let mut snap = engine
            .start_session_with_rng(&all, joka, settings, &mut rng)
            .unwrap();
        let mut prev_id: Option<u8> = None;

        while snap.phase == SessionPhase::Playing {
            let card = snap.current_card.as_ref().unwrap();
            assert_ne!(prev_id, Some(card.poem.id));
            prev_id = Some(card.poem.id);
            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(snap.progress.drawn_target_cards, 20);
        assert_eq!(snap.progress.drawn_karafuda_cards, 25);
        assert_eq!(snap.history.last().map(|c| c.role), Some(CardRole::Target));
    }

    #[test]
    fn unselected_and_already_read_pools_refill_independently_when_combined() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        // 本札: 青20枚 / 空札: 緑20枚 + 既読本札ON / 上限なし
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 80,
                max_count: None,
                include_already_read: true,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: Some(vec![Color::Green]),
            },
            speech: SpeechSettings::default(),
        };

        // 1〜2枚目: 青本札(roll=99) -> 3〜24枚目: 緑20枚を使い切り再セット後さらに2枚(roll=0, pick=0)
        // この時点で緑の残りは18枚なので、インデックス18は常に既読本札の先頭要素を指す。
        // -> 25〜28枚目: 既読青2枚を1周＋独立再セット後の2周目(roll=0, pick=18) -> 以降は本札完読
        let mut rolls = vec![99_u8; 2];
        rolls.extend(vec![0_u8; 26]);
        let mut picks = vec![0_usize; 22];
        picks.extend(vec![18_usize, 18, 18, 18]);
        let mut rng = ScriptedRng {
            rolls: rolls.into(),
            picks: picks.into(),
            default_roll: 99,
            default_pick: 0,
        };

        let mut snap = engine
            .start_session_with_rng(&all, joka, settings, &mut rng)
            .unwrap();
        let mut unselected_drawn = 0_u32;
        let mut already_read_drawn = 0_u32;
        let mut unselected_counts: HashMap<u8, u32> = HashMap::new();
        let mut already_read_counts: HashMap<u8, u32> = HashMap::new();
        let mut prev_id: Option<u8> = None;

        while snap.phase == SessionPhase::Playing {
            let card = snap.current_card.as_ref().unwrap();
            assert_ne!(prev_id, Some(card.poem.id));
            prev_id = Some(card.poem.id);
            if card.role == CardRole::Karafuda {
                match card.karafuda_source {
                    Some(KarafudaSource::UnselectedColor) => {
                        assert_eq!(card.poem.color, Color::Green);
                        unselected_drawn += 1;
                        *unselected_counts.entry(card.poem.id).or_insert(0) += 1;
                    }
                    Some(KarafudaSource::AlreadyRead) => {
                        assert_eq!(card.poem.color, Color::Blue);
                        already_read_drawn += 1;
                        *already_read_counts.entry(card.poem.id).or_insert(0) += 1;
                    }
                    None => panic!("karafuda card must carry source"),
                }
            }
            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(snap.progress.drawn_target_cards, 20);
        // 緑が20枚を超えて再セット後も出題され、既読青も2枚を超えて独立再セットされている
        assert_eq!(unselected_drawn, 22);
        assert_eq!(already_read_drawn, 4);
        assert_eq!(unselected_counts.len(), 20);
        assert!(unselected_counts.values().any(|&count| count >= 2));
        assert_eq!(already_read_counts.len(), 2);
        assert!(already_read_counts.values().all(|&count| count == 2));
    }

    #[test]
    fn single_poem_unselected_master_avoids_consecutive_and_terminates() {
        let poems = sample_poems();
        let joka = sample_joka();
        let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());

        // sample_poems では緑が1枚だけ（最小境界ケース）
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

        // 1枚目: 緑(空札) -> 2枚目: 緑が直前なので除外され青#1(本札) -> 3枚目: 緑が復活し再出題 -> 4枚目: 青#2 -> 終了
        let mut rng = ScriptedRng::always(0, 0);
        let mut snap = engine
            .start_session_with_rng(&poems, joka, settings, &mut rng)
            .unwrap();
        let mut roles = Vec::new();
        let mut prev_id: Option<u8> = None;

        while snap.phase == SessionPhase::Playing {
            let card = snap.current_card.as_ref().unwrap();
            assert_ne!(prev_id, Some(card.poem.id));
            prev_id = Some(card.poem.id);
            roles.push(card.role);
            snap = engine.next_card_with_rng(&mut rng).unwrap();
        }

        assert_eq!(snap.phase, SessionPhase::Finished);
        assert_eq!(
            roles,
            vec![
                CardRole::Karafuda,
                CardRole::Target,
                CardRole::Karafuda,
                CardRole::Target
            ]
        );
    }

    #[test]
    fn statistical_auto_unselected_color_refill_preserves_80_percent_probability() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();

        // 自動（未選択色）モードで4色選択（本札80枚・未選択1色=緑20枚）・確率80%・上限なし
        // 1試合あたり期待空札数は320枚（緑20枚の16周分）。再セットなしでは20枚で頭打ちになり確率が崩壊する。
        let settings = GameSettings {
            selected_colors: vec![Color::Blue, Color::Pink, Color::Yellow, Color::Orange],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 80,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        let mut total_draws: u32 = 0;
        let mut total_karafuda: u32 = 0;

        for _ in 0..20 {
            let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
            let mut snap = engine
                .start_session(&all, joka.clone(), settings.clone())
                .unwrap();
            let mut prev_id: Option<u8> = None;
            let mut last_role = None;

            while snap.phase == SessionPhase::Playing {
                let card = snap.current_card.as_ref().unwrap();
                assert_ne!(prev_id, Some(card.poem.id));
                prev_id = Some(card.poem.id);
                total_draws += 1;
                if card.role == CardRole::Karafuda {
                    assert_eq!(card.poem.color, Color::Green);
                    assert_eq!(card.karafuda_source, Some(KarafudaSource::UnselectedColor));
                    total_karafuda += 1;
                }
                last_role = Some(card.role);
                snap = engine.next_card().unwrap();
            }

            assert_eq!(snap.phase, SessionPhase::Finished);
            assert_eq!(snap.progress.drawn_target_cards, 80);
            assert!(
                snap.progress.drawn_karafuda_cards > 20,
                "expected >20 karafuda via auto pool refill, got {}",
                snap.progress.drawn_karafuda_cards
            );
            assert_eq!(last_role, Some(CardRole::Target));
        }

        let observed_rate = f64::from(total_karafuda) / f64::from(total_draws);
        assert!(
            (0.75..=0.85).contains(&observed_rate),
            "expected auto-mode 80% karafuda rate (0.75..=0.85), observed {observed_rate:.4} ({total_karafuda}/{total_draws})"
        );
    }

    #[test]
    fn statistical_all_five_colors_already_read_refill_preserves_50_percent_probability_from_third_card()
     {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();

        // 全5色（本札100枚）＋既読本札ON＋確率50%＋上限なし
        // 1〜2枚目は連続防止で本札、3枚目以降は再セットにより常に50%を維持する。
        let settings = GameSettings {
            selected_colors: Color::ALL.to_vec(),
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Heavy,
                probability_percent: 50,
                max_count: None,
                include_already_read: true,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        let mut eligible_draws: u32 = 0;
        let mut total_karafuda: u32 = 0;
        let mut saw_multi_cycle_reuse = false;

        for _ in 0..50 {
            let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
            let mut snap = engine
                .start_session(&all, joka.clone(), settings.clone())
                .unwrap();
            let mut seq: u32 = 0;
            let mut prev_id: Option<u8> = None;
            let mut last_role = None;
            let mut reuse_counts: HashMap<u8, u32> = HashMap::new();

            while snap.phase == SessionPhase::Playing {
                let card = snap.current_card.as_ref().unwrap();
                seq += 1;
                assert_ne!(prev_id, Some(card.poem.id));
                prev_id = Some(card.poem.id);
                if seq <= 2 {
                    assert_eq!(card.role, CardRole::Target);
                } else {
                    eligible_draws += 1;
                    if card.role == CardRole::Karafuda {
                        assert_eq!(card.karafuda_source, Some(KarafudaSource::AlreadyRead));
                        total_karafuda += 1;
                        let count = reuse_counts.entry(card.poem.id).or_insert(0);
                        *count += 1;
                        if *count >= 2 {
                            saw_multi_cycle_reuse = true;
                        }
                    }
                }
                last_role = Some(card.role);
                snap = engine.next_card().unwrap();
            }

            assert_eq!(snap.phase, SessionPhase::Finished);
            assert_eq!(snap.progress.drawn_target_cards, 100);
            assert_eq!(last_role, Some(CardRole::Target));
        }

        assert!(saw_multi_cycle_reuse);
        let observed_rate = f64::from(total_karafuda) / f64::from(eligible_draws);
        assert!(
            (0.45..=0.55).contains(&observed_rate),
            "expected all-5-color already-read 50% rate from card 3 onward (0.45..=0.55), observed {observed_rate:.4} ({total_karafuda}/{eligible_draws})"
        );
    }

    #[test]
    fn statistical_1000_trials_endgame_karafuda_rate_converges_near_25_percent() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        let mut total_endgame_draws: u32 = 0;
        let mut total_karafuda_draws: u32 = 0;

        for _ in 0..1000 {
            let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
            let mut snap = engine
                .start_session(&all, joka.clone(), settings.clone())
                .unwrap();
            let mut seq: u32 = 0;
            let mut last_role = None;

            while snap.phase == SessionPhase::Playing {
                let card = snap.current_card.as_ref().unwrap();
                seq += 1;
                if seq <= 16 {
                    assert_eq!(card.role, CardRole::Target);
                } else {
                    total_endgame_draws += 1;
                    if card.role == CardRole::Karafuda {
                        total_karafuda_draws += 1;
                        assert!((1..5).contains(&snap.progress.remaining_target_cards));
                    }
                }
                last_role = Some(card.role);
                snap = engine.next_card().unwrap();
            }

            assert_eq!(snap.phase, SessionPhase::Finished);
            assert_eq!(snap.progress.drawn_target_cards, 20);
            assert_eq!(last_role, Some(CardRole::Target));
        }

        let observed_rate = f64::from(total_karafuda_draws) / f64::from(total_endgame_draws);
        assert!(
            (0.18..=0.32).contains(&observed_rate),
            "expected endgame karafuda rate near 0.25 (0.18..=0.32), observed {observed_rate:.4} ({total_karafuda_draws}/{total_endgame_draws})"
        );
    }

    #[test]
    fn statistical_1000_trials_activate_below_2_draws_final_target_first_about_75_percent() {
        let all = crate::data::all_poems();
        let joka = crate::data::joka();
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
            include_joka: false,
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(2),
                allowed_colors: None,
            },
            speech: SpeechSettings::default(),
        };

        let mut immediate_final_target_count: u32 = 0;

        for _ in 0..1000 {
            let mut engine = SessionEngine::new(joka.clone(), GameSettings::default());
            let mut snap = engine
                .start_session(&all, joka.clone(), settings.clone())
                .unwrap();
            let mut seq: u32 = 0;
            let mut last_role = None;

            while snap.phase == SessionPhase::Playing {
                let card = snap.current_card.as_ref().unwrap();
                seq += 1;
                if seq <= 19 {
                    assert_eq!(card.role, CardRole::Target);
                } else if seq == 20 && card.role == CardRole::Target {
                    immediate_final_target_count += 1;
                }
                last_role = Some(card.role);
                snap = engine.next_card().unwrap();
            }

            assert_eq!(snap.phase, SessionPhase::Finished);
            assert_eq!(snap.progress.drawn_target_cards, 20);
            assert_eq!(last_role, Some(CardRole::Target));
        }

        assert!(
            (670..=830).contains(&immediate_final_target_count),
            "expected ~750/1000 trials (670..=830) to draw final target immediately on card 20, got {immediate_final_target_count}"
        );
    }
}
