//! 山札構築・お手つき札（空札）候補プール生成・シャッフルモジュール

use std::collections::{HashMap, HashSet};

use crate::domain::kimariji::compute_dynamic_kimariji_batch;
use crate::domain::shuffle_slice;
use crate::domain::types::{
    AppError, Color, GameSettings, KARAFUDA_PROBABILITY_MAX, KarafudaPreset, KarafudaSettings, Poem,
};

/// 構築済みデッキ（シャッフル済み本札キュー・未選択色お手つき候補プール・メタ情報）
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuiltDeck {
    /// 選択色の本札（重複なし・シャッフル済み）
    pub target_cards: Vec<Poem>,
    /// 未選択色（または許可指定色）のお手つき候補（重複なし・シャッフル済み）
    pub unselected_karafuda_pool: Vec<Poem>,
    /// 各歌 ID に対する選択色本札母集団での動的決まり字キャッシュ
    pub dynamic_kimariji_map: HashMap<u8, String>,
    /// お手つき候補プールが空であるか（未選択色プールが空かつ `include_already_read == false`）
    pub karafuda_pool_empty: bool,
    /// ユーザーへ提示する通知メッセージ（空札有効かつ候補プールが空の場合など）
    pub notice: Option<String>,
}

/// 選択された色リストを重複除去し、`Color::ALL` 順へ正規化する。
///
/// 0色選択時は `AppError::NoColorsSelected` を返す。
pub fn normalize_selected_colors(selected_colors: &[Color]) -> Result<Vec<Color>, AppError> {
    let normalized: Vec<Color> = Color::ALL
        .into_iter()
        .filter(|color| selected_colors.contains(color))
        .collect();
    if normalized.is_empty() {
        return Err(AppError::NoColorsSelected);
    }
    Ok(normalized)
}

/// 空札の許可色設定を正規化する。
///
/// - `None`（自動モード）は `None` のまま返す。
/// - `Some(colors)`（色指定モード）は重複を除去し、本札色（`selected_colors`）に含まれる色を除外したうえで `Color::ALL` 順へ並べる。
pub fn normalize_karafuda_allowed_colors(
    allowed_colors: Option<&[Color]>,
    selected_colors: &[Color],
) -> Option<Vec<Color>> {
    let allowed = allowed_colors?;
    Some(
        Color::ALL
            .into_iter()
            .filter(|color| allowed.contains(color) && !selected_colors.contains(color))
            .collect(),
    )
}

/// 本札色と空札設定から、実際に未選択色の空札候補プールとして使用する色一覧を算出する。
pub fn resolve_karafuda_pool_colors(
    selected_colors: &[Color],
    allowed_colors: Option<&[Color]>,
) -> Vec<Color> {
    match allowed_colors {
        None => Color::ALL
            .into_iter()
            .filter(|color| !selected_colors.contains(color))
            .collect(),
        Some(allowed) => Color::ALL
            .into_iter()
            .filter(|color| allowed.contains(color) && !selected_colors.contains(color))
            .collect(),
    }
}

/// 空札設定から各ドローあたりの実効お手つき出現確率（`0..=80`）を算出する。
pub const fn effective_karafuda_probability_percent(karafuda: &KarafudaSettings) -> u8 {
    if !karafuda.enabled {
        return 0;
    }
    match karafuda.preset {
        KarafudaPreset::None => 0,
        KarafudaPreset::Custom => {
            if karafuda.probability_percent > KARAFUDA_PROBABILITY_MAX {
                KARAFUDA_PROBABILITY_MAX
            } else {
                karafuda.probability_percent
            }
        }
        other => other.default_probability_percent(),
    }
}

/// カタログの歌一覧と試合設定から、シャッフル済みの本札キューおよび未選択色お手つき候補プールを構築する。
pub fn build_deck(all_poems: &[Poem], settings: &GameSettings) -> Result<BuiltDeck, AppError> {
    build_deck_with_shuffler(all_poems, settings, shuffle_slice, shuffle_slice)
}

