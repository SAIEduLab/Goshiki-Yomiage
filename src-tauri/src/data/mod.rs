//! 五色百人一首 100首データおよび序歌（難波津の歌）モジュール
//!
//! ## 出典・裏取り（TOSS 公式五色百人一首 5色×20首＝全100首）
//! 5色配分（青・ピンク／桃・黄・緑・オレンジ／橙 各20首）は、独立5サイト
//! （`gamenoa.com`, `hyakunin-issyu.com`, `benritecho.com`, `honda-n2.com`, `bunkanet.jp`）で
//! 全100首完全一致を確認済み。
//! 歴史的仮名遣い原典および標準取り札表記は `ja.wikisource.org` および五色百人一首標準取り札と突合済み
//! （70番「いづこもおなじ」、74番「やまおろしよ」、44番「たえてしなくは」、89番「よわりもぞする」を採用）。
//! 現代仮名遣い・標準読み上げ発音は `bunkanet.jp`（競技かるた・ナレーション専門）・`gamenoa.com`・
//! `honda-n2.com`・内閣告示『現代仮名遣い』・NHK標準発音と全100首＋序歌を突合検証済み。
//!
//! ## 4表記の統一ルール
//! 1. `kanji`（漢字かな混じり原典）:
//!    - 新字体漢字＋歴史的仮名遣いの原典表記（5-7-5 / 7-7 の5句分割）。
//! 2. `fuda_kana`（札表記ひらがな・歴史的仮名遣い）:
//!    - 取り札準拠の純粋ひらがなのみ（踊り字 `ゝ` / `ゞ` は展開：`かささぎの`, `ちぢに`, `こころ` 等）。
//!    - ハ行転呼前表記（`いほ`, `たつたがは`, `あふさか`, `けふ`, `てふ`, `なほ`, `ゆふぐれ` 等）、
//!      ワ行音（`ゐ`, `ゑ`, `を`）、四つ仮名（`ぢ`, `づ`）、推量助動詞（`む`, `らむ`, `なむ`）を忠実に保持。
//! 3. `modern_kana`（現代表記ひらがな・現代仮名遣い準拠）:
//!    - 純粋ひらがなのみで、歴史的仮名遣いを現代仮名遣い・標準読みへ統一：
//!      - ハ行転呼・長音化：1番「かりほのいほの」は「仮庵（かりいほ）」の約音＋競技かるた標準読み
//!        （`bunkanet.jp`・`gamenoa.com`・公認読手）に従い **`かりおのいおの`**（8番「わがいおは」）。
//!        その他 `がは→がわ`、`かは→かわ`、`あふさか→おうさか`（10/25/62番）、`あふこともがな→おうこともがな`（56番）、
//!        `けふ→きょう`（54/61番）、`てふ→ちょう`（2/41番）、`あさぢふ→あさじう`（39番：浅茅＋生、広辞苑・`bunkanet.jp` 準拠）、
//!        `ゆふ→ゆう`、`おほ→おお`、`なほ→なお`、`こひ→こい`、`おもひ→おもい`、`かへ→かえ`、`さへ→さえ`、
//!        `やへ→やえ`、`よは→よわ`（夜半）、`さそふ→さそう`（96番）、`かよふ→かよう`（78番）、`おほふ→おおう`（95番）。
//!      - 76番「くもゐにまがふ」は内閣告示『現代仮名遣い』・広辞苑・`gamenoa.com`・`honda-n2.com` に従い
//!        **`くもいにまがう`** を採用（※伝統競技かるた朗詠では慣用音「くもいにまごう」も用いられる）。
//!      - 44番「あふことの」は競技かるた標準3字決まり「おおこ」（60番「おおえ」・95番「おおけ」と同音長母音群）
//!        および動的決まり字 LCP 計算との100%一致のため **`おおことの`** と表記。
//!      - ワ行音：`ゐ→い`、`ゑ→え`、非助詞の `を→お`（`をぐら→おぐら`、`をとめ→おとめ`、`をしから→おしから` 等）。
//!      - 四つ仮名：原則 `ぢ→じ`、`づ→ず` へ統一。ただし現代仮名遣い本則（内閣告示）に従い、
//!        同音の連濁「ちぢに」（23番）・二語の連合「ひとづて」（63番）・「なにわづ」（序歌）は現代表記として保持。
//!      - 推量助動詞：`む→ん`（`ねむ→ねん`、`らむ→らん`、`なむ→なん` 等。語幹の `む` は維持）。
//!      - 助詞の扱い：通常の現代語助詞「は」「を」（`とまをあらみ`、`わがころもでは`、`ひとはいさ`、`かぜをいたみ`、
//!        `よをこめて`、`よのなかは` 等）は画面上の現代表記としての自然さと、全100首標準決まり字
//!        （「ひとは」「かぜを」「よを」「よのなかは」等）の厳密な前方一致を保つため現代仮名遣いどおり保持。
//!        一方、古語特有の反語・仮定結合で誤読されやすい「やは→やわ」「かは→かわ」「なくは→なくわ」
//!        （44/51/53/58/86番、※44番「しなくは」は濁音異同「しなくば」もあるが原典準拠で「なくわ」）は発音どおり「わ」へ統一。
//!      - 動詞「言ふ」（8/22/45/63番）は現代仮名遣い本則どおり **`いう`** と表記。
//! 4. `tts_reading`（VOICEVOX 事前音声合成向け 現代発音最適化テキスト）:
//!    - `modern_kana` をベースに、VOICEVOX（OpenJTalk）の純ひらがな形態素解析による誤読をゼロにするため以下を適用：
//!      - **すべての助詞「は」を「わ」へ変換**（例：`わがころもでわ`、`あきわかなしき`、`ひとわいさ`、`よのなかわ`）。
//!        ※非助詞の「は」（`ちはやぶる`、`いまはたおなじ`、`まきのはに`、`せをはやみ`、`はつせ`、`はかるとも` 等）は維持。
//!      - **動詞「言う」（8/22/45/63番）を標準口語・朗詠発音どおり「ゆう」へ変換**
//!        （`ひとわゆうなり`、`あらしとゆうらん`、`ゆうべきひとわ`、`ゆうよしもがな`）。
//!      - **四つ仮名を完全表音化**：`ちぢに→ちじに`（23番）、`ひとづて→ひとずて`（63番）、`なにわづに→なにわずに`（序歌）。
//!        これにより全101首の `tts_reading` から `ゐ・ゑ・へ・ぢ・づ` を完全排除し、VOICEVOX 出力モーラと1:1対応させる。
//!      - 格助詞「を」は VOICEVOX（OpenJTalk）で常にモーラ「オ」として発音され、かつ直前オ段音との
//!        長音化（例：`よお`→`よー`、`ものお`→`ものー`）を防ぐため「を」を維持。

