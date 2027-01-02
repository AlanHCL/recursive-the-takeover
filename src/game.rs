//! Rules engine, following the draft rule book. No I/O.
use rand::{rngs::StdRng, Rng, SeedableRng};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;

pub const TOP: i32 = 10;
/// How many countries play.
pub const N: usize = 4;
/// The most a rival can bid in a cyber attack, and how many bid points it takes to knock one step off.
pub const BID_MAX: i32 = 12;
const PER_STEP: i32 = 4;
/// Money each bid point costs, on top of 1 compute and 1 talent.
const BID_MONEY: i32 = 2;
const PUSH: i32 = 1;
/// AI players expand until they hold this many regions, then research.
const GROW: usize = 4;
const NEUTRAL: i32 = 1;
const COOLING: i32 = 1;

/// id, name, map x, map y, supplies
const REGIONS: [(&str, &str, i32, i32, &str); 24] = [
    ("can", "Canada", 14, 10, "talent"), ("usw", "US West", 9, 25, "talent"), ("use", "US East", 21, 26, "market"),
    ("mex", "Mexico", 14, 40, "talent"), ("and", "Andes", 22, 56, "talent"), ("bra", "Brazil", 32, 62, "market"), ("arg", "Argentina", 28, 76, "market"),
    ("uk", "Britain", 43, 15, "talent"), ("nor", "Nordics", 54, 8, "energy"), ("weu", "West Europe", 47, 27, "market"),
    ("eeu", "East Europe", 57, 22, "talent"), ("naf", "North Africa", 47, 43, "market"), ("waf", "West Africa", 43, 57, "market"),
    ("saf", "Southern Africa", 54, 72, "energy"), ("gul", "Gulf", 60, 43, "energy"), ("rus", "Russia", 71, 11, "energy"),
    ("cas", "Central Asia", 68, 28, "talent"), ("ind", "India", 70, 46, "market"), ("chn", "China", 79, 30, "market"),
    ("kor", "Korea", 88, 23, "chips"), ("jpn", "Japan", 97, 28, "chips"), ("twn", "Taiwan", 89, 42, "chips"),
    ("sea", "Southeast Asia", 81, 54, "talent"), ("aus", "Australia", 91, 73, "talent"),
];
pub const LINKS: &str = "can-usw can-use usw-use usw-mex use-mex mex-and and-bra use-uk can-uk bra-waf uk-weu uk-nor nor-eeu weu-eeu weu-naf eeu-rus eeu-cas eeu-gul naf-waf naf-gul waf-saf saf-gul gul-cas gul-ind rus-cas rus-chn rus-kor cas-chn cas-ind ind-chn ind-sea chn-kor chn-twn chn-sea kor-jpn jpn-twn twn-sea sea-aus jpn-usw bra-arg";
/// country, home, colour
const SEATS: [(&str, &str, &str); N] = [
    ("America", "usw", "#4f8cff"), ("Europe", "weu", "#b57bff"), ("China", "chn", "#ff5d5d"),
    ("Brazil", "bra", "#f4d35e"),
];

#[derive(Clone, Copy, Debug, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Action { Invest, University, Fab, Market, Research, Trade, Fortify, StealChips, StealTalent, Sabotage, Push, Attack }
pub const ACTIONS: [Action; 12] = [Action::Invest, Action::University, Action::Fab, Action::Market, Action::Research, Action::Trade, Action::Fortify, Action::StealChips, Action::StealTalent, Action::Sabotage, Action::Push, Action::Attack];

/// A region id, a seat number, or nothing.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(untagged)]
pub enum Target { None, Seat(usize), Region(String) }

#[derive(Serialize)]
pub struct Region { pub id: &'static str, pub name: &'static str, pub x: i32, pub y: i32, pub kind: &'static str, pub owner: Option<usize>, pub dep: [i32; N], pub stability: i32, pub universities: i32, pub fabs: i32, pub markets: i32, pub fortified: i32 }

#[derive(Serialize)]
pub struct Player { pub country: &'static str, pub home: &'static str, pub color: &'static str, pub human: bool, pub progress: i32, pub money: i32, pub compute: i32, pub talent: i32, pub out: bool }

impl Player {
    pub fn label(&self) -> &'static str { self.country }
}

/// The card drawn at the end of a round: what the event changed, and apart from that who caught up.
#[derive(Serialize)]
pub struct Card { pub round: u32, pub title: &'static str, pub changes: Vec<Change>, pub copied: Vec<usize> }
/// `what` is "step", "money", "compute" or empty.
#[derive(Serialize)]
pub struct Change { pub seat: Option<usize>, pub what: &'static str, pub text: String }

pub struct Contain { pub leader: usize, pub rivals: Vec<usize>, pub bids: BTreeMap<usize, i32> }

/// All the bids are in, and are turned over one at a time, lowest first. A bid is paid as it is shown.
pub struct Reveal { pub leader: usize, pub bids: Vec<(usize, i32)>, pub shown: usize }
impl Reveal {
    /// The bids so far, added up. Those still face down are not counted.
    pub fn total(&self) -> i32 { self.bids[..self.shown].iter().map(|b| b.1).sum() }
}

pub enum Phase { Action, Contain(Contain), Reveal(Reveal), Over(usize) }

pub struct Game {
    pub regions: Vec<Region>,
    pub players: Vec<Player>,
    pub round: u32,
    pub turn: usize,
    pub actions: u32,
    researched: u32,
    attacked: bool,
    pub tension: i32,
    pub war: bool,
    /// Whether an attack has taken a region this round: a war goes on while they do.
    taken: bool,
    pub phase: Phase,
    pub log: Vec<String>,
    pub card: Option<Card>,
    /// Extra money every built Market pays a turn: one for each Productivity increase drawn so far.
    pub productivity: i32,
    pub triggered: u32,
    rng: StdRng,
}

/// money, compute, talent
type Cost = (i32, i32, i32);

/// Compute and talent (each) needed for the next step: 1 for steps 1-2, then 1 more every second step, up to 5 for steps 9-10.
pub fn research_price(progress: i32) -> i32 { PRICES[(progress.clamp(0, TOP - 1)) as usize] }
const PRICES: [i32; 10] = [1, 1, 2, 2, 3, 3, 4, 4, 5, 5];
/// Extra money each turn for being high on the track: 1 at steps 5-6, 2 at 7-8, 3 at 9-10.
pub fn money_bonus(progress: i32) -> i32 { if progress > 4 { (progress - 3) / 2 } else { 0 } }
/// The most loyalty Protect can raise a region to.
const LOYALTY_MAX: i32 = 8;
/// Talent that buys 1 compute.
const TRADE: i32 = 3;
const CHIP_COMPUTE: i32 = 2;
/// Money for a building, and how many buildings of any kind a region can hold.
const BUILD_COST: i32 = 5;
const BUILD_MAX: i32 = 1;
/// An AI stops building for a resource once it produces this much a turn.
const ENOUGH: i32 = 6;
/// Below this money income an AI takes any free market region beside it first.
const WANTS_INCOME: i32 = 5;
/// With this much money or less in the bank, and no Market, an AI ends its turn to save.
const POOR: i32 = 2;
/// An AI at war goes all out against a rival holding this many regions or fewer.
const WEAK: usize = 3;

impl Game {
    pub fn new(humans: [bool; N], seed: u64) -> Game {
        let regions = REGIONS.iter().map(|&(id, name, x, y, kind)| Region { id, name, x, y, kind, owner: None, dep: [0; N], stability: 3, universities: 0, fabs: 0, markets: 0, fortified: 0 }).collect();
        let players = SEATS.iter().enumerate().map(|(i, &(country, home, color))| Player {
            country, home, color, human: humans[i], progress: 0, money: 1, compute: 1, talent: 1, out: false,
        }).collect();
        let mut g = Game { regions, players, round: 1, turn: 0, actions: 3, researched: 0, attacked: false, tension: 0, war: false, taken: false, phase: Phase::Action, log: vec![], card: None, productivity: 0, triggered: 0, rng: StdRng::seed_from_u64(seed) };
        for i in 0..N { let r = g.idx(g.players[i].home); g.regions[r].owner = Some(i); }
        g.refresh();
        g.say("Round 1.");
        g.start_turn();
        g
    }

