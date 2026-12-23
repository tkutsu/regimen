//! The sync folder on desktop: a plain directory, read and written with std::fs.

use crate::{File, err};
use std::{
    fs,
    io::{ErrorKind, Write},
    path::{Path, PathBuf},
    time::UNIX_EPOCH,
};
use tauri::AppHandle;

pub const PLATFORM: &str = "desktop";

/// The file names in `<dir>/<sub>`, or none when `dir` doesn't exist yet.
pub async fn list(_: &AppHandle, dir: &str, sub: &str) -> Result<Option<Vec<String>>, String> {
    match fs::metadata(dir) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(None),
        Err(e) => return Err(err(e)),
        Ok(meta) if !meta.is_dir() => return Err("not a folder".into()),
        Ok(_) => {}
    }
    match fs::read_dir(Path::new(dir).join(sub)) {
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(Some(vec![])),
        Err(e) => Err(err(e)),
        Ok(entries) => Ok(Some(entries.filter_map(Result::ok).filter_map(|entry| entry.file_name().into_string().ok()).collect())),
    }
}

/// Every file in `<dir>/<sub>` whose name ends with `suffix`.
pub async fn read(app: &AppHandle, dir: &str, sub: &str, suffix: &str) -> Result<Vec<File>, String> {
    let path = Path::new(dir).join(sub);
    let names = list(app, dir, sub).await?.unwrap_or_default();
    names
        .into_iter()
        .filter(|name| name.ends_with(suffix))
        // Lossy, like Android: a write cut short mid-character leaves one bad line, which
        // the frontend skips, rather than a whole log that can't be read.
        .map(|name| Ok(File { text: String::from_utf8_lossy(&fs::read(path.join(&name)).map_err(err)?).into_owned(), name }))
        .collect()
}

/// `name:size:modified` for each file in `<dir>/<sub>`, sorted. Hidden files are left out:
/// Syncthing downloads into `.syncthing.*.tmp` and renames the result into place.
pub async fn fingerprint(_: &AppHandle, dir: &str, sub: &str) -> Result<String, String> {
    let entries = match fs::read_dir(Path::new(dir).join(sub)) {
        Err(e) if e.kind() == ErrorKind::NotFound => return Ok(String::new()),
        Err(e) => return Err(err(e)),
        Ok(entries) => entries,
    };
    let mut files: Vec<String> = entries
        .filter_map(Result::ok)
        .filter_map(|entry| {
            let name = entry.file_name().into_string().ok().filter(|name| !name.starts_with('.'))?;
            let meta = entry.metadata().ok()?;
            let modified = meta.modified().ok()?.duration_since(UNIX_EPOCH).ok()?.as_nanos();
            Some(format!("{name}:{}:{modified}", meta.len()))
        })
        .collect();
    files.sort();
    Ok(files.join(","))
}

/// Creates the data folder, for setup only: later, a missing one was moved or isn't mounted,
/// and an empty one in its place would hide that.
pub fn create(dir: &str) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(err)
}

/// `<dir>/<sub>`, created if it isn't there yet. `dir` itself has to exist.
fn subfolder(dir: &str, sub: &str) -> Result<PathBuf, String> {
    let path = Path::new(dir).join(sub);
    match fs::create_dir(&path) {
        Err(e) if e.kind() != ErrorKind::AlreadyExists => Err(err(e)),
        _ => Ok(path),
    }
}

/// Writes (or appends to) `<dir>/<sub>/<name>` and syncs it to disk.
pub async fn write(_: &AppHandle, dir: &str, sub: &str, name: &str, text: &str, append: bool) -> Result<(), String> {
    let path = subfolder(dir, sub)?;
    let mut file = fs::OpenOptions::new().create(true).write(true).append(append).truncate(!append).open(path.join(name)).map_err(err)?;
    file.write_all(text.as_bytes()).map_err(err)?;
    file.sync_all().map_err(err)
}

/// Deletes `<dir>/<sub>/<name>`; already gone is fine.
pub async fn remove(_: &AppHandle, dir: &str, sub: &str, name: &str) -> Result<(), String> {
    match fs::remove_file(Path::new(dir).join(sub).join(name)) {
        Err(e) if e.kind() != ErrorKind::NotFound => Err(err(e)),
        _ => Ok(()),
    }
}

/// Whether Syncthing shares the folder: it marks each shared folder with `.stfolder`.
pub fn synced(dir: &str) -> Option<bool> {
    Some(Path::new(dir).ancestors().any(|folder| folder.join(".stfolder").exists()))
}

/// The folders Syncthing shares on this machine, from its config.
fn syncthing_folders() -> Vec<String> {
    let home = std::env::var("HOME").unwrap_or_default();
    let config = ["/.local/state/syncthing/config.xml", "/.config/syncthing/config.xml"]
        .iter()
        .find_map(|path| fs::read_to_string(format!("{home}{path}")).ok())
        .unwrap_or_default();
    config
        .split("<folder ")
        .skip(1)
        .filter_map(|folder| folder.split("path=\"").nth(1)?.split('"').next())
        .filter(|path| !path.is_empty())
        .map(|path| path.replacen('~', &home, 1))
        .collect()
}

/// A `regimen` folder that Syncthing already brings here, so a second device joins the first.
pub fn find_shared() -> Option<String> {
    syncthing_folders().iter().map(|folder| Path::new(folder).join("regimen")).find(|dir| dir.join("events").is_dir()).map(|dir| dir.to_string_lossy().into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_setup_creates_the_data_folder() {
        let dir = std::env::temp_dir().join(format!("regimen-test-{}", std::process::id()));
        let path = dir.to_str().unwrap();
        assert!(subfolder(path, "events").is_err());
        assert!(!dir.exists());

        create(path).unwrap();
        assert!(subfolder(path, "events").unwrap().is_dir());
        assert!(subfolder(path, "events").is_ok());
        fs::remove_dir_all(dir).unwrap();
    }
}