/// テスト決定性確保のため、本札用・未選択色お手つきプール用のシャッフル関数を注入可能な内部ビルダー。
pub fn build_deck_with_shuffler<F1, F2>(
    all_poems: &[Poem],
    settings: &GameSettings,
    mut shuffle_targets: F1,
    mut shuffle_karafuda: F2,
) -> Result<BuiltDeck, AppError>
where
    F1: FnMut(&mut [Poem]),
    F2: FnMut(&mut [Poem]),
{
    settings.validate()?;
    let selected_colors = normalize_selected_colors(&settings.selected_colors)?;
    let karafuda_pool_colors = resolve_karafuda_pool_colors(
        &selected_colors,
        settings.karafuda.allowed_colors.as_deref(),
    );

    let mut seen_ids = HashSet::with_capacity(all_poems.len());
    let mut target_cards = Vec::new();
    let mut unselected_karafuda_pool = Vec::new();

    for poem in all_poems {
        if !seen_ids.insert(poem.id) {
            continue;
        }
        if selected_colors.contains(&poem.color) {
            target_cards.push(poem.clone());
        } else if karafuda_pool_colors.contains(&poem.color) {
            unselected_karafuda_pool.push(poem.clone());
        }
    }

    if target_cards.is_empty() {
        return Err(AppError::Internal {
            message: "選択された色に該当する歌が見つかりませんでした".to_owned(),
        });
    }

    // 選択中色セットの本札全体に対して、本札・未選択色お手つき候補の動的決まり字を一括算出する
    let kimariji_values = compute_dynamic_kimariji_batch(
        target_cards.iter().chain(unselected_karafuda_pool.iter()),
        &target_cards,
    );
    let dynamic_kimariji_map: HashMap<u8, String> = target_cards
        .iter()
        .chain(unselected_karafuda_pool.iter())
        .map(|poem| poem.id)
        .zip(kimariji_values)
        .collect();

    shuffle_targets(&mut target_cards);
    shuffle_karafuda(&mut unselected_karafuda_pool);

    let karafuda_pool_empty =
        unselected_karafuda_pool.is_empty() && !settings.karafuda.include_already_read;
    let effective_prob = effective_karafuda_probability_percent(&settings.karafuda);
    let notice = build_empty_pool_notice(
        karafuda_pool_empty,
        effective_prob,
        settings,
        &selected_colors,
        target_cards.len(),
    );

    Ok(BuiltDeck {
        target_cards,
        unselected_karafuda_pool,
        dynamic_kimariji_map,
        karafuda_pool_empty,
        notice,
    })
}