    fn say(&mut self, m: impl Into<String>) { self.log.insert(0, m.into()); self.log.truncate(200); }
    fn idx(&self, id: &str) -> usize { self.regions.iter().position(|r| r.id == id).expect("known region") }
    fn region(&self, id: &str) -> &Region { &self.regions[self.idx(id)] }
    pub fn owned(&self, i: usize) -> usize { self.regions.iter().filter(|r| r.owner == Some(i)).count() }
    fn name(&self, i: usize) -> &'static str { self.players[i].label() }
    fn d6(&mut self) -> u32 { self.rng.random_range(1..=6) }
    fn d12(&mut self) -> u32 { self.rng.random_range(1..=12) }

    fn refresh(&mut self) {
        for r in &mut self.regions {
            r.stability = match r.owner { None => NEUTRAL, Some(o) if self.players[o].home == r.id => 5, Some(_) => 4 } + r.fortified;
        }
    }

    fn near(&self, i: usize, r: &Region) -> bool {
        r.owner == Some(i) || LINKS.split(' ').filter_map(|l| l.split_once('-')).any(|(a, b)| {
            (a == r.id && self.region(b).owner == Some(i)) || (b == r.id && self.region(a).owner == Some(i))
        })
    }

    pub fn cost(&self, a: Action) -> Cost {
        match a {
            Action::Invest => (1, 1, 0),
            Action::University | Action::Fab | Action::Market => (BUILD_COST, 0, 0),
            Action::Research => { let n = research_price(self.players[self.turn].progress); (0, n, n) }
            Action::Trade => (0, 0, TRADE),
            Action::Fortify => (1, 0, 0),
            Action::StealChips | Action::StealTalent => (2, 0, 0),
            Action::Sabotage => (3, 0, 1),
            Action::Push => (1, 0, 0),
            Action::Attack => (2, 0, 1),
        }
    }

    /// Legal, affordable targets for the current seat.
    pub fn targets(&self, a: Action) -> Vec<Target> {
        let (m, c, t) = self.cost(a);
        let p = &self.players[self.turn];
        if p.money >= m && p.compute >= c && p.talent >= t { self.legal(a) } else { vec![] }
    }

    /// Why an action cannot be taken now, for the button. None if it can.
    pub fn blocked(&self, a: Action) -> Option<String> {
        if self.legal(a).is_empty() {
            return Some(match a {
                Action::Invest => "No region in reach",
                Action::University | Action::Fab | Action::Market => "No region has room",
                Action::Research => "Twice a turn at most",
                Action::Trade => "Not now",
                Action::Fortify => "All at the most, 8",
                Action::StealChips => "No rival has chips",
                Action::StealTalent => "No rival has talent",
                Action::Sabotage => "No rival has a step",
                Action::Push => "Not during a war",
                Action::Attack => if self.war { "No region in reach" } else { "Only in a war" },
            }.into());
        }
        let (m, c, t) = self.cost(a);
        let p = &self.players[self.turn];
        let short: Vec<String> = [(m - p.money, "money"), (c - p.compute, if c - p.compute == 1 { "chip" } else { "chips" }), (t - p.talent, "talent")]
            .iter().filter(|(n, _)| *n > 0).map(|(n, what)| format!("{n} more {what}")).collect();
        if short.is_empty() { None } else { Some(format!("Need {}", short.join(", "))) }
    }

    /// What a legal action would do, in a few words, for the player to read before choosing it.
    pub fn effect(&self, a: Action, t: &Target) -> String {
        let me = self.turn;
        let taking = |r: &Region| match r.owner {
            Some(o) if self.owned(o) == 1 => format!("Takes it, {} is out", self.name(o)),
            Some(o) => format!("Takes it from {}", self.name(o)),
            None => "Takes it".into(),
        };
        match (a, t) {
            (Action::Invest, Target::Region(id)) => {
                let r = self.region(id);
                // Each invest adds 2 points, and the points must go above the loyalty.
                let after = (r.stability + 1 - r.dep[me] - 2 + 1).max(0) / 2;
                if after == 0 { taking(r) } else { format!("Then {after} more to take it") }
            }
            (Action::Attack, Target::Region(id)) => taking(self.region(id)),
            (Action::University, _) => "+1 talent a turn".into(),
            (Action::Fab, _) => "+1 chip a turn".into(),
            (Action::Market, _) => format!("+{} money a turn", 1 + self.productivity),
            (Action::Research, _) => format!("To step {}", self.players[me].progress + 1),
            (Action::Trade, _) => "+1 chip".into(),
            (Action::Fortify, Target::Region(id)) => { let n = self.region(id).stability; format!("Loyalty {n} → {}", n + 1) }
            (Action::StealChips, Target::Seat(j)) => { let n = self.players[*j].compute.min(2); format!("+{n} chip{}", if n == 1 { "" } else { "s" }) }
            (Action::StealTalent, Target::Seat(j)) => format!("+{} talent", self.players[*j].talent.min(2)),
            (Action::Sabotage, Target::Seat(j)) => { let n = self.players[*j].progress; format!("Step {n} → {}", n - 1) }
            (Action::Push, _) => if self.tension + PUSH >= 10 { "Brings war".into() } else { format!("{} → {}", self.tension, self.tension + PUSH) },
            _ => String::new(),
        }
    }

