use anyhow::{Context, Result, bail, ensure};
use base64::{
    Engine,
    engine::general_purpose::{STANDARD, STANDARD_NO_PAD},
};
use futures_util::{SinkExt, StreamExt};
use sha2::{Digest, Sha256};
use std::{fs, path::PathBuf, process::ExitCode, time::Duration};
use tokio::{
    io::{AsyncReadExt, AsyncWriteExt},
    net::TcpListener,
    process::Command,
    time::timeout,
};
use tokio_tungstenite::{connect_async, tungstenite::Message};

async fn identity(path: Option<PathBuf>) -> Result<(PathBuf, String)> {
    let key = if let Some(path) = path {
        path
    } else {
        let dir = std::env::home_dir()
            .context("No home directory; use --identity")?
            .join(".config/sparkvm");
        fs::create_dir_all(&dir)?;
        let key = dir.join("id_ed25519");
        if !key.exists() {
            let status = Command::new("ssh-keygen")
                .args(["-q", "-t", "ed25519", "-N", "", "-f"])
                .arg(&key)
                .status()
                .await
                .context("Install OpenSSH to create an identity")?;
            ensure!(status.success(), "Could not create {}", key.display());
        }
        key
    };
    let output = Command::new("ssh-keygen")
        .args(["-y", "-f"])
        .arg(&key)
        .output()
        .await?;
    ensure!(output.status.success(), "Unable to read {}", key.display());
    let text = String::from_utf8(output.stdout)?;
    let public = text
        .split_whitespace()
        .take(2)
        .collect::<Vec<_>>()
        .join(" ");
    let raw = STANDARD.decode(
        public
            .strip_prefix("ssh-ed25519 ")
            .context("Use an Ed25519 key")?,
    )?;
    eprintln!(
        "Client fingerprint: SHA256:{}",
        STANDARD_NO_PAD.encode(Sha256::digest(raw))
    );
    Ok((key, public))
}

pub async fn ssh(
    server: String,
    id_file: Option<PathBuf>,
    id: Option<String>,
    command: Vec<String>,
) -> Result<ExitCode> {
    let mut url = url::Url::parse(&server)?;
    let local = matches!(url.host_str(), Some("127.0.0.1" | "localhost" | "[::1]"));
    ensure!(
        url.path() == "/"
            && url.query().is_none()
            && url.fragment().is_none()
            && url.username().is_empty()
            && url.password().is_none(),
        "Expected a server origin"
    );
    let scheme = match url.scheme() {
        "http" if local => "ws",
        "https" => "wss",
        _ => bail!("Use HTTPS for remote servers"),
    };
    url.set_scheme(scheme).unwrap();
    let machine = id.as_deref().unwrap_or("local");
    ensure!(
        (local && machine == "local")
            || (machine.len() == 32 && machine.bytes().all(|c| c.is_ascii_hexdigit())),
        "Copy the machine ID from Enable SSH in the browser"
    );
    url.set_path(&format!("/ssh/{machine}"));
    let (mut ws, _) = connect_async(url.as_str())
        .await
        .context("No matching VM. Enable SSH in the browser and copy the current command")?;
    let (file, key) = identity(id_file).await?;
    ws.send(Message::text(key)).await?;
    eprintln!("On first use, check the fingerprint and allow this key in the VM tab.");
    let host = match timeout(Duration::from_secs(90), ws.next()).await? {
        Some(Ok(Message::Text(key))) => key,
        _ => bail!("The browser declined the request or disconnected"),
    };
    let raw = host
        .strip_prefix("ssh-ed25519 ")
        .context("Connection declined by the browser")?;
    ensure!(
        raw.len() == 68 && STANDARD.decode(raw)?.len() == 51,
        "Invalid guest host key"
    );
    let dir = tempfile::tempdir()?;
    let path = dir.path().join("known_hosts");
    fs::write(&path, format!("sparkvm {host}\n"))?;
    // Let OpenSSH own terminal handling, authentication and remote exit codes.
    let listener = TcpListener::bind("127.0.0.1:0").await?;
    let mut ssh = Command::new("ssh");
    ssh.kill_on_drop(true)
        .args([
            "-F",
            "/dev/null",
            "-o",
            "IdentitiesOnly=yes",
            "-o",
            "StrictHostKeyChecking=yes",
            "-o",
            "HostKeyAlias=sparkvm",
            "-o",
            "GlobalKnownHostsFile=/dev/null",
            "-o",
            "ServerAliveInterval=20",
            "-o",
            "UpdateHostKeys=no",
            "-o",
        ])
        .arg(format!("UserKnownHostsFile=\"{}\"", path.display()))
        .arg("-i")
        .arg(file)
        .arg("-p")
        .arg(listener.local_addr()?.port().to_string())
        .arg("root@127.0.0.1")
        .args(command);
    let mut child = ssh.spawn().context("Install the OpenSSH client")?;
    let (mut tcp, _) = timeout(Duration::from_secs(10), listener.accept()).await??;
    drop(listener);
    let mut buf = [0; 32768];
    loop {
        tokio::select! {
            data=ws.next()=>match data{
                Some(Ok(Message::Binary(bytes)))=>if tcp.write_all(&bytes).await.is_err(){break},
                Some(Ok(Message::Ping(_)|Message::Pong(_)))=>continue,
                _=>break,
            },
            read=tcp.read(&mut buf)=>match read{
                Err(_)|Ok(0)=>break,
                Ok(n)=>if ws.send(Message::binary(buf[..n].to_vec())).await.is_err(){break}
            }
        }
    }
    drop(tcp);
    Ok(ExitCode::from(
        child.wait().await?.code().unwrap_or(255) as u8
    ))
}
