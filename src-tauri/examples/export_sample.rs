use std::path::Path;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/fixtures/workspace.json");
    std::fs::create_dir_all(file.parent().unwrap())?;
    let snapshot = trackit::sample_json()?;
    std::fs::write(file, snapshot + "\n")?;
    Ok(())
}