    /// Targets the rules allow the current seat, whether or not it can pay.
    fn legal(&self, a: Action) -> Vec<Target> {
        let me = self.turn;
        let p = &self.players[me];
        let rivals = || (0..N).filter(move |&j| j != me && !self.players[j].out);
        let ids = |f: &dyn Fn(&Region) -> bool| self.regions.iter().filter(|r| f(r)).map(|r| Target::Region(r.id.into())).collect::<Vec<_>>();
        match a {
            Action::Invest => ids(&|r| self.near(me, r) && r.owner != Some(me)),
            Action::University | Action::Fab | Action::Market => ids(&|r| r.owner == Some(me) && r.universities + r.fabs + r.markets < BUILD_MAX),
            Action::Research => if self.researched < 2 && p.progress < TOP { vec![Target::None] } else { vec![] },
            Action::Trade => vec![Target::None],
            Action::Fortify => ids(&|r| r.owner == Some(me) && r.stability < LOYALTY_MAX),
            Action::StealChips => rivals().filter(|&j| self.players[j].compute > 0).map(Target::Seat).collect(),
            Action::StealTalent => rivals().filter(|&j| self.players[j].talent > 0).map(Target::Seat).collect(),
            Action::Sabotage => rivals().filter(|&j| self.players[j].progress > 0).map(Target::Seat).collect(),
            Action::Push => if self.war { vec![] } else { vec![Target::None] },
            Action::Attack => if self.war { ids(&|r| r.owner != Some(me) && self.near(me, r)) } else { vec![] },
        }
    }

    fn take(&mut self, r: usize, i: usize) {
        let old = self.regions[r].owner;
        self.regions[r].owner = Some(i);
        self.regions[r].dep = [0; N];
        self.regions[r].fortified = 0;
        self.say(format!("{} takes {}.", self.name(i), self.regions[r].name));
        if let Some(o) = old {
            if o != i && self.owned(o) == 0 {
                self.players[o].out = true;
                self.say(format!("{} has no territory and is eliminated.", self.name(o)));
            }
        }
    }

    pub fn act(&mut self, a: Action, t: Target) -> bool {
        if !matches!(self.phase, Phase::Action) || !self.targets(a).contains(&t) { return false; }
        let me = self.turn;
        let (m, c, tl) = self.cost(a);
        let p = &mut self.players[me];
        p.money -= m; p.compute -= c; p.talent -= tl;
        self.actions -= 1;
        let who = self.name(me);
        match (a, t) {
            (Action::Invest, Target::Region(id)) => {
                let r = self.idx(&id);
                self.regions[r].dep[me] += 2;
                self.say(format!("{who} invests in {}.", self.regions[r].name));
                if self.regions[r].dep[me] > self.regions[r].stability { self.take(r, me); }
            }
            (Action::Research, _) => {
                self.players[me].progress += 1;
                self.researched += 1;
                self.say(format!("{who} researches: step {}.", self.players[me].progress));
            }
            (Action::Trade, _) => {
                self.players[me].compute += 1;
                self.say(format!("{who} trades {TRADE} talent for a chip."));
            }
            (Action::University, Target::Region(id)) => {
                let r = self.idx(&id);
                self.regions[r].universities += 1;
                self.say(format!("{who} builds a University in {}.", self.regions[r].name));
            }
            (Action::Fab, Target::Region(id)) => {
                let r = self.idx(&id);
                self.regions[r].fabs += 1;
                self.say(format!("{who} builds a Fab in {}.", self.regions[r].name));
            }
            (Action::Fortify, Target::Region(id)) => {
                let r = self.idx(&id);
                self.regions[r].fortified += 1;
                self.refresh();
                self.say(format!("{who} raises loyalty in {} to {}.", self.regions[r].name, self.regions[r].stability));
            }
            (Action::Market, Target::Region(id)) => {
                let r = self.idx(&id);
                self.regions[r].markets += 1;
                self.say(format!("{who} builds a Market in {}.", self.regions[r].name));
            }
            (Action::StealChips, Target::Seat(j)) => {
                let n = self.players[j].compute.min(2);
                self.players[j].compute -= n; self.players[me].compute += n;
                self.say(format!("{who} spies on {}: steals {n} chips.", self.name(j)));
            }
            (Action::StealTalent, Target::Seat(j)) => {
                let n = self.players[j].talent.min(2);
                self.players[j].talent -= n; self.players[me].talent += n;
                self.say(format!("{who} spies on {}: steals {n} talent.", self.name(j)));
            }
            (Action::Sabotage, Target::Seat(j)) => {
                self.players[j].progress -= 1;
                self.tension += 1;
                self.say(format!("{who} sabotages {}: step {}.", self.name(j), self.players[j].progress));
            }
            (Action::Push, _) => { self.tension += PUSH; self.say(format!("{who} raises global tension.")); }
            (Action::Attack, Target::Region(id)) => { let r = self.idx(&id); self.take(r, me); self.taken = true; self.attacked = true; }
            _ => {}
        }
        self.tension = self.tension.min(10);
        self.refresh();
        if self.players[me].progress >= TOP { self.start_containment(me); }
        else if self.actions == 0 { self.end_turn(); }
        true
    }

    fn start_turn(&mut self) {
        let me = self.turn;
        self.actions = 3;
        self.researched = 0;
        self.attacked = false;
        let (m, c, t) = self.income(me);
        let p = &mut self.players[me];
        p.money += m; p.compute += c; p.talent += t;
    }

    /// What a seat collects at the start of its turn: money, compute, talent.
    pub fn income(&self, i: usize) -> (i32, i32, i32) {
        let (mut m, mut c, mut t) = (0, 0, 0);
        for r in self.regions.iter().filter(|r| r.owner == Some(i)) {
            // Buildings add to whoever holds the region.
            t += r.universities;
            c += r.fabs;
            m += r.markets * (1 + self.productivity);
            // Every home supplies one of each, so no seat starts ahead.
            if r.id == self.players[i].home { m += 1; c += 1; t += 1; continue; }
            match r.kind { "market" => m += 1, "talent" => t += 1, "chips" => c += CHIP_COMPUTE, _ => c += 1 }
        }
        let div = if self.war { 2 } else { 1 };
        // War halves what the regions give, not the bonus for being high on the track.
        (m / div + money_bonus(self.players[i].progress), c / div, t / div)
    }

