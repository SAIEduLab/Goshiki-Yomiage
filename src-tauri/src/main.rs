#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if goshiki_hyakunin_isshu_lib::run().is_err() {
        std::process::exit(1);
    }
}
