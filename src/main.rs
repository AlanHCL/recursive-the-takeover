//! Authoritative game server: browsers send intents over a WebSocket, the server applies the rules.
mod game;

use axum::{extract::{ws::{Message, WebSocket, WebSocketUpgrade}, State}, http::{header, HeaderMap, StatusCode}, middleware::map_response, response::{IntoResponse, Response}, routing::get, Router};
use futures_util::{SinkExt, StreamExt};
use game::{Action, Game, Phase, Target, ACTIONS, LINKS, TOP};
use serde::Deserialize;
use serde_json::{json, Value};
use std::{collections::HashMap, sync::{Arc, Mutex}, time::{Duration, Instant}};
use tokio::sync::broadcast;
use tower_http::services::ServeDir;

/// One game and the people in it.
#[derive(Default)]
struct Room { seats: [Option<String>; game::N], game: Option<Game>, connected: usize, empty_since: Option<Instant>, next_bid: Option<Instant>,
    people: HashMap<String, Person>,
    /// Since when the game has been waiting for each seat to move or bid.
    waiting: [Option<Instant>; game::N],
    /// The seats that can be kicked, as last sent out.
    kickable: [bool; game::N] }

/// Someone in a game, perhaps in several tabs. Kept after they leave only while they hold a seat.
struct Person { tabs: usize, active: Instant, left: Option<Instant> }

/// How long someone must be gone, or keep the game waiting without a sign of life, before the others can kick them.
fn away_limit() -> Duration {
    static LIMIT: std::sync::OnceLock<Duration> = std::sync::OnceLock::new();
    *LIMIT.get_or_init(|| Duration::from_secs(std::env::var("AWAY_S").ok().and_then(|v| v.parse().ok()).unwrap_or(60)))
}

/// Games by invite code. Memory is bounded: empty games expire and the count is capped.
type Rooms = HashMap<String, Room>;
const MAX_ROOMS: usize = 500;
const EMPTY_LIFETIME: Duration = Duration::from_secs(60 * 60);

fn join(rooms: &mut Rooms, code: &str) -> bool {
    if !rooms.contains_key(code) && rooms.len() >= MAX_ROOMS {
        // Make space by dropping the game that has been empty longest.
        let stale = rooms.iter().filter(|(_, r)| r.connected == 0).min_by_key(|(_, r)| r.empty_since).map(|(k, _)| k.clone());
        match stale { Some(k) => { rooms.remove(&k); } None => return false }
    }
    let room = rooms.entry(code.into()).or_default();
    room.connected += 1;
    room.empty_since = None;
    true
}

fn leave(rooms: &mut Rooms, code: &str) {
    if let Some(room) = rooms.get_mut(code) {
        room.connected = room.connected.saturating_sub(1);
        if room.connected == 0 { room.empty_since = Some(Instant::now()); }
    }
}

#[derive(Clone)]
struct App { rooms: Arc<Mutex<Rooms>>, changed: broadcast::Sender<()> }

#[derive(Deserialize)]
#[serde(tag = "type", rename_all = "lowercase")]
enum Msg {
    Hello { token: String, room: String },
    Claim { seat: usize },
    Release { seat: usize },
    Start,
    Act { action: Action, target: Target },
    End,
    Bid { seat: usize, bid: i32 },
    Reset,
    Kick { seat: usize },
    /// The player is moving the pointer or typing: thinking, not gone.
    Active,
}

impl Room {
    fn mine(&self, token: &str, seat: usize) -> bool { self.seats.get(seat).is_some_and(|s| s.as_deref() == Some(token)) }

    fn arrive(&mut self, token: &str) {
        let p = self.people.entry(token.into()).or_insert(Person { tabs: 0, active: Instant::now(), left: None });
        (p.tabs, p.active, p.left) = (p.tabs + 1, Instant::now(), None);
    }

    fn depart(&mut self, token: &str) {
        let Some(p) = self.people.get_mut(token) else { return };
        p.tabs = p.tabs.saturating_sub(1);
        if p.tabs == 0 { p.left = Some(Instant::now()); }
        let seats = &self.seats;
        self.people.retain(|t, p| p.tabs > 0 || seats.iter().any(|s| s.as_deref() == Some(t)));
    }

    fn person(&self, seat: usize) -> Option<&Person> { self.people.get(self.seats.get(seat)?.as_deref()?) }

    /// Gone for a minute, or a minute without a sign of life while the game waits for them.
    fn can_kick(&self, seat: usize) -> bool {
        let Some(p) = self.person(seat) else { return false };
        let long = |t: Instant| t.elapsed() >= away_limit();
        match p.left { Some(t) => long(t), None => long(p.active) && self.waiting[seat].is_some_and(long) }
    }