    /// How many Markets a seat holds that players have built. The map's market regions do not count.
    fn markets(&self, i: usize) -> i32 {
        self.regions.iter().filter(|r| r.owner == Some(i)).map(|r| r.markets).sum()
    }

    pub fn end_turn(&mut self) {
        if !matches!(self.phase, Phase::Action) { return; }
        // With no round limit, being the only one left also ends the game.
        let mut alive = (0..N).filter(|&i| !self.players[i].out);
        if let (Some(last), None) = (alive.next(), alive.next()) { return self.finish(last, "nobody else is left"); }
        loop {
            self.turn += 1;
            if self.turn == N {
                self.end_round();
                if matches!(self.phase, Phase::Over(_)) { return; }
                self.turn = 0;
            }
            if !self.players[self.turn].out { break; }
        }
        self.start_turn();
    }

    fn end_round(&mut self) {
        let alive: Vec<usize> = (0..N).filter(|&i| !self.players[i].out).collect();
        let lead = alive.iter().map(|&i| self.players[i].progress).max().unwrap_or(0);
        let was = self.tension;
        let fighting = self.war;
        let mut changes = vec![];
        let mut copied = vec![];
        for &i in &alive {
            if lead - self.players[i].progress >= 3 {
                self.players[i].progress += 1;
                self.say(format!("{} copies a step.", self.name(i)));
                copied.push(i);
            }
        }
        // Tension that reached 10 during the round means war: it must not cool off first.
        if self.war {
            // A war ends only after a full round with no region taken by attack.
            if !self.taken { self.war = false; self.tension = 6; self.say("A round with no attacks: the war ends."); }
        }
        else if self.tension < 10 { self.tension = (self.tension - COOLING).max(0); }
        // An event cannot call off a war that is already due.
        let due = self.war || self.tension >= 10;
        let before: Vec<(i32, i32, i32)> = self.players.iter().map(|p| (p.progress, p.money, p.compute)).collect();
        let roll = self.rng.random_range(0..5);
        match roll {
            0 => {
                // Everyone level in last place moves. Step 10 can only be reached by research.
                let last = alive.iter().map(|&i| self.players[i].progress).min().unwrap_or(0);
                for &i in &alive { if self.players[i].progress == last && last < TOP - 1 { self.players[i].progress += 1; } }
                self.say("Breakthrough: every player furthest behind moves up one step.");
            }
            1 => {
                for p in &mut self.players { p.compute = (p.compute - 1).max(0); }
                self.tension += 2;
                self.say("Chip embargo: everyone loses 1 compute. Tension +2.");
            }
            2 => {
                if let Some(&i) = alive.iter().max_by_key(|&&i| self.players[i].progress) { self.players[i].money = (self.players[i].money - 2).max(0); }
                self.say("Scandal: the leader loses 2 money.");
            }
            3 => { self.productivity += 1; self.say("Productivity increase: every built Market pays 1 more money a turn from now on."); }
            _ => { self.tension = (self.tension - 2).max(0); self.say("Summit: tension -2."); }
        }
        self.tension = if due { 10 } else { self.tension.min(10) };
        if self.tension >= 10 && !self.war { self.war = true; self.say("WAR. Attacks are allowed and income is halved until a round passes with no attack."); }
        for (i, (p, b)) in self.players.iter().zip(before).enumerate().filter(|(_, (p, _))| !p.out) {
            for (what, from, to) in [("step", b.0, p.progress), ("money", b.1, p.money), ("compute", b.2, p.compute)] {
                // The card shows the resource's symbol beside this, so only the amount is written.
                if from != to {
                    let text = format!("{}{}{}", if to > from { "+" } else { "−" }, (to - from).abs(), if what == "step" { " step" } else { "" });
                    changes.push(Change { seat: Some(i), what, text });
                }
            }
        }
        // Say so when some had nothing to lose, or the short list looks like a mistake.
        let lost = changes.iter().filter(|c| c.seat.is_some()).count();
        if roll == 1 && lost < alive.len() {
            let text = if lost == 0 { "Nobody had any chips" } else { "The rest had no chips" };
            changes.push(Change { seat: None, what: "", text: text.into() });
        }
        // Nobody is paid at once, so the card says who earns more from now on.
        if roll == 3 {
            for &i in &alive {
                let n = self.markets(i);
                if n > 0 { changes.push(Change { seat: Some(i), what: "money", text: format!("+{n} a turn") }); }
            }
            if changes.is_empty() { changes.push(Change { seat: None, what: "", text: "Nobody has built a Market yet".into() }); }
        }
        if was != self.tension { changes.push(Change { seat: None, what: "", text: format!("Tension {was} → {}", self.tension) }); }
        if fighting != self.war { changes.push(Change { seat: None, what: "", text: if self.war { "WAR begins" } else { "The war ends" }.into() }); }
        let title = ["Breakthrough", "Chip embargo", "Scandal", "Productivity increase", "Summit"][roll];
        self.card = Some(Card { round: self.round, title, changes, copied });
        self.taken = false;
        self.round += 1;
        self.say(format!("Round {}.", self.round));
    }

    fn finish(&mut self, i: usize, why: &str) {
        self.phase = Phase::Over(i);
        self.say(format!("{} wins: {why}.", self.name(i)));
    }

    fn start_containment(&mut self, leader: usize) {
        let rivals: Vec<usize> = (0..N).filter(|&i| i != leader && !self.players[i].out).collect();
        self.triggered += 1;
        self.say(format!("{} reaches self-improvement. Cyber attack!", self.name(leader)));
        if rivals.is_empty() { return self.finish(leader, "nobody is left to contain it"); }
        self.phase = Phase::Contain(Contain { leader, rivals, bids: BTreeMap::new() });
        self.resolve_if_ready();
    }

    /// A person takes over an AI seat, or hands it back, during normal play.
    pub fn set_human(&mut self, seat: usize, human: bool) -> bool {
        if !matches!(self.phase, Phase::Action) || self.players.get(seat).map_or(true, |p| p.out) { return false; }
        self.players[seat].human = human;
        true
    }