fn build_empty_pool_notice(
    karafuda_pool_empty: bool,
    effective_prob: u8,
    settings: &GameSettings,
    selected_colors: &[Color],
    target_count: usize,
) -> Option<String> {
    if !karafuda_pool_empty || effective_prob == 0 || settings.karafuda.max_count == Some(0) {
        return None;
    }

    if selected_colors.len() == Color::ALL.len() {
        Some(format!(
            "全5色選択中かつ既読本札オフのためお手つき候補プールが空です。本札{target_count}枚のみで開始しました。"
        ))
    } else if settings.karafuda.allowed_colors.is_some() {
        Some(format!(
            "指定されたお手つき札の色がなく既読本札もオフのため、本札{target_count}枚のみで開始しました。"
        ))
    } else {
        Some(format!(
            "お手つき候補プールが空のため、本札{target_count}枚のみで開始しました。"
        ))
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
    use crate::domain::kimariji::compute_dynamic_kimariji;
    use crate::domain::types::{KamiVerse, ShimoVerse};

    fn synthetic_100_poems() -> Vec<Poem> {
        let mut poems = Vec::with_capacity(100);
        let mut id: u8 = 1;
        for color in Color::ALL {
            for idx in 0_u8..20 {
                let prefix = format!("うた{id:03}");
                poems.push(Poem {
                    id,
                    color,
                    author: format!("作者{id}"),
                    author_kana: format!("さくしゃ{id}"),
                    kimariji_standard: prefix.clone(),
                    kami: KamiVerse {
                        kanji: [
                            format!("{prefix}いち"),
                            format!("に{idx}"),
                            "さん".to_owned(),
                        ],
                        fuda_kana: [
                            format!("{prefix}いち"),
                            format!("に{idx}"),
                            "さん".to_owned(),
                        ],
                        modern_kana: [
                            format!("{prefix}いち"),
                            format!("に{idx}"),
                            "さん".to_owned(),
                        ],
                        tts_reading: [
                            format!("{prefix}いち"),
                            format!("に{idx}"),
                            "さん".to_owned(),
                        ],
                    },
                    shimo: ShimoVerse {
                        kanji: ["よん".to_owned(), "ご".to_owned()],
                        fuda_kana: ["よん".to_owned(), "ご".to_owned()],
                        modern_kana: ["よん".to_owned(), "ご".to_owned()],
                        tts_reading: ["よん".to_owned(), "ご".to_owned()],
                    },
                    modern_translation: format!("歌{id}の現代語訳。"),
                });
                id = id.saturating_add(1);
            }
        }
        poems
    }

    #[test]
    fn normalize_colors_deduplicates_and_orders_canonically() {
        let normalized =
            normalize_selected_colors(&[Color::Orange, Color::Blue, Color::Orange, Color::Yellow])
                .unwrap();
        assert_eq!(normalized, vec![Color::Blue, Color::Yellow, Color::Orange]);
    }

    #[test]
    fn normalize_colors_rejects_empty() {
        assert_eq!(
            normalize_selected_colors(&[]),
            Err(AppError::NoColorsSelected)
        );
    }

    #[test]
    fn effective_probability_matches_presets_and_custom_bounds() {
        let disabled = KarafudaSettings {
            enabled: false,
            preset: KarafudaPreset::Heavy,
            probability_percent: 50,
            ..KarafudaSettings::default()
        };
        assert_eq!(effective_karafuda_probability_percent(&disabled), 0);

        let none_preset = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::None,
            probability_percent: 40,
            ..KarafudaSettings::default()
        };
        assert_eq!(effective_karafuda_probability_percent(&none_preset), 0);

        let light = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Light,
            probability_percent: 15,
            ..KarafudaSettings::default()
        };
        assert_eq!(effective_karafuda_probability_percent(&light), 15);

        let standard = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Standard,
            probability_percent: 25,
            ..KarafudaSettings::default()
        };
        assert_eq!(effective_karafuda_probability_percent(&standard), 25);

        let heavy = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Heavy,
            probability_percent: 50,
            ..KarafudaSettings::default()
        };
        assert_eq!(effective_karafuda_probability_percent(&heavy), 50);

        let custom = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Custom,
            probability_percent: 37,
            ..KarafudaSettings::default()
        };
        assert_eq!(effective_karafuda_probability_percent(&custom), 37);

        let custom_clamped = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Custom,
            probability_percent: 95,
            ..KarafudaSettings::default()
        };
        assert_eq!(
            effective_karafuda_probability_percent(&custom_clamped),
            KARAFUDA_PROBABILITY_MAX
        );
    }

    #[test]
    fn build_deck_respects_allowed_karafuda_colors_and_excludes_target_overlap() {
        let poems = synthetic_100_poems();

        // 本札: 青・ピンク / お手つき指定: 緑・青（重複の青は除外され緑20枚のみ）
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
                allowed_colors: Some(vec![Color::Green, Color::Blue, Color::Green]),
            },
            ..GameSettings::default()
        };

        let deck = build_deck(&poems, &settings).unwrap();
        assert_eq!(deck.target_cards.len(), 40);
        assert_eq!(deck.unselected_karafuda_pool.len(), 20);
        assert!(!deck.karafuda_pool_empty);
        assert!(deck.notice.is_none());
        assert!(
            deck.target_cards
                .iter()
                .all(|p| matches!(p.color, Color::Blue | Color::Pink))
        );
        assert!(
            deck.unselected_karafuda_pool
                .iter()
                .all(|p| p.color == Color::Green)
        );

        let unique_ids: HashSet<u8> = deck
            .target_cards
            .iter()
            .chain(deck.unselected_karafuda_pool.iter())
            .map(|p| p.id)
            .collect();
        assert_eq!(unique_ids.len(), 60);

        // 許可色が本札色のみかつ既読本札オフ -> 空プール＋通知
        let empty_allowed_no_recycle = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: Some(vec![Color::Blue]),
            },
            ..GameSettings::default()
        };
        let deck_empty = build_deck(&poems, &empty_allowed_no_recycle).unwrap();
        assert_eq!(deck_empty.target_cards.len(), 20);
        assert_eq!(deck_empty.unselected_karafuda_pool, Vec::new());
        assert!(deck_empty.karafuda_pool_empty);
        assert!(deck_empty.notice.is_some());

        // 許可色が空配列でも既読本札オンなら karafuda_pool_empty == false かつ通知なし
        let empty_allowed_with_recycle = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: None,
                include_already_read: true,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: Some(Vec::new()),
            },
            ..GameSettings::default()
        };
        let deck_recycle = build_deck(&poems, &empty_allowed_with_recycle).unwrap();
        assert_eq!(deck_recycle.target_cards.len(), 20);
        assert_eq!(deck_recycle.unselected_karafuda_pool, Vec::new());
        assert!(!deck_recycle.karafuda_pool_empty);
        assert!(deck_recycle.notice.is_none());
    }

    #[test]
    fn all_five_colors_karafuda_pool_empty_depends_on_include_already_read() {
        let poems = synthetic_100_poems();

        let without_recycle = GameSettings {
            selected_colors: Color::ALL.to_vec(),
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Heavy,
                probability_percent: 50,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };
        let deck_without = build_deck(&poems, &without_recycle).unwrap();
        assert_eq!(deck_without.target_cards.len(), 100);
        assert_eq!(deck_without.unselected_karafuda_pool, Vec::new());
        assert!(deck_without.karafuda_pool_empty);
        assert!(
            deck_without
                .notice
                .as_deref()
                .is_some_and(|msg| msg.contains("全5色") && msg.contains("100"))
        );

        let with_recycle = GameSettings {
            karafuda: KarafudaSettings {
                include_already_read: true,
                ..without_recycle.karafuda
            },
            ..without_recycle
        };
        let deck_with = build_deck(&poems, &with_recycle).unwrap();
        assert_eq!(deck_with.target_cards.len(), 100);
        assert_eq!(deck_with.unselected_karafuda_pool, Vec::new());
        assert!(!deck_with.karafuda_pool_empty);
        assert!(deck_with.notice.is_none());
    }

    #[test]
    fn invalid_karafuda_settings_and_zero_colors_are_rejected() {
        let poems = synthetic_100_poems();

        let empty_colors = GameSettings {
            selected_colors: Vec::new(),
            ..GameSettings::default()
        };
        assert_eq!(
            build_deck(&poems, &empty_colors),
            Err(AppError::NoColorsSelected)
        );

        for invalid_threshold in [0_u32, 1_u32, 101_u32] {
            let settings = GameSettings {
                selected_colors: vec![Color::Blue],
                karafuda: KarafudaSettings {
                    enabled: true,
                    preset: KarafudaPreset::Standard,
                    probability_percent: 25,
                    activate_below_remaining: Some(invalid_threshold),
                    ..KarafudaSettings::default()
                },
                ..GameSettings::default()
            };
            assert!(matches!(
                build_deck(&poems, &settings),
                Err(AppError::InvalidSettings { ref field, .. })
                    if field == "karafuda.activateBelowRemaining"
            ));
        }

        let invalid_prob = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Custom,
                probability_percent: 81,
                ..KarafudaSettings::default()
            },
            ..GameSettings::default()
        };
        assert!(matches!(
            build_deck(&poems, &invalid_prob),
            Err(AppError::InvalidSettings { ref field, .. })
                if field == "karafuda.probabilityPercent"
        ));
    }

    #[test]
    fn real_100_poems_dynamic_kimariji_map_covers_targets_and_karafuda() {
        let all = crate::data::all_poems();
        assert_eq!(all.len(), 100);

        let settings = GameSettings {
            selected_colors: vec![Color::Blue, Color::Yellow],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                probability_percent: 25,
                max_count: None,
                include_already_read: false,
                reveal_role_immediately: true,
                activate_below_remaining: Some(10),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };

        let deck = build_deck(&all, &settings).unwrap();
        assert_eq!(deck.target_cards.len(), 40);
        assert_eq!(deck.unselected_karafuda_pool.len(), 60);
        assert_eq!(deck.dynamic_kimariji_map.len(), 100);
        assert!(!deck.karafuda_pool_empty);
        assert!(deck.notice.is_none());

        for poem in deck
            .target_cards
            .iter()
            .chain(deck.unselected_karafuda_pool.iter())
        {
            let expected = compute_dynamic_kimariji(poem, &deck.target_cards);
            assert_eq!(
                deck.dynamic_kimariji_map.get(&poem.id),
                Some(&expected),
                "dynamic kimariji mismatch for poem #{}",
                poem.id
            );
        }
    }
}
