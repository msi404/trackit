use std::path::Path;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let file = Path::new(env!("CARGO_MANIFEST_DIR")).join("../src/fixtures/workspace.json");
    std::fs::create_dir_all(file.parent().unwrap())?;
    let snapshot = trackit::sample_json()?;
    std::fs::write(
        file.with_file_name("worklogs.json"),
        trackit::sample_worklogs_json()? + "\n",
    )?;
    std::fs::write(
        file.with_file_name("insights.json"),
        trackit::sample_insights_json()? + "\n",
    )?;
    std::fs::write(
        file.with_file_name("kpi.json"),
        trackit::sample_kpi_json()? + "\n",
    )?;
    std::fs::write(
        file.with_file_name("linked.json"),
        trackit::sample_links_json()? + "\n",
    )?;
    std::fs::write(file, snapshot + "\n")?;
    Ok(())
}