    /// Notes whom the game is waiting for. True if who can be kicked has changed.
    fn watch(&mut self) -> bool {
        for i in 0..game::N {
            let wanted = self.game.as_ref().is_some_and(|g| g.players[i].human && match &g.phase {
                Phase::Action => g.turn == i,
                Phase::Contain(c) => c.rivals.contains(&i) && !c.bids.contains_key(&i),
                _ => false,
            });
            self.waiting[i] = if wanted { self.waiting[i].or(Some(Instant::now())) } else { None };
        }
        let now = std::array::from_fn(|i| self.can_kick(i));
        std::mem::replace(&mut self.kickable, now) != now
    }

    fn apply(&mut self, token: &str, msg: Msg) {
        let seated = self.seats.iter().any(|s| s.as_deref() == Some(token));
        match msg {
            // Seats can be taken in the lobby, or from the AI while a game is running.
            Msg::Claim { seat } if seat < game::N && self.seats[seat].is_none() => {
                if self.game.as_mut().map_or(true, |g| g.set_human(seat, true)) { self.seats[seat] = Some(token.into()); }
            }
            Msg::Release { seat } if self.mine(token, seat) => {
                if self.game.as_mut().map_or(true, |g| g.set_human(seat, false)) { self.seats[seat] = None; }
            }
            // With nobody seated anyone may start, to watch four AI players.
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
            Msg::Bid { seat, bid } if self.mine(token, seat) => { if let Some(g) = &mut self.game { g.bid(seat, bid); } }
            Msg::Reset => { let all_ai = self.seats.iter().all(Option::is_none); if seated || all_ai { self.game = None; self.seats = Default::default(); } }
            // Only someone playing can kick, and never themselves. The seat is free again, so the player can come back to it.
            Msg::Kick { seat } if seated && !self.mine(token, seat) && self.can_kick(seat) => {
                if self.game.as_mut().map_or(true, |g| g.retire(seat)) { self.seats[seat] = None; self.kickable[seat] = false; }
            }
            _ => {}
        }
    }