    /// The AI takes over from a person who has gone, even while the game waits for their bid.
    pub fn retire(&mut self, seat: usize) -> bool {
        if seat >= N || !self.players[seat].human || !matches!(self.phase, Phase::Action | Phase::Contain(_)) { return false; }
        self.players[seat].human = false;
        self.say(format!("{} was away, so the AI takes over.", self.name(seat)));
        self.resolve_if_ready();
        true
    }

    /// What a seat can bid: each point costs 2 money, 1 compute and 1 talent.
    pub fn max_bid(&self, seat: usize) -> i32 { let p = &self.players[seat]; BID_MAX.min(p.money / BID_MONEY).min(p.compute).min(p.talent) }

    /// Humans bid first, in any order. Returns false if this seat cannot make that bid.
    pub fn bid(&mut self, seat: usize, bid: i32) -> bool {
        if seat >= N || bid < 0 || bid > self.max_bid(seat) { return false; }
        let Phase::Contain(c) = &mut self.phase else { return false };
        if !c.rivals.contains(&seat) || !self.players[seat].human || c.bids.contains_key(&seat) { return false; }
        c.bids.insert(seat, bid);
        self.resolve_if_ready();
        true
    }

    fn resolve_if_ready(&mut self) {
        let Phase::Contain(c) = &self.phase else { return };
        if c.rivals.iter().any(|&i| self.players[i].human && !c.bids.contains_key(&i)) { return; }
        let (leader, rivals, mut bids) = (c.leader, c.rivals.clone(), c.bids.clone());
        for &i in &rivals {
            if !bids.contains_key(&i) {
                // It bids what it rolls on a 12-sided die. The game's first attack is a soft one: each bids 1 less.
                let roll = self.d12() as i32;
                let bid = if self.triggered == 1 { roll - 1 } else { roll }.min(self.max_bid(i));
                bids.insert(i, bid);
            }
        }
        let mut bids: Vec<(usize, i32)> = bids.into_iter().collect();
        bids.sort_by_key(|&(i, n)| (n, i));
        self.phase = Phase::Reveal(Reveal { leader, bids, shown: 0 });
    }

    /// Turns over the next bid. Once they are all up, settles the attack.
    pub fn reveal_step(&mut self) {
        let Phase::Reveal(r) = &mut self.phase else { return };
        if let Some(&(i, n)) = r.bids.get(r.shown) {
            r.shown += 1;
            let p = &mut self.players[i];
            p.money -= n * BID_MONEY;
            p.compute -= n;
            p.talent -= n;
            return self.say(format!("{} bids {n}.", self.name(i)));
        }
        let (leader, total) = (r.leader, r.total());
        let steps = self.knocked_back(leader, total);
        if steps == 0 { return self.finish(leader, "the cyber attack failed"); }
        self.players[leader].progress -= steps;
        self.say(format!("Cyber attack of {total}: {} loses {steps} step{}.", self.name(leader), if steps == 1 { "" } else { "s" }));
        self.phase = Phase::Action;
        // The attack also ends the leader's turn, so they cannot research straight back.
        self.end_turn();
    }

    /// The steps a total bid takes off the leader.
    pub fn knocked_back(&self, leader: usize, total: i32) -> i32 { (total / PER_STEP).min(self.players[leader].progress) }

    /// How many links each region is from a seat's home, whoever holds the ones in between.
    fn steps_from_home(&self, i: usize) -> Vec<i32> {
        let mut steps = vec![i32::MAX; self.regions.len()];
        let mut edge = vec![self.idx(self.players[i].home)];
        steps[edge[0]] = 0;
        let mut d = 0;
        while !edge.is_empty() {
            d += 1;
            let mut next = vec![];
            for &at in &edge {
                for (a, b) in LINKS.split(' ').filter_map(|l| l.split_once('-')) {
                    let (a, b) = (self.idx(a), self.idx(b));
                    for (from, to) in [(a, b), (b, a)] {
                        if from == at && steps[to] == i32::MAX { steps[to] = d; next.push(to); }
                    }
                }
            }
            edge = next;
        }
        steps
    }

    /// An AI builds as near home as there is room, and only what it produces fewer than 6 of. False if it does not build.
    fn build(&mut self, what: Action) -> bool {
        let (money, chips, talent) = self.income(self.turn);
        if match what { Action::Market => money, Action::Fab => chips, _ => talent } >= ENOUGH { return false; }
        let sites = self.targets(what);
        if sites.is_empty() { return false; }
        let steps = self.steps_from_home(self.turn);
        let t = self.pick(sites, |g, t| match t { Target::Region(id) => -steps[g.idx(id)], _ => 0 });
        self.act(what, t)
    }

