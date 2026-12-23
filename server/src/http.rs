use crate::{App, db, now, wire, ws};
use axum::{
    Json, Router,
    extract::{ConnectInfo, FromRequestParts, Query, Request, State},
    http::{HeaderMap, StatusCode, header},
    middleware::{self, Next},
    response::{IntoResponse, Response},
    routing::{get, post},
};
use base64::{Engine, engine::general_purpose::URL_SAFE_NO_PAD as B64};
use hmac::{Hmac, Mac};
use serde_json::{Value, json};
use sha2::Sha256;
use std::{collections::HashMap, env, net::SocketAddr, sync::Mutex};
use subtle::ConstantTimeEq;
use tower_http::cors::CorsLayer;

const YEAR: i64 = 365 * 86400;

// k=1 只影响线路上的字段名。旧网页、运维检查和脚本继续使用完整字段。
#[derive(Clone, Copy)]
struct Format {
    compact: bool,
}

impl<S: Send + Sync> FromRequestParts<S> for Format {
    type Rejection = std::convert::Infallible;
    async fn from_request_parts(
        parts: &mut axum::http::request::Parts,
        _: &S,
    ) -> Result<Self, Self::Rejection> {
        let compact = parts
            .uri
            .query()
            .is_some_and(|q| q.split('&').any(|p| p == "k=1"));
        Ok(Self { compact })
    }
}

impl Format {
    fn json(self, value: Value) -> Response {
        if self.compact {
            Json(wire::Short(&value)).into_response()
        } else {
            Json(value).into_response()
        }
    }

    fn body(self, data: Value) -> Value {
        if self.compact {
            wire::expand(data)
        } else {
            data
        }
    }

    fn key(self, name: &str) -> &str {
        if self.compact { wire::key(name) } else { name }
    }

    fn error(self, error: impl std::fmt::Display) -> Response {
        eprintln!("[api] {error:#}");
        (
            StatusCode::INTERNAL_SERVER_ERROR,
            self.json(json!({"ok":false,"msg":"服务器内部错误"})),
        )
            .into_response()
    }
}

