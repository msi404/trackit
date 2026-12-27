use std::{env, fs, path::PathBuf, process::Command};

fn main() {
    tauri_build::build();
    if env::var("TARGET").as_deref() == Ok("x86_64-pc-windows-gnu")
        && env::var_os("TARGET") == env::var_os("HOST")
    {
        use_tauri_manifest();
    }
}

// Recent MinGW GCC versions inject a second manifest. Keep Tauri's manifest
// (including Common Controls v6) and omit only GCC's optional default object.
// The override lives in Cargo's build directory, scoped to this crate.
fn use_tauri_manifest() {
    const EXTRA: &str = "%:if-exists(default-manifest.o%s)";
    let linker = env::var_os("RUSTC_LINKER").unwrap_or_else(|| "gcc".into());
    let Ok(output) = Command::new(linker).arg("-dumpspecs").output() else {
        return;
    };
    let specs = String::from_utf8_lossy(&output.stdout);
    let Some(end) = specs
        .lines()
        .skip_while(|s| *s != "*endfile:")
        .nth(1)
        .filter(|line| line.contains(EXTRA))
    else {
        return;
    };
    let path = PathBuf::from(env::var_os("OUT_DIR").unwrap()).join("tauri-manifest.specs");
    fs::write(&path, format!("*endfile:\n{}\n\n", end.replace(EXTRA, "")))
        .expect("write local MinGW specs");
    println!("cargo:rustc-link-arg=-specs={}", path.display());
}
