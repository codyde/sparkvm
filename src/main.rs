mod client;
mod limits;
mod server;

use anyhow::{Result, ensure};
use clap::{Parser, Subcommand};
use std::{path::PathBuf, process::ExitCode};

#[derive(Parser)]
#[command(version, about = "ARM64 Linux in a browser, reachable over SSH")]
struct Cli {
    #[command(subcommand)]
    command: Option<Commands>,
}

#[derive(Subcommand)]
enum Commands {
    /// Print embedded third-party notices and license texts.
    Licenses,
    /// Serve the bundled playground. Defaults to loopback.
    Run {
        #[arg(long, env = "PORT", default_value_t = 8624)]
        port: u16,
        /// Public HTTPS origin, e.g. https://sparkvm.example.com. Enables hosted mode.
        #[arg(long, env = "SPARKVM_ORIGIN")]
        origin: Option<String>,
        /// Header your reverse proxy always sets to the visitor's address, e.g.
        /// x-real-ip. Enables per-visitor network limits. Set automatically on Railway.
        #[arg(long, env = "SPARKVM_CLIENT_IP_HEADER")]
        client_ip_header: Option<String>,
    },
    /// Connect to an SSH-enabled machine, optionally executing a command.
    Ssh {
        /// Defaults to https://sparkvm.up.railway.app with an ID, local without one.
        #[arg(long, env = "SPARKVM_SERVER")]
        server: Option<String>,
        /// Dedicated Ed25519 identity. Defaults to ~/.config/sparkvm/id_ed25519.
        #[arg(short, long)]
        identity: Option<PathBuf>,
        /// Machine ID from the browser. Optional with one local SSH session.
        id: Option<String>,
        #[arg(trailing_var_arg = true, allow_hyphen_values = true)]
        command: Vec<String>,
    },
}

#[tokio::main]
async fn main() -> Result<ExitCode> {
    match Cli::parse().command.unwrap_or(Commands::Run {
        port: 8624,
        origin: None,
        client_ip_header: None,
    }) {
        Commands::Licenses => {
            use std::io::Write;
            if let Err(e) = std::io::stdout().write_all(include_bytes!("../ui/dist/licenses.txt"))
                && e.kind() != std::io::ErrorKind::BrokenPipe
            {
                return Err(e.into());
            }
            Ok(ExitCode::SUCCESS)
        }
        Commands::Run {
            port,
            origin,
            client_ip_header,
        } => {
            // Railway's public edge overwrites X-Real-IP on every request.
            let client_ip_header = client_ip_header
                .or_else(|| std::env::var_os("RAILWAY_ENVIRONMENT_ID").map(|_| "x-real-ip".into()));
            let origin = origin.or_else(|| {
                std::env::var("RAILWAY_PUBLIC_DOMAIN")
                    .ok()
                    .map(|s| format!("https://{s}"))
            });
            ensure!(
                origin.is_some() || std::env::var_os("RAILWAY_ENVIRONMENT_ID").is_none(),
                "Generate a Railway domain or set SPARKVM_ORIGIN"
            );
            server::serve(port, origin, client_ip_header).await?;
            Ok(ExitCode::SUCCESS)
        }
        Commands::Ssh {
            server,
            identity,
            id,
            command,
        } => {
            let default = match id.as_deref() {
                None | Some("local") => "http://127.0.0.1:8624",
                _ => "https://sparkvm.up.railway.app",
            };
            client::ssh(
                server.unwrap_or_else(|| default.into()),
                identity,
                id,
                command,
            )
            .await
        }
    }
}