#[derive(Default)]
struct Gate {
    challenges: HashMap<String, i64>,
    attempts: HashMap<String, (i64, u8)>,
    last_cleanup: i64,
}
impl Gate {
    fn challenge(&mut self) -> Value {
        let time = now();
        if time - self.last_cleanup >= 30000 || self.challenges.len() >= 50000 {
            self.challenges.retain(|_, t| time - *t <= 120000);
            self.attempts.retain(|_, (t, _)| time - *t <= 600000);
            self.last_cleanup = time;
        }
        if self.challenges.len() >= 50000 {
            let oldest = self
                .challenges
                .iter()
                .min_by_key(|(_, t)| **t)
                .unwrap()
                .0
                .clone();
            self.challenges.remove(&oldest);
        }
        let id = format!("{:032x}", rand::random::<u128>());
        self.challenges.insert(id.clone(), time);
        json!({"id":id,"issuedAt":time})
    }
}
pub struct Auth {
    key: Hmac<Sha256>,
    password: String,
    gate: Mutex<Gate>,
}
impl Auth {
    pub fn new() -> Self {
        let secret = env::var("AUTH_SECRET")
            .ok()
            .filter(|v| !v.trim().is_empty() && v != "sandaha-dev-secret")
            .unwrap_or_else(|| {
                eprintln!("AUTH_SECRET 未配置，重启后登录和门禁 Cookie 将失效");
                B64.encode(rand::random::<[u8; 32]>())
            });
        Self {
            key: Hmac::new_from_slice(secret.as_bytes()).unwrap(),
            password: env::var("GATE_PASSWORD").unwrap_or_else(|_| "9527666".into()),
            gate: Mutex::default(),
        }
    }
    pub fn issue(&self, uid: Option<i64>) -> String {
        let exp = now() + YEAR * 1000;
        let payload = match uid {
            Some(id) => format!("{id}.{exp}"),
            None => format!("gate.{exp}.{}", B64.encode(rand::random::<[u8; 6]>())),
        };
        let mut mac = self.key.clone();
        mac.update(payload.as_bytes());
        B64.encode(format!(
            "{payload}.{}",
            B64.encode(mac.finalize().into_bytes())
        ))
    }
    fn subject(&self, token: &str) -> Option<String> {
        let raw = String::from_utf8(B64.decode(token).ok()?).ok()?;
        let (payload, sig) = raw.rsplit_once('.')?;
        let mut mac = self.key.clone();
        mac.update(payload.as_bytes());
        mac.verify_slice(&B64.decode(sig).ok()?).ok()?;
        let mut parts = payload.split('.');
        let sub = parts.next()?;
        (parts.next()?.parse::<i64>().ok()? >= now()).then(|| sub.to_owned())
    }
    fn passed(&self, h: &HeaderMap) -> bool {
        self.subject(cookie(h, "sd_gate")).as_deref() == Some("gate")
    }
    fn verify(&self, ip: String, data: &Value) -> Result<(), Value> {
        let mut gate = self.gate.lock().unwrap();
        let time = now();
        let (last, mut fails) = gate.attempts.get(&ip).copied().unwrap_or_default();
        if fails >= 10 && time - last < 300000 {
            let wait = (last + 300000 - time + 999) / 1000;
            return Err(json!({"ok":false,"msg":format!("尝试过于频繁，请 {wait} 秒后再试")}));
        }
        if time - last > 600000 || fails >= 10 {
            fails = 0;
        }
        let issued = gate
            .challenges
            .remove(data["challengeId"].as_str().unwrap_or(""));
        let Some(t) = issued.filter(|&t| time - t <= 120000) else {
            return Err(
                json!({"ok":false,"msg":"验证已过期，请重新确认真人","challenge":gate.challenge()}),
            );
        };
        let human = data["clicked"] == true
            && (30..=15000).contains(&data["pressMs"].as_i64().unwrap_or(0))
            && (200..=600000).contains(&data["elapsedMs"].as_i64().unwrap_or(0))
            && time - t >= 150;
        if human
            && bool::from(
                data["password"]
                    .as_str()
                    .unwrap_or("")
                    .as_bytes()
                    .ct_eq(self.password.as_bytes()),
            )
        {
            gate.attempts.remove(&ip);
            return Ok(());
        }
        fails += 1;
        if gate.attempts.len() >= 20000 {
            let oldest = gate
                .attempts
                .iter()
                .min_by_key(|(_, v)| v.0)
                .unwrap()
                .0
                .clone();
            gate.attempts.remove(&oldest);
        }
        gate.attempts.insert(ip, (time, fails));
        let msg = if !human {
            "请先点击“确认真人”后再提交"
        } else if fails >= 10 {
            "密码错误次数过多，请 5 分钟后再试"
        } else {
            "访问密码错误"
        };
        Err(json!({"ok":false,"msg":msg,"challenge":gate.challenge()}))
    }
}
pub fn cookie<'a>(h: &'a HeaderMap, name: &str) -> &'a str {
    h.get_all(header::COOKIE)
        .iter()
        .filter_map(|v| v.to_str().ok())
        .flat_map(|v| v.split(';'))
        .find_map(|p| {
            let (k, v) = p.trim().split_once('=')?;
            (k == name).then_some(v)
        })
        .unwrap_or("")
}
fn set_cookie(name: &str, token: &str, data: Response) -> Response {
    let age = if token.is_empty() { 0 } else { YEAR };
    (
        [(
            header::SET_COOKIE,
            format!("{name}={token}; Path=/; Max-Age={age}; HttpOnly; SameSite=Lax"),
        )],
        data,
    )
        .into_response()
}
pub async fn authenticated(app: &App, token: &str) -> anyhow::Result<Option<db::User>> {
    let Some(uid) = app
        .auth
        .subject(token)
        .and_then(|s| s.parse::<i64>().ok())
        .filter(|&i| i > 0)
    else {
        return Ok(None);
    };
    db::user(&app.pool, uid).await
}
async fn gate(State(app): State<App>, fmt: Format, req: Request, next: Next) -> Response {
    if app.auth.passed(req.headers()) {
        next.run(req).await
    } else {
        (
            StatusCode::FORBIDDEN,
            fmt.json(json!({"ok":false,"code":40301,"msg":"请先输入访问密码"})),
        )
            .into_response()
    }
}
async fn status(State(app): State<App>, h: HeaderMap, fmt: Format) -> Response {
    fmt.json(if app.auth.passed(&h) {
        json!({"ok":true,"passed":true})
    } else {
        json!({"ok":true,"passed":false,"challenge":app.auth.gate.lock().unwrap().challenge()})
    })
}
async fn verify(
    State(app): State<App>,
    ConnectInfo(addr): ConnectInfo<SocketAddr>,
    h: HeaderMap,
    fmt: Format,
    Json(d): Json<Value>,
) -> Response {
    let mut ip = addr.ip().to_string();
    if addr.ip().is_loopback()
        && let Some(forwarded) = h.get("x-forwarded-for").and_then(|v| v.to_str().ok())
        && let Some(last) = forwarded.rsplit(',').map(str::trim).find(|s| !s.is_empty())
    {
        ip = last.into();
    }
    match app.auth.verify(ip, &fmt.body(d)) {
        Ok(()) => set_cookie(
            "sd_gate",
            &app.auth.issue(None),
            fmt.json(json!({"ok":true,"passed":true})),
        ),
        Err(v) => (StatusCode::UNAUTHORIZED, fmt.json(v)).into_response(),
    }
}
async fn login(
    State(app): State<App>,
    fmt: Format,
    Json(d): Json<Value>,
) -> Result<Response, Response> {
    let d = fmt.body(d);
    let name = d["username"].as_str().unwrap_or("").trim();
    if name.is_empty() || name.encode_utf16().count() > 64 {
        let msg = if name.is_empty() {
            "请输入用户名"
        } else {
            "用户名最多 64 个字符"
        };
        return Ok((
            StatusCode::BAD_REQUEST,
            fmt.json(json!({"ok":false,"msg":msg})),
        )
            .into_response());
    }
    let u = db::login(&app.pool, name).await.map_err(|e| fmt.error(e))?;
    let token = app.auth.issue(Some(u.id));
    Ok(set_cookie(
        "sd_token",
        &token,
        fmt.json(json!({"ok":true,"token":token,"user":u})),
    ))
}
async fn me(State(app): State<App>, h: HeaderMap, fmt: Format) -> Result<Response, Response> {
    let token = cookie(&h, "sd_token");
    Ok(fmt.json(
        match authenticated(&app, token).await.map_err(|e| fmt.error(e))? {
            Some(u) => json!({"ok":true,"authenticated":true,"token":token,"user":u}),
            None => json!({"ok":true,"authenticated":false}),
        },
    ))
}
async fn scores(State(app): State<App>, h: HeaderMap, fmt: Format) -> Result<Response, Response> {
    let Some(u) = authenticated(&app, cookie(&h, "sd_token"))
        .await
        .map_err(|e| fmt.error(e))?
    else {
        return Ok((
            StatusCode::UNAUTHORIZED,
            fmt.json(json!({"ok":false,"msg":"请先登录"})),
        )
            .into_response());
    };
    Ok(fmt.json(
        db::scores(&app.pool, u.id)
            .await
            .map_err(|e| fmt.error(e))?,
    ))
}
async fn profiles(State(app): State<App>, fmt: Format) -> Result<Response, Response> {
    let rows = app
        .pool
        .get()
        .await
        .map_err(|e| fmt.error(e))?
        .query(
            "SELECT profile_id,name,json_body::text,version FROM t_rule_profile WHERE status=1",
            &[],
        )
        .await
        .map_err(|e| fmt.error(e))?;
    Ok(fmt.json(Value::Array(rows.iter().map(|r|json!({"profileId":r.get::<_,&str>(0),"name":r.get::<_,&str>(1),"jsonBody":r.get::<_,&str>(2),"version":r.get::<_,i32>(3)})).collect())))
}
struct RoomList {
    format: Format,
    rooms: Vec<std::sync::Arc<Value>>,
}
// 直接序列化大厅缓存的房间摘要，两种格式都不复制座位列表。
impl serde::Serialize for RoomList {
    fn serialize<S: serde::Serializer>(&self, serializer: S) -> Result<S::Ok, S::Error> {
        use serde::ser::SerializeMap;
        let mut map = serializer.serialize_map(Some(3))?;
        map.serialize_entry(self.format.key("ok"), &true)?;
        if self.format.compact {
            let rooms: Vec<_> = self.rooms.iter().map(|v| wire::Short(v)).collect();
            map.serialize_entry(wire::key("rooms"), &rooms)?;
        } else {
            map.serialize_entry("rooms", &self.rooms)?;
        }
        map.serialize_entry(self.format.key("ts"), &now())?;
        map.end()
    }
}
async fn rooms(
    State(app): State<App>,
    fmt: Format,
    Query(q): Query<HashMap<String, String>>,
) -> Json<RoomList> {
    let kw = q
        .get(fmt.key("keyword"))
        .map_or("", String::as_str)
        .trim()
        .to_lowercase();
    let kind = q.get(fmt.key("gameType")).map_or("sandaha", String::as_str);
    let rooms = app.hub.list(kind, &kw);
    Json(RoomList { format: fmt, rooms })
}
pub fn routes(app: App) -> Router {
    Router::new()
        .route("/ws",get(ws::upgrade))
        .route("/api/v1/auth/login",post(login))
        .route("/api/v1/auth/me",get(me))
        .route("/api/v1/auth/logout",post(|fmt: Format|async move{set_cookie("sd_token","",fmt.json(json!({"ok":true})))}))
        .route("/api/v1/health",get(|State(app):State<App>,fmt: Format|async move{fmt.json(app.hub.health(&app.pool))}))
        .route("/api/v1/rule-profiles",get(profiles))
        .route("/api/v1/config/client",get(|fmt: Format|async move{fmt.json(json!({"minVersion":"0.1.0","notice":"欢迎体验三打哈 · 湖湘夜色牌桌","serverTs":now()}))}))
        .route("/api/v1/users/me/room-scores",get(scores))
        .route("/api/v1/rooms",get(rooms))
        .route_layer(middleware::from_fn_with_state(app.clone(),gate))
        .route("/api/v1/gate/status",get(status)).route("/api/v1/gate/verify",post(verify))
        .layer(CorsLayer::permissive()).with_state(app)
}
