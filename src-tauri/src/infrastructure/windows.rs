//! The token enters Rust through the Windows credential UI, never through a WebView.
use super::credentials::{Credentials, validated};
use crate::error::{AppError, Result};
use std::{
    mem::size_of,
    ptr::{null, null_mut},
};
use windows_sys::Win32::{
    Foundation::{ERROR_CANCELLED, ERROR_SUCCESS, LocalFree},
    Security::{Credentials::*, Cryptography::*},
};
use zeroize::{Zeroize, Zeroizing};

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

fn decode(input: &[u16]) -> Result<String> {
    let stop = input
        .iter()
        .position(|&c| c == 0)
        .ok_or(AppError::Credentials)?;
    String::from_utf16(&input[..stop]).map_err(|_| AppError::Credentials)
}

pub async fn prompt(window: &tauri::WebviewWindow, site: String) -> Result<Credentials> {
    let message = format!(
        "Read-only access to {site}\nUser name: Atlassian email\nPassword: scoped API token (never your account password)"
    );
    let (email, token) = prompt_pair(window, site.clone(), "Jira Cloud", message).await?;
    validated(Credentials { site, email, token })
}

pub async fn prompt_github(window: &tauri::WebviewWindow) -> Result<(String, Zeroizing<String>)> {
    let (user, token) = prompt_pair(
        window, "github.com".into(), "GitHub",
        "User name: GitHub username\nPassword: fine-grained personal access token (never your account password)".into()
    ).await.map_err(|err| match err {
        AppError::Cancelled => AppError::GitHubCancelled,
        AppError::Credentials => AppError::GitHubCredentials,
        other => other,
    })?;
    let token = Zeroizing::new(token);
    if user.is_empty()
        || !token.starts_with("github_pat_")
        || token.chars().any(char::is_whitespace)
    {
        return Err(AppError::GitHubCredentials);
    }
    Ok((user, token))
}

async fn prompt_pair(
    window: &tauri::WebviewWindow,
    site: String,
    provider: &'static str,
    message: String,
) -> Result<(String, String)> {
    let parent = window.hwnd().map_err(|_| AppError::Prompt)?.0 as isize;
    tauri::async_runtime::spawn_blocking(move || prompt_native(&site, provider, &message, parent))
        .await
        .map_err(|_| AppError::Prompt)?
}

fn prompt_native(
    site: &str,
    provider: &str,
    message: &str,
    parent: isize,
) -> Result<(String, String)> {
    let target = wide(&format!("Trackit · {site}"));
    let caption = wide(&format!("Connect Trackit to {provider}"));
    let message = wide(message);
    let info = CREDUI_INFOW {
        cbSize: size_of::<CREDUI_INFOW>() as u32,
        hwndParent: parent as _,
        pszCaptionText: caption.as_ptr(),
        pszMessageText: message.as_ptr(),
        ..Default::default()
    };
    let mut user = Zeroizing::new(vec![0u16; CREDUI_MAX_USERNAME_LENGTH as usize + 1]);
    let mut pass = Zeroizing::new(vec![0u16; 257]);
    let mut save = 0;
    // SAFETY: all NUL-terminated inputs and both writable UTF-16 buffers live for the entire modal call.
    let code = unsafe {
        CredUIPromptForCredentialsW(
            &info,
            target.as_ptr(),
            null(),
            0,
            user.as_mut_ptr(),
            user.len() as u32,
            pass.as_mut_ptr(),
            pass.len() as u32,
            &mut save,
            CREDUI_FLAGS_GENERIC_CREDENTIALS
                | CREDUI_FLAGS_ALWAYS_SHOW_UI
                | CREDUI_FLAGS_DO_NOT_PERSIST,
        )
    };
    match code {
        ERROR_CANCELLED => return Err(AppError::Cancelled),
        ERROR_SUCCESS => (),
        _ => return Err(AppError::Prompt),
    }
    Ok((decode(&user)?.trim().into(), decode(&pass)?))
}

/// Use current-user DPAPI, without machine scope. Only the ciphertext goes to SQLite.
fn transform(bytes: &[u8], protect: bool) -> Result<Vec<u8>> {
    let input = CRYPT_INTEGER_BLOB {
        cbData: bytes.len().try_into().map_err(|_| AppError::Storage)?,
        pbData: bytes.as_ptr().cast_mut(),
    };
    let mut output = CRYPT_INTEGER_BLOB::default();
    // SAFETY: DPAPI only reads input. It populates a LocalAlloc buffer on success.
    let success = unsafe {
        if protect {
            CryptProtectData(
                &input,
                null(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        } else {
            CryptUnprotectData(
                &input,
                null_mut(),
                null(),
                null(),
                null(),
                CRYPTPROTECT_UI_FORBIDDEN,
                &mut output,
            )
        }
    };
    if success == 0 || output.pbData.is_null() {
        return Err(AppError::Storage);
    }
    // SAFETY: success supplies exactly cbData bytes. Copy before clearing and freeing once.
    let result = unsafe {
        let buffer = std::slice::from_raw_parts_mut(output.pbData, output.cbData as usize);
        let result = buffer.to_vec();
        buffer.zeroize();
        LocalFree(output.pbData.cast());
        result
    };
    Ok(result)
}

pub fn protect(bytes: &[u8]) -> Result<Vec<u8>> {
    transform(bytes, true)
}
pub fn unprotect(bytes: &[u8]) -> Result<Zeroizing<Vec<u8>>> {
    transform(bytes, false).map(Zeroizing::new)
}