    /// What one client may see. Cyber attack bids are never sent before they are all revealed.
    fn view(&self, token: &str) -> Value {
        let mine: Vec<usize> = (0..game::N).filter(|&i| self.mine(token, i)).collect();
        let taken: Vec<bool> = self.seats.iter().map(Option::is_some).collect();
        // For each seat: "left" once its player has gone, and "kick" once the others may hand it to the AI.
        let away: Vec<Option<&str>> = (0..game::N).map(|i| if self.kickable[i] { Some("kick") } else if self.person(i).is_some_and(|p| p.left.is_some()) { Some("left") } else { None }).collect();
        let Some(g) = &self.game else { return json!({"lobby": true, "away": away, "mine": mine, "taken": taken, "people": self.connected}) };
        let (phase, contain, winner) = match &g.phase {
            Phase::Action => ("action", Value::Null, None),
            Phase::Contain(c) => {
                let waiting: Vec<usize> = c.rivals.iter().copied().filter(|&i| g.players[i].human && !c.bids.contains_key(&i)).collect();
                ("contain", json!({"leader": c.leader, "waiting": waiting}), None)
            }
            // Bids still face down are not sent, only who made them.
            Phase::Reveal(r) => {
                let (up, down) = r.bids.split_at(r.shown);
                let mut waiting: Vec<usize> = down.iter().map(|b| b.0).collect();
                waiting.sort();
                ("reveal", json!({"leader": r.leader, "bids": up, "down": waiting, "total": r.total(), "steps": g.knocked_back(r.leader, r.total())}), None)
            }
            Phase::Over(w) => ("over", Value::Null, Some(*w)),
        };
        let mut options = vec![];
        if phase == "action" && mine.contains(&g.turn) {
            for a in ACTIONS {
                let targets: Vec<Value> = g.targets(a).into_iter().map(|t| { let (money, compute, talent) = g.cost(a); json!({"does": g.effect(a, &t), "target": t, "money": money, "compute": compute, "talent": talent}) }).collect();
                // What to print on the button, even when nothing can be targeted right now.
                let (money, compute, talent) = g.cost(a);
                options.push(json!({"action": a, "targets": targets, "why": g.blocked(a), "cost": {"money": money, "compute": compute, "talent": talent}}));
            }
        }
        json!({"lobby": false, "away": away, "mine": mine, "taken": taken, "people": self.connected, "phase": phase, "contain": contain, "winner": winner, "options": options,
            "round": g.round, "top": TOP, "turn": g.turn, "actions": g.actions, "tension": g.tension, "war": g.war,
            "income": (0..game::N).map(|i| g.income(i)).collect::<Vec<_>>(), "prices": (0..TOP).map(game::research_price).collect::<Vec<_>>(), "bonus": (0..=TOP).map(game::money_bonus).collect::<Vec<_>>(),
            "regions": g.regions, "players": g.players, "card": g.card, "productivity": g.productivity, "links": LINKS, "log": g.log})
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
    // Who this connection is, and which game it is in.
    let mut who: Option<(String, String)> = None;
    let mut sent = String::new();
    loop {
        tokio::select! {
            incoming = rx.next() => {
                let Some(Ok(message)) = incoming else { break };
                let Message::Text(text) = message else { continue };
                let Ok(msg) = serde_json::from_str::<Msg>(&text) else { continue };
                let mut rooms = app.rooms.lock().expect("room lock");
                match (msg, &who) {
                    (Msg::Hello { token, room }, None) if !token.is_empty() && valid_code(&room) => {
                        if !join(&mut rooms, &room) { break }
                        if let Some(r) = rooms.get_mut(&room) { r.arrive(&token); }
                        who = Some((token, room));
                    }
                    (Msg::Hello { .. }, _) => continue,
                    (msg, Some((token, code))) => if let Some(room) = rooms.get_mut(code) {
                        if let Some(p) = room.people.get_mut(token) { p.active = Instant::now(); }
                        if matches!(msg, Msg::Active) { continue }
                        room.apply(token, msg);
                    },
                    _ => continue,
                }
                let _ = app.changed.send(());
            }
            // A lagging client only needs the latest state, so missed notices are fine.
            r = changed.recv() => if matches!(r, Err(broadcast::error::RecvError::Closed)) { break },
        }
        if let Some((token, code)) = &who {
            let view = app.rooms.lock().expect("room lock").get(code).map(|r| r.view(token).to_string());
            // Changes in other people's games are not re-sent.
            if let Some(view) = view.filter(|v| *v != sent) {
                if tx.send(Message::Text(view.clone().into())).await.is_err() { break }
                sent = view;
            }
        }
    }
    if let Some((token, code)) = who {
        let mut rooms = app.rooms.lock().expect("room lock");
        if let Some(room) = rooms.get_mut(&code) { room.depart(&token); }
        leave(&mut rooms, &code);
        drop(rooms);
        let _ = app.changed.send(());
    }
}

fn valid_code(code: &str) -> bool { (4..=32).contains(&code.len()) && code.bytes().all(|b| b.is_ascii_alphanumeric()) }

/// Browsers may keep a copy but must ask whether it is still current, or after an update
/// they can run an old script on a new page. An unchanged file costs only a short "304" answer.
async fn always_check(mut response: Response) -> Response {
    response.headers_mut().insert(header::CACHE_CONTROL, header::HeaderValue::from_static("no-cache"));
    response
}

#[tokio::main]
async fn main() {
    let app = App { rooms: Default::default(), changed: broadcast::channel(64).0 };
    let pace = Duration::from_millis(std::env::var("AI_MS").ok().and_then(|v| v.parse().ok()).unwrap_or(700));
    let ai = app.clone();
    tokio::spawn(async move {
        loop {
            tokio::time::sleep(pace).await;
            let mut rooms = ai.rooms.lock().expect("room lock");
            rooms.retain(|_, r| r.empty_since.map_or(true, |t| t.elapsed() < EMPTY_LIFETIME));
            let mut moved = false;
            // Nobody watching means the game waits.
            for room in rooms.values_mut().filter(|r| r.connected > 0) {
                moved |= room.watch();
                let Some(g) = &mut room.game else { continue };
                // Bids turn over slower than the AI plays, and the total stays up longest.
                if let Phase::Reveal(r) = &g.phase {
                    let now = Instant::now();
                    let Some(due) = room.next_bid else { room.next_bid = Some(now + pace * 2); continue };
                    if now < due { continue }
                    room.next_bid = if r.shown == r.bids.len() { None } else { Some(now + pace * if r.shown + 1 == r.bids.len() { 6 } else { 2 }) };
                    g.reveal_step();
                    moved = true;
                    continue;
                }
                if matches!(g.phase, Phase::Action) && !g.players[g.turn].human { g.ai_step(); moved = true; }
            }
            if moved { let _ = ai.changed.send(()); }
        }
    });
    // Hosts such as Render set PORT and expect the server to listen on every interface.
    let addr = std::env::var("BIND")
        .or_else(|_| std::env::var("PORT").map(|port| format!("0.0.0.0:{port}")))
        .unwrap_or_else(|_| "127.0.0.1:8080".into());
    let web = std::env::var("WEB_DIR").unwrap_or_else(|_| concat!(env!("CARGO_MANIFEST_DIR"), "/web").into());
    let router = Router::new().route("/ws", get(upgrade)).fallback_service(ServeDir::new(web)).layer(map_response(always_check)).with_state(app);
    let listener = tokio::net::TcpListener::bind(&addr).await.expect("cannot bind; set BIND=host:port");
    println!("Recursive: The Takeover is running on http://{addr}");
    axum::serve(listener, router).await.expect("server failed");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn codes_separate_games_and_a_latecomer_can_take_an_ai_seat() {
        let mut rooms = Rooms::new();
        assert!(join(&mut rooms, "aaaa") && join(&mut rooms, "bbbb"));
        let a = rooms.get_mut("aaaa").unwrap();
        a.apply("ann", Msg::Claim { seat: 0 });
        a.apply("ann", Msg::Start);
        assert!(rooms["bbbb"].game.is_none(), "the other game is untouched");
        let a = rooms.get_mut("aaaa").unwrap();
        a.apply("bob", Msg::Claim { seat: 0 });
        assert!(!a.mine("bob", 0), "a taken seat stays taken");
        a.apply("bob", Msg::Claim { seat: 1 });
        assert!(a.mine("bob", 1) && a.game.as_ref().unwrap().players[1].human);
        a.apply("bob", Msg::Release { seat: 1 });
        assert!(!a.game.as_ref().unwrap().players[1].human);
    }

    const MINUTE: Duration = Duration::from_secs(61);
    fn two_players() -> Room {
        let mut r = Room::default();
        for (who, seat) in [("ann", 0), ("bob", 1)] { r.arrive(who); r.apply(who, Msg::Claim { seat }); }
        r.apply("ann", Msg::Start);
        // Ann first, so that the tests know whose turn it is.
        r.game = Some(Game::opened_by([true, true, false, false], 1, 0));
        r
    }

    #[test]
    fn someone_who_left_can_be_kicked_after_a_minute_and_come_back() {
        let mut r = two_players();
        r.depart("bob");
        r.apply("ann", Msg::Kick { seat: 1 });
        assert!(r.mine("bob", 1), "too soon");
        r.people.get_mut("bob").unwrap().left = Some(Instant::now() - MINUTE);
        assert!(r.watch(), "the others are told");
        assert_eq!(r.view("ann")["away"][1], "kick");
        r.arrive("cat");
        r.apply("cat", Msg::Kick { seat: 1 });
        assert!(r.mine("bob", 1), "someone only watching cannot kick");
        r.apply("ann", Msg::Kick { seat: 1 });
        assert!(r.seats[1].is_none() && !r.game.as_ref().unwrap().players[1].human, "the AI plays on");
        r.arrive("bob");
        r.apply("bob", Msg::Claim { seat: 1 });
        assert!(r.mine("bob", 1));
    }

    #[test]
    fn someone_still_here_is_only_kicked_for_keeping_the_game_waiting() {
        let mut r = two_players();
        let long_ago = Instant::now() - MINUTE;
        for p in r.people.values_mut() { p.active = long_ago; }
        r.watch();
        r.waiting[0] = Some(long_ago);
        assert!(!r.can_kick(1), "it is not Bob's turn");
        assert!(r.can_kick(0));
        r.apply("ann", Msg::Kick { seat: 0 });
        assert!(r.mine("ann", 0), "nobody kicks themselves");
        r.people.get_mut("ann").unwrap().active = Instant::now();
        assert!(!r.can_kick(0), "thinking, not gone");
        r.people.get_mut("ann").unwrap().active = long_ago;
        r.apply("bob", Msg::Kick { seat: 0 });
        assert!(r.seats[0].is_none());
    }

    #[test]
    fn kicking_someone_who_owes_a_bid_lets_the_cyber_attack_go_on() {
        let mut r = two_players();
        let g = r.game.as_mut().unwrap();
        (g.players[0].progress, g.players[0].compute, g.players[0].talent) = (9, 5, 5);
        r.apply("ann", Msg::Act { action: Action::Research, target: Target::None });
        assert!(matches!(r.game.as_ref().unwrap().phase, Phase::Contain(_)), "waiting for Bob");
        r.depart("bob");
        r.people.get_mut("bob").unwrap().left = Some(Instant::now() - MINUTE);
        r.apply("ann", Msg::Kick { seat: 1 });
        assert!(matches!(r.game.as_ref().unwrap().phase, Phase::Reveal(_)));
    }
}
