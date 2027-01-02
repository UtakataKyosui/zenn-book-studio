//! 前回開いたフォルダーの記録です。

use std::path::{Path, PathBuf};
use std::{fs, io};

#[derive(Debug, Default, serde::Serialize, serde::Deserialize)]
struct Settings {
    folder: Option<PathBuf>,
}

/// 前回のフォルダーです。
#[derive(Debug, PartialEq, Eq)]
pub enum LastFolder {
    None,
    Found(PathBuf),
    Missing(PathBuf),
}

/// 記録を読みます。読めない記録は、ないものとして扱います。
pub fn last_folder(file: &Path) -> LastFolder {
    let settings: Settings = fs::read(file)
        .ok()
        .and_then(|bytes| serde_json::from_slice(&bytes).ok())
        .unwrap_or_default();
    match settings.folder {
        None => LastFolder::None,
        Some(folder) if folder.is_dir() => LastFolder::Found(folder),
        Some(folder) => LastFolder::Missing(folder),
    }
}

pub fn remember_folder(file: &Path, folder: &Path) -> io::Result<()> {
    if let Some(directory) = file.parent() {
        fs::create_dir_all(directory)?;
    }
    let settings = Settings {
        folder: Some(folder.to_owned()),
    };
    // 途中で止まっても壊れた記録を残さないよう、書き終えてから置き換えます。
    let draft = file.with_extension("tmp");
    fs::write(&draft, serde_json::to_vec_pretty(&settings)?)?;
    fs::rename(draft, file)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn remembers_the_folder_and_notices_when_it_is_gone() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("config/settings.json");
        let folder = directory.path().join("原稿");
        fs::create_dir(&folder).unwrap();

        assert_eq!(last_folder(&file), LastFolder::None);
        remember_folder(&file, &folder).unwrap();
        assert_eq!(last_folder(&file), LastFolder::Found(folder.clone()));
        fs::remove_dir(&folder).unwrap();
        assert_eq!(last_folder(&file), LastFolder::Missing(folder));
    }

    #[test]
    fn ignores_a_broken_record() {
        let directory = tempfile::tempdir().unwrap();
        let file = directory.path().join("settings.json");
        fs::write(&file, "{").unwrap();
        assert_eq!(last_folder(&file), LastFolder::None);
    }
}