    /// One action by the AI player rule book.
    pub fn ai_step(&mut self) {
        if matches!(self.phase, Phase::Reveal(_)) { return self.reveal_step(); }
        if !matches!(self.phase, Phase::Action) { return; }
        let me = self.turn;
        let home = self.region(self.players[me].home);
        let home_t = Target::Region(home.id.into());
        if home.owner == Some(me) && (0..N).any(|j| j != me && home.dep[j] + 2 > home.stability) && self.targets(Action::Fortify).contains(&home_t) {
            self.act(Action::Fortify, home_t);
            return;
        }
        let hot: Vec<Target> = self.targets(Action::Sabotage).into_iter().filter(|t| matches!(t, Target::Seat(j) if self.players[*j].progress >= TOP - 1)).collect();
        if !hot.is_empty() { let t = self.pick(hot, |_, _| 0); self.act(Action::Sabotage, t); return; }
        // A Market at home comes first.
        let home_t = Target::Region(self.players[me].home.into());
        if self.region(self.players[me].home).markets == 0 && self.targets(Action::Market).contains(&home_t) { self.act(Action::Market, home_t); return; }
        let inv = self.targets(Action::Invest);
        // Short of money, it takes a free market region beside it.
        let money = self.income(me).0;
        if money < WANTS_INCOME {
            let paying: Vec<Target> = inv.iter().filter(|t| matches!(t, Target::Region(id) if { let r = self.region(id); r.owner.is_none() && r.kind == "market" && r.dep[me] + 2 > r.stability })).cloned().collect();
            if !paying.is_empty() { let t = self.pick(paying, |_, _| 0); self.act(Action::Invest, t); return; }
        }
        // Poor and with no Market anywhere, it ends its turn and keeps what it has.
        let has_market = self.regions.iter().any(|r| r.owner == Some(me) && r.markets > 0);
        let room = self.regions.iter().any(|r| r.owner == Some(me) && r.markets + r.fabs + r.universities < BUILD_MAX);
        if self.players[me].money <= POOR && !has_market && room {
            self.say(format!("{} saves up for a Market.", self.name(me)));
            self.end_turn();
            return;
        }
        if self.owned(me) < GROW && !inv.is_empty() {
            let t = self.pick(inv, |g, t| match t { Target::Region(id) => { let r = g.region(id); (r.dep[me] - r.stability) * 10 + i32::from(r.kind == "talent") } _ => 0 });
            self.act(Action::Invest, t);
            return;
        }
        // Save up: a settled country with room for a Market and none yet does not gamble its money on the die.
        let saving = self.owned(me) >= GROW
            && !self.regions.iter().any(|r| r.owner == Some(me) && r.markets > 0)
            && self.regions.iter().any(|r| r.owner == Some(me) && r.markets + r.fabs + r.universities < BUILD_MAX);
        let value = |g: &Game, t: &Target| match t { Target::Region(id) => { let r = g.region(id); (if r.kind == "chips" { 2 } else { 1 }) + i32::from(r.owner.is_some()) } _ => 0 };
        let flip: Vec<Target> = inv.iter().filter(|t| matches!(t, Target::Region(id) if { let r = self.region(id); r.dep[me] + 2 > r.stability })).cloned().collect();
        if !flip.is_empty() {
            let t = self.pick(flip, value);
            self.act(Action::Invest, t);
            return;
        }
        // Build up before racing: one Market, then one Fab, then one University.
        for build in [Action::Market, Action::Fab, Action::University] {
            let has = self.regions.iter().any(|r| r.owner == Some(me) && match build { Action::Market => r.markets, Action::Fab => r.fabs, _ => r.universities } > 0);
            if !has && self.build(build) { return; }
        }
        // A weak rival in reach is finished off first: as many attacks as it can pay for, weakest first.
        if self.war {
            let weak: Vec<Target> = self.targets(Action::Attack).into_iter().filter(|t| matches!(t, Target::Region(id) if self.region(id).owner.is_some_and(|j| self.owned(j) <= WEAK))).collect();
            if !weak.is_empty() {
                let t = self.pick(weak, |g, t| match t { Target::Region(id) => value(g, t) - 10 * g.region(id).owner.map_or(0, |j| g.owned(j) as i32), _ => 0 });
                self.act(Action::Attack, t);
                return;
            }
        }
        // Otherwise one attack a turn, and only with talent to spare, or it never gets round to research and wars never end.
        if self.war && !self.attacked && self.players[me].talent > research_price(self.players[me].progress) {
            let att = self.targets(Action::Attack);
            if !att.is_empty() { let t = self.pick(att, value); self.act(Action::Attack, t); return; }
        }
        if !self.targets(Action::Research).is_empty() { self.act(Action::Research, Target::None); return; }
        // Money first: Markets until it earns enough, then whichever of talent and chips it is shorter of.
        let (money, chips, talent) = self.income(me);
        let build = if money < ENOUGH { Action::Market } else if talent < chips { Action::University } else { Action::Fab };
        if self.build(build) { return; }
        // Chips are what holds its next step back, and it has talent beyond that step's price: it trades some in,
        // but only with its last action.
        let (p, price) = (&self.players[me], research_price(self.players[me].progress));
        if self.actions == 1 && p.compute < price && p.talent >= price + TRADE { self.act(Action::Trade, Target::None); return; }
        // Saving, it does not roll: every result of the die costs money.
        if saving { return self.pass("saves up for a Market"); }
        let (a, list) = match self.d6() {
            1..=4 => (Action::Invest, inv),
            // Spy on the most advanced rival, taking whichever it has more of.
            5 => {
                let rich = |j: usize| (self.players[j].progress, self.players[j].compute.max(self.players[j].talent));
                let mark = self.targets(Action::StealChips).into_iter().chain(self.targets(Action::StealTalent))
                    .filter_map(|t| match t { Target::Seat(j) => Some(j), _ => None }).max_by_key(|&j| rich(j));
                let a = match mark { Some(j) if self.players[j].talent > self.players[j].compute => Action::StealTalent, _ => Action::StealChips };
                (a, mark.map(Target::Seat).into_iter().collect())
            }
            _ => (Action::Push, self.targets(Action::Push)),
        };
        if list.is_empty() { return self.pass("cannot afford that and passes"); }
        let t = self.pick(list, |g, t| match (a, t) {
            (Action::Invest, Target::Region(id)) => { let r = g.region(id); r.dep[me] - r.stability }
            _ => 0,
        });
        self.act(a, t);
    }

    /// An AI's action goes unused.
    fn pass(&mut self, why: &str) {
        self.say(format!("{} {why}.", self.name(self.turn)));
        self.actions -= 1;
        if self.actions == 0 { self.end_turn(); }
    }

