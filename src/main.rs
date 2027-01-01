//! Authoritative game server: browsers send intents over a WebSocket, the server applies the rules.
mod game;

use axum::{extract::{ws::{Message, WebSocket, WebSocketUpgrade}, State}, http::{header, HeaderMap, StatusCode}, response::IntoResponse, routing::get, Router};
use futures_util::{SinkExt, StreamExt};
use game::{Action, Game, Phase, Target, ACTIONS, LINKS, ROUNDS, TOP};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{sync::{Arc, Mutex}, time::Duration};
use tokio::sync::broadcast;
use tower_http::services::ServeDir;

#[derive(Default)]
struct Room { seats: [Option<String>; 6], game: Option<Game> }

#[derive(Clone)]
struct App { room: Arc<Mutex<Room>>, changed: broadcast::Sender<()> }

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Msg {
    Hello { token: String },
    Claim { seat: usize },
    Release { seat: usize },
    Start,
    Act { action: Action, target: Target },
    End,
    Vote { seat: usize, commit: bool },
    Reset,
}

impl Room {
    fn mine(&self, token: &str, seat: usize) -> bool { self.seats.get(seat).is_some_and(|s| s.as_deref() == Some(token)) }

    fn apply(&mut self, token: &str, msg: Msg) {
        let seated = self.seats.iter().any(|s| s.as_deref() == Some(token));
        match msg {
            Msg::Claim { seat } if self.game.is_none() && seat < 6 && self.seats[seat].is_none() => self.seats[seat] = Some(token.into()),
            Msg::Release { seat } if self.game.is_none() && self.mine(token, seat) => self.seats[seat] = None,
            // With nobody seated anyone may start, to watch six AI players.
            Msg::Start if self.game.is_none() && (seated || self.seats.iter().all(Option::is_none)) => {
                let humans = std::array::from_fn(|i| self.seats[i].is_some());
                self.game = Some(Game::new(humans, rand::random()));
            }
            Msg::Act { action, target } => {
                let turn = self.game.as_ref().map(|g| g.turn);
                if turn.is_some_and(|t| self.mine(token, t)) { if let Some(g) = &mut self.game { g.act(action, target); } }
            }
            Msg::End => {
                let turn = self.game.as_ref().map(|g| g.turn);
                if turn.is_some_and(|t| self.mine(token, t)) { if let Some(g) = &mut self.game { g.end_turn(); } }
            }
            Msg::Vote { seat, commit } if self.mine(token, seat) => { if let Some(g) = &mut self.game { g.vote(seat, commit); } }
            Msg::Reset => { let all_ai = self.seats.iter().all(Option::is_none); if seated || all_ai { *self = Room::default(); } }
            _ => {}
        }
    }

    /// What one client may see. Containment choices are never sent before they are all revealed.
    fn view(&self, token: &str) -> Value {
        let mine: Vec<usize> = (0..6).filter(|&i| self.mine(token, i)).collect();
        let taken: Vec<bool> = self.seats.iter().map(Option::is_some).collect();
        let Some(g) = &self.game else { return json!({"lobby": true, "mine": mine, "taken": taken}) };
        let (phase, contain, winner) = match &g.phase {
            Phase::Action => ("action", Value::Null, None),
            Phase::Contain(c) => {
                let waiting: Vec<usize> = c.rivals.iter().copied().filter(|&i| g.players[i].human && !c.choices.contains_key(&i)).collect();
                ("contain", json!({"leader": c.leader, "waiting": waiting}), None)
            }
            Phase::Over(w) => ("over", Value::Null, Some(*w)),
        };
        let mut options = vec![];
        if phase == "action" && mine.contains(&g.turn) {
            for a in ACTIONS {
                let targets: Vec<Value> = g.targets(a).into_iter().map(|t| { let (money, compute, talent) = g.cost(a, &t); json!({"target": t, "money": money, "compute": compute, "talent": talent}) }).collect();
                options.push(json!({"action": a, "targets": targets}));
            }
        }
        json!({"lobby": false, "mine": mine, "phase": phase, "contain": contain, "winner": winner, "options": options,
            "round": g.round, "rounds": ROUNDS, "top": TOP, "turn": g.turn, "actions": g.actions, "tension": g.tension, "war": g.war,
            "income": (0..6).map(|i| g.income(i)).collect::<Vec<_>>(), "prices": (0..TOP).map(game::research_price).collect::<Vec<_>>(),
            "regions": g.regions, "players": g.players, "links": LINKS, "log": g.log})
    }
}

async fn upgrade(ws: WebSocketUpgrade, headers: HeaderMap, State(app): State<App>) -> impl IntoResponse {
    // Refuse pages from other sites: browsers always send Origin on WebSocket requests.
    let header_str = |h| headers.get(h).and_then(|v: &axum::http::HeaderValue| v.to_str().ok());
    if let Some(origin) = header_str(header::ORIGIN) {
        if origin.split_once("://").map(|(_, host)| host) != header_str(header::HOST) { return StatusCode::FORBIDDEN.into_response(); }
    }
    ws.max_message_size(4096).on_upgrade(move |socket| client(socket, app)).into_response()
}

async fn client(socket: WebSocket, app: App) {
    let (mut tx, mut rx) = socket.split();
    let mut changed = app.changed.subscribe();
    let mut token: Option<String> = None;
    loop {
        tokio::select! {
            incoming = rx.next() => {
                let Some(Ok(message)) = incoming else { break };
                let Message::Text(text) = message else { continue };
                let Ok(msg) = serde_json::from_str::<Msg>(&text) else { continue };
                match (msg, &token) {
                    (Msg::Hello { token: t }, _) if !t.is_empty() => token = Some(t),
                    (msg, Some(t)) => app.room.lock().expect("room lock").apply(t, msg),
                    _ => continue,
                }
                let _ = app.changed.send(());
            }
            r = changed.recv() => if matches!(r, Err(broadcast::error::RecvError::Closed)) { break },
        }
        if let Some(t) = &token {
            let view = app.room.lock().expect("room lock").view(t).to_string();
            if tx.send(Message::Text(view.into())).await.is_err() { break }
        }
    }
}

#[tokio::main]
async fn main() {
    let app = App { room: Default::default(), changed: broadcast::channel(64).0 };
    let pace = Duration::from_millis(std::env::var("AI_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(700));
    let ai = app.clone();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(pace).await;
            let mut room = ai.room.lock().expect("room lock");
            let Some(g) = &mut room.game else { continue };
            if matches!(g.phase, Phase::Action) && !g.players[g.turn].human { g.ai_step(); let _ = ai.changed.send(()); }
        }
    });
    // Hosts such as Render set PORT and expect the server to listen on every interface.
    let addr = std::env::var("BIND")
        .or_else(|_| std::env::var("PORT").map(|port| format!("0.0.0.0:{port}")))
        .unwrap_or_else(|_| "127.0.0.1:8080".into());
    let web = std::env::var("WEB_DIR").unwrap_or_else(|_| concat!(env!("CARGO_MANIFEST_DIR"), "/web").into());
    let router = Router::new().route("/ws", get(upgrade)).fallback_service(ServeDir::new(web)).with_state(app);
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("cannot bind; set BIND=host:port");
    println!("Recursive: The Takeover is running on http://{addr}");
    axum::serve(listener, router).await.expect("server failed");
}
