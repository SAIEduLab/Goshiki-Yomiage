//! 動的決まり字計算モジュール
//!
//! 現在選択されている色セット（および対象となる空札自身）の母集団の中で、
//! 一意に定まる最短の決まり字（現代仮名遣い発音ベース）を算出する。

use crate::domain::types::Poem;

/// 2つの文字スライス間の最長共通接頭辞長（文字数）を返す。
pub fn longest_common_prefix_len(left: &[char], right: &[char]) -> usize {
    left.iter()
        .zip(right.iter())
        .take_while(|(a, b)| a == b)
        .count()
}

/// 指定された歌の動的決まり字を算出する。
///
/// 仕様（`docs/architecture.md` 3.3）:
/// - `CardRole::Target` の場合: 選択中色セットの全ターゲット札（`target_poems`）から自身を除いた集合と比較する。
/// - `CardRole::Karafuda` の場合: 選択中色セットの全ターゲット札（`target_poems`）に当該空札自身を加えた母集団から自身を除いた集合（すなわち `target_poems` 全件）と比較する。
/// - 自身以外の母集団との最長共通接頭辞長 `max_lcp` を求め、先頭 `(max_lcp + 1).min(chars.len())` 文字を返す。
pub fn compute_dynamic_kimariji(poem: &Poem, target_poems: &[Poem]) -> String {
    let chars: Vec<char> = poem.kami_modern_joined().chars().collect();
    if chars.is_empty() {
        return String::new();
    }

    let max_lcp = target_poems
        .iter()
        .filter(|other| other.id != poem.id)
        .map(|other| {
            let other_chars: Vec<char> = other.kami_modern_joined().chars().collect();
            longest_common_prefix_len(&chars, &other_chars)
        })
        .max()
        .unwrap_or(0);

    let prefix_len = max_lcp.saturating_add(1).min(chars.len());
    chars.into_iter().take(prefix_len).collect()
}

