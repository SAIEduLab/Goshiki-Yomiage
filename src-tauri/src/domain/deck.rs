//! 山札構築・空札（お手つき誘発）選出・シャッフルモジュール

use std::collections::HashSet;

use crate::domain::kimariji::compute_dynamic_kimariji_batch;
use crate::domain::shuffle_slice;
use crate::domain::types::{
    AppError, CardRole, Color, DrawnCard, GameSettings, KarafudaPreset, KarafudaSettings, Poem,
};

/// 構築済みデッキとメタ情報
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct BuiltDeck {
    /// シャッフル済みの全札（`sequence_number` は `1..=cards.len()`）
    pub cards: Vec<DrawnCard>,
    /// 本札（`CardRole::Target`）の枚数
    pub target_count: u32,
    /// 空札（`CardRole::Karafuda`）の枚数
    pub karafuda_count: u32,
    /// 未選択色の空札プールが空であったか（全5色選択時など）
    pub karafuda_pool_empty: bool,
    /// ユーザーへ提示する通知メッセージ（全5色選択かつ空札有効時など）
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

/// 本札色と空札設定から、実際に空札候補プールとして使用する色一覧を算出する。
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

/// ターゲット枚数・空札プール枚数・空札設定から実際に混ぜる空札枚数を算出する。
///
/// - `fixed_count == Some(n)` のとき（枚数直接指定モード）: プール上限までちょうど `n` 枚を返す。
/// - `fixed_count == None` のとき（割合モード）: `preset` / `ratio_percent` / `max_count` から整数演算で算出する。
///
/// すべて整数演算で行い、ゼロ除算やオーバーフローが発生しないことを保証する。
pub fn calculate_karafuda_count(
    target_count: usize,
    karafuda_pool_len: usize,
    karafuda: &KarafudaSettings,
) -> usize {
    if !karafuda.enabled || target_count == 0 || karafuda_pool_len == 0 {
        return 0;
    }

    if let Some(fixed) = karafuda.fixed_count {
        return usize::from(fixed).min(karafuda_pool_len);
    }

    if karafuda.preset == KarafudaPreset::None {
        return 0;
    }

    let ratio = match karafuda.preset {
        KarafudaPreset::Custom => karafuda.ratio_percent,
        other => other.default_ratio_percent(),
    };

    let desired = target_count
        .saturating_mul(usize::from(ratio))
        .saturating_add(50)
        / 100;
    let capped = karafuda
        .max_count
        .map_or(desired, |limit| desired.min(usize::from(limit)));

    capped.min(karafuda_pool_len)
}

/// 空札を混ぜ始める前に配置する序盤安全区間（本札のみ）の枚数を算出する。
///
/// - `activate_below_remaining == Some(threshold)` かつ `2 <= threshold <= target_count` かつ空札が 1 枚以上あるとき：
///   残り本札が `threshold` 枚を切った（`threshold - 1` 枚以下になった）時点から終盤区間に入るため、
///   序盤安全区間は `target_count - (threshold - 1)` 枚となる。
/// - `None` または `threshold > target_count` のときは最初から混入するため `0` を返す。
pub fn calculate_safe_target_prefix_len(
    target_count: usize,
    karafuda_count: usize,
    activate_below_remaining: Option<u32>,
) -> usize {
    if karafuda_count == 0 || target_count <= 1 {
        return 0;
    }
    let Some(threshold) = activate_below_remaining else {
        return 0;
    };
    let Ok(threshold_usize) = usize::try_from(threshold) else {
        return 0;
    };
    if threshold_usize >= 2 && threshold_usize <= target_count {
        target_count.saturating_sub(threshold_usize.saturating_sub(1))
    } else {
        0
    }
}

/// カタログの歌一覧と試合設定から、重複なしシャッフル済みの山札を構築する。
pub fn build_deck(all_poems: &[Poem], settings: &GameSettings) -> Result<BuiltDeck, AppError> {
    build_deck_with_shuffler(all_poems, settings, shuffle_slice, shuffle_slice)
}

/// テスト決定性確保のため、空札プール用・本デッキ用のシャッフル関数を注入可能な内部ビルダー。
///
/// - 空札が 1 枚以上ある場合：
///   1. 本札プール全体をシャッフルし、先頭 `safe_target_count` 枚を序盤安全区間（本札のみ）に配置する。
///   2. 残りの本札から最終 1 枚を `CardRole::Target` として予約し、「場に本札が 0 枚の状態で空札を読む」事故を防ぐ。
///   3. 終盤本札（最終 1 枚を除く）と空札を統合してシャッフルし、末尾に予約した最終本札を配置する。
pub fn build_deck_with_shuffler<F1, F2>(
    all_poems: &[Poem],
    settings: &GameSettings,
    mut shuffle_karafuda: F1,
    mut shuffle_combined: F2,
) -> Result<BuiltDeck, AppError>
where
    F1: FnMut(&mut [Poem]),
    F2: FnMut(&mut [(Poem, CardRole, String)]),
{
    settings.validate()?;
    let selected_colors = normalize_selected_colors(&settings.selected_colors)?;
    let karafuda_pool_colors = resolve_karafuda_pool_colors(
        &selected_colors,
        settings.karafuda.allowed_colors.as_deref(),
    );

    let mut seen_ids = HashSet::with_capacity(all_poems.len());
    let mut target_pool = Vec::new();
    let mut karafuda_pool = Vec::new();

    for poem in all_poems {
        if !seen_ids.insert(poem.id) {
            continue;
        }
        if selected_colors.contains(&poem.color) {
            target_pool.push(poem.clone());
        } else if karafuda_pool_colors.contains(&poem.color) {
            karafuda_pool.push(poem.clone());
        }
    }

    if target_pool.is_empty() {
        return Err(AppError::Internal {
            message: "選択された色に該当する歌が見つかりませんでした".to_owned(),
        });
    }

    let karafuda_pool_empty = karafuda_pool.is_empty();
    let actual_karafuda_len =
        calculate_karafuda_count(target_pool.len(), karafuda_pool.len(), &settings.karafuda);

    if actual_karafuda_len > 0 {
        shuffle_karafuda(&mut karafuda_pool);
    }
    karafuda_pool.truncate(actual_karafuda_len);
    let chosen_karafuda = karafuda_pool.as_slice();

    let ordered = assemble_deck_order(
        &target_pool,
        chosen_karafuda,
        settings.karafuda.activate_below_remaining,
        &mut shuffle_combined,
    );

    let cards: Vec<DrawnCard> = ordered
        .into_iter()
        .enumerate()
        .map(|(index, (poem, role, dynamic_kimariji))| {
            let sequence_number = u32::try_from(index.saturating_add(1)).unwrap_or(u32::MAX);
            DrawnCard {
                sequence_number,
                poem,
                role,
                dynamic_kimariji,
            }
        })
        .collect();

    let target_count = u32::try_from(target_pool.len()).unwrap_or(u32::MAX);
    let karafuda_count = u32::try_from(actual_karafuda_len).unwrap_or(u32::MAX);

    let notice = if karafuda_pool_empty
        && settings.karafuda.enabled
        && settings.karafuda.fixed_count != Some(0)
    {
        if selected_colors.len() == Color::ALL.len() {
            Some(format!(
                "全5色選択中のため空札プールが空です。本札{}枚のみで開始しました。",
                target_pool.len()
            ))
        } else if settings.karafuda.allowed_colors.is_some() {
            Some(format!(
                "指定された空札色がないため、本札{}枚のみで開始しました。",
                target_pool.len()
            ))
        } else {
            Some(format!(
                "空札プールが空のため、本札{}枚のみで開始しました。",
                target_pool.len()
            ))
        }
    } else {
        None
    };

    Ok(BuiltDeck {
        cards,
        target_count,
        karafuda_count,
        karafuda_pool_empty,
        notice,
    })
}

fn assemble_deck_order<F>(
    target_pool: &[Poem],
    chosen_karafuda: &[Poem],
    activate_below_remaining: Option<u32>,
    shuffle_combined: &mut F,
) -> Vec<(Poem, CardRole, String)>
where
    F: FnMut(&mut [(Poem, CardRole, String)]),
{
    let target_kimarijis = compute_dynamic_kimariji_batch(target_pool.iter(), target_pool);
    let karafuda_kimarijis = compute_dynamic_kimariji_batch(chosen_karafuda.iter(), target_pool);

    let mut target_entries: Vec<(Poem, CardRole, String)> = target_pool
        .iter()
        .cloned()
        .zip(target_kimarijis)
        .map(|(poem, dynamic_kimariji)| (poem, CardRole::Target, dynamic_kimariji))
        .collect();
    shuffle_combined(&mut target_entries);

    if chosen_karafuda.is_empty() {
        return target_entries;
    }

    let safe_target_count = calculate_safe_target_prefix_len(
        target_entries.len(),
        chosen_karafuda.len(),
        activate_below_remaining,
    );
    let mut endgame_mix = target_entries.split_off(safe_target_count);
    let early_safe = target_entries;

    // 場に本札が0枚の状態で空札が読まれないよう、終盤区間の最終1枚は必ず本札に固定する
    let final_target = endgame_mix.pop();

    endgame_mix.reserve(chosen_karafuda.len());
    for (poem, dynamic_kimariji) in chosen_karafuda.iter().cloned().zip(karafuda_kimarijis) {
        endgame_mix.push((poem, CardRole::Karafuda, dynamic_kimariji));
    }
    shuffle_combined(&mut endgame_mix);

    let mut combined = Vec::with_capacity(
        early_safe
            .len()
            .saturating_add(endgame_mix.len())
            .saturating_add(1),
    );
    combined.extend(early_safe);
    combined.extend(endgame_mix);
    if let Some(last_card) = final_target {
        combined.push(last_card);
    }
    combined
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use super::*;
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
    fn karafuda_ratio_and_cap_calculations_are_exact() {
        let standard = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Standard,
            ratio_percent: 25,
            max_count: None,
            fixed_count: None,
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        };
        assert_eq!(calculate_karafuda_count(20, 80, &standard), 5);
        assert_eq!(calculate_karafuda_count(40, 60, &standard), 10);

        let light = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Light,
            ratio_percent: 15,
            max_count: None,
            fixed_count: None,
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        };
        assert_eq!(calculate_karafuda_count(20, 80, &light), 3);

        let heavy_capped = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Heavy,
            ratio_percent: 50,
            max_count: Some(6),
            fixed_count: None,
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        };
        assert_eq!(calculate_karafuda_count(20, 80, &heavy_capped), 6);

        let custom_exceeds_pool = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::Custom,
            ratio_percent: 100,
            max_count: None,
            fixed_count: None,
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        };
        assert_eq!(calculate_karafuda_count(80, 20, &custom_exceeds_pool), 20);
        assert_eq!(calculate_karafuda_count(100, 0, &custom_exceeds_pool), 0);

        let fixed_exact = KarafudaSettings {
            enabled: true,
            preset: KarafudaPreset::None,
            ratio_percent: 0,
            max_count: Some(2),
            fixed_count: Some(30),
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        };
        // fixed_count は preset/ratio/max_count より優先し、プール上限のみでクランプする
        assert_eq!(calculate_karafuda_count(20, 80, &fixed_exact), 30);
        assert_eq!(calculate_karafuda_count(20, 20, &fixed_exact), 20);
        assert_eq!(calculate_karafuda_count(20, 0, &fixed_exact), 0);
        assert_eq!(calculate_karafuda_count(0, 80, &fixed_exact), 0);

        let fixed_zero = KarafudaSettings {
            fixed_count: Some(0),
            ..fixed_exact
        };
        assert_eq!(calculate_karafuda_count(20, 80, &fixed_zero), 0);

        let disabled = KarafudaSettings {
            enabled: false,
            preset: KarafudaPreset::Heavy,
            ratio_percent: 50,
            max_count: None,
            fixed_count: Some(10),
            reveal_role_immediately: true,
            activate_below_remaining: None,
            allowed_colors: None,
        };
        assert_eq!(calculate_karafuda_count(20, 80, &disabled), 0);
    }

    #[test]
    fn build_deck_respects_allowed_karafuda_colors_and_excludes_target_overlap() {
        let poems = synthetic_100_poems();

        // 本札: 青・ピンク / 空札指定: 緑・青（重複の青は除外され緑のみ）＋ 固定7枚
        let settings = GameSettings {
            selected_colors: vec![Color::Blue, Color::Pink],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: Some(7),
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: Some(vec![Color::Green, Color::Blue, Color::Green]),
            },
            ..GameSettings::default()
        };

        for _ in 0..10 {
            let deck = build_deck(&poems, &settings).unwrap();
            assert_eq!(deck.target_count, 40);
            assert_eq!(deck.karafuda_count, 7);
            assert_eq!(deck.cards.len(), 47);
            assert!(!deck.karafuda_pool_empty);
            assert!(deck.notice.is_none());
            assert_eq!(deck.cards.last().map(|c| c.role), Some(CardRole::Target));
            for card in &deck.cards {
                match card.role {
                    CardRole::Target => {
                        assert!(matches!(card.poem.color, Color::Blue | Color::Pink));
                    }
                    CardRole::Karafuda => {
                        assert_eq!(card.poem.color, Color::Green);
                    }
                }
            }
        }

        // 空札指定が空配列または本札色のみの場合は安全に0枚＋案内通知
        let empty_allowed = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: Some(5),
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: Some(vec![Color::Blue]),
            },
            ..GameSettings::default()
        };
        let deck_empty = build_deck(&poems, &empty_allowed).unwrap();
        assert_eq!(deck_empty.target_count, 20);
        assert_eq!(deck_empty.karafuda_count, 0);
        assert!(deck_empty.karafuda_pool_empty);
        assert_eq!(
            deck_empty.notice.as_deref(),
            Some("指定された空札色がないため、本札20枚のみで開始しました。")
        );
        assert!(deck_empty.cards.iter().all(|c| c.role == CardRole::Target));
    }

    #[test]
    fn build_deck_multi_color_with_karafuda_has_no_duplicates_and_final_card_is_target() {
        let poems = synthetic_100_poems();
        let settings = GameSettings {
            selected_colors: vec![Color::Blue, Color::Green],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: None,
                allowed_colors: None,
            },
            ..GameSettings::default()
        };

        for _ in 0..10 {
            let deck = build_deck(&poems, &settings).unwrap();
            assert_eq!(deck.target_count, 40);
            assert_eq!(deck.karafuda_count, 10);
            assert_eq!(deck.cards.len(), 50);
            assert!(!deck.karafuda_pool_empty);
            assert!(deck.notice.is_none());
            assert_eq!(
                deck.cards.last().map(|c| c.role),
                Some(CardRole::Target),
                "final card must always be Target when karafuda are enabled"
            );

            let mut ids = HashSet::new();
            for (idx, card) in deck.cards.iter().enumerate() {
                assert_eq!(card.sequence_number, u32::try_from(idx + 1).unwrap());
                assert!(ids.insert(card.poem.id), "duplicate poem id detected");
                match card.role {
                    CardRole::Target => {
                        assert!(matches!(card.poem.color, Color::Blue | Color::Green));
                    }
                    CardRole::Karafuda => {
                        assert!(!matches!(card.poem.color, Color::Blue | Color::Green));
                    }
                }
                assert_ne!(card.dynamic_kimariji, "");
            }
        }
    }

    #[test]
    fn activate_below_remaining_threshold_5_keeps_first_16_safe_and_final_target() {
        let poems = synthetic_100_poems();
        let settings = GameSettings {
            selected_colors: vec![Color::Blue],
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
            ..GameSettings::default()
        };

        for _ in 0..20 {
            let deck = build_deck(&poems, &settings).unwrap();
            assert_eq!(deck.target_count, 20);
            assert_eq!(deck.karafuda_count, 5);
            assert_eq!(deck.cards.len(), 25);

            // 先頭16枚（序盤安全区間）には空札が1枚も含まれない
            for card in &deck.cards[..16] {
                assert_eq!(
                    card.role,
                    CardRole::Target,
                    "sequence #{} must be Target during early safe zone",
                    card.sequence_number
                );
            }

            // 17枚目〜24枚目の間に全5枚の空札が出現し、空札出現時の残り本札は常に 1..=4 枚
            let mut targets_drawn = 0_u32;
            let mut karafuda_seen = 0_u32;
            for card in &deck.cards {
                match card.role {
                    CardRole::Target => {
                        targets_drawn += 1;
                    }
                    CardRole::Karafuda => {
                        karafuda_seen += 1;
                        let remaining_targets = deck.target_count.saturating_sub(targets_drawn);
                        assert!(
                            (1..5).contains(&remaining_targets),
                            "karafuda at seq #{} appeared with remaining_targets={remaining_targets}",
                            card.sequence_number
                        );
                    }
                }
            }
            assert_eq!(karafuda_seen, 5);
            assert_eq!(deck.cards.last().map(|c| c.role), Some(CardRole::Target));
        }
    }

    #[test]
    fn activate_below_remaining_boundary_thresholds_2_20_and_above_target_count() {
        let poems = synthetic_100_poems();

        // threshold = 2: 20枚中先頭19枚が本札、20〜24枚目が空札5枚、25枚目が最終本札
        let settings_2 = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(2),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };
        let deck_2 = build_deck(&poems, &settings_2).unwrap();
        assert!(
            deck_2.cards[..19]
                .iter()
                .all(|c| c.role == CardRole::Target)
        );
        assert!(
            deck_2.cards[19..24]
                .iter()
                .all(|c| c.role == CardRole::Karafuda)
        );
        assert_eq!(deck_2.cards[24].role, CardRole::Target);

        // threshold = 20 (== total_target): 1枚目は必ず本札（1枚目終了時点で残り19 < 20）、最終25枚目も本札
        let settings_20 = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(20),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };
        let deck_20 = build_deck(&poems, &settings_20).unwrap();
        assert_eq!(deck_20.cards[0].role, CardRole::Target);
        assert_eq!(deck_20.cards.last().map(|c| c.role), Some(CardRole::Target));
        assert_eq!(
            deck_20
                .cards
                .iter()
                .filter(|c| c.role == CardRole::Karafuda)
                .count(),
            5
        );

        // threshold = 30 (> total_target 20): 最初から混入と同等に安全処理し、最終1枚は本札
        let settings_30 = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(30),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };
        let deck_30 = build_deck(&poems, &settings_30).unwrap();
        assert_eq!(deck_30.cards.len(), 25);
        assert_eq!(deck_30.cards.last().map(|c| c.role), Some(CardRole::Target));
    }

    #[test]
    fn activate_below_remaining_out_of_range_is_rejected() {
        let poems = synthetic_100_poems();
        for invalid in [0_u32, 1_u32, 101_u32] {
            let settings = GameSettings {
                selected_colors: vec![Color::Blue],
                karafuda: KarafudaSettings {
                    enabled: true,
                    preset: KarafudaPreset::Standard,
                    ratio_percent: 25,
                    max_count: None,
                    fixed_count: None,
                    reveal_role_immediately: true,
                    activate_below_remaining: Some(invalid),
                    allowed_colors: None,
                },
                ..GameSettings::default()
            };
            assert!(matches!(
                build_deck(&poems, &settings),
                Err(AppError::InvalidSettings { ref field, .. })
                    if field == "karafuda.activateBelowRemaining"
            ));
        }
    }

    #[test]
    fn all_five_colors_with_karafuda_enabled_succeeds_safely_with_notice() {
        let poems = synthetic_100_poems();
        let settings = GameSettings {
            selected_colors: Color::ALL.to_vec(),
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Heavy,
                ratio_percent: 50,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };

        let deck = build_deck(&poems, &settings).unwrap();
        assert_eq!(deck.target_count, 100);
        assert_eq!(deck.karafuda_count, 0);
        assert_eq!(deck.cards.len(), 100);
        assert!(deck.karafuda_pool_empty);
        assert_eq!(
            deck.notice.as_deref(),
            Some("全5色選択中のため空札プールが空です。本札100枚のみで開始しました。")
        );
        assert!(deck.cards.iter().all(|c| c.role == CardRole::Target));
    }

    #[test]
    fn zero_colors_returns_no_colors_selected_error() {
        let poems = synthetic_100_poems();
        let settings = GameSettings {
            selected_colors: Vec::new(),
            ..GameSettings::default()
        };
        assert_eq!(
            build_deck(&poems, &settings),
            Err(AppError::NoColorsSelected)
        );
    }

    #[test]
    fn real_100_poems_multi_color_and_all_five_colors_karafuda_integration() {
        let all = crate::data::all_poems();
        assert_eq!(all.len(), 100);

        // 3色選択 (60本札) + 空札25% (15空札) + 残り10枚未満で空札解禁 = 75枚、重複ゼロ
        let settings_3 = GameSettings {
            selected_colors: vec![Color::Blue, Color::Yellow, Color::Orange],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(10),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };
        let deck_3 = build_deck(&all, &settings_3).unwrap();
        assert_eq!(deck_3.target_count, 60);
        assert_eq!(deck_3.karafuda_count, 15);
        assert_eq!(deck_3.cards.len(), 75);
        assert!(!deck_3.karafuda_pool_empty);
        assert!(deck_3.notice.is_none());
        // 60 - 9 = 51 枚まではすべて本札、最終75枚目も必ず本札
        assert!(
            deck_3.cards[..51]
                .iter()
                .all(|c| c.role == CardRole::Target)
        );
        assert_eq!(deck_3.cards.last().map(|c| c.role), Some(CardRole::Target));

        let unique_ids: HashSet<u8> = deck_3.cards.iter().map(|c| c.poem.id).collect();
        assert_eq!(unique_ids.len(), 75);

        // 本札: 青20枚、空札: ピンクのみ・固定12枚・残り5枚未満で解禁 = 32枚
        let settings_custom_color = GameSettings {
            selected_colors: vec![Color::Blue],
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: Some(12),
                reveal_role_immediately: true,
                activate_below_remaining: Some(5),
                allowed_colors: Some(vec![Color::Pink]),
            },
            ..GameSettings::default()
        };
        let deck_custom = build_deck(&all, &settings_custom_color).unwrap();
        assert_eq!(deck_custom.target_count, 20);
        assert_eq!(deck_custom.karafuda_count, 12);
        assert_eq!(deck_custom.cards.len(), 32);
        assert!(
            deck_custom.cards[..16]
                .iter()
                .all(|c| c.role == CardRole::Target)
        );
        assert!(
            deck_custom
                .cards
                .iter()
                .filter(|c| c.role == CardRole::Karafuda)
                .all(|c| c.poem.color == Color::Pink)
        );
        assert_eq!(
            deck_custom.cards.last().map(|c| c.role),
            Some(CardRole::Target)
        );

        // 全5色選択 + 空札ON -> パニックせず本札100枚・空札0枚 + 案内通知
        let settings_all = GameSettings {
            selected_colors: Color::ALL.to_vec(),
            karafuda: KarafudaSettings {
                enabled: true,
                preset: KarafudaPreset::Standard,
                ratio_percent: 25,
                max_count: None,
                fixed_count: None,
                reveal_role_immediately: true,
                activate_below_remaining: Some(8),
                allowed_colors: None,
            },
            ..GameSettings::default()
        };
        let deck_all = build_deck(&all, &settings_all).unwrap();
        assert_eq!(deck_all.target_count, 100);
        assert_eq!(deck_all.karafuda_count, 0);
        assert_eq!(deck_all.cards.len(), 100);
        assert!(deck_all.karafuda_pool_empty);
        assert_eq!(
            deck_all.notice.as_deref(),
            Some("全5色選択中のため空札プールが空です。本札100枚のみで開始しました。")
        );
    }
}
