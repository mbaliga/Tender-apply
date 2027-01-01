//! The shell adds three things to the app and holds none of its logic: requests that aren't held to what a provider
//! allows a web page, a box to pick a folder or a file, and writing to what was picked.
#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_http::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .run(tauri::generate_context!())
        .expect("the app couldn't open its window");
}
