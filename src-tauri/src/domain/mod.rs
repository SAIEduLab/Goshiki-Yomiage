pub mod deck;
pub mod kimariji;
pub mod session;
pub mod types;

/// `rand 0.10` を用いたスライスシャッフルの共通ユーティリティ
pub fn shuffle_slice<T>(items: &mut [T]) {
    use rand::seq::SliceRandom;

    let mut rng = rand::rng();
    items.shuffle(&mut rng);
}
