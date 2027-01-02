#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod app;
mod lifecycle;
mod server;
mod settings;

fn main() {
    app::run();
}
