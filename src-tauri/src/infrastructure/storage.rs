use super::platform;
use crate::{
    application::workspace::Cache,
    error::{AppError, Result},
};
use sqlx::{Connection, SqliteConnection, sqlite::SqliteConnectOptions};
use std::path::Path;
use zeroize::Zeroizing;

pub struct Store(SqliteConnection);

/// Hold a separate file for the process lifetime, including between SQLite transactions.
pub fn lock_workspace(directory: &Path) -> std::io::Result<Option<std::fs::File>> {
    std::fs::create_dir_all(directory)?;
    let file = std::fs::File::options()
        .create(true)
        .truncate(false)
        .read(true)
        .write(true)
        .open(directory.join("workspace.lock"))?;
    match file.try_lock() {
        Ok(()) => Ok(Some(file)),
        Err(std::fs::TryLockError::WouldBlock) => Ok(None),
        Err(std::fs::TryLockError::Error(e)) => Err(e),
    }
}

impl Store {
    pub async fn open(directory: &Path) -> Result<Self> {
        std::fs::create_dir_all(directory).map_err(|_| AppError::Storage)?;
        let opts = SqliteConnectOptions::new()
            .filename(directory.join("jira.sqlite3"))
            .create_if_missing(true);
        let mut db = SqliteConnection::connect_with(&opts)
            .await
            .map_err(|_| AppError::Storage)?;
        sqlx::query("CREATE TABLE IF NOT EXISTS workspace (id INTEGER PRIMARY KEY CHECK (id=1), payload BLOB NOT NULL)")
            .execute(&mut db).await.map_err(|_|AppError::Storage)?;
        Ok(Self(db))
    }

    pub async fn read(&mut self) -> Result<Option<Cache>> {
        let row: Option<Vec<u8>> = sqlx::query_scalar("SELECT payload FROM workspace WHERE id=1")
            .fetch_optional(&mut self.0)
            .await
            .map_err(|_| AppError::Storage)?;
        row.map(|encrypted| {
            let decrypted = platform::unprotect(&encrypted)?;
            serde_json::from_slice(&decrypted).map_err(|_| AppError::Storage)
        })
        .transpose()
    }

    pub async fn save(&mut self, cache: &Cache) -> Result<()> {
        let json = Zeroizing::new(serde_json::to_vec(cache).map_err(|_| AppError::Storage)?);
        let encrypted = platform::protect(&json)?;
        sqlx::query("INSERT OR REPLACE INTO workspace (id,payload) VALUES (1,?)")
            .bind(encrypted)
            .execute(&mut self.0)
            .await
            .map_err(|_| AppError::Storage)?;
        Ok(())
    }

    pub async fn clear(&mut self) -> Result<()> {
        sqlx::query("DELETE FROM workspace")
            .execute(&mut self.0)
            .await
            .map_err(|_| AppError::Storage)?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn only_one_writer_until_the_workspace_handle_closes() {
        let directory = tempfile::tempdir().unwrap();
        let path = directory.path();
        let first = lock_workspace(path).unwrap().unwrap();
        assert!(lock_workspace(path).unwrap().is_none());
        drop(first);
        assert!(lock_workspace(path).unwrap().is_some());
    }

    #[tokio::test]
    async fn user_encrypted_cache_round_trip_and_disconnect() {
        let temporary = tempfile::tempdir().unwrap();
        let mut store = Store::open(temporary.path()).await.unwrap();
        let cache = Cache {
            site: "team.atlassian.net".into(),
            account_id: "sensitive account marker".into(),
            snapshots: vec![],
        };
        store.save(&cache).await.unwrap();
        let disk = std::fs::read(temporary.path().join("jira.sqlite3")).unwrap();
        assert!(!String::from_utf8_lossy(&disk).contains(&cache.account_id));
        assert_eq!(
            store.read().await.unwrap().unwrap().account_id,
            cache.account_id
        );
        store.clear().await.unwrap();
        assert!(store.read().await.unwrap().is_none());
    }
}
