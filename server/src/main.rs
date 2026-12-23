mod cards;
mod db;
mod game;
mod http;
mod paohuzi;
mod room;
#[cfg(test)]
mod rules_bench;
#[cfg(test)]
mod tests;
mod wire;
mod ws;
use axum::serve::ListenerExt;
use std::{env, net::SocketAddr, sync::Arc};

struct Server {
    pool: deadpool_postgres::Pool,
    hub: ws::Hub,
    auth: http::Auth,
}
type App = Arc<Server>;

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_millis() as i64
}

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    let address = env::var("SERVER_ADDRESS").unwrap_or_else(|_| "127.0.0.1".into());
    let port = env::var("SERVER_PORT")
        .unwrap_or_else(|_| "8090".into())
        .parse::<u16>()?;
    let pool = db::init().await?;
    let rooms = db::recover(&pool).await?;
    let recovered = rooms.len();
    let app = Arc::new(Server {
        pool,
        hub: ws::Hub::load(rooms),
        auth: http::Auth::new(),
    });
    let listener = tokio::net::TcpListener::bind((address.as_str(), port)).await?;
    tokio::spawn(ws::timers(app.clone()));
    println!(
        "[recovery] ready, recoveredRooms={recovered}, listening={}",
        listener.local_addr()?
    );
    axum::serve(
        listener.tap_io(|stream| {
            if let Err(error) = stream.set_nodelay(true) {
                eprintln!("[tcp] TCP_NODELAY: {error}");
            }
        }),
        http::routes(app).into_make_service_with_connect_info::<SocketAddr>(),
    )
    .await?;
    Ok(())
}
