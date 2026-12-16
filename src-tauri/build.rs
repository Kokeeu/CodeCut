fn main() {
    if matches!(std::env::var("CARGO_CFG_TARGET_ENV").as_deref(), Ok("msvc")) {
        println!("cargo:rustc-link-arg-bin=codecut=/STACK:4194304");
    }
    tauri_build::build()
}