/// ターゲット札キャッシュ（`Vec<char>`）を事前展開して複数札の動的決まり字を高速算出する。
pub fn compute_dynamic_kimariji_batch<'a>(
    poems: impl IntoIterator<Item = &'a Poem>,
    target_poems: &[Poem],
) -> Vec<String> {
    let target_entries: Vec<(u8, Vec<char>)> = target_poems
        .iter()
        .map(|poem| (poem.id, poem.kami_modern_joined().chars().collect()))
        .collect();

    poems
        .into_iter()
        .map(|poem| {
            let chars: Vec<char> = poem.kami_modern_joined().chars().collect();
            if chars.is_empty() {
                return String::new();
            }
            let max_lcp = target_entries
                .iter()
                .filter(|(other_id, _)| *other_id != poem.id)
                .map(|(_, other_chars)| longest_common_prefix_len(&chars, other_chars))
                .max()
                .unwrap_or(0);
            let prefix_len = max_lcp.saturating_add(1).min(chars.len());
            chars.into_iter().take(prefix_len).collect()
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::types::{Color, KamiVerse, ShimoVerse};

    fn make_poem(id: u8, color: Color, kami_modern: [&str; 3]) -> Poem {
        Poem {
            id,
            color,
            author: format!("作者{id}"),
            author_kana: format!("さくしゃ{id}"),
            kimariji_standard: "あ".to_owned(),
            kami: KamiVerse {
                kanji: kami_modern.map(str::to_owned),
                fuda_kana: kami_modern.map(str::to_owned),
                modern_kana: kami_modern.map(str::to_owned),
                tts_reading: kami_modern.map(str::to_owned),
            },
            shimo: ShimoVerse {
                kanji: ["しものくいち".to_owned(), "しものくに".to_owned()],
                fuda_kana: ["しものくいち".to_owned(), "しものくに".to_owned()],
                modern_kana: ["しものくいち".to_owned(), "しものくに".to_owned()],
                tts_reading: ["しものくいち".to_owned(), "しものくに".to_owned()],
            },
            modern_translation: "テスト用の現代語訳。".to_owned(),
        }
    }

    #[test]
    fn single_poem_population_yields_one_char_kimariji() {
        let p1 = make_poem(
            1,
            Color::Blue,
            ["あきのたの", "かりほのいおの", "とまおあらみ"],
        );
        let targets = vec![p1.clone()];
        assert_eq!(compute_dynamic_kimariji(&p1, &targets), "あ");
    }

    #[test]
    fn shared_prefixes_produce_exact_shortest_unique_prefix() {
        let p1 = make_poem(
            1,
            Color::Blue,
            ["あきのたの", "かりほのいおの", "とまおあらみ"],
        );
        let p79 = make_poem(
            79,
            Color::Blue,
            ["あきかぜに", "たなびくくもの", "たえまより"],
        );
        let p3 = make_poem(
            3,
            Color::Blue,
            ["あしびきの", "やまどりのおの", "しだりおの"],
        );
        let p87 = make_poem(
            87,
            Color::Blue,
            ["むらさめの", "つゆもまだひぬ", "まきのはに"],
        );
        let targets = vec![p1.clone(), p79.clone(), p3.clone(), p87.clone()];

        assert_eq!(compute_dynamic_kimariji(&p1, &targets), "あきの");
        assert_eq!(compute_dynamic_kimariji(&p79, &targets), "あきか");
        assert_eq!(compute_dynamic_kimariji(&p3, &targets), "あし");
        assert_eq!(compute_dynamic_kimariji(&p87, &targets), "む");
    }

    #[test]
    fn karafuda_compares_against_selected_target_pool() {
        let blue_first = make_poem(
            1,
            Color::Blue,
            ["あきのたの", "かりほのいおの", "とまおあらみ"],
        );
        let blue_second = make_poem(
            4,
            Color::Blue,
            ["たごのうらに", "うちいでてみれば", "しろたえの"],
        );
        let karafuda_overlap = make_poem(
            79,
            Color::Pink,
            ["あきかぜに", "たなびくくもの", "たえまより"],
        );
        let karafuda_unique = make_poem(
            2,
            Color::Pink,
            ["はるすぎて", "なつきにけらし", "しろたえの"],
        );
        let pool = vec![blue_first, blue_second];

        assert_eq!(compute_dynamic_kimariji(&karafuda_overlap, &pool), "あきか");
        assert_eq!(compute_dynamic_kimariji(&karafuda_unique, &pool), "は");
    }

    #[test]
    fn batch_computation_matches_single_computation() {
        let p1 = make_poem(
            1,
            Color::Blue,
            ["あきのたの", "かりほのいおの", "とまおあらみ"],
        );
        let p2 = make_poem(
            2,
            Color::Blue,
            ["あきかぜに", "たなびくくもの", "たえまより"],
        );
        let p3 = make_poem(
            3,
            Color::Pink,
            ["あきのよの", "ながきおもいお", "しるやたれ"],
        );
        let targets = vec![p1.clone(), p2.clone()];

        let batch = compute_dynamic_kimariji_batch([&p1, &p2, &p3], &targets);
        assert_eq!(batch[0], compute_dynamic_kimariji(&p1, &targets));
        assert_eq!(batch[1], compute_dynamic_kimariji(&p2, &targets));
        assert_eq!(batch[2], compute_dynamic_kimariji(&p3, &targets));
        assert_eq!(batch[2], "あきのよ");
    }

    #[test]
    fn identical_strings_clamp_safely_to_full_length() {
        let p1 = make_poem(1, Color::Blue, ["あい", "う", "え"]);
        let p2 = make_poem(2, Color::Blue, ["あい", "う", "え"]);
        let targets = vec![p1.clone(), p2];
        assert_eq!(compute_dynamic_kimariji(&p1, &targets), "あいうえ");
    }

    #[test]
    fn full_100_poems_dynamic_kimariji_matches_standard_and_shortens_for_single_color() {
        let all = crate::data::all_poems();
        assert_eq!(all.len(), 100);

        // 全100首母集団では動的決まり字が100首標準決まり字と全件完全一致する
        for poem in &all {
            let dynamic = compute_dynamic_kimariji(poem, &all);
            assert_eq!(
                dynamic, poem.kimariji_standard,
                "poem #{} dynamic kimariji mismatch against full 100 pool",
                poem.id
            );
        }

        // 単色（青20首）では各札の動的決まり字は標準決まり字以下の長さかつ青20首内で一意
        let blue = crate::data::poems_by_color(Color::Blue);
        assert_eq!(blue.len(), 20);
        let dynamic_blue = compute_dynamic_kimariji_batch(blue.iter(), &blue);
        let mut shorter_count = 0_usize;
        for (poem, dyn_k) in blue.iter().zip(dynamic_blue.iter()) {
            assert!(dyn_k.chars().count() <= poem.kimariji_standard.chars().count());
            if dyn_k.chars().count() < poem.kimariji_standard.chars().count() {
                shorter_count += 1;
            }
            let matching_poems = blue
                .iter()
                .filter(|other| other.kami_modern_joined().starts_with(dyn_k.as_str()))
                .count();
            assert_eq!(
                matching_poems, 1,
                "dynamic kimariji '{dyn_k}' must uniquely identify poem #{} within Blue",
                poem.id
            );
        }
        assert!(
            shorter_count > 0,
            "selecting 1 color should shorten kimariji for at least some poems"
        );
    }
}