    /// Highest score wins; ties are rolled off.
    fn pick(&mut self, list: Vec<Target>, score: impl Fn(&Game, &Target) -> i32) -> Target {
        let best = list.iter().map(|t| score(self, t)).max().expect("non-empty");
        let top: Vec<Target> = list.into_iter().filter(|t| score(self, t) == best).collect();
        let n = self.rng.random_range(0..top.len());
        top[n].clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ai_games_always_finish() {
        const GAMES: u64 = 5000;
        // Each core plays its share of the seeds; the totals do not depend on how they are split.
        let cores = std::thread::available_parallelism().map_or(1, |n| n.get() as u64);
        let played: Vec<_> = std::thread::scope(|s| {
            let jobs: Vec<_> = (0..cores).map(|c| s.spawn(move || (c..GAMES).step_by(cores as usize).map(|seed| {
                let mut g = Game::new([false; N], seed);
                let (mut war, mut at) = (false, 0);
                for _ in 0..20_000 { if matches!(g.phase, Phase::Over(_)) { break; } g.ai_step(); war |= g.war; if at == 0 && g.triggered > 0 { at = g.round; } }
                let Phase::Over(w) = g.phase else { panic!("seed {seed} did not finish") };
                (w, at, war, g.round, g.triggered, g.log.iter().any(|m| m.contains("the cyber attack failed")), g.players.iter().map(|p| p.progress).sum::<i32>())
            }).collect::<Vec<_>>())).collect();
            jobs.into_iter().flat_map(|j| j.join().expect("games played")).collect()
        });
        let (n, mut reached, mut wars, mut steps) = (GAMES, 0, 0, 0);
        let (mut first, mut failed, mut wins, mut attacks) = (0, 0, [0; N], 0);
        let mut lengths = vec![];
        for (winner, at, war, rounds, triggered, held, progress) in played {
            first += at;
            lengths.push(rounds);
            failed += u32::from(held);
            wins[winner] += 1;
            attacks += triggered;
            reached += u32::from(triggered > 0);
            wars += u32::from(war);
            steps += progress;
        }
        let mut sorted = lengths.clone(); sorted.sort();
        println!("rounds to finish: median {}, 90th percentile {}, longest {}", sorted[sorted.len() / 2], sorted[sorted.len() * 9 / 10], sorted[sorted.len() - 1]);
        println!("games {n}: breakthrough in {reached}, war in {wars}, average final step {:.1}", steps as f64 / (n * N as u64) as f64);
        println!("cyber attacks per game {:.2}", f64::from(attacks) / n as f64);
        println!("first breakthrough round {:.1}, leader won by a failed attack {failed}, wins by seat {wins:?}", f64::from(first) / f64::from(reached.max(1)));
    }

    #[test]
    fn every_four_points_bid_knock_a_step_off_the_leader() {
        for (bids, steps) in [([3, 0, 0], 0), ([2, 2, 0], 1), ([2, 3, 2], 1), ([4, 4, 4], 3)] {
            let mut g = Game::new([true; N], 1);
            g.players[0].progress = 9;
            g.players[0].compute = research_price(9);
            g.players[0].talent = research_price(9);
            for p in &mut g.players[1..] { p.money = 8; p.compute = 4; p.talent = 4; }
            assert!(g.act(Action::Research, Target::None));
            assert!(!g.bid(1, 13), "twelve at most");
            for (n, &bid) in bids.iter().enumerate() { assert!(g.bid(n + 1, bid)); }
            assert!(!g.bid(1, 0), "the bidding is closed");
            let mut last = 0;
            for shown in 1..N {
                g.reveal_step();
                let Phase::Reveal(r) = &g.phase else { panic!("still revealing") };
                assert_eq!(r.shown, shown);
                assert!(r.bids[shown - 1].1 >= last, "lowest first");
                last = r.bids[shown - 1].1;
                assert_eq!(g.players[0].progress, TOP, "nothing happens until all are up");
            }
            for (n, &bid) in bids.iter().enumerate() { assert_eq!(g.players[n + 1].compute, 4 - bid, "paid"); }
            g.reveal_step();
            assert!(!g.players[0].out);
            assert_eq!(matches!(g.phase, Phase::Over(0)), steps == 0);
            assert_eq!(g.players[0].progress, TOP - steps);
            if steps > 0 { assert_eq!(g.turn, 1, "the leader's turn is over"); }
        }
    }

    #[test]
    fn the_event_card_lists_what_changed() {
        for seed in 0..40 {
            let mut g = Game::new([true; N], seed);
            assert!(g.card.is_none());
            for _ in 0..N { g.end_turn(); }
            let card = g.card.as_ref().expect("drawn at the end of the round");
            assert_eq!(card.round, 1);
            let said = |i, what| card.changes.iter().any(|c| c.seat == Some(i) && c.what == what);
            match card.title {
                "Productivity increase" => assert_eq!(g.productivity, 1),
                "Chip embargo" => assert!((0..N).all(|i| said(i, "compute"))),
                "Breakthrough" => assert!((0..N).all(|i| said(i, "step")), "all are level, so all move"),
                _ => {}
            }
        }
    }

    #[test]
    fn catching_up_is_listed_apart_from_the_event() {
        for seed in 0..40 {
            let mut g = Game::new([true; N], seed);
            g.players[0].progress = 3;
            for _ in 0..N { g.end_turn(); }
            let card = g.card.as_ref().unwrap();
            assert_eq!(card.copied, [1, 2, 3]);
            if card.title == "Productivity increase" { assert!(card.changes.iter().all(|c| c.what != "step")); }
        }
    }

    #[test]
    fn a_productivity_increase_makes_built_markets_pay_more_for_good() {
        let mut g = Game::new([true; N], 1);
        let (r, home) = (g.idx("use"), g.idx("usw"));
        g.regions[r].owner = Some(0);
        g.regions[home].markets = 1;
        let before = g.income(0).0;
        g.productivity = 2;
        assert_eq!(g.income(0).0, before + 2, "the built Market pays two more, the market region no more");
        assert_eq!(g.income(1).0, 1, "a home alone has no built Market");
    }

    #[test]
    fn war_does_not_halve_the_track_bonus() {
        let mut g = Game::new([true; N], 1);
        g.players[0].progress = 9;
        g.war = true;
        assert_eq!(g.income(0).0, money_bonus(9), "the home's 1 money halves to nothing, the bonus stays");
    }

    #[test]
    fn an_ai_builds_at_home_and_then_outwards() {
        let mut g = Game::new([false; N], 1);
        g.players[0].money = 100;
        for id in ["use", "uk"] { let r = g.idx(id); g.regions[r].owner = Some(0); }
        for id in ["usw", "use", "uk"] {
            g.actions = 3;
            assert!(g.build(Action::Fab));
            assert_eq!(g.region(id).fabs, 1, "{id} is next");
        }
    }

    #[test]
    fn an_ai_at_war_finishes_off_a_weak_rival_in_one_turn() {
        let mut g = Game::new([false; N], 1);
        for id in ["use", "can", "mex"] { let r = g.idx(id); g.regions[r].owner = Some(0); }
        for id in ["uk", "and"] { let r = g.idx(id); g.regions[r].owner = Some(1); }
        let r = g.idx("weu"); g.regions[r].owner = None;
        g.war = true;
        let home = g.idx("usw");
        g.regions[home].markets = 1;
        (g.players[0].money, g.players[0].compute, g.players[0].talent) = (4, 0, 2);
        g.ai_step();
        g.ai_step();
        assert!(g.players[1].out, "both its regions taken");
    }

    #[test]
    fn an_ai_builds_a_market_at_home_first() {
        let mut g = Game::new([false; N], 1);
        g.players[0].money = BUILD_COST;
        g.ai_step();
        assert_eq!(g.region(g.players[0].home).markets, 1);
    }

    #[test]
    fn a_poor_ai_takes_a_free_market_region_or_else_saves() {
        let mut g = Game::new([false; N], 1);
        g.ai_step();
        assert!(["use", "mex"].iter().any(|id| g.region(id).owner == Some(0)), "America has markets beside it");
        g.turn = 1;
        g.actions = 3;
        let next_door = g.idx("naf");
        g.regions[next_door].owner = Some(0);
        g.players[1].money = 2;
        g.ai_step();
        assert_eq!((g.turn, g.players[1].money), (2, 2), "with no free market beside it, Europe ends its turn");
    }

    #[test]
    fn an_ai_with_no_market_saves_its_money_instead_of_rolling() {
        let mut g = Game::new([false; N], 1);
        for id in ["use", "can", "bra"] { let r = g.idx(id); g.regions[r].owner = Some(0); }
        let home = g.idx("usw");
        g.regions[home].fabs = 1;
        (g.players[0].money, g.players[0].compute, g.players[0].talent) = (3, 0, 0);
        for _ in 0..3 { g.ai_step(); }
        assert_eq!(g.players[0].money, 3, "nothing spent");
        assert_eq!(g.turn, 1, "the three actions are used up");
    }

    #[test]
    fn tension_pushed_to_ten_starts_a_war() {
        for seed in 0..40 {
            let mut g = Game::new([true; N], seed);
            g.tension = 10;
            for _ in 0..N { g.end_turn(); }
            assert!(g.war, "seed {seed}");
        }
    }

    #[test]
    fn a_war_goes_on_until_a_round_with_nothing_taken() {
        let mut g = Game::new([true; N], 1);
        g.tension = 10;
        for _ in 0..N { g.end_turn(); }
        g.players[0].money = 2;
        g.players[0].talent = 1;
        assert!(g.act(Action::Attack, Target::Region("use".into())));
        for _ in 0..N { g.end_turn(); }
        assert!(g.war, "something was taken, so it goes on");
        for _ in 0..N { g.end_turn(); }
        assert!(!g.war, "a quiet round ends it");
        assert!((4..=8).contains(&g.tension), "6, then that round's event");
    }

    #[test]
    fn a_spy_steals_the_chosen_resource() {
        let mut g = Game::new([true; N], 1);
        g.players[0].money = 4;
        g.players[1].compute = 3;
        g.players[1].talent = 1;
        let had = g.players[0].talent;
        assert!(g.act(Action::StealTalent, Target::Seat(1)));
        assert_eq!((g.players[0].talent, g.players[1].talent, g.players[1].compute), (had + 1, 0, 3));
        assert!(!g.act(Action::StealTalent, Target::Seat(1)), "nothing left to steal");
        assert!(g.act(Action::StealChips, Target::Seat(1)));
        assert_eq!(g.players[1].compute, 1);
    }

    #[test]
    fn a_region_holds_one_building_which_adds_income() {
        for (build, gain) in [(Action::Market, (1, 0, 0)), (Action::Fab, (0, 1, 0)), (Action::University, (0, 0, 1))] {
            let mut g = Game::new([true; N], 1);
            g.players[0].money = 10;
            let (m, c, t) = g.income(0);
            let home = || Target::Region("usw".into());
            assert!(g.act(build, home()));
            assert_eq!(g.income(0), (m + gain.0, c + gain.1, t + gain.2));
            assert_eq!(g.players[0].money, 5);
            for other in [Action::Market, Action::Fab, Action::University] { assert!(!g.act(other, home()), "the region is full"); }
            assert!(!g.act(build, Target::Region("chn".into())), "not yours");
        }
    }

    #[test]
    fn loyalty_can_be_raised_and_the_track_pays_money() {
        let mut g = Game::new([true; N], 1);
        let r = g.idx("usw");
        g.players[0].money = 9;
        let before = g.regions[r].stability;
        assert!(g.act(Action::Fortify, Target::Region("usw".into())));
        assert_eq!((g.regions[r].stability, g.players[0].money), (before + 1, 8));
        assert!(!g.act(Action::Fortify, Target::Region("chn".into())), "not yours");
        assert_eq!((0..=10).map(money_bonus).collect::<Vec<_>>(), [0, 0, 0, 0, 0, 1, 1, 2, 2, 3, 3]);
        assert_eq!((0..10).map(research_price).collect::<Vec<_>>(), [1, 1, 2, 2, 3, 3, 4, 4, 5, 5]);
        let money = g.income(0).0;
        g.players[0].progress = 7;
        assert_eq!(g.income(0).0, money + 2);
    }

    #[test]
    fn illegal_moves_are_refused() {
        let mut g = Game::new([true; N], 1);
        assert!(!g.act(Action::Invest, Target::Region("aus".into())));
        assert!(!g.act(Action::Attack, Target::Region("use".into())));
        assert!(!g.bid(1, 0));
    }

    #[test]
    fn spare_talent_buys_a_chip() {
        let mut g = Game::new([true; N], 1);
        g.players[0].talent = 4;
        let chips = g.players[0].compute;
        assert!(g.act(Action::Trade, Target::None));
        assert_eq!((g.players[0].talent, g.players[0].compute, g.actions), (1, chips + 1, 2));
        assert!(!g.act(Action::Trade, Target::None), "too little left");
        assert_eq!(g.blocked(Action::Trade).as_deref(), Some("Need 2 more talent"));
    }

    #[test]
    fn what_an_invest_is_said_to_do_is_what_it_does() {
        for loyalty in 0..4 {
            let mut g = Game::new([true; N], 1);
            let r = g.idx("use");
            g.regions[r].owner = Some(1);
            g.regions[r].fortified = loyalty;
            g.refresh();
            (g.players[0].money, g.players[0].compute) = (50, 50);
            for left in (0..9).rev() {
                let t = Target::Region("use".into());
                let said = g.effect(Action::Invest, &t);
                if said == "Takes it from Europe" {
                    assert!(g.act(Action::Invest, t));
                    assert_eq!(g.regions[r].owner, Some(0));
                    break;
                }
                let n: i32 = said.split(' ').nth(1).unwrap().parse().unwrap();
                assert!(g.act(Action::Invest, t));
                assert_eq!(g.regions[r].owner, Some(1), "not yet");
                let next = g.effect(Action::Invest, &Target::Region("use".into()));
                assert!(if n == 1 { next.starts_with("Takes") } else { next == format!("Then {} more to take it", n - 1) }, "{said}, then {next}");
                assert!(left > 0, "it is taken in the end");
                g.turn = 0;
                g.actions = 3;
            }
        }
    }

    #[test]
    fn an_action_is_blocked_exactly_when_it_has_no_targets() {
        let mut g = Game::new([false; N], 3);
        for _ in 0..400 {
            if !matches!(g.phase, Phase::Action) { g.ai_step(); continue; }
            for a in ACTIONS { assert_eq!(g.blocked(a).is_some(), g.targets(a).is_empty(), "{a:?}"); for t in g.targets(a) { assert!(!g.effect(a, &t).is_empty()); } }
            g.ai_step();
        }
    }
}