mod blue;
mod green;
mod joka;
mod orange;
mod pink;
mod yellow;

use crate::domain::types::{Color, ColorCount, Joka, JokaSeed, Poem, PoemSeed};

pub use blue::BLUE_POEMS;
pub use green::GREEN_POEMS;
pub use joka::JOKA_SEED;
pub use orange::ORANGE_POEMS;
pub use pink::PINK_POEMS;
pub use yellow::YELLOW_POEMS;

/// 全収録歌（100首）の静的シードを返す（歌番号昇順 `1..=100`）
pub fn all_poem_seeds() -> Vec<&'static PoemSeed> {
    let mut seeds: Vec<&'static PoemSeed> = Vec::with_capacity(100);
    seeds.extend(BLUE_POEMS.iter());
    seeds.extend(PINK_POEMS.iter());
    seeds.extend(YELLOW_POEMS.iter());
    seeds.extend(GREEN_POEMS.iter());
    seeds.extend(ORANGE_POEMS.iter());
    seeds.sort_by_key(|seed| seed.id);
    seeds
}

/// 指定色の静的シード一覧（20首・歌番号昇順）を返す
pub fn poem_seeds_by_color(color: Color) -> Vec<&'static PoemSeed> {
    let slice: &'static [PoemSeed; 20] = match color {
        Color::Blue => &BLUE_POEMS,
        Color::Pink => &PINK_POEMS,
        Color::Yellow => &YELLOW_POEMS,
        Color::Green => &GREEN_POEMS,
        Color::Orange => &ORANGE_POEMS,
    };
    slice.iter().collect()
}

/// 序歌（難波津の歌）の静的シードを返す
pub const fn joka_seed() -> &'static JokaSeed {
    &JOKA_SEED
}

/// 全収録歌（100首）を `Poem` ベクタで返す（歌番号昇順）
pub fn all_poems() -> Vec<Poem> {
    all_poem_seeds().into_iter().map(Poem::from_seed).collect()
}

/// 指定色の歌一覧（20首）を返す（歌番号昇順）
pub fn poems_by_color(color: Color) -> Vec<Poem> {
    poem_seeds_by_color(color)
        .into_iter()
        .map(Poem::from_seed)
        .collect()
}

