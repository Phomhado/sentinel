fn main() {
    let manifest = tauri_build::AppManifest::new().commands(&[
        "sample",
        "identify_process",
        "terminate_process",
    ]);
    tauri_build::try_build(tauri_build::Attributes::new().app_manifest(manifest))
        .expect("failed to generate Sentinel's Tauri context");
}
