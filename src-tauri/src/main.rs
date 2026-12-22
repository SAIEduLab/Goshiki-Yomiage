#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use std::process::ExitCode;

fn main() -> ExitCode {
    if goshiki_hyakunin_isshu_lib::run().is_err() {
        ExitCode::FAILURE
    } else {
        ExitCode::SUCCESS
    }
}
