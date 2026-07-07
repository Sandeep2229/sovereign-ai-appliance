use tauri_plugin_shell::process::CommandEvent;
use tauri_plugin_shell::ShellExt;
use tauri::Manager;
use std::time::Duration;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_shell::init())
        .plugin(tauri_plugin_opener::init())
        .setup(|app| {
            let app_handle = app.handle().clone();

            // App-specific data directory for Ollama's models, separate from
            // any Ollama install the user might already have -- keeps this
            // app fully self-contained and independent of the host machine's
            // own Ollama setup, if any.
            let data_dir = app_handle
                .path()
                .app_data_dir()
                .expect("failed to resolve app data directory");
            let ollama_models_dir = data_dir.join("ollama-models");
            std::fs::create_dir_all(&ollama_models_dir)
                .expect("failed to create ollama models directory");

            // Ollama's own binary searches for llama-server relative to
            // wherever it is actually running from (e.g. <exe_dir>/lib/ollama/llama-server).
            // In a bundled app, the resource files land in Contents/Resources/,
            // not next to the executable in Contents/MacOS/, so we copy them
            // into the expected relative location once before starting Ollama.
            let exe_dir = std::env::current_exe()
                .expect("failed to resolve current exe path")
                .parent()
                .expect("exe has no parent directory")
                .to_path_buf();
            let target_lib_dir = exe_dir.join("lib").join("ollama");

            if !target_lib_dir.exists() {
                let resource_lib_dir = app_handle
                    .path()
                    .resource_dir()
                    .expect("failed to resolve resource directory")
                    .join("binaries")
                    .join("lib")
                    .join("ollama");

                std::fs::create_dir_all(&target_lib_dir)
                    .expect("failed to create lib/ollama next to executable");

                fn copy_dir_recursive(src: &std::path::Path, dst: &std::path::Path) -> std::io::Result<()> {
                    for entry in std::fs::read_dir(src)? {
                        let entry = entry?;
                        let src_path = entry.path();
                        let dst_path = dst.join(entry.file_name());
                        if src_path.is_dir() {
                            std::fs::create_dir_all(&dst_path)?;
                            copy_dir_recursive(&src_path, &dst_path)?;
                        } else {
                            std::fs::copy(&src_path, &dst_path)?;
                        }
                    }
                    Ok(())
                }

                copy_dir_recursive(&resource_lib_dir, &target_lib_dir)
                    .expect("failed to copy llama-server resources next to executable");

                // Ensure the copied binaries are executable.
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    for name in ["llama-server", "llama-quantize"] {
                        let bin_path = target_lib_dir.join(name);
                        if bin_path.exists() {
                            let mut perms = std::fs::metadata(&bin_path).unwrap().permissions();
                            perms.set_mode(0o755);
                            std::fs::set_permissions(&bin_path, perms).ok();
                        }
                    }
                }
            }

            // Spawn Ollama first, since the backend depends on it.
            let ollama_sidecar = app_handle
                .shell()
                .sidecar("ollama")
                .expect("failed to create ollama sidecar command")
                .env("OLLAMA_MODELS", ollama_models_dir.to_string_lossy().to_string())
                .args(["serve"]);
            let (mut ollama_rx, _ollama_child) =
                ollama_sidecar.spawn().expect("failed to spawn ollama sidecar");

            tauri::async_runtime::spawn(async move {
                while let Some(event) = ollama_rx.recv().await {
                    if let CommandEvent::Stderr(line) = event {
                        eprintln!("[ollama] {}", String::from_utf8_lossy(&line));
                    }
                }
            });

            // Give Ollama a moment to bind its port before pulling models or
            // starting the backend, which both depend on it being reachable.
            std::thread::sleep(Duration::from_secs(2));

            // Ensure required models are present, pulling them if this is a
            // first launch. This step needs internet access; subsequent
            // launches will find the models already present and skip this.
            for model in ["qwen2.5:7b-instruct", "nomic-embed-text"] {
                let pull_sidecar = app_handle
                    .shell()
                    .sidecar("ollama")
                    .expect("failed to create ollama pull sidecar command")
                    .env("OLLAMA_MODELS", ollama_models_dir.to_string_lossy().to_string())
                    .args(["pull", model]);
                let (mut pull_rx, _pull_child) =
                    pull_sidecar.spawn().expect("failed to spawn ollama pull");

                tauri::async_runtime::block_on(async {
                    while let Some(event) = pull_rx.recv().await {
                        if let CommandEvent::Stdout(line) = event {
                            print!("[pull {}] {}", model, String::from_utf8_lossy(&line));
                        }
                    }
                });
            }

            // Now start the backend, which depends on Ollama already running
            // with the required models present.
            let backend_sidecar = app_handle
                .shell()
                .sidecar("sovereign-backend")
                .expect("failed to create backend sidecar command");
            let (mut backend_rx, _backend_child) =
                backend_sidecar.spawn().expect("failed to spawn backend sidecar");

            tauri::async_runtime::spawn(async move {
                while let Some(event) = backend_rx.recv().await {
                    if let CommandEvent::Stderr(line) = event {
                        eprintln!("[backend] {}", String::from_utf8_lossy(&line));
                    }
                }
            });

            Ok(())
        })
        .run(tauri::generate_context!())
        .expect("error while running tauri application");
}