/// 百人一首番号（`1..=100`）で1首を取得する
pub fn poem_by_id(id: u8) -> Option<Poem> {
    if id == 0 || id > 100 {
        return None;
    }
    all_poem_seeds()
        .into_iter()
        .find(|seed| seed.id == id)
        .map(Poem::from_seed)
}

/// 序歌（難波津の歌）を返す
pub fn joka() -> Joka {
    Joka::from_seed(joka_seed())
}

/// 5色それぞれの収録枚数（各20首）を返す
pub fn color_counts() -> Vec<ColorCount> {
    Color::ALL
        .into_iter()
        .map(|color| ColorCount {
            color,
            count: u32::try_from(poem_seeds_by_color(color).len()).unwrap_or(0),
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use std::collections::{BTreeMap, BTreeSet};

    use super::*;

    /// 純粋なひらがな（`ぁ`〜`ん`、踊り字・空白・記号・漢字・英数字を一切含まない）かを判定
    fn is_pure_hiragana(text: &str) -> bool {
        !text.is_empty()
            && text
                .chars()
                .all(|ch| ('\u{3041}'..='\u{3093}').contains(&ch))
    }

    /// 漢字かな混じり句が空文字や空白混入を含まないかを判定
    fn is_valid_kanji_phrase(text: &str) -> bool {
        !text.is_empty() && !text.chars().any(char::is_whitespace)
    }

    #[test]
    fn total_poems_is_100_with_unique_contiguous_ids_1_to_100() {
        let seeds = all_poem_seeds();
        assert_eq!(seeds.len(), 100, "全収録歌は厳密に100首でなければならない");

        let poems = all_poems();
        assert_eq!(poems.len(), 100);

        let ids: Vec<u8> = seeds.iter().map(|s| s.id).collect();
        let expected_ids: Vec<u8> = (1..=100).collect();
        assert_eq!(
            ids, expected_ids,
            "ID 1..=100 が欠番・重複なく昇順で揃うこと"
        );

        let unique_ids: BTreeSet<u8> = ids.into_iter().collect();
        assert_eq!(unique_ids.len(), 100);

        for id in 1..=100u8 {
            let found = poem_by_id(id);
            assert!(found.is_some(), "ID {id} が取得できること");
            if let Some(poem) = found {
                assert_eq!(poem.id, id);
            }
        }
        assert!(poem_by_id(0).is_none());
        assert!(poem_by_id(101).is_none());
    }

    #[test]
    fn each_color_has_exact_20_poems_matching_toss_official_distribution() {
        let expected_blue: [u8; 20] = [
            3, 5, 6, 12, 14, 24, 30, 31, 50, 57, 61, 62, 69, 70, 74, 75, 76, 82, 91, 100,
        ];
        let expected_pink: [u8; 20] = [
            1, 4, 13, 16, 22, 28, 34, 40, 48, 51, 58, 65, 66, 72, 73, 80, 83, 84, 86, 97,
        ];
        let expected_yellow: [u8; 20] = [
            2, 7, 10, 18, 32, 33, 37, 39, 46, 47, 55, 60, 78, 79, 81, 85, 87, 89, 94, 96,
        ];
        let expected_green: [u8; 20] = [
            8, 9, 11, 15, 17, 20, 23, 26, 29, 35, 36, 38, 41, 42, 54, 59, 68, 71, 92, 93,
        ];
        let expected_orange: [u8; 20] = [
            19, 21, 25, 27, 43, 44, 45, 49, 52, 53, 56, 63, 64, 67, 77, 88, 90, 95, 98, 99,
        ];

        let counts = color_counts();
        assert_eq!(counts.len(), 5);
        for entry in &counts {
            assert_eq!(entry.count, 20, "{:?} は厳密に20首であること", entry.color);
        }

        let cases: [(Color, [u8; 20]); 5] = [
            (Color::Blue, expected_blue),
            (Color::Pink, expected_pink),
            (Color::Yellow, expected_yellow),
            (Color::Green, expected_green),
            (Color::Orange, expected_orange),
        ];

        let mut all_seen = BTreeSet::new();
        for (color, expected_ids) in cases {
            let seeds = poem_seeds_by_color(color);
            assert_eq!(seeds.len(), 20);
            let actual_ids: Vec<u8> = seeds.iter().map(|s| s.id).collect();
            assert_eq!(
                actual_ids.as_slice(),
                &expected_ids,
                "{color:?} の20首配分が TOSS 公式一覧と一致すること"
            );
            for seed in seeds {
                assert_eq!(seed.color, color);
                assert!(
                    all_seen.insert(seed.id),
                    "歌番号 {} が複数色に重複している",
                    seed.id
                );
            }
            assert_eq!(poems_by_color(color).len(), 20);
        }
        assert_eq!(all_seen.len(), 100);
    }

    #[test]
    fn all_poems_and_joka_have_non_empty_five_phrases_and_pure_hiragana() {
        for seed in all_poem_seeds() {
            assert!(!seed.author.is_empty(), "ID {} の作者名が空", seed.id);
            assert!(
                is_pure_hiragana(seed.author_kana),
                "ID {} の作者読みが純ひらがなでない: {}",
                seed.id,
                seed.author_kana
            );
            assert!(
                is_pure_hiragana(seed.kimariji_standard),
                "ID {} の決まり字が純ひらがなでない: {}",
                seed.id,
                seed.kimariji_standard
            );

            for phrase in seed.kami.kanji.iter().chain(seed.shimo.kanji.iter()) {
                assert!(
                    is_valid_kanji_phrase(phrase),
                    "ID {} の漢字句が不正: {phrase:?}",
                    seed.id
                );
            }
            for phrase in seed
                .kami
                .fuda_kana
                .iter()
                .chain(seed.shimo.fuda_kana.iter())
            {
                assert!(
                    is_pure_hiragana(phrase),
                    "ID {} の fuda_kana が純ひらがなでない: {phrase:?}",
                    seed.id
                );
            }
            for phrase in seed
                .kami
                .modern_kana
                .iter()
                .chain(seed.shimo.modern_kana.iter())
            {
                assert!(
                    is_pure_hiragana(phrase),
                    "ID {} の modern_kana が純ひらがなでない: {phrase:?}",
                    seed.id
                );
                assert!(
                    !phrase.contains('ゐ') && !phrase.contains('ゑ'),
                    "ID {} の modern_kana に旧仮名 ゐ/ゑ が残存: {phrase:?}",
                    seed.id
                );
            }
            for phrase in seed
                .kami
                .tts_reading
                .iter()
                .chain(seed.shimo.tts_reading.iter())
            {
                assert!(
                    is_pure_hiragana(phrase),
                    "ID {} の tts_reading が純ひらがなでない: {phrase:?}",
                    seed.id
                );
                assert!(
                    !phrase.contains('ゐ')
                        && !phrase.contains('ゑ')
                        && !phrase.contains('へ')
                        && !phrase.contains('ぢ')
                        && !phrase.contains('づ'),
                    "ID {} の tts_reading に非表音仮名 ゐ/ゑ/へ/ぢ/づ が残存: {phrase:?}",
                    seed.id
                );
            }
        }

        // 序歌（難波津の歌）の完全性検証
        let j = joka();
        assert_ne!(j.title, "");
        assert_eq!(j.author, "王仁");
        assert_eq!(j.author_kana, "わに");
        assert_eq!(j.kami.kanji, ["難波津に", "咲くやこの花", "冬ごもり"]);
        assert_eq!(j.shimo.kanji, ["今を春べと", "咲くやこの花"]);
        for phrase in j.kami.kanji.iter().chain(j.shimo.kanji.iter()) {
            assert!(is_valid_kanji_phrase(phrase));
        }
        for phrase in j
            .kami
            .fuda_kana
            .iter()
            .chain(j.shimo.fuda_kana.iter())
            .chain(j.kami.modern_kana.iter())
            .chain(j.shimo.modern_kana.iter())
            .chain(j.kami.tts_reading.iter())
            .chain(j.shimo.tts_reading.iter())
        {
            assert!(
                is_pure_hiragana(phrase),
                "序歌の句が純ひらがなでない: {phrase:?}"
            );
        }
    }

    #[test]
    fn standard_kimariji_uniquely_and_minimally_matches_all_100_poems() {
        let poems = all_poems();
        let full_modern: Vec<(u8, String, String)> = poems
            .iter()
            .map(|p| {
                let kami = p.kami_modern_joined();
                let mut full = kami.clone();
                full.push_str(&p.shimo.modern_kana.concat());
                (p.id, kami, full)
            })
            .collect();

        let mut length_histogram: BTreeMap<usize, usize> = BTreeMap::new();

        for poem in &poems {
            let km = poem.kimariji_standard.as_str();
            let km_char_len = km.chars().count();
            *length_histogram.entry(km_char_len).or_insert(0) += 1;

            // 全100首（上の句＋下の句連結）に対して厳密に1首（自身のみ）に一意マッチすること
            let matched_ids: Vec<u8> = full_modern
                .iter()
                .filter(|(_, _, full)| full.starts_with(km))
                .map(|(id, _, _)| *id)
                .collect();
            assert_eq!(
                matched_ids,
                vec![poem.id],
                "ID {} の決まり字 '{km}' が一意マッチしない: matched={matched_ids:?}",
                poem.id
            );

            // 最短性（LCP + 1 との完全一致）を検証
            let self_chars: Vec<char> = poem.kami_modern_joined().chars().collect();
            let mut max_lcp = 0usize;
            for (other_id, other_kami, _) in &full_modern {
                if *other_id == poem.id {
                    continue;
                }
                let lcp = self_chars
                    .iter()
                    .zip(other_kami.chars())
                    .take_while(|&(a, b)| *a == b)
                    .count();
                if lcp > max_lcp {
                    max_lcp = lcp;
                }
            }
            let expected_minimal: String = self_chars.iter().take(max_lcp + 1).collect();
            assert_eq!(
                km, expected_minimal,
                "ID {} の決まり字が100首母集団の最短決まり字と一致すること",
                poem.id
            );
        }

        // 小倉百人一首100首標準決まり字の厳密な文字数分布: 1字×7, 2字×42, 3字×37, 4字×6, 5字×2, 6字×6
        let expected_hist =
            BTreeMap::from([(1usize, 7usize), (2, 42), (3, 37), (4, 6), (5, 2), (6, 6)]);
        assert_eq!(length_histogram, expected_hist);

        // 一字決まり「む・す・め・ふ・さ・ほ・せ」の厳密確認
        let one_char_expected: [(u8, &str); 7] = [
            (87, "む"),
            (18, "す"),
            (57, "め"),
            (22, "ふ"),
            (70, "さ"),
            (81, "ほ"),
            (77, "せ"),
        ];
        for (id, expected_km) in one_char_expected {
            let poem = poem_by_id(id).unwrap();
            assert_eq!(poem.kimariji_standard, expected_km);
        }

        // 六字決まり（大山札6首）の厳密確認
        let six_char_expected: [(u8, &str); 6] = [
            (11, "わたのはらや"),
            (15, "きみがためは"),
            (31, "あさぼらけあ"),
            (50, "きみがためお"),
            (64, "あさぼらけう"),
            (76, "わたのはらこ"),
        ];
        for (id, expected_km) in six_char_expected {
            let poem = poem_by_id(id).unwrap();
            assert_eq!(poem.kimariji_standard, expected_km);
        }

        // 3字「おお」グループ（44・60・95番）の厳密確認
        assert_eq!(poem_by_id(44).unwrap().kimariji_standard, "おおこ");
        assert_eq!(poem_by_id(60).unwrap().kimariji_standard, "おおえ");
        assert_eq!(poem_by_id(95).unwrap().kimariji_standard, "おおけ");
    }

    #[test]
    fn historical_kana_to_modern_kana_key_conversions() {
        // 1番: かりほのいほの -> かりおのいおの（仮庵のハ行転呼＋公認読手標準読み）
        let p1 = poem_by_id(1).unwrap();
        assert_eq!(p1.color, Color::Pink);
        assert_eq!(p1.kami.fuda_kana[1], "かりほのいほの");
        assert_eq!(p1.kami.modern_kana[1], "かりおのいおの");
        assert_eq!(p1.kami.tts_reading[1], "かりおのいおの");

        // 2番: しろたへの -> しろたえの / ころもほすてふ -> ころもほすちょう
        let p2 = poem_by_id(2).unwrap();
        assert_eq!(p2.color, Color::Yellow);
        assert_eq!(p2.kami.fuda_kana[2], "しろたへの");
        assert_eq!(p2.kami.modern_kana[2], "しろたえの");
        assert_eq!(p2.shimo.fuda_kana[0], "ころもほすてふ");
        assert_eq!(p2.shimo.modern_kana[0], "ころもほすちょう");

        // 3番: やまどりのをの -> やまどりのおの / ひとりかもねむ -> ひとりかもねん
        let p3 = poem_by_id(3).unwrap();
        assert_eq!(p3.color, Color::Blue);
        assert_eq!(p3.kami.fuda_kana[1], "やまどりのをの");
        assert_eq!(p3.kami.modern_kana[1], "やまどりのおの");
        assert_eq!(p3.shimo.fuda_kana[1], "ひとりかもねむ");
        assert_eq!(p3.shimo.modern_kana[1], "ひとりかもねん");

        // 5番: もみぢ -> もみじ / こゑ -> こえ
        let p5 = poem_by_id(5).unwrap();
        assert_eq!(p5.kami.fuda_kana[1], "もみぢふみわけ");
        assert_eq!(p5.kami.modern_kana[1], "もみじふみわけ");
        assert_eq!(p5.shimo.fuda_kana[0], "こゑきくときぞ");
        assert_eq!(p5.shimo.modern_kana[0], "こえきくときぞ");

        // 10番: ゆくもかへるも -> ゆくもかえるも / あふさかのせき -> おうさかのせき
        let p10 = poem_by_id(10).unwrap();
        assert_eq!(p10.color, Color::Yellow);
        assert_eq!(p10.kami.fuda_kana[1], "ゆくもかへるも");
        assert_eq!(p10.kami.modern_kana[1], "ゆくもかえるも");
        assert_eq!(p10.shimo.fuda_kana[1], "あふさかのせき");
        assert_eq!(p10.shimo.modern_kana[1], "おうさかのせき");

        // 12番: かよひぢ -> かよいじ / をとめ -> おとめ / とどめむ -> とどめん
        let p12 = poem_by_id(12).unwrap();
        assert_eq!(p12.kami.fuda_kana[1], "くものかよひぢ");
        assert_eq!(p12.kami.modern_kana[1], "くものかよいじ");
        assert_eq!(p12.shimo.fuda_kana[0], "をとめのすがた");
        assert_eq!(p12.shimo.modern_kana[0], "おとめのすがた");
        assert_eq!(p12.shimo.fuda_kana[1], "しばしとどめむ");
        assert_eq!(p12.shimo.modern_kana[1], "しばしとどめん");

        // 17番: たつたがは -> たつたがわ / からくれなゐに -> からくれないに / みづくくるとは -> みずくくるとは
        let p17 = poem_by_id(17).unwrap();
        assert_eq!(p17.color, Color::Green);
        assert_eq!(p17.kami.fuda_kana[2], "たつたがは");
        assert_eq!(p17.kami.modern_kana[2], "たつたがわ");
        assert_eq!(p17.shimo.fuda_kana[0], "からくれなゐに");
        assert_eq!(p17.shimo.modern_kana[0], "からくれないに");
        assert_eq!(p17.shimo.fuda_kana[1], "みづくくるとは");
        assert_eq!(p17.shimo.modern_kana[1], "みずくくるとは");

        // 39・41・44・54・61・70・74・89・100番の代表変換ポイント
        let p39 = poem_by_id(39).unwrap();
        assert_eq!(p39.kami.fuda_kana[0], "あさぢふの");
        assert_eq!(p39.kami.modern_kana[0], "あさじうの");
        assert_eq!(p39.kami.fuda_kana[1], "をののしのはら");
        assert_eq!(p39.kami.modern_kana[1], "おののしのはら");

        let p41 = poem_by_id(41).unwrap();
        assert_eq!(p41.kami.fuda_kana[0], "こひすてふ");
        assert_eq!(p41.kami.modern_kana[0], "こいすちょう");

        let p44 = poem_by_id(44).unwrap();
        assert_eq!(p44.color, Color::Orange);
        assert_eq!(p44.kami.fuda_kana[0], "あふことの");
        assert_eq!(p44.kami.modern_kana[0], "おおことの");
        assert_eq!(p44.kami.fuda_kana[1], "たえてしなくは");
        assert_eq!(p44.kami.modern_kana[1], "たえてしなくわ");

        let p54 = poem_by_id(54).unwrap();
        assert_eq!(p54.shimo.fuda_kana[0], "けふをかぎりの");
        assert_eq!(p54.shimo.modern_kana[0], "きょうをかぎりの");

        let p61 = poem_by_id(61).unwrap();
        assert_eq!(p61.kami.fuda_kana[0], "いにしへの");
        assert_eq!(p61.kami.modern_kana[0], "いにしえの");
        assert_eq!(p61.shimo.fuda_kana[0], "けふここのへに");
        assert_eq!(p61.shimo.modern_kana[0], "きょうここのえに");

        assert_eq!(poem_by_id(70).unwrap().shimo.fuda_kana[0], "いづこもおなじ");
        assert_eq!(
            poem_by_id(70).unwrap().shimo.modern_kana[0],
            "いずこもおなじ"
        );
        assert_eq!(poem_by_id(74).unwrap().kami.fuda_kana[2], "やまおろしよ");
        let p76 = poem_by_id(76).unwrap();
        assert_eq!(p76.shimo.fuda_kana[0], "くもゐにまがふ");
        assert_eq!(p76.shimo.modern_kana[0], "くもいにまがう");
        assert_eq!(poem_by_id(89).unwrap().shimo.fuda_kana[1], "よわりもぞする");
        assert_eq!(
            poem_by_id(100).unwrap().shimo.fuda_kana[0],
            "なほあまりある"
        );
        assert_eq!(
            poem_by_id(100).unwrap().shimo.modern_kana[0],
            "なおあまりある"
        );

        // fuda_kana と modern_kana が実際に異なる歌が大多数（80首以上）存在すること
        let diff_count = all_poems()
            .iter()
            .filter(|p| {
                p.kami.fuda_kana != p.kami.modern_kana || p.shimo.fuda_kana != p.shimo.modern_kana
            })
            .count();
        assert!(
            diff_count >= 80,
            "歴史的仮名遣いと現代表記の差異がある歌が少なすぎる: {diff_count}"
        );
    }

    #[test]
    fn tts_reading_particle_and_non_particle_rules() {
        // 助詞「は」が TTS 向けに「わ」へ変換され、modern_kana は現代仮名遣い「は」を維持
        let p1 = poem_by_id(1).unwrap();
        assert_eq!(p1.shimo.fuda_kana[0], "わがころもでは");
        assert_eq!(p1.shimo.modern_kana[0], "わがころもでは");
        assert_eq!(p1.shimo.tts_reading[0], "わがころもでわ");

        let p17 = poem_by_id(17).unwrap();
        assert_eq!(p17.shimo.tts_reading[1], "みずくくるとわ");
        // 非助詞の「は」（ちはやぶる・今はた同じ・せをはやみ・まきのはに）は TTS でも維持
        assert_eq!(p17.kami.tts_reading[0], "ちはやぶる");
        assert_eq!(
            poem_by_id(20).unwrap().kami.tts_reading[1],
            "いまはたおなじ"
        );
        assert_eq!(poem_by_id(77).unwrap().kami.tts_reading[0], "せをはやみ");
        assert_eq!(poem_by_id(87).unwrap().kami.tts_reading[2], "まきのはに");

        // 古語係助詞結合 やは->やわ / かは->かわ
        assert_eq!(
            poem_by_id(51).unwrap().kami.modern_kana[1],
            "えやわいぶきの"
        );
        assert_eq!(
            poem_by_id(53).unwrap().shimo.modern_kana[1],
            "ものとかわしる"
        );
        assert_eq!(
            poem_by_id(58).unwrap().shimo.modern_kana[1],
            "わすれやわする"
        );
        assert_eq!(
            poem_by_id(86).unwrap().kami.modern_kana[1],
            "つきやわものを"
        );

        // 動詞「言う」（8/22/45/63番）: modern_kana は現代仮名遣い「いう」、tts_reading は標準発音「ゆう」
        let p8 = poem_by_id(8).unwrap();
        assert_eq!(p8.shimo.modern_kana[1], "ひとはいうなり");
        assert_eq!(p8.shimo.tts_reading[1], "ひとわゆうなり");
        let p22 = poem_by_id(22).unwrap();
        assert_eq!(p22.shimo.modern_kana[1], "あらしというらん");
        assert_eq!(p22.shimo.tts_reading[1], "あらしとゆうらん");
        let p45 = poem_by_id(45).unwrap();
        assert_eq!(p45.kami.modern_kana[1], "いうべきひとは");
        assert_eq!(p45.kami.tts_reading[1], "ゆうべきひとわ");
        let p63 = poem_by_id(63).unwrap();
        assert_eq!(p63.shimo.modern_kana[0], "ひとづてならで");
        assert_eq!(p63.shimo.tts_reading[0], "ひとずてならで");
        assert_eq!(p63.shimo.modern_kana[1], "いうよしもがな");
        assert_eq!(p63.shimo.tts_reading[1], "ゆうよしもがな");

        // 四つ仮名完全表音化（23番ちぢ->ちじ、序歌なにわづ->なにわず）
        let p23 = poem_by_id(23).unwrap();
        assert_eq!(p23.kami.modern_kana[1], "ちぢにものこそ");
        assert_eq!(p23.kami.tts_reading[1], "ちじにものこそ");
        let j = joka();
        assert_eq!(j.kami.fuda_kana[0], "なにはづに");
        assert_eq!(j.kami.modern_kana[0], "なにわづに");
        assert_eq!(j.kami.tts_reading[0], "なにわずに");
        for phrase in j.kami.tts_reading.iter().chain(j.shimo.tts_reading.iter()) {
            assert!(
                !phrase.contains('ゐ')
                    && !phrase.contains('ゑ')
                    && !phrase.contains('へ')
                    && !phrase.contains('ぢ')
                    && !phrase.contains('づ'),
                "序歌 tts_reading に非表音仮名が残存: {phrase:?}"
            );
        }
    }

    #[test]
    fn all_101_modern_translations_meet_quality_and_uniqueness_standards() {
        const FORBIDDEN_CHARS: [char; 18] = [
            '\n', '\r', '\t', '※', '【', '】', '(', ')', '[', ']', '!', '?', '"', '\'', '（', '）',
            '［', '］',
        ];
        const FORBIDDEN_SUBSTRINGS: [&str; 6] = [
            "TODO",
            "FIXME",
            "です。",
            "ます。",
            "ました。",
            "でしょうか",
        ];

        let mut unique_translations: BTreeSet<&str> = BTreeSet::new();

        let assert_valid = |label: &str, text: &str| {
            assert!(!text.is_empty(), "{label} の現代語訳が空");
            assert_eq!(
                text.trim(),
                text,
                "{label} の現代語訳に前後空白が含まれている: {text:?}"
            );
            let char_len = text.chars().count();
            assert!(
                (20..=105).contains(&char_len),
                "{label} の現代語訳文字数が 20..=105 の範囲外 ({char_len}文字): {text}"
            );
            assert!(
                text.ends_with('。'),
                "{label} の現代語訳が全角句点「。」で終わっていない: {text}"
            );
            for ch in FORBIDDEN_CHARS {
                assert!(
                    !text.contains(ch),
                    "{label} の現代語訳に禁止文字 {ch:?} が含まれている: {text}"
                );
            }
            for substr in FORBIDDEN_SUBSTRINGS {
                assert!(
                    !text.contains(substr),
                    "{label} の現代語訳に禁止表現 {substr:?} が含まれている: {text}"
                );
            }
        };

        for seed in all_poem_seeds() {
            let label = format!("歌番号 {}", seed.id);
            assert_valid(&label, seed.modern_translation);
            assert!(
                unique_translations.insert(seed.modern_translation),
                "{label} の現代語訳が他首と重複している"
            );
            let poem = Poem::from_seed(seed);
            assert_eq!(poem.modern_translation, seed.modern_translation);
        }

        let j_seed = joka_seed();
        assert_valid("序歌", j_seed.modern_translation);
        assert!(
            unique_translations.insert(j_seed.modern_translation),
            "序歌の現代語訳が他首と重複している"
        );
        assert_eq!(joka().modern_translation, j_seed.modern_translation);

        assert_eq!(
            unique_translations.len(),
            101,
            "全100首＋序歌（101件）の現代語訳が完全に一意であること"
        );

        // 代表歌のスポット検証（古語定説解釈の要所）
        let p1 = poem_by_id(1).unwrap();
        assert!(p1.modern_translation.contains("仮小屋"));
        assert!(p1.modern_translation.contains("苫"));

        let p5 = poem_by_id(5).unwrap();
        assert!(p5.modern_translation.contains("紅葉"));
        assert!(p5.modern_translation.contains("鹿"));

        let p17 = poem_by_id(17).unwrap();
        assert!(p17.modern_translation.contains("絞り染め"));

        let p22 = poem_by_id(22).unwrap();
        assert!(p22.modern_translation.contains("荒らす"));

        let p44 = poem_by_id(44).unwrap();
        assert!(p44.modern_translation.contains("恨まずにすんだ"));

        let p61 = poem_by_id(61).unwrap();
        assert!(p61.modern_translation.contains("九重"));

        let p77 = poem_by_id(77).unwrap();
        assert!(p77.modern_translation.contains("急流"));
        assert!(p77.modern_translation.contains("逢おう"));

        let p91 = poem_by_id(91).unwrap();
        assert!(p91.modern_translation.contains("こおろぎ"));

        let p93 = poem_by_id(93).unwrap();
        assert!(p93.modern_translation.contains("愛おしい"));

        let p100 = poem_by_id(100).unwrap();
        assert!(p100.modern_translation.contains("しのぶ草"));
        assert!(p100.modern_translation.contains("昔"));

        let j = joka();
        assert!(j.modern_translation.contains("難波"));
        assert!(j.modern_translation.contains("冬ごもり"));
    }
}
